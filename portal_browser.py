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
            for key, value in [
                ("name", "年鉴"),
                ("language", "中文"),
                ("terms", "仅本地"),
            ]:
                page.fill(f"#sourceForm [name={key}]", value)
            page.click("#sourceForm button.primary")
            expect(page.locator("#sources")).to_contain_text("年鉴")
            page.click("#tasksTab")
            page.set_input_files(
                "#files",
                [
                    dict(name=name, mimeType="text/plain", buffer="原件内容".encode())
                    for name in ("a.txt", "b.txt")
                ],
            )
            page.click("#filesForm button")
            expect(page.locator("#counts")).to_contain_text("重复 1")
            page.get_by_text("核对原件").first.click()
            expect(page.locator("#sample")).to_have_text("原件内容")
            page.fill("#reviewForm [name=locator]", "第 2 页")
            page.fill("#reviewForm [name=note]", "已比对")
            page.select_option("#reviewForm select[name=decision]", "checked")
            page.click("#reviewForm button")
            expect(page.locator("#tasks")).to_contain_text("已核对")
            page.reload()
            page.click("#tasksTab")
            page.get_by_text("核对原件").first.click()
            expect(page.locator("#history")).to_contain_text("已比对")
            page.click("#closeReview")
            page.click("#editionTab")
            page.select_option("#editionChoice", index=1)
            page.fill("#editionForm [name=reason]", "首版目录")
            page.click("#editionForm button")
            expect(page.locator("#preview")).to_contain_text("仅目录")
            page.click("#confirmEdition")
            expect(page.locator("#editions")).to_contain_text("v1")
            page.click("#gapTab")
            page.fill("#gapForm [name=title]", "年鉴附录")
            page.click("#gapForm button.primary")
            expect(page.locator("#coverage")).to_contain_text("缺口 1")
            page.click("#editionTab")
            page.select_option("#editionChoice", index=1)
            page.fill("#editionForm [name=reason]", "撤回测试")
            page.click("#editionForm button")
            page.click("#confirmEdition")
            expect(page.locator("#editions")).to_contain_text("v2")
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

