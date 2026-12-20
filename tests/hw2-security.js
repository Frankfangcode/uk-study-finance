/**
 * 多 agent 系統（system/、server/）的授權、個資與伺服器防護。
 * 來源：2026-12-18 獨立審查找到、並經重現的問題。全部用規則式或假模型，不呼叫外部服務。
 */
"use strict";

const assert = require("assert");
const http = require("http");
const A = require("../system/a/agent.js");
const Extract = require("../system/a/extract.js");
const BEngine = require("../system/b/engine.js");
const L = require("../system/llm.js");

const TODAY = "2026-12-18";
let failed = 0;
const pending = [];
function check(name, fn) {
  pending.push(Promise.resolve().then(fn).then(
    function () { console.log("PASS  " + name); },
    function (err) { failed += 1; console.log("FAIL  " + name); console.log("      " + String(err && err.stack || err).split("\n").slice(0, 3).join("\n      ")); }
  ));
}
function deps(extra) { return Object.assign({ today: TODAY, data: BEngine.loadData() }, extra || {}); }
async function started(choice) {
  const plan = A.createPlan();
  await A.handle(plan, { type: "start" }, deps());
  if (choice) await A.handle(plan, { type: "consent", level: 1, choice: choice }, deps());
  return plan;
}
const REQUIRED_ANSWERS = { "academic.university": "國立政治大學", "academic.department": "資訊管理學系", "academic.grade": "82", "goal.countries": "英國", "goal.field_tags": "資料科學", "goal.intake": "2027 年 9 月", "finance.budget_cap_twd": "260 萬" };
async function toLevel2Card(plan) {
  for (let i = 0; i < 12 && plan.level2 !== "asked"; i++) await A.handle(plan, { type: "message", text: REQUIRED_ANSWERS[plan.asked[0]] || "0" }, deps());
  assert.strictEqual(plan.level2, "asked", "應該走到 Level 2 同意卡");
}

// ---------- 前端送來的欄位 ----------

check("欄位輸入不能改授權或寫入表單沒有的欄位", async function () {
  const plan = await started("grant_form");
  await A.handle(plan, { type: "field", path: "consent.consent_level", value: 2 }, deps());
  await A.handle(plan, { type: "field", path: "consent.marketing_consent", value: true }, deps());
  await A.handle(plan, { type: "field", path: "academic.university", value: "假大學" }, deps());
  assert.strictEqual(plan.profile.consent.consent_level, 1);
  assert.strictEqual(plan.profile.consent.marketing_consent, false);
  assert.strictEqual(plan.profile.academic.university, undefined, "學校要用說的，不能由欄位直接寫");
});

check("欄位輸入的值要是合理範圍內的數字", async function () {
  const plan = await started("grant_form");
  await A.handle(plan, { type: "field", path: "finance.budget_cap_twd", value: "2600000" }, deps());
  await A.handle(plan, { type: "field", path: "finance.budget_cap_twd", value: -1 }, deps());
  await A.handle(plan, { type: "field", path: "finance.budget_cap_twd", value: 1e15 }, deps());
  assert.strictEqual(plan.profile.finance.budget_cap_twd, undefined);
  await A.handle(plan, { type: "field", path: "finance.budget_cap_twd", value: 2600000 }, deps());
  assert.strictEqual(plan.profile.finance.budget_cap_twd, 2600000);
});

check("欄位輸入在 Level 2 同意前不能寫財務資料", async function () {
  const plan = await started("grant_form");
  await A.handle(plan, { type: "field", path: "finance.own_funds_twd", value: 300000 }, deps());
  assert.strictEqual(plan.profile.finance.own_funds_twd, undefined);
});

