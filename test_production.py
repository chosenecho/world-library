"""End-to-end invariants for the private production and reader views."""

from contextlib import closing
from pathlib import Path
import hashlib
import io
import json
import sqlite3
import tempfile
import unittest

from catalogue import metadata, selection, statistics, series_id
from holdings import published
from portal import Workspace, production as work, standardize
from reader import Library

MONEY = "NV.IND.MANF.CD"
PEOPLE = "SP.POP.TOTL"
MAP = dict(
    region="地区",
    wide=True,
    metric=MONEY,
    unit="当年美元",
    originalUnit="亿美元",
    scale="100000000",
    conversion="亿美元乘 10^8",
)
CSV = "地区,2023,2024\n甲地,2.01,2.50001\n乙地,0,.."


def fixture(root):
    path = Path(root) / "releases" / "independent-v2" / "catalog.sqlite"
    path.parent.mkdir(parents=True)
    with closing(sqlite3.connect(path)) as db, db:
        db.executescript("""
        create table entity(id text,zh,en,local,admin);
        insert into entity values('AAA','甲地','Alpha',null,null),('BBB','乙地','Beta',null,null);
        create table definition(id text primary key, metadata text);
        create table reading(entity,metric,year,value,note,source,kind,evidence,primary key(entity,metric,year,source));
        create table objects(collection,id,host,payload,occurrence);
        create table feature(layer,entity,geometry,properties);
        """)
        for code, label, unit in [
            (MONEY, "制造业增加值", "当年美元"),
            (PEOPLE, "总人口", "人"),
        ]:
            meta = dict(
                id=code,
                label=label,
                unit=unit,
                source="来源一",
                domain=8,
                release="2025-12-01",
                description="测试口径",
            )
            db.execute("insert into definition values(?,?)", (code, json.dumps(meta)))
        db.executemany(
            "insert into reading values(?,?,?,?,?,?,?,?)",
            [
                ("AAA", MONEY, 2024, 200000005.34, "沿用", "来源一", "legacy", None),
                (
                    "AAA",
                    MONEY,
                    2024,
                    199999999.12,
                    "试估",
                    "来源二",
                    "official_estimate",
                    "table 2",
                ),
                (
                    "AAA",
                    PEOPLE,
                    2024,
                    20000,
                    "",
                    "来源一",
                    "official_annual",
                    "table 3",
                ),
                ("BBB", PEOPLE, 2024, 0, "", "来源一", "legacy", None),
            ],
        )
    return path


def entry(cell, index=0):
    return dict(
        region=cell["region"],
        metric=cell["metric"],
        year=cell["year"],
        key=cell["candidates"][index]["key"],
        previous=(cell["latest"] or {}).get("id"),
    )


