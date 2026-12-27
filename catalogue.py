"""Small read-only views of the installed selection, shared by both front ends."""

from contextlib import closing, contextmanager
import hashlib
import json
from pathlib import Path
import sqlite3

BASE = "independent-v2"


def series_id(region, metric, source):
    raw = json.dumps(
        [region, metric, source], ensure_ascii=False, separators=(",", ":")
    )
    return "series:" + hashlib.sha256(raw.encode()).hexdigest()[:24]


@contextmanager
def selection(store):
    path = Path(store) / "releases" / BASE / "catalog.sqlite"
    if not path.is_file():
        yield None
        return
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA query_only=ON")
        yield db


def metadata(db):
    if db is None:
        return dict(regions={}, metrics=[], years=[], release=None)
    names = {
        r[0]: r[1] or r[0] for r in db.execute("select id,zh from entity order by id")
    }
    keys = "label en unit source domain release".split()
    definitions = {
        k: json.loads(v) for k, v in db.execute("select id,metadata from definition")
    }
    counts = {
        r[0]: r[1:]
        for r in db.execute("""select metric,count(distinct entity),
          count(*),min(year),max(year) from reading group by metric""")
    }
    metrics = []
    for ident, definition in definitions.items():
        regions, observations, start, end = counts.get(ident, (0, 0, None, None))
        metrics.append(
            dict(
                id=ident,
                regions=regions,
                observations=observations,
                start=start,
                end=end,
                **{k: definition.get(k) for k in keys},
            )
        )
    return dict(
        regions=names,
        regionNames={
            row[0]: [s for s in row[1:] if s and s != names[row[0]]]
            for row in db.execute("select id,en,local from entity")
        },
        metrics=metrics,
        release=BASE,
        years=[
            r[0]
            for r in db.execute("select distinct year from reading order by year desc")
        ],
    )


def observations(db, metrics, regions=(), years=(), source=None):
    """Keep one row per source, including flags, underlying precision and evidence."""
    if db is None:
        return []
    where, params = [], []
    for key, values in (("metric", metrics), ("entity", regions), ("year", years)):
        if values:
            where.append(f"{key} in (select value from json_each(?))")
            params.append(json.dumps(values))
    if source:
        where.append("source=?")
        params.append(source)
    cursor = db.execute(
        """select entity as region,metric,year,value,source,kind,note,evidence from reading where """
        + " and ".join(where)
        + " order by entity,metric,year,source",
        params,
    )
    return [
        dict(r, id=series_id(r["region"], r["metric"], r["source"])) for r in cursor
    ]


def statistics(store, query):
    metrics = list(dict.fromkeys(filter(None, query.get("metrics", "").split(","))))
    regions = list(filter(None, query.get("regions", "").split(",")))
    years = [int(v) for v in query.get("years", "").split(",") if v]
    if not 1 <= len(metrics) <= 12 or len(regions) > 500 or len(years) > 200:
        raise ValueError("请选择 1 至 12 个指标")
    with selection(store) as db:
        if db is None:
            return dict(definitions={}, rows=[])
        definitions = {
            k: json.loads(v)
            for k, v in db.execute(
                "select id,metadata from definition where id in (select value from json_each(?))",
                (json.dumps(metrics),),
            )
        }
        if set(metrics) - definitions.keys():
            raise ValueError("指标不在当前选集")
        return dict(
            definitions=definitions,
            rows=observations(db, metrics, regions, years, query.get("source")),
        )


def boundaries(store, *, polygons=False):
    """Preserve all coordinates. The atlas also needs interior rings for hit tests."""
    result = {}
    with selection(store) as db:
        if db is None:
            return result
        for code, raw in db.execute(
            "select entity,geometry from feature where layer='world'"
        ):
            g = json.loads(raw)
            polys = (
                g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
            )
            for poly in polys:
                if poly and poly[0]:
                    result.setdefault(code, []).append(poly if polygons else poly[0])
    return result