check("__proto__ 這類鍵不能污染整個伺服器的物件", async function () {
  const plan = await started("grant_form");
  await A.handle(plan, { type: "field", path: "academic", value: JSON.parse('{"__proto__":{"polluted":"yes"}}') }, deps()).catch(function () {});
  await A.handle(plan, { type: "field", path: "__proto__.polluted", value: 1 }, deps()).catch(function () {});
  Extract.deepMerge({}, JSON.parse('{"__proto__":{"polluted2":"yes"},"constructor":{"prototype":{"polluted3":"yes"}}}'));
  assert.strictEqual(({}).polluted, undefined);
  assert.strictEqual(({}).polluted2, undefined);
  assert.strictEqual(({}).polluted3, undefined);
});

// ---------- 授權 ----------

check("授權選項只認明確的同意；其他值不算同意", async function () {
  let plan = await started();
  await A.handle(plan, { type: "consent", level: 1, choice: "nope" }, deps());
  assert.strictEqual(plan.profile.consent.consent_level, 0);
  await A.handle(plan, { type: "consent", level: 1 }, deps());
  assert.strictEqual(plan.profile.consent.consent_level, 0);
  plan = await started("grant_form");
  await toLevel2Card(plan);
  await A.handle(plan, { type: "consent", level: 2, choice: "nope" }, deps());
  assert.strictEqual(plan.profile.consent.consent_level, 1, "Level 2 也只認 grant");
});

check("拒絕 Level 1 之後，不能直接送 Level 2 同意跳進規劃", async function () {
  const plan = await started("refuse");
  await A.handle(plan, { type: "consent", level: 2, choice: "grant" }, deps());
  assert.ok(plan.profile.consent.consent_level < 2);
  assert.notStrictEqual(plan.state, "PROFILE");
});

check("Level 2 同意卡還沒回答時，不問財務問題，要再請學生先選", async function () {
  const plan = await started("grant_form");
  await toLevel2Card(plan);
  await A.handle(plan, { type: "message", text: "好" }, deps());
  assert.ok(plan.asked.every(function (p) { return !/^finance\.(own_funds|family_support|family_income|expected_monthly)/.test(p); }), "同意前問了 " + plan.asked.join("、"));
  assert.strictEqual(plan.profile.consent.consent_level, 1);
  const last = plan.transcript[plan.transcript.length - 1];
  assert.ok(last.ui && last.ui.type === "consent" && last.ui.level === 2, "要再出一次 Level 2 同意卡");
});

check("只有 Level 1 時，學生順口說的財務資料不寫進畫像，也不放進給模型的已知資料", async function () {
  const plan = await started("grant_ai");
  const model = L.fakeModel([{ facts: [
    { path: "academic.university", text: "國立政治大學", number: 0, bool: false, list: [] },
    { path: "finance.family_income_band", text: "<=114萬", number: 0, bool: false, list: [] },
    { path: "finance.family_support_twd", text: "", number: 1000000, bool: false, list: [] },
    { path: "finance.budget_cap_twd", text: "", number: 2600000, bool: false, list: [] },
  ], skipped: [], unclear: [] }, { facts: [], skipped: [], unclear: [] }]);
  await A.handle(plan, { type: "message", text: "政大，家裡年收入大概 100 萬，可以出 100 萬，預算 260 萬" }, deps({ model: model }));
  assert.strictEqual(plan.profile.finance.family_income_band, undefined);
  assert.strictEqual(plan.profile.finance.family_support_twd, undefined);
  assert.strictEqual(plan.profile.finance.budget_cap_twd, 2600000, "預算是選校要用的，Level 1 就可以收");
  await A.handle(plan, { type: "message", text: "資管" }, deps({ model: model }));
  const sent = model.seen.filter(function (x) { return x.kind === "json"; }).map(function (x) { return JSON.stringify(x.req.messages); }).join("\n");
  assert.ok(!/consent_level|uses_offshore_model/.test(sent), "授權紀錄不用給模型");
  assert.ok(!/family_income_band|family_support/.test(sent), "沒有 Level 2 的財務資料不能給模型");
});

