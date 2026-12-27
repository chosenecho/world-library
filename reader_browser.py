"""Playwright acceptance with a disposable store. --real adds read-only v2 checks."""

from pathlib import Path
import os
import time
from urllib.parse import urlsplit, parse_qs
import subprocess
import sys
from tempfile import TemporaryDirectory
import zipfile

from playwright.sync_api import sync_playwright, expect
from test_reader import seed, publish


def wait_camera(page, condition):
    until = time.monotonic() + 10
    while time.monotonic() < until:
        camera = parse_qs(urlsplit(page.url).query).get("cam")
        if camera and condition([float(v) for v in camera[0].split(",")]):
            return
        page.wait_for_timeout(50)
    raise AssertionError(f"camera did not settle at the expected position: {camera}")


def check_projection(page):
    """Check transitions, dateline continuity and round trips in CSS pixels."""
    result = page.evaluate("""async () => {
      const {projection,flightPath,wrap}=await import('/projection.js')
      let error=0
      for(const z of [0,.5,1.25,2.05,5,8]){
        const p=projection({lon:179.5,lat:35,z},1440,900)
        for(const lat of [-89.5,-81,-45,0,40,80,89.8])for (const lon of [-179.5,42,125,178]){
          const [x,y]=p.point(lon,lat)
          const [u,v]=p.inverse(x,y)
          error=Math.max(error,Math.abs(wrap(lon-u)),Math.abs(lat-v))
        }
      }
      const across=flightPath({lon:175,lat:-10,z:4},{lon:-175,lat:-8,z:4},1440,900)
      const journey=flightPath({lon:127.8,lat:36,z:4.3},{lon:10.5,lat:51,z:4.2},1440,900)
      const samples=Array.from({length:41},(_,i)=>journey.at(i/40))
      return {error,mid:across.at(.5),near:journey.at(.5),start:journey.at(0),end:journey.at(1),
        steady:samples.every((v,i)=>i===0||v.lon<=samples[i-1].lon)}
    }""")
    assert result["error"] < 1e-7, result
    assert abs(abs(result["mid"]["lon"]) - 180) < 1e-6, result
    assert result["near"]["z"] < 3 and result["steady"], result
    assert (
        abs(result["start"]["lon"] - 127.8) < 1e-8
        and abs(result["end"]["lon"] - 10.5) < 1e-8
    ), result


def check_atlas(page, url):
    """Exercise real projection changes, not only the presence of the canvas."""
    page.goto(url)
    page.fill("#filters input", "韩国")
    expect(page.locator("#matches")).to_contain_text("韩国 · 查看地图")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    expect(page.locator(".map-info")).to_contain_text("地区档案")
    wait_camera(page, lambda v: v[2] > 1)
    before = parse_qs(urlsplit(page.url).query)["cam"]
    page.get_by_text("查看地区档案", exact=True).click()
    expect(page.locator("h1")).to_contain_text("韩国")
    page.go_back()
    expect(page.locator(".map-info")).to_contain_text("地区档案")
    assert before == parse_qs(urlsplit(page.url).query)["cam"]
    page.fill("#place-search", "Seoul")
    expect(page.locator("#places")).to_contain_text("首尔")
    page.keyboard.press("Enter")
    expect(page.locator(".map-panel-head h2")).to_have_text("首尔")
    page.reload()
    expect(page.locator(".map-panel-head h2")).to_have_text("首尔")
    assert "region" not in parse_qs(urlsplit(page.url).query)
    page.click("[data-action=atlasReset]")
    wait_camera(page, lambda v: v == [0, 0, 0])
    box = page.locator("#map").bounding_box()
    at = [round(box["width"] * 0.62), round(box["height"] * 0.42)]

    def under_pointer():
        return page.evaluate(
            """async point=>{
          const {projection,parseView}=await import('/projection.js')
          const canvas=document.querySelector('#map')
          const cam=parseView(new URL(location).searchParams.get('cam'))
          return projection(cam,canvas.clientWidth,canvas.clientHeight).inverse(...point)
        }""",
            at,
        )

    first = under_pointer()
    page.mouse.move(box["x"] + at[0], box["y"] + at[1])
    page.mouse.wheel(0, -280)
    wait_camera(page, lambda v: v[2] > 0)
    after = under_pointer()
    assert all(abs(x - y) < 0.01 for x, y in zip(first, after)), (first, after)
    page.mouse.dblclick(box["x"] + at[0], box["y"] + at[1])
    wait_camera(page, lambda v: v[2] > 1)
    page.click(".layer-open")
    page.click("button[data-value=stats]")
    page.locator("#timeline [data-value=metric]").click()
    page.select_option(".map-info select[name=year]", "2024")
    page.fill("#place-search", "韩国")
    page.keyboard.press("Enter")
    expect(page.locator(".stat-value")).to_contain_text("4,991.90")
    page.locator("button[data-action=atlasCompare]").first.click()
    page.fill("#place-search", "德国")
    page.keyboard.press("Enter")
    page.locator("button[data-action=atlasCompare]").first.click()
    expect(page.locator(".region-comparison")).to_contain_text("韩国")
    expect(page.locator(".region-comparison")).to_contain_text("德国")
    page.click("[data-action=atlasPlay]")
    expect(page.locator("#year-label")).not_to_have_text("2024 年")
    page.click("[data-action=atlasPlay]")
    page.emulate_media(reduced_motion="reduce")
    page.click(".layer-open")
    page.click("button[data-value=objects]")
    page.wait_for_selector("[data-total]")
    page.click("[data-action=atlasReset]")
    page.click("#layer-note button")
    total = page.locator(".map-stage").get_attribute("data-total")
    assert int(total) > 5000
    expect(page.locator("#visible-count")).to_contain_text(f"{int(total):,}")
    assert page.locator("#total").inner_text() == f"{int(total):,} 条资料"
    page.click(".layer-open")
    page.click("button[data-value=imagery]")
    expect(page.locator("#total")).to_contain_text("134")
    assert not page.request.get(url + "/atlas/cities.json.gz").ok
    assert not page.request.get(url + "/atlas/../reader.py").ok
    print(
        "PASS map search, viewport restoration, anchored zoom, statistics, playback and clustering"
    )


