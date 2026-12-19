# A1／A2 本輪交接

使用者授權 Codex 自己實作 A1、A2；不合併、不部署。不推送或修改遠端分支。
基準 f10ba028cce567df8050bd55e30c75c9724f820c；獨立 clone，分支 codex/andy-a1-a2。
預設實作方式：Codex 自己做。負責人：Codex／Andy A。
計畫：docs/superpowers/plans/2026-12-10-agent-a-integration.md（原計畫工作副本；只勾選 A1/A2）。

## 分工查核

本輪讀 Frank!A48:N75、協調!A21:H40、公開 branches 與 open PR。
D-d47v 仍記待授權未實作；D-d48w 記 B PR 合併後才修。唯一公開 PR #7 為 B 訂金／獎助。
未看到 D 已發布修改；無法得知未公開本機工作。A 修改 aggregate、contract、A handoff 與測試；為避免入口繞過關卡，僅加上 app／guided／cost-agent／compliance-agent 的 A 轉接接線。D 輸入、E 規則、C 公式、HTML/CSS 模板均保留。
不改 D 的校保輸入語意或 E 的審查規則。

## 本輪狀態／執行紀錄

- 基線 npm test → exit 0，Node v24.13.0，無套件需安裝。完整輸出 ../../outputs/a1-a2-baseline-tests.log。
- Ruling: E 現有結果無版本身分；由 A 加 reviewSnapshot 呼叫真正 reviewer 並綁定同次快照，未綁定結果不放行。只在 app.js／guided flow 替換送審呼叫，不改輸入或畫面模板；否則舊 PASS 可錯用。後續 D 接線須沿用此入口。
- Ruling: A1 先對必要費用的未核自報保守擋下，不接受學生提供 verified=true 繞過；E 核驗介面未定，不發明核准欄位。
- Ruling: 既有 demo 自報資料也必須待確認；更新舊測試的放行預期，仍保留計算值、來源、情境與清除行為驗證，不為全綠放寬斷言。
- A2 共用信封維持獨立驗證，費用快照不另造格式；正式派工接線留 A5。

## 驗收與限制

A1/A2 核心實作完成，A3–A7 未開始；不等同整個產品落地。

- A1：必要費用 self_reported 即不放行；complete=false，四項確定值 null，保留 known_subtotal；正式 Demo 永遠尚未放行。
- A2：validateEnvelope 回傳 {ok,errors}，預期身分由呼叫者提供；status/error 為傳輸狀態，不是放行許可。尚未整合正式派工（A5）。
- 發布核對 school/programme/intake、正整數版本、必要費用識別；同版整份內容（含來源）衝突拒收；同一清單同版重複去重，不同版拒收。draft／新費用未發布不影響 current。計算先成功再切換；計算失敗仍回傳診斷 plan，但不替換 current。
- reviewSnapshot 呼叫真實 E.review，綁定同次快照、plan/scenario 內容，並用既有 C 重算核對；summarize 拒絕舊版、無綁定、內容異動、pending 或 blocker。綁定只是本機內容比對，不是數位簽章或 E 核驗紀錄。
- 真實入口接線：app.js、guided flow 使用 reviewSnapshot；cost-agent 用 summarize；compliance-agent 在 A 快照上呼叫 reviewSnapshot。不修改 E 規則。
- 紅→綠：tests/a-release.js 首次 complete=true/預期false；tests/a-handoff.js 依序重現版本、跨案、錯角色、缺payload、學程年度、必要識別、來源衝突、計算失敗切換、未綁定PASS、異常金額、保留字ID、矛盾PASS、異常review、結果與快照不一致，再逐一修正。工具記錄保留真實退出碼。
- 舊測試更新的是核准行為：自報不放行；保留原算術值、來源、重送去重、情境小計、清除與正向已核合成案例。未放寬 E 規則。

### QA／安全（本機合成資料）

學生角度：實際瀏覽器操作虛構案例，兩校四個確定指標皆「尚未確定」；AI 助理規則模板執行後，不輸出「總成本 NT$」或「月付 NT$」。
財務資料角度：測試保留小計、原計算、獎學金、訂金不重計；正向合成證據仍可放行。不是金融專業人士簽核。
整合／安全角度：實際低量合成資料測過跨案／學程／年度、stale PASS、修改scenario、verified=true、非有限金額、保留屬性ID、錯格式輸入及重送。已證實並修復的缺陷：來源變更被當同版重送、計算失敗仍切換、保留字ID造成例外。無正式站攻擊或真人資料。

