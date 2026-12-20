"""Reviewed acquisitions, collection gaps and atomic local editions."""

import csv
import io
import hashlib
import json
import re
import time
import uuid
import zipfile
from pathlib import Path
from urllib.parse import urlsplit
from holdings import original, published
from .download import validate_url

SCHEMA = """
CREATE TABLE IF NOT EXISTS extracts(id INTEGER PRIMARY KEY REFERENCES reviews,fields TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS gaps(id INTEGER PRIMARY KEY, source INTEGER NOT NULL REFERENCES sources,
title TEXT NOT NULL, region TEXT, topic TEXT, year INTEGER, status TEXT NOT NULL, url TEXT,
task INTEGER REFERENCES tasks, UNIQUE(source,title,region,topic,year));
CREATE TABLE IF NOT EXISTS editions(id INTEGER PRIMARY KEY,record TEXT NOT NULL,
review INTEGER REFERENCES reviews,action TEXT NOT NULL,payload TEXT NOT NULL,reason TEXT NOT NULL,created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS record_versions ON editions(record,id DESC);
"""


def required(value):
    if (
        not isinstance(value, str)
        or not value.strip()
        or not value.isprintable()
        or len(value) > 800
    ):
        raise ValueError("请检查必填项或长度")
    return value.strip()


def number(v, limit, convert=int):
    if v in (None, ""):
        return None
    if isinstance(v, bool) or convert is int and isinstance(v, float):
        raise ValueError("格式错误")
    n = convert(v)
    if not -limit <= n <= limit:
        raise ValueError("年代或坐标越界")
    return n


def fields(values):
    result = {}
    for k in (
        "region",
        "topic",
        "kind",
        "aliases",
        "objects",
        "text",
        "table",
        "record",
    ):
        s = values.get(k, "")
        if (
            not isinstance(s, str)
            or len(s) > (100000 if k in ("text", "table") else 800)
            or "\x00" in s
        ):
            raise ValueError("字段过长或包含无效字符")
        result[k] = s.strip()
    if result["record"] and not re.fullmatch("WL-[1-9][0-9]*", result["record"]):
        raise ValueError("关联编号无效")
    for k in ("year", "issued"):
        result[k] = number(values.get(k), 9999)
    result["lat"] = number(values.get("lat"), 90, float)
    result["lon"] = number(values.get("lon"), 180, float)
    if (result["lon"] is None) != (result["lat"] is None):
        raise ValueError("请同时输入经纬度")
    if result["table"]:
        try:
            rows = list(csv.reader(io.StringIO(result["table"]), strict=True))
        except csv.Error as exc:
            raise ValueError("CSV 无效") from exc
        if (
            len(rows) < 2
            or not rows[0]
            or len(set(rows[0])) != len(rows[0])
            or not all(x.strip() for x in rows[0])
            or any(len(r) != len(rows[0]) for r in rows)
        ):
            raise ValueError("表格需有唯一非空列名与等长数据行")
    result["access"] = values.get("access", "catalog")
    if result["access"] not in ("catalog", "text", "file"):
        raise ValueError("范围无效")
    if result["access"] != "catalog" and values.get("authorized") is not True:
        raise ValueError("必须确认分发权限")
    return result


def public_record(ws, db, review):
    r = db.execute(
        """SELECT r.*,t.source,t.kind AS method,t.target,t.terms,t.sha256,t.total,
        s.name,s.language,s.url,s.terms AS current_terms,e.fields FROM reviews r JOIN tasks t ON r.task=t.id
        JOIN sources s ON s.id=t.source LEFT JOIN extracts e ON r.id=e.id
        WHERE r.id=? AND r.decision='checked' AND r.id=(SELECT max(id) FROM reviews WHERE task=r.task)""",
        (review,),
    ).fetchone()
    if not r:
        raise ValueError("只能发布最新已核对资料")
    doc = json.loads(r["fields"]) if r["fields"] else fields({})
    linked = doc.pop("record")
    key = linked or f"WL-{r['task']}"
    if (
        linked
        and not db.execute("SELECT 1 FROM editions WHERE record=?", (key,)).fetchone()
    ):
        raise ValueError("更正目标不存在")
    access = doc["access"]
    if access != "catalog":
        if r["terms"] != r["current_terms"] or re.search(
            "仅限?本地|限制分发|受限|禁止|待核|未授权|不可分发|不得|restricted|private|internal",
            r["terms"],
            re.I,
        ):
            raise ValueError("授权受限或已变更，仅可发布目录")
        if r["method"] == "catalog":
            raise ValueError("书目登记没有原件，请上传后关联原编号")
        ws.original(r["task"])
        if access == "text" and not (doc["text"] or doc["table"]):
            raise ValueError("没有可发布的正文或表格")
    else:
        doc.update(text="", table="")
    doc.update(
        id=key,
        title=r["title"],
        locator=r["locator"],
        source=r["name"],
        language=r["language"],
        terms=r["terms"],
        url=r["target"] if r["method"] == "url" else r["url"],
        kind=doc["kind"] or "文献",
        size=r["total"] if access == "file" else 0,
        sha256=r["sha256"] if access == "file" else "",
        filename=Path(
            urlsplit(r["target"]).path if r["method"] == "url" else r["target"]
        ).name
        if access == "file"
        else "",
    )
    return doc


