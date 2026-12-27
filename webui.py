"""Only public application assets are reachable over HTTP."""

from http.server import BaseHTTPRequestHandler
from pathlib import Path


class LocalHandler(BaseHTTPRequestHandler):
    """A browser can abandon an in-flight read when the user changes pages."""

    def handle(self):
        try:
            super().handle()
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError):
            pass


ROOT = Path(__file__).resolve().parent
TYPES = {
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".html": "text/html; charset=utf-8",
}


def assets(site):
    def files(directory, prefix, extensions):
        return {
            prefix + p.name: p
            for p in (ROOT / directory).iterdir()
            if p.suffix in extensions and p.is_file() and not p.is_symlink()
        }

    return {
        "/": ROOT / site / "index.html",
        **files(site, "/", (".js", ".css")),
        **files("web", "/web/", (".js", ".css", ".svg")),
        **files("web/art", "/web/art/", (".webp",)),
    }


def read_asset(paths, url):
    path = paths[url]
    return path.read_bytes(), TYPES[path.suffix]