瀏覽器使用本機 http://127.0.0.1:8768，playwright-cli 命名 session andy-a1a2；原沙盒 Chrome crashpad 啟動失敗，取得工具許可後於外部沙盒執行成功。初始僅 favicon.ico 404，非本輪新增。
證據腳本：../../outputs/a1a2-browser-check.js；兩輪桌機1280×800／手機375×812截圖在 .screenshots/a1a2-r1-desktop.png、a1a2-r1-mobile.png、a1a2-r2-desktop.png、a1a2-r2-mobile.png。375px 實測 document.scrollWidth=innerWidth=375；截圖尺寸也固定。

視覺檢視：層次、留白、配色、對齊與字體沿用既有設計；手機無整頁橫向溢出，表格及導覽保留區塊內滑動。狀態／hover／focus 與動效未變更、不宣稱重新驗證所有互動；部分既有表單／導覽點擊範圍未達44px，文案尚有下列問題。未做視覺重設、不宣稱十項前端品質全通過。44px 屬既有問題，非本輪修改範圍；待 Claude/D 整合。

### 剩餘限制／下一步

- 引導文案仍沿用「放行後畫面」及以 E PASS 解釋不放行，實測確認與 A 的自報攔截不同步。見 docs/open-questions.md：畫面整合阻塞 — 缺 UI/UX 設計依據，由 Claude/D 補齊。核心數值會保守擋下，不宣稱前端完成。
- 未串 A5 派工、A6 重算；revision 不強制連續遞增，但審查內容綁定可拒絕同ID的不同內容。
- E 沒有正式核驗介面，自報不能靠學生填 verified=true 解除。本機一致性比對不是服務端授權，正式身分驗證、個資保存、外部模型防護不在本輪。
- 自我程式審查已檢視實際差異與契約；依使用者「Codex自己做」沒有使用獨立子代理，沒有冒稱獨立審查。
- Node24 已跑本機全測；CI 使用Node20，未推送故遠端CI尚未執行；package.json 無獨立lint/typecheck/build。

僅合成資料、本機測試；沒有正式站安全測試或外部模型呼叫。
E 正式 Demo 及 audit_log_id 仍由 E 負責，本輪不擅自產生。

## 最終驗證與保存

- 本輪最終 npm test：exit 0；輸出 ../../outputs/a1-a2-full-tests.log。各既有套件輸出：C 15、acceptance 34、scenarios 16、guided 17、D products 17、agents 25；另有 tests/a-release.js 與 tests/a-handoff.js 已串入 acceptance。只引用各套件原始輸出，不將不同統計口徑相加。
- git diff --check：exit 0。沒有獨立build/lint/typecheck腳本，因此未冒稱執行。
- 最終真實瀏覽器腳本 ../../outputs/a1a2-final-browser.js：exit 0；guided兩校四指標皆尚未確定、chat passed；viewport=scroll=375；實測既有導覽按鈕高度42px，未達44px（待設計整合）。首次重跑因同頁hash切換保留demo state，找不到「填入示範」按鈕而逾時；加上reload／明確切回引導流程後成功。這是驗收腳本狀態問題，非程式缺陷。
- 本機內容自我審查：核對所有修改、正向合成證據、資料複製、無舊PASS回退、兩入口接線順序。未改 EModule.review、D 輸入或 C 算術。
- 已套用：using-superpowers、executing-plans、test-driven-development、systematic-debugging、product-owner-teaching、verification-before-completion、finishing-a-development-branch；使用 google-sheets 查分工、playwright-cli 驗收。using-git-worktrees 的隔離檢查以獨立clone落實，並非新建git worktree。讀取前端技能後確認本輪不做視覺設計，沒有執行impeccable初始化或宣稱前端品質全面通過。
- 保留本機分支 codex/andy-a1-a2；使用者已指定不合併、不部署，亦不push、不開PR。後續先由D／Claude對齊docs/open-questions.md；A3起另待使用者授權。


# A3／A4 本輪交接（2026-12-10）

使用者明確授權 A3、A4，Codex 自己做；不合併、不部署，本輪不push。起點082fa13，接續A1/A2的獨立clone；分支codex/andy-a3-a4；git status開工乾淨。負責人Codex/Andy A。

## 分工查核／檔案範圍

2026-12-10以Google Sheets連接工具讀取先讀我、協調、Frank最新紀錄；B2運作中，協調無新增A3/A4施工派工，D-d47v/d48w仍待授權自報修正。公開main仍f10ba028；GitHub search_prs需明確repo query，空query會漏結果，已交叉查核，只有開啟PR7，實際六個檔案為agents/programme-agent.js、app.js、modules/b/programmes.js、modules/guided/flow.js、tests/acceptance.js、tests/guided-flow.js。本輪不修改前五項業務/頁面檔；acceptance只追加載入，不覆蓋B區段。未公開本機工作無法驗證。

