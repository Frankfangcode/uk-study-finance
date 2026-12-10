"""C 的參數表（Long-term memory：知識）。

正式版應存在資料庫，每筆附 source_url 與 updated_at，超過 180 天未確認標「可能過期」。
Demo 先放在這裡，方便組員直接改。

利率說明（2026-12-09 查核）：
  教育部留學貸款 = 郵政儲金一年期定期儲蓄存款機動利率（指標）+ 加碼，機動計息。
  指標利率調整時只要改 POST_1Y_FLOATING_RATE 一個數字。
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

# 郵政儲金一年期定期儲金「一般」機動利率：中華郵政 113/3/27 起 1.685%
# （中華郵政新聞稿，中央社轉載 https://www.cna.com.tw/postwrite/chi/366531 ；
#   央行統計的基準放款利率 113 年起至 115 年 10 月持平於 3.264–3.265%，期間未再調整政策利率）
POST_1Y_FLOATING_RATE = 0.01685
POST_RATE_AS_OF = "2024-03-27"

# 教育部公告的加碼數（教育部〈留學貸款常見問答〉112/9/28 修正，第二十七題）
MOE_MARKUP_GRACE = 0.014     # 寬限期內
MOE_MARKUP_AFTER = 0.0115    # 寬限期後
MOE_FAQ_URL = ("https://ws.moe.edu.tw/001/Upload/7/relfile/6629/91840/"
               "567e02e1-900e-4d7f-b783-1001a761dc87.pdf")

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
        "rate": round(POST_1Y_FLOATING_RATE + MOE_MARKUP_AFTER, 5),        # 2.835%
        "grace_rate": round(POST_1Y_FLOATING_RATE + MOE_MARKUP_GRACE, 5),  # 3.085%
        "rate_is_estimate": True,             # 機動計息，指標利率會變
        "moe_subsidy": True,
        "notes": ["利率 = 郵政一年期定儲機動利率 1.685% + 加碼（寬限期內 1.4%、寬限期後 1.15%），"
                  "機動計息，實際以承貸銀行公告為準"],
        "source_url": MOE_FAQ_URL,
        "updated_at": "2026-12-09",
    },
    {
        "loan_id": "PERSONAL-UNSECURED",
        "name": "一般信用貸款",
        "provider_type": "他行",
        "degrees": ["master", "phd"],
        "family_income_cap": None,
        "cap_by_degree": {"master": 1_000_000, "phd": 1_000_000},
        "grace_years_by_degree": {"master": 0, "phd": 0},
        "term_years_by_degree": {"master": 7, "phd": 7},
        # 央行〈115年10月五大銀行新承做放款平均利率〉附表：消費性貸款 2.598%（115/11/20 發布）
        # 這是公股銀行的平均值，個人信用條件較弱（例如沒有收入的學生）通常拿不到，所以當「下限」用
        "rate": 0.02598,
        "rate_is_estimate": True,
        "rate_is_floor": True,
        "floor_stress_add": 0.03,             # 排序與提醒用「下限 +3 個百分點」的保守值
        "moe_subsidy": False,
        "notes": ["利率 2.598% 是央行公布的五大銀行消費性貸款平均利率（2026 年 10 月），"
                  "實際依個人信用條件核定，通常較高",
                  "無擔保債務總額以月收入 22 倍為上限（DBR 22 倍）；學生無收入時需保證人"],
        "source_url": "https://www.cbc.gov.tw/tw/cp-302-194209-e9729-1.html",
        "updated_at": "2026-11-20",
    },
]
