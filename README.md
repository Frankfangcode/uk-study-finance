# 留學柴務長：英國碩士試算

給台灣學生估英國碩士要花多少、錢從哪來、學校收不收某種付款方式。這一版是可以打開的網站模擬，只做比較，不保證錄取、簽證或核貸。

範圍先只做英國（2026-11-12 的拍板）。正式 Demo 還沒放行。

線上位置：

- 網站模擬（引導流程與 A～E 分頁）：<https://frankfangcode.github.io/uk-study-finance/>
- 多 agent 顧問「留學柴務長」對話版（雲端試用）：<https://shiba-study-uk.vercel.app/>，要用班級連結打開才會啟用 AI，見下方〈雲端試用版（Vercel）〉

## 怎麼打開

不用安裝、不用建置。GitHub Pages 從倉庫根目錄提供靜態檔，`index.html` 留在根目錄，並有 `.nojekyll`。

本機直接用瀏覽器打開 `index.html`，或在倉庫根目錄起一個靜態伺服器：

```bash
python3 -m http.server 8080
```

然後打開 `http://localhost:8080/`。預設開在「引導流程」`#g`，原本五個模組分頁是 `#a`、`#b`、`#c`、`#d`、`#e`，「AI 助理（試作）」是 `#ai`。

## 多 agent 顧問（本機，照 HW2 原稿）

`advisor.html` 是照第八組 HW2 原稿做的多 agent 版本：A 統籌追問與派工，B 選校、C 算資金、D 比付款工具，最後由 E 審查，通過才呈現。它需要伺服器：可以在本機跑，或用 Vercel 上的雲端試用版；GitHub Pages 上的靜態網站沒有這一頁的功能。設計對照與驗收在 `docs/hw2-implementation.md`。

學生看到的是：跟小柴說學校、科系和成績（或上傳成績單、語言成績、錄取通知）→ 說自己有多少錢、有沒有其他支援 → 先看到「下一步」（什麼時候申請、什麼時候付訂金），再看申請到和沒申請到獎學金各怎麼走。另有整理成一頁的資金計畫、詢問學校的英文信範本、申請時程加入行事曆、儲存規劃。

```bash
npm install
npm start        # 一般使用
npm run dev      # 開發用：改了伺服器程式會自己重啟
```

然後打開 `http://127.0.0.1:8090/`。要用 AI 的話，在倉庫根目錄建 `.env.local`，寫一行 `ANTHROPIC_API_KEY=…`（這個檔已列入 .gitignore，不要上傳）。沒有金鑰也能用，只是不能上傳文件和問小柴。

B 的學程資料在 `data/`：20 所英國大學、47 個學程，每個數字都有來源與查證日。`scholarships.json` 是校內獎學金（截止日、能不能一起拿、適用課程），`school_money.json` 是訂金、退費與分期，兩份都附官網原句與適用年度；往年的規定只當參考，不算進錢裡。新增或更新學程用 `node data/tools/add.js <檔案>`，缺來源會被擋下。`node data/tools/check-official.js` 會拿表裡的數字去官網比對，有變的列出來給人確認，不會自己改資料。

使用者按「記住這次結果」才會在 `.plans/` 留下資料（已列入 .gitignore，不要上傳），最多 180 天，按「刪掉我的資料」就刪。

### 雲端試用版（Vercel）

小組的 `main` 更新後，GitHub Actions 會先跑網站和 Agent C 測試，兩項都通過才部署對話版。一般 PR 和個人副本只跑測試。可在 Actions 的 `tests` → `deploy` 查看結果，重跑過期版本會跳過部署。部署用的三個加密設定為 `SHIBA_VERCEL_TOKEN`、`SHIBA_VERCEL_ORG_ID`、`SHIBA_VERCEL_PROJECT_ID`，憑證到期前需換成同一專案的新憑證。

<https://shiba-study-uk.vercel.app/> 首頁就是對話版。建置用 `node cloud/build.cjs`，只把畫面需要的檔案（`advisor.html`、`advisor/`、`assets/`、`shared/`、`styles.css`）放進 `public/`；伺服器端由 `api/gateway.js` 接手，沿用本機版的 `server/` 與 `system/`。

