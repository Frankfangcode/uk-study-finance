"""C 的參數表（Long-term memory：知識）。

正式版應存在資料庫，每筆附 source_url 與 updated_at，超過 180 天未確認標「可能過期」。
Demo 先放在這裡，方便組員直接改。

⚠️ 利率說明：
  rate 2.835% 與 grace_rate 3.086% 是「讓程式結果與 HW2 範例表格一致」反推出來的示意值，
  不是實際公告利率。Demo 前請改成「郵政儲金一年期定儲機動利率 + 加碼」的實際數字。
"""

RESERVE_RATIO = 0.05                # 預備金 5%
SETTLEMENT_DECLARATION_TWD = 500_000  # 單筆結匯申報門檻（R-07）

# 負擔比燈號：(上限, 燈號)；超過最後一個上限就是 red
DSR_LIGHTS = [(0.20, "green"), (0.30, "yellow")]

# 教育部寬限期利息補貼：(家庭年收入上限, 補貼比例)
MOE_SUBSIDY = [(1_140_000, 1.0), (1_200_000, 0.5)]

# 匯率快照：同一次規劃鎖定同一份（HW3 §2 架構重點 03）
FX_SNAPSHOTS = {
    "fx_demo_hw2": {
        "as_of": "2026-10-28T10:00:00+08:00",
        "rates": {"GBP": 41.0, "USD": 31.5},
        "is_estimate": True,
        "source_url": "https://rate.bot.com.tw/xrt",
        "note": "HW2 計算範例用的假設匯率",
    },
    "fx_20261202_1000": {
        "as_of": "2026-12-02T10:00:00+08:00",
        "rates": {"GBP": 41.20, "USD": 31.8},
        "is_estimate": True,
        "source_url": "https://rate.bot.com.tw/xrt",
        "note": "HW3 範例的快照 ID；數值為示意",
    },
}

# 城市生活費基準（GBP／月），取自英國簽證財力門檻；B 沒給生活費時才用
LIVING_COST_BASELINE = {
    "London": 1529,
    "_default_UK": 1171,
    "source_url": "https://www.gov.uk/student-visa/money",
    "updated_at": "2026-10-27",
}

LOAN_PRODUCTS = [
    {
        "loan_id": "MOE-STUDY-ABROAD",
        "name": "教育部留學貸款",
        "provider_type": "本行承辦",          # 只標示，不影響排序（R-08）
        "degrees": ["master", "phd"],
        "family_income_cap": 2_000_000,       # 或本人與兄弟姊妹 2 人以上出國
        "cap_by_degree": {"master": 1_200_000, "phd": 2_400_000},
        "first_year_cap_by_degree": {"master": 600_000},
        "one_shot_max_months": 15,            # 學制 15 個月內可一次撥貸
        "grace_years_by_degree": {"master": 3, "phd": 5},
        "term_years_by_degree": {"master": 12, "phd": 16},
        "rate": 0.02835,                      # ⚠️ 示意值，見檔頭說明
        "grace_rate": 0.03086,                # ⚠️ 示意值
        "rate_is_estimate": True,
        "moe_subsidy": True,
        "notes": ["利率為機動計息的試算值，實際以銀行公告為準"],
        "source_url": "https://www.edu.tw/",
        "updated_at": "2026-10-28",
    },
    {
        "loan_id": "PERSONAL-UNSECURED-DEMO",
        "name": "一般信用貸款（示意）",
        "provider_type": "他行",
        "degrees": ["master", "phd"],
        "family_income_cap": None,
        "cap_by_degree": {"master": 1_000_000, "phd": 1_000_000},
        "grace_years_by_degree": {"master": 0, "phd": 0},
        "term_years_by_degree": {"master": 7, "phd": 7},
        "rate": 0.06,
        "rate_is_estimate": True,
        "moe_subsidy": False,
        "notes": ["無擔保債務總額以月收入 22 倍為上限（DBR 22 倍）；學生無收入時需保證人",
                  "示意產品，Demo 前請換成實際銀行公告條件"],
        "source_url": "https://www.banking.gov.tw/",
        "updated_at": "2026-10-28",
    },
]