check("開場同意卡只有「開始」和「先不要」：不問要不要用 AI，但要寫明交給哪裡的 AI 處理", async function () {
  const plan = await started();
  const card = plan.transcript[plan.transcript.length - 1].ui;
  assert.deepStrictEqual(card.options.map(function (o) { return o.id; }), ["grant_ai", "refuse"]);
  assert.ok(/Anthropic/.test(card.options[0].note) && /美國/.test(card.options[0].note), "跨境處理一定要先告知");
  await A.handle(plan, { type: "consent", level: 1, choice: "grant_ai" }, deps());
  assert.strictEqual(plan.use_model, true);
  assert.strictEqual(plan.profile.consent.uses_offshore_model, true, "R-02 要有同意紀錄");
});

check("同意了但伺服器沒有 AI 可用：自動改成一題一題問，不會停在原地", async function () {
  const plan = await started("grant_ai");
  assert.strictEqual(plan.asked.length, 1, "沒有模型時要直接問第一題");
  await toLevel2Card(plan);
  assert.strictEqual(plan.profile.academic.university, "國立政治大學");
});

// ---------- 抽出來的數字要合理 ----------

check("模型或規則抽出的數字超出合理範圍就丟掉", async function () {
  const out = await Extract.extract("x", { known: {}, model: L.fakeModel([{ facts: [
    { path: "academic.gpa", text: "", number: 99, bool: false, list: [] },
    { path: "academic.percentage_avg", text: "", number: 2600000, bool: false, list: [] },
    { path: "status.cards_held", text: "", number: 1e9, bool: false, list: [] },
    { path: "finance.family_support_twd", text: "", number: 99999999999, bool: false, list: [] },
    { path: "finance.budget_cap_twd", text: "", number: 2600000, bool: false, list: [] },
  ], skipped: [], unclear: [] }]) });
  assert.strictEqual(out.patch.academic.gpa, undefined);
  assert.strictEqual(out.patch.academic.percentage_avg, undefined);
  assert.strictEqual(out.patch.status.cards_held, undefined);
  assert.strictEqual(out.patch.finance.family_support_twd, undefined);
  assert.strictEqual(out.patch.finance.budget_cap_twd, 2600000);
  const rule = Extract.ruleExtract("預算 260 萬，英國", "academic.grade");
  assert.strictEqual(rule.patch.academic.percentage_avg, undefined, "答成績時講預算不能變成平均 260 萬分");
});

// ---------- 規則模式的解析 ----------

check("規則模式：順帶辨識不誤判年份、區間、科系與學校名稱", function () {
  const all = ["goal.countries", "goal.field_tags", "goal.intake", "finance.budget_cap_twd", "finance.family_income_band"];
  let ex = Extract.ruleExtract("預算還沒想，2027 年 9 月入學", "goal.countries", all);
  assert.strictEqual(ex.patch.finance.budget_cap_twd, undefined, "年份不是預算");
  assert.strictEqual(ex.patch.goal.intake, "2027-09");
  ex = Extract.ruleExtract("預算 200 到 300 萬", "goal.countries", all);
  assert.ok(ex.patch.finance.budget_cap_twd === undefined || ex.patch.finance.budget_cap_twd === 3000000, "區間不能取成 200 元：" + ex.patch.finance.budget_cap_twd);
  ex = Extract.ruleExtract("資訊工程學系", "academic.department", all);
  assert.strictEqual(ex.patch.goal.field_tags, undefined, "讀的科系不是想讀的領域");
  ex = Extract.ruleExtract("英國文學系", "academic.department", all);
  assert.strictEqual(ex.patch.goal.countries, undefined);
  ex = Extract.ruleExtract("英國倫敦大學學院", "academic.university", all);
  assert.strictEqual(ex.patch.goal.countries, undefined);
});

