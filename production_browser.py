"""Chromium acceptance for ingestion, decisions, revision and local delivery."""

import json
from decimal import Decimal
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import time

from playwright.sync_api import expect, sync_playwright
from test_production import fixture, PEOPLE, MONEY, CSV


def service(root):
    process = subprocess.Popen(
        [
            sys.executable,
            "-B",
            "-X",
            "utf8",
            str(Path(__file__).with_name("portal.py")),
            "--store",
            str(root),
            "--port",
            "0",
            "--reader-port",
            "0",
        ],
        stdout=subprocess.PIPE,
        text=True,
    )
    address = process.stdout.readline().strip()
    public = process.stdout.readline().strip().rstrip("/")
    if not address or not public:
        process.terminate()
        raise RuntimeError("The paired services did not start")
    return process, address, public


def check():
    with TemporaryDirectory() as root, sync_playwright() as pw:
        fixture(root)
        portal, link, public = service(root)
        browser = pw.chromium.launch(
            executable_path=os.getenv("MAP_BROWSER_EXECUTABLE") or None
        )
        page = browser.new_page(viewport=dict(width=1366, height=960))
        page.set_default_timeout(9000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on(
            "console",
            lambda e: errors.append(e.text[:150]) if e.type == "error" else None,
        )

        def button(action):
            return page.locator(f'[data-action="{action}"]:visible').first

        def goto(q):
            page.locator("#root:not([aria-busy])").wait_for()
            page.goto(link.split("#")[0] + "?view=" + q)
            page.locator("#content").wait_for()

        def review():
            page.locator("[data-action=editorTab][data-value=meta]").click()
            page.fill("#reviewForm [name=locator]", "附表 1")
            page.fill("#reviewForm [name=note]", "核对原表与换算")
            page.click("#reviewForm button[type=submit]")
            button("confirmReview").click()
            expect(page.locator(".record-main")).to_contain_text("核对原表与换算")

        def adopt():
            page.fill("#adoptReason", "核对来源、年份与单位")
            page.click("[data-action=decide][data-value=adopted]")
            button("confirmChoice").click()
            expect(page.locator("#proposed")).to_contain_text("已采用")

        try:
            page.goto(link)
            expect(page.locator("h1")).to_have_text("综合工作台")
            assert "#" not in page.url
            expect(page.locator(".reader-link")).to_have_attribute("href", public)
            for url in (
                "/state",
                "/projects",
                "/matrix?id=1",
                "/delivery?id=1",
                "/production.js",
            ):
                assert page.request.get(public + url).status == 404
            goto("sources")
            button("newSource").click()
            for k, v in (
                ("name", "核验项目组"),
                ("language", "中文"),
                ("terms", "仅供本地核验"),
            ):
                page.fill(f"dialog [name={k}]", v)
            page.click("dialog button.primary")
            expect(page.locator(".explorer")).to_contain_text("核验项目组")
            button("upload").click()
            page.set_input_files(
                "#files",
                dict(name="补充表.csv", mimeType="text/csv", buffer=CSV.encode()),
            )
            page.click("#filesForm button")
            page.get_by_text("核对原件", exact=True).click()
            expect(page.locator("#sample")).to_contain_text("2.50001")
            button("useCSV").click()
            page.locator("#content nav.tabs").first.get_by_text(
                "数据标准化", exact=True
            ).click()
            expect(page.locator("h1")).to_have_text("数据标准化")
            expect(page.locator("#reviewForm [name=table]")).to_have_value(
                CSV.replace("\r\n", "\n")
            )
            page.locator("#content nav.tabs").first.get_by_text(
                "原件对照", exact=True
            ).click()
            page.locator("[data-action=editorTab][data-value=table]").click()
            button("inspectTable").click()
            expect(page.locator('dialog [data-row="1"][data-col="2"]')).to_have_value(
                "2.50001"
            )
            button("applyTable").click()
            page.click("[data-action=saveDraft][data-value=normalize]")
            expect(page.locator("h1")).to_have_text("数据标准化")
            page.fill("#mapping input[name=metric]", MONEY)
            page.locator("#mapping input[name=metric]").blur()
            page.fill("#mapping [name=originalUnit]", "亿美元")
            page.fill("#mapping [name=scale]", "100000000")
            page.fill("#mapping [name=conversion]", "每亿乘 10^8")
            button("loadColumns").click()
            expect(page.locator("[name=wide]")).to_be_checked()
            button("normalize").click()
            expect(page.locator("#normalized")).to_contain_text("3 个候选值")
            expect(page.locator("#normalized")).to_contain_text("1 项缺失")
            button("template").click()
            page.click("dialog form button.primary")
            expect(page.locator("dialog")).not_to_be_visible()
            page.click("[data-action=editorTab][data-value=meta]")
            page.fill("#reviewForm [name=locator]", "附表 1")
            page.click("[data-action=saveDraft][data-value=submit]")
            expect(page.locator("h1")).to_have_text("质量与审核")
            page.get_by_text("打开原件复核", exact=True).click()
            review()
            print(
                "PASS CSV, normalization, mapping template, draft, queue, evidence and review"
            )
            goto("production")
            button("newProject").click()
            page.fill("#newProject [name=title]", "地区统计")
            page.fill("#newProject [name=years]", "2023, 2024")
            page.check("#newProject [name=region][value=AAA]")
            page.check("#newProject [name=region][value=BBB]")
            for metric in (MONEY, PEOPLE):
                page.check(f'#newProject [name=metric][value="{metric}"]')
            page.click("#newProject button.primary")
            expect(page.locator("h1")).to_have_text("数据生产矩阵")
            expect(page.locator(".matrix-table")).to_contain_text("3 个来源")
            expect(page.locator(".matrix-table")).to_contain_text("数据缺口")
            page.get_by_text("国家 × 年份", exact=True).click()
            expect(page.locator(".matrix-table th").nth(1)).to_contain_text("2023")
            page.get_by_text("指标 × 年份", exact=True).click()
            expect(page.locator(".matrix-table th").first).to_have_text("指标")
            page.get_by_text("国家 × 指标", exact=True).click()
            expect(page.locator(".matrix-table th").first).to_have_text("国家与地区")
            page.locator("input[name=entry]").nth(1).check()
            button("batchDraft").click()
            button("confirmBatch").click()
            expect(page.locator(".matrix-table")).to_contain_text("采用草稿")
            page.locator("[data-action=inspectCell]").first.click()
            page.get_by_text("进入核验与计算", exact=True).click()
            expect(page.locator("#candidates")).to_contain_text("核验项目组")
            page.locator(".candidate").filter(has_text="核验项目组").locator(
                "[data-action=selectCandidate]"
            ).click()
            expect(page.locator("#proposed")).to_contain_text("250001000")
            page.fill("#adoptReason", "需要保留的理由")
            page.get_by_text("原始证据", exact=True).click()
            expect(page.locator("dialog.evidence-drawer")).to_contain_text("2.50001")
            page.keyboard.press("Escape")
            expect(page.locator("#adoptReason")).to_have_value("需要保留的理由")
            page.get_by_text("指标口径", exact=True).click()
            expect(page.locator("#adoptReason")).to_have_value("需要保留的理由")
            expect(page.locator("#proposed")).to_contain_text("250001000")
            adopt()
            goto("production&mode=verify&id=1&region=AAA&year=2024&metric=" + PEOPLE)
            adopt()
            goto("production&mode=calculate&id=1&region=AAA&year=2024&metric=" + MONEY)
            expect(page.locator(".verify-grid")).to_contain_text("12,500.05")
            button("saveCalc").click()
            expect(page.locator(".verify-grid")).to_contain_text("输入有效")
            for label in ["引用到专题", "引用试算到专题"]:
                page.get_by_text(label, exact=True).click()
                expect(page.locator("dialog")).to_contain_text("地区统计")
                button("confirmReference").click()
                expect(page.locator("dialog")).not_to_be_visible()
                expect(page.locator("#root")).not_to_have_attribute("aria-busy", "true")
            page.get_by_text("版本变化", exact=True).click()
            button("reviewReminder").click()
            page.fill("dialog [name=message]", "核对修订后的人均值")
            page.click("dialog form button.primary")
            expect(page.locator("dialog")).not_to_be_visible()
            goto("home&mode=queue")
            expect(page.locator("#content")).to_contain_text("核对修订后的人均值")
            print(
                "PASS project, matrix orientations, batch drafts, comparison, adoption and calculation"
            )

            # Use two projects which cannot supply the other input themselves.
            for title, code in [("单项人口", PEOPLE), ("单项制造业", MONEY)]:
                goto("production")
                button("newProject").click()
                page.fill("#newProject [name=title]", title)
                page.fill("#newProject [name=years]", "2024")
                page.check("#newProject [name=region][value=AAA]")
                page.check(f'#newProject [name=metric][value="{code}"]')
                page.click("#newProject button.primary")
                expect(page.locator("h1")).to_have_text("数据生产矩阵")
                page.get_by_text("国家 × 年份", exact=True).click()
                page.select_option("[name=raw]", "1")
                expect(page.locator(".matrix-table")).to_be_visible()
                page.locator("[data-action=inspectCell]").first.click()
                page.get_by_text("进入核验与计算", exact=True).click()
                if code == MONEY:
                    page.locator(".candidate").filter(has_text="核验项目组").locator(
                        "[data-action=selectCandidate]"
                    ).click()
                    expect(page.locator("#proposed")).to_contain_text("250001000")
                adopt()
                page.get_by_text("返回矩阵", exact=True).click()
                expect(page.locator(".matrix-table th").nth(1)).to_contain_text("2024")
                expect(page.locator("[name=raw]")).to_have_value("1")
            goto(
                "production&mode=calculate&id=3&population=2&region=AAA&year=2024&metric="
                + MONEY
            )
            expect(page.locator(".verify-grid")).to_contain_text("12,500.05")
            button("saveCalc").click()
            expect(page.locator(".verify-grid")).to_contain_text("输入有效")
            print("PASS comparison tabs, matrix state and cross-project calculation")

            goto("production&mode=outline&id=1")
            expect(page.locator("input[name=references]")).to_be_checked()
            expect(page.locator("input[name=derived]")).to_be_checked()
            page.fill("[name=intro]", "按地区与年度编制")
            page.locator("[data-form=outline] button.primary").click()
            expect(page.locator("section.panel")).to_contain_text("按地区与年度编制")
            button("submitProject").click()
            with page.expect_download() as adopted:
                button("exportAdopted").click()
            exported = adopted.value.path().read_text(encoding="utf-8-sig")
            assert (
                len(exported.splitlines()) == 3
                and "250001000" in exported
                and "20000" in exported
            )
            page.fill("dialog [name=reason]", "只送审已核验的两项")
            page.click("dialog form button.primary")
            button("confirmSubmit").click()
            expect(page.locator("dialog")).to_contain_text("2 / 8 条目标记录")
            page.fill("dialog [name=note]", "同意交付")
            page.click("dialog [name=decision][value=passed]")
            expect(page.locator("dialog")).not_to_be_visible()
            expect(page.locator("#content table")).to_contain_text("已通过")
            goto("delivery&mode=products")
            with page.expect_download() as capture:
                button("exportProduct").click()
            data = json.loads(capture.value.path().read_text(encoding="utf8"))
            assert len(data["snapshot"]["adopted"]) == 2
            assert len(data["snapshot"]["calculations"]) == 1
            assert Decimal(data["snapshot"]["calculations"][0]["value"]) == Decimal(
                "12500.05"
            )
            assert len(data["snapshot"]["outline"]["content"]["references"]) == 1
            assert data["snapshot"]["outline"]["content"]["intro"] == "按地区与年度编制"
            assert not page.request.get(public + "/detail?id=WL-1").ok
            goto("process&mode=proof&id=1")
            page.fill("#reviewForm [name=note]", "原表存在争议，需再核实")
            page.select_option("#reviewForm [name=decision]", "conflict")
            page.click("#reviewForm button[type=submit]")
            button("confirmReview").click()
            expect(page.locator(".record-main")).to_contain_text("原表存在争议")
            goto("production&mode=matrix&id=1")
            expect(page.locator(".matrix-table")).to_contain_text("待重核")
            goto("quality&mode=projects")
            button("submission").click()
            expect(page.locator("dialog")).to_contain_text("不能通过或导出")
            feedback = browser.new_page()
            feedback.goto(public + "/?view=help&mode=feedback&id=WL-1")
            feedback.fill("[name=message]", "请核对指标单位")
            with feedback.expect_download() as f:
                feedback.click("[data-form=feedback] button.primary")
            goto("quality&mode=feedback")
            button("feedbackImport").click()
            page.set_input_files("dialog [type=file]", f.value.path())
            page.click("dialog form button.primary")
            report = page.locator("#content article").filter(has_text="请核对指标单位")
            expect(report).to_be_visible()
            report.locator("[data-action=resolveFeedback]").click()
            page.fill("dialog [name=reply]", "已核对原表单位")
            page.click("dialog form button.primary")
            expect(page.locator("dialog")).not_to_be_visible()
            page.get_by_text("已处理", exact=True).click()
            expect(page.locator("#content article")).to_contain_text("已核对原表单位")
            feedback.close()
            print("PASS offline feedback exchange and resolution")
            assert not errors, errors
            print(
                "PASS outline, review snapshot, download, reader isolation and invalidation"
            )
        except BaseException:
            print(
                "Page",
                page.title(),
                "Notice",
                page.locator("#toast").text_content(),
                errors,
            )
            raise
        finally:
            browser.close()
            portal.terminate()
            portal.wait(timeout=10)
            portal.stdout.close()
            time.sleep(1)


if __name__ == "__main__":
    check()
