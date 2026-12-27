"""Private production work. Nothing here modifies a release or grants reader access."""

from decimal import Decimal, localcontext
import hashlib
import json
import time

from catalogue import BASE, metadata, observations, selection
from .editorial import required
from .standardize import preview

SCHEMA = """
CREATE TABLE IF NOT EXISTS mappings(
 id INTEGER PRIMARY KEY REFERENCES reviews, settings TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS candidates(
 id INTEGER PRIMARY KEY, review INTEGER NOT NULL REFERENCES reviews,
 region TEXT NOT NULL, metric TEXT NOT NULL, year INTEGER NOT NULL, payload TEXT NOT NULL,
 UNIQUE(review,region,metric,year));
CREATE INDEX IF NOT EXISTS by_cell ON candidates(region,metric,year);
CREATE TABLE IF NOT EXISTS worknotes(
 id INTEGER PRIMARY KEY, scope TEXT NOT NULL, item TEXT NOT NULL, content TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS worknote_log ON worknotes(scope,item,id);
CREATE TABLE IF NOT EXISTS projects(
 id INTEGER PRIMARY KEY, title TEXT NOT NULL UNIQUE, config TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS choices(
 id INTEGER PRIMARY KEY, project INTEGER NOT NULL REFERENCES projects, region TEXT NOT NULL,
 metric TEXT NOT NULL, year INTEGER NOT NULL, decision TEXT NOT NULL, reason TEXT NOT NULL,
 candidate TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS cell_log ON choices(project,region,metric,year,id);
CREATE TABLE IF NOT EXISTS submissions(
 id INTEGER PRIMARY KEY, project INTEGER NOT NULL REFERENCES projects, reason TEXT NOT NULL,
 snapshot TEXT NOT NULL, created INTEGER NOT NULL,
 decision TEXT, note TEXT, reviewed INTEGER);
CREATE TABLE IF NOT EXISTS calculations(
 id INTEGER PRIMARY KEY, project INTEGER NOT NULL REFERENCES projects,
 numerator INTEGER REFERENCES choices, denominator INTEGER REFERENCES choices,
 value TEXT NOT NULL, created INTEGER NOT NULL, UNIQUE(numerator,denominator));
"""


def pack(x):
    return json.dumps(
        x, ensure_ascii=False, sort_keys=True, allow_nan=False, separators=(",", ":")
    )


def stamp(x):
    return hashlib.sha256(pack(x).encode()).hexdigest()


def now():
    return int(time.time())


def register_table(ws, db, rid, table, mapping, decision):
    data = preview(ws, table, mapping)
    if data["errors"] and decision == "checked":
        raise ValueError(data["errors"][0])
    db.execute("insert into mappings values(?,?)", (rid, pack(mapping)))
    if decision == "checked":
        db.executemany(
            "insert into candidates(review,region,metric,year,payload) values(?,?,?,?,?)",
            [(rid, r["region"], r["metric"], r["year"], pack(r)) for r in data["rows"]],
        )


def note(ws, scope, item, content, previous=None):
    """Optimistic local drafts and notes, separate from immutable review versions."""
    if scope not in (
        "source",
        "task",
        "template",
        "outline",
        "feedback",
        "collection",
        "project",
        "rule",
        "request",
    ):
        raise ValueError("记录类型无效")
    item = required(item)
    if not isinstance(content, dict) or len(pack(content)) > 300000:
        raise ValueError("记录无效或过长")
    with ws.db() as db:
        db.execute("begin immediate")
        latest = db.execute(
            "select max(id) from worknotes where scope=? and item=?", (scope, item)
        ).fetchone()[0]
        if scope == "outline":
            project_id = int(item)
            project_data = build(ws, db, details(db, project_id))
            validate_links(ws, db, project_data, content)
        if latest != previous:
            raise ValueError("其他窗口已保存新版本，请刷新后重新核对")
        return db.execute(
            "insert into worknotes(scope,item,content,created) values(?,?,?,?)",
            (scope, item, pack(content), now()),
        ).lastrowid


