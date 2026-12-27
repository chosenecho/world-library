"""Read-only loopback catalogue. SQLite owns a disposable index for the lifetime of this service."""

import argparse
from array import array
from bisect import bisect_right
import sys
from collections import Counter
import csv
import hashlib
from http.server import ThreadingHTTPServer
import io
import json
from pathlib import Path
import re
import shutil
import sqlite3
import tempfile
import threading
from urllib.parse import urlsplit, parse_qs, quote
import zipfile

from holdings import published, versions, original
from catalogue import BASE, boundaries, metadata, selection, series_id, statistics
from webui import LocalHandler, assets, read_asset

FIELDS = "region topic kind language source status".split()
GROUPS = {
    "books": "id like 'WL-%' and kind not in ('对象','地图','照片','音频','影像','视频','多媒体','事件','关系','统计序列','统计数据','遥感目录')",
    "stats": "kind in ('统计序列','统计数据','统计表')",
    "geo": "(lon is not null or kind in ('地图','空间数据','遥感目录','遥感估算'))",
    "objects": "kind='对象'",
    "events": "kind in ('关联记录','关系','事件','历史事件')",
    "media": "kind in ('照片','音频','影像','视频','多媒体','遥感目录')",
    "live": "id like 'WL-%'",
    "countries": "id like 'country:%'",
}
PAGE = 20
LOCAL = "仅限本地研究，按原来源条款使用，不得公开整包分发"
STATIC = assets("reader")


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


def year(value):
    match = re.fullmatch(r"(\d{4})(?:-\d\d-\d\d.*)?", str(value))
    return int(match[1]) if match else None


def intersects(geometry, box):
    """Segment clipping plus containment for areas enclosing the entire box."""
    west, south, east, north = box
    kind = geometry["type"]
    coords = geometry["coordinates"]

    def line(points):
        for (x, y, *_), (u, v, *_) in zip(points, points[1:]):
            lo, hi = 0, 1
            for a, b in [
                (x - u, x - west),
                (u - x, east - x),
                (y - v, y - south),
                (v - y, north - y),
            ]:
                if a < 0:
                    lo = max(lo, b / a)
                elif a > 0:
                    hi = min(hi, b / a)
                elif b < 0:
                    break
            else:
                if lo <= hi:
                    return True
        return False

    def polygon(rings):
        if any(line(r) for r in rings):
            return True
        return (
            sum(
                1
                for r in rings
                for (x, y, *_), (u, v, *_) in zip(r, r[1:])
                if (y > south) != (v > south)
                and west < x + (south - y) * (u - x) / (v - y)
            )
            % 2
            == 1
        )

    if kind == "Polygon":
        return polygon(coords)
    if kind == "MultiPolygon":
        return any(map(polygon, coords))
    if kind == "LineString":
        return line(coords)
    if kind == "MultiLineString":
        return any(map(line, coords))
    return True


def index_row(
    key,
    title,
    region,
    topic,
    kind,
    source,
    aliases="",
    start=None,
    end=None,
    issued=None,
    created=None,
    language="",
    status="可下载数据",
    point=None,
    bounds=None,
    geo=None,
    ref=None,
    body="",
):
    x, y = point or (None, None)
    text = " · ".join(
        str(s) for s in (title, aliases, key, topic, region, source, body) if s
    )
    return (
        key,
        title or key,
        region or "未知",
        topic or "未分类",
        kind or "其他",
        language or "未知",
        source or "未知",
        status,
        start,
        end or start,
        issued,
        created,
        x,
        y,
        *(bounds or (x, y, x, y)),
        geo,
        ref,
        text,
        text.casefold(),
    )


def title_key(text):
    return "".join(text.casefold().replace(" · ", "").split()).encode("utf8")


