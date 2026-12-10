"""驗收：計算結果要和 HW2 C 分頁第六節「計算範例」逐一相同。"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fin_calc import amortize, cost_calc, dsr, fx_settlement, gap_calc, loan_match, scenario_sim  # noqa: E402

# HW2 假設情境：英國一年制碩士；學費 £32,000、生活費 £1,500/月、簽證等 £1,300；
# 匯率 41.0；機票與保險 NT$60,000；自備款 30 萬、家庭支援 100 萬、已確定獎學金 £5,000；
# 預期月收入 NT$55,000。
FX = 41.0


def test_total_cost_and_gap():
    cost = cost_calc(32000, 1500, 12, 1300, FX, twd_expenses=60000)
    assert cost["total_cost_twd"] == 2_271_465
    gap = gap_calc(cost["total_cost_twd"], 300_000, 1_000_000, 5000 * FX)
    assert gap["gap_twd"] == 766_465
    assert gap["suggested_loan_twd"] == 770_000


def test_loan_and_dsr():
    res = loan_match(770_000, "master", 1_000_000, 12, monthly_income=55_000)
    moe = next(o for o in res["options"] if o["loan_id"] == "MOE-STUDY-ABROAD")
    assert moe["grace_monthly"] == 1_980
    assert moe["student_grace_monthly"] == 0      # 家庭年收入 ≤114 萬，全額補貼
    assert moe["monthly"] == 8_086
    assert moe["amortize_months"] == 108          # 期滿後 9 年攤還
    assert moe["dsr"]["dsr"] == 0.147
    assert moe["dsr"]["light"] == "green"
    assert len(res["options"]) >= 2               # 完成標準：至少 2 種貸款方案


def test_scenarios_match_hw2_table():
    base = dict(tuition=32000, monthly_living=1500, months=12, one_off_foreign=1300,
                fx=FX, twd_expenses=60000, own_funds_twd=300_000,
                family_support_twd=1_000_000, confirmed_scholarship_foreign=5000,
                loan_rate=0.02835, amortize_months=108, loan_cap=1_200_000,
                monthly_income=55_000)
    got = {s["id"]: s for s in scenario_sim(base)["scenarios"]}
    expected = {
        "base": (766_465, 770_000, 8_086, 0.147),
        "fx_up_10": (966_812, 970_000, 10_187, 0.185),
        "scholarship_lost": (971_465, 980_000, 10_292, 0.187),
        "rate_up_1": (766_465, 770_000, 8_442, 0.153),
        "fx_up_10_and_scholarship_lost": (1_192_312, 1_200_000, 12_602, 0.229),
    }
    for sid, (g, loan, m, r) in expected.items():
        s = got[sid]
        assert (s["gap_twd"], s["loan_amount"], s["monthly"], s["dsr"]) == (g, loan, m, r), sid
    assert got["fx_up_10_and_scholarship_lost"]["loan_capped"]


def test_settlement_reminder():
    s = fx_settlement(32000, FX)
    assert s["suggested_amount_twd"] == 1_312_000
    assert s["needs_declaration"] is True


def test_no_loan_when_surplus():
    gap = gap_calc(1_000_000, 800_000, 500_000, 0)
    assert gap["gap_twd"] == -300_000 and gap["suggested_loan_twd"] == 0


def test_income_over_cap_excluded():
    res = loan_match(770_000, "master", 2_500_000, 12)
    assert any(e["loan_id"] == "MOE-STUDY-ABROAD" for e in res["excluded"])


def test_dsr_without_income():
    assert dsr(8086, None)["light"] == "unknown"


def test_amortize_formula():
    assert amortize(770_000, 0.02835, 36, 108, grace_rate=0.03086)["monthly"] == 8_086


def test_floor_rate_loan_is_ranked_by_conservative_rate():
    """信貸的 2.598% 只是平均值（下限）：照下限算利息較少，但要用 +3 個百分點的保守值排序。"""
    r = loan_match(loan_amount=960000, degree="master", family_income_twd=1140000,
                      duration_months=12, monthly_income=55000)
    moe, personal = r["options"]
    assert moe["loan_id"] == "MOE-STUDY-ABROAD" and moe["rate"] == 0.02835
    assert personal["rate_is_floor"] and personal["stress"]["rate"] == 0.05598
    assert personal["total_interest_student"] < moe["total_interest_student"]  # 照下限算比較少
    assert personal["stress"]["total_interest_student"] > moe["total_interest_student"]
    assert any("排序用這個保守值" in n for n in personal["notes"])


def test_rank_by_monthly_burden_then_interest():
    """先看月付負擔再比總利息（與網站 modules/c/engine.js 相同）。"""
    r = loan_match(loan_amount=1_000_000, degree="master", family_income_twd=None,
                   duration_months=12, monthly_income=55_000)
    moe, personal = r["options"]
    assert moe["loan_id"] == "MOE-STUDY-ABROAD"
    assert moe["dsr"]["light"] == "green" and personal["stress"]["dsr"]["light"] == "yellow"
    # 信貸保守總利息較少，但月付負擔較重，所以排後面
    assert personal["stress"]["total_interest_student"] < moe["total_interest_student"]
    assert "先比月付負擔" in r["ranking_basis"]
    # 同燈號才比總利息：收入很高時兩個都綠燈，信貸保守總利息較少就排前面
    rich = loan_match(loan_amount=1_000_000, degree="master", family_income_twd=None,
                      duration_months=12, monthly_income=200_000)
    assert [o["loan_id"] for o in rich["options"]] == ["PERSONAL-UNSECURED", "MOE-STUDY-ABROAD"]
    # 沒有月收入：先比月付
    none = loan_match(loan_amount=1_000_000, degree="master", family_income_twd=None,
                      duration_months=12)
    assert none["options"][0]["loan_id"] == "MOE-STUDY-ABROAD"
    assert "先比月付，再比" in none["ranking_basis"]


def test_equal_amount_comparison():
    """同額比較：缺口超過信貸上限時，兩個方案都用 100 萬比；最多可借與不足額另列。"""
    r = loan_match(loan_amount=1_500_000, degree="master", family_income_twd=1_000_000,
                   duration_months=24, monthly_income=55_000)
    assert r["compare_amount"] == 1_000_000
    by = {o["loan_id"]: o for o in r["options"]}
    assert all(o["loan_amount"] == 1_000_000 for o in r["options"])
    assert by["MOE-STUDY-ABROAD"]["max_loan_amount"] == 1_200_000
    assert by["MOE-STUDY-ABROAD"]["shortfall_twd"] == 300_000
    assert by["PERSONAL-UNSECURED"]["shortfall_twd"] == 500_000
    assert any("第一年最多撥貸 600,000" in n for n in by["MOE-STUDY-ABROAD"]["notes"])


def test_missing_family_income_still_lists_moe():
    """家庭年收入沒填：教育部照樣列出（與網站版相同），補貼以 0 計並提醒待確認。"""
    r = loan_match(770_000, "master", None, 12, monthly_income=55_000)
    moe = next(o for o in r["options"] if o["loan_id"] == "MOE-STUDY-ABROAD")
    assert not r["excluded"]
    assert moe["grace_subsidy_share"] == 0 and moe["student_grace_monthly"] == moe["grace_monthly"]
    assert any("家庭年收入沒填" in n for n in moe["notes"])