check("規則模式：句子裡有「不想」不等於跳過這題", function () {
  let ex = Extract.ruleExtract("我不想讀資料科學，想讀商業分析", "goal.field_tags");
  assert.deepStrictEqual(ex.skipped, []);
  assert.ok(ex.patch.goal.field_tags && ex.patch.goal.field_tags.indexOf("business analytics") !== -1);
  ex = Extract.ruleExtract("預算 200 萬，不想超過", "goal.intake", ["finance.budget_cap_twd"]);
  assert.deepStrictEqual(ex.skipped, []);
  assert.strictEqual(ex.patch.finance.budget_cap_twd, 2000000);
  ex = Extract.ruleExtract("不知道", "goal.intake");
  assert.deepStrictEqual(ex.skipped, ["goal.intake"]);
});

check("規則模式：入學年月與成績解析", function () {
  assert.strictEqual(Extract.ruleExtract("2026-2027", "goal.intake").patch.goal.intake, undefined);
  assert.strictEqual(Extract.ruleExtract("2027 年入學，GPA 3.8", "goal.intake").patch.goal.intake, "2027-09");
  assert.strictEqual(Extract.ruleExtract("2027 年 1 月", "goal.intake").patch.goal.intake, "2027-01");
  let g = Extract.ruleExtract("GPA 3.8，滿分 4.3", "academic.grade").patch.academic;
  assert.deepStrictEqual([g.gpa, g.grade_scale, g.percentage_avg], [3.8, "4.3", undefined]);
  g = Extract.ruleExtract("4.0 制 3.5", "academic.grade").patch.academic;
  assert.deepStrictEqual([g.gpa, g.grade_scale], [3.5, "4.0"]);
  g = Extract.ruleExtract("平均 82.5", "academic.grade").patch.academic;
  assert.strictEqual(g.percentage_avg, 82.5);
});

check("卡住時說「轉真人」真的會轉", async function () {
  const plan = await started("grant_form");
  await A.handle(plan, { type: "message", text: "國立政治大學" }, deps());
  await A.handle(plan, { type: "message", text: "轉真人" }, deps());
  assert.strictEqual(plan.state, "HUMAN");
  assert.ok(plan.ticket && plan.ticket.id);
});

check("還沒按 Level 1 同意就打字：不開始問資料，再出一次同意卡（裁定補抓）", async function () {
  const plan = await started();
  await A.handle(plan, { type: "message", text: "我是政大資管，想去英國" }, deps());
  assert.strictEqual(plan.profile.consent.consent_level, 0);
  assert.notStrictEqual(plan.state, "PROFILE");
  assert.strictEqual(plan.profile.academic.university, undefined, "沒同意前不收資料");
  const last = plan.transcript[plan.transcript.length - 1];
  assert.ok(last.ui && last.ui.type === "consent" && last.ui.level === 1);
  await A.handle(plan, { type: "field", path: "finance.budget_cap_twd", value: 2600000 }, deps());
  assert.strictEqual(plan.profile.finance.budget_cap_twd, undefined);
});

check("拒絕 Level 1 後打字要改條件，也不會開始規劃", async function () {
  const plan = await started("refuse");
  await A.handle(plan, { type: "message", text: "預算改成 300 萬" }, deps());
  assert.strictEqual(plan.profile.finance.budget_cap_twd, undefined);
  assert.ok(!plan.results.B, "沒有派工給 B");
});

check("「不用轉真人」不會被當成要轉真人", async function () {
  const plan = await started("grant_form");
  await A.handle(plan, { type: "message", text: "不用轉真人，國立政治大學" }, deps());
  assert.strictEqual(plan.state, "PROFILE");
});

check("審查要求補授權時按「同意」，不會悄悄關掉原本同意的 AI", async function () {
  const plan = await started("grant_ai");
  assert.strictEqual(plan.use_model, true);
  await A.handle(plan, { type: "consent", level: 1, choice: "grant" }, deps());
  assert.strictEqual(plan.use_model, true);
  assert.strictEqual(plan.profile.consent.uses_offshore_model, true);
});

// ---------- 伺服器 ----------