class Library:
    def __init__(self, store):
        self.store = Path(store).resolve()
        self.lock = threading.Lock()
        self.db = c = sqlite3.connect("", uri=True, check_same_thread=False)
        c.row_factory = sqlite3.Row
        # A private temporary database keeps the catalogue off the managed store.
        # Bound memory consumption when the browser and a large collection coexist.
        c.execute("pragma temp_store=file")
        c.execute("pragma cache_size=-32768")
        c.execute("pragma temp.cache_size=-16384")
        c.execute("""create table docs(id text primary key,title,region,topic,kind,language,
        source,status,year,last,issued,created,lon,lat,w,s,e,n,geo,ref,content,folded)""")
        self.insert = "insert into docs values(" + ",".join("?" * 22) + ")"
        self.static_facets = {k: Counter() for k in FIELDS + ["year", "issued"]}
        self.point_facets = {k: Counter() for k in self.static_facets}
        self.point_count = 0
        self.title_bytes = bytearray()
        self.offsets = array("I")
        self.names = {}
        self.defs = {}
        with selection(self.store) as source:
            self.meta = metadata(source)
        path = self.store / "releases" / BASE / "catalog.sqlite"
        if path.is_file():
            c.execute("attach ? as base", (path.as_uri() + "?mode=ro",))

            def indexed():
                for row in self.static_rows():
                    self.offsets.append(len(self.title_bytes))
                    self.title_bytes.extend(title_key(row[1]) + b"\0")
                    located = None not in row[12:14]
                    if located:
                        self.point_count += 1
                    for k, v in zip(self.static_facets, row[2:9] + row[10:11]):
                        if v is not None:
                            self.static_facets[k][v] += 1
                            if located:
                                self.point_facets[k][v] += 1
                    yield row

            c.executemany(self.insert, indexed())
        self.last_selection = None
        self.has_network = False
        if path.is_file():
            self.meta["mapUnits"] = {
                json.loads(props).get("unit"): code
                for code, props in c.execute(
                    "select entity,properties from base.feature where layer='world'"
                )
                if props
            }
            self.has_network = True
        self.fixed = c.execute("select count(*) from docs").fetchone()[0]
        c.execute(
            "create index by_point on docs(lon,lat) where lon is not null and lat is not null"
        )
        c.execute("create index by_metric on docs(ref) where kind='统计序列'")
        c.execute("create index by_region on docs(region,kind)")
        c.execute("create index by_title on docs(title)")
        c.execute("create index by_kind on docs(kind)")
        c.execute("create index by_topic on docs(topic)")
        c.commit()

    def static_rows(self):
        c = self.db
        aliases = {}
        alias_path = self.store / "releases" / BASE / "assets" / "alias.csv"
        if alias_path.is_file():
            with alias_path.open(encoding="utf-8-sig", newline="") as stream:
                for row in csv.DictReader(stream):
                    aliases.setdefault(row["entity"], []).append(row["alias"])
        for code, zh, en, local, admin in c.execute("select * from base.entity"):
            self.names[code] = " · ".join(
                dict.fromkeys(
                    filter(None, [zh, en, local, admin, *aliases.get(code, [])])
                )
            )
            yield index_row(
                "country:" + code,
                zh,
                code,
                "国家与地区",
                "对象",
                "实体目录",
                self.names[code],
            )
        self.defs = {
            i: json.loads(v) for i, v in c.execute("select * from base.definition")
        }
        for region, metric, source, a, b in c.execute(
            "select entity,metric,source,min(year),max(year) from base.reading group by entity,metric,source"
        ):
            d = self.defs[metric]
            key = series_id(region, metric, source)
            area = self.names.get(region, region).split(" · ")[0]
            label = d.get("label") or metric
            yield index_row(
                key,
                area + " · " + label,
                region,
                d.get("label"),
                "统计序列",
                source,
                " ".join(
                    filter(
                        None,
                        [metric, d.get("en"), self.names.get(region), area + label],
                    )
                ),
                a,
                b,
                year(d.get("release")) if source == d.get("source") else None,
                ref=metric,
                body=d.get("description"),
            )
        for ref, coll, ident, occ, payload in c.execute(
            """select rowid,collection,id,occurrence,payload from base.objects d
            where collection!='directory' or not exists
            (select 1 from base.objects m where m.collection='map' and m.id=d.id)"""
        ):
            d = json.loads(payload)
            p = d.get("properties") or {}
            region = d.get("country") or d.get("host")
            g = d.get("geometry")
            pt = d.get("coordinates")
            bounds = d.get("bounds") or d.get("measured_bbox") or d.get("bbox")
            if bounds and not pt:
                pt = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]
            aliases = " ".join(
                str(v) for k, v in p.items() if "name" in k or "alias" in k
            )
            if region in self.names:
                aliases += " " + self.names[region]
            kind = {
                "relations": "关联记录",
                "remote-estimates": "遥感估算",
                "remote-records": "遥感目录",
            }.get(coll, "对象")
            yield index_row(
                f"{coll}:{occ}:{ident}",
                d.get("name") or ident,
                region,
                d.get("category") or d.get("type"),
                kind,
                d.get("source")
                or d.get("source_id")
                or p.get("source_id")
                or urlsplit(d.get("provider_url") or "").hostname,
                aliases,
                year(d.get("observed_at") or d.get("date")),
                point=pt,
                bounds=bounds,
                geo=json.dumps(g) if g else None,
                ref=ref,
                body=d.get("detail") or p.get("arrangement") or d.get("arrangement"),
            )

    def refresh(self):
        docs = published(self.store)
        if hasattr(self, "live") and list(self.live.values()) == docs:
            return
        self.group_cache = None
        self.last_selection = None
        self.live = {d["id"]: d for d in docs}
        self.db.execute("delete from docs where rowid>?", (self.fixed,))
        for d in docs:
            status = {"catalog": "仅有目录", "text": "可读原文", "file": "可下载原件"}[
                d["access"]
            ]
            self.db.execute(
                self.insert,
                index_row(
                    d["id"],
                    d["title"],
                    d["region"],
                    d["topic"],
                    d["kind"],
                    d["source"],
                    d["aliases"],
                    d["year"],
                    issued=d["issued"],
                    created=d.get("created"),
                    language=d["language"],
                    status=status,
                    point=(d["lon"], d["lat"]),
                    body=" ".join(filter(None, [d["text"], d["objects"], d["table"]])),
                ),
            )
        self.db.commit()

    def select(self, q):
        # Both the list and screen-space clustering use this selection. Reuse
        # only the row ids of the immediately preceding query under the lock.
        selection_key = tuple(
            sorted(
                (k, tuple(v) if k == "ids" and isinstance(v, list) else v)
                for k, v in q.items()
                if k not in {"sort", "page", "mode", "layout"}
            )
        )
        join = " from hits join docs on docs.rowid=hits.idx "
        if self.last_selection == selection_key:
            return join
        self.last_selection = None
        cond = []
        args = []

        def clause(s, *params):
            cond.append(s)
            args.extend(params)

        for k in FIELDS:
            if q.get(k):
                clause(k + "=?", q[k])
        if q.get("group"):
            clause(GROUPS[q["group"]])
        if q.get("located"):
            clause("lon is not null and lat is not null")
        if q.get("metrics"):
            clause(
                "kind='统计序列' and ref in (select value from json_each(?))",
                json.dumps(q["metrics"].split(",")),
            )
        if q.get("regions"):
            clause(
                "region in (select value from json_each(?))",
                json.dumps(q["regions"].split(",")),
            )
        if q.get("title"):
            self.db.create_function("fold", 1, lambda s: s.casefold())
            clause("instr(fold(title),?)", q["title"].casefold())
        column = "folded"
        within = q.get("within")
        if within:
            # The public edition is the sole source of searchable text. Never
            # consult raw attachments, old editions or the maintenance drafts.
            fields = {
                "text": ("text",),
                "table": ("table",),
                "body": ("text", "table"),
            }[within]

            def readable(key):
                doc = self.live.get(key)
                if not doc or doc["access"] == "catalog":
                    return ""
                return "\n".join(doc.get(k) or "" for k in fields).casefold()

            self.db.create_function("public_body", 1, readable)
            column = "public_body(id)"
            clause("rowid>? and length(public_body(id))>0", self.fixed)
        tokens = q.get("q", "").casefold().split()
        if tokens:
            if len(tokens) > 32:
                raise ValueError
            mode = q.get("match")
            if mode == "phrase":
                tokens = [q["q"].casefold().strip()]
            clause(
                "("
                + (" or " if mode == "any" else " and ").join(
                    [f"instr({column},?)"] * len(tokens)
                )
                + ")",
                *tokens,
            )
        for token in q.get("exclude", "").casefold().split():
            clause(f"not instr({column},?)", token)
        if "ids" in q:
            if not isinstance(q["ids"], list) or not all(
                isinstance(i, str) for i in q["ids"]
            ):
                raise ValueError
            clause("id in (select value from json_each(?))", json.dumps(q["ids"]))
        date = q.get("date") == "issued"
        if q.get("from"):
            clause(("issued" if date else "last") + ">=?", int(q["from"]))
        if q.get("to"):
            clause(("issued" if date else "year") + "<=?", int(q["to"]))
        if q.get("box"):
            x, y, u, v = map(float, q["box"].split(","))
            if not (-180 <= x <= 180 and -180 <= u <= 180 and -90 <= y <= v <= 90):
                raise ValueError
            boxes = [(x, y, u, v)] if x <= u else [(x, y, 180, v), (-180, y, u, v)]
            self.db.create_function(
                "overlaps_geo",
                1,
                lambda geo: any(intersects(json.loads(geo), b) for b in boxes),
            )
            clause(
                "("
                + " or ".join(["(e>=? and n>=? and w<=? and s<=?)"] * len(boxes))
                + ") and (geo is null or overlaps_geo(geo))",
                *sum(boxes, ()),
            )
        self.db.execute("drop table if exists temp.hits")
        self.db.execute(
            "create temp table hits as select rowid as idx from docs"
            + (" where " + " and ".join(cond) if cond else ""),
            args,
        )
        self.last_selection = selection_key
        return join

    def group_counts(self, q):
        """Count overlapping catalogue sections with the exact search predicates."""
        if not q and self.group_cache is not None:
            return self.group_cache
        base = self.select(q) if q else " from docs "
        keys = ("books", "stats", "geo", "objects", "events", "media")
        expr = ",".join("sum(" + GROUPS[k] + ")" for k in keys)
        result = {k: {} for k in keys}
        for row in self.db.execute("select status," + expr + base + "group by status"):
            for k, n in zip(keys, row[1:]):
                if n:
                    result[k][row[0]] = n
        if not q:
            self.group_cache = result
        return result

    def search(self, q):
        c = self.db
        # With no filters, the fixed portion is already in catalogue order.
        # Live records precede the immutable selection in descending version order.
        located = bool(q.get("located"))
        simple = not any(
            v or k == "ids"
            for k, v in q.items()
            if k not in ("sort", "page", "date", "match", "layout", "mode", "located")
        ) and q.get("sort") in (None, "", "recent")
        base = " from docs " if simple else self.select(q)
        point_clause = " and lon is not null and lat is not null " if located else " "
        live_count = (
            sum(
                d["lon"] is not None and d["lat"] is not None
                for d in self.live.values()
            )
            if located
            else len(self.live)
        )
        count = (
            (self.point_count if located else self.fixed) + live_count
            if simple
            else c.execute("select count(*) from hits").fetchone()[0]
        )
        # Avoid seven independent full-text/geometry scans on the landing page.
        # Static records are immutable. Published additions use their current revision.
        if simple or count == self.fixed + len(self.live):
            counts = {
                k: v.copy()
                for k, v in (
                    self.point_facets if located else self.static_facets
                ).items()
            }
            cursor = c.execute(
                "select region,topic,kind,language,source,status,year,issued from docs where rowid>?"
                + point_clause,
                (self.fixed,),
            )
        else:
            counts = {k: Counter() for k in self.static_facets}
            cursor = c.execute(
                "select region,topic,kind,language,source,status,year,issued" + base
            )
        for row in cursor:
            for k, v in zip(counts, row):
                if v is not None:
                    counts[k][v] += 1
        facets = {k: values.most_common() for k, values in counts.items()}
        token = (q.get("q", "").split() or [""])[0]
        order = {
            "issued": "issued desc",
            "recent": "created desc",
            "year": "last desc",
            "old": "year is null,year",
            "title": "title",
        }.get(q.get("sort"))
        args = []
        if not order and token:
            order = "(lower(title)=lower(?)) desc,(instr(lower(title),lower(?))>0) desc,created desc"
            args = [token, token]
        offset = max(0, int(q.get("page") or 0)) * PAGE
        rows = []
        if simple:
            live = c.execute(
                "select * from docs where rowid>?"
                + point_clause
                + "order by created desc,rowid limit ? offset ?",
                (self.fixed, PAGE, offset),
            ).fetchall()
            items = (
                live
                + c.execute(
                    "select * from docs where rowid<=?"
                    + point_clause
                    + "order by rowid limit ? offset ?",
                    (self.fixed, PAGE - len(live), max(0, offset - live_count)),
                ).fetchall()
            )
        else:
            items = c.execute(
                "select *"
                + base
                + "order by "
                + (order or "created desc")
                + ", idx limit ? offset ?",
                [*args, PAGE, offset],
            )
        for r in items:
            doc = self.summary(r)
            snippet = r["content"]
            if q.get("within"):
                src = self.live[r["id"]]
                snippet = "\n".join(
                    src.get(k) or ""
                    for k in ("text", "table")
                    if q["within"] in (k, "body")
                )
            folded = snippet.casefold()
            pos = next(
                (
                    i
                    for term in q.get("q", "").casefold().split()
                    if (i := folded.find(term)) >= 0
                ),
                0,
            )
            doc["snippet"] = snippet[max(0, pos - 42) : pos + 113]
            if r["geo"]:
                doc["geometry"] = json.loads(r["geo"])
            rows.append(doc)
        return dict(count=count, facets=facets, rows=rows, pageSize=PAGE)

    def transport(self, box):
        """Use the selection's road and railway geometry, not a remote tile service."""
        w, s, e, n = map(float, box.split(","))
        span = e - w if e >= w else 360 + e - w
        if not (
            -180 <= w <= 180
            and -180 <= e <= 180
            and -90 <= s <= n <= 90
            and span <= 65
            and n - s <= 55
        ):
            raise ValueError("Expected regional bounds")
        if not self.has_network:
            return []
        if not hasattr(self, "segments"):
            # Private, lazily built bounding-box index. Never modify the release.
            def index():
                for key, layer, geometry, props in self.db.execute(
                    "select rowid,layer,geometry,properties from base.feature where layer in ('roads','railroads')"
                ):
                    g = json.loads(geometry)
                    if g["type"] not in ("LineString", "MultiLineString"):
                        continue
                    parts = (
                        g["coordinates"]
                        if g["type"] == "MultiLineString"
                        else [g["coordinates"]]
                    )
                    points = [p for line in parts for p in line]
                    if not points:
                        continue
                    xs, ys = zip(*(p[:2] for p in points))
                    typ = (json.loads(props) if props else {}).get("kind")
                    rank = (
                        2
                        if layer == "railroads"
                        else 0
                        if typ == "Major Highway"
                        else 1
                    )
                    yield key, min(xs), min(ys), max(xs), max(ys), rank

            self.db.execute("drop table if exists temp.routes")
            self.db.execute(
                "create temp table routes(id integer primary key,w,s,e,n,rank)"
            )
            self.db.executemany("insert into routes values(?,?,?,?,?,?)", index())
            self.segments = True
        overlap = "(r.e>=? or r.w<=?)" if w > e else "(r.e>=? and r.w<=?)"
        lines = []
        for rank, geo in self.db.execute(
            "select rank,geometry from routes r join base.feature f on f.rowid=r.id "
            "where r.n>=? and r.s<=? and "
            + overlap
            + (" and rank=0" if span > 30 else ""),
            (s, n, w, e),
        ):
            g = json.loads(geo)
            parts = (
                g["coordinates"]
                if g["type"] == "MultiLineString"
                else [g["coordinates"]]
            )
            lines.extend([rank, line] for line in parts if len(line) >= 2)
        return lines

    def positions(self, q):
        """A pair of little-endian float64s per published record. Keep co-located points."""
        q = {k: v for k, v in q.items() if k not in {"page", "sort", "located"}}
        base = (
            self.select({**q, "located": "1"})
            if q
            else " from docs where lon is not null and lat is not null "
        )
        coords = array("d")
        for x, y in self.db.execute("select lon,lat" + base):
            if -180 <= x <= 180 and -90 <= y <= 90:
                coords.extend((x, y))
        if sys.byteorder != "little":
            coords.byteswap()
        return coords.tobytes()

    def suggestions(self, q):
        # Typeahead uses only the public title index, never text from an
        # attachment. The full search can still match metadata and body text.
        prefix = title_key(q.get("q", ""))
        if not prefix or len(prefix) > 480 or b"\0" in prefix:
            return []
        matching = [
            self.fixed + i
            for i, item in enumerate(self.live.values(), 1)
            if prefix in title_key(item["title"])
        ][:5]
        start = 0
        while len(matching) < 5:
            match = self.title_bytes.find(prefix, start)
            if match < 0:
                break
            rowid = bisect_right(self.offsets, match)
            matching.append(rowid)
            if rowid == self.fixed:
                break
            start = self.offsets[rowid]
        return [
            dict(
                self.db.execute(
                    "select id,title,kind,region,lon,lat from docs where rowid=?",
                    (rowid,),
                ).fetchone()
            )
            for rowid in matching
        ]

    def summary(self, r):
        doc = {
            k: r[k]
            for k in FIELDS + ["id", "title", "year", "last", "issued", "lon", "lat"]
        }
        doc.update(version=BASE, terms=LOCAL)
        if r["id"].startswith("series:"):
            doc["metric"] = r["ref"]
            spec = self.defs[r["ref"]]
            doc["unit"] = spec.get("unit")
            if spec.get("source") == r["source"]:
                doc["release"] = spec.get("release")
        if r["id"] in self.live:
            doc.update(
                {
                    k: v
                    for k, v in self.live[r["id"]].items()
                    if k not in ("text", "table")
                }
            )
        return doc

    def items(self, keys):
        if (
            not isinstance(keys, list)
            or len(keys) > 10000
            or not all(isinstance(k, str) for k in keys)
        ):
            raise ValueError
        return [
            self.summary(r)
            for r in self.db.execute(
                "select docs.* from json_each(?) j join docs on docs.id=j.value order by j.key",
                (json.dumps(keys),),
            )
        ]

    def data(self, r):
        key = r["id"]
        if key in self.live:
            d = self.live[key]
            return dict(text=d["text"], table=list(csv.reader(io.StringIO(d["table"]))))
        if key.startswith("series:"):
            m = r["ref"]
            d = self.defs[m]
            rows = self.db.execute(
                "select year,value,source,kind,note from base.reading where entity=? and metric=? order by year,source",
                (r["region"], m),
            )
            return dict(
                definition=d,
                url=d.get("url") if d.get("source") == r["source"] else None,
                locator=m,
                unit=d.get("unit"),
                table=[["年份", "数值", "来源", "类型", "脚注"]]
                + [list(row) for row in rows if row["source"] == r["source"]],
            )
        if key.startswith("country:"):
            return dict(aliases=self.names[r["region"]])
        p = json.loads(
            self.db.execute(
                "select payload from base.objects where rowid=?", (r["ref"],)
            ).fetchone()[0]
        )
        return dict(
            properties=p,
            url=p.get("source_url") or p.get("catalog_url"),
            precision=p.get("precision") or p.get("limitation"),
        )

    def detail(self, key):
        c = self.db
        r = c.execute("select * from docs where id=?", (key,)).fetchone()
        if not r:
            raise ValueError
        d = self.summary(r) | self.data(r)
        history = versions(self.store, key) if key in self.live else []
        related = {}

        def add(sql, *params):
            for obj in c.execute(
                "select id,title,region,kind,source from docs where id<>? and "
                + sql
                + " limit 15",
                (key, *params),
            ):
                related[obj["id"]] = dict(obj)

        if key.startswith("series:"):
            add("title=? and region=?", r["title"], r["region"])
        if key.startswith("map:"):
            p = d["properties"]
            fid = (p.get("properties") or {}).get("source_fid")
            if fid is not None:
                add("topic=? and instr(id,?)", r["topic"], ":" + str(fid) + "-")
            add("title=? and topic=?", r["title"], r["topic"])
        if key in self.live:
            for name in re.split(r"[,，;；\n]", d.get("objects") or ""):
                if name.strip():
                    add("(id=? or title=?)", name.strip(), name.strip())
        for obj in self.live.values():
            if any(k and k in obj.get("objects", "") for k in [key, r["title"]]):
                add("id=?", obj["id"])
        add("id=?", "country:" + r["region"])
        if key.startswith("country:"):
            add("region=? and kind='统计序列'", r["region"])
            add("region=? and kind='对象'", r["region"])
        if key.startswith("series:"):
            # Show parallel observations verbatim. No averaging or source substitution.
            d["observations"] = [
                dict(row, id=series_id(r["region"], r["ref"], row["source"]))
                for row in c.execute(
                    "select year,source,value,kind,note,evidence from base.reading where entity=? and metric=? order by year,source",
                    (r["region"], r["ref"]),
                )
            ]
        return dict(doc=d, history=history, related=list(related.values()))

    def export(self, q, token=None):
        base = self.select(q)
        mode = q.get("mode", "catalog")
        if mode not in ("catalog", "data", "file"):
            raise ValueError
        digest = hashlib.sha256(mode.encode())
        size = count = files = restricted = 0
        available = []
        blocked = []
        for r in self.db.execute("select id,content" + base):
            key = r["id"]
            d = self.live.get(key)
            digest.update(encode([key, d["version"] if d else BASE]))
            count += 1
            size += len(r["content"].encode()) + 220
            if mode == "file" and d and d["access"] == "file":
                if len(available) < 20:
                    available.append(d["filename"])
                size += d["size"]
                files += 1
            elif mode == "file" or (mode == "data" and d and d["access"] == "catalog"):
                restricted += 1
                if len(blocked) < 15:
                    blocked.append(key)
            elif mode == "data":
                files += 1
        stamp = digest.hexdigest()
        if token is None:
            return dict(
                count=count,
                size=size,
                files=files,
                restricted=restricted,
                blocked=blocked,
                available=available,
                token=stamp,
            )
        if token != stamp or not count:
            raise ValueError
        out = tempfile.SpooledTemporaryFile(max_size=8 * 1024**2)
        try:
            with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
                z.writestr(
                    "README.txt",
                    LOCAL
                    + "。catalog.jsonl 每行一条，空值表示未知。legacy 表示历史沿用值，不能推定为直接观测。",
                )
                with z.open("catalog.jsonl", "w", force_zip64=True) as dest:
                    for r in self.db.execute("select *" + base):
                        d = self.summary(r)
                        if mode == "data" and d["status"] != "仅有目录":
                            d.update(self.data(r))
                        dest.write(encode(d) + b"\n")
                if mode == "file":
                    for (key,) in self.db.execute("select id" + base):
                        d = self.live.get(key)
                        if d and d["access"] == "file":
                            path = original(self.store, key)
                            if (
                                hashlib.sha256(path.read_bytes()).hexdigest()
                                != d["sha256"]
                            ):
                                raise ValueError
                            z.write(
                                path,
                                "originals/"
                                + re.sub(r"[^a-zA-Z0-9_-]", "_", key)
                                + safe_suffix(d),
                            )
            if published(self.store) != list(self.live.values()):
                raise ValueError
            out.seek(0)
            return out
        except Exception:
            out.close()
            raise