A3範圍：modules/a/profile.js、agents/profile-agent.js、tests/a-profile.js、tests/acceptance.js。
A4範圍：modules/a/consent.js、agents/coordinator.js、tests/a-consent.js、tests/agents.js（舊案例補明確合成授權）。必要瀏覽器純script接線index.html；不改模板/CSS。文件HANDOFF與原計畫更新。A5工作流程、UI授權表單與正式個資服務不在本輪。

## 裁決與驗收

- Ruling: 完整畫像沿原稿A第七節原欄位，金融與身分選填資料不偷填0；現有existing-demo沿GuidedFlow驗證並轉成標準畫像，不假造學術資料。full-profile未具足必要欄位前不呼叫B。
- Ruling: full-profile目前沒有既有畫面或全部財務假設，先交驗證、資料分配與派工安全關卡；不猜匯率/利率/生活費以冒稱完整財務引擎。完整派工轉接留A5。
- Ruling: 每角色用白名單重建欄位，不用刪黑名單；特殊身分只在明確單獨同意下交B，不進C/D/E或共用報告。
- Ruling: 既有demo旗標不等於同意；只有Coordinator.demoCase明確帶合成授權，真實/一般既有輸入不補授權。Level1只執行公開B，C/D及A預先發布財務快照也不得執行。
- Ruling: 授權效期由canDispatch(profile,agent,now)明確檢查；async每個派送/交付前重查。撤回以記憶體工作階段清除資料並使執行代次失效；無法收回已交給外部服務的資料，亦不冒稱服務端權限。

基線npm test exit0，證據../../outputs/a3-a4-baseline-tests.log。驗收依TDD逐一紅綠、每Task全測；最後以合成資料做使用者/資料治理QA與低量本機安全測試。

## A3／A4 修改與驗證紀錄

- A3：完整／既有Demo雙模式驗證、必要欄位與型別／範圍檢查；0/null分開；預計語言分數標記保留；純白名單角色投影與共用報告副本。缺欄位的完整畫像在Coordinator派B之前攔下。原稿欄位已經Google Drive連接工具回讀，未修改原稿。
- A4：canDispatch對Level、有效日期與到期邊界檢查；無授權不派工，Level1只公開B。原本ProfileAgent會在C之前預算財務，所以Level1直接走公開B，完全不進該財務預算路徑。
- roleContext使工作者不再拿完整state：B只有畫像白名單、選校與已核定獎助旗標；C只有必要財務／快照；D只有城市、學生／持卡狀態、付款餘額／匯率／缺口摘要；E取得審查所需計算結果及授權狀態。未知巢狀欄位不隨awards整包傳送；特殊身分只給同意的B，不進共同輸出。
- 工作階段createSession / revokeSession清除自有畫像及結果，變更generation；同步與非同步派送前後、模型回應後及交付前重查。過期也清除既有／執行中結果。晚到回應丟棄，無下一個模型呼叫。
- 額外必要接線：index.html僅加兩個script；tests/fake-dom.js按同樣順序載入。第一次A3全測顯示假DOM漏新依賴（兩項網站驗收失敗），修正真實載入邊界後通過。
- AgentUI沿既有error banner顯示blocked原因並不保留結果；第一輪實際QA發現未授權後仍留空審查卡，補紅綠測試後修正純顯示邏輯。沒有改HTML模板、CSS或設計方向；沒有新增授權表單。
- 舊financial測試補明確合成授權，保留其待確認／空白／未知不當0的斷言；未授權的新流程另有真實派送次數及UI測試。不以放寬預期掩蓋安全門檻。

### 裁決補充

- Ruling: special_status的物件格式原稿未定；Demo只接字串標記，不接受或傳原始身分證明。日後B需結構化資格欄位時再對齊；本輪不替B核驗資格。
- Ruling: B的程式目前只用公開選校資料，full-profile資料子集已實際交給B角色但不改B的學程篩選演算法。完整新畫像→財務快照轉接保留A5，不用不完整假設捏造計算。
- Ruling: E讀審查所需的費用／C結果，不給完整學生學術畫像；D移除C scenario的funds拆分，只留必要付款欄位。金融公式不改。
- Ruling: 兩級授權是本機Demo的累積等級；不授予行銷、正式申請或對外資料使用權。只在Coordinator.demoCase提供清楚虛構授權，既有G.demoState與demo旗標不補權限。
- Ruling: 這輪沒有使用子代理；依使用者「Codex自己做」由作者自我審查，未冒稱獨立審查。缺完整UI設計的授權表單不做；已核可純邏輯不重新請求設計批准。

