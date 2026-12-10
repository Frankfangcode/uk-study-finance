"""C 的七個計算工具（純 Python，無模型）。

fin-calc-mcp 把這些函式包成 MCP Tool；測試直接呼叫它們。
每個函式都回傳 dict，附 formula / source_url / updated_at，
讓報告裡的每個數字都能追到出處（HW3 §4.3）。

金額一律用 Decimal 計算、四捨五入到元（ROUND_HALF_UP），
避免浮點誤差讓結果和人工 Excel 對不上。
"""
from __future__ import annotations

import math
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from params import (
    DSR_LIGHTS,
    FX_SNAPSHOTS,
    LOAN_PRODUCTS,
    MOE_SUBSIDY,
    RESERVE_RATIO,
    SETTLEMENT_DECLARATION_TWD,
)

D = Decimal


def _twd(x: Decimal | float | int) -> int:
    """四捨五入到元。"""
    return int(D(str(x)).quantize(D("1"), rounding=ROUND_HALF_UP))


# ---------------------------------------------------------------- 1. fx_rate
def fx_rate(currency: str, snapshot_id: str | None = None) -> dict[str, Any]:
    """取匯率快照。同一次規劃（plan_id + revision）要傳同一個 snapshot_id。

    snapshot_id 為 None 時取最新一份快照（Demo 為靜態表；
    正式版改成抓臺灣銀行牌告後寫入新快照）。
    """
    if snapshot_id is None:
        snapshot_id = max(FX_SNAPSHOTS, key=lambda k: FX_SNAPSHOTS[k]["as_of"])
    snap = FX_SNAPSHOTS.get(snapshot_id)
    if snap is None:
        raise ValueError(f"找不到匯率快照 {snapshot_id}")
    currency = currency.upper()
    if currency == "TWD":
        rate = 1.0
    elif currency in snap["rates"]:
        rate = snap["rates"][currency]
    else:
        raise ValueError(f"快照 {snapshot_id} 沒有 {currency} 匯率")
    return {
        "currency": currency,
        "rate": rate,
        "fx_snapshot_id": snapshot_id,
        "as_of": snap["as_of"],
        "is_estimate": snap["is_estimate"],
        "source_url": snap["source_url"],
        "updated_at": snap["as_of"],
    }


# -------------------------------------------------------------- 2. cost_calc
def cost_calc(
    tuition: float,
    monthly_living: float,
    months: int,
    one_off_foreign: float,
    fx: float,
    twd_expenses: float = 0,
    reserve_ratio: float = RESERVE_RATIO,
) -> dict[str, Any]:
    """總成本 = (學費 + 月生活費×月數 + 一次性外幣支出) × 匯率 + 台幣支出 + 預備金。"""
    living = D(str(monthly_living)) * months
    foreign = D(str(tuition)) + living + D(str(one_off_foreign))
    foreign_twd = foreign * D(str(fx))
    subtotal = foreign_twd + D(str(twd_expenses))
    reserve = subtotal * D(str(reserve_ratio))
    total = subtotal + reserve
    return {
        "breakdown_foreign": {
            "tuition": float(tuition),
            "living": float(living),
            "one_off": float(one_off_foreign),
            "total": float(foreign),
        },
        "breakdown_twd": {
            "tuition": _twd(D(str(tuition)) * D(str(fx))),
            "living": _twd(living * D(str(fx))),
            "one_off": _twd(D(str(one_off_foreign)) * D(str(fx))),
            "twd_expenses": _twd(twd_expenses),
            "reserve": _twd(reserve),
        },
        "total_cost_twd": _twd(total),
        "formula": "(tuition + monthly_living*months + one_off) * fx + twd_expenses, × (1 + reserve_ratio)",
        "reserve_ratio": reserve_ratio,
    }


# --------------------------------------------------------------- 3. gap_calc
def gap_calc(
    total_cost_twd: float,
    own_funds_twd: float,
    family_support_twd: float,
    confirmed_scholarship_twd: float = 0,
) -> dict[str, Any]:
    """資金缺口 = 總成本 − 自備款 − 家庭支援 − 已確定獎學金；建議貸款取整到萬元（無條件進位）。"""
    gap = (
        D(str(total_cost_twd))
        - D(str(own_funds_twd))
        - D(str(family_support_twd))
        - D(str(confirmed_scholarship_twd))
    )
    gap_i = _twd(gap)
    loan = 0 if gap_i <= 0 else int(math.ceil(gap_i / 10000) * 10000)
    return {
        "gap_twd": gap_i,
        "surplus_twd": -gap_i if gap_i < 0 else 0,
        "suggested_loan_twd": loan,
        "formula": "total_cost - own_funds - family_support - confirmed_scholarship；貸款 = ceil(缺口/10000)*10000",
    }