def safe_suffix(d):
    suffix = Path(d.get("filename", "")).suffix.lower()
    return (
        suffix
        if suffix in (".pdf", ".txt", ".png", ".jpg", ".jpeg", ".csv", ".webp")
        else ".bin"
    )


class Handler(LocalHandler):
    def log_message(self, *args):
        pass

    def send_body(self, body, mime, filename=None):
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
        )
        self.send_header("Referrer-Policy", "no-referrer")
        if filename:
            self.send_header(
                "Content-Disposition", "attachment; filename*=UTF-8''" + quote(filename)
            )
        if isinstance(body, bytes):
            self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if isinstance(body, bytes):
            self.wfile.write(body)
        else:
            with body:
                shutil.copyfileobj(body, self.wfile)

    def do_POST(self):
        # Large local selections do not belong in history or request URLs.
        host = f"127.0.0.1:{self.server.server_port}"
        if (
            self.headers.get("Host") != host
            or self.headers.get("Origin") != "http://" + host
            or self.headers.get_content_type() != "application/json"
        ):
            return self.send_error(403)
        if self.path not in ("/items", "/preview", "/download"):
            return self.send_error(404)
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= 3000000:
                raise ValueError
            q = json.loads(self.rfile.read(length))
            if not isinstance(q, dict) or not all(
                isinstance(v, str) or k == "ids" and isinstance(v, list)
                for k, v in q.items()
            ):
                raise ValueError
            lib = self.server.library
            with lib.lock:
                lib.refresh()
                if self.path == "/items":
                    body = encode(lib.items(q["ids"]))
                elif self.path == "/preview":
                    body = encode(lib.export(q))
                else:
                    body = lib.export(q, q.get("token", ""))
        except (
            ValueError,
            KeyError,
            TypeError,
            OverflowError,
            sqlite3.Error,
            OSError,
            csv.Error,
            RecursionError,
        ):
            return self.send_error(400, "Invalid request or publication changed")
        if self.path == "/download":
            return self.send_body(body, "application/zip", "library.zip")
        self.send_body(body, "application/json; charset=utf-8")

    def do_GET(self):
        host = f"127.0.0.1:{self.server.server_port}"
        if (
            self.headers.get("Host") != host
            or self.headers.get("Sec-Fetch-Site") == "cross-site"
        ):
            return self.send_error(403)
        u = urlsplit(self.path)
        if u.path in STATIC:
            return self.send_body(*read_asset(STATIC, u.path))
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        lib = self.server.library
        mime = "application/json; charset=utf-8"
        name = None
        try:
            if u.path == "/meta":
                return self.send_body(encode(lib.meta), mime)
            if u.path == "/boundaries":
                return self.send_body(
                    encode(
                        boundaries(lib.store, polygons=q.get("format") == "polygons")
                    ),
                    mime,
                )
            if u.path == "/statistics":
                return self.send_body(encode(statistics(lib.store, q)), mime)
            if u.path == "/world":
                return self.send_body(
                    encode(
                        [
                            ring
                            for rings in boundaries(lib.store).values()
                            for ring in rings
                        ]
                    ),
                    mime,
                )
            with lib.lock:
                lib.refresh()
                key = q.get("id", "")
                if "ids" in q:
                    q["ids"] = json.loads(q["ids"])
                if u.path == "/transport":
                    body = encode(lib.transport(q["box"]))
                elif u.path == "/positions":
                    body, mime = lib.positions(q), "application/octet-stream"
                elif u.path == "/suggest":
                    body = encode(lib.suggestions(q))
                elif u.path == "/groups":
                    body = encode(lib.group_counts(q))
                elif u.path == "/search":
                    body = encode(lib.search(q))
                elif u.path == "/detail":
                    body = encode(lib.detail(key))
                elif u.path == "/preview":
                    body = encode(lib.export(q))
                elif u.path == "/download":
                    body = lib.export(q, q.get("token", ""))
                    mime, name = "application/zip", "library.zip"
                elif u.path == "/original":
                    d = lib.live[key]
                    body = original(lib.store, key).read_bytes()
                    if hashlib.sha256(body).hexdigest() != d["sha256"]:
                        raise ValueError
                    mime = "application/octet-stream"
                    name = key + safe_suffix(d)
                    if q.get("preview"):
                        inline = {
                            ".txt": "text/plain; charset=utf-8",
                            ".png": "image/png",
                            ".jpg": "image/jpeg",
                            ".jpeg": "image/jpeg",
                            ".webp": "image/webp",
                        }
                        if safe_suffix(d) in inline:
                            mime, name = inline[safe_suffix(d)], None
                else:
                    return self.send_error(404)
        except (
            ValueError,
            KeyError,
            TypeError,
            OverflowError,
            sqlite3.Error,
            OSError,
            csv.Error,
        ):
            return self.send_error(400, "Invalid request or publication changed")
        self.send_body(body, mime, name)


def serve(store, port):
    library = Library(store)
    with ThreadingHTTPServer(("127.0.0.1", port), Handler) as server:
        server.library = library
        print(f"http://127.0.0.1:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.server_close()
            library.db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--store",
        type=Path,
        default=Path(__file__).resolve().parent.parent / "world-library-data",
    )
    parser.add_argument("--port", type=int, default=8770)
    args = parser.parse_args()
    serve(args.store, args.port)