### 角色QA與本機安全驗證

環境：起點082fa13，Node v24.13.0、既有npm test；本機http://127.0.0.1:8769，只有合成資料、rule provider與可控延遲假模型，無金鑰／真實財務／外部模型／正式站測試。

- 學生：缺成績制度、國家、領域、入學年、預算等回missing；不派B。預算0合法、null不偷填0。既有Demo可運作。
- 資料治理：捕捉真實B/C/D/E prepare上下文並委派回原實作；驗證完整raw_document與巢狀未知欄位不外傳，特殊身分只給明確同意B，從結果與共用報告消失；必要已知數值及預計成績標記保留。
- 授權／攻擊者角度：demo=true不能取得授權；錯Level／字串Level／小數Level／到期邊界／無效日曆拒收；Level1實際C/D prepare次數0；無授權不啟動下游。舊結果在過期後清除。
- 非同步：發出第一個本機延遲模型要求後撤回／讓時鐘到期，回應晚到時agents空、session資料清空，後續模型呼叫沒有發生；已送出的請求不冒稱收回。
- 已證實並修復：缺授權仍派C/D；expiry期間保留舊結果；unknown nested awards整包傳B；撤回時重複clone使舊自有profile參照未清除；未授權UI錯誤與空審查卡。每項先重現再修。
- 視覺非新設計：第一輪1280×800/375×812看未授權狀態，第二輪同尺寸確認只剩既有警告、無空報告；另實際操作虛構Demo與清除，五角色正常、A1仍不放行自報、pageerror空。
- 截圖：.screenshots/a3a4-r1-desktop.png、a3a4-r1-mobile.png、a3a4-r2-desktop.png、a3a4-r2-mobile.png；腳本../../outputs/a3a4-browser-r1.js與a3a4-browser-r2.js。
- 十項檢視：層次／留白／字體／配色／對齊沿用原版；375px實測viewport=scrollWidth=375；點擊範圍沿用既有、部分42px未達44px（既有待設計整合，不越界重設）；錯誤狀態本輪實測通過，其餘hover/focus沿用不冒稱重驗；動效未改、不宣稱新動效；只有清楚虛構資料，無捏造見證或產品數字。沒有宣稱完整前端品質全通過。
- 瀏覽器console僅原有favicon.ico 404；無pageerror。此為AI多角度檢查，不是專業人士簽核或全站資安認證。

### 目前界線與下一步

A3/A4核心完成後下一個候選是A5，但本輪不開始。完整畫像財務派工、輸入變更重算A6、正式E稽核放行A7未完成。正式授權表單／撤回按鈕／服務端身分與資料保存須後續設計；「清除結果」不等同撤回授權，API撤回只清除本工作階段擁有的記憶體資料，不能刪外部副本或原表單。純本機引導試算器未改成授權流程；A4保護的是協調者派工入口。

沒有新增套件或服務，沒有正式站變更；本輪只保留codex/andy-a3-a4。詳細API與最小用法見docs/a-profile-consent.md。

## 收尾新增的並行重疊（必讀）

開工公開遠端agent-c為7b96329；收尾git fetch看到Irene在15:41–15:43更新style-xiaocai=51cb9fb、agent-c=b05cc37。main仍f10ba028。實際有四個共同檔：agents/profile-agent.js、index.html、tests/acceptance.js、tests/fake-dom.js；已逐項比對，C做匯率／貸款／UI，A做畫像／授權。工廠依賴行會需要人工保留雙方參數，不能整檔覆蓋。

差異保留於../../outputs/a3-a4-irene-overlap.patch，具體分工及未來接線表見docs/a3-a4-integration-overlap.md。**本輪只保留A獨立分支，不合併Irene分支，故沒有覆寫她的成果；也未宣稱聯合版本測過。** 未公開工作仍無法驗證。先前「主要檔無重疊」只描述開工可見PR，收尾狀態以此為準。

## A3／A4 最終驗證

