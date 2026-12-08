"""白話說明：模型切換、數字檢查後重寫、失敗時退回固定版型。不會真的呼叫 API。"""
import asyncio
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import explain as ex  # noqa: E402
from agent_c import LocalTools, run_c  # noqa: E402


def payload():
    req = json.loads((ROOT / "examples/request_hw2.json").read_text())
    return asyncio.run(run_c(req, LocalTools()))["payload"]


def test_provider_auto(monkeypatch):
    monkeypatch.delenv("C_LLM", raising=False)
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    assert ex.pick_provider() == "claude"
    monkeypatch.setenv("GEMINI_API_KEY", "x")
    assert ex.pick_provider() == "gemini"
    monkeypatch.setenv("C_LLM", "claude")
    assert ex.pick_provider() == "claude"


def test_rewrite_until_numbers_check(monkeypatch):
    replies = iter(["你一定貸得到，月付 NT$9,999。",  # 第 1 次：禁用語 + 捏造數字
                    "資金缺口 NT$766,465，可能符合教育部留學貸款，攤還月付約 NT$8,086，負擔比 14.7%。"])
    seen = []

    async def fake(history):
        seen.append(history[-1]["content"])
        return next(replies), True

    monkeypatch.delenv("C_EXPLAIN", raising=False)
    monkeypatch.setenv("C_LLM", "gemini")
    monkeypatch.setattr(ex, "_ask_gemini", fake)
    res = asyncio.run(ex.explain(payload()))
    assert res["by"] == ex.GEMINI_MODEL
    assert "766,465" in res["text"]
    assert "9,999" in seen[1] and "一定" in seen[1]  # 第 2 次的提示裡有指出問題


def test_truncated_reply_is_rewritten(monkeypatch):
    replies = iter([("資金缺口 NT$766,465，攤還月付 NT$8,086，負", False),  # 被截斷
                    ("資金缺口 NT$766,465，攤還月付約 NT$8,086，負擔比 14.7%。", True)])

    async def fake(history):
        return next(replies)

    monkeypatch.delenv("C_EXPLAIN", raising=False)
    monkeypatch.setenv("C_LLM", "gemini")
    monkeypatch.setattr(ex, "_ask_gemini", fake)
    res = asyncio.run(ex.explain(payload()))
    assert res["text"].endswith("14.7%。")


def test_falls_back_to_template_when_call_fails(monkeypatch):
    async def boom(history):
        raise RuntimeError("no api key")

    monkeypatch.delenv("C_EXPLAIN", raising=False)
    monkeypatch.setenv("C_LLM", "gemini")
    monkeypatch.setattr(ex, "_ask_gemini", boom)
    res = asyncio.run(ex.explain(payload()))
    assert res["by"].startswith("template") and "NT$2,271,465" in res["text"]


def test_amounts_get_thousands_separators():
    raw = "總成本 2251480 元，缺口 NT$951480，月付 10081元，負擔比 18.3%，2028 年入學，已寫 NT$960,000。"
    assert ex.format_amounts(raw) == (
        "總成本 2,251,480 元，缺口 NT$951,480，月付 10,081元，負擔比 18.3%，2028 年入學，已寫 NT$960,000。")


def test_llm_text_is_returned_with_separators(monkeypatch):
    async def fake(history):
        return "資金缺口 766465 元，攤還月付約 8086 元，負擔比 14.7%。", True

    monkeypatch.delenv("C_EXPLAIN", raising=False)
    monkeypatch.setenv("C_LLM", "gemini")
    monkeypatch.setattr(ex, "_ask_gemini", fake)
    res = asyncio.run(ex.explain(payload()))
    assert res["text"] == "資金缺口 766,465 元，攤還月付約 8,086 元，負擔比 14.7%。"
