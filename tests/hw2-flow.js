/** 一題一頁的顧問流程（2026-12-19 改版）：點選直接由程式處理、可以回上一題、每所學校都算錢、即時進度。不呼叫外部服務。 */
"use strict";
const assert = require("assert");
const http = require("http");
const A = require("../system/a/agent.js");
const Extract = require("../system/a/extract.js");
const BEngine = require("../system/b/engine.js");

const TODAY = "2026-12-18";
let failed = 0;
let queue = Promise.resolve(); // 一項一項跑：有測試會暫時弄壞某個 agent
function check(name, fn) {
  queue = queue.then(fn).then(
    function () { console.log("PASS  " + name); },
    function (err) { failed += 1; console.log("FAIL  " + name); console.log("      " + String(err && err.stack || err).split("\n").slice(0, 3).join("\n      ")); });
}
async function quiet(fn) { const real = console.error; console.error = function () {}; try { return await fn(); } finally { console.error = real; } }
function deps(extra) { return Object.assign({ today: TODAY, data: BEngine.loadData() }, extra || {}); }
function countingModel(facts) {
  const m = { model: "fake", calls: [] };
  m.json = async function (req) { m.calls.push({ kind: "json", req: req }); return /法遵/.test(req.system || "") ? { issues: [] } : /抽出畫像/.test(req.system || "") ? { facts: facts || [], skipped: [], unclear: [] } : { reasons: [] }; };
  m.text = async function (req) { m.calls.push({ kind: "text", req: req }); return "整理好了。"; };
  return m;
}
const TAPS = {
  "academic.grade": { scale: "100", number: 82 }, "academic.language_test": "none", "goal.countries": "UK", "goal.field_tags": ["data science"], "goal.intake": "2027-09",
  "finance.budget_cap_twd": 2600000, "finance.own_funds_twd": 300000, "finance.family_support_twd": 1000000,
  "finance.family_income_band": "<=114萬", "finance.expected_monthly_income_twd": 50000,
};
async function start(d) {
  const plan = A.createPlan();
  await A.handle(plan, { type: "start" }, d);
  await A.handle(plan, { type: "consent", level: 1, choice: "grant_ai" }, d);
  return plan;
}
async function walk(plan, d, taps, stopAt) {
  for (let i = 0; i < 25 && ["PRESENT", "HUMAN"].indexOf(plan.state) === -1; i++) {
    if (plan.state === "CONSENT") { await A.handle(plan, { type: "consent", level: 2, choice: "grant" }, d); continue; }
    const path = plan.asked[0];
    if (path === stopAt) return;
    if (path === "academic.university") await A.handle(plan, { type: "message", text: "國立政治大學 資訊管理學系" }, d);
    else await A.handle(plan, { type: "choice", path: path, value: taps[path] }, d);
  }
}

async function walk1(plan, d) {
  if (plan.state === "CONSENT") return A.handle(plan, { type: "consent", level: 2, choice: "grant" }, d);
  const path = plan.asked[0];
  return A.handle(plan, path === "academic.university" ? { type: "message", text: "國立政治大學 資訊管理學系" } : { type: "choice", path: path, value: TAPS[path] }, d);
}

check("按開始就直接問第一題，而且一次只問一題；問題不必等 AI 重寫", async function () {
  const m = countingModel([{ path: "academic.university", text: "國立政治大學" }, { path: "academic.department", text: "資訊管理學系" }]);
  const d = deps({ model: m });
  const plan = await start(d);
  assert.deepStrictEqual(plan.asked, ["academic.university"]);
  assert.strictEqual(m.calls.length, 0, "問第一題不用呼叫模型");
  await A.handle(plan, { type: "message", text: "政大資管" }, d);
  assert.strictEqual(m.calls.length, 1, "聽懂自己打的話才用一次 AI");
  assert.deepStrictEqual(plan.asked, ["academic.grade"], "學校和科系一句話就夠");
  await A.handle(plan, { type: "choice", path: "academic.grade", value: TAPS["academic.grade"] }, d);
  assert.strictEqual(m.calls.length, 1, "點選的答案由程式處理，不呼叫 AI");
  assert.strictEqual(plan.profile.academic.percentage_avg, 82);
});