def project(ws, title, regions, metrics, years, cover="industry", description=""):
    def unique(values, limit):
        if not isinstance(values, list) or not 1 <= len(values) <= limit:
            raise ValueError(f"各项范围须为 1 至 {limit} 项")
        return list(dict.fromkeys(values))

    regions = unique(regions, 300)
    years = unique(years, 100)
    metrics = unique(metrics, 60)
    for x in regions + metrics:
        if len(required(x)) > 100 or x.strip() != x:
            raise ValueError("请检查地区或指标")
    if any(type(y) is not int or not 1 <= y <= 9999 for y in years):
        raise ValueError("请填写有效年份")
    if len(regions) * len(years) * len(metrics) > 10000:
        raise ValueError("项目超过 10,000 个单元格，请按批次拆分")
    if cover not in ("industry", "population", "forest", "airport"):
        raise ValueError("请检查封面")
    with ws.db() as db:
        meta = dimensions(ws, db)
        defs = {d["id"]: d for d in meta["metrics"]}
        if not set(metrics) <= defs.keys():
            raise ValueError("请先在资料加工中核对相应指标和单位")
        config = dict(
            regions=regions,
            metrics=[defs[m] for m in metrics],
            years=sorted(years),
            cover=cover,
            description=required(description) if description else "",
        )
        return db.execute(
            "insert into projects(title,config,created) values(?,?,?)",
            (required(title), pack(config), now()),
        ).lastrowid


CHECKED = """ from candidates c join reviews r on r.id=c.review
 join tasks t on t.id=r.task join sources s on s.id=t.source
 where r.id=(select max(id) from reviews where task=r.task) and r.decision='checked' """


def dimensions(ws, db):
    with selection(ws.root.parent) as base:
        result = metadata(base)
    defs = {m["id"]: m for m in result["metrics"]}
    years = set(result["years"])
    for row in db.execute("select c.region,c.year,c.payload" + CHECKED):
        d = json.loads(row["payload"])
        years.add(row["year"])
        result["regions"].setdefault(row["region"], row["region"])
        defs.setdefault(
            d["metric"],
            dict(
                id=d["metric"],
                label=d["label"],
                unit=d["unit"],
                domain=0,
                source="馆内加工",
            ),
        )
    result.update(metrics=list(defs.values()), years=sorted(years, reverse=True))
    return result


def setup(ws):
    with ws.db() as db:
        return dimensions(ws, db)


def details(db, ident):
    row = db.execute("select * from projects where id=?", (ident,)).fetchone()
    if not row:
        raise ValueError("项目不存在")
    return dict(
        id=row["id"],
        title=row["title"],
        created=row["created"],
        **json.loads(row["config"]),
    )


def coord(row):
    return row["region"], row["metric"], row["year"]


def choice(row):
    return dict(row, candidate=json.loads(row["candidate"]))


def options(ws, db, p):
    metrics = {m["id"]: m for m in p["metrics"]}
    cells = {(r, m, y): [] for r in p["regions"] for m in metrics for y in p["years"]}
    with selection(ws.root.parent) as base:
        # A project fixes its *target* unit. A replacement selection may change
        # the source unit, methodology or release even when the number is equal.
        current = (
            {
                k: json.loads(v)
                for k, v in base.execute(
                    "select id,metadata from definition where id in (select value from json_each(?))",
                    (pack(list(metrics)),),
                )
            }
            if base is not None
            else {}
        )
        for row in observations(base, list(metrics), p["regions"], p["years"]):
            spec = current.get(row["metric"])
            if not spec:
                continue
            own = row["source"] == spec.get("source")
            row.update(
                unit=spec["unit"],
                definitionVersion=stamp(
                    {
                        key: spec.get(key)
                        for key in (
                            "label",
                            "unit",
                            "description",
                            "provider",
                            "release",
                            "source",
                            "terms",
                            "url",
                            "file",
                            "sha",
                            "doc",
                            "doc_sha",
                        )
                    }
                ),
                version=spec.get("release") if own else BASE,
                locator=row["evidence"]
                or f"{row['metric']} · {row['region']} · {row['year']}",
            )
            if row["value"] is not None:
                cells[coord(row)].append(row)
    for r in db.execute(
        """select c.payload,c.review,t.id task,t.sha256,r.locator,s.name source,
        t.terms,s.terms current_terms,r.title,r.created"""
        + CHECKED
        + " and c.metric in (select value from json_each(?)) order by c.id desc",
        (pack(list(metrics)),),
    ):
        x = json.loads(r["payload"])
        key = coord(x)
        if key not in cells:
            continue
        x.update({k: r[k] for k in r.keys() if k != "payload"})
        x.update(kind="reviewed", version="复核 #" + str(r["review"]))
        cells[key].append(x)
    for values in cells.values():
        for value in values:
            value["key"] = stamp(value)
    return cells