# -------------------------------------------------------------- 6. amortize
def amortize(
    principal: float,
    annual_rate: float,
    grace_months: int,
    amortize_months: int,
    grace_rate: float | None = None,
) -> dict[str, Any]:
    """寬限期只繳息；期滿後本息平均攤還。

    攤還月付 = P × r/(1 − (1+r)^−n)，r = 年利率/12。
    """
    P = D(str(principal))
    g_rate = D(str(annual_rate if grace_rate is None else grace_rate))
    grace_monthly = P * g_rate / 12
    r = D(str(annual_rate)) / 12
    n = amortize_months
    if r == 0:
        monthly = P / n
    else:
        monthly = P * r / (1 - (1 + r) ** -n)
    total_interest_grace = grace_monthly * grace_months
    total_interest_amort = monthly * n - P
    return {
        "principal": _twd(P),
        "grace_monthly": _twd(grace_monthly),
        "monthly": _twd(monthly),
        "grace_months": grace_months,
        "amortize_months": n,
        "interest_grace_total": _twd(total_interest_grace),
        "interest_amortize_total": _twd(total_interest_amort),
        "total_interest": _twd(total_interest_grace + total_interest_amort),
        "formula": "grace = P*grace_rate/12；monthly = P*r/(1-(1+r)^-n)",
    }


# --------------------------------------------------------------- 7. dsr
def dsr(monthly_payment: float, monthly_income: float | None) -> dict[str, Any]:
    """還款負擔比 = 攤還月付 / 預期月收入，並給燈號（<20% 綠、20–30% 黃、>30% 紅）。"""
    if not monthly_income:
        return {
            "dsr": None,
            "light": "unknown",
            "note": "本人無預期收入資料，需以保證人或家庭收入計算（R-04）",
            "formula": "monthly_payment / monthly_income",
        }
    ratio = D(str(monthly_payment)) / D(str(monthly_income))
    ratio_f = float(ratio.quantize(D("0.001"), rounding=ROUND_HALF_UP))
    light = "red"
    for upper, name in DSR_LIGHTS:
        if ratio_f <= upper:
            light = name
            break
    note = {
        "green": "正常",
        "yellow": "負擔偏重，建議降低缺口（提高自備款、改選生活費較低城市）",
        "red": "負擔偏高，不列為優先方案",
    }[light]
    return {"dsr": ratio_f, "light": light, "note": note,
            "formula": "monthly_payment / monthly_income"}


# ------------------------------------------------------------- 4. loan_match
def _subsidy_share(family_income_twd: float | None) -> float:
    """寬限期利息由教育部補貼的比例（1 = 全額、0.5 = 半額、0 = 自付）。"""
    if family_income_twd is None:
        return 0.0  # 不知道收入時採最保守的假設
    for upper, share in MOE_SUBSIDY:
        if family_income_twd <= upper:
            return share
    return 0.0