check("沒有 AI 時，「學校 科系」寫在同一句也會分開", function () {
  const a = Extract.ruleExtract("國立政治大學 資訊管理學系", "academic.university").patch.academic;
  assert.deepStrictEqual([a.university, a.department, a.background_tags], ["國立政治大學", "資訊管理學系", ["information management"]]);
  const b = Extract.ruleExtract("台大資工", "academic.university").patch.academic;
  assert.deepStrictEqual([b.university, b.department], ["台大", "資工"]);
  assert.strictEqual(Extract.ruleExtract("英國倫敦大學學院", "academic.university").patch.academic.department, undefined, "校名裡的學院不是科系");
});

check("點選只收這一題的合法答案：別題、授權、亂填的值都不收", async function () {
  const d = deps();
  const plan = await start(d);
  await walk(plan, d, TAPS, "goal.field_tags");
  const bad = [["consent.consent_level", 2], ["finance.own_funds_twd", 1], ["goal.field_tags", ["law"]], ["goal.field_tags", []], ["goal.field_tags", "data science"], ["goal.field_tags", { __proto__: null }]];
  for (const b of bad) await A.handle(plan, { type: "choice", path: b[0], value: b[1] }, d);
  assert.strictEqual(plan.profile.consent.consent_level, 1);
  assert.strictEqual(plan.profile.finance.own_funds_twd, undefined);
  assert.strictEqual(plan.profile.goal.field_tags, undefined);
  assert.deepStrictEqual(plan.asked, ["goal.field_tags"], "還停在同一題");
  await walk(plan, d, TAPS, "goal.intake");
  await A.handle(plan, { type: "choice", path: "goal.intake", value: "1999-13" }, d);
  assert.strictEqual(plan.profile.goal.intake, undefined);
});

check("回上一題：答案清掉、問題回來；回到算錢同意之前，授權也退回", async function () {
  const d = deps();
  const plan = await start(d);
  await A.handle(plan, { type: "back" }, d);
  assert.deepStrictEqual(plan.asked, ["academic.university"], "第一題沒有上一題");
  await walk(plan, d, TAPS, "goal.intake");
  await A.handle(plan, { type: "back" }, d);
  assert.deepStrictEqual(plan.asked, ["goal.field_tags"]);
  assert.strictEqual(plan.profile.goal.field_tags, undefined);
  await walk(plan, d, TAPS, "finance.own_funds_twd");
  assert.strictEqual(plan.profile.consent.consent_level, 2);
  await A.handle(plan, { type: "back" }, d);
  assert.strictEqual(plan.profile.consent.consent_level, 1, "授權要跟著退回");
  const last = plan.transcript[plan.transcript.length - 1];
  assert.ok(last.ui.type === "consent" && last.ui.level === 2);
});

check("回上一題會跳過畫面自動回答的「國家」，退到學生真的看過的那一題", async function () {
  const d = deps();
  const plan = await start(d);
  await walk(plan, d, TAPS, "goal.field_tags");
  await A.handle(plan, { type: "back" }, d);
  assert.deepStrictEqual(plan.asked, ["academic.language_test"]);
  await A.handle(plan, { type: "back" }, d);
  assert.deepStrictEqual(plan.asked, ["academic.grade"]);
  assert.strictEqual(plan.profile.academic.percentage_avg, undefined);
});

check("新手答不出來也走得完：預算還沒想、家裡年收入不確定", async function () {
  const d = deps();
  const plan = await start(d);
  await walk(plan, d, Object.assign({}, TAPS, { "finance.budget_cap_twd": "open", "finance.family_income_band": "unknown", "finance.expected_monthly_income_twd": "unknown" }));
  assert.strictEqual(plan.state, "PRESENT");
  assert.strictEqual(plan.profile.finance.budget_cap_twd, undefined, "不能替學生編一個預算");
  assert.ok(/預算還沒決定/.test(plan.report.profile_summary), plan.report.profile_summary);
  assert.ok(plan.report.candidates.length > 6);
});

