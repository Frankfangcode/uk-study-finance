# 留學財務長 AI：系統前端

整個系統（A～E）的學生端畫面，加上一支「暫代 A」的示範主控 `app.py`。

- 前端：純 HTML／CSS／JS（`static/`），不需要 Node、不需要建置。
- `app.py`：照 HW2 A 分頁的狀態機派工
  `INTAKE → CONSENT → PROFILE → RUN_B → RUN_C → RUN_D → AGGREGATE → REVIEW → PRESENT`，
  用 A2A（`message/stream`）呼叫各 Agent。
- 還沒接上的 Agent 用 `mocks.py` 的示意資料，畫面上標「示意」；接上的標「即時」。

## 怎麼跑

```bash
# 1. C 的計算工具與 C（見 ../agent_c/README.md）
cd ../agent_c
uv run python fin_calc_mcp.py          # 終端機 1
uv run --env-file .env python server.py   # 終端機 2（.env 放 GEMINI_API_KEY，見 ../agent_c/README.md）

# 2. 前端
cd ../frontend
uv run python app.py                   # 終端機 3 → 開 http://127.0.0.1:8000
```

## 接上組員的 Agent

設定網址即可，沒設定的用示意資料：

```bash
B_URL=http://127.0.0.1:8102/ D_URL=http://127.0.0.1:8104/ E_URL=http://127.0.0.1:8105/ uv run python app.py
```

| 變數 | 預設 | 說明 |
|---|---|---|
| `B_URL` / `D_URL` / `E_URL` | 未設定 → 示意 | 各 Agent 的 A2A 網址 |
| `C_URL` | `http://127.0.0.1:8103/` | C 的 A2A 網址 |
| `FX_SNAPSHOT_ID` | `fx_20261202_1000` | 本次規劃共用的匯率快照 |
| `FRONTEND_PORT` | `8000` | 前端埠號 |

各 Agent 收到一則 DataPart，最後要回一個 DataPart artifact，內容是共用信封
（`plan_id, revision, agent, status, payload, assumptions, sources, generated_at, ai_generated`）。
`app.py` 送給各 Agent 的內容（依授權做資料最小化）：

| Agent | 送出的欄位 | 期待的 payload |
|---|---|---|
| B | `academic`、`goal`、`budget_cap_twd` | `programs[]`（HW2 B 附錄格式） |
| C | 見 `../agent_c/README.md` | `schools[]`、`explanation` |
| D | `status`、每校的 `gap_twd`、`fx`、`for_D` | `remittance[]`、`cards[]`、`insurance[]`、`handoff_to_C` |
| E | `consent`、`report`（B、C、D 的信封） | `review_status`、`required_disclosures`、`audit_log_id`… |

B、D、E 的欄位是依 HW2 文件推定的，各組員實作時請對一下，不一致就改 `app.py` 的
`b_request` / `d_request` 或 `mocks.py`。

## 示範重點

1. **追問**：自備款留空送出 → C 回 `input-required` → 畫面跳出追問 → 補填後同一個 Task 繼續。
2. **改條件只重算受影響的部分**：改自備款再送出 → 第 2 版，B 沿用、只重跑 C、D、E，數字卡片顯示和上一版差多少。
3. **授權**：改選 Level 1 → 不送任何財務欄位、C 與 D 略過，只呈現選校。
4. **只呈現通過審查的內容**：E 不是 PASS 或連不上時一律不呈現（fail-closed）。

## 前端 ↔ 主控的介面

A 正式版完成後，只要提供同樣的兩支 API，前端就不用改：

- `POST /api/plan`：`{plan_id|null, consent:{level, marketing, offshore}, profile:{academic, goal, finance, status, twd_expenses_twd}}`
- `POST /api/answer`：`{plan_id, answers:{欄位: 值}}`（回答追問）

兩者都回 SSE，每筆 `data:` 是一個事件：

| type | 欄位 | 用途 |
|---|---|---|
| `plan` | `plan_id`, `revision` | 規劃編號與版本 |
| `stage` | `stage`, `state`（running／done／reused／waiting／skipped／error）, `message`, `source` | 更新進度 |
| `rerun` | `agents`, `revision` | 這一版要重跑哪些 Agent |
| `result` | `agent`, `source`, `envelope` | 某個 Agent 的結果 |
| `ask` | `agent`, `message`, `fields[]` | 需要學生補資料 |
| `paused` | — | 等待回答 |
| `done` | `ok`, `reason` | 結束；`ok=false` 時不呈現結果 |

規劃狀態只放在記憶體，`app.py` 重開就清掉。