- npm test → exit0；完整輸出../../outputs/a3-a4-full-tests.log。包含新profile/consent測試及既有C/acceptance/scenario/guided/D/agent套件；未把不同統計口徑相加或冒稱遠端CI已跑。
- git diff --check → exit0。無獨立build/lint/typecheck腳本；本輪未新增套件。Node24本機驗證；遠端Node20 CI未推送、未執行。
- 真實瀏覽器r1/r2腳本均exit0；r1確認缺項/Level1/撤回，r2確認未授權警告無報告、虛構Demo五角色、A1仍未放行自報、清除結果。最新的型別投影加固以Node回歸確認，不影響第二輪畫面；未宣稱瀏覽器已對所有畸形欄位重測。
- 技能：using-superpowers、executing-plans、test-driven-development、product-owner-teaching、karpathy-guidelines、systematic-debugging（依賴與UI錯誤）、verification-before-completion、finishing-a-development-branch；google-sheets／Drive讀分工與原稿，playwright-cli做本機驗收。沒有使用實作或審查子代理，沒有impeccable初始化或新視覺設計。
- 依本輪明確指示保留codex/andy-a3-a4，不push、不開PR、不合併、不部署。此分支包含A1/A2的082fa13；遠端main與Irene工作都保留。

## A5–A7 本輪狀態（2026-12-13）

Codex／Andy 自行實作。從乾淨 cf13339 建 codex/andy-a5-a7。原計畫 A5 派工、A6 局部重算、A7 可追溯報告，仍不合併、不部署。基線 Node 24.13.0 npm test 通過，見 ../../outputs/a5-baseline.log。
查核 origin/main f10ba02、agent-c 9545cdb、PR #7 及協調／Frank d48w。A 負責 modules/a/{workflow,revision,report}、agents/coordinator.js 和 tests/a-*。共用檔只改 A 的身分欄位、派工接線與測試載入，避開 Irene 匯率、貸款及 B 的訂金區段。沒有對方未發布檔案的可見性。

### 實作與驗收

- A5 4e3a0e6。workflow.js 按校驗證交接身分、請求編號與授權。只重試明確標記的暫時錯誤，至多兩次，沿用 request_id。等待上限預設 180000ms 同現有 CLI。逾時拒收，不能中止已送出的外部工作或同步運算。指定退修最多兩輪，未指定則直接列待補。local.js 串接 B 目錄、A 版本快照與既有 C、D、E 模組。同步預覽亦先取 B 再發布。未改 B 規則、C 金額、D 費率或 E 審查。
- A6 e8cfefe 與後續安全修正。revision.js 依畫像欄位選重跑起點。只改自備款重用 B，只有同模型、同底稿、核對成功才重用選校說明。只改持卡數重用 B/C，另存原版依據並經 E 重新核算與 C 準備說明。快取限制同工作階段。相同規則提交可重用，進行中的相同要求合併。明確更換模型仍可重產文字。其他狀態如修改假設、學校、校保保守全跑。新請求即使驗證沒過也阻止前次輸出。授權降級清除歷史和快取，撤回清除工作階段自有資料。
- A7 report.js 與 local.js。交給學生的是 reports[學校]、reply。agents 仍含內部試算、財務資料與審查比對字串，不能整包對外顯示、記錄或送模型。報告列費用版本、是否已含、資料性質、來源、查閱日、待補動作及預算情境。依據為分支收錄資料，沒有重查即時價格。有來源只表示有連結。未核或缺稽核識別時各確定值為 null。測試專用合成 audit_log_id 不進產品，尚無正式 E 身分驗證。
- 模型以原有規則模板為預設，新增含金額和審查詞的逐行一致檢查，可重排。優點是阻止校別、金額或結論遭替換，代價是可能拒絕正確改寫。無法涵蓋所有語意誤導，未訓練、未呼叫外部模型。額外判讀直接比較 C 已知小計和學生預算，低於上限仍不宣稱負擔得起。
- 瀏覽器以 index.html 僅新增依賴並同步 tests/fake-dom.js，沒有畫面或樣式設計。runSync 是舊預覽，完整畫像請用非同步 run。未新增同意介面，學生端按鈕未切換，舊文案待 D／Claude。共用 agents/profile-agent.js 接 B 學程及快照身分，modules/a/aggregate.js 只補 plan_id/revision。整合時需並存 Irene 的匯率與貸款欄位。tests/acceptance.js 追加串接，tests/agents.js 改比同流程的規則與失敗回退，仍逐字檢查。未覆蓋遠端、未測聯合版本。
- 測試按行為先紅再綠。A5 暫時失敗只執行一次、失敗校缺說明、同步先算後取 B、撤回例外，A6 重複版本與舊回應覆寫、降級快取、重跑 B 模型，A7 異常費用列、稽核缺漏、金額互換及保證核貸均有重現與回歸。A6 加等待上限，避免尚未完成的 Promise 令測試靜默結束。
- 全測 npm test 退出碼 0，依序見 ../../outputs/a5-green.log、a6-green.log、a5-a7-final.log。Node 24.13.0，無獨立 lint、型別或建置指令。未跑遠端 Node 20 CI。個別驗收可跑 node tests/a-workflow.js、node tests/a-revision.js、node tests/a-report.js、node tests/a-end-to-end.js。
- 本機合成 QA。學生角度看兩校待補、零預算與壓力情境。財務角度核對格拉斯哥基準 (34815+1164+558+18000)×41 加 55000 再乘 1.05，已知小計 2405567.85，訂金不重加。資安角度測錯版、未核自報、缺審查、假模型改寫、授權變更與延遲。為 AI 自查，不是外部專家簽核。Chrome 本機 8771 執行 ../../outputs/a57-qa.js，兩次驗證警告、五張卡、網頁程式入口由第 1 版改款至第 2 版只跑 CDE、未放行、撤回清除與清除按鈕，無 JS 例外。僅既有 favicon.ico 404，已關閉瀏覽器與伺服器。未改視覺模板，未宣稱完整介面驗收。
- 合成案例輸出 ../../outputs/a7-synthetic-reports.json。復現用下列程式，固定測試時鐘，不需網路或金鑰。