check("先只看學校，之後想算錢：接著答 4 題就好，前面的答案都留著", async function () {
  const d = deps();
  const plan = await start(d);
  for (let i = 0; i < 10 && plan.state !== "CONSENT"; i++) {
    const path = plan.asked[0];
    await A.handle(plan, path === "academic.university" ? { type: "message", text: "國立政治大學 資訊管理學系" } : { type: "choice", path: path, value: TAPS[path] }, d);
  }
  await A.handle(plan, { type: "consent", level: 2, choice: "refuse" }, d);
  assert.strictEqual(plan.state, "PRESENT");
  assert.ok(plan.report.public_only);
  await A.handle(plan, { type: "consent", level: 2, choice: "grant" }, d);
  assert.deepStrictEqual(plan.asked, ["finance.own_funds_twd"]);
  await walk(plan, d, TAPS);
  assert.strictEqual(plan.state, "PRESENT");
  assert.ok(!plan.report.public_only && plan.report.finance.schools.length > 0);
  assert.strictEqual(plan.profile.academic.percentage_avg, 82);
});

check("年收入和希望月薪要算貸款時才問：一開始不問，填了學校保險才問，答完就有貸款試算", async function () {
  const d = deps();
  const plan = await start(d);
  const asked = [];
  for (let i = 0; i < 20 && plan.state !== "PRESENT"; i++) { if (plan.state === "PROFILE") asked.push(plan.asked[0]); await walk1(plan, d); }
  assert.strictEqual(asked.filter(function (p) { return p !== "goal.countries"; }).length, 8, asked.join("、"));
  assert.ok(asked.indexOf("finance.family_income_band") === -1 && asked.indexOf("finance.expected_monthly_income_twd") === -1);
  const id = plan.report.picks[0];
  await A.handle(plan, { type: "insurance", program_id: id, amount: -5, source: "學校 2026-12-10 回信" }, d);
  await A.handle(plan, { type: "insurance", program_id: id, amount: 300, source: "x" }, d);
  await A.handle(plan, { type: "insurance", program_id: "nope", amount: 300, source: "學校 2026-12-10 回信" }, d);
  assert.strictEqual(plan.state, "PRESENT", "不合格的保險資料不收");
  assert.deepStrictEqual(plan.insurance, {});
  await A.handle(plan, { type: "insurance", program_id: id, amount: 300, source: "學校 2026-12-10 回信" }, d);
  assert.deepStrictEqual(plan.asked, ["finance.family_income_band"]);
  await walk(plan, d, TAPS);
  assert.strictEqual(plan.state, "PRESENT");
  const s = plan.report.finance.schools.find(function (x) { return x.school_id === id; });
  assert.strictEqual(s.status, "ok");
  assert.ok(s.conditional && s.loan_amount > 0 && s.loans.length, "有貸款試算，而且標成條件試算");
});

check("每一所列出來的學校都算錢，不是只算資料檔最前面的幾所", async function () {
  const d = deps();
  const plan = await start(d);
  await walk(plan, d, TAPS);
  const costed = plan.report.finance.schools.map(function (s) { return s.school_id; });
  plan.report.candidates.forEach(function (c) { assert.ok(costed.indexOf(c.program_id) !== -1, c.program_id + " 沒有算錢"); });
});

check("學校都算錢之後，交給 AI 寫說明的資料仍然精簡", async function () {
  const m = countingModel([{ path: "academic.university", text: "國立政治大學" }, { path: "academic.department", text: "資訊管理學系" }, { path: "academic.background_tags", list: ["information management"] }]);
  const d = deps({ model: m });
  const plan = await start(d);
  await walk(plan, d, TAPS);
  assert.strictEqual(plan.state, "PRESENT");
  m.calls.filter(function (c) { return c.kind === "text"; }).forEach(function (c) {
    const n = JSON.stringify(c.req.messages).length;
    assert.ok(n < 8000, "一次送了 " + n + " 字：" + c.req.system.slice(-60));
  });
});

