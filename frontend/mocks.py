"""B、D、E 還沒接上時用的示意資料。

數字取自 HW2 書面報告各分頁的範例，只用來讓畫面跑得起來：
  B：格拉斯哥大學實際公布值（B 分頁附錄）
  D：D 分頁的假設情境（學費 £32,000、匯率 41.0），和上方學校的數字不互相引用
  E：照 E 分頁的輸出格式產生，固定 PASS，不是真的審查
組員的 Agent 接上後（設定 B_URL / D_URL / E_URL），這裡就不會再被用到。
"""
import datetime
import uuid

TZ = datetime.timezone(datetime.timedelta(hours=8))


def now() -> str:
    return datetime.datetime.now(TZ).isoformat(timespec="seconds")


def envelope(agent: str, plan_id: str, revision: int, payload: dict, *,
             assumptions=None, sources=None, status="ok") -> dict:
    return {"plan_id": plan_id, "revision": revision, "agent": agent, "status": status,
            "generated_at": now(), "payload": payload,
            "assumptions": assumptions or [], "sources": sources or [], "ai_generated": True}


GLASGOW = {
    "program_id": "uk-gla-msc-ds",
    "university": "University of Glasgow", "program": "MSc Data Science",
    "city": "Glasgow", "in_london": False, "tier": "reach",
    "course_start": "2028-09", "course_end": "2029-09", "duration_months": 12,
    "costs": {
        "tuition": {"amount": 34815, "currency": "GBP", "academic_year": "2027/28", "deposit": 2000,
                    "status": "verified",
                    "source_url": "https://www.gla.ac.uk/postgraduate/taught/datascience/",
                    "updated_at": "2026-10-27"},
        "living": {"monthly": 1171, "months": 12, "currency": "GBP", "status": "verified",
                   "source_url": "https://www.gov.uk/student-visa/money", "updated_at": "2026-10-27"},
        "visa_fee": {"amount": 558, "currency": "GBP", "status": "verified"},
        "health_surcharge": {"amount": 1164, "currency": "GBP", "status": "computed"},
    },
    "scholarships": [{"id": "chevening", "name": "Chevening 獎學金", "eligibility": "not_eligible",
                      "amount_total_est": None,
                      "reason": "需畢業後 2,800 小時工作經驗"}],
}


def mock_b(plan_id: str, revision: int, req: dict) -> dict:
    return envelope("B", plan_id, revision, {
        "status": "ok",
        "relaxed_constraints": [],
        "programs": [GLASGOW],
    }, assumptions=["示意資料：B 尚未接上，固定回傳格拉斯哥大學 MSc Data Science"],
        sources=[{"field": "tuition", "url": GLASGOW["costs"]["tuition"]["source_url"],
                  "updated_at": "2026-10-27"}])


def mock_d(plan_id: str, revision: int, req: dict) -> dict:
    return envelope("D", plan_id, revision, {
        "fx": {"rate": 41.0, "as_of": "2026-10-28", "is_estimate": True},
        "remittance": [
            {"channel_id": "bank-wire-b", "name": "B 銀行電匯", "is_own_bank": False, "is_partner": False,
             "is_paid_placement": False, "amount_gbp": 32000, "charge_type": "OUR",
             "total_cost_twd": 4785, "needs_declaration": True, "purpose": "學費", "rank": 1},
            {"channel_id": "bank-wire-a", "name": "A 銀行電匯（本行）", "is_own_bank": True,
             "is_partner": False, "is_paid_placement": False, "amount_gbp": 32000, "charge_type": "OUR",
             "total_cost_twd": 4976, "needs_declaration": True, "purpose": "學費", "rank": 3},
        ],
        "cards": [
            {"card_id": "debit-c", "name": "C 銀行外幣簽帳金融卡", "type": "外幣簽帳金融卡",
             "is_partner": False, "annual_spend_twd": 295200, "annual_net_cost_twd": 720,
             "student_limit_ok": None, "rank": 1},
            {"card_id": "card-a", "name": "A 銀行信用卡", "type": "信用卡", "is_partner": True,
             "annual_spend_twd": 295200, "fx_fee_rate": 0.015, "annual_net_cost_twd": 1476,
             "student_limit_ok": False, "rank": 3},
        ],
        "insurance": [{"plan_id": "ins-a", "name": "留學綜合保險（示意）", "requires_licensed_agent": True,
                       "coverage": ["醫療轉送", "個人責任"]}],
        "ranking_basis": "各類別依年總成本由低到高",
        "handoff_to_C": {"mandatory_insurance_twd": None},
    }, assumptions=["示意資料：D 尚未接上，數字取自 HW2 D 分頁的假設情境（學費 £32,000、匯率 41.0），"
                    "和上方學校的試算不互相引用",
                    "刷卡占生活費 40%", "費率為示意值，以銀行公告為準"])


def mock_e(plan_id: str, revision: int, req: dict) -> dict:
    consent = req.get("consent") or {}
    disclosures = ["本結果僅供參考，實際核貸以銀行審核為準",
                   "本內容由 AI 產生，數字由程式依公式計算"]
    report = req.get("report") or {}
    c = report.get("C")
    if c:
        for s in c["payload"].get("schools", []):
            if (s.get("fx_settlement") or {}).get("needs_declaration"):
                disclosures.append("單筆結匯達新臺幣 50 萬元以上須填申報書；不得拆單規避申報")
                break
    if report.get("D"):
        disclosures.append("保險商品須由合格業務員說明，本系統不招攬")
    return envelope("E", plan_id, revision, {
        "review_status": "PASS",
        "issues": [],
        "required_disclosures": disclosures,
        "consent_check": {"level": consent.get("level"), "valid": True,
                          "expires_at": "2027-06-07", "marketing": bool(consent.get("marketing"))},
        "retry_count": 0,
        "human_review_required": False,
        "audit_log_id": "demo-" + uuid.uuid4().hex[:12],
    }, assumptions=["示意資料：E 尚未接上，固定判定 PASS，沒有真的逐條審查"])


MOCKS = {"B": mock_b, "D": mock_d, "E": mock_e}
