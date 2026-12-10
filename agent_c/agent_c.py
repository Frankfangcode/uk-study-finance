"""Agent C 的固定步驟管線（HW2 C 分頁 §三 1〜7）。

  1. 驗證輸入   缺必要欄位 → 回報 A 追問（A2A input-required）；授權不足 → auth-required
  2. 取得參數   匯率快照（沿用 B 鎖定的 fx_snapshot_id）
  3. 成本與缺口 逐校 cost_calc → gap_calc
  4. 貸款配對   loan_match（同額比較，先看月付負擔再比總利息）
  5. 還款試算   amortize / dsr（包含在 loan_match 結果中）
  6. 情境模擬   scenario_sim
  7. 白話說明   explain.py：模型只能引用上面算出的數字

計算順序寫死在程式裡，不讓模型決定，確保結果可重現（HW2 C (2) Orchestration）。
工具一律透過 `tools.call(name, **args)` 呼叫：伺服器上接 fin-calc-mcp，測試時接本機函式。
"""
from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, Protocol

REQUIRED_PROFILE_FIELDS = {
    "own_funds_twd": "自備款（新臺幣）",
    "family_support_twd": "家庭可支援金額（新臺幣）",
    "degree": "學位別（master／phd）",
}
REQUIRED_CONSENT_LEVEL = 2  # C 需要 Level 2 財務授權


class Tools(Protocol):
    async def call(self, name: str, **args: Any) -> dict[str, Any]: ...


class LocalTools:
    """不經 MCP、直接呼叫 fin_calc（給單元測試與離線 Demo 用）。"""

    async def call(self, name: str, **args: Any) -> dict[str, Any]:
        import fin_calc
        return getattr(fin_calc, name)(**args)


Progress = Callable[[str], Awaitable[None]]


async def _noop(_: str) -> None:
    return None


# ------------------------------------------------------------ 1. 驗證輸入
def check_request(req: dict[str, Any]) -> dict[str, Any]:
    """回傳 {"auth_required": bool, "missing": [欄位...]}。"""
    if int(req.get("consent_level") or 0) < REQUIRED_CONSENT_LEVEL:
        return {"auth_required": True, "missing": []}
    profile = req.get("profile") or {}
    missing = [k for k in REQUIRED_PROFILE_FIELDS if profile.get(k) in (None, "")]
    if not req.get("programs"):
        missing.append("programs")  # B 的成本 JSON；理論上 A 一定會帶
    return {"auth_required": False, "missing": missing}


def parse_income_band(profile: dict[str, Any]) -> float | None:
    """family_income_twd（數字）或 family_income_band（如 "<=114萬"）→ 年收入上限。"""
    if profile.get("family_income_twd") is not None:
        return float(profile["family_income_twd"])
    band = profile.get("family_income_band")
    if not band:
        return None
    m = re.search(r"([\d.]+)\s*萬", str(band))
    if m:
        return float(m.group(1)) * 10000
    m = re.search(r"[\d,]+", str(band))
    return float(m.group(0).replace(",", "")) if m else None