check("信鴿照規定提醒申報與學生卡額度，說明能通過數字檢查，不會白寫三次", async function () {
  let asked = 0, system = "";
  const m = countingModel([]);
  m.text = async function (req) {
    if (/D 產品/.test(req.system)) { asked += 1; system = req.system; return "單筆結匯達到 NT$500,000 要填申報書，不要拆單。學生辦卡最多 3 家、每家額度 NT$20,000，會通知父母。匯款前確認是學校官方帳號，小心詐騙。"; }
    return "整理好了。";
  };
  const d = deps({ model: m });
  const plan = await start(d);
  m.json = async function (req) { return /抽出畫像/.test(req.system) ? { facts: [{ path: "academic.university", text: "國立政治大學" }, { path: "academic.department", text: "資訊管理學系" }], skipped: [], unclear: [] } : /法遵/.test(req.system) ? { issues: [] } : { reasons: [] }; };
  await walk(plan, d, TAPS);
  assert.strictEqual(asked, 1, "一次就該通過，實際寫了 " + asked + " 次");
  assert.strictEqual(plan.results.D.payload.explanation_by, "fake");
  assert.ok(/不要用「萬」/.test(system), "要先講清楚金額怎麼寫");
});

check("松鼠、信鴿的說明和小柴的總結同時寫，不用一個等一個", async function () {
  const m = countingModel([]);
  let now = 0, most = 0;
  const base = m.json;
  m.json = async function (req) { return /抽出畫像/.test(req.system) ? { facts: [{ path: "academic.university", text: "國立政治大學" }, { path: "academic.department", text: "資訊管理學系" }], skipped: [], unclear: [] } : base(req); };
  m.text = async function (req) { now += 1; most = Math.max(most, now); await new Promise(function (r) { setTimeout(r, 30); }); now -= 1; return "整理好了。"; };
  const d = deps({ model: m });
  const plan = await start(d);
  await walk(plan, d, TAPS);
  assert.strictEqual(plan.state, "PRESENT");
  assert.strictEqual(most, 3);
});

// ---------- 2026-12-19 獨立審查找到的問題 ----------

check("挑學校的貓頭鷹試 3 次都失敗：沒有東西可看，整份退回出錯前，再送一次就能繼續", async function () {
  const d = deps();
  const plan = await start(d);
  await walk(plan, d, TAPS, "finance.family_support_twd");
  const BAgent = require("../system/b/agent.js");
  const real = BAgent.run;
  let tries = 0;
  BAgent.run = async function () { tries += 1; throw new Error("壞了"); };
  const last = { type: "choice", path: "finance.family_support_twd", value: 1000000 };
  try { await quiet(function () { return assert.rejects(A.handle(plan, last, d)); }); } finally { BAgent.run = real; }
  assert.strictEqual(tries, 3, "原稿：自動重試 2 次");
  assert.strictEqual(plan.state, "PROFILE");
  assert.deepStrictEqual(plan.asked, ["finance.family_support_twd"]);
  assert.strictEqual(plan.profile.finance.family_support_twd, undefined);
  await A.handle(plan, last, d);
  assert.strictEqual(plan.state, "PRESENT");
});

check("還沒同意算錢時，自己打的存款和收入不送給 AI；其他內容照常聽懂", async function () {
  const m = countingModel([{ path: "academic.university", text: "國立政治大學" }, { path: "academic.department", text: "資訊管理學系" }]);
  const d = deps({ model: m });
  const plan = await start(d);
  await A.handle(plan, { type: "message", text: "我讀政大資管，我自備款有100萬，家裡年收入200萬，預算 260 萬" }, d);
  const sent = JSON.stringify(m.calls.map(function (c) { return c.req.messages; }));
  assert.ok(/政大資管/.test(sent) && /預算 260 萬/.test(sent), sent);
  assert.ok(!/100萬|200萬/.test(sent), "財務內容不能送出去：" + sent);
});

