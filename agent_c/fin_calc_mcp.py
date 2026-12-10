"""fin-calc-mcp：把 C 的七個計算函式包成 MCP Server（Streamable HTTP）。

啟動：uv run python fin_calc_mcp.py      → http://127.0.0.1:8202/mcp

對應 HW3 表 4：
  Tools     fx_rate、cost_calc、gap_calc、loan_match、amortize、dsr、scenario_sim
  Resources 生活費基準表、教育部留學貸款條件表
全部是唯讀計算，標 readOnlyHint=True。

TODO（正式版）：在這裡驗證 OAuth 2.1 token scope，
  B 只能呼叫 fx_rate；C 可呼叫全部；D 無權限（HW3 圖 7）。
"""
import json
import os
from typing import Any

from mcp.server.fastmcp import FastMCP
from mcp.types import ToolAnnotations

import fin_calc
from params import LIVING_COST_BASELINE, LOAN_PRODUCTS

PORT = int(os.environ.get("FIN_CALC_MCP_PORT", "8202"))
mcp = FastMCP("fin-calc-mcp", host="127.0.0.1", port=PORT)
RO = ToolAnnotations(readOnlyHint=True, idempotentHint=True, openWorldHint=False)


@mcp.tool(annotations=RO)
def fx_rate(currency: str, snapshot_id: str | None = None) -> dict[str, Any]:
    """取匯率快照。同一次規劃請傳同一個 snapshot_id（B 與 C 共用）。"""
    return fin_calc.fx_rate(currency, snapshot_id)


@mcp.tool(annotations=RO)
def cost_calc(tuition: float, monthly_living: float, months: int, one_off_foreign: float,
              fx: float, twd_expenses: float = 0, reserve_ratio: float = 0.05) -> dict[str, Any]:
    """總成本 = (學費 + 月生活費×月數 + 一次性外幣支出) × 匯率 + 台幣支出，再加預備金。"""
    return fin_calc.cost_calc(tuition, monthly_living, months, one_off_foreign, fx,
                              twd_expenses, reserve_ratio)


@mcp.tool(annotations=RO)
def gap_calc(total_cost_twd: float, own_funds_twd: float, family_support_twd: float,
             confirmed_scholarship_twd: float = 0) -> dict[str, Any]:
    """資金缺口與建議貸款額（取整到萬元）。只計入已確定的獎學金。"""
    return fin_calc.gap_calc(total_cost_twd, own_funds_twd, family_support_twd,
                             confirmed_scholarship_twd)


@mcp.tool(annotations=RO)
def loan_match(loan_amount: float, degree: str, family_income_twd: float | None,
               duration_months: int, monthly_income: float | None = None,
               siblings_abroad: int = 0) -> dict[str, Any]:
    """依資格篩選貸款，同額比較，先看月付負擔（燈號或月付）再比學生總利息，附排除原因。"""
    return fin_calc.loan_match(loan_amount, degree, family_income_twd, duration_months,
                               monthly_income, siblings_abroad)


@mcp.tool(annotations=RO)
def amortize(principal: float, annual_rate: float, grace_months: int, amortize_months: int,
             grace_rate: float | None = None) -> dict[str, Any]:
    """寬限期月付、攤還月付、總利息。"""
    return fin_calc.amortize(principal, annual_rate, grace_months, amortize_months, grace_rate)


@mcp.tool(annotations=RO)
def dsr(monthly_payment: float, monthly_income: float | None = None) -> dict[str, Any]:
    """還款負擔比與燈號。"""
    return fin_calc.dsr(monthly_payment, monthly_income)


@mcp.tool(annotations=RO)
def scenario_sim(base: dict[str, Any], scenarios: list[str] | None = None) -> dict[str, Any]:
    """情境模擬：匯率 +10%、獎學金落空、利率 +1%、匯率 +10% 且獎學金落空。"""
    return fin_calc.scenario_sim(base, scenarios)


@mcp.tool(annotations=RO)
def fx_settlement(tuition_foreign: float, fx: float) -> dict[str, Any]:
    """學費結匯金額與是否需填申報書（R-07）。"""
    return fin_calc.fx_settlement(tuition_foreign, fx)


@mcp.resource("fin://living-cost-baseline")
def living_cost_baseline() -> str:
    """城市生活費基準表（GBP／月）。"""
    return json.dumps(LIVING_COST_BASELINE, ensure_ascii=False)


@mcp.resource("fin://moe-loan-terms")
def moe_loan_terms() -> str:
    """教育部留學貸款與示意信貸的條件表。"""
    return json.dumps(LOAN_PRODUCTS, ensure_ascii=False)


if __name__ == "__main__":
    mcp.run(transport="streamable-http")
