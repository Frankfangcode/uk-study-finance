"""管線測試：不經 MCP／A2A，直接用 LocalTools 跑完整個 C。"""
import asyncio
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from agent_c import LocalTools, check_request, run_c  # noqa: E402
from explain import check_text, template_explanation  # noqa: E402


def load(name):
    return json.loads((ROOT / "examples" / name).read_text())


def test_hw2_end_to_end():
    req = load("request_hw2.json")
    assert check_request(req) == {"auth_required": False, "missing": []}
    env = asyncio.run(run_c(req, LocalTools()))
    assert env["agent"] == "C" and env["status"] == "ok" and env["ai_generated"] is True
    assert set(env) == {"plan_id", "revision", "agent", "status", "payload", "assumptions",
                        "sources", "generated_at", "ai_generated"}  # 共用信封 9 欄位
    s = env["payload"]["schools"][0]
    assert (s["total_cost_twd"], s["gap_twd"], s["loan_amount"]) == (2_271_465, 766_465, 770_000)
    assert s["loans"][0]["monthly"] == 8_086
    assert s["fx_settlement"]["needs_declaration"]
    assert len(s["scenarios"]) == 5


def test_missing_own_funds_asks_A():
    assert check_request(load("request_glasgow.json"))["missing"] == ["own_funds_twd"]


def test_level1_needs_auth():
    req = load("request_hw2.json")
    req["consent_level"] = 1
    assert check_request(req)["auth_required"]


def test_tuition_pending_is_not_zero():
    req = load("request_hw2.json")
    req["programs"][0]["costs"]["tuition"]["status"] = "pending"
    env = asyncio.run(run_c(req, LocalTools()))
    assert env["status"] == "insufficient"


def test_handoff_insurance_added():
    req = load("request_hw2.json")
    req["handoff_to_C"] = {"mandatory_insurance_twd": 20000}
    s = asyncio.run(run_c(req, LocalTools()))["payload"]["schools"][0]
    assert s["total_cost_twd"] == 2_271_465 + 21_000  # 2 萬 × 1.05 預備金


def test_template_passes_number_check():
    env = asyncio.run(run_c(load("request_hw2.json"), LocalTools()))
    text = template_explanation(env["payload"])
    assert check_text(text, env["payload"]) == []


def test_number_check_catches_invented_numbers_and_guarantees():
    env = asyncio.run(run_c(load("request_hw2.json"), LocalTools()))
    bad = "你一定貸得到 NT$999,999。"
    problems = check_text(bad, env["payload"])
    assert any("一定" in p for p in problems) and any("999,999" in p for p in problems)