check("沒同意算錢時只留預算的金額，其他金額遮掉；成績、年份和其他句子不動", function () {
  const plan = { profile: { consent: { consent_level: 1 } }, asked: ["academic.university"] };
  const cases = {
    "政大資管 平均82 存款50萬 預算200萬": "政大資管 平均82 存款（金額） 預算200萬",
    "預算300萬其中爸媽出200萬": "預算300萬其中爸媽出（金額）",
    "我手上有80萬": "我手上有（金額）",
    "爸媽可以幫忙，大概 200 萬": "爸媽可以幫忙，大概 （金額）",
    "存款有1,200,000元": "存款有（金額）",
    "家裡年收入五十幾萬，月薪4萬5": "家裡年收入（金額），月薪（金額）",
    "家人覺得我平均82分可以申請": "家人覺得我平均82分可以申請",
    "爸媽希望我2027年9月去讀資料科學": "爸媽希望我2027年9月去讀資料科學",
    "最多能花 260 萬": "最多能花 260 萬",
    "預算改成 300 萬": "預算改成 300 萬",
    "GPA 3.6/4.3，雅思 6.5": "GPA 3.6/4.3，雅思 6.5",
  };
  Object.keys(cases).forEach(function (k) { assert.strictEqual(A.withoutMoney(plan, k), cases[k]); });
  assert.strictEqual(A.withoutMoney({ profile: plan.profile, asked: ["finance.budget_cap_twd"] }, "大概 250 萬吧"), "大概 250 萬吧", "正在問預算時，直接回的數字就是預算");
  assert.strictEqual(A.withoutMoney({ profile: { consent: { consent_level: 2 } }, asked: [] }, "存款50萬"), "存款50萬");
});

check("填了保險、但年收入和月薪都不確定：一樣有貸款試算，不會整份消失", async function () {
  for (const ai of [false, true]) {
    const m = countingModel([{ path: "academic.university", text: "國立政治大學" }, { path: "academic.department", text: "資訊管理學系" }]);
    const d = deps(ai ? { model: m } : {});
    const plan = await start(d);
    await walk(plan, d, TAPS);
    const id = plan.report.picks[0];
    await A.handle(plan, { type: "insurance", program_id: id, amount: 0, source: "學校 2026-12-10 回信" }, d);
    await walk(plan, d, Object.assign({}, TAPS, { "finance.family_income_band": "unknown", "finance.expected_monthly_income_twd": "unknown" }));
    assert.strictEqual(plan.state, "PRESENT", (ai ? "AI" : "備援") + "：" + JSON.stringify(plan.review.issues));
    assert.ok(plan.report.finance.schools.find(function (x) { return x.school_id === id; }).loan_amount > 0);
  }
});

check("看完結果按找真人，回到結果後還能繼續用", async function () {
  const d = deps();
  const plan = await start(d);
  await walk(plan, d, TAPS);
  const out = await A.handle(plan, { type: "human" }, d);
  assert.strictEqual(out[out.length - 1].ui.type, "human");
  await A.handle(plan, { type: "insurance", program_id: plan.report.picks[0], amount: 0, source: "學校 2026-12-10 回信" }, d);
  assert.deepStrictEqual(plan.asked, ["finance.family_income_band"]);
});

check("按開始之前打的字不留在記憶體；收回算錢的同意時，之後打的字也清掉", async function () {
  const d = deps();
  const plan = A.createPlan();
  await A.handle(plan, { type: "start" }, d);
  await A.handle(plan, { type: "message", text: "我有100萬存款" }, d);
  assert.ok(!/100萬存款/.test(JSON.stringify(plan)));
  await A.handle(plan, { type: "consent", level: 1, choice: "grant_ai" }, d);
  await walk(plan, d, TAPS, "finance.own_funds_twd");
  await A.handle(plan, { type: "message", text: "我存了 77 萬" }, d);
  await A.handle(plan, { type: "back" }, d);
  await A.handle(plan, { type: "back" }, d);
  assert.strictEqual(plan.profile.consent.consent_level, 1);
  assert.ok(!/77 萬/.test(JSON.stringify(plan)), "收回同意後不能還留著");
});

