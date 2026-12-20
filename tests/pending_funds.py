"""python3 tests/pending_funds.py：學生還沒確認金額就追問，不接付費 AI。"""
import os
import subprocess
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as plans, sync_playwright() as pw:
    env = dict(os.environ, PORT="8198", PLAN_DIR=plans)
    env.pop("ANTHROPIC_API_KEY", None)
    srv = subprocess.Popen(["node", "server/index.js"], cwd=root, env=env)
    try:
        browser = pw.chromium.launch(args=["--use-angle=swiftshader"])
        page = browser.new_page(reduced_motion="reduce")
        page.goto("http://127.0.0.1:8198/")
        confirm = page.locator("#chips button", has_text="對，用這些算")

        def say(text, own=10, support=150):
            page.fill("#say", text)
            page.click("#send")
            expect(confirm).to_be_visible(timeout=10000)
            expect(page.locator(".msg.shiba").last).to_contain_text(f"存款 {own} 萬")
            expect(page.locator(".msg.shiba").last).to_contain_text(f"其他支援 {support} 萬")
            expect(page.locator(".way")).to_have_count(0)

        say("政大資管，平均84，想讀資料科學，存款10萬，家裡150萬，每個月存五千")
        say("我到底能不能去？")
        say("如果英鎊漲到45元，我還差多少？")
        say("如果只看艾希特大學的獎學金呢？只有這兩個可以申請嗎？")
        expect(page.locator(".grants").last).to_contain_text("15,000 英鎊")
        say("里茲呢？")
        expect(page.locator(".grants").last).to_contain_text("里茲")
        say("那兩間的訂金各多少？")
        expect(page.locator("#chat")).to_contain_text("2,500 英鎊")
        expect(page.locator("#chat")).to_contain_text("2,000 英鎊")
        say("牛津的訂金多少？")
        expect(page.locator(".msg.shiba").last).not_to_contain_text("里茲")
        say("如果要花 200 萬值得嗎？")
        say("如果存款變成 30 萬呢？")
        say("家裡其實是 180 萬", support=180)
        say("我的存款是 20 萬，可以更正嗎？", own=20, support=180)
        confirm.click()
        expect(page.locator(".way").first).to_be_visible(timeout=20000)
        expect(page.locator("#chat")).to_contain_text("用你的存款 20 萬、每月存 0.5 萬、其他支援 180 萬")
        print("PASS  先追問再確認，金額保留、兩校正確、確認後出方案")
    finally:
        if "browser" in locals(): browser.close()
        srv.terminate()
        srv.wait()