- **班級連結**：網址後面要帶 `#class=<通行碼>` 打開，AI（讀文件、問小柴）才會啟用；沒有通行碼也能用，但只走規則式。通行碼只私下發給組員與課堂，**不要寫進倉庫、issue 或 PR**。
- **共用額度**：每呼叫一次模型扣一次，全站共用上限是 `AI_LIMIT`，用完就改走規則式。目前狀態看 `/api/health`：`ai` 是否啟用、`remaining` 還剩幾次（帶班級連結的同一個分頁才看得到）。
- **限制**：上傳的 PDF 上限 2.8 MB（本機版 8 MB）；圖片會先在瀏覽器縮小。
- **資料**：伺服器不存學生資料。規劃加密（`PLAN_KEY`，AES-256-GCM）後存在學生自己的瀏覽器，每個瀏覽器各自一份。
- **Vercel 環境變數**：`ANTHROPIC_API_KEY`、`CLASS_LINK`（班級通行碼）、`AI_LIMIT`、`BLOB_READ_WRITE_TOKEN`（共用額度計數）、`PLAN_KEY`。全部只放在 Vercel 專案設定，不要寫進程式或文件。

## 外觀與吉祥物「小柴」

- 樣式全部在 `styles.css`，規則寫在 `DESIGN.md`（2026-12-18 改版）：純白底，顏色取自小柴（柴犬橘、奶油色、學士帽藍），圓角加柔和落影，不用粗黑框和錯位陰影。橘色只給「現在要按的」和「目前在哪」；狀態色固定：綠＝有來源／通過、橘＝假設／待確認、紅＝擋下、紫＝學生自報或估算，標籤都有文字。導覽只留「我的試算」，A～E 五個模組和 AI 助理收在「詳細資料」選單裡，網址分頁不變。
- 右下角的「小柴」在 `assets/`：`buddy-3d.js` 即時渲染柴犬的轉頭、眨眼、嘴型和搖尾巴，`buddy.js` 管提示與互動。無法使用 WebGL 時，會顯示 `xiaocai.webp`。直接打開 `index.html` 也能跑。
- 小柴只說固定的使用提示，會依目前分頁換內容，不顯示任何試算數字。可以縮小或隱藏，設定記在瀏覽器的 localStorage。

## 引導流程（預設頁）

給學生一步一步走完：個人資料 → 選校與待確認項目 → 成本計算 → 合規檢查。每一頁只問一題（大選項卡），上方的小柴進度圈顯示走到哪；結果在 E 沒通過時給清楚標示的估算。程式在 `modules/guided/flow.js`，只管步驟、欄位驗證和畫面；數字全部來自既有的 `A.buildStudentPlan`（內含 `C.calculatePlan`）、`C.simulateScenarios`、`E.review`、`A.summarize`。

- 可以一次選多個學程，各自計算、各自審查。
- 兩校的校方強制保險目前都是待確認。第 2 步的「待確認項目」讓學生自己選：(a) 已向校方確認無此費用、(b) 已確認金額、(c) 仍待確認。(a)、(b) 一定要填來源（網址或說明，例如校方回信），沒填就擋下、維持待確認。待確認不會被預設成 0。
- 學生填的來源在結果和 E 審查裡一律標「學生自報，非本站查證」。E 的 `review` 會多回 `self_reported` 清單。
- E 不是 PASS 時，總成本、缺口、貸款、月付一律顯示「尚未確定」，並列出還缺什麼、怎麼補。
- 「一鍵填入示範用虛構個案」會填入虛構的個人資料與「示範：虛構來源」，每一步都有紅色虛線框標示是虛構示範，可以一鍵清除。
- 資料只留在瀏覽器記憶體，重新整理就清空。

## 怎麼跑測試

需要 Node.js。沒有額外套件。

```bash
node test-c-module.js
node tests/acceptance.js
```

或：

```bash
npm test
```

