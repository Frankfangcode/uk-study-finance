# Agent C：資金缺口與貸款

留學柴務長（第八組）的 C Agent。它對應 HW2 C 分頁與 HW3 第 4、5 章的設計。

```
A（LangGraph，A2A Client）
   │  A2A  message/stream（DataPart：畫像子集 + B 的成本 JSON）
   ▼
C  server.py           A2A Server :8103   ← Agent Card：/.well-known/agent-card.json
   │  agent_c.py       固定 7 步管線（順序寫死，模型不決定）
   │  explain.py       第 7 步白話說明（Claude；數字檢查不過就重寫，最後改用固定版型）
   │  MCP（Streamable HTTP）
   ▼
fin_calc_mcp.py        MCP Server :8202/mcp
   └ fin_calc.py       所有金額的計算（純程式，附公式與來源）
     params.py         匯率快照、貸款條件、生活費基準
```

## 怎麼跑

需要先裝 [uv](https://docs.astral.sh/uv/)。

```bash
cd agent_c
uv sync                                  # 安裝套件（第一次）
uv run pytest -q                         # 33 個測試，含 HW2 範例表格的每個數字

# 開兩個終端機
uv run python fin_calc_mcp.py            # 1) MCP Server
uv run python server.py                  # 2) C 的 A2A Server

# 第三個終端機：扮演 A 呼叫 C
uv run python demo_client_a.py
```

### 白話說明用哪個模型

| 設定 | 效果 |
|---|---|
| `C_LLM=auto`（預設） | 有 `GEMINI_API_KEY` 就用 Gemini，否則用 Claude |
| `C_LLM=gemini` | Google Gemini，型號用 `C_GEMINI_MODEL` 指定，預設 `gemini-3.8-flash` |
| `C_LLM=claude` | Anthropic Claude，型號用 `C_CLAUDE_MODEL` 指定，預設 `claude-opus-5-5`；需要 `ant auth login` 或 `ANTHROPIC_API_KEY` |
| `C_EXPLAIN=template` | 不呼叫模型，用固定版型 |

用 Gemini（免費額度）：到 [Google AI Studio](https://aistudio.google.com/apikey) 建 API key，然後：

```bash
cp .env.example .env          # 只要做一次，然後打開 .env 填入 GEMINI_API_KEY=你的金鑰
uv run --env-file .env python server.py
```

`.env` 已列在 `.gitignore`，不會被推到 GitHub。不要把金鑰寫進程式碼或 `.env.example`。
也可以不用檔案，改成每次 `export GEMINI_API_KEY=你的金鑰` 再 `uv run python server.py`。

不管用哪個模型，寫出來的說明都要通過同一套檢查：每個數字都要出自計算結果，也不能出現「一定」「保證」等字眼。
不通過就要求重寫，最多 2 次，仍不通過就改用固定版型。
沒有金鑰或 API 出錯時，C 也會改用固定版型。
結果的 `payload.explanation_by` 會記錄這段說明是哪個模型寫的，或是固定版型，以及原因。
這對應 HW2 C 分頁的模型設計：主模型異常時切換到同級模型，工具與格式不變。

## A 要怎麼呼叫 C（給 A 的組員）

**輸入**：一則 A2A Message，內含一個 DataPart。`metadata.revision` 是規劃版本號，`contextId` 填 `plan_id`。
完整範例見 [examples/request_hw2.json](examples/request_hw2.json)。

| 欄位 | 必要 | 說明 |
|---|---|---|
| `plan_id`、`revision` | ✓ | 一次規劃的識別碼與版本號 |
| `consent_level` | ✓ | 小於 2 時，C 回 `auth-required` |
| `fx_snapshot_id` | | 填 B 鎖定的匯率快照；沒填就用最新快照 |
| `profile.own_funds_twd`、`family_support_twd`、`degree` | ✓ | 缺任何一個，C 回 `input-required` |
| `profile.family_income_band` 或 `family_income_twd` | | 用來判斷貸款資格與利息補貼。級距只接受 4 個值：`<=114萬`（全額補貼）、`114-120萬`（補貼一半）、`120-200萬`（自付）、`>200萬`（超過上限，通常不符資格）；全形、空白、`~`、`≦` 等寫法會自動統一。看不懂的級距當成沒填，寫進 `assumptions`。沒填時教育部貸款照樣列出，補貼以 0 保守估計，並提醒資格待確認 |
| `profile.expected_monthly_income_twd` | | 用來算負擔比；沒填就註明需以保證人收入計算 |
| `programs` | ✓ | 直接放 B 成本 JSON 的 `programs` 陣列 |
| `twd_expenses_twd` | | 機票等台幣支出 |
| `handoff_to_C.mandatory_insurance_twd` | | D 回傳的學校強制保險費，由 A 轉交 |

**C 回傳的 Task 狀態**

| 狀態 | A 要做的事 |
|---|---|
| `input-required` | DataPart `missing_fields` 列出缺少的欄位。A 去重後問學生，再帶同一個 `taskId` 只送補上的欄位 |
| `auth-required` | 回 CONSENT 補徵 Level 2 同意 |
| `working` | 串流進度文字，可直接顯示在 UI |
| `completed` | Artifact `c_result` 是共用信封（9 個欄位），`payload.schools[]` 每校一筆 |
| `completed`，信封 `status` 是 `insufficient` | 有學程的費用還待確認（學費、簽證費、健保附加費或其他一次性支出的金額空白或標待確認）。該校 `status: insufficient`，不出總成本與缺口，`missing_fields` 列出是哪幾項，A 請 B 補齊後重送。待確認不會被當成 0；生活費沒給則用城市基準補值，寫進 `assumptions` |
| `failed` | 工具重試 2 次仍失敗，該部分標「暫時無法提供」 |

**交給 D 的資料**：`payload.schools[].for_D`（月生活費、幣別、月數、學費、訂金）和 `payload.fx_snapshot_id`。

## 驗收對照（HW2 C 分頁第六節）

`tests/test_fin_calc.py` 逐項核對下表，所有數字都一致：

| 情境 | 資金缺口 | 貸款額 | 攤還月付 | 負擔比 |
|---|---|---|---|---|
| 基準 | 766,465 | 770,000 | 8,086 | 14.7% |
| 匯率 +10% | 966,812 | 970,000 | 10,187 | 18.5% |
| 獎學金落空 | 971,465 | 980,000 | 10,292 | 18.7% |
| 利率 +1% | 766,465 | 770,000 | 8,442 | 15.3% |
| 匯率 +10% 且獎學金落空 | 1,192,312 | 1,200,000（達上限）| 12,602 | 22.9% |

## Demo 前要換掉的示意值

- **貸款利率**（`params.py`，2026-12-09 查核）：
  - 教育部留學貸款＝郵政一年期定儲機動利率 1.685%（113/3/27 起）＋加碼（寬限期內 1.4%、寬限期後 1.15%）＝ **3.085%／2.835%**，出處為教育部〈留學貸款常見問答〉第二十七題。郵局利率調整時只改 `POST_1Y_FLOATING_RATE`。
  - 一般信用貸款沒有統一公告利率，用央行公布的五大銀行消費性貸款平均利率 **2.598%**（2026 年 10 月）當下限，並以「下限 +3 個百分點」保守排序，避免學生拿不到的低利率排到第一。
- **貸款排序**（與網站版 `modules/c/engine.js` 相同）：同額比較，每個方案都借「缺口與各方案上限的最小值」，最多可借（`max_loan_amount`）與不足額另列。先看月付負擔：有出國後月收入時比負擔比燈號（綠 → 黃 → 紅），沒有就比月付；同一級再比學生實際負擔的總利息。
- **匯率快照**（`params.py` 的 `FX_SNAPSHOTS`）：目前是靜態表。正式版應改成抓臺灣銀行牌告匯率，再寫入新的快照。
- **一般信用貸款**：條件是示意值，用來滿足「至少 2 種貸款方案」的完成標準。
- **OAuth 2.1 與 Agent Card 簽章**：HW3 表 8 有寫，Demo 版尚未實作，`server.py` 和 `fin_calc_mcp.py` 都標了 TODO。

## 和 HW3 書面的差異

- `fin-calc-mcp` 多了一個工具 `fx_settlement`（結匯申報提醒，R-07）。HW3 表 4 列的是 7 個工具，這是第 8 個。
- 情境模擬的月付只算攤還期，和 HW2 範例表格的算法相同。