check("AI 回傳奇怪的欄位名稱只會被忽略，不會讓改條件出錯", async function () {
  for (const path of ["__proto__", "constructor", "toString"]) {
    const out = await Extract.extract("x", { known: {}, model: { json: async function () { return { facts: [{ path: path, text: "x", number: 1, bool: true, list: ["x"] }], skipped: [], unclear: [] }; } } });
    assert.deepStrictEqual(out.patch, { academic: {}, goal: {}, finance: {}, status: {} });
  }
});

check("看完結果才補答：第一題按回上一題會回到結果，也收回剛剛的同意", async function () {
  const d = deps();
  const plan = await start(d);
  for (let i = 0; i < 10 && plan.state !== "CONSENT"; i++) await walk1(plan, d);
  await A.handle(plan, { type: "consent", level: 2, choice: "refuse" }, d);
  await A.handle(plan, { type: "consent", level: 2, choice: "grant" }, d);
  const out = await A.handle(plan, { type: "back" }, d);
  assert.strictEqual(plan.state, "PRESENT");
  assert.strictEqual(plan.profile.consent.consent_level, 1);
  assert.strictEqual(out[out.length - 1].ui.type, "report");
});

check("預算還沒想：估算要附匯率，明細才不會英鎊台幣混在一起", async function () {
  const d = deps();
  const plan = await start(d);
  await walk(plan, d, Object.assign({}, TAPS, { "finance.budget_cap_twd": "open" }));
  const c = plan.report.candidates.find(function (x) { return x.budget.estimate_twd; });
  assert.strictEqual(typeof c.budget.fx_rate, "number");
});

check("即時進度：查得到真的正在做事的是誰，只回進度、不回個資", async function () {
  const S = require("../server/index.js");
  await new Promise(function (r) { S.server.listen(0, "127.0.0.1", r); });
  const port = S.server.address().port;
  function post(path, body) {
    return new Promise(function (resolve, reject) {
      const req = http.request({ host: "127.0.0.1", port: port, method: "POST", path: path, headers: { "Content-Type": "application/json" } }, function (res) {
        let t = ""; res.on("data", function (c) { t += c; }); res.on("end", function () { resolve({ status: res.statusCode, body: JSON.parse(t) }); });
      });
      req.on("error", reject); req.end(JSON.stringify(body));
    });
  }
  try {
    const id = (await post("/api/session", {})).body.plan.plan_id;
    const entry = S.plans.get(id);
    entry.busy = true; entry.plan.state = "RUN_C";
    const r = await post("/api/progress", { plan_id: id });
    assert.strictEqual(r.status, 200, "忙的時候也要查得到");
    assert.deepStrictEqual(Object.keys(r.body).sort(), ["agent", "busy"]);
    assert.strictEqual(r.body.agent, "C");
    assert.strictEqual((await post("/api/progress", { plan_id: "p-x" })).status, 404);
    // 斷線重送同一個 turn_id：只算一次，兩次拿到一樣的結果
    entry.busy = false; entry.plan.state = "CONSENT";
    const turn = { plan_id: id, turn_id: "t-12345678", input: { type: "consent", level: 1, choice: "grant_ai" } };
    const two = await Promise.all([post("/api/turn", turn), post("/api/turn", turn)]);
    const three = await post("/api/turn", turn);
    assert.deepStrictEqual(two[0].body, two[1].body);
    assert.deepStrictEqual(two[0].body, three.body);
    assert.strictEqual(entry.plan.transcript.filter(function (m) { return m.ui && m.ui.type === "questions"; }).length, 1, "只處理一次");
  } finally { await new Promise(function (r) { S.server.close(r); }); }
});

queue.then(function () { if (failed) { console.log(failed + " 項失敗"); process.exit(1); } });