def build(ws, db, p):
    records = options(ws, db, p)
    latest = {}
    for row in db.execute(
        """select * from choices where id in
         (select max(id) from choices where project=? group by region,metric,year)""",
        (p["id"],),
    ):
        latest[coord(row)] = choice(row)
    rows = []
    count = dict(gap=0, pending=0, draft=0, adopted=0, stale=0)
    units = {m["id"]: m["unit"] for m in p["metrics"]}
    for (r, m, y), items in records.items():
        last = latest.get((r, m, y))
        current = next(
            (
                item
                for item in items
                if last and item["key"] == last["candidate"].get("key")
            ),
            None,
        )
        valid = [i for i in items if i["unit"] == units[m]]
        state = "pending" if valid else "gap"
        if last and last["decision"] != "revoke":
            state = last["decision"] if current and current in valid else "stale"
        count[state] += 1
        rows.append(
            dict(region=r, metric=m, year=y, state=state, candidates=items, latest=last)
        )
    return dict(project=p, rows=rows, count=count)


def matrix(ws, project):
    with ws.db() as db:
        db.execute("begin")
        data = build(ws, db, details(db, project))
        data["history"] = [
            choice(row)
            for row in db.execute(
                "select * from choices where project=? order by id desc", (project,)
            )
        ]
        data["calculations"] = calculations(ws, db, project)
        return data


def projects(ws):
    with ws.db() as db:
        db.execute("begin")
        result = []
        for row in db.execute("select id from projects order by id desc"):
            p = details(db, row["id"])
            data = build(ws, db, p)
            result.append(dict(p, count=data["count"]))
        return result


def decide(ws, project, entries, decision, reason=""):
    if (
        decision not in ("draft", "adopted", "revoke")
        or not isinstance(entries, list)
        or not 1 <= len(entries) <= 500
    ):
        raise ValueError("每次请处理 1 至 500 项")
    if len(entries) > 1 and decision != "draft":
        raise ValueError("批量操作只能生成草稿")
    reason = required(reason) if reason or decision != "draft" else ""
    with ws.db() as db:
        db.execute("begin immediate")
        p = details(db, project)
        rows = {coord(r): r for r in build(ws, db, p)["rows"]}
        ids = []
        for item in entries:
            k = coord(item)
            row = rows.pop(k, None)
            if not row:
                raise ValueError("重复选择或超出项目范围")
            last = row["latest"]
            if (last and last["id"]) != item.get("previous"):
                raise ValueError("采用记录已变化，请重新打开核验")
            chosen = next(
                (v for v in row["candidates"] if v["key"] == item.get("key")), None
            )
            if decision == "revoke":
                if not last or last["decision"] == "revoke":
                    raise ValueError("还没有可撤销的采用记录")
                chosen = last["candidate"]
            elif (
                not chosen
                or chosen["unit"]
                != next(d for d in p["metrics"] if d["id"] == k[1])["unit"]
            ):
                raise ValueError("候选已更新或单位不匹配，请重新核对")
            elif decision == "draft" and last and last["decision"] == "adopted":
                raise ValueError("已采用项需单独修订")
            if len(entries) > 1 and len(row["candidates"]) != 1:
                raise ValueError("多候选项目请逐项核验")
            ids.append(
                db.execute(
                    """insert into choices(project,region,metric,year,decision,reason,candidate,created)
                                   values(?,?,?,?,?,?,?,?)""",
                    (project, *k, decision, reason, pack(chosen), now()),
                ).lastrowid
            )
        return ids


def active(ws, db, ident):
    last = db.execute("select project from choices where id=?", (ident,)).fetchone()
    if not last:
        return None
    return next(
        (
            r["latest"]
            for r in build(ws, db, details(db, last[0]))["rows"]
            if r["state"] == "adopted" and r["latest"]["id"] == ident
        ),
        None,
    )


def calculate(ws, project, numerator, denominator):
    with ws.db() as db:
        db.execute("begin immediate")
        a, b = active(ws, db, numerator), active(ws, db, denominator)
        if (
            not a
            or not b
            or a["project"] != project
            or a["metric"] != "NV.IND.MANF.CD"
            or b["metric"] != "SP.POP.TOTL"
            or a["candidate"]["unit"] != "当年美元"
            or b["candidate"]["unit"] != "人"
            or (a["region"], a["year"]) != (b["region"], b["year"])
        ):
            raise ValueError(
                "请先采用同地区、同年的制造业增加值（当年美元）和人口（人）"
            )
        x, y = [Decimal(str(i["candidate"]["value"])) for i in (a, b)]
        if y <= 0:
            raise ValueError("人口分母须大于零")
        with localcontext() as context:
            context.prec = 28
            value = str(x / y)
        db.execute(
            "insert or ignore into calculations(project,numerator,denominator,value,created) values(?,?,?,?,?)",
            (project, numerator, denominator, value, now()),
        )
        return value