`test-c-module.js` 是原本的 C 模組測試。`tests/acceptance.js` 對規格裡的驗收數字，以及 B／D／E 的交接。`tests/scenarios.js` 對 C 的情境模擬（匯率 ±、已核定獎學金落空、最壞情況）。`tests/guided-flow.js` 對引導流程（待確認怎麼擋、學生自報怎麼標、示範個案、步驟切換）。`tests/d-products.js` 對 D 的金融工具比較（數字都有來源、null 不當 0、信用卡與臺銀手續費試算、保險不加總）。`tests/hw2-system.js`、`hw2-security.js`、`hw2-flow.js`、`hw2-features.js`、`hw2-personas.js` 對照 HW2 原稿的多 agent 對話版（`system/`、`server/`、`advisor/`：系統流程、安全、對話流程、上傳文件與各功能、不同學生情境），全部用規則式或假模型，不呼叫外部服務。`tests/module-boundaries.js` 檢查對話版各檔案沒有遺失引用或循環引用；`tests/cloud.js` 檢查雲端版的共用額度、加密存檔與跨瀏覽器隔離。`tests/agents.js` 對 AI Agent 層（rule provider 結果固定、協調者呼叫順序、待確認不當 0、模型編造數字會被拒絕、沒有指令或金鑰時報錯、AI 助理分頁）。後四個由 `tests/acceptance.js` 最後載入，所以跑驗收就會一併跑到；也可以單獨跑 `node tests/scenarios.js`、`node tests/guided-flow.js`、`node tests/d-products.js`、`node tests/agents.js`。GitHub Actions（`.github/workflows/test.yml`）在 push 和 pull request 時跑兩個工作：`npm test`（`test-c-module.js`、`tests/acceptance.js` 與它載入的測試，A 的城市、授權、決策、端到端、整合、版本、流程測試，以及上面的 hw2、module-boundaries、cloud 測試），和 `agent_c` 的 `uv run pytest`。

## 情境模擬（C 頁）

C 頁右邊的「情境模擬」表回答一個問題：英鎊兌台幣變動 10%，或已核定的獎學金落空時，還款壓力怎麼變。這是演練，不是預測。

- 入口是 `CModule.simulateScenarios(plan, { fxShockPct, awardedScholarships, reviewVerdict })`，吃 `calculatePlan` 的輸出，不改原方案。
- 情境：基準、英鎊 +N%、英鎊 −N%、貸款利率 +1 個百分點、已核定獎學金落空、最壞情況（英鎊 +N% 且落空）。N 預設 10，可在 C 頁調整；留空或 0 不會被當成 10。
- 只有已核定的獎學金才有落空與最壞情況。未核定的本來就不計入資金。英鎊計價的減免，台幣價值跟著情境匯率重算。
- 必要費用還有待確認，或 E 審查不是 PASS 時，每個情境的總成本、缺口、貸款、月付都是 null，畫面只列已知小計與可用資金的變化，並標「尚未確定」。

## C 的計算工具層與固定流程（照 agent_c 的 MCP 框架）

C 的架構跟 `AgenticAI/agent_c`（Python 版 C，A2A＋MCP）相同，分三層，網站在瀏覽器裡跑同樣的介面：

| 層 | 檔案 | 對應 agent_c | 做什麼 |
|---|---|---|---|
| 工具 | `modules/c/tools.js`（`CTools`） | `fin_calc_mcp.py` | 8 個唯讀工具：`fx_rate`、`cost_calc`、`gap_calc`、`loan_match`、`amortize`、`dsr`、`scenario_sim`、`fx_settlement`；資源 `fin://moe-loan-terms`。每個回傳都附 `formula`、`source_url`、`updated_at`，金額四捨五入到元 |
| 流程 | `modules/c/pipeline.js`（`CPipeline`） | `agent_c.py` | 固定 7 步：驗證輸入 → 匯率 → 總成本 → 缺口 → 貸款配對 → 情境與結匯 → 說明。回 `auth-required`／`input-required`（附 `missing_fields`）／`completed`，輸出 9 欄位共用信封 `c_result`，每校附 `for_D` |
| 畫面 | `modules/c/view.js`（`CView`） | 舊 UI（`frontend/static/app.js`，已移除）的 C 區塊 | C 頁的下一步、費用明細、貸款比較、情境表、計算出處與信封；`app.js` 只把共用小工具傳進來 |
| 說明 | `agents/cost-agent.js`＋`agents/base.js` | `explain.py` | 數字檢查、禁用字（一定、保證、絕對…）、不通過就帶著問題重寫，最多 2 次，仍不過用規則模板；作者寫進 `payload.explanation_by` |

