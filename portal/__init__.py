"""Private acquisition workspace. No publication or production catalog writes."""

from contextlib import contextmanager, closing
import re
import os
from pathlib import Path
import sqlite3
import time
import uuid

from capture import blob, digest
from .editorial import Editorial, SCHEMA, fields
from .download import validate_url, download
from . import production

LIMIT = 128 * 1024 * 1024


def label(value, limit=300):
    if (
        not isinstance(value, str)
        or not 0 < len(value.strip()) <= limit
        or not value.isprintable()
    ):
        raise ValueError("请检查必填字段及长度")
    value.encode("utf8")
    return value.strip()


class Workspace(Editorial):
    def __init__(self, store):
        self.root = Path(store).resolve() / "maintenance"
        self.tmp = self.root / "incoming"
        self.tmp.mkdir(parents=True, exist_ok=True)
        with self.db() as db:
            db.executescript(
                SCHEMA
                + production.SCHEMA
                + """
                CREATE TABLE IF NOT EXISTS sources(
                    id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, language TEXT NOT NULL,
                    terms TEXT NOT NULL, url TEXT NOT NULL, days INTEGER NOT NULL,
                    checked INTEGER, due INTEGER);
                CREATE TABLE IF NOT EXISTS tasks(
                    id INTEGER PRIMARY KEY, source INTEGER NOT NULL REFERENCES sources,
                    terms TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL,
                    ticket TEXT UNIQUE NOT NULL, state TEXT DEFAULT 'queued',
                    created INTEGER NOT NULL, finished INTEGER, attempts INTEGER DEFAULT 0,
                    received INTEGER DEFAULT 0, total INTEGER, etag TEXT,
                    sha256 TEXT, duplicate INTEGER, error TEXT);
                CREATE TABLE IF NOT EXISTS reviews(
                    id INTEGER PRIMARY KEY, task INTEGER NOT NULL REFERENCES tasks,
                    title TEXT NOT NULL, locator TEXT NOT NULL, note TEXT NOT NULL,
                    decision TEXT NOT NULL, created INTEGER NOT NULL);
                CREATE INDEX IF NOT EXISTS history ON reviews(task,id);
                CREATE INDEX IF NOT EXISTS queue ON tasks(state,id);
                CREATE INDEX IF NOT EXISTS assets ON tasks(sha256);
                CREATE UNIQUE INDEX IF NOT EXISTS pending_urls ON tasks(source,target)
                    WHERE kind='url' AND state IN ('queued','running');
            """
            )

    @contextmanager
    def db(self):
        with (
            closing(sqlite3.connect(self.root / "drafts.sqlite", timeout=15)) as db,
            db,
        ):
            db.row_factory = sqlite3.Row
            db.execute("PRAGMA foreign_keys=ON")
            yield db

    def source(self, name, language, terms, days, url="", id=None):
        name, language, terms = label(name), label(language), label(terms, 2000)
        if url:
            validate_url(url)
        if type(days) is not int or not 0 <= days <= 3650 or (days and not url):
            raise ValueError("定期检查需填写网址，周期为 1 至 3650 天，0 表示手动")
        due = int(time.time()) if days else None
        with self.db() as db:
            args = (name, language, terms, url, days, due)
            if id is None:
                return db.execute(
                    "INSERT INTO sources(name,language,terms,url,days,due) VALUES(?,?,?,?,?,?)",
                    args,
                ).lastrowid
            if not db.execute(
                """UPDATE sources SET name=?,language=?,terms=?,url=?,days=?,due=?,
                              checked=CASE WHEN url=? THEN checked END WHERE id=?""",
                (*args, url, id),
            ).rowcount:
                raise ValueError("来源不存在")
            return id

    @staticmethod
    def enqueue(db, source, kind, target, ticket, total=None):
        row = db.execute("SELECT terms FROM sources WHERE id=?", (source,)).fetchone()
        if not row:
            raise ValueError("请选择来源")
        return db.execute(
            """INSERT INTO tasks(source,terms,kind,target,ticket,total,created)
                          VALUES(?,?,?,?,?,?,?)""",
            (source, row[0], kind, target, ticket, total, int(time.time())),
        ).lastrowid

    def submit(self, source, url):
        validate_url(url)
        with self.db() as db:
            return self.enqueue(db, source, "url", url, uuid.uuid4().hex)

    def upload(self, source, name, stream, size):
        # User-supplied names are labels only. Only server tickets become paths.
        name = label(name, 1024)
        if not 0 < size <= LIMIT:
            raise ValueError("文件大小须在 1 字节至 128 MiB 之间")
        ticket = uuid.uuid4().hex
        path = self.tmp / ticket
        try:
            with path.open("xb") as file:
                left = size
                while left:
                    chunk = stream.read(min(262144, left))
                    if not chunk:
                        raise ValueError("上传中断，请重新上传")
                    file.write(chunk)
                    left -= len(chunk)
                file.flush()
                os.fsync(file.fileno())
            with self.db() as db:
                return self.enqueue(db, source, "file", name, ticket, size)
        except Exception:
            path.unlink(missing_ok=True)
            raise

    def retry(self, id):
        with self.db() as db:
            if not db.execute(
                """UPDATE tasks SET state='queued',error=NULL,finished=NULL
                              WHERE id=? AND state='failed'""",
                (id,),
            ).rowcount:
                raise ValueError("只能重试失败项")

    def snapshot(self):
        with self.db() as db:
            db.execute("BEGIN")
            result = {
                table: [
                    dict(row)
                    for row in db.execute(f"SELECT * FROM {table} ORDER BY id DESC")
                ]
                for table in (
                    "sources",
                    "tasks",
                    "reviews",
                    "extracts",
                    "gaps",
                    "editions",
                    "mappings",
                )
            }
            result["notes"] = [
                dict(row)
                for row in db.execute(
                    "select * from worknotes where id in (select max(id) from worknotes group by scope,item) order by id desc"
                )
            ]
            result["submissions"] = [
                dict(row)
                for row in db.execute(
                    """select s.id,project,reason,s.created,decision,note,reviewed,title,
                json_array_length(snapshot,'$.adopted') as adopted from submissions s
                join projects p on p.id=s.project order by s.id desc"""
                )
            ]
            return result

    def original(self, task):
        with self.db() as db:
            row = db.execute(
                "SELECT sha256 FROM tasks WHERE id=? AND state='draft'", (task,)
            ).fetchone()
        if not row or not re.fullmatch("[a-f0-9]{64}", row[0]):
            raise ValueError("无可供复核的原件")
        path = blob(self.root, row[0])
        if path.resolve() != path or not path.is_file() or digest(path) != row[0]:
            raise ValueError("原件缺失或校验失败")
        return path

    def review(
        self,
        task,
        previous,
        title,
        locator,
        note,
        decision,
        metadata=None,
        mapping=None,
    ):
        if decision not in ("checked", "conflict", "rejected"):
            raise ValueError("审核结论无效")
        with self.db() as db:
            if not db.execute(
                "SELECT 1 FROM tasks WHERE id=? AND kind='catalog'", (task,)
            ).fetchone():
                self.original(task)
        import json

        info = fields(metadata or {})
        values = label(title), label(locator, 800), label(note, 2000)
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            latest = db.execute(
                "SELECT max(id) FROM reviews WHERE task=?", (task,)
            ).fetchone()[0]
            if latest != previous:
                raise ValueError("记录已更新，请重新打开复核")
            rid = db.execute(
                "INSERT INTO reviews(task,title,locator,note,decision,created) VALUES(?,?,?,?,?,?)",
                (task, *values, decision, int(time.time())),
            ).lastrowid

            db.execute(
                "INSERT INTO extracts VALUES(?,?)",
                (rid, json.dumps(info, ensure_ascii=False)),
            )
            if mapping:
                production.register_table(
                    self, db, rid, info["table"], mapping, decision
                )
            return rid

    def recover(self):
        # Called once by the sole worker while it owns the OS lock.
        with self.db() as db:
            db.execute("UPDATE tasks SET state='queued' WHERE state='running'")
            pending = {
                r[0]
                for r in db.execute("SELECT ticket FROM tasks WHERE state!='draft'")
            }
        # No HTTP uploads are accepted until startup recovery has completed.
        for path in self.tmp.iterdir():
            if re.fullmatch("[a-f0-9]{32}", path.name) and path.name not in pending:
                path.unlink(missing_ok=True)

    def claim(self):
        now = int(time.time())
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            for src in db.execute(
                "SELECT * FROM sources WHERE due<=?", (now,)
            ).fetchall():
                busy = db.execute(
                    """SELECT 1 FROM tasks WHERE source=? AND kind='url'
                                  AND target=? AND state IN ('queued','running')""",
                    (src["id"], src["url"]),
                ).fetchone()
                if not busy:
                    self.enqueue(db, src["id"], "url", src["url"], uuid.uuid4().hex)
                db.execute(
                    "UPDATE sources SET due=? WHERE id=?",
                    (now + src["days"] * 86400, src["id"]),
                )
            return db.execute("""UPDATE tasks SET state='running', attempts=attempts+1
                              WHERE id=(SELECT min(id) FROM tasks WHERE state='queued') RETURNING *""").fetchone()

    def step(self):
        task = self.claim()
        if task is None:
            return False
        id = task["id"]
        temp = self.tmp / task["ticket"]

        def progress(count, total, etag):
            with self.db() as db:
                db.execute(
                    "UPDATE tasks SET received=?,total=?,etag=? WHERE id=?",
                    (count, total, etag, id),
                )

        try:
            key = task["sha256"]
            if key is None:
                if task["kind"] == "url":
                    download(task, temp, LIMIT, progress)
                size = temp.stat().st_size
                if task["kind"] == "file" and size != task["total"]:
                    raise ValueError("暂存文件不完整")
                key = digest(temp)
                # Write the destination key before moving. Either side of a crash
                # can now be verified without requesting a newer remote version.
                with self.db() as db:
                    db.execute("UPDATE tasks SET sha256=? WHERE id=?", (key, id))
            elif temp.exists() and digest(temp) != key:
                raise ValueError("暂存文件摘要不符")
            dest = blob(self.root, key)
            dest.parent.mkdir(parents=True, exist_ok=True)
            if dest.exists():
                if digest(dest) != key:
                    raise ValueError("本地副本损坏，请核查原件")
            else:
                temp.replace(dest)
            size = dest.stat().st_size
            with self.db() as db:
                db.execute(
                    """UPDATE tasks SET state='draft',sha256=?,received=?,total=?,
                           duplicate=EXISTS(SELECT 1 FROM tasks WHERE sha256=? AND state='draft'),finished=? WHERE id=?""",
                    (key, size, size, key, int(time.time()), id),
                )
        except Exception as error:
            with self.db() as db:
                db.execute(
                    "UPDATE tasks SET state='failed',error=?,finished=? WHERE id=?",
                    (f"{type(error).__name__} {error}"[:500], int(time.time()), id),
                )
        else:
            temp.unlink(missing_ok=True)
        if task["kind"] == "url":
            with self.db() as db:
                db.execute(
                    "UPDATE sources SET checked=? WHERE id=? AND (url=? OR url='')",
                    (int(time.time()), task["source"], task["target"]),
                )
        return True