```js
const c = require('./agents/coordinator');
const s = c.demoCase();
const profile = require('./tests/a-profile-fixtures').full();
profile.finance.own_funds_twd = 600000;
profile.finance.family_support_twd = 900000;
const state = {profile, selected:s.selected, pending:s.pending, assumptions:s.profile, demo:true};
const opts = {profileMode:'full-profile', session:c.createSession(state), now:'2026-12-13T00:00:00Z'};
c.run(state,opts).then(result => console.log(JSON.stringify(result.reports,null,2)));
```

### 限制與交接順序

- 詳見 docs/superpowers/plans/2026-12-10-agent-a-integration.md 首節。仍需 B 預算篩選、D／E 提供正式補件與退修欄位、E 真實核驗證據與可驗稽核紀錄。工作者傳輸與失敗是受控測試，現在本機工作者仍為同步函式。目錄仍限既有英國碩士示例，無自動跨國選校。未作金鑰、服務、資料庫、遠端、協作表或正式站變更。
- 下一步先對齊上述分工及共同檔案，再依另行授權驗收聯合版。保持本機提交，未推送、未開 PR、未合併或部署。自我審查，未用子代理。
- 技能沿用 using-superpowers、product-owner-teaching、executing-plans、test-driven-development、systematic-debugging、karpathy-guidelines、verification-before-completion、finishing-a-development-branch、google-sheets、playwright-cli。brainstorming 與 writing-plans 用於重審，已核可原計畫直接接續。

## 本輪狀態｜跨組副本與決策支援

使用者選 3，Codex 自己做，不合併或部署。起點 1910958，乾淨本機分支 codex/andy-integration-decisions。基線 npm test 通過。A 負責 agents/coordinator.js、modules/a/local.js、modules/a/decision.js、tests/a-*、僅新增載入的 index.html、tests/fake-dom.js、tests/acceptance.js。組員重疊處只在 ../../outputs/integration-a8 非 Git 副本中驗證，B da76b25、C 9545cdb、D/E 沿用 main f10ba02。

### 2026-12-13　A8–A11 本機驗收與交接

[執行清單](docs/superpowers/plans/2026-12-13-decision-support.md)｜Codex 自行實作與審查。A8 第一段為 f348b2c，此節隨第二段本機提交。未推送、開 PR、合併、部署或寫入協作表。下列 outputs 均為本機 ../../outputs，相對專案根目錄，未納入版本庫。

