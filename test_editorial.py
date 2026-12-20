import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
import zipfile

from portal import Workspace
from holdings import published, original, versions


class Versions(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.ws = Workspace(self.root)
        self.src = self.ws.source("地方年鉴", "中文", "允许分发", 0)
        self.task = self.ws.bibliography(self.src, "江河志")
        self.key = f"WL-{self.task}"

    def review(self, task, previous=None, **fields):
        return self.ws.review(
            task, previous, "江河志", "表 1", "对照扫描件", "checked", metadata=fields
        )

    def release(self, **args):
        p = self.ws.edition("复核完成", **args)
        return self.ws.edition("复核完成", confirm=p["confirm"], **args)

    def pack(self, since=0):
        buf = io.BytesIO()
        self.ws.package(buf, since)
        with zipfile.ZipFile(buf) as z:
            files = {k: z.read(k) for k in z.namelist()}
        for name, sha in json.loads(files["manifest.json"])["sha256"].items():
            self.assertEqual(hashlib.sha256(files[name]).hexdigest(), sha)
        return files

    def test_publish_correct_withdraw(self):
        r = self.review(self.task, text="私有校订")
        self.assertEqual([], published(self.root))
        self.assertEqual(self.release(review=r), 1)
        self.assertEqual(published(self.root)[0]["text"], "")
        file = self.ws.upload(self.src, "河流.txt", io.BytesIO(b"raw"), 3)
        self.ws.step()
        r = self.review(
            file,
            record=self.key,
            access="file",
            authorized=True,
            year=1890,
            aliases="大河",
            lat=45,
            lon=80,
            text="旧称",
            table="年,水位(m)\n1890,0",
        )
        self.assertEqual(self.release(review=r), 2)
        self.assertEqual(len(versions(self.root, self.key)), 2)
        self.assertEqual(original(self.root, self.key).read_bytes(), b"raw")
        files = self.pack(1)
        self.assertIn(b"raw", files.values())
        self.assertEqual(json.loads(files["changes.json"])[0]["action"], "correct")
        r = self.review(
            file, r, record=self.key, access="text", authorized=True, text="更正"
        )
        self.release(review=r)
        self.assertEqual(published(self.root)[0]["text"], "更正")
        with self.assertRaises(ValueError):
            original(self.root, self.key)
        self.assertNotIn(b"raw", self.pack().values())
        self.release(withdraw=self.key)
        self.assertEqual([], published(self.root))
        self.assertEqual([], versions(self.root, self.key))
        with self.assertRaises(ValueError):
            original(self.root, self.key)
        for since in (0, 2, 3):
            files = self.pack(since)
            self.assertEqual(json.loads(files["records.json"]), [])
            self.assertEqual(
                json.loads(files["changes.json"])[-1]["action"], "withdraw"
            )
            self.assertFalse(any(k.startswith("objects/") for k in files))
        self.assertEqual(self.ws.original(file).read_bytes(), b"raw")

    def test_review_limits(self):
        for fields in (
            dict(lat=0),
            dict(lon=181, lat=3),
            dict(table="a,b\n3"),
            dict(access="file"),
        ):
            with self.assertRaises(ValueError):
                self.review(self.task, **fields)
        src = self.ws.source("档案", "中文", "仅限本地", 0)
        t = self.ws.upload(src, "a", io.BytesIO(b"abc"), 3)
        self.ws.step()
        r = self.review(t, access="file", authorized=True)
        with self.assertRaises(ValueError):
            self.release(review=r)
        self.assertEqual([], published(self.root))

    def test_stale_preview(self):
        r = self.review(self.task)
        p = self.ws.edition("确认", review=r)
        self.review(self.task, r)
        with self.assertRaises(ValueError):
            self.ws.edition("确认", review=r, confirm=p["confirm"])
        self.assertEqual([], published(self.root))

    def test_maintenance_to_reader(self):
        from reader import Library

        reader = Library(self.root)
        self.addCleanup(reader.db.close)
        r = self.review(self.task, aliases="古县", year=1930, text="未审文字")
        reader.refresh()
        self.assertEqual(reader.search(dict(q="古县"))["count"], 0)
        self.release(review=r)
        reader.refresh()
        self.assertEqual(reader.search(dict(q="古县"))["count"], 1)
        self.assertEqual(reader.search(dict(q="未审文字"))["count"], 0)
        file = self.ws.upload(self.src, "archive.txt", io.BytesIO(b"record"), 6)
        self.ws.step()
        r = self.review(
            file,
            record=self.key,
            aliases="古县",
            access="file",
            authorized=True,
            text="新桥",
            year=1930,
        )
        self.release(review=r)
        reader.refresh()
        self.assertEqual(reader.search(dict(q="新桥"))["count"], 1)
        self.assertEqual(len(reader.detail(self.key)["history"]), 2)
        args = dict(mode="file")
        preview = reader.export(args)
        self.assertEqual(preview["files"], 1)
        self.release(withdraw=self.key)
        reader.refresh()
        self.assertEqual(reader.search(dict(q="新桥"))["count"], 0)
        with self.assertRaises(ValueError):
            reader.export(args, preview["token"])

    def test_gaps(self):
        args = dict(
            source=self.src,
            title="地方志",
            url="https://example.org/test",
            region="华北",
            year=1910,
        )
        gap = self.ws.gap(**args, status="未出版")
        with self.assertRaises(ValueError):
            self.ws.collect(gap)
        self.ws.gap(**args, id=gap, status="未采集")
        task = self.ws.collect(gap)
        state = self.ws.snapshot()
        self.assertEqual(state["gaps"][0]["task"], task)
        self.assertEqual(state["tasks"][0]["state"], "queued")
