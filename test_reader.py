"""Exercise the reader with the real visibility boundary, independent of ingestion."""

import hashlib
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
import zipfile

from capture import blob
from reader import Library, intersects


def publish(store, key="WL-1", action="add", **changes):
    root = Path(store) / "maintenance"
    root.mkdir(exist_ok=True)
    raw = "第一段\n\n新桥落成".encode()
    sha = hashlib.sha256(raw).hexdigest()
    path = blob(root, sha)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(raw)
    doc = dict(
        id=key,
        title="江城志",
        source="地方档案馆",
        aliases="旧津",
        region="东岸",
        year=1912,
        issued=1930,
        language="中文",
        kind="地方志",
        topic="交通",
        terms="可分发",
        locator="卷二",
        url="https://example.org/book",
        lat=10,
        lon=179,
        text="第一段\f新桥落成",
        table="年份,过桥人数\n1911,200\n1912,300",
        objects="江城",
        access="file",
        size=len(raw),
        filename="book.txt",
        sha256=sha,
        created=100,
    )
    doc.update(changes)
    with sqlite3.connect(root / "drafts.sqlite") as c:
        c.execute(
            "create table if not exists editions(id integer primary key,record,action,payload,reason,created)"
        )
        c.execute(
            "insert into editions(record,action,payload,reason,created) values(?,?,?,?,?)",
            (key, action, json.dumps(doc), "发布说明", 100),
        )
    c.close()


def seed(store):
    publish(store, text="旧桥落成")
    publish(store, action="correct")
    publish(
        store,
        "WL-2",
        title="限制目录",
        access="catalog",
        aliases="",
        text="",
        table="",
        size=0,
        sha256="",
        filename="",
        lon=-179,
        terms="仅限本地",
    )


class ReaderTests(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.root = Path(t.name)
        self.lib = Library(self.root)
        self.addCleanup(self.lib.db.close)
        seed(self.root)
        self.lib.refresh()

    def test_alias_date_facets(self):
        for q in ("江城志", "旧津", "新桥", "江城 旧津"):
            r = self.lib.search(
                dict(
                    q=q,
                    region="东岸",
                    topic="交通",
                    language="中文",
                    source="地方档案馆",
                    kind="地方志",
                    to="1913",
                )
            )
            self.assertEqual([d["id"] for d in r["rows"]], ["WL-1"])
        self.assertEqual(self.lib.search(dict(date="issued", to="1913"))["count"], 0)
        self.assertEqual(self.lib.search(dict(box="175,0,-175,20"))["count"], 2)
        self.assertEqual(self.lib.search(dict(box="175,0,180,20"))["count"], 1)
        self.assertEqual(len(self.lib.detail("WL-1")["history"]), 2)
        self.assertEqual(self.lib.search(dict(q="' OR 1=1"))["count"], 0)

    def test_catalogue_counts_match_filters_and_retractions(self):
        groups = self.lib.group_counts({})
        self.assertEqual(groups["books"], {"仅有目录": 1, "可下载原件": 1})
        self.assertEqual(groups["geo"], groups["books"])
        self.assertEqual(
            self.lib.group_counts({"q": "新桥"})["books"], {"可下载原件": 1}
        )
        for key, counts in groups.items():
            self.assertEqual(
                sum(counts.values()), self.lib.search({"group": key})["count"]
            )
        publish(self.root, action="withdraw")
        self.lib.refresh()
        self.assertEqual(self.lib.group_counts({})["books"], {"仅有目录": 1})

    def test_search_public_text_and_tables_only(self):
        search = self.lib.search
        self.assertEqual(search(dict(q="江城志", within="body"))["count"], 0)
        self.assertEqual(search(dict(q="新桥", within="text"))["count"], 1)
        self.assertEqual(search(dict(q="过桥人数", within="text"))["count"], 0)
        self.assertEqual(search(dict(q="旧桥", within="body"))["count"], 0)
        rows = search(dict(q="过桥人数", within="table"))["rows"]
        self.assertEqual([r["id"] for r in rows], ["WL-1"])
        self.assertNotIn("第一段", rows[0]["snippet"])
        self.assertEqual(search({})["facets"]["issued"], [(1930, 2)])
        self.assertEqual(self.lib.export(dict(q="过桥人数", within="body"))["count"], 1)
        publish(self.root, action="withdraw")
        self.lib.refresh()
        self.assertEqual(search(dict(within="body"))["count"], 0)

    def test_mixed_archive_and_withdrawal(self):
        q = dict(mode="file")
        p = self.lib.export(q)
        self.assertEqual((p["count"], p["files"], p["restricted"]), (2, 1, 1))
        with self.lib.export(q, p["token"]) as f, zipfile.ZipFile(f) as z:
            self.assertEqual(
                z.read("originals/WL-1.txt").decode(), "第一段\n\n新桥落成"
            )
            self.assertNotIn("originals/WL-2.txt", z.namelist())
            self.assertEqual(len(z.read("catalog.jsonl").splitlines()), 2)
        publish(self.root, action="withdraw")
        self.lib.refresh()
        self.assertEqual(self.lib.search(dict(q="旧津"))["count"], 0)
        with self.assertRaises(ValueError):
            self.lib.detail("WL-1")
        with self.assertRaises(ValueError):
            self.lib.export(q, p["token"])

    def test_empty_selection_and_data(self):
        self.assertEqual(self.lib.export(dict(ids=[]))["count"], 0)
        q = dict(mode="data", ids=["WL-1", "WL-2"])
        with (
            self.lib.export(q, self.lib.export(q)["token"]) as f,
            zipfile.ZipFile(f) as z,
        ):
            docs = {
                r["id"]: r
                for r in map(json.loads, z.read("catalog.jsonl").splitlines())
            }
            self.assertNotIn("text", docs["WL-2"])
            self.assertEqual(docs["WL-1"]["table"][1], ["1911", "200"])
            self.assertNotIn("originals/WL-1.txt", z.namelist())

    def test_segment_area_hole(self):
        g = dict(type="LineString", coordinates=[[0, 0], [10, 10]])
        self.assertFalse(intersects(g, [0, 5, 1, 6]))
        self.assertTrue(intersects(g, [5, 5, 6, 6]))
        g = dict(
            type="Polygon",
            coordinates=[
                [[0, 0], [0, 10], [10, 10], [10, 0], [0, 0]],
                [[3, 3], [3, 7], [7, 7], [7, 3], [3, 3]],
            ],
        )
        self.assertFalse(intersects(g, [4, 4, 5, 5]))
        self.assertTrue(intersects(g, [1, 1, 2, 2]))


if __name__ == "__main__":
    unittest.main()
