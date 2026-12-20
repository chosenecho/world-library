"""Playwright acceptance with a disposable store. --real adds read-only v2 checks."""

from pathlib import Path
import os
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
        expect(page.locator("#results button").first).to_be_visible(timeout=15000)
        if real:
            page.fill("[name=q]", "日本 土地面积")
            page.locator("#filters .primary").click()
            expect(page.locator("#results")).to_contain_text("土地面积", timeout=15000)
            page.locator("#results button").first.click()
            expect(page.locator("article table")).to_be_visible()
            expect(page.locator("article canvas")).to_be_visible()
            page.click("#close")
            page.click("#toggle")
            expect(page.locator("#legend")).to_contain_text("拖动")
            print("real v2 reader OK")
        else:
            expect(page.locator("#total")).to_have_text("2 条资料")
            page.fill("[name=q]", "旧津")
            page.click("#filters .primary")
            expect(page.locator("#total")).to_have_text("1 条资料")
            page.fill("[name=q]", "新桥")
            page.click("#filters .primary")
            expect(page.locator("#results mark")).to_have_text("新桥")
            page.click("#results button")
            expect(page.locator("article mark")).to_have_text("新桥")
            expect(page.locator("article")).to_contain_text("旧桥落成")
            expect(page.locator("article table")).to_contain_text("300")
            page.click("summary")
            expect(page.locator("article details")).to_contain_text("第一段")
            page.click("#close")
            page.click("#chips button")
            expect(page.locator("#total")).to_have_text("2 条资料")
            page.click("#toggle")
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
            page.click("#clearBox")
            expect(page.locator("#total")).to_have_text("2 条资料")
            page.click("#batch")
            page.select_option("#mode", "file")
            expect(page.locator("#estimate")).to_contain_text("WL-2")
            with page.expect_download() as result:
                page.click("#save")
            with zipfile.ZipFile(result.value.path()) as z:
                assert "originals/WL-1.txt" in z.namelist()
            page.click("#dismiss")
            for route in [
                "/original?id=WL-2",
                "/original?id=../../etc",
                "/maintenance/drafts.sqlite",
            ]:
                assert not page.request.get(url + route).ok
            publish(root, action="withdraw")
            page.click("#filters .primary")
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