- A8 逐校檢查 C 回傳的方案、版本、學校、狀態與匯率編號。錯校或過期只隔離該校。彙整保留兩校紀錄，審查理由及模型回退文字一致。每次模型重試前重查授權。只改持卡數時保留原金額與來源，送 E 前重取新版 C 回條。完整資料模式保留指定匯率編號，舊版引擎無法核對、編號無效或匯率不符時停止並提示改填。
- A9–A11 學生資料經授權，逐校核對後由 A 使用 C 原公式重算，回到 coordinator.run 的 reports、priorities 和 reply。沿用原引擎能一致處理押金、預備金及四捨五入。另一選項是直接套反推公式，運算較少但會多一套規則。採用百分之一匯率間距，僅比較已知小計，不代表負擔能力或預測。
- 完整模式可指定 state.whatIf，例如 {extra_savings_twd:50000,extra_cash_award_twd:100000,living_monthly_gbp:1400}。僅填真正新增的資金，現金獎學金不得重列或當成減免。按生活月數替換支出，各項與合併試算都不回寫。排序先處理無效清單、可能翻轉預算判斷的自報費、未知金額或缺來源、普通自報、再到審查。相同優先度保留原序。未核實不給確定總額、缺口、貸款或月付金。
- 驗收使用虛構資料。學生角度測改預算及看優先補件，財務角度驗算相鄰匯率與資金、支出分離，審查角度測錯校、錯版、缺證，授權角度測撤回、過期、低權限與不合法輸入。格拉斯哥 £54,537 加 NT$55,000，另計 5%，預算 NT$2,500,000 時，42.64 得 NT$2,499,480.56，42.65 得 NT$2,500,053.20。愛丁堡另一個預算 NT$2,970,000 的案例優先核對保險，未直接扣除。
- Node 24.13.0，node tests/a-integration.js、node tests/a-decision.js 分項失敗後逐一修正，兩份 npm test 均成功，記錄 a8-verified-a.log、a8-verified-joint.log。跨組副本 agent_c 的 python -X utf8 -m pytest -q 也通過 25 項，見 a8-python.log。用 node ../../outputs/a8-demo.cjs 重現，副本改用 node ../a8-demo.cjs。a8-student-demo.txt 與 a8-joint-demo.txt 內容一致。
- 本機 Chrome 使用 a8-browser.js，操作既有 AI 助理的授權警告、示範、清除，另在頁內呼叫非同步介面驗兩校演算、匯率編號、撤回與重跑，見 a8-chrome-a.log、a8-chrome-joint.log。起初腳本在撤回後才取值，修為先取值再斷言當前結果被清空。兩版無頁面例外，副本有兩筆因攔截 open.er-api.com 和 cdn.jsdelivr.net 的預期網路錯誤。未測即時牌價、外部模型或正式環境，無新增套件或付費服務。

### 跨組副本限制與下一步

- 重查遠端 main、PR 7、agent-c 仍為上述版本。看不到他人本機未公開工作。assemble-a8.py 只建立原始副本，請勿覆寫 integration-a8。十個共同檔案中，agents/profile-agent.js、agents/cost-agent.js 與 tests/guided-flow.js 有實質交疊，在副本分別保留雙方相依及 C 利率規則，對外未核月付仍隱藏。
- 原始副本的審查理由及 C 測試失敗見 a8-joint-baseline.log、a8-raw-c-tools.log。只有副本調整 C 回條使用真實方案編號及版次，並對齊四個 C 測例（兩筆補授權，一筆有來源合成對照，一筆自報不放行）。a8-candidate.patch 是供 C 討論的差異，測試依賴 A 的合成資料與共同接線，不能單獨當成 C 分支已驗收。原始組員分支與原測試未變。
- 建議先與 C 對齊回條及放行規則，再用 D/E 最新可用版本重驗。這是本機非同步介面的功能，未新增學生操作畫面，現有同步預覽維持原狀。無遠端自動測試或真人背書。正式 Demo 仍須 E 放行。
- 技能沿用 using-superpowers、product-owner-teaching、writing-plans、executing-plans、test-driven-development、systematic-debugging、karpathy-guidelines、google-sheets、playwright-cli、verification-before-completion、finishing-a-development-branch。

## 本輪狀態｜2026-12-13 A12–A14 雙城整合

[執行範圍](docs/superpowers/plans/2026-12-13-city-integration.md)｜Codex 自行實作、測試與審查。起點 c317c4e，分支 codex/andy-integration-decisions，開工前乾淨。Andy 選擇先整合與驗收、保留既有畫面。只在本機分支提交，不推送、合併、部署、寫協作表或代 E 放行。

