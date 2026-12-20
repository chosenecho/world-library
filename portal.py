"""Local-only World Library acquisition service."""

import argparse
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import multiprocessing
import os
from pathlib import Path
import secrets
import shutil
import tempfile
import sqlite3
from urllib.parse import parse_qs, urlsplit

from portal import Workspace


@contextmanager
def worker_lock(root):
    with (root / "worker.lock").open("a+b") as lock:
        if os.name == "nt":
            import msvcrt

            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def worker(store, stop, ready):
    workspace = Workspace(store)
    with worker_lock(workspace.root):
        workspace.recover()
        ready.set()
        while not stop.is_set() and multiprocessing.parent_process().is_alive():
            if not workspace.step():
                stop.wait(0.6)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def respond(self, status, result):
        html = isinstance(result, bytes)
        body = result if html else json.dumps(result, ensure_ascii=True).encode()
        self.send_response(status)
        self.send_header(
            "Content-Type",
            ("text/html" if html else "application/json") + "; charset=utf-8",
        )
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'none'; connect-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        )
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.headers.get("Host") != self.server.host:
            return self.respond(403, "拒绝访问")
        if self.path == "/":
            return self.respond(
                200,
                Path(__file__)
                .with_name("portal")
                .joinpath("index.html")
                .read_bytes()
                .replace(
                    b"/*EDITORIAL*/",
                    Path(__file__)
                    .with_name("portal")
                    .joinpath("editorial.js")
                    .read_bytes(),
                ),
            )
        if not self.authorized():
            return self.respond(403, "请使用终端中的完整链接")
        if self.path == "/state":
            return self.respond(200, self.server.workspace.snapshot())
        if urlsplit(self.path).path == "/package":
            with tempfile.TemporaryFile() as stream:
                try:
                    self.server.workspace.package(
                        stream,
                        int(parse_qs(urlsplit(self.path).query).get("since", ["0"])[0]),
                    )
                except (ValueError, OSError, sqlite3.Error):
                    return self.respond(400, "版本或原件校验失败")
                self.send_response(200)
                self.send_header("Content-Type", "application/zip")
                self.send_header(
                    "Content-Disposition", "attachment; filename=holdings.zip"
                )
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                shutil.copyfileobj(stream, self.wfile)
            return
        if self.path.startswith("/original/"):
            try:
                file = self.server.workspace.original(
                    int(self.path[len("/original/") :])
                )
                stream = file.open("rb")
            except (OSError, ValueError, OverflowError):
                return self.respond(404, "原件缺失或校验失败")
            with stream:
                self.send_response(200)
                self.send_header("Content-Type", "application/octet-stream")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.send_header(
                    "Content-Disposition", "attachment; filename=original.bin"
                )
                self.send_header("Content-Length", str(file.stat().st_size))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                shutil.copyfileobj(stream, self.wfile)
            return
        self.respond(404, "未知路径")

    def authorized(self):
        return (
            self.headers.get("Host") == self.server.host
            and self.headers.get("Origin", self.server.origin) == self.server.origin
            and secrets.compare_digest(
                self.headers.get("X-Token", "").encode(), self.server.token.encode()
            )
        )

    def do_POST(self):
        if not self.authorized():
            return self.respond(403, "请使用终端中的完整链接")
        ws = self.server.workspace
        try:
            self.connection.settimeout(60)
            size = int(self.headers.get("Content-Length", "-1"))
            path = urlsplit(self.path)
            if path.path == "/upload":
                args = parse_qs(path.query)
                result = ws.upload(
                    int(args["source"][0]), args["name"][0], self.rfile, size
                )
            else:
                if not 0 < size <= 900000:
                    raise ValueError("请求长度无效")
                args = json.loads(self.rfile.read(size))
                action = {
                    "/source": ws.source,
                    "/url": ws.submit,
                    "/retry": ws.retry,
                    "/review": ws.review,
                    "/bibliography": ws.bibliography,
                    "/edition": ws.edition,
                    "/gap": ws.gap,
                    "/collect": ws.collect,
                }[self.path]
                result = action(**args)
        except (TypeError, KeyError, OverflowError, sqlite3.Error, RecursionError):
            return self.respond(400, "参数无效、来源重名或网址已在队列中")
        except (OSError, ValueError) as error:
            return self.respond(400, str(error))
        self.respond(200, result)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--store", type=Path, required=True)
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        server.workspace = Workspace(args.store)
        server.host = f"127.0.0.1:{server.server_port}"
        server.origin = "http://" + server.host
        server.token = secrets.token_hex(32)
        stop, ready = multiprocessing.Event(), multiprocessing.Event()
        proc = multiprocessing.Process(target=worker, args=(args.store, stop, ready))
        proc.start()
        try:
            while not ready.wait(0.2):
                if not proc.is_alive():
                    raise SystemExit("后台任务启动失败，请检查目录和其他运行实例")
            print(f"{server.origin}/#{server.token}", flush=True)
            server.timeout = 0.5
            while proc.is_alive():
                server.handle_request()
            raise SystemExit("后台进程停止，请重新启动")
        except KeyboardInterrupt:
            pass
        finally:
            stop.set()
            proc.join(2)
            if proc.is_alive():
                proc.terminate()
                proc.join()


if __name__ == "__main__":
    main()