def loan_match(
    loan_amount: float,
    degree: str,
    family_income_twd: float | None,
    duration_months: int,
    monthly_income: float | None = None,
    siblings_abroad: int = 0,
) -> dict[str, Any]:
    """依資格篩選貸款方案，同額比較月付與總利息，先看月付負擔、再比學生實際負擔的總利息。

    同額比較：每個方案都借 compare_amount（缺口與各方案上限中最小者），排名才公平；
    各方案最多可借多少（max_loan_amount）與只靠它還缺多少另外列出。
    排序：有月收入時先比負擔比燈號（綠 → 黃 → 紅），同燈號再比總利息；
    沒有月收入時判斷不了燈號，先比月付，再比總利息。利率只有下限的方案一律用保守值。
    provider_type（本行承辦／合作／他行）只標示，不影響排序（R-08）。
    與網站版 modules/c/engine.js compareLoans 的規則相同。
    """
    eligible, excluded = [], []
    for p in LOAN_PRODUCTS:
        reasons = []
        if degree not in p["degrees"]:
            reasons.append(f"不適用學位別 {degree}")
        inc_cap = p.get("family_income_cap")
        # 家庭年收入沒填時照樣列出（與網站版相同），在 notes 提醒資格與補貼待確認；
        # 只有確定超過上限（且不是 2 人以上同時出國）才排除。
        if inc_cap is not None and siblings_abroad < 2 and family_income_twd is not None \
                and family_income_twd > inc_cap:
            reasons.append(f"家庭年收入超過 {inc_cap:,} 元")
        if reasons:
            excluded.append({"loan_id": p["loan_id"], "reasons": reasons})
        else:
            eligible.append(p)

    compare_amount = min([loan_amount] + [p["cap_by_degree"][degree] for p in eligible])
    options = []
    for p in eligible:
        cap = p["cap_by_degree"][degree]
        max_amount = min(loan_amount, cap)
        amount = compare_amount
        notes = []
        if p.get("family_income_cap") is not None and family_income_twd is None and siblings_abroad < 2:
            notes.append("家庭年收入沒填：資格與寬限期補貼待確認，補貼先以 0 計")
        if loan_amount > cap:
            notes.append(f"缺口超過額度上限 {cap:,} 元，只靠這個方案時不足 {int(loan_amount - cap):,} 元需另行籌措")
        fy_cap = p.get("first_year_cap_by_degree", {}).get(degree)
        if fy_cap and duration_months > p.get("one_shot_max_months", 0) and max_amount > fy_cap:
            notes.append(f"學制超過 {p['one_shot_max_months']} 個月，第一年最多撥貸 {fy_cap:,} 元")

        grace_m = p["grace_years_by_degree"][degree] * 12
        amort_m = (p["term_years_by_degree"][degree] - p["grace_years_by_degree"][degree]) * 12
        sched = amortize(amount, p["rate"], grace_m, amort_m, p.get("grace_rate"))

        share = _subsidy_share(family_income_twd) if p.get("moe_subsidy") else 0.0
        student_grace_monthly = _twd(D(sched["grace_monthly"]) * D(str(1 - share)))
        student_interest = sched["interest_amortize_total"] + _twd(
            D(sched["interest_grace_total"]) * D(str(1 - share)))
        stress = None
        if p.get("rate_is_floor"):
            s_rate = round(p["rate"] + p.get("floor_stress_add", 0.03), 5)
            s_sched = amortize(amount, s_rate, grace_m, amort_m)
            stress = {"rate": s_rate, "monthly": s_sched["monthly"],
                      "total_interest_student": s_sched["interest_amortize_total"]
                      + s_sched["interest_grace_total"],
                      "dsr": dsr(s_sched["monthly"], monthly_income)}
            notes.append(f"利率只有下限：若實際利率高 {p.get('floor_stress_add', 0.03) * 100:g} 個百分點"
                         f"（{s_rate * 100:.3f}%），月付約 {stress['monthly']:,} 元、"
                         f"總利息約 {stress['total_interest_student']:,} 元；排序用這個保守值")
        options.append({
            "loan_id": p["loan_id"],
            "name": p["name"],
            "provider_type": p["provider_type"],
            "loan_amount": int(amount),
            "max_loan_amount": int(max_amount),
            "shortfall_twd": int(loan_amount - max_amount),
            "rate": p["rate"],
            "rate_is_estimate": p["rate_is_estimate"],
            "rate_is_floor": bool(p.get("rate_is_floor")),
            "stress": stress,
            "grace_months": grace_m,
            "grace_monthly": sched["grace_monthly"],
            "grace_subsidy_share": share,
            "student_grace_monthly": student_grace_monthly,
            "amortize_months": amort_m,
            "monthly": sched["monthly"],
            "total_interest_student": student_interest,
            "repayment_source": "本人" if monthly_income else "保證人或家庭",
            "dsr": dsr(sched["monthly"], monthly_income),
            "notes": notes + p.get("notes", []),
            "source_url": p["source_url"],
            "updated_at": p["updated_at"],
        })

    has_income = bool(monthly_income)
    tier = {"green": 0, "yellow": 1, "red": 2}

    def sort_key(o: dict[str, Any]) -> tuple:
        v = o["stress"] or o  # 利率只有下限的方案用保守值，避免拿不到的低利率排到前面
        burden = tier.get(v["dsr"]["light"], 3) if has_income else v["monthly"]
        return (burden, v["total_interest_student"])

    options.sort(key=sort_key)
    for i, o in enumerate(options, 1):
        o["rank"] = i
    basis = (f"每個方案都借同樣的 {int(compare_amount):,} 元，"
             + ("先比月付負擔（負擔比燈號 綠 → 黃 → 紅），同燈號再比學生實際負擔的總利息"
                if has_income else
                "沒有出國後月收入、判斷不了燈號，所以先比月付，再比學生實際負擔的總利息")
             + "（利率只有下限的方案以下限 +3 個百分點計）；本行與合作身分不影響排序")
    return {
        "options": options,
        "excluded": excluded,
        "compare_amount": int(compare_amount),
        "ranking_basis": basis,
    }