class Editorial:
    def bibliography(self, source, title):
        with self.db() as db:
            task = self.enqueue(
                db, source, "catalog", required(title), uuid.uuid4().hex
            )
            db.execute(
                "UPDATE tasks SET state='draft',finished=? WHERE id=?",
                (int(time.time()), task),
            )
            return task

    def gap(
        self, source, title, status, region="", topic="", year=None, url="", id=None
    ):
        if status not in ("未采集", "未出版", "无法取得", "待核实"):
            raise ValueError("缺口状态错误")
        if url:
            validate_url(url)
        args = (
            source,
            required(title),
            required(region) if region else "",
            required(topic) if topic else "",
            number(year, 9999),
            status,
            url,
        )
        with self.db() as db:
            if id is None:
                return db.execute(
                    "INSERT INTO gaps(source,title,region,topic,year,status,url) VALUES(?,?,?,?,?,?,?)",
                    args,
                ).lastrowid
            if not db.execute(
                "UPDATE gaps SET source=?,title=?,region=?,topic=?,year=?,status=?,url=? WHERE id=?",
                (*args, id),
            ).rowcount:
                raise ValueError("缺口不存在")
            return id

    def collect(self, id):
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute(
                "SELECT g.*,s.url AS fallback FROM gaps g JOIN sources s ON s.id=g.source WHERE g.id=?",
                (id,),
            ).fetchone()
            if not row or row["status"] == "未出版":
                raise ValueError("缺口不存在或尚未出版")
            url = row["url"] or row["fallback"]
            if not url:
                raise ValueError("请先填写补采网址")
            validate_url(url)
            task = self.enqueue(db, row["source"], "url", url, uuid.uuid4().hex)
            db.execute("UPDATE gaps SET task=? WHERE id=?", (task, id))
            return task

    def edition(self, reason, review=None, withdraw=None, confirm=None):
        if bool(review) == bool(withdraw):
            raise ValueError("请选择一条资料或撤回编号")
        reason = required(reason)
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            doc = public_record(self, db, review) if review else {}
            key = doc.get("id", withdraw)
            old = db.execute(
                "SELECT * FROM editions WHERE record=? ORDER BY id DESC LIMIT 1", (key,)
            ).fetchone()
            if not review and (not old or old["action"] == "withdraw"):
                raise ValueError("没有可撤回版本")
            if review and old and old["review"] == review:
                raise ValueError("该复核版本已发布")
            if (
                review
                and db.execute(
                    "SELECT 1 FROM editions WHERE review=?", (review,)
                ).fetchone()
            ):
                raise ValueError("需重新复核")
            previous = json.loads(old["payload"]) if old else {}
            action = ("correct" if previous else "add") if review else "withdraw"
            preview = dict(
                record=key,
                action=action,
                previous=old["id"] if old else None,
                review=review,
                reason=reason,
                title=(doc or previous)["title"],
                terms=(doc or previous)["terms"],
                access=doc.get("access", "none"),
                changes=sorted(
                    k
                    for k in previous.keys() | doc.keys()
                    if k != "created" and previous.get(k) != doc.get(k)
                ),
            )
            token = hashlib.sha256(
                json.dumps([preview, doc], sort_keys=True).encode()
            ).hexdigest()
            if confirm is None:
                return dict(preview, confirm=token)
            if confirm != token:
                raise ValueError("预览已过期，请重新核对")
            now = int(time.time())
            if doc:
                doc["created"] = now
            return db.execute(
                "INSERT INTO editions(record,review,action,payload,reason,created) VALUES(?,?,?,?,?,?)",
                (key, review, action, json.dumps(doc, ensure_ascii=False), reason, now),
            ).lastrowid

    def package(self, stream, since=0):
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            version = db.execute("SELECT coalesce(max(id),0) FROM editions").fetchone()[
                0
            ]
            if not 0 <= since <= version:
                raise ValueError("版本范围无效")
            changes = [
                dict(r)
                for r in db.execute(
                    "SELECT id,record,action,created FROM editions WHERE id>? ORDER BY id",
                    (since,),
                )
            ]
            docs = [d for d in published(self.root.parent) if d["version"] > since]
            hashes = {}
            with zipfile.ZipFile(stream, "w", zipfile.ZIP_DEFLATED) as z:

                def write(name, obj):
                    raw = json.dumps(obj, ensure_ascii=False, sort_keys=True).encode()
                    hashes[name] = hashlib.sha256(raw).hexdigest()
                    z.writestr(name, raw)

                write("records.json", docs)
                write("changes.json", changes)
                for doc in docs:
                    if doc["access"] == "file":
                        name = "objects/" + doc["sha256"]
                        if name not in hashes:
                            z.write(original(self.root.parent, doc["id"]), name)
                            hashes[name] = doc["sha256"]
                write(
                    "manifest.json",
                    dict(
                        version=version,
                        since=since,
                        sha256=hashes,
                        fields="id 稳定编号，year 描述年份，issued 出版年份，lat/lon 纬度与经度（度），locator 原件位置，terms 使用限制。按版本顺序移除 changes 中变动的编号，再导入 records。",
                    ),
                )
        stream.seek(0)
