"""Local-only World Library acquisition service."""

import argparse
from contextlib import contextmanager, ExitStack
from functools import partial
from http.server import ThreadingHTTPServer
import json
import multiprocessing
import os
from pathlib import Path
import secrets
import shutil
import tempfile
import sqlite3
import sys
import threading
from urllib.parse import parse_qs, urlsplit

from portal import Workspace
from portal import production, standardize
from reader import Library, Handler as ReaderHandler
from catalogue import statistics, boundaries
from webui import LocalHandler, assets, read_asset

STATIC = assets("portal")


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


class Handler(LocalHandler):
    def log_message(self, *args):
        pass

    def respond(self, status, result, mime=None):
        html = isinstance(result, bytes)
        body = result if html else json.dumps(result, ensure_ascii=True).encode()
        self.send_response(status)
        self.send_header(
            "Content-Type",
            mime or "application/json; charset=utf-8",
        )
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; img-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
        )
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.headers.get("Host") != self.server.host:
            return self.respond(403, "拒绝访问")
        u = urlsplit(self.path)
        if u.path in STATIC:
            return self.respond(200, *read_asset(STATIC, u.path))
        if not self.authorized():
            return self.respond(403, "请使用终端中的完整链接")
        if self.path == "/state":
            return self.respond(
                200,
                dict(
                    self.server.workspace.snapshot(), readerPort=self.server.reader_port
                ),
            )
        ws = self.server.workspace
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            if u.path == "/meta":
                return self.respond(200, production.setup(ws))
            if u.path == "/projects":
                return self.respond(200, production.projects(ws))
            if u.path == "/matrix":
                return self.respond(200, production.matrix(ws, int(q["id"])))
            if u.path in ("/submission", "/delivery"):
                return self.respond(
                    200, production.submission(ws, int(q["id"]), u.path == "/delivery")
                )
            if u.path == "/statistics":
                return self.respond(200, statistics(ws.root.parent, q))
            if u.path == "/boundaries":
                return self.respond(200, boundaries(ws.root.parent))
            if u.path in ("/search", "/detail"):
                # Building the disposable full-text index must not delay acquisition or login.
                with self.server.index_lock:
                    if self.server.library is None:
                        self.server.library = Library(ws.root.parent)
                    lib = self.server.library
                with lib.lock:
                    lib.refresh()
                    if "ids" in q:
                        q["ids"] = json.loads(q["ids"])
                    data = lib.search(q) if u.path == "/search" else lib.detail(q["id"])
                return self.respond(200, data)
        except (
            ValueError,
            KeyError,
            TypeError,
            OverflowError,
            sqlite3.Error,
            OSError,
        ) as e:
            return self.respond(
                400,
                str(e)
                if isinstance(e, ValueError) and str(e)
                else "请检查筛选条件或版本",
            )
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
                    "/normalize": partial(standardize.preview, ws),
                    "/table": standardize.parse_table,
                    "/note": partial(production.note, ws),
                    "/project": partial(production.project, ws),
                    "/decide": partial(production.decide, ws),
                    "/calculate": partial(production.calculate, ws),
                    "/submit": partial(production.submit, ws),
                    "/resolve": partial(production.resolve, ws),
                }[self.path]
                result = action(**args)
        except (
            TypeError,
            KeyError,
            AttributeError,
            OverflowError,
            sqlite3.Error,
            RecursionError,
        ):
            return self.respond(400, "请检查参数、重复名称或已在队列中的网址")
        except (OSError, ValueError) as error:
            return self.respond(400, str(error))
        self.respond(200, result)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--store", type=Path, required=True)
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument(
        "--reader-port", type=int, help="同时启动只读馆藏，共用临时检索索引"
    )
    args = parser.parse_args()
    with ExitStack() as services:
        server = services.enter_context(
            ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
        )
        public = None
        server.reader_port = None
        server.library = None
        if args.reader_port is not None:
            if sys.stdout.isatty():
                print("正在建立本机检索索引，请等待两个地址出现。", flush=True)
                print(
                    "第一个地址仅供本机维护使用，第二个地址供读者查询。按 Ctrl+C 停止。",
                    flush=True,
                )
            public = services.enter_context(
                ThreadingHTTPServer(("127.0.0.1", args.reader_port), ReaderHandler)
            )
            server.reader_port = public.server_port
            # Only share the public catalogue. The read-only handler has no
            # workspace, token, worker, maintenance routes or private assets.
            server.library = public.library = Library(args.store)
        server.workspace = Workspace(args.store)

        def close_index():
            if server.library is not None:
                with server.library.lock:
                    server.library.db.close()

        services.callback(close_index)
        server.index_lock = threading.Lock()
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
            if public is not None:
                thread = threading.Thread(target=public.serve_forever, daemon=True)
                thread.start()
                services.callback(thread.join)
                services.callback(public.shutdown)
            print(f"{server.origin}/#{server.token}", flush=True)
            if public is not None:
                print(f"http://127.0.0.1:{public.server_port}/", flush=True)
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
