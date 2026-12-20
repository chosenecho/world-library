import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import subprocess
import sys
import urllib.request
from urllib.error import HTTPError

from portal import Workspace, LIMIT
from portal.download import DirectHTTPS


class Response(io.BytesIO):
    def __init__(self, body, status=200, length=6, tag='"v1"', content_range=None):
        super().__init__(body)
        self.status = status
        self.length = length
        self.getheader = {"ETag": tag, "Content-Range": content_range}.get
        self.read1 = self.read


class PortalTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.ws = Workspace(self.root)
        self.source = self.ws.source("机构", "中文", "限本地", 0)
        self.url = "https://example.org/data"

    def tasks(self):
        return self.ws.snapshot()["tasks"]

    def test_upload_and_recovery(self):
        second = self.ws.source("馆藏", "英语", "待核查", 0)
        for key in (self.source, second):
            self.ws.upload(key, "../../outside", io.BytesIO(b"abc"), 3)
        self.ws.step()
        self.ws.claim()
        resumed = Workspace(self.root)
        resumed.recover()
        self.assertTrue(resumed.step())
        self.assertFalse(resumed.step())
        self.assertEqual(
            [(t["source"], t["duplicate"], t["attempts"]) for t in self.tasks()],
            [(second, 1, 2), (self.source, 0, 1)],
        )
        self.assertEqual(len(list((self.ws.root / "objects").glob("*/*"))), 1)
        self.assertEqual(list(self.root.iterdir()), [self.ws.root])
        self.assertFalse(list(self.ws.tmp.iterdir()))

    @patch("portal.download.DirectHTTPS")
    def test_crash_after_move(self, conn):
        self.ws.submit(self.source, self.url)
        conn.return_value.getresponse.return_value = Response(b"abcdef")
        move = Path.replace

        def interrupt(path, dest):
            move(path, dest)
            raise KeyboardInterrupt

        with (
            patch.object(Path, "replace", interrupt),
            self.assertRaises(KeyboardInterrupt),
        ):
            self.ws.step()
        orphan = self.ws.tmp / ("f" * 32)
        orphan.write_bytes(b"partial")
        self.ws.recover()
        self.assertFalse(orphan.exists())
        self.ws.step()
        self.assertEqual(conn.call_count, 1)
        (row,) = self.tasks()
        self.assertEqual((row["state"], row["duplicate"]), ("draft", 0))

    def test_bad_upload(self):
        for n in (0, LIMIT + 1, 5):
            with self.assertRaises(ValueError):
                self.ws.upload(self.source, "file", io.BytesIO(b"abc"), n)
        self.assertFalse(self.tasks())
        self.assertFalse(list(self.ws.tmp.iterdir()))

    @patch("portal.download.DirectHTTPS")
    def test_retry_resume_and_schedule(self, conn):
        self.ws.source("机构", "中文", "限本地", 1, self.url, self.source)
        conn.return_value.getresponse.side_effect = [
            Response(b"abc"),
            Response(b"def", 206, 3, content_range="bytes 3-5/6"),
        ]
        self.ws.step()
        (task,) = self.tasks()
        self.assertEqual(task["state"], "failed")
        self.assertFalse(self.ws.step())
        self.ws.retry(task["id"])
        self.ws.step()
        conn.return_value.request.assert_called_with(
            "GET", "/data", headers={"Range": "bytes=3-", "If-Range": '"v1"'}
        )
        self.assertEqual(self.tasks()[0]["state"], "draft")
        self.assertEqual(
            next((self.ws.root / "objects").glob("*/*")).read_bytes(), b"abcdef"
        )
        (src,) = self.ws.snapshot()["sources"]
        self.assertGreater(src["due"], src["checked"])
        with self.assertRaises(ValueError):
            self.ws.retry(task["id"])

    @patch("portal.download.DirectHTTPS")
    def test_changed_content(self, conn):
        self.ws.submit(self.source, self.url)
        conn.return_value.getresponse.side_effect = [
            Response(b"abc"),
            Response(b"xyz123", tag='"v2"'),
        ]
        self.ws.step()
        self.ws.retry(self.tasks()[0]["id"])
        self.ws.step()
        self.assertEqual(
            next((self.ws.root / "objects").glob("*/*")).read_bytes(), b"xyz123"
        )

    def test_only_public_hosts(self):
        for url in (
            "file:///etc/passwd",
            "http://example.org",
            "https://user@host",
            "https://host:22",
            "https://host\n",
            "https://[::1]",
        ):
            with self.assertRaises(ValueError):
                self.ws.submit(self.source, url)
        for ip in (
            "127.0.0.1",
            "169.254.169.254",
            "10.0.0.1",
            "224.1.1.1",
            "100.64.0.1",
        ):
            with patch(
                "socket.getaddrinfo", return_value=[(None, None, None, None, (ip, 443))]
            ):
                with self.assertRaises(ValueError):
                    DirectHTTPS("example.org").connect()

    @patch("socket.socket")
    @patch(
        "socket.getaddrinfo",
        return_value=[(None, None, None, None, ("93.184.216.34", 443))],
    )
    def test_pin_resolved_ip_with_original_tls_host(self, resolve, sock):
        conn = DirectHTTPS("example.org")
        with patch.object(conn._context, "wrap_socket") as tls:
            conn.connect()
        raw = sock.return_value.__enter__.return_value
        raw.connect.assert_called_once_with(("93.184.216.34", 443))
        tls.assert_called_once_with(raw, server_hostname="example.org")
        self.assertEqual(resolve.call_count, 1)

    @patch("portal.download.DirectHTTPS")
    def test_changed_validator_on_partial_response(self, conn):
        self.ws.submit(self.source, self.url)
        conn.return_value.getresponse.side_effect = [
            Response(b"abc"),
            Response(b"XYZ", 206, 3, '"v2"', "bytes 3-5/6"),
        ]
        self.ws.step()
        self.ws.retry(self.tasks()[0]["id"])
        self.ws.step()
        (row,) = self.tasks()
        self.assertEqual(row["state"], "failed")
        self.assertIsNone(row["sha256"])
        self.assertEqual((self.ws.tmp / row["ticket"]).read_bytes(), b"abc")

    def test_review_history(self):
        task = self.ws.upload(self.source, "draft", io.BytesIO(b"abc"), 3)
        with self.assertRaises(ValueError):
            self.ws.original(task)
        self.ws.step()
        first = self.ws.review(task, None, "年报", "表1", "年份冲突", "conflict")
        with self.assertRaises(ValueError):
            self.ws.review(task, None, "年报", "表1", "重复提交", "checked")
        self.ws.review(task, first, "修订年报", "表2", "年份已核对", "checked")
        state = Workspace(self.root).snapshot()
        self.assertEqual(
            [r["decision"] for r in state["reviews"]], ["checked", "conflict"]
        )
        self.assertEqual(state["tasks"][0]["state"], "draft")
        self.assertFalse((self.root / "inventory.sqlite").exists())
        self.ws.original(task).write_bytes(b"xyz")
        with self.assertRaises(ValueError):
            self.ws.original(task)

    def test_http(self):
        proc = subprocess.Popen(
            [
                sys.executable,
                "-B",
                str(Path(__file__).with_name("portal.py")),
                "--store",
                str(self.root),
                "--port",
                "0",
            ],
            stdout=subprocess.PIPE,
            text=True,
        )
        try:
            url, token = proc.stdout.readline().strip().split("/#")
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

            def request(path, body=None, **headers):
                req = urllib.request.Request(
                    url + path, body, {"X-Token": token, **headers}
                )
                with opener.open(req, timeout=5) as response:
                    return response.read()

            self.assertIn(b"sourceForm", request("/"))
            for path, headers in (
                ("/state", {"X-Token": "bad"}),
                ("/state", {"Origin": "https://invalid"}),
                ("/state", {"Host": "attacker"}),
                ("/../inventory.sqlite", {}),
            ):
                with self.assertRaises(HTTPError):
                    request(path, **headers)
            request("/upload?source=1&name=test", b"hello")
            import time

            for _ in range(50):
                if json.loads(request("/state"))["tasks"][0]["state"] == "draft":
                    break
                time.sleep(0.1)
            self.assertEqual(request("/original/1"), b"hello")
            with self.assertRaises(HTTPError):
                request("/original/1", **{"X-Token": "wrong"})
            body = dict(
                task=1,
                previous=None,
                title="文件",
                locator="正文",
                note="已核查",
                decision="checked",
            )
            request("/review", json.dumps(body).encode())
            self.assertEqual(
                json.loads(request("/state"))["reviews"][0]["title"], "文件"
            )
            self.assertEqual(
                json.loads(request("/state"))["tasks"][0]["target"], "test"
            )
        finally:
            proc.terminate()
            proc.wait(timeout=8)
            proc.stdout.close()
            import time

            time.sleep(1)


if __name__ == "__main__":
    unittest.main()
