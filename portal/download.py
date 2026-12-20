"""Direct HTTPS only. Resolve once, then pin the validated address for TLS."""

from http.client import HTTPSConnection
from ipaddress import IPv4Address
import os
import re
import socket
import time
from urllib.parse import urlsplit


def validate_url(url):
    if (
        not isinstance(url, str)
        or not url.isascii()
        or len(url) > 4096
        or re.search(r"[\x00-\x20\x7f\\#]", url)
    ):
        raise ValueError("请输入编码后的 HTTPS 网址")
    parts = urlsplit(url)
    if (
        parts.scheme != "https"
        or not parts.hostname
        or parts.username is not None
        or parts.port not in (None, 443)
        or not re.fullmatch(r"[A-Za-z0-9.-]+", parts.hostname)
    ):
        raise ValueError("仅支持标准端口、无凭据的公网 HTTPS 网址")
    return parts


class DirectHTTPS(HTTPSConnection):
    def connect(self):
        records = socket.getaddrinfo(self.host, 443, socket.AF_INET, socket.SOCK_STREAM)
        addresses = [IPv4Address(row[4][0]) for row in records]
        if not addresses or any(
            not ip.is_global or ip.is_multicast or ip.is_reserved for ip in addresses
        ):
            raise ValueError("拒绝非公网地址")
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as raw:
            raw.settimeout(self.timeout)
            raw.connect((str(addresses[0]), 443))
            self.sock = self._context.wrap_socket(raw, server_hostname=self.host)


def download(task, path, limit, progress):
    parts = validate_url(task["target"])
    target = (parts.path or "/") + ("?" + parts.query if parts.query else "")
    tag = task["etag"]
    offset = path.stat().st_size if tag and path.exists() else 0
    if offset and offset == task["total"]:
        offset = 0
    headers = {"Range": f"bytes={offset}-", "If-Range": tag} if offset else {}
    conn = DirectHTTPS(parts.hostname, timeout=15)
    try:
        conn.request("GET", target, headers=headers)
        with conn.getresponse() as response:
            etag = response.getheader("ETag", "")
            if not re.fullmatch(r'"[!-~]{0,256}"', etag):
                etag = None
            if response.status == 206 and offset:
                match = re.fullmatch(
                    r"bytes (\d+)-(\d+)/(\d+)", response.getheader("Content-Range", "")
                )
                if not match or etag != tag:
                    raise ValueError("续传响应或文件标识无效")
                first, last, total = map(int, match.groups())
                if (
                    first != offset
                    or last != total - 1
                    or total <= offset
                    or task["total"] not in (None, total)
                ):
                    raise ValueError("续传范围不符")
            elif response.status == 200:
                offset, total = 0, response.length
            else:
                if response.status == 416:
                    progress(0, None, None)
                raise ValueError(f"HTTP {response.status}，请使用最终下载地址")
            if total is not None and not 0 < total <= limit:
                raise ValueError("下载为空或超过 128 MiB")
            start = time.monotonic()
            count = offset
            with path.open("ab" if offset else "wb") as file:
                progress(count, total, etag)
                while chunk := response.read1(262144):
                    count += len(chunk)
                    if (
                        count > limit
                        or (total and count > total)
                        or time.monotonic() - start > 600
                    ):
                        raise ValueError("下载超过大小或时间限制")
                    file.write(chunk)
                    if count // 1048576 != (count - len(chunk)) // 1048576:
                        progress(count, total, etag)
                file.flush()
                os.fsync(file.fileno())
                progress(count, total, etag)
            if not count or (total is not None and count != total):
                raise ValueError("下载不完整，请重试")
    finally:
        conn.close()