def check_touch(browser, url):
    p = browser.new_page(
        viewport={"width": 390, "height": 844},
        device_scale_factor=2,
        has_touch=True,
        is_mobile=True,
        reduced_motion="reduce",
    )
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    try:
        p.goto(url + "/?view=map")
        p.wait_for_selector("#map")
        wait_camera(p, lambda _: True)
        assert p.locator("#map").evaluate(
            "c=>c.width===c.clientWidth*2 && c.height===c.clientHeight*2"
        )
        s = p.context.new_cdp_session(p)

        def pinch(kind, spread):
            s.send(
                "Input.dispatchTouchEvent",
                {
                    "type": kind,
                    "touchPoints": [
                        {"x": 195 - spread, "y": 408, "id": 1},
                        {"x": 195 + spread, "y": 425, "id": 2},
                    ]
                    if spread
                    else [],
                },
            )

        def zoom():
            return float(parse_qs(urlsplit(p.url).query)["cam"][0].split(",")[2])

        before = zoom()
        pinch("touchStart", 40)
        for dx in (60, 80, 112, 140):
            pinch("touchMove", dx)
        pinch("touchEnd", 0)
        wait_camera(p, lambda v: v[2] > before + 1)
        p.fill("#place-search", "韩国")
        p.press("#place-search", "Enter")
        expect(p.locator(".map-info")).to_contain_text("地区档案")
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert not errors, errors
        print(
            "PASS high density, reduced motion, touch pinch and portrait region selection"
        )
    finally:
        p.close()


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
        check_projection(page)

        def search(words):
            page.fill("#filters [name=q]", words)
            page.click("#filters .primary")
            expect(page.locator("#total")).to_be_visible()

        if real:
            check_atlas(page, url)
            check_touch(browser, url)
            page.emulate_media(reduced_motion="no-preference")
            page.goto(url)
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
            page.click("[data-action=openFilters]")
            form = page.locator("[data-form=applyFilters]")
            form.locator("[name=region]").select_option("KOR")
            form.locator("[name=source]").select_option("WDI")
            form.locator("[name=from]").fill("2024")
            form.locator("[name=to]").fill("2023")
            form.locator(".primary").click()
            expect(page.locator("dialog")).to_contain_text("起年不能晚于止年")
            form.locator("[name=to]").fill("2024")
            form.locator(".primary").click()
            expect(page.locator("dialog")).not_to_be_visible()
            expect(page.locator("#results")).to_contain_text("韩国 · 制造业增加值")
            args = parse_qs(urlsplit(page.url).query)
            assert all(
                args[k] == [v]
                for k, v in {
                    "region": "KOR",
                    "source": "WDI",
                    "from": "2024",
                    "to": "2024",
                }.items()
            )
            hit = (
                page.locator("#results .hit")
                .filter(has_text="韩国 · 制造业增加值")
                .first
            )
            expect(hit).to_be_visible()
            for selector, key in (
                (".result-title", "y"),
                ("a[href*='view=map']", "year"),
                ("a[href*='view=stats']", "years"),
            ):
                href = hit.locator(selector).first.get_attribute("href")
                assert parse_qs(urlsplit(href).query)[key] == ["2024"], href
            hit.locator(".result-title").click()
            expect(page.locator(".focus-number select[name=y]")).to_have_value("2024")
            expect(page.locator(".focus-number")).to_contain_text("4,991.90")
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
                page.locator(".result-actions summary").click()
                page.locator("[data-action=saveQuery]").click()
                page.locator(".result-actions summary").click()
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
            page.locator("article details.detail-extra summary").first.click()
            page.locator("article #history summary").first.click()
            expect(page.locator("article #history details").first).to_contain_text(
                "第一段"
            )
            page.locator("[data-action=bookmark]").click()
            page.go_back()
            page.click("#chips button")
            expect(page.locator("#total")).to_have_text("2 条资料")
            page.get_by_role("button", name="筛选", exact=True).click()
            page.get_by_text("地图选区", exact=True).click()
            expect(page.locator("#map")).to_have_class("selecting")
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
            page.locator(".map-info [data-action=atlasBox]").click()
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
            page.locator("#map-list .result-actions summary").click()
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