class ProductionTests(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.root = Path(root.name)
        self.path = fixture(self.root)
        self.hash = hashlib.sha256(self.path.read_bytes()).hexdigest()
        self.ws = Workspace(self.root)
        self.source = self.ws.source("补录统计表", "中文", "仅限本地核验", 0)
        raw = CSV.encode()
        self.task = self.ws.upload(self.source, "data.csv", io.BytesIO(raw), len(raw))
        self.assertTrue(self.ws.step())
        self.pid = work.project(self.ws, "测试项目", ["AAA", "BBB"], [MONEY], [2024])

    def tearDown(self):
        self.assertEqual(self.hash, hashlib.sha256(self.path.read_bytes()).hexdigest())
        self.assertFalse(published(self.root))

    def review(self, table=CSV, previous=None, decision="checked"):
        return self.ws.review(
            self.task,
            previous,
            "原始表",
            "表 1",
            "复核说明",
            decision,
            {"table": table},
            MAP,
        )

    def cells(self, project=None):
        return work.matrix(self.ws, project or self.pid)["rows"]

    def adopt(self, cell, project=None):
        return work.decide(
            self.ws, project or self.pid, [entry(cell)], "adopted", "已核对口径与年份"
        )[0]

    def test_normalization_and_isolation(self):
        data = standardize.preview(self.ws, CSV, MAP)
        self.assertEqual((data["missing"], data["errorCount"]), (1, 0))
        self.assertEqual(data["rows"][0]["region"], "AAA")
        self.assertEqual(float(data["rows"][1]["value"]), 250001000)
        self.assertEqual(data["rows"][1]["original"], "2.50001")
        self.assertEqual(float(data["rows"][2]["value"]), 0)
        self.assertEqual([c["state"] for c in self.cells()], ["pending", "gap"])
        r = self.review()
        self.assertEqual(
            [x["review"] for x in self.cells()[0]["candidates"] if "review" in x], [r]
        )
        self.assertEqual(len(self.cells()[0]["candidates"]), 3)
        self.assertEqual(work.setup(self.ws)["regions"]["BBB"], "乙地")
        with self.assertRaisesRegex(ValueError, "受限"):
            new = self.ws.review(
                self.task,
                r,
                "原始表",
                "表 1",
                "核验",
                "checked",
                {"table": CSV, "access": "text", "authorized": True},
                MAP,
            )
            self.ws.edition("尝试公开", review=new)

    def test_bad_input_is_atomic(self):
        for body in [
            CSV.replace("2.01", "NaN"),
            CSV.replace("2.01", "x"),
            CSV + "\n甲地,1,3",
        ]:
            with self.assertRaises(ValueError):
                self.review(body)
        self.assertFalse(self.ws.snapshot()["reviews"])
        for patch in [
            dict(unit="人"),
            dict(conversion=""),
            dict(scale="-1"),
            dict(scale="NaN"),
            dict(scale="0"),
        ]:
            with self.assertRaises(ValueError):
                standardize.preview(self.ws, CSV, MAP | patch)
        self.assertEqual(
            standardize.preview(
                self.ws,
                "地区,时间,人数\n甲地,2024,4",
                dict(
                    region="地区",
                    year="时间",
                    value="人数",
                    wide=False,
                    metric=PEOPLE,
                    unit="人",
                ),
            )["rows"][0]["value"],
            "4",
        )

    def test_no_implicit_adoption_or_conflict_overwrite(self):
        other = work.project(self.ws, "专题乙", ["AAA"], [MONEY], [2024])
        row = self.cells()[0]
        with self.assertRaises(ValueError):
            work.decide(self.ws, self.pid, [entry(row)], "adopted")
        with self.assertRaises(ValueError):
            work.decide(
                self.ws, self.pid, [entry(row) | dict(key="stale")], "adopted", "核对"
            )
        self.adopt(row)
        self.assertEqual(self.cells(other)[0]["state"], "pending")
        with self.assertRaises(ValueError):
            self.adopt(row)
        self.assertEqual(self.cells()[0]["state"], "adopted")
        with self.assertRaises(ValueError):
            work.decide(self.ws, self.pid, [entry(self.cells()[0])], "draft")
        work.decide(self.ws, self.pid, [entry(self.cells()[0])], "revoke", "修订")
        self.assertEqual(self.cells()[0]["state"], "pending")
        self.assertEqual(len(work.matrix(self.ws, self.pid)["history"]), 2)

    def test_batch_rechecks_every_cell_and_rolls_back(self):
        self.review()
        project = work.project(self.ws, "多时段", ["AAA", "BBB"], [MONEY], [2023, 2024])
        a, b, c, d = self.cells(project)
        for decision, items in [
            ("adopted", [a, c]),
            ("draft", [a, b]),
            ("draft", [a, a]),
        ]:
            with self.assertRaises(ValueError):
                work.decide(
                    self.ws, project, [entry(x) for x in items], decision, "批量"
                )
        self.assertFalse(work.matrix(self.ws, project)["history"])
        self.assertEqual(
            len(work.decide(self.ws, project, [entry(a), entry(c)], "draft")), 2
        )
        self.assertEqual(self.cells(project)[2]["state"], "draft")
        with self.assertRaises(ValueError):
            work.submit(self.ws, project, "只有草稿")

    def test_versions_and_obsolete_inputs(self):
        rid = self.review()
        cell = self.cells()[0]
        local_index = next(
            i for i, v in enumerate(cell["candidates"]) if v.get("review") == rid
        )
        work.decide(
            self.ws, self.pid, [entry(cell, local_index)], "adopted", "核对补录表"
        )
        first = work.submit(self.ws, self.pid, "说明")
        work.note(self.ws, "outline", str(self.pid), {"title": "第一章"})
        with self.assertRaises(ValueError):
            work.submit(self.ws, self.pid, "说明", first["confirm"])
        current = work.submit(self.ws, self.pid, "说明")
        version = work.submit(self.ws, self.pid, "说明", current["confirm"])
        with self.assertRaises(ValueError):
            work.submission(self.ws, version, True)
        with self.assertRaises(ValueError):
            work.submit(self.ws, self.pid, "重复")
        work.resolve(self.ws, version, "passed", "核对完毕")
        delivered = work.submission(self.ws, version, True)
        self.assertEqual(len(delivered["snapshot"]["adopted"]), 1)
        self.assertEqual(delivered["snapshot"]["count"]["gap"], 1)
        self.review(previous=rid, decision="conflict")
        self.assertEqual(self.cells()[0]["state"], "stale")
        self.assertFalse(work.submission(self.ws, version)["current"])
        with self.assertRaises(ValueError):
            work.submission(self.ws, version, True)

    def test_calculations_require_corresponding_active_inputs(self):
        population = work.project(self.ws, "人口", ["AAA", "BBB"], [PEOPLE], [2024])
        amount = self.adopt(self.cells()[0])
        n = self.adopt(self.cells(population)[0], population)
        other = self.adopt(self.cells(population)[1], population)
        with self.assertRaises(ValueError):
            work.calculate(self.ws, self.pid, amount, other)
        self.assertEqual(
            float(work.calculate(self.ws, self.pid, amount, n)), 200000005.34 / 20000
        )
        self.assertTrue(work.matrix(self.ws, self.pid)["calculations"][0]["current"])
        work.decide(
            self.ws,
            population,
            [entry(self.cells(population)[0])],
            "revoke",
            "修订分母",
        )
        self.assertFalse(work.matrix(self.ws, self.pid)["calculations"][0]["current"])
        with self.assertRaises(ValueError):
            work.calculate(self.ws, self.pid, amount, n)

    def test_outline_citations_require_current_adoptions_and_inputs(self):
        pop = work.project(self.ws, "另一项目", ["AAA"], [PEOPLE], [2024])
        amount = self.adopt(self.cells()[0])
        people = self.adopt(self.cells(pop)[0], pop)
        work.calculate(self.ws, self.pid, amount, people)
        calc = work.matrix(self.ws, self.pid)["calculations"][0]
        for bad in (
            {"references": [people]},
            {"references": [True]},
            {"derived": [calc["id"] + 1]},
        ):
            with self.assertRaises(ValueError):
                work.note(self.ws, "outline", str(self.pid), bad)
        links = {"references": [amount], "derived": [calc["id"]]}
        rev = work.note(self.ws, "outline", str(self.pid), links)
        pre = work.submit(self.ws, self.pid, "包含试算")
        self.assertEqual((pre["adopted"], pre["calculations"]), (1, 1))
        key = work.submit(self.ws, self.pid, "包含试算", pre["confirm"])
        work.resolve(self.ws, key, "passed", "核对试算")
        product = work.submission(self.ws, key, True)["snapshot"]
        self.assertEqual(product["calculations"][0]["inputs"][1]["id"], people)
        self.assertEqual(len(product["adopted"]), 1)
        work.decide(self.ws, pop, [entry(self.cells(pop)[0])], "revoke", "资料修订")
        for fn in (
            lambda: work.submission(self.ws, key, True),
            lambda: work.submit(self.ws, self.pid, "说明"),
        ):
            with self.assertRaises(ValueError):
                fn()
        work.note(self.ws, "outline", str(self.pid), {"references": [amount]}, rev)
        self.assertEqual(work.submit(self.ws, self.pid, "仅原值")["calculations"], 0)

    def test_concurrent_drafts(self):
        rev = work.note(self.ws, "task", "1", {"values": {"title": "甲"}})
        with self.assertRaises(ValueError):
            work.note(self.ws, "task", "1", {"values": {"title": "乙"}})
        work.note(self.ws, "task", "1", {"values": {"title": "修订"}}, rev)
        self.assertEqual(len(self.ws.snapshot()["notes"]), 1)

    def test_source_revision_even_with_unchanged_value(self):
        self.adopt(self.cells()[0])
        # Replace only our disposable fixture's definition, as a new install would.
        raw = self.path.read_bytes()
        try:
            with closing(sqlite3.connect(self.path)) as base, base:
                base.execute(
                    "update definition set metadata=json_set(metadata,'$.release','2026-01-01') where id=?",
                    (MONEY,),
                )
            self.assertEqual(self.cells()[0]["state"], "stale")
            self.adopt(self.cells()[0])
            with closing(sqlite3.connect(self.path)) as base, base:
                base.execute(
                    "update definition set metadata=json_set(metadata,'$.unit','其他单位') where id=?",
                    (MONEY,),
                )
            self.assertEqual(self.cells()[0]["state"], "stale")
            with self.assertRaisesRegex(ValueError, "单位不匹配"):
                self.adopt(self.cells()[0])
        finally:
            self.path.write_bytes(raw)

    def test_origin_and_grouped_numbers_are_explicit(self):
        data = '地区,2024\n甲地,"4,991.90"'
        self.assertEqual(standardize.preview(self.ws, data, MAP)["errorCount"], 1)
        result = standardize.preview(self.ws, data, MAP | {"thousands": True})
        self.assertEqual(result["rows"][0]["original"], "4,991.90")
        self.assertEqual(float(result["rows"][0]["value"]), 499190000000)

    def test_reader_summaries_and_real_source_variants(self):
        lib = Library(self.root)
        self.addCleanup(lib.db.close)
        lib.refresh()
        self.assertEqual(lib.search({})["count"], 6)
        self.assertEqual(lib.search({"group": "stats", "metrics": MONEY})["count"], 2)
        self.assertEqual(lib.search({"region": "BBB", "title": "总人口"})["count"], 1)
        self.assertEqual(lib.search({"q": "甲地", "exclude": "总人口"})["count"], 3)
        self.assertEqual(lib.search({"q": "甲地制造业增加值"})["count"], 2)
        self.assertEqual(lib.search({"within": "body"})["count"], 0)
        self.assertEqual(lib.search({})["facets"]["issued"], [(2025, 3)])
        self.assertEqual(lib.group_counts({})["stats"], {"可下载数据": 4})
        self.assertEqual(
            lib.group_counts({"region": "AAA"})["stats"], {"可下载数据": 3}
        )
        self.assertEqual(lib.search({"ids": []})["count"], 0)
        ident = series_id("AAA", MONEY, "来源二")
        self.assertEqual(len(lib.items(["unknown", ident])), 1)
        observations = lib.detail(ident)["doc"]["observations"]
        self.assertEqual(len(observations), 2)
        for obs in observations:
            self.assertEqual(lib.detail(obs["id"])["doc"]["source"], obs["source"])
        data = statistics(
            self.root, dict(metrics=MONEY, regions="AAA", years="2024", source="来源二")
        )
        self.assertEqual(data["rows"][0]["evidence"], "table 2")
        self.assertEqual(data["rows"][0]["id"], ident)
        with selection(self.root) as db:
            self.assertEqual(len(metadata(db)["metrics"]), 2)
            with self.assertRaises(sqlite3.OperationalError):
                db.execute("delete from reading")


if __name__ == "__main__":
    unittest.main()
