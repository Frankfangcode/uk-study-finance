"""python3 tests/plan_storage.py：重新規劃時保留已儲存的結果，不接付費 AI。"""
import os
import socket
import subprocess
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as plans, sync_playwright() as pw:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}/"
    env = dict(os.environ, PORT=str(port), PLAN_DIR=plans)
    env.pop("ANTHROPIC_API_KEY", None)

    def launch():
        proc = subprocess.Popen(["node", "server/index.js"], cwd=root, env=env,
                                stdout=subprocess.PIPE, text=True)
        if url not in proc.stdout.readline():
            proc.terminate()
            proc.wait()
            raise RuntimeError("測試伺服器未啟動")
        return proc

    srv = launch()
    try:
        browser = pw.chromium.launch(args=["--use-angle=swiftshader"])
        page = browser.new_page(reduced_motion="reduce")
        page.goto(url)
        confirm = page.locator("#chips button", has_text="對，用這些算")

        errors, requests = [], []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("request", lambda req: requests.append(req.url.split("/")[-1]))
        page.fill("#say", "政大資管，平均84，想讀資料科學，存款10萬，家裡150萬，每個月存五千")
        page.click("#send")
        confirm.click()
        expect(page.locator("#chips button", has_text="儲存計畫")).to_be_visible(timeout=25000)
        page.click("#restart")
        save = page.get_by_role("button", name="儲存後重新規劃")
        page.route("**/api/save", lambda route: route.fulfill(status=503, json={"error": "測試失敗"}), times=1)
        save.click()
        retry = page.get_by_role("button", name="儲存失敗，請再試一次")
        expect(retry).to_be_visible()
        assert "forget" not in requests
        retry.click()
        resume = page.get_by_role("button", name="繼續上次的規劃")
        expect(resume).to_be_visible()
        assert "forget" not in requests and len(list(Path(plans).glob("*.json"))) == 1, requests
        srv.terminate()
        srv.wait()
        srv = launch()
        expect(page.locator("#restart")).to_be_hidden()
        resume.click()
        expect(page.locator(".way").first).to_be_visible(timeout=15000)
        page.locator("#dock button", has_text="注意事項").click()
        page.get_by_role("button", name="刪除我的資料").click()
        page.get_by_role("button", name="確認刪除").click()
        expect(page.locator("#chat")).to_contain_text("我是小柴")
        assert "forget" in requests and not list(Path(plans).glob("*.json")) and not errors
        print("PASS  儲存失敗可重試，重新規劃後可從磁碟接回，確認刪除才移除")
        browser.close()
    finally:
        srv.terminate()
        srv.wait()