- 權限照 HW3 圖 7：`CTools.callTool("B", "fx_rate", …)` 可以，B 呼叫其他工具、D 呼叫任何工具都會被拒（`forbidden`）。靜態網站沒有 OAuth，只能用程式約定。
- 貸款比較是同額比較：每個方案都借「缺口與各方案上限的最小值」，最多可借與不足額另列。排序先看月付負擔（有月收入看負擔比燈號 綠→黃→紅，沒有就看月付），再比學生總利息；利率只有下限的信貸一律用下限 +3 個百分點的保守值。這和 agent_c 只看總利息的排序不同。
- 情境只有一套算法：工具層 `scenario_sim` 照 agent_c 的介面，但計算交給 C 頁情境表用的 `simulateScenarios`，兩邊數字一致（另可要 `fx_down_10`）。
- C 頁的校方保險有「來源」欄（學生自報：校方網址或回信日期）。選「另計」或「無此費用」都要填，沒填就維持待確認。填了之後 E 可以通過，但必要費用仍是學生自報，照 A 的規則（`A.summarize` 的 `blocked_by_self_report`）不放行確定值：C 頁改顯示「依學生自報的條件試算」（總額、缺口、建議貸款與月付都標條件試算，不寫確定），共用信封是 `insufficient` 並寫明原因。取得校方確認後才會出確定值。
- 手機上貸款比較表改成每個方案一張卡片；寬限期每月利息另列佔月收入的比例（燈號仍用攤還月付判斷）。
- 頁面只做碩士（B 收錄的都是碩士學程）；工具層與流程接受 `degree: "phd"`，照教育部博士條件計算。
- C 頁的貸款比較、結匯提醒都透過工具呼叫；「計算出處」卡列出這次用了哪些工具、公式與來源，並核對工具層與頁面計算器的總成本（差 1 元以內是捨入）。
- 同一次規劃共用一個匯率快照：C 頁或引導流程選了快照，A 發布、C 信封、D 頁試算都帶同一個 `fx_snapshot_id`。快照數值是示意，不是當天牌價。
- 即時匯率（`modules/c/fx-live.js`）：打開網頁時抓一次英鎊兌台幣，存成 `live_YYYYMMDD` 快照，加進 C 頁與引導流程的快照選單。使用者還沒自己改過匯率才自動套用；自己填過就不覆蓋，只在選單多一個「今天」。
  - 來源依序是 [ExchangeRate-API](https://www.exchangerate-api.com)（open access，需標示來源，每天更新）和 jsDelivr 上的 fawazahmed0 currency-api；第一個失敗或 8 秒沒回就換下一個，兩個都失敗就維持原本的試算假設，並寫出原因。
  - 這是**市場中間價，不是銀行賣出價**，畫面一律這樣標，實際換匯通常較貴。臺灣銀行牌告網頁擋程式讀取，所以沒有用。
  - 請求只讀公開匯率，不帶任何使用者填的資料。測試用假的 fetch（`tests/c-fx-live.js`），不連網。
- C 頁分成五個主題分頁：總覽（一句結論、四個數字、下一步）、費用、資金與貸款、情境、技術細節（計算出處、情境 JSON、共用信封、IHS）。每個欄位用 `data-c-group` 歸到主題、每段結果用 `data-c-pane` 標主題，切分頁只改 `#page-c` 的 `data-c-tab`，由 CSS 顯示對應的欄位與結果，不重算。「下一步」的「去填」會先切到欄位所在的分頁。
- 貸款比較表放在容器查詢 `.loan-wrap` 裡：表格容器窄於 760px（手機，或桌機右欄）就改成每個方案一張卡片，夠寬時兩張並排。
- `tests/c-tools.js` 用 HW2 C 分頁第六節的計算範例逐格核對（總成本 2,271,465、缺口 766,465、5 個情境的貸款／月付／負擔比），與 agent_c 的 pytest 數字相同。
- 和 agent_c 刻意不同（team 規則優先）：生活費沒給不用城市基準補值（agent_c 會用城市基準補值並寫進假設）；E 審查沒有 PASS 時流程只回 `insufficient`，不出確定值。必要費用待確認時兩邊都回 `insufficient`，不當成 0。家庭年收入沒填時，兩邊都照樣列出教育部貸款（補貼以 0 計，提醒資格待確認）。

## 金融工具比較（D 頁）

D 頁有四個子分頁。「匯款／支付」是原本的學校付款管道；另外三個是給台灣學生的工具對照，僅供比較，非金融建議，不排名、不推薦產品。

- **信用卡**（`modules/d/cards.js`）：各銀行的國外交易手續費，拆成發卡組織費與銀行費；海外回饋與學費是否適用另列，不拿來抵手續費。
- **外幣帳戶**（`modules/d/fx-accounts.js`）：台灣銀行外幣匯出的手續費、郵電費，以及 Wise。換匯點差各家都沒有公開成固定比例，一律待確認。
- **保險類型**（`modules/d/insurance.js`）：IHS、學校強制保險、選用商業保險三條線對照。不列保費報價，`summary().total` 固定是 null，不加總。
- 試算在 `modules/d/products.js`：`estimateCard`、`estimateFxAccount`、`compare`。輸入每筆金額（GBP）、筆數、匯率（假設），每個工具套同一組輸入。結果是估計，非報價，不含匯差。
- 每個數字是一個 figure：`{ value, unit, status, sourceUrl, checkedAt, note }`。有值就必須有官方來源網址與查閱日；查不到就是 `value: null`、`status: "待確認"`。null 不會被當成 0：缺任何必要費率，該工具的估計費用就是 null，畫面顯示待確認，最多列「已知小計」。
- 新增或更新數字時，請實際打開官方頁面核對並更新 `checkedAt`，不要憑記憶填。`DProducts.auditFigures` 與 `tests/d-products.js` 會擋沒有來源的數字。

## AI Agent（第一版，試作）

`agents/` 是疊在五個模組上面的一層：五個 agent 各負責一個模組，加一個協調者。**數字一律由模組計算，模型只負責把說明文字整理得好讀。**

| 檔案 | 負責 | 呼叫的模組 |
| --- | --- | --- |
| `agents/profile-agent.js` | A 個人資料與快照 | `AModule.buildStudentPlan`（欄位檢查沿用引導流程的 `validateProfile`） |
| `agents/programme-agent.js` | B 選校與獎學金 | `BModule.buildOutput`、`awardState` |
| `agents/cost-agent.js` | C 成本、缺口、貸款、情境模擬 | `CModule.toScenario`、`simulateScenarios`（吃 A 已發布快照的 plan） |
| `agents/finance-agent.js` | D 付款管道與金融工具 | `DModule.outstanding`、`compare`、`DProducts.compare` |
| `agents/compliance-agent.js` | E 合規審查 | `EModule.review`、`presentLine` |
| `agents/coordinator.js` | 協調者 | 依序 A→B→C→D→E，交給 E 審核後組成一份回覆 |
| `agents/model.js` | 可替換的模型層 | `generate({ system, prompt })` → 文字 |
| `agents/base.js` | 共用骨架 | 格式化、數字檢查 `verifySummary` |

每個 agent 回傳 `{ agent, data, summary, pending }`：`data` 是模組原始輸出，`summary` 是說明文字，`pending` 是待確認清單（另外附 `sources`、`summary_source`、`summary_rejected`）。

防止模型編造數字的規則（`agents/base.js`）：

- 說明裡出現的金額、百分比、日期、網址，都必須能在這個 agent 的 `data` 裡找到。找不到就整段丟棄、改用規則模板，並標 `summary_rejected: true`。改寫成「約 240 萬」這種換算過的寫法也算對不上。
- 待確認的項目只能寫「待確認」，不能接金額，也不能寫成 0 或免費。
- E 審查不是 PASS 的學校，C 的確定總額、缺口、貸款、月付不會放進可引用的數字，說明裡一定要保留「尚未確定」。
- 協調者先讓 A→B→C→D→E 依序算完，拿到 E 的結論才請 C 放行確定值，再依同樣順序產生說明。

### 模型層的三種 provider

| provider | 在哪裡跑 | 說明 |
| --- | --- | --- |
| `rule` | 瀏覽器、Node | 不呼叫任何模型，用固定模板組出說明。網站和測試預設用這個，可離線、結果固定 |
| `claude-cli` | 只在 Node | 用 `child_process` 呼叫本機的 `claude -p`（你自己登入的 Claude Code）。找不到指令會直接報錯 |
| `anthropic-api` | 只在 Node | 金鑰只從環境變數 `ANTHROPIC_API_KEY` 讀，沒有就報錯。模型可用 `ANTHROPIC_MODEL` 指定 |

### 示範指令

```bash
node agents/run.js --provider rule --demo          # 規則模板，離線可跑
node agents/run.js --provider claude-cli --demo    # 需要本機已安裝並登入 Claude Code
node agents/run.js --provider anthropic-api --demo # 需要先在環境變數設定 ANTHROPIC_API_KEY
```

`--demo` 用的是引導流程那份「示範用虛構個案」（`GuidedFlow.demoState()`），報告全程標示是虛構。加 `--json` 可以印出含每個 agent `data` 的完整結果。模型不可用時指令以非 0 結束，不會印出假報告；模型有回應但說明沒通過數字檢查時，該段會退回規則模板並在報告裡註明。

使用上的界線：

- `claude-cli` 用的是你個人的 Claude 訂閱，**只適合自己在本機試**。用個人訂閱替別人提供服務不符合使用條款。
- **公開部署要改用 `anthropic-api`，並自備 API 金鑰**，放在伺服器端的環境變數。金鑰不要寫進程式、測試或文件，也不要放進前端。
- GitHub Pages 是純靜態網站，沒有地方安全地放金鑰，所以線上的「AI 助理（試作）」分頁只用 `rule`。

### 網站上的「AI 助理（試作）」分頁（`#ai`）

`agents/ui.js` 在瀏覽器裡用 `rule` provider 跑協調者，顯示協調者的呼叫順序、E 的審核結論，以及五張 agent 卡片（說明、待確認、來源、模組原始輸出）。頁面明寫「目前為規則模板，不是即時 AI；數字全部來自模組計算」。這一頁不會呼叫任何外部 API；`claude-cli` 與 `anthropic-api` 在瀏覽器裡一律丟錯。

- **自動執行**：不用按按鈕，每次打開這一頁就用最新資料重跑一次五個 agent（規則模板一輪約幾毫秒）。在其他分頁改資料時不會在背景跑。
- **資料來源**：可以選「引導流程填的資料」、「C 頁表單」、「示範用虛構個案」。沒有特別選時，用最近改過的那一份；兩邊都還沒改過就用示範個案。自己選了就一直照選的，直到再換。
- **財務授權**：協調者照 A 的授權規則跑（`Coordinator.previewStudent`），沒有 Level 2 財務授權就不派工給 C／D／E。學生在引導流程第 1 步勾選「財務資料授權」後（寫入 `state.consent`，Level 2，180 天後到期，與對話版一致，取消勾選立刻撤回），引導流程與 C 頁的資料才會交給 C／D／E 試算；C 頁沿用同一份授權。沒勾時會顯示「授權尚未符合本次使用條件」並提示去勾選或改看示範個案；示範個案帶有虛構的授權。不勾也能照常使用引導流程與各分頁。
- **C 頁表單**：`app.js` 的 `cPageAgentState()` 把 C 頁算好的快照（含改過的學費、已付訂金、校方保險、月收入、寬限期與家庭年收入）原樣交給 A agent（`state.prebuilt`），所以 AI 助理的確定總額跟 C 頁一致。C 頁沒有「可接受的每月還款上限」，這個欄位這次允許留空（`state.optionalFields`），不比月付上限，畫面會寫明。

## 模組地圖

| 模組 | 頁面 | 程式 | 做什麼 |
| --- | --- | --- | --- |
| 引導流程 | `#g` | `modules/guided/flow.js` | 四個步驟的學生流程。不自己算數字，只呼叫 A／B／C／E |
| A 彙整 | `#a` | `modules/a/aggregate.js`、`shared/contract.js` | 發布整案快照、學生彙整頁。只讀 C 同一個 `snapshot_id` |
| B 選校與獎學金 | `#b` | `modules/b/programmes.js` | 格拉斯哥、愛丁堡示例：學費、訂金、獎學金 |
| C 成本與貸款 | `#c` | `modules/c/engine.js`、`tools.js`、`pipeline.js`、`view.js` | 總成本、缺口、貸款、月付、情境模擬；工具層與固定流程照 agent_c。根目錄 `engine.js` 只是相容入口 |
| D 金融工具比較 | `#d` | `modules/d/payments.js`、`cards.js`、`fx-accounts.js`、`insurance.js`、`products.js` | 四個子分頁：匯款／支付（訂金與學費管道分開，用 C 的待付餘額）、信用卡、外幣帳戶、保險類型。沒報價不排名 |
| E 審查 | `#e` | `modules/e/review.js` | 來源、假設、待確認。未知不能當 0 |
| 共用常數 | — | `shared/constants.js` | 每個已核對數字和網址 |
| 多 agent 顧問（本機） | `advisor.html` | `system/`、`server/`、`advisor/`、`data/` | 照 HW2 原稿的 A～E 協作。數字由程式算，模型只抽資料和寫說明；E 通過才呈現 |
| AI 助理（試作） | `#ai` | `agents/` | 五個 agent 加協調者。不自己算數字，只呼叫 A～E；網站上只用規則模板 |

頁面殼在 `index.html`、`styles.css`、`app.js`。計算和資料不依賴 DOM，瀏覽器和 Node 都能載入。

短的規格摘要在 `docs/spec.md`。

## 數字怎麼標

- 有公開頁的數字，畫面上會附來源網址和查閱日。
- 匯率、預備金、生活費、機票、利率是**假設**，可以改。
- 還沒查到的（校保、平台對台灣的費率）是**待確認**，金額是 null，不會填 0。
- 已知小計不是確定總額。校保還是待確認時，確定總額和確定缺口留空。

## 貢獻

用 pull request 改你負責的資料夾。請維持既有測試通過，並為你新加的規則補一個 Node 斷言。不要把協作表原文或信箱放進倉庫。

姓名以協作表協調頁的聯絡名單為準：Andy／陳致安、Hunter／曾尉庭、Frank／方澤享、Wenz／何則文。C 的搭檔在各分頁署名 Irene｜Atlas；規格摘要裡的中文名是陳愛愛，匯出的分頁沒有再寫一次中文名。

| 誰 | 角色 | 請改這裡 | 介面 |
| --- | --- | --- | --- |
| Andy／陳致安 | A 統籌與整合 | `modules/a/`、`shared/contract.js`、彙整頁 | `buildStudentPlan`、`publish`、`summarize`。費用快照必填欄缺一就拒收 |
| Hunter／曾尉庭 | B 選校與獎學金 | `modules/b/programmes.js` | `buildOutput(programId)`。新學程用新的 `program_id`，不要覆蓋舊快照。訂金標已含並指向學費 |
| Frank／方澤享 | D 支付，並實作 C | `modules/d/payments.js`、`modules/c/engine.js` | D：`compare({ school_id, fee_purpose, amount_due })`。C：`calculatePlan`、`toScenario`。沒有報價就讓 `payer_total` 維持 null |
| Irene｜Atlas（陳愛愛） | C 驗收預期 | `tests/acceptance.js`、`test-c-module.js` | 補輸入和預期。計算入口在 `modules/c/engine.js`，改行為前先跟 Frank 對過，既有 15 項測試要維持通過 |
| Wenz／何則文 | E 合規與協調 | `modules/e/review.js` | `review`、`presentLine`。可以擋學生畫面，不要改別人的紀錄，也不要在這裡宣布正式放行 |

新的英國學程：在 B 加一筆有來源的資料，讓 A 用同一個 `buildStudentPlan` 吃進去。新的付款管道：在 D 加一筆，`school_acceptance` 用核准／不接受／待確認，費率未知就全部 null。

暫停、先不要做的：IHS 與校方預算表的差額、圖書館罰款、Flywire 狀態日期、退款基數怎麼分支。
