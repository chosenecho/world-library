"""Playwright acceptance with a disposable store. --real adds read-only v2 checks."""

from pathlib import Path
import os
from urllib.parse import urlsplit, parse_qs
import subprocess
import sys
from tempfile import TemporaryDirectory
import zipfile

from playwright.sync_api import sync_playwright, expect
from test_reader import seed, publish


def check(browser, root, real=False):
    process = subprocess.Popen(
        [
            sys.executable,
            "-B",
            str(Path(__file__).with_name("reader.py")),
            "--store",
            str(root),
            "--port",
            "0",
        ],
        stdout=subprocess.PIPE,
        text=True,
    )
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(15000)
    try:
        url = process.stdout.readline().strip()
        assert url
        page.goto(url)
        expect(page.locator("h1")).to_have_text("馆藏检索")

        def search(words):
            page.fill("#filters [name=q]", words)
            page.click("#filters .primary")
            expect(page.locator("#total")).to_be_visible()

        if real:
            search("日本 土地面积")
            expect(page.locator("#results")).to_contain_text("土地面积", timeout=30000)
            page.locator("#results .result-title").first.click()
            expect(page.locator("article table")).to_be_visible()
            expect(page.locator("article svg.chart")).to_be_visible()
            page.locator("article [data-action=observation]").first.click()
            expect(page.locator("dialog")).to_contain_text("原值")
            page.keyboard.press("Escape")
            page.goto(url + "/?view=topic&id=industry&chapter=5&y=2024")
            expect(page.locator("article")).to_contain_text("4,991.90")
            page.get_by_text("4,991.90", exact=True).first.click()
            expect(page.locator("h1")).to_contain_text("韩国")
            expect(page.locator("article")).to_contain_text("499190318144.311")
            page.go_back()
            expect(page.locator("article")).to_contain_text("地区对照")
            page.goto(url + "/?view=map&mode=objects&region=KOR")
            expect(page.locator("#legend")).to_contain_text("拖动")
            page.goto(url + "/?view=stats&mode=analysis")
            expect(page.locator("svg.chart")).to_be_visible()
            page.goto(
                url
                + "/?view=stats&mode=table&metric=NV.IND.MANF.CD&regions=KOR,JPN&years=2024"
            )
            with page.expect_download() as table:
                page.locator("[data-action=exportTable]").click()
            contents = table.value.path().read_text(encoding="utf-8-sig")
            assert (
                "韩国" in contents
                and "日本" in contents
                and "499190318144.311" in contents
            )
            page.goto(url)
            search("韩国制造业增加值")
            expect(page.locator("#results")).to_contain_text("韩国 · 制造业增加值")
            for route in (
                "topic&id=industry&mode=collection&region=KOR",
                "sources&id=WDI&mode=dataset&region=KOR",
            ):
                page.goto(url + "/?view=" + route)
                count = page.locator("#total").inner_text()
                page.locator(".results-bar .segments").get_by_text(
                    "表格", exact=True
                ).click()
                expect(page.locator("#results table")).to_be_visible()
                expect(page.locator("#total")).to_have_text(count)
                params = parse_qs(urlsplit(page.url).query)
                assert params["id"] == (
                    ["industry"] if route.startswith("topic") else ["WDI"]
                )
                assert params["region"] == ["KOR"]
                page.locator("[data-action=saveQuery]").click()
                page.locator(".tools [data-action=exportSearch]").click()
                expect(page.locator("dialog #estimate")).to_contain_text(
                    count.replace("资料", "")
                )
                page.keyboard.press("Escape")
            page.goto(url + "/?view=mine&mode=queries")
            page.locator("#content .list-line a").first.click()
            expect(page.locator("#total")).to_have_text(count)
            assert parse_qs(urlsplit(page.url).query)["source"] == ["WDI"]
            print(
                "real v2 reader, continuous Chinese titles, scoped results, saved search and CSV OK"
            )
        else:
            search("旧津")
            expect(page.locator("#total")).to_have_text("1 条资料")
            search("新桥")
            expect(page.locator("#results mark")).to_have_text("新桥")
            page.locator("#results button.pick").first.click()
            page.locator("#results .result-title").first.click()
            expect(page.locator("article mark")).to_have_text("新桥")
            expect(page.locator("article")).to_contain_text("旧桥落成")
            expect(page.locator("article table").first).to_contain_text("300")
            page.locator("article summary").first.click()
            expect(page.locator("article details").first).to_contain_text("第一段")
            page.locator("[data-action=bookmark]").click()
            page.go_back()
            page.click("#chips button")
            expect(page.locator("#total")).to_have_text("2 条资料")
            page.get_by_text("地图选区", exact=True).click()
            expect(page.locator("#legend")).to_contain_text("拖动")
            box = page.locator("#map").bounding_box()
            page.mouse.move(
                box["x"] + box["width"] * 0.95, box["y"] + box["height"] * 0.36
            )
            page.mouse.down()
            page.mouse.move(
                box["x"] + box["width"] - 1, box["y"] + box["height"] * 0.52
            )
            page.mouse.up()
            expect(page.locator("#total")).to_have_text("1 条资料")
            expect(page.locator("#results")).to_contain_text("江城志")
            page.get_by_text("清除选区", exact=True).click()
            expect(page.locator("#total")).to_have_text("2 条资料")
            page.check("#wrap")
            page.click("[data-action=foldMap]")
            expect(page.locator(".map-info")).not_to_be_visible()
            page.locator("#map").scroll_into_view_if_needed()
            box = page.locator("#map").bounding_box()
            page.mouse.move(
                box["x"] + box["width"] * 0.09, box["y"] + box["height"] * 0.38
            )
            page.mouse.down()
            page.mouse.move(
                box["x"] + box["width"] * 0.91, box["y"] + box["height"] * 0.55, steps=6
            )
            page.mouse.up()
            page.get_by_text("清除选区", exact=True).wait_for()
            bound = list(
                map(float, parse_qs(urlsplit(page.url).query)["box"][0].split(","))
            )
            assert bound[0] > bound[2]
            expect(page.locator("#total")).to_have_text("2 条资料")
            page.get_by_text("输入经纬度范围", exact=True).click()
            for k, v in zip(
                ("west", "south", "east", "north"), ("175", "-10", "-175", "20")
            ):
                page.fill(f"[name={k}]", v)
            page.click("[data-form=coordinates] button")
            page.wait_for_url("**box=175%2C-10%2C-175%2C20**")
            expect(page.locator("#total")).to_have_text("2 条资料")
            page.locator("[data-action=pickPage]").click()
            page.locator(".picked").click()
            expect(page.locator("#content")).to_contain_text("2 条可用资料")
            page.click("[data-action=downloadSelected]")
            page.select_option("dialog select[name=mode]", "file")
            expect(page.locator("#estimate")).to_contain_text("WL-2")
            with page.expect_download() as result:
                page.click("#save")
            with zipfile.ZipFile(result.value.path()) as z:
                assert "originals/WL-1.txt" in z.namelist()
                assert not any("WL-2" in name for name in z.namelist())
            page.keyboard.press("Escape")
            page.locator("[data-action=fileSelection]").click()
            page.fill("dialog input[name=title]", "资料测试夹")
            page.click("dialog button.primary")
            expect(page.locator("h1")).to_have_text("资料测试夹")
            page.fill("[data-form=memo] textarea", "供下次阅读")
            page.click("[data-form=memo] button")
            page.reload()
            expect(page.locator("[data-form=memo] textarea")).to_have_value(
                "供下次阅读"
            )
            page.goto(url + "/?view=mine&mode=marks")
            expect(page.locator("#content .list-line")).to_contain_text("江城志")
            page.goto(url + "/?view=advanced&mode=text")
            page.select_option("[name=within]", "table")
            page.fill("[data-form=advanced] [name=q]", "过桥人数")
            page.click("[data-form=advanced] button.primary")
            expect(page.locator("#total")).to_have_text("1 条资料")
            page.locator("#results .result-title").first.click()
            expect(page.locator("#read table mark")).to_have_text("过桥人数")
            page.goto(url + "/?view=time&mode=compare")
            expect(page.locator("select[name=second]")).to_have_value("1930")
            page.get_by_text("查看该年全部资料", exact=True).click()
            expect(page.locator("#total")).to_have_text("2 条资料")
            page.goto(url + "/?view=saved")
            expect(page.locator("#content")).to_contain_text("2 条可用资料")
            for route in [
                "/original?id=WL-2",
                "/original?id=../../etc",
                "/maintenance/drafts.sqlite",
                "/web/../portal.py",
            ]:
                assert not page.request.get(url + route).ok
            publish(root, action="withdraw")
            page.reload()
            expect(page.locator("#content")).to_contain_text("1 条可用资料")
            expect(page.locator("#content")).not_to_contain_text("江城志")
            page.goto(url + "/?view=search")
            expect(page.locator("#total")).to_have_text("1 条资料")
            expect(page.locator("#results")).not_to_contain_text("江城志")
            assert not page.request.get(url + "/original?id=WL-1").ok
            print("reader search, hit, history, mixed ZIP and withdrawal OK")
        assert not errors, errors
    finally:
        page.close()
        process.terminate()
        process.wait()


if __name__ == "__main__":
    with TemporaryDirectory() as root, sync_playwright() as p:
        seed(root)
        browser = p.chromium.launch(
            executable_path=os.getenv("MAP_BROWSER_EXECUTABLE") or None
        )
        check(browser, root)
        if "--real" in sys.argv:
            check(
                browser,
                Path(__file__).resolve().parent.parent / "world-library-data",
                True,
            )
        browser.close()