- A12　modules/a/local.js 在各校彙整前核對 C 的費用、金額、版次與識別，D 的學校、付款用途、金額與幣別，E 審查涵蓋的完整試算。非同步流程可保留另一校，舊版同步預覽只能整批顯示，因此遇到錯校、錯用途或少一份審查就停止並請學生重算。驗收含成本多一元、付款串校、舊審查及缺審反例。
- A13 資料接線　既有 AI 助理主文隱藏了未核金額，但展開資料仍可讀到 A／C 的內部試算與 E 的完整比對字串。agents/ui.js 只更換資料呼叫，agents/coordinator.js 的 previewStudent 透過 Local.studentPreview 提供篩選後的 A／C／E 資料。保留內部 runSync 供比對，避免逐一在畫面上遮蓋敏感欄位。這是本機顯示隔離，不能取代正式服務端的權限管制。
- A13 新畫面　阻塞 — 缺 UI/UX 設計依據。已列 docs/open-questions.md。等 Claude 補 PRODUCT.md、DESIGN.md 與核可方向，未改版面、模板、樣式或控制項。之後用 AgentCoordinator.runStudent(form,{session}) 接引導資料，modules/a/profile.js 讀 form.profile.budget_cap_twd（非負數字，空缺不判預算）。form.whatIf 沿用 A10，form.consent 需明示取得，不能由 demo 或操作按鈕推斷。撤回時呼叫 revokeSession 並清空畫面，勿另存舊回覆。新授權、預算和三項調整尚不能由學生全程點選。
- A14　tests/a-city.js 已接 tests/acceptance.js。先重現各項錯誤再做局部修正。學生角度驗收換校、補件、重送與清空，財務角度比對原金額與調整結果，審查角度驗證跨校、漏審、錯版、低授權及撤回。已有 UI 可操作部分與程式入口分開驗證。無付費服務、真人資料、第三方模型及正式站測試。
- 跨組範圍　Google Sheets 只讀，公開版本重查仍為 B da76b25、C 9545cdb、D/E main f10ba02。../../outputs/a12-joint.py 檢查 A 檔案與基準相同後，將本輪修改接到獨立副本 integration-a12，保留 integration-a8。副本沿用前節的 C 版次與四個測例調整，未修改組員分支，無法確認未公開變動或宣稱組員已核可。
- 最終驗收　node tests/a-city.js、A 和副本的 npm test 均成功。Node 24.13.0，紀錄 ../../outputs/a14-verified-a.log、a14-verified-joint.log；副本 agent_c 的 python -X utf8 -m pytest -q 通過 25 項，見 a14-python.log。未執行遠端 CI。
- Chrome　../../outputs/a14-browser.js 在兩份版本操作既有頁面，先用虛構資料調自備款至 NT$650,000，愛丁堡保險改 £400，空來源被擋，補上來源後小計 NT$2,976,626.10，切回格拉斯哥 NT$2,405,567.85。新介面以同一表單副本加合成授權測試，匯率界線 42.64、生活費減少 NT$51,660、優先補愛丁堡、撤回後擋再算。兩份均無頁面例外。副本攔截兩個外部匯率請求，不驗即時牌價。首次本機載入逾時，調整測試等待頁面就緒後再重跑。見 a14-chrome-a.log、a14-chrome-joint.log。
- 下一步　Claude 補設計後接學生操作，再重跑含新畫面的桌機與手機驗收。C 仍需確認整合修正，D／E 仍需提供正式退修與放行證據。沿用前節技能，另依 impeccable 與 emil-design-eng 核對前端範圍，不宣稱新畫面已交付。

## 本輪狀態｜2026-12-18 Hunter（B）：UI 改版與照 HW2 原稿重構成多 agent

分支 hunter/ui-refresh，起點 main b89b718（PR #7–#10 合併後）。**2026-12-19 更新**：之後又把主畫面改成和小柴對話、加上資金規劃、文件上傳與五隻動物動作，`npm test` 467 項通過，已開草稿 PR；組員模組有改到的地方等大家看過再決定要不要合併。以下是 12/18 當時的紀錄。

- UI 改版：純白小柴風格、一題一頁、導覽只留「我的試算」，規則寫在 `PRODUCT.md`、`DESIGN.md`。前節 A13「缺 UI/UX 設計依據」的阻塞可以照這兩份接。
- 多 agent 重構：新加 `system/`（A～E）、`server/`、`advisor.html`、`advisor/`、`data/`，設計對照與驗收寫在 `docs/hw2-implementation.md`。既有 `modules/`、`agents/` 保留，新系統當工具呼叫。
- B 資料：20 所英國大學、47 個學程、8 筆獎學金，每個數字有來源與 2026-12-18 查證日；3 個學程學費、19 個截止日、所有校方強制保險仍待確認。
- 改到組員的檔案：`modules/a/profile.js` 的 B 白名單加 `academic.background_tags`（原本 B 收不到科系背景，主修判斷永遠待確認）；C、D、E 仍拿不到。Andy 請過目。
- 獨立審查：三位 Sonnet 5.5 審查加一位 Opus 5.5 裁定，修了授權繞過、原型污染、伺服器會被怪網址打掛等問題，新增 `tests/hw2-security.js`；細節在 `docs/hw2-implementation.md`。
- 驗證：`npm test` 377 項 PASS、0 FAIL；真的 AI 模式走完一輪，輸入約 7.8 萬 token（改精簡前約 27.3 萬）；Playwright 配套 Chromium 桌機與手機走完規則模式整段對話，沒有頁面錯誤。金鑰只在本機 `.env.local`，不要提交。