def calculations(ws, db, project):
    result = []
    sources = {}
    for row in db.execute(
        "select * from calculations where project=? order by id desc", (project,)
    ):
        inputs = []
        for key in ("numerator", "denominator"):
            item = choice(
                db.execute("select * from choices where id=?", (row[key],)).fetchone()
            )
            pid = item["project"]
            if pid not in sources:
                sources[pid] = {
                    r["latest"]["id"]
                    for r in build(ws, db, details(db, pid))["rows"]
                    if r["state"] == "adopted"
                }
            inputs.append(dict(item, current=item["id"] in sources[pid]))
        result.append(
            dict(row, inputs=inputs, current=all(i["current"] for i in inputs))
        )
    return result


def validate_links(ws, db, data, outline):
    """Citations bind to one adoption or calculation, never to a moving cell."""

    def identifiers(field):
        values = outline.get(field, [])
        if (
            not isinstance(values, list)
            or any(type(v) is not int for v in values)
            or len(set(values)) != len(values)
        ):
            raise ValueError("请检查专题引用")
        return values

    approved = {
        row["latest"]["id"] for row in data["rows"] if row["state"] == "adopted"
    }
    if not set(identifiers("references")).issubset(approved):
        raise ValueError("专题引用的采用记录已变化，请在专题编排中重新核对")
    selected = identifiers("derived")
    if not selected:
        return []
    valid = {
        x["id"]: x for x in calculations(ws, db, data["project"]["id"]) if x["current"]
    }
    if not set(selected).issubset(valid):
        raise ValueError("专题引用的试算已失效，请核对输入并重新编排")
    return [
        dict(
            valid[key],
            unit="美元/人",
            formula="NV.IND.MANF.CD / SP.POP.TOTL",
            kind="derived_from_official"
            if all(
                item["candidate"].get("kind") == "official_annual"
                for item in valid[key]["inputs"]
            )
            else "derived",
            status="本地试算，仅供核验",
        )
        for key in selected
    ]


def snapshot(ws, db, project):
    data = build(ws, db, details(db, project))
    adopted = [r["latest"] for r in data["rows"] if r["state"] == "adopted"]
    if not adopted:
        raise ValueError("请先核验并采用至少一个数值")
    row = db.execute(
        "select id,content from worknotes where scope='outline' and item=? order by id desc limit 1",
        (str(project),),
    ).fetchone()
    content = json.loads(row[1]) if row else {}
    return dict(
        project=data["project"],
        count=data["count"],
        adopted=adopted,
        calculations=validate_links(ws, db, data, content),
        outline=dict(id=row[0], content=content) if row else None,
    )


def submit(ws, project, reason, confirm=None):
    with ws.db() as db:
        db.execute("begin immediate")
        reason = required(reason)
        data = snapshot(ws, db, project)
        if db.execute(
            "select 1 from submissions where project=? and decision is null", (project,)
        ).fetchone():
            raise ValueError("已有待审版本，请先处理")
        token = stamp([data, reason])
        if confirm is None:
            return dict(
                confirm=token,
                count=data["count"],
                adopted=len(data["adopted"]),
                calculations=len(data["calculations"]),
            )
        if confirm != token:
            raise ValueError("生产记录已变化，请重新预览")
        return db.execute(
            "insert into submissions(project,snapshot,reason,created) values(?,?,?,?)",
            (project, pack(data), reason, now()),
        ).lastrowid


def submission(ws, id, approved=False):
    with ws.db() as db:
        db.execute("begin")
        row = db.execute("select * from submissions where id=?", (id,)).fetchone()
        if not row or approved and row["decision"] != "passed":
            raise ValueError("没有审核通过的版本")
        current = is_current(ws, db, row)
        if approved and not current:
            raise ValueError("依据已变化，请重新提交审核")
        return dict(row, snapshot=json.loads(row["snapshot"]), current=current)


def is_current(ws, db, row):
    try:
        return row["snapshot"] == pack(snapshot(ws, db, row["project"]))
    except ValueError:
        return False


def resolve(ws, id, decision, note):
    if decision not in ("passed", "returned"):
        raise ValueError("审核结论错误")
    with ws.db() as db:
        db.execute("begin immediate")
        row = db.execute(
            "select * from submissions where id=? and decision is null", (id,)
        ).fetchone()
        if not row:
            raise ValueError("该版本已经处理")
        if decision == "passed" and not is_current(ws, db, row):
            raise ValueError("数据、采用依据或编排已变化，请退回后重新提交")
        db.execute(
            "update submissions set decision=?,note=?,reviewed=? where id=?",
            (decision, required(note), now(), id),
        )
        return id