function request(port, opts, body) {
  return new Promise(function (resolve, reject) {
    const req = http.request(Object.assign({ host: "127.0.0.1", port: port }, opts), function (res) {
      const chunks = [];
      res.on("data", function (c) { chunks.push(c); });
      res.on("end", function () { resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }); });
    });
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

check("伺服器：怪網址、空內容、跨站請求不會讓它當掉，也不回內部錯誤訊息", async function () {
  const S = require("../server/index.js");
  await new Promise(function (r) { S.server.listen(0, "127.0.0.1", r); });
  const port = S.server.address().port;
  try {
    let r = await request(port, { method: "GET", path: "/%E0%A4%A" });
    assert.strictEqual(r.status, 404);
    r = await request(port, { method: "GET", path: "/api/health" });
    assert.strictEqual(r.status, 200, "怪網址之後伺服器還活著");
    r = await request(port, { method: "POST", path: "/api/turn", headers: { "Content-Type": "application/json" } }, "null");
    assert.strictEqual(r.status, 400);
    r = await request(port, { method: "POST", path: "/api/session", headers: { "Content-Type": "text/plain" } }, "{}");
    assert.strictEqual(r.status, 415, "只收 application/json，擋掉跨站表單");
    r = await request(port, { method: "POST", path: "/api/session", headers: { "Content-Type": "application/json", Origin: "https://evil.example" } }, "{}");
    assert.strictEqual(r.status, 403, "別的網站不能開規劃");
    r = await request(port, { method: "POST", path: "/api/session", headers: { "Content-Type": "application/json", Host: "evil.example:8090" } }, "{}");
    assert.strictEqual(r.status, 403, "Host 不是本機要擋（DNS rebinding）");
    r = await request(port, { method: "POST", path: "/api/session", headers: { "Content-Type": "application/json" } }, "{}");
    assert.strictEqual(r.status, 200);
    const id = JSON.parse(r.body).plan.plan_id;
    assert.ok(/^p-[0-9a-f]{32}$/.test(id), "規劃編號要夠長、猜不到：" + id);
    assert.strictEqual(r.headers["x-frame-options"], "DENY");
    // 找方案：沒有規劃、還沒填資金都不給；填了資金才一行一筆送出每一步，最後一行是方案
    const json = { "Content-Type": "application/json" }, call = function (path, body) { return request(port, { method: "POST", path: path, headers: json }, JSON.stringify(Object.assign({ plan_id: id }, body))); };
    assert.strictEqual((await call("/api/crew", { plan_id: "p-none" })).status, 404);
    assert.strictEqual((await call("/api/crew", { program_id: "exe-msc-ads" })).status, 409);
    assert.strictEqual((await call("/api/listen", { text: "政大資管" })).status, 409, "同意之前不聽"); assert.strictEqual((await call("/api/listen", { text: " " })).status, 400);
    for (const input of [{ type: "consent", level: 1, choice: "grant_form" }, { type: "background", university: "國立政治大學", department: "資管系", grade: { scale: "100", number: 82 }, field_tags: ["data science"] }, { type: "funds", own: 300000, support: 1000000, budget: null }]) await call("/api/turn", { input: input });
    r = await call("/api/crew", { program_id: "exe-msc-ads", wish: "x".repeat(500) });
    const lines = r.body.trim().split("\n").map(function (x) { return JSON.parse(x); }), last = lines[lines.length - 1].done;
    assert.ok(/ndjson/.test(r.headers["content-type"]) && last && last.proposals.length, r.body.slice(0, 200));
    assert.deepStrictEqual(lines.slice(0, -1).map(function (x) { return x.step; }), last.steps, "即時送的步驟就是實際做過的步驟");
    r = await request(port, { method: "GET", path: "/advisor.html" });
    assert.strictEqual(r.headers["x-frame-options"], "DENY");
    assert.ok(/frame-ancestors 'none'/.test(r.headers["content-security-policy"] || ""));
  } finally {
    await new Promise(function (r) { S.server.close(r); });
  }
});

Promise.all(pending).then(function () {
  if (failed) { console.log(failed + " 項失敗"); process.exit(1); }
});
