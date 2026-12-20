"""Restore private offline rebuild inputs from World Library object stores."""
import argparse
import hashlib
import json
import re
import shutil
import sqlite3
from contextlib import closing
from pathlib import Path

REQUIRED = """sources.lock.json baseline.csv countries.txt district-files.txt
extended.tsv indicators.tsv jp-month-files.txt
research/domain-collect/population/WPP2024_CSV_files_update.zip
research/domain-collect/agriculture/worldbank/API_AG.LND.CROP.ZS_DS2_en_csv_v2_267614.zip
research/remote_sensing/water-pilot.json research/remote_sensing/COVERAGE.md
research/remote_sensing/stac-scenes.json research/remote_sensing/catalog/scenes.json
research/remote_sensing/catalog/README.md research/remote_sensing/catalog/SCIENCE_REVIEW.md
research/remote_sensing/batch/estimates.json research/remote_sensing/batch/README.md
research/remote_sensing/rotterdam-pixels.tif""".split()


def inventory(store):
    result = {}
    for base in (store, store / "supplement"):
        uri = (base / "inventory.sqlite").as_uri() + "?mode=ro"
        with closing(sqlite3.connect(uri, uri=True)) as db:
            for name, sha, size in db.execute("SELECT path,sha256,bytes FROM files"):
                if not name.startswith(("countries/", "research/remote_sensing/", "config/",
                                        "data/curated/", "evidence/")) and name not in REQUIRED:
                    continue
                if not re.fullmatch("[a-f0-9]{64}", sha):
                    raise ValueError(name)
                source = base / "objects" / sha[:2] / sha
                if name in result and result[name][1:] != (sha, size):
                    raise ValueError("Conflicting receipts for " + name)
                result[name] = source, sha, size
    return result


def verify(path, sha, size):
    with path.open("rb") as stream:
        if path.stat().st_size != size or hashlib.file_digest(stream, "sha256").hexdigest() != sha:
            raise ValueError(f"Object mismatch at {path}")


def plan(store):
    index = inventory(store.resolve())
    names = set(REQUIRED)
    for name in index:
        if name.startswith(("config/", "data/curated/")) and name.endswith(".json"):
            names.add(name)
        if re.fullmatch(r"countries/[A-Z]{3}/.+\.(json|csv|tsv)", name, re.I) and not any(
            part.startswith(".") or part in {"cache", "work", "tmp", "temp", "__pycache__"}
            for part in name.split("/")
        ):
            names.add(name)
        if re.fullmatch(r"research/remote_sensing/(catalog/sources/[^/]+\.json\.gz|batch/[^/]+\.(tif|stac\.json|xml))", name):
            names.add(name)
    verify(*index["sources.lock.json"])
    receipts = {}
    for item in json.loads(index["sources.lock.json"][0].read_bytes())["files"]:
        name = "evidence/" + item["path"]
        if index[name][1:] != (item["receipt"]["sha256"], item["size"]):
            raise ValueError("Lock mismatch for " + name)
        if item["sidecar"] not in (".meta", ".json") or name in names:
            raise ValueError(name)
        names.add(name)
        receipts[name + item["sidecar"]] = item["receipt"]
    if names.intersection(receipts):
        raise ValueError("Receipt overlaps source")
    for name in names | receipts.keys():
        if not re.fullmatch(r"[a-zA-Z0-9._/-]+", name) or ".." in name.split("/") or name.startswith("/"):
            raise ValueError(name)
    return {name: index[name] for name in sorted(names)}, receipts


def restore(store: Path, root: Path):
    files, receipts = plan(store)
    root.mkdir(parents=True, exist_ok=True)
    root = root.resolve()

    def destination(name):
        path = root / name
        if not path.resolve().is_relative_to(root):
            raise ValueError(name)
        path.parent.mkdir(parents=True, exist_ok=True)
        return path

    for name, (source, sha, size) in files.items():
        path = destination(name)
        if not path.exists():
            with source.open("rb") as src, path.open("xb") as dst:
                shutil.copyfileobj(src, dst)
        verify(path, sha, size)
    for name, receipt in receipts.items():
        path = destination(name)
        if path.exists():
            if json.loads(path.read_bytes()) != receipt:
                raise ValueError(name)
        else:
            with path.open("x", encoding="utf8") as out:
                json.dump(receipt, out, ensure_ascii=False, indent=2)
                out.write("\n")
    print(f"Restored {len(files)} inputs and {len(receipts)} receipts", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("store", type=Path)
    parser.add_argument("root", type=Path)
    args = parser.parse_args()
    restore(args.store, args.root)