# --------------------------------------------------------- 2〜6 逐校試算
async def compute_program(
    prog: dict[str, Any],
    req: dict[str, Any],
    tools: Tools,
    snapshot_id: str | None,
) -> dict[str, Any]:
    profile = req["profile"]
    costs = prog.get("costs") or {}
    assumptions: list[str] = []
    sources: list[dict[str, Any]] = []
    pid = prog.get("program_id", "unknown")

    tuition = costs.get("tuition") or {}
    if tuition.get("amount") is None or tuition.get("status") in ("pending", "待確認"):
        # B 與 C 的約定 3：待確認不能當 0
        return {"school_id": pid, "status": "insufficient",
                "note": "學費待確認，此學程缺口尚未完整", "assumptions": [], "sources": []}

    currency = tuition.get("currency", "GBP")
    fx = await tools.call("fx_rate", currency=currency, snapshot_id=snapshot_id)
    snapshot_id = fx["fx_snapshot_id"]
    sources.append({"field": "fx_rate", "url": fx["source_url"], "updated_at": fx["updated_at"]})
    if fx.get("is_estimate"):
        assumptions.append(f"{currency} 匯率採 {fx['rate']}（快照 {snapshot_id}，{fx['as_of'][:10]}）")

    months = int(prog.get("duration_months") or (costs.get("living") or {}).get("months") or 12)
    living = costs.get("living") or {}
    monthly_living = living.get("monthly")
    if monthly_living is None:
        from params import LIVING_COST_BASELINE as LCB
        monthly_living = LCB["London"] if prog.get("in_london") else LCB["_default_UK"]
        assumptions.append(f"生活費採城市基準 {currency} {monthly_living}／月")
        sources.append({"field": "living", "url": LCB["source_url"], "updated_at": LCB["updated_at"]})

    one_off = 0.0
    for key in ("visa_fee", "health_surcharge"):
        if (costs.get(key) or {}).get("amount") is not None:
            one_off += float(costs[key]["amount"])
    for item in costs.get("other_one_off") or []:
        one_off += float(item["amount"])

    twd_expenses = float(req.get("twd_expenses_twd") or 0)
    if req.get("twd_expenses_twd") is None:
        assumptions.append("未提供機票等台幣支出，以 0 計")
    handoff = req.get("handoff_to_C") or {}
    insurance = handoff.get("mandatory_insurance_twd")
    if insurance:
        twd_expenses += float(insurance)
        assumptions.append(f"已納入 D 回傳的學校強制保險費 NT${int(insurance):,}")

    for key, c in costs.items():
        if isinstance(c, dict) and c.get("source_url"):
            sources.append({"field": key, "url": c["source_url"], "updated_at": c.get("updated_at")})

    # 只扣「確定符合」的獎學金（B 與 C 的約定 2）
    sch_foreign_equiv, sch_twd, pending_sch = 0.0, 0.0, []
    for s in prog.get("scholarships") or []:
        amt = s.get("amount_total_est")
        if amt is None:
            continue
        if s.get("eligibility") == "eligible":
            s_cur = s.get("currency", currency)
            s_fx = fx if s_cur == currency else await tools.call(
                "fx_rate", currency=s_cur, snapshot_id=snapshot_id)
            sch_twd += float(amt) * s_fx["rate"]
            sch_foreign_equiv += float(amt) * s_fx["rate"] / fx["rate"]
        else:
            pending_sch.append(s.get("id"))
    if pending_sch:
        assumptions.append(f"申請中或可能符合的獎學金（{', '.join(map(str, pending_sch))}）未計入可用資金")

    cost = await tools.call("cost_calc", tuition=float(tuition["amount"]),
                            monthly_living=float(monthly_living), months=months,
                            one_off_foreign=one_off, fx=fx["rate"], twd_expenses=twd_expenses)
    gap = await tools.call("gap_calc", total_cost_twd=cost["total_cost_twd"],
                           own_funds_twd=float(profile["own_funds_twd"]),
                           family_support_twd=float(profile["family_support_twd"]),
                           confirmed_scholarship_twd=sch_twd)

    income = profile.get("expected_monthly_income_twd")
    if not income:
        assumptions.append("未提供畢業後預期月收入，負擔比無法計算，需以保證人或家庭收入評估")
    family_income = parse_income_band(profile)
    if family_income is None:
        assumptions.append("未提供家庭年收入，寬限期利息以「無補貼」保守估計")

    loans: dict[str, Any] = {"options": [], "excluded": [], "ranking_basis": None}
    if gap["suggested_loan_twd"] > 0:
        loans = await tools.call("loan_match", loan_amount=gap["suggested_loan_twd"],
                                 degree=profile["degree"], family_income_twd=family_income,
                                 duration_months=months, monthly_income=income,
                                 siblings_abroad=int(profile.get("siblings_abroad") or 0))
        assumptions.append("利率為機動計息試算值，實際以銀行公告為準")
        for o in loans["options"]:
            sources.append({"field": f"loan:{o['loan_id']}", "url": o["source_url"],
                            "updated_at": o["updated_at"]})

    # 情境模擬用教育部留學貸款的條件（若符合），否則用排名第一的方案
    ref = next((o for o in loans["options"] if o["loan_id"] == "MOE-STUDY-ABROAD"),
               loans["options"][0] if loans["options"] else None)
    from params import LOAN_PRODUCTS
    ref_cap = None
    if ref:
        prod = next(p for p in LOAN_PRODUCTS if p["loan_id"] == ref["loan_id"])
        ref_cap = prod["cap_by_degree"][profile["degree"]]
    base = {
        "tuition": float(tuition["amount"]), "monthly_living": float(monthly_living),
        "months": months, "one_off_foreign": one_off, "fx": fx["rate"],
        "twd_expenses": twd_expenses, "own_funds_twd": float(profile["own_funds_twd"]),
        "family_support_twd": float(profile["family_support_twd"]),
        "confirmed_scholarship_foreign": sch_foreign_equiv,
        "loan_rate": ref["rate"] if ref else None,
        "amortize_months": ref["amortize_months"] if ref else None,
        "loan_cap": ref_cap, "monthly_income": income,
    }
    scen = await tools.call("scenario_sim", base=base)
    settle = await tools.call("fx_settlement", tuition_foreign=float(tuition["amount"]), fx=fx["rate"])

    return {
        "school_id": pid,
        "university": prog.get("university"),
        "program": prog.get("program"),
        "city": prog.get("city"),
        "in_london": prog.get("in_london"),
        "duration_months": months,
        "status": "ok",
        "currency": currency,
        "fx": {"rate": fx["rate"], "as_of": fx["as_of"], "is_estimate": fx["is_estimate"],
               "fx_snapshot_id": snapshot_id},
        "cost_breakdown": cost,
        "total_cost_twd": cost["total_cost_twd"],
        "confirmed_scholarship_twd": round(sch_twd),
        "gap_twd": gap["gap_twd"],
        "surplus_twd": gap["surplus_twd"],
        "loan_amount": gap["suggested_loan_twd"],
        "loans": loans["options"],
        "loans_excluded": loans["excluded"],
        "ranking_basis": loans["ranking_basis"],
        "fx_settlement": settle,
        "scenarios": scen["scenarios"],
        # 給 D 的欄位（缺口與月生活費、修業月數、城市）
        "for_D": {"monthly_living_foreign": float(monthly_living), "currency": currency,
                  "months": months, "tuition_foreign": float(tuition["amount"]),
                  "deposit_foreign": tuition.get("deposit")},
        "assumptions": assumptions,
        "sources": sources,
    }


