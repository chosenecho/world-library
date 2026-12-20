"""Read-only view of versioned, explicitly published local holdings."""

from contextlib import closing
import json
from pathlib import Path
import sqlite3
from capture import blob, digest


def _visible(store, key=None):
    path = Path(store).resolve() / "maintenance" / "drafts.sqlite"
    if not path.is_file():
        return []
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        if not db.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='editions'"
        ).fetchone():
            return []
        # Never revive pre-withdrawal copies or disclose earlier, broader permissions.
        rows = db.execute(
            """SELECT id,record,action,payload,reason FROM editions
            WHERE (? IS NULL OR record=?) ORDER BY id DESC""",
            (key, key),
        )
        seen = set()
        stopped = set()
        result = []
        for version, record, action, payload, reason in rows:
            if record in stopped:
                continue
            if action == "withdraw":
                stopped.add(record)
                continue
            if key is None and record in seen:
                continue
            doc = json.loads(payload)
            if record in seen:
                if doc["access"] == "catalog" or result[0]["access"] == "catalog":
                    doc.update(text="", table="", access="catalog")
                elif doc["access"] == "file":
                    doc["access"] = "text"
                doc.update(size=0, sha256="", filename="")
            seen.add(record)
            result.append(dict(doc, version=version, reason=reason))
        return result


def published(store):
    return _visible(store)


def versions(store, id):
    return _visible(store, id) if isinstance(id, str) else []


def original(store, id):
    rows = versions(store, id)
    if not rows or rows[0]["access"] != "file":
        raise ValueError("原件不可获取")
    path = blob(Path(store).resolve() / "maintenance", rows[0]["sha256"])
    if (
        not path.is_file()
        or path.resolve() != path
        or digest(path) != rows[0]["sha256"]
    ):
        raise ValueError("原件校验失败")
    return path