# ---------------------------------------------------------- 5. scenario_sim
def scenario_sim(
    base: dict[str, Any],
    scenarios: list[str] | None = None,
) -> dict[str, Any]:
    """在基準參數上套情境，重算缺口、貸款、月付、負擔比。

    base 需含：tuition, monthly_living, months, one_off_foreign, fx, twd_expenses,
              own_funds_twd, family_support_twd, confirmed_scholarship_foreign,
              scholarship_fx, loan_rate, amortize_months, loan_cap, monthly_income
    """
    scenarios = scenarios or ["base", "fx_up_10", "scholarship_lost", "rate_up_1",
                              "fx_up_10_and_scholarship_lost"]
    labels = {
        "base": "基準",
        "fx_up_10": "匯率 +10%",
        "scholarship_lost": "獎學金落空",
        "rate_up_1": "利率 +1%",
        "fx_up_10_and_scholarship_lost": "匯率 +10% 且獎學金落空",
    }
    out = []
    for sid in scenarios:
        fx = D(str(base["fx"]))
        sch_fx = D(str(base.get("scholarship_fx", base["fx"])))
        rate = base.get("loan_rate")  # None = 不符合任何貸款，只算缺口
        sch = D(str(base.get("confirmed_scholarship_foreign", 0)))
        if "fx_up_10" in sid:
            fx *= D("1.1")
            sch_fx *= D("1.1")
        if "scholarship_lost" in sid:
            sch = D(0)
        if sid == "rate_up_1" and rate is not None:
            rate += 0.01
        cost = cost_calc(base["tuition"], base["monthly_living"], base["months"],
                         base["one_off_foreign"], float(fx), base.get("twd_expenses", 0))
        # 獎學金用未四捨五入的值帶進缺口，避免兩次捨入
        gap = gap_calc(cost["total_cost_twd"], base["own_funds_twd"],
                       base["family_support_twd"], float(sch * sch_fx))
        cap = base.get("loan_cap") or 0
        loan = min(gap["suggested_loan_twd"], cap) if rate is not None else 0
        if loan > 0:
            monthly = amortize(loan, rate, 0, base["amortize_months"])["monthly"]
            d = dsr(monthly, base.get("monthly_income"))
        else:
            monthly, d = 0, dsr(0, base.get("monthly_income"))
        out.append({
            "id": sid,
            "label": labels.get(sid, sid),
            "fx": float(fx),
            "total_cost_twd": cost["total_cost_twd"],
            "gap_twd": gap["gap_twd"],
            "loan_amount": loan,
            "loan_capped": rate is not None and gap["suggested_loan_twd"] >= cap,
            "monthly": monthly,
            "dsr": d["dsr"],
            "light": d["light"],
        })
    return {"scenarios": out,
            "formula": "每個情境以 cost_calc → gap_calc → amortize → dsr 重算"}


def fx_settlement(tuition_foreign: float, fx: float) -> dict[str, Any]:
    """學費單筆結匯是否達申報門檻（R-07）。"""
    amt = _twd(D(str(tuition_foreign)) * D(str(fx)))
    return {
        "suggested_amount_twd": amt,
        "needs_declaration": amt >= SETTLEMENT_DECLARATION_TWD,
        "note": "單筆結匯達新臺幣 50 萬元以上須填申報書；不得拆單規避申報",
    }