async def run_c(
    req: dict[str, Any],
    tools: Tools,
    progress: Progress = _noop,
    explain: Callable[[dict[str, Any]], Awaitable[dict[str, str]]] | None = None,
) -> dict[str, Any]:
    """完整跑一次 C，回傳 HW2 定義的共用信封（9 欄位）。呼叫前請先 check_request。"""
    snapshot_id = req.get("fx_snapshot_id")
    schools = []
    for prog in req["programs"]:
        await progress(f"正在計算 {prog.get('university') or prog.get('program_id')} 的資金缺口…")
        schools.append(await compute_program(prog, req, tools, snapshot_id))
        if schools[-1].get("fx"):
            snapshot_id = schools[-1]["fx"]["fx_snapshot_id"]  # 後續學校沿用同一快照

    ok = [s for s in schools if s["status"] == "ok"]
    payload: dict[str, Any] = {"fx_snapshot_id": snapshot_id, "schools": schools}
    if explain and ok:
        await progress("正在撰寫白話說明…")
        res = await explain(payload)
        payload["explanation"] = res["text"]
        payload["explanation_by"] = res["by"]  # 哪個模型寫的，方便 E 稽核

    assumptions = sorted({a for s in schools for a in s.get("assumptions", [])})
    sources = [src for s in schools for src in s.get("sources", [])]
    return {
        "plan_id": req.get("plan_id"),
        "revision": req.get("revision"),
        "agent": "C",
        "status": "ok" if len(ok) == len(schools) else "insufficient",
        "payload": payload,
        "assumptions": assumptions,
        "sources": sources,
        "generated_at": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        "ai_generated": True,
    }
