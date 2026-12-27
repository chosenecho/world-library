"""Optional Chromium acceptance with a disposable local store."""

import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
from playwright.sync_api import expect, sync_playwright


def check():
    with TemporaryDirectory() as root, sync_playwright() as pw:
        process = subprocess.Popen(
            [
                sys.executable,
                "-B",
                str(Path(__file__).with_name("portal.py")),
                "--store",
                root,
                "--port",
                "0",
            ],
            stdout=subprocess.PIPE,
            text=True,
        )
        try:
            url = process.stdout.readline().strip()
            browser = pw.chromium.launch(
                executable_path=os.getenv("MAP_BROWSER_EXECUTABLE") or None
            )
            page = browser.new_page()
            page.set_default_timeout(8000)
            errors = []
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.goto(url)
            expect(page.locator("h1")).to_have_text("综合工作台")

            def sidebar(group, item):
                link = page.locator("#sidebar .subnav").get_by_text(item, exact=True)
                if not link.is_visible():
                    page.locator("#sidebar summary").get_by_text(
                        group, exact=True
                    ).click()
                link.click()

            assert "#" not in page.url
            sidebar("馆藏建设", "来源管理")
            page.locator(".section-head [data-action=newSource]").click()
            for key, value in [
                ("name", "年鉴"),
                ("language", "中文"),
                ("terms", "仅限本地"),
            ]:
                page.fill(f"dialog [name={key}]", value)
            page.click("dialog button.primary")
            expect(page.locator("#content")).to_contain_text("年鉴")
            page.locator("#content [data-action=upload]").first.click()
            page.set_input_files(
                "#files",
                [
                    dict(name=name, mimeType="text/plain", buffer="原件内容".encode())
                    for name in ("a.txt", "b.txt")
                ],
            )
            page.click("#filesForm button")
            expect(page.locator("#counts")).to_contain_text("重复 1", timeout=15000)
            page.get_by_text("核对原件", exact=True).first.click()
            expect(page.locator("#sample")).to_have_text("原件内容")
            page.fill("#reviewForm [name=locator]", "第 2 页")
            page.fill("#reviewForm [name=note]", "已比对")
            page.select_option("#reviewForm select[name=decision]", "checked")
            page.click("#reviewForm button[type=submit]")
            page.click("dialog [data-action=confirmReview]")
            expect(page.locator(".record-main")).to_contain_text("已比对")
            expect(page.locator("#content .badge").first).to_have_text("已核对")
            page.reload()
            page.get_by_text("进入加工", exact=True).click()
            page.locator("#history summary").click()
            expect(page.locator("#history")).to_contain_text("已比对")
            sidebar("审核与交付", "发布与交付")
            page.select_option("#editionChoice", index=1)
            page.fill("#editionForm [name=reason]", "首版目录")
            page.click("#editionForm button")
            expect(page.locator("#preview")).to_contain_text("仅目录")
            page.click("#confirmEdition")
            expect(page.locator("#editions")).to_contain_text("v1")
            sidebar("馆藏建设", "收录缺口")
            page.locator(".section-head [data-action=gap]").click()
            page.fill("#gapForm [name=title]", "年鉴附录")
            page.click("#gapForm button.primary")
            expect(page.locator("#coverage")).to_contain_text("缺口 1")
            sidebar("审核与交付", "发布与交付")
            page.select_option("#editionChoice", index=1)
            page.fill("#editionForm [name=reason]", "撤回测试")
            page.click("#editionForm button")
            page.click("#confirmEdition")
            expect(page.locator("#editions")).to_contain_text("v2")
            page.locator("#content .tabs").get_by_text("交付资料包").click()
            with page.expect_download() as capture:
                page.click("#downloadPackage")
            import zipfile

            with zipfile.ZipFile(capture.value.path()) as archive:
                assert archive.read("records.json") == b"[]"
            assert not errors, errors
            browser.close()
            print(
                "PASS source, upload, deduplication, preview, review, reload, publish, gaps, withdraw and export"
            )
        finally:
            process.terminate()
            process.wait(timeout=8)
            process.stdout.close()
            time.sleep(1)


if __name__ == "__main__":
    check()
