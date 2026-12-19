/** 2026-12-19 補上的功能：上傳文件、部分失敗、快速調整、假設試算、記住與刪除、寫信、行事曆、官網檢查。不呼叫外部服務。 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
process.env.PLAN_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "shiba-plans-"));
const A = require("../system/a/agent.js");
const Doc = require("../system/a/document.js");
const BEngine = require("../system/b/engine.js");
const Store = require("../server/store.js");
const Tools = require("../advisor/tools.js");
const Check = require("../data/tools/check-official.js");

const data = BEngine.loadData(), TODAY = "2026-12-19";
let failed = 0, queue = Promise.resolve();
function check(name, fn) {
  queue = queue.then(fn).then(function () { console.log("PASS  " + name); }, function (err) { failed += 1; console.log("FAIL  " + name + "\n      " + String(err && err.stack || err).split("\n").slice(0, 4).join("\n      ")); });
}
async function quiet(fn) { const real = console.error; console.error = function () {}; try { return await fn(); } finally { console.error = real; } }
/** 假模型：讀文件時回 doc，其他照最小可用的回答。 */
function model(doc) {
  const m = { model: "fake", seen: [] };
  m.json = async function (q) { m.seen.push(q); return /抄成欄位/.test(q.system) ? doc : /法遵/.test(q.system) ? { issues: [] } : { reasons: [], facts: [], skipped: [], unclear: [] }; };
  m.text = async function () { return "整理好了。"; };
  return m;
}
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]).toString("base64");
const fact = function (key, value, quote) { return { key: key, value: String(value), quote: quote || String(value) }; };
const doc = function (kind, facts, more) { return Object.assign({ kind: kind, facts: facts, courses: [], school_name: "", program_name: "" }, more || {}); };
const TAPS = { "academic.grade": { scale: "100", number: 82 }, "academic.language_test": "none", "goal.countries": "UK", "goal.field_tags": ["data science"], "goal.intake": "2027-09", "finance.budget_cap_twd": 2600000, "finance.own_funds_twd": 300000, "finance.family_support_twd": 1000000, "finance.family_income_band": "<=114萬", "finance.expected_monthly_income_twd": 50000 };
async function begin(d) { const plan = A.createPlan(); await A.handle(plan, { type: "start" }, d); await A.handle(plan, { type: "consent", level: 1, choice: d.model ? "grant_ai" : "grant_form" }, d); return plan; }
async function walk(plan, d, level2) {
  for (let i = 0; i < 25 && ["PRESENT", "HUMAN"].indexOf(plan.state) === -1; i++) {
    if (plan.state === "CONSENT") { await A.handle(plan, { type: "consent", level: 2, choice: level2 || "grant" }, d); continue; }
    const p = plan.asked[0];
    if (p === "academic.university") { plan.profile.academic.university = "國立政治大學"; plan.profile.academic.department = "資訊管理學系"; plan.profile.academic.background_tags = ["information management"]; await A.handle(plan, { type: "message", text: "政大資管" }, d); } else await A.handle(plan, { type: "choice", path: p, value: TAPS[p] }, d);
  }
  return plan;
}
const school = function (r, id) { return r.finance.schools.find(function (s) { return s.school_id === id; }); };
const OFFER = doc("school", [fact("tuition_gbp", 30100), fact("deposit_gbp", 2000), fact("deposit_deadline", "2027-04-30"), fact("accept_deadline", "2027-03-31"), fact("scholarship_gbp", 5000), fact("scholarship_name", "Taiwan Scholarship"), fact("no_insurance_needed", "yes", "does not require students to purchase any additional insurance")], { school_name: "University of Exeter", program_name: "MSc Advanced Data Science" });

// ---------- 上傳文件 ----------
check("成績單：總平均沒寫時由程式照學分算；專業科目平均也由程式算", function () {
  const c = [["微積分", 3, 78, true], ["程式設計", 3, 88, true], ["統計學", 3, 84, true], ["國文", 2, 80, false], ["體育", 0, 60, false], ["管理學", 3, 70, false]].map(function (x) { return { name: x[0], credits: x[1], score: x[2], core: x[3] }; });
  const p = Doc.toProposal(doc("transcript", [fact("university", "國立政治大學")], { courses: c }), null), v = {};
  p.fields.forEach(function (f) { v[f.key] = f.value; });
  assert.strictEqual(v.percentage_avg, 80, "(78+88+84+70)×3+80×2＝1120，÷14＝80；0 學分不算");
  assert.strictEqual(v.core_course_avg, 83.33, "(78+88+84)÷3");
  assert.ok(p.notes.length === 2 && /程式/.test(p.notes[0]));
});

check("文件裡沒有的數字、超出範圍的值、別種文件的欄位都不收；不留姓名學號", function () {
  const p = Doc.toProposal(doc("school", [fact("tuition_gbp", 30100), fact("deposit_gbp", 2500), fact("insurance_gbp", 99999), fact("deposit_deadline", "2027-02-30"), fact("percentage_avg", 90), fact("constructor", 1), fact("no_insurance_needed", "yes", "沒有出現在信裡的句子")]), "Your tuition fee is £30,100. The deposit is £12,500.");
  assert.deepStrictEqual(p.fields.map(function (f) { return f.key; }), ["offer", "tuition_gbp"], "2500 只是 12,500 的一部分，不算有寫");
  assert.ok(!Object.keys(Doc.FIELDS).some(function (k) { return /name$/.test(k) && k !== "scholarship_name" || /id|birth|address/.test(k); }));
  assert.strictEqual(Doc.cleanValue("tuition_gbp", "£30,100"), 30100);
  ["1e5", "NaN", "-3", "三萬", "2,0000", "3,0,1,0,0"].forEach(function (t) { assert.strictEqual(Doc.cleanValue("tuition_gbp", t), null, t); });
});

check("上傳要先同意開始；只收圖片和 PDF；讀完沒確認之前什麼都不會改", async function () {
  const m = model(doc("transcript", [fact("university", "國立政治大學"), fact("department", "資訊管理學系"), fact("percentage_avg", 85)])), d = { today: TODAY, data: data, model: m };
  const fresh = A.createPlan(); await A.handle(fresh, { type: "start" }, d);
  await assert.rejects(A.readDocument(fresh, { data: PNG }, d), A.DocumentError);
  assert.strictEqual(m.seen.length, 0, "沒同意前不能送給 AI");
  const plan = await begin(d);
  await assert.rejects(A.readDocument(plan, { data: Buffer.from("<html>").toString("base64") }, d), A.DocumentError);
  await assert.rejects(A.readDocument(plan, { data: "../../etc/passwd" }, d), A.DocumentError);
  assert.strictEqual(m.seen.length, 0);
  const p = await A.readDocument(plan, { data: PNG }, d);
  assert.deepStrictEqual(plan.profile.academic, {}, "還沒按確認");
  await A.handle(plan, { type: "document", doc_id: "d-wrong", values: { percentage_avg: 99 } }, d);
  assert.deepStrictEqual(plan.profile.academic, {});
  await A.handle(plan, { type: "document", doc_id: p.id, values: { university: "國立政治大學", department: "資訊管理學系", percentage_avg: "84.5", overall: 9, consent_level: 2 } }, d);
  assert.strictEqual(plan.profile.academic.percentage_avg, 84.5, "用學生改過的值");
  assert.deepStrictEqual(plan.profile.academic.background_tags, ["information management"]);
  assert.strictEqual(plan.profile.academic.language_test, undefined);
  assert.strictEqual(plan.profile.consent.consent_level, 1);
  assert.deepStrictEqual(plan.asked, ["academic.language_test"], "學校、科系、成績都不用再問");
  assert.ok(JSON.stringify(plan).indexOf(PNG) === -1, "檔案不留在規劃裡");
});

check("學校的信：確認後學費、獎學金、保險、期限一起更新，算出貸款；金額和人工算的一樣", async function () {
  const d = { today: TODAY, data: data, model: model(OFFER) }, id = "exe-msc-ads";
  const plan = await walk(await begin(d), d);
  const p = await A.readDocument(plan, { data: PNG }, d);
  assert.strictEqual(p.program_id, id);
  const values = {}; p.fields.forEach(function (f) { values[f.key] = f.value; });
  await A.handle(plan, { type: "document", doc_id: p.id, values: values }, d);
  assert.deepStrictEqual(plan.offers, {}, "沒選學校不能用");
  await A.handle(plan, { type: "document", doc_id: p.id, program_id: id, values: values }, d);
  await walk(plan, d);
  const s = school(plan.report, id), c = plan.report.candidates.find(function (x) { return x.program_id === id; });
  assert.strictEqual(s.total_cost_twd, 2058871);
  assert.strictEqual(s.gap_twd, 552871, "2,058,871 − 1,300,000 − 5,000×41.2");
  assert.ok(s.conditional && s.loans.length);
  assert.strictEqual(s.scenarios.find(function (x) { return x.id === "scholarship_lost"; }).gap_twd, 758871);
  assert.deepStrictEqual(c.timeline.filter(function (t) { return t.own; }).map(function (t) { return t.date; }), ["2027-03-31", "2027-04-30"]);
  assert.strictEqual(plan.report.picks[0], id, "拿到信的排第一");
  assert.strictEqual(data.programs.find(function (x) { return x.program_id === id; }).tuition.status, "verified", "共用的資料表不能被改到");
  assert.strictEqual(plan.review.review_status, "PASS");
});

check("信上的學費讓這所超出預算：不會從清單消失，會寫超出多少", async function () {
  const d = { today: TODAY, data: data, model: model(doc("school", [fact("tuition_gbp", 60000)], { school_name: "University of Exeter", program_name: "MSc Advanced Data Science" })) };
  const plan = await walk(await begin(d), d), p = await A.readDocument(plan, { data: PNG }, d);
  await A.handle(plan, { type: "document", doc_id: p.id, program_id: p.program_id, values: { tuition_gbp: 60000 } }, d);
  const c = plan.report.candidates.find(function (x) { return x.program_id === "exe-msc-ads"; });
  assert.ok(c && c.budget.status === "over" && /超出預算/.test(c.notes.join()));
});

check("只看學校時先給了保險金額，之後同意算錢：直接有貸款試算，不多問家裡收入", async function () {
  const d = { today: TODAY, data: data, model: model(OFFER) }, id = "exe-msc-ads", plan = await walk(await begin(d), d, "refuse");
  const p = await A.readDocument(plan, { data: PNG }, d);
  await A.handle(plan, { type: "document", doc_id: p.id, program_id: id, values: { insurance_gbp: 0 } }, d);
  assert.ok(plan.state === "PRESENT" && plan.report.public_only);
  await A.handle(plan, { type: "consent", level: 2, choice: "grant" }, d);
  const asked = [];
  while (plan.state === "PROFILE") { asked.push(plan.asked[0]); await A.handle(plan, { type: "choice", path: plan.asked[0], value: TAPS[plan.asked[0]] }, d); }
  assert.deepStrictEqual(asked, ["finance.own_funds_twd", "finance.family_support_twd"]);
  assert.ok(school(plan.report, id).loans.length);
});

// ---------- 某一隻出錯 ----------
check("松鼠失敗一次會自己再試；試 3 次都不行就標出來，其他照常，按重試能補回", async function () {
  const C = require("../system/c/agent.js"), real = C.run, d = { today: TODAY, data: data };
  let n = 0;
  C.run = function () { n += 1; return n === 1 ? Promise.reject(new Error("壞一次")) : real.apply(C, arguments); };
  let plan;
  try { plan = await quiet(async function () { return walk(await begin(d), d); }); } finally { C.run = real; }
  assert.deepStrictEqual(plan.report.unavailable, []);
  assert.ok(plan.report.finance.schools.length);
  C.run = function () { return Promise.reject(new Error("一直壞")); };
  try { await quiet(function () { return A.handle(plan, { type: "adjust", path: "city", value: "no_london" }, d); }); } finally { C.run = real; }
  assert.strictEqual(plan.state, "PRESENT");
  assert.deepStrictEqual(plan.report.unavailable, ["C"]);
  assert.strictEqual(plan.report.finance, null, "不能拿上一版的金額混進來");
  assert.ok(!plan.report.public_only && plan.report.products && plan.report.candidates.length);
  await A.handle(plan, { type: "retry" }, d);
  assert.deepStrictEqual(plan.report.unavailable, []);
  assert.ok(plan.report.finance.schools.length);
});

// ---------- 快速調整、先看的學校、假設試算 ----------
check("快速調整只收清單上的選項；沒同意算錢不能填信用卡", async function () {
  const d = { today: TODAY, data: data }, plan = await walk(await begin(d), d, "refuse"), before = JSON.stringify(plan.profile);
  for (const x of [["city", "paris"], ["city", "constructor"], ["language", 6.3], ["language", 99], ["cards", 1], ["consent", 2], ["finance.own_funds_twd", 1]]) await A.handle(plan, { type: "adjust", path: x[0], value: x[1] }, d);
  assert.strictEqual(JSON.stringify(plan.profile), before);
});

check("先看的學校：自己放的排前面、最多 5 所、拿掉會補回；重算後還在", async function () {
  const d = { today: TODAY, data: data }, plan = await walk(await begin(d), d), all = plan.report.candidates.map(function (c) { return c.program_id; }), was = plan.report.picks.slice();
  const mine = all.filter(function (id) { return was.indexOf(id) === -1; });
  await A.handle(plan, { type: "pin", program_id: mine[0], on: true }, d);
  assert.deepStrictEqual(plan.report.picks, [mine[0], was[0], was[1]]);
  await A.handle(plan, { type: "pin", program_id: "nope", on: true }, d);
  for (const id of mine.slice(1, 7)) await A.handle(plan, { type: "pin", program_id: id, on: true }, d);
  assert.strictEqual(plan.pins.length, 5);
  await A.handle(plan, { type: "adjust", path: "cards", value: 2 }, d);
  assert.strictEqual(plan.report.picks[0], mine[0]);
  for (const id of plan.pins.slice()) await A.handle(plan, { type: "pin", program_id: id, on: false }, d);
  assert.deepStrictEqual(plan.report.picks, was);
});

check("拉桿停在原點時和正式結果一樣（有沒有填保險都一樣），拉動只試算不改結果", async function () {
  const d = { today: TODAY, data: data }, plan = await walk(await begin(d), d), id = "exe-msc-ads";
  const same = A.whatIf(plan, { program_id: id, living_monthly_gbp: 1203, fx_change_pct: 0 });
  assert.strictEqual(same.gap_twd, school(plan.report, id).reference.gap_twd);
  const up = A.whatIf(plan, { program_id: id, living_monthly_gbp: 1203, fx_change_pct: 10 });
  assert.strictEqual(up.gap_twd, school(plan.report, id).reference.scenarios.find(function (x) { return x.id === "fx_up_10"; }).gap_twd);
  await A.handle(plan, { type: "insurance", program_id: id, amount: 300, source: "學校 2026-12-10 回信" }, d);
  await walk(plan, d);
  assert.strictEqual(A.whatIf(plan, { program_id: id, living_monthly_gbp: 1203, fx_change_pct: 0 }).gap_twd, school(plan.report, id).gap_twd);
});

check("簽證存款：一年學費加最多 9 個月生活費，附台灣的特別說明", function () {
  const p = data.programs.find(function (x) { return x.program_id === "exe-msc-ads"; }), v = BEngine.visaFunds(p, BEngine.estimateCost(p, data), data);
  assert.strictEqual(v.total_gbp, 40927, "30,100＋1,203×9");
  assert.deepStrictEqual([v.living_months, v.hold_days, v.apply_within_days], [9, 28, 31]);
  assert.ok(/台灣/.test(v.taiwan_note) && /gov\.uk/.test(v.source_url));
});

// ---------- 記住與刪除 ----------
check("記住：沒有聊天內容和檔案、只有本人讀得到、讀回來能繼續改；過期就刪", async function () {
  const d = { today: TODAY, data: data }, plan = await walk(await begin(d), d);
  assert.ok(Store.save(plan));
  const file = path.join(Store.DIR, plan.plan_id + ".json"), text = fs.readFileSync(file, "utf8");
  assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
  assert.ok(text.indexOf("transcript") === -1 && text.indexOf("政大資管") === -1, "聊天原文不存");
  const back = Store.load(plan.plan_id, TODAY);
  assert.deepStrictEqual(back.report.picks, plan.report.picks);
  await A.handle(back, { type: "adjust", path: "city", value: "no_london" }, d);
  assert.strictEqual(back.state, "PRESENT");
  assert.strictEqual(Store.load(plan.plan_id, "2099-01-01"), null, "授權到期");
  assert.ok(!fs.existsSync(file), "到期就刪");
  ["../../package", "p-" + "0".repeat(32), "p-../" + "a".repeat(30), null].forEach(function (id) { assert.strictEqual(Store.load(id, TODAY), null); });
  assert.strictEqual(Store.save(A.createPlan()), false, "還沒有結果不能存");
});

check("伺服器：試算範圍、記住、接回、刪除都照規矩；刪除時正在算的也不會又存回去", async function () {
  const S = require("../server/index.js");
  await new Promise(function (r) { S.server.listen(0, "127.0.0.1", r); });
  const port = S.server.address().port;
  const post = function (name, body) { return new Promise(function (ok, no) { const q = http.request({ host: "127.0.0.1", port: port, path: "/api/" + name, method: "POST", headers: { "Content-Type": "application/json" } }, function (res) { let t = ""; res.on("data", function (c) { t += c; }); res.on("end", function () { ok({ status: res.statusCode, body: JSON.parse(t || "{}") }); }); }); q.on("error", no); q.end(JSON.stringify(body)); }); };
  try {
    const d = { today: undefined, data: data }, plan = await walk(await begin(d), d), id = plan.plan_id, entry = { plan: plan, touched: Date.now(), busy: false };
    S.plans.set(id, entry);
    const q = { plan_id: id, program_id: "exe-msc-ads", living_monthly_gbp: 1203, fx_change_pct: 10 };
    assert.strictEqual((await post("whatif", q)).status, 200);
    for (const bad of [{ fx_change_pct: 11 }, { fx_change_pct: 1000 }, { living_monthly_gbp: "1203" }, { program_id: "x" }]) assert.strictEqual((await post("whatif", Object.assign({}, q, bad))).status, 400, JSON.stringify(bad));
    const same = await post("resume", { plan_id: id });
    assert.ok(same.status === 200 && same.body.plan.saved === false, "重新整理：還在記憶體就接得回來，但不算記住");
    S.plans.delete(id);
    assert.strictEqual((await post("resume", { plan_id: id })).status, 404, "清掉後，沒按記住就接不回來");
    S.plans.set(id, entry);
    const loan = await post("loan", { plan_id: id, amount: 500000 });
    assert.ok(loan.status === 200 && loan.body.options[0].monthly > 0);
    for (const a of [5, 505000.5, 50000, 99990000, "500000"]) assert.strictEqual((await post("loan", { plan_id: id, amount: a })).status, 400, String(a));
    assert.strictEqual((await post("save", { plan_id: id })).status, 200);
    S.plans.delete(id);
    const again = await post("resume", { plan_id: id });
    assert.ok(again.status === 200 && again.body.messages[0].ui.type === "report" && again.body.plan.saved);
    await post("turn", { plan_id: id, input: { type: "adjust", path: "cards", value: 2 } });
    assert.ok(/"cards_held":2/.test(fs.readFileSync(path.join(Store.DIR, id + ".json"), "utf8")), "改了會跟著更新");
    S.plans.get(id).busy = true;
    assert.strictEqual((await post("resume", { plan_id: id })).status, 409, "還在算：畫面會等，不會當成不見");
    S.plans.get(id).busy = false;
    const running = post("turn", { plan_id: id, input: { type: "adjust", path: "city", value: "no_london" } });
    assert.strictEqual((await post("forget", { plan_id: id })).status, 200);
    await running;
    assert.ok(!fs.existsSync(path.join(Store.DIR, id + ".json")), "刪掉就是刪掉");
    assert.strictEqual((await post("turn", { plan_id: id, input: { type: "message", text: "嗨" } })).status, 404);
    assert.strictEqual((await post("document", { plan_id: "nope", data: PNG })).status, 404);
    assert.strictEqual((await post("turn", { plan_id: "nope", pad: "x".repeat(40000) }).catch(function () { return { status: 400 }; })).status, 400, "一般請求還是只收 32 KB");
  } finally { await new Promise(function (r) { S.server.close(r); }); }
});

// ---------- 2026-12-19 獨立審查找到的問題 ----------
check("AI 寫的說明一直不合格：改用固定寫法再審一次，照樣有結果；高風險問題仍然擋下", async function () {
  for (const bad of ["quote", "down"]) {
    const m = model({});
    const json = m.json;
    m.json = async function (q) { if (/法遵/.test(q.system)) { if (bad === "down") throw new Error("逾時"); return { issues: [{ source_agent: "A", rule_id: "R-03", quote: "整理", description: "x", suggested_fix: "y" }] }; } return json(q); };
    const d = { today: TODAY, data: data, model: m }, plan = await quiet(async function () { return walk(await begin(d), d); });
    assert.strictEqual(plan.state, "PRESENT", bad);
    assert.strictEqual(plan.review.review_status, "PASS");
    assert.ok(plan.trace.some(function (t) { return t.step === "fixed_text"; }));
    assert.ok(!/整理好了/.test(JSON.stringify(plan.report)), "沒過審的字不能留在結果裡");
  }
  const E = require("../system/e/agent.js"), real = E.review, d = { today: TODAY, data: data };
  E.review = async function () { return { review_status: "BLOCK", issues: [{ source_agent: "D", rule_id: "R-07", severity: "高", description: "x" }], audit_log_id: "a", required_disclosures: [], retry_count: 0 }; };
  let plan;
  try { plan = await quiet(async function () { return walk(await begin(d), d); }); } finally { E.review = real; }
  assert.strictEqual(plan.state, "HUMAN");
  assert.strictEqual(plan.transcript[plan.transcript.length - 1].ui.type, "blocked");
  await A.handle(plan, { type: "retry" }, d);
  assert.strictEqual(plan.state, "PRESENT", "答案都在，重試就好");
});

check("改讀別的領域：拿到信的學校和期限還在；不要這封信就回到官網的數字", async function () {
  const d = { today: TODAY, data: data, model: model(OFFER) }, id = "exe-msc-ads", plan = await walk(await begin(d), d), before = school(plan.report, id).reference.gap_twd;
  const p = await A.readDocument(plan, { data: PNG }, d), v = {}; p.fields.forEach(function (f) { v[f.key] = f.value; });
  await A.handle(plan, { type: "document", doc_id: p.id, program_id: id, values: v }, d);
  assert.strictEqual(plan.state, "PRESENT", "先看到更新後的結果，不突然問家裡收入");
  assert.ok(school(plan.report, id).loans.length);
  const find = function () { return plan.report.candidates.find(function (c) { return c.program_id === id; }); };
  plan.use_model = false;
  await A.handle(plan, { type: "message", text: "想改讀商業分析" }, d);
  assert.deepStrictEqual(plan.profile.goal.field_tags, ["business analytics"]);
  assert.ok(find() && find().timeline.some(function (t) { return t.own && t.date === "2027-04-30"; }));
  await A.handle(plan, { type: "message", text: "想讀資料科學" }, d);
  await A.handle(plan, { type: "drop_letter", program_id: id }, d);
  assert.ok(!find().offer && plan.insurance[id] === undefined);
  assert.strictEqual(school(plan.report, id).reference.gap_twd, before);
});

check("確認畫面：多打一個零、分數不合理會說清楚；伺服器也不收", async function () {
  const key = function (v) { return Doc.problems(v).map(function (p) { return p.key; }); };
  assert.deepStrictEqual(key({ tuition_gbp: "30,100", deposit_gbp: "2000", scholarship_gbp: "5000" }), []);
  assert.deepStrictEqual(key({ tuition_gbp: "5000", deposit_gbp: "50000", scholarship_gbp: "100000" }), ["scholarship_gbp", "deposit_gbp"]);
  assert.deepStrictEqual(key({ test_type: "IELTS", overall: "65" }), ["overall"]);
  assert.deepStrictEqual(key({ test_type: "TOEFL", overall: "7.5" }), ["overall"]);
  assert.deepStrictEqual(key({ test_type: "TOEFL", overall: "4.5" }), []);
  assert.deepStrictEqual(key({ percentage_avg: "10", accept_deadline: "3/31" }), ["percentage_avg", "accept_deadline"]);
});

check("貼上的信：日期、條件的引文要真的在信裡", function () {
  const p = Doc.toProposal(doc("school", [fact("accept_deadline", "2027-03-31", "accept by 31 March 2027"), fact("deposit_deadline", "2030-01-01", "2030-01-01"), fact("conditions", "把護照寄到別的地方", "Send your passport"), fact("conditions", "要補雅思 6.5", "IELTS 6.5 overall")]), "Please accept by 31 March 2027. You need IELTS 6.5 overall.");
  const v = {}; p.fields.forEach(function (f) { v[f.key] = f.value; });
  assert.deepStrictEqual(v, { offer: "none", accept_deadline: "2027-03-31", conditions: "要補雅思 6.5" });
});

check("換一份成績單、學校不同又沒寫科系：不沿用舊科系，會再問", async function () {
  const d = { today: TODAY, data: data, model: model(doc("transcript", [fact("university", "國立臺灣大學"), fact("percentage_avg", 84)])) }, plan = await walk(await begin(d), d);
  const p = await A.readDocument(plan, { data: PNG }, d);
  await A.handle(plan, { type: "document", doc_id: p.id, values: { university: "國立臺灣大學", percentage_avg: 84 } }, d);
  assert.deepStrictEqual([plan.state, plan.asked[0], plan.profile.academic.department], ["PROFILE", "academic.department", undefined]);
});

check("借多少由學生選：和松鼠的貸款同一個算法；保險還不知道時，假設試算不給建議貸款", async function () {
  const d = { today: TODAY, data: data }, plan = await walk(await begin(d), d), id = "exe-msc-ads", P = require("../modules/c/pipeline.js");
  assert.strictEqual(A.whatIf(plan, { program_id: id }).loan_amount, undefined);
  await A.handle(plan, { type: "loan_questions" }, d);
  assert.deepStrictEqual(plan.asked, ["finance.family_income_band"]);
  await walk(plan, d);
  await A.handle(plan, { type: "insurance", program_id: id, amount: 300, source: "學校 2026-12-10 回信" }, d);
  await walk(plan, d);
  const s = school(plan.report, id), mine = A.loanExample(plan, s.loan_amount);
  assert.deepStrictEqual(mine.options.map(function (o) { return [o.id, o.monthly, o.student_grace_monthly]; }), s.loans.map(function (o) { return [o.loan_id, o.monthly, o.student_grace_monthly]; }));
  assert.ok(P);
});

// ---------- 裁定退回的項目 ----------
check("拆單提醒：叫人不要拆的是正確提醒，教人拆的才擋；只有文字有問題時換固定寫法，照樣有結果", async function () {
  const E = require("../system/e/agent.js"), ctx = function (t) { return E.checkRules({ consent: { consent_level: 2, consent_expires_at: "2099-01-01" }, today: TODAY, envelopes: { D: { payload: { schools: [], reminders: ["詐騙"] } } }, texts: { D: t } }).issues.some(function (i) { return i.rule_id === "R-07"; }); };
  ["要申報，不可拆單", "請勿為了避開申報而拆單", "不要拆單", "不得拆單", "不能為了不填申報書而拆成幾筆", "避免拆單"].forEach(function (t) { assert.ok(!ctx(t), t); });
  ["可以拆單比較快", "建議拆成幾筆匯", "不想申報的話，拆單就好", "為了避免申報可以拆單", "不用擔心，分批匯款就不用申報"].forEach(function (t) { assert.ok(ctx(t), t); });
  const m = model({}), d = { today: TODAY, data: data, model: m };
  m.text = async function (q) { return /你是 D/.test(q.system) ? "學費可以拆單匯出。" : "整理好了。"; };
  const plan = await quiet(async function () { return walk(await begin(d), d); });
  assert.strictEqual(plan.state, "PRESENT");
  assert.ok(!/可以拆單/.test(JSON.stringify(plan.report)));
});

check("要先讀語言班的學校寄來錄取信：放進先看的第一所，期限跟著出現，並標明語言班", async function () {
  const d = { today: TODAY, data: data, model: model(doc("school", [fact("accept_deadline", "2027-03-31"), fact("deposit_deadline", "2027-04-30")], { offer: "conditional", school_name: "University of Manchester", program_name: "MSc Data Science and Artificial Intelligence Business and Management" })) };
  const plan = await walk(await begin(d), d);
  await A.handle(plan, { type: "adjust", path: "language", value: 6 }, d);
  const id = "man-msc-dsai-bm";
  assert.ok(plan.report.presessional.some(function (c) { return c.program_id === id; }));
  const p = await A.readDocument(plan, { data: PNG }, d), v = {}; p.fields.forEach(function (f) { v[f.key] = f.value; });
  await A.handle(plan, { type: "document", doc_id: p.id, program_id: id, values: v }, d);
  const c = plan.report.candidates.find(function (x) { return x.program_id === id; });
  assert.ok(c && c.language_class && plan.report.picks[0] === id);
  assert.deepStrictEqual(c.timeline.filter(function (t) { return t.own; }).map(function (t) { return t.date; }), ["2027-03-31", "2027-04-30"]);
});

check("記住過兩份再刪：兩個編號都找得到，檔案都不見；正在算的時候接回要等，不是找不到", async function () {
  const d = { today: undefined, data: data }, a = await walk(await begin(d), d), b = await walk(await begin(d), d);
  Store.save(a); Store.save(b);
  let raw = Tools.savedIds("", a.plan_id).join(","); // 舊版只存一個編號的格式也相容
  raw = Tools.savedIds(raw, b.plan_id).join(",");
  assert.deepStrictEqual(Tools.savedIds(raw), [a.plan_id, b.plan_id]);
  assert.deepStrictEqual(Tools.savedIds(raw, a.plan_id), [b.plan_id, a.plan_id], "再記一次只換到最後，不重複");
  assert.deepStrictEqual(Tools.savedIds("x,<b>,p-1"), []);
  Tools.savedIds(raw).forEach(Store.remove);
  [a, b].forEach(function (p) { assert.ok(!fs.existsSync(path.join(Store.DIR, p.plan_id + ".json"))); });
});

check("金額有沒有變要一所一所比；獎學金怎麼湊，各列相減都等於還差", function () {
  assert.deepStrictEqual(Tools.changed({ a: 758871, b: 820000 }, { a: 784000, b: 820000, c: 1 }), ["a"]);
  for (let gbp = 1000; gbp <= 12000; gbp += 250) {
    const total = 2058871, have = 1300000, award = Math.round(gbp * 41.2), w = Tools.inWan(total, total - have - award, award, have);
    assert.strictEqual(w.total - w.award - w.have, w.gap, gbp);
    assert.ok(Math.abs(w.award - award / 10000) <= 1.5);
  }
  const n = Tools.inWan(2058871, 758871, 0, 1300000);
  assert.deepStrictEqual(n, { total: 206, award: 0, have: 130, gap: 76 });
});

check("問小柴時給 AI 的摘要：已經問到保險的學校寫明問到了，金額和松鼠同一個", async function () {
  const d = { today: TODAY, data: data, model: model(OFFER) }, id = "exe-msc-ads", plan = await walk(await begin(d), d);
  const p = await A.readDocument(plan, { data: PNG }, d), v = {}; p.fields.forEach(function (f) { v[f.key] = f.value; });
  await A.handle(plan, { type: "document", doc_id: p.id, program_id: id, values: v }, d);
  let seen, one;
  d.model.json = async function (q) { return /意圖/.test(q.system) ? { intent: "question", question: "還差多少", insurance: {} } : { issues: [] }; };
  d.model.loop = async function (q) { seen = await q.run("get_report", { section: "all" }); one = await q.run("get_report", { section: "candidates", program_id: id }); return { text: "看結果頁。", calls: [] }; };
  await A.handle(plan, { type: "message", text: "還差多少" }, d);
  assert.strictEqual(seen.picks[0].program_id, id);
  assert.ok(/已經問到/.test(seen.picks[0].insurance) && /還沒問到/.test(seen.picks[1].insurance));
  assert.strictEqual(seen.picks[0].gap_twd, school(plan.report, id).gap_twd);
  assert.ok(/已經問到/.test(one.money.insurance) && !/強制保險待確認/.test(JSON.stringify(one)), "查單一學校也是同一個說法");
});

// ---------- 先給結果、邊看邊補（2026-12-19 定案的流程） ----------
const BG = { type: "background", university: "國立政治大學", department: "資訊管理學系", grade: { scale: "100", number: 82 }, field_tags: ["data science"] };
async function quick(d, more) { const plan = await begin(d); await A.handle(plan, Object.assign({}, BG, more || {}), d); return plan; }

check("首頁四項送出就有結果，不等 AI、不問其他題；資金還沒填就只有總費用", async function () {
  const m = model({}), d = { today: TODAY, data: data, model: m }, plan = await quick(d);
  assert.strictEqual(plan.state, "PRESENT");
  assert.strictEqual(m.seen.length, 0, "算數字和出結果都不用呼叫 AI");
  assert.ok(plan.report.public_only && plan.report.funds === null && plan.report.candidates.length > 10);
  assert.strictEqual(plan.report.candidates.find(function (c) { return c.program_id === "exe-msc-ads"; }).budget.estimate_twd, 2058871, "和填資金後是同一個總額");
  assert.ok(plan.review.review_status === "PASS" && plan.review.audit_log_id, "先給的結果也要過審");
});

check("首頁資料不合規定：說明哪裡要改，不動規劃；沒同意前不收", async function () {
  const d = { today: TODAY, data: data }, plan = await begin(d), before = JSON.stringify(plan.profile);
  for (const bad of [{ university: "" }, { department: 5 }, { grade: { scale: "100", number: 820 } }, { grade: { scale: "4.3", number: 4.4 } }, { grade: { scale: "9", number: 3 } }, { field_tags: [] }, { field_tags: ["law"] }, { field_tags: "data science" }, { docs: [{ doc_id: "d-x", values: {} }] }]) {
    const out = await A.handle(plan, Object.assign({}, BG, bad), d);
    assert.strictEqual(out[out.length - 1].ui.type, "form_error", JSON.stringify(bad));
    assert.strictEqual(JSON.stringify(plan.profile), before, JSON.stringify(bad));
  }
  const fresh = A.createPlan(); await A.handle(fresh, { type: "start" }, d); await A.handle(fresh, BG, d);
  assert.deepStrictEqual(fresh.profile.academic, {});
});

check("資金在結果頁補：補了就算缺口與付款方式；亂填不收；再改只重算錢", async function () {
  const d = { today: TODAY, data: data }, plan = await quick(d), id = "exe-msc-ads";
  for (const bad of [{ own: -1, family: 0, budget: null }, { own: "300000", family: 0, budget: null }, { own: 1, family: 0, budget: 0 }, { own: 1.5, family: 0, budget: null }, {}]) await A.handle(plan, Object.assign({ type: "funds" }, bad), d);
  assert.strictEqual(plan.profile.consent.consent_level, 1, "沒有有效金額就不算同意");
  await A.handle(plan, { type: "funds", own: 300000, family: 1000000, budget: null }, d);
  assert.strictEqual(plan.state, "PRESENT");
  assert.strictEqual(plan.profile.consent.consent_level, 2);
  assert.strictEqual(school(plan.report, id).reference.gap_twd, 758871);
  assert.ok(plan.report.products);
  plan.trace.length = 0;
  await A.handle(plan, { type: "funds", own: 500000, family: 1000000, budget: null }, d);
  assert.strictEqual(school(plan.report, id).reference.gap_twd, 558871);
  assert.ok(plan.trace.every(function (t) { return t.step !== "dispatch" || t.detail !== "B"; }), "資金不影響選校，不重新選校");
});

check("篩選一次套用入學、預算、地區；語言可填雅思、托福或清除", async function () {
  const d = { today: TODAY, data: data }, plan = await quick(d), all = plan.report.candidates.length;
  await A.handle(plan, { type: "adjust", path: "filters", value: { intake: "2028-09", budget: 2200000, city: "no_london" } }, d);
  assert.deepStrictEqual([plan.report.intake, plan.report.budget_twd], ["2028-09", 2200000]);
  assert.ok(plan.report.candidates.length < all && plan.report.candidates.every(function (c) { return !c.in_london; }));
  for (const bad of [{ intake: "2030-01", budget: null, city: "any" }, { intake: "2027-09", budget: -5, city: "any" }, { intake: "2027-09", budget: null, city: "mars" }, null]) await A.handle(plan, { type: "adjust", path: "filters", value: bad }, d);
  assert.deepStrictEqual([plan.report.intake, plan.report.budget_twd], ["2028-09", 2200000]);
  await A.handle(plan, { type: "adjust", path: "filters", value: { intake: "2027-09", budget: null, city: "any" } }, d);
  assert.strictEqual(plan.report.candidates.length, all);
  await A.handle(plan, { type: "adjust", path: "language", value: { toefl: 95 } }, d);
  assert.strictEqual(plan.profile.academic.language_test.type, "TOEFL");
  await A.handle(plan, { type: "adjust", path: "language", value: "none" }, d);
  assert.strictEqual(plan.profile.academic.language_test, undefined);
  assert.strictEqual(plan.state, "PRESENT");
});

check("一開始就上傳錄取通知和成績單：結果直接包含已錄取的學校、期限與專業科目平均", async function () {
  const courses = [["統計", 3, 90], ["程式", 3, 88], ["資料結構", 3, 86]].map(function (x) { return { name: x[0], credits: x[1], score: x[2], core: true }; });
  const docs = [Object.assign(doc("transcript", [fact("university", "國立政治大學"), fact("department", "資訊管理學系"), fact("percentage_avg", 82)]), { courses: courses }), OFFER];
  const m = model(null), d = { today: TODAY, data: data, model: m }, plan = await begin(d);
  m.json = async function (q) { return docs.shift(); };
  const a = await A.readDocument(plan, { data: PNG }, d), b = await A.readDocument(plan, { data: PNG }, d), vals = function (p) { const v = {}; p.fields.forEach(function (f) { v[f.key] = f.value; }); return v; };
  assert.ok(b.programs.length > 40 && b.program_id === "exe-msc-ads");
  await A.handle(plan, Object.assign({}, BG, { docs: [{ doc_id: a.id, values: vals(a) }, { doc_id: b.id, program_id: b.program_id, values: vals(b) }] }), d);
  assert.strictEqual(plan.state, "PRESENT");
  assert.strictEqual(plan.report.picks[0], "exe-msc-ads");
  assert.strictEqual(plan.profile.academic.core_course_avg, 88);
  assert.deepStrictEqual(Object.keys(plan.proposals), []);
  const k = A.knownAbout(plan);
  assert.ok(k.docs.transcript && k.docs.letters[0].school === "艾希特大學" && k.number === 82);
  await A.handle(plan, { type: "funds", own: 300000, family: 1000000, budget: null }, d);
  assert.strictEqual(school(plan.report, "exe-msc-ads").gap_twd, 552871);
});

check("AI 說明在背景補：寫好過審才換上；這段時間改了條件就作廢；沒過審保留固定寫法", async function () {
  const m = model({}), d = { today: TODAY, data: data, model: m }, plan = await quick(d), id = plan.report.picks[0];
  const find = function (r) { return r.candidates.find(function (c) { return c.program_id === id; }); };
  m.json = async function (q) { return /法遵/.test(q.system) ? { issues: [] } : { reasons: [{ program_id: id, reason: "平均 82 分高於門檻 70 分。" }] }; };
  const ok = await A.writeNotes(plan, d);
  assert.ok(ok && find(ok.report).reason === "平均 82 分高於門檻 70 分。" && find(plan.report).reason_by === "model");
  assert.strictEqual(await A.writeNotes(plan, d), null, "寫過就不重寫");
  await A.handle(plan, { type: "funds", own: 0, family: 0, budget: null }, d);
  const slow = A.writeNotes(plan, d);
  await A.handle(plan, { type: "adjust", path: "city", value: "no_london" }, d);
  assert.strictEqual(await slow, null, "條件已經改了，舊說明不能蓋上來");
  m.json = async function (q) { return /法遵/.test(q.system) ? { issues: [{ source_agent: "A", rule_id: "R-03", quote: "整理", description: "x", suggested_fix: "y" }] } : { reasons: [] }; };
  const before = plan.report.narrative;
  assert.strictEqual(await A.writeNotes(plan, d), null);
  assert.strictEqual(plan.report.narrative, before);
});

// ---------- 兩位審查者找到的問題（2026-12-19 流程改版） ----------
check("只填 GPA：標成尚未分級並說明原因；補上百分制平均就能分級，GPA 門檻的學校照樣用 GPA 比", async function () {
  const d = { today: TODAY, data: data }, plan = await quick(d, { grade: { scale: "4.0", number: 3.6 } });
  assert.strictEqual(plan.report.has_percentage, false);
  const exe = function () { return plan.report.candidates.find(function (c) { return c.program_id === "exe-msc-ads"; }); };
  assert.ok(exe().tier === "pending" && exe().grade.status === "need_percentage" && /補上百分制平均/.test(exe().reason));
  await A.handle(plan, Object.assign({}, BG, { grade: { scale: "4.0", number: 3.6, percentage: 82 } }), d);
  assert.strictEqual(exe().tier, "safety");
  const man = plan.report.candidates.find(function (c) { return c.school_id === "manchester"; });
  assert.strictEqual(man.grade.status, "gpa_min_met");
  const k = A.knownAbout(plan);
  assert.deepStrictEqual([k.scale, k.number, k.percentage], ["4.0", 3.6, 82]);
  const bad = await A.handle(plan, Object.assign({}, BG, { grade: { scale: "4.0", number: 3.6, percentage: 3.9 } }), d);
  assert.strictEqual(bad[bad.length - 1].ui.type, "form_error");
});

check("雅思偏低：查不到門檻的課程要標出來、不優先推薦；算得出考到幾分可多幾個課程", async function () {
  const d = { today: TODAY, data: data }, plan = await quick(d, { grade: { scale: "100", number: 75 } }), all = plan.report.candidates.length;
  assert.ok(plan.report.candidates.every(function (c) { return !c.language_unknown; }), "還沒填語言就不用標");
  await A.handle(plan, { type: "adjust", path: "language", value: 5.5 }, d);
  const left = plan.report.candidates;
  assert.ok(left.length && left.every(function (c) { return c.language_unknown && c.ielts_required === null; }));
  const top = plan.report.language_unlock[plan.report.language_unlock.length - 1];
  assert.ok(top.count + left.length >= all, "加上未達標的，應該不少於原本的 " + all);
  await A.handle(plan, { type: "adjust", path: "language", value: 6.5 }, d);
  const first = plan.report.candidates.find(function (c) { return c.program_id === plan.report.picks[0]; });
  assert.strictEqual(first.language_unknown, false);
});

check("本科系不優先推薦轉換課程；非本科系照常", async function () {
  const d = { today: TODAY, data: data }, plan = await quick(d, { department: "統計學系" });
  plan.report.picks.forEach(function (id) { assert.ok(!plan.report.candidates.find(function (c) { return c.program_id === id; }).conversion, id); });
  const arts = await quick(d, { department: "中國文學系", grade: { scale: "100", number: 85 } });
  assert.ok(arts.report.candidates.some(function (c) { return c.conversion; }));
});

check("預算用扣掉已確定獎學金後的金額比；總費用不變", async function () {
  const d = { today: TODAY, data: data, model: model(OFFER) }, plan = await quick(d);
  const p = await A.readDocument(plan, { data: PNG }, d), v = {}; p.fields.forEach(function (f) { v[f.key] = f.value; });
  await A.handle(plan, { type: "document", docs: [{ doc_id: p.id, program_id: "exe-msc-ads", values: v }] }, d);
  await A.handle(plan, { type: "adjust", path: "filters", value: { intake: "2027-09", budget: 2000000, city: "any" } }, d);
  const c = plan.report.candidates.find(function (x) { return x.program_id === "exe-msc-ads"; });
  assert.deepStrictEqual([c.budget.status, c.budget.estimate_twd], ["within", 2058871], "2,058,871−206,000＝1,852,871");
});

check("只有錄取通知也能看費用；補資金、之後再補背景都接得上", async function () {
  const d = { today: TODAY, data: data, model: model(OFFER) }, plan = await begin(d), p = await A.readDocument(plan, { data: PNG }, d), v = {};
  p.fields.forEach(function (f) { v[f.key] = f.value; });
  await A.handle(plan, { type: "background", docs: [{ doc_id: p.id, program_id: "exe-msc-ads", values: v }] }, d);
  assert.strictEqual(plan.state, "PRESENT");
  assert.deepStrictEqual(plan.report.candidates.map(function (c) { return c.program_id; }), ["exe-msc-ads"]);
  assert.ok(plan.report.only_letters);
  await A.handle(plan, { type: "funds", own: 300000, family: 1000000, budget: null }, d);
  assert.strictEqual(school(plan.report, "exe-msc-ads").gap_twd, 552871);
  await A.handle(plan, { type: "loan_questions" }, d);
  assert.deepStrictEqual(plan.asked, ["finance.family_income_band"]);
  await A.handle(plan, { type: "choice", path: "finance.family_income_band", value: "<=114萬" }, d);
  await A.handle(plan, { type: "choice", path: "finance.expected_monthly_income_twd", value: "unknown" }, d);
  assert.strictEqual(plan.state, "PRESENT");
  await A.handle(plan, BG, d);
  assert.ok(!plan.report.only_letters && plan.report.candidates.length > 10 && plan.report.picks[0] === "exe-msc-ads");
  assert.strictEqual(plan.profile.consent.consent_level, 2, "補背景不會把資金的同意弄丟");
  const none = await begin(d), out = await A.handle(none, { type: "background", docs: [] }, d);
  assert.strictEqual(out[out.length - 1].ui.type, "form_error");
});

check("錄取後又收到別的信：不會把已錄取蓋掉，保險照樣更新", async function () {
  const d = { today: TODAY, data: data, model: model(OFFER) }, plan = await quick(d), id = "exe-msc-ads";
  const use = async function () { const p = await A.readDocument(plan, { data: PNG }, d), v = {}; p.fields.forEach(function (f) { v[f.key] = f.value; }); await A.handle(plan, { type: "document", docs: [{ doc_id: p.id, program_id: id, values: v }] }, d); };
  OFFER.offer = "conditional"; await use(); delete OFFER.offer;
  d.model = model(doc("school", [fact("insurance_gbp", 250)], { offer: "none", school_name: "University of Exeter", program_name: "MSc Advanced Data Science" })); await use();
  assert.strictEqual(plan.offers[id].offer, "conditional");
  assert.strictEqual(plan.insurance[id].amount, 250);
});

check("說明寫到一半又改條件：排隊等舊的作廢，再替新版寫；刪除後不再把資料送出去", async function () {
  const S = require("../server/index.js"), m = model({}), d = { today: undefined, data: data, model: m }, plan = await quick(d);
  let calls = 0;
  m.json = async function (q) { calls += 1; await new Promise(function (r) { setTimeout(r, 30); }); return /法遵/.test(q.system) ? { issues: [] } : { reasons: [] }; };
  m.text = async function () { calls += 1; await new Promise(function (r) { setTimeout(r, 30); }); return "整理好了。"; };
  let live = true;
  const gone = A.writeNotes(plan, { today: undefined, data: data, model: m, alive: function () { return live; } }); live = false;
  assert.strictEqual(await gone, null);
  assert.ok(calls <= 2, "刪除後不再送審查那一次：" + calls);
  assert.ok(S.server);
});

// ---------- 第二次裁定退回的項目 ----------
check("錄取通知配學校：名字很像的別校不能配到；常見寫法配得到；課程不明確就讓學生選", function () {
  const match = function (school, program) { return Doc.matchProgram({ school_name: school, program_name: program || "MSc Data Science" }, data.programs); };
  ["Sheffield Hallam University", "Nottingham Trent University", "Leeds Beckett University", "Birmingham City University", "University of the West of England, Bristol", "Bath Spa University", "York St John University", "Imperial College London", "Manchester Metropolitan University", "Liverpool John Moores University", "University of London", "Oxford", ""].forEach(function (n) { assert.strictEqual(match(n), null, n); });
  const same = { "University of Sheffield": "shef-msc-ds", "The University of Sheffield": "shef-msc-ds", "UCL": "ucl-msc-ds", "University College London (UCL)": "ucl-msc-ds", "King’s College London": "kcl-msc-ds", "King's College London": "kcl-msc-ds", "Newcastle University": "ncl-msc-ds" };
  Object.keys(same).forEach(function (n) { assert.strictEqual(match(n), same[n], n); });
  assert.strictEqual(match("University of Sheffield", "MSc Marketing"), null, "學校對、課程不對");
});

check("選了地區：因課程太少才列出的其他城市要標出來，也不排在優先的最前面", async function () {
  const d = { today: TODAY, data: data }, plan = await quick(d);
  await A.handle(plan, { type: "adjust", path: "filters", value: { intake: "2027-09", budget: null, city: "london" } }, d);
  const inside = plan.report.candidates.filter(function (c) { return !c.outside; });
  assert.ok(inside.length && inside.every(function (c) { return c.in_london; }) && plan.report.candidates.every(function (c) { return c.outside === !c.in_london; }));
  assert.ok(plan.report.candidates.find(function (c) { return c.program_id === plan.report.picks[0]; }).in_london);
});

check("同一筆獎學金只有一種萬元數；來信全部移除後知道是沒填背景", async function () {
  for (let gbp = 4800; gbp <= 5600; gbp += 100) {
    const total = 2058871 + 15141, award = Math.round(gbp * 41.2), w = Tools.inWan(total, total - award - 1500000, award, 1500000);
    assert.strictEqual(w.award, Tools.awardWan(total, award));
    assert.strictEqual(w.total - w.award - w.have, w.gap);
  }
  const d = { today: TODAY, data: data, model: model(OFFER) }, plan = await begin(d), p = await A.readDocument(plan, { data: PNG }, d), v = {};
  p.fields.forEach(function (f) { v[f.key] = f.value; });
  assert.strictEqual(p.school_name, "University of Exeter");
  await A.handle(plan, { type: "background", docs: [{ doc_id: p.id, program_id: "exe-msc-ads", values: v }] }, d);
  await A.handle(plan, { type: "drop_letter", program_id: "exe-msc-ads" }, d);
  assert.ok(plan.state === "PRESENT" && plan.report.only_letters && plan.report.candidates.length === 0);
  A.discardDocument(plan, "nope"); A.discardDocument(plan, "constructor");
  const q = await A.readDocument(plan, { data: PNG }, d); A.discardDocument(plan, q.id);
  assert.deepStrictEqual(Object.keys(plan.proposals), []);
});

// ---------- 主角是「錢怎麼準備」：錢能撐到哪個月 ----------
check("錢能撐多久：各筆相加等於總費用；不夠付學費、讀到一半、沒有備用金、足夠，四種都判得對", async function () {
  const d = { today: TODAY, data: data }, plan = await quick(d), c = plan.report.candidates.find(function (x) { return x.program_id === "exe-msc-ads"; }), it = c.cost.items, fx = c.budget.fx_rate;
  const cost = { total: c.budget.estimate_twd, tuition: Math.round(it.tuition.amount * fx), award: 0, visa: Math.round((it.visa_fee.amount + it.health_surcharge.amount) * fx), living: Math.round(it.living.amount * fx), months: 12, intake: "2027-09" };
  const run = function (have, loan, save, more) { return Tools.runway(Object.assign({}, cost, more), have, loan || 0, save || 0, "2026-12"); };
  const a = run(1300000);
  assert.strictEqual(a.pays.reduce(function (s, p) { return s + p.amount; }, 0) + a.reserve, 2058871);
  assert.ok(Math.abs(a.pays.find(function (p) { return p.kind === "travel"; }).amount - 55000) <= 12, "機票等台幣支出和伺服器的假設一樣");
  // 開學前要付：簽證健保 70,946＋機票約 55,000＋學費 1,240,120＝約 1,366,066
  assert.deepStrictEqual([a.state, a.until], ["before", null]);
  assert.ok(Math.abs(a.start_gap - 66066) <= 12, "還差約 6.6 萬才付得出學費：" + a.start_gap);
  const b = run(1300000, 300000); // 剩 233,934，每月 49,564 → 撐 4 個月
  assert.deepStrictEqual([b.state, b.paid, b.until], ["study", 4, "2027-12"]);
  const s = run(1300000, 0, 20000);
  assert.strictEqual(s.saving_months, 9, "12 月到隔年 9 月 1 日，可以存 9 次");
  assert.strictEqual(s.inflow, 1480000);
  assert.deepStrictEqual([run(1980000).state, run(1980000).until], ["thin", "2028-08"]);
  assert.deepStrictEqual([run(2058871).state, run(2058871).gap], ["done", 0]);
  const o = run(1300000, 0, 0, { award: 206000, deposit: 82400, deposit_ym: "2027-04" });
  assert.strictEqual(o.pays[0].kind, "deposit");
  assert.strictEqual(o.pays.reduce(function (x, p) { return x + p.amount; }, 0) + o.reserve, 2058871 - 206000, "獎學金只扣一次，訂金不重複算");
  assert.strictEqual(Tools.addMonths("2027-11", 3), "2028-02"); assert.strictEqual(Tools.addMonths("2027-01", -2), "2026-11");
});

// ---------- 五個 agent 找資金方案 ----------
const Planner = require("../system/a/planner.js");
async function funded(ai, more) {
  const d = { today: TODAY, data: data, model: ai ? { json: async function () { throw new Error("不該用到"); }, text: async function () { throw new Error("不該用到"); } } : null }, plan = A.createPlan();
  await A.handle(plan, { type: "start" }, d); await A.handle(plan, { type: "consent", level: 1, choice: ai ? "grant_ai" : "grant_form" }, d);
  await A.handle(plan, { type: "background", university: "國立政治大學", department: "資管系", grade: { scale: "100", number: 82 }, field_tags: ["data science"] }, d);
  await A.handle(plan, Object.assign({ type: "funds", own: 300000, family: 1000000, budget: null }, more), d);
  return plan;
}
/** 假的小柴：照順序呼叫工具，記下每次得到什麼。 */
function acting(calls, log) { return { loop: async function (req) { log.sent = JSON.stringify(req); for (const c of calls) { try { log.push(await req.run(c[0], c[1])); } catch (err) { log.push("擋下：" + err.message); } if (req.stop && req.stop()) return; } } }; }
const mixOf = function (id, save, loan, intake) { return { program_id: id, save_wan: save, loan_wan: loan, intake: intake || "2027-09" }; };

check("找方案：沒有 AI 也有方案，每一步都留紀錄，數字和畫面同一個公式", async function () {
  const plan = await funded(false), seen = [], out = await A.propose(plan, { program_id: "exe-msc-ads" }, { today: TODAY, model: null, onStep: function (s) { seen.push(s); } });
  assert.strictEqual(out.by, "rule");
  assert.deepStrictEqual(seen, out.steps);
  assert.ok(out.proposals.length >= 2 && out.proposals[0].program_id === "exe-msc-ads", "第一個方案留在原本的學校");
  out.proposals.forEach(function (p) { const s = p.sources; assert.strictEqual(Math.max(s.total, s.self + s.family + s.loan), s.self + s.family + s.family_more + s.loan, "各來源加起來要剛好夠：" + JSON.stringify(s)); });
  assert.strictEqual((await A.propose(plan, { program_id: "exe-msc-ads", wish: "不想延後" }, { today: TODAY, model: null })).wish_missed, true, "沒照條件規劃就要老實說");
});

check("找方案：沒同意用 AI 就不呼叫模型；還沒填資金不給找；中途改了條件或刪除就作廢", async function () {
  let called = 0; const spy = { loop: async function () { called += 1; } };
  await A.propose(await funded(false), { program_id: "exe-msc-ads" }, { today: TODAY, model: spy });
  assert.strictEqual(called, 0);
  assert.strictEqual(await A.propose(await quick({ today: TODAY, data: data }), { program_id: "exe-msc-ads" }, { today: TODAY, model: null }), null);
  const plan = await funded(true);
  assert.strictEqual(await A.propose(plan, { program_id: "exe-msc-ads" }, { today: TODAY, model: { loop: async function () { plan.revision += 1; } } }), null);
  assert.strictEqual(await A.propose(await funded(true), { program_id: "exe-msc-ads" }, { today: TODAY, model: { loop: async function () {} }, alive: function () { return false; } }), null);
});

check("找方案：沒試過的、數字不對的、說錯話的、只差存款的，全部擋下；改對才採用", async function () {
  // 家裡就是 100 萬、每月最多存 2 萬：這樣才會比較存款與延後
  const good = Object.assign({ title: "晚一年入學", why: "多一年準備，每月存 2 萬，仍差 34 萬" }, mixOf("exe-msc-ads", 2, 0, "2028-09")), say = function (finding, list) { return ["submit", { finding: finding, risk: "英鎊上漲會讓費用增加", proposals: list || [good] }]; }, log = [];
  const plan = await funded(true, { saving: 20000, family_open: false }), out = await A.propose(plan, { program_id: "exe-msc-ads" }, { today: TODAY, model: acting([
    say("錢卡在學費"), ["try_plan", mixOf("exe-msc-ads", 2, 0, "2028-09")], ["try_plan", mixOf("exe-msc-ads", 1, 0, "2028-09")], ["try_plan", mixOf("exe-msc-ads", 3, 0)],
    say("還差 999 萬"), say("你不能貸款，只能存錢"), say("建議你貸款補上"), say("沒有更便宜的課程"), say("保證讀得完"), say("學費你付得出來，真正不夠的是生活費"), say("今年入學會不夠"),
    say("錢卡在學費", [Object.assign({}, good, { why: "每月存 1 萬就好" })]), say("錢卡在學費", [good, Object.assign({ title: "少存一點", why: "壓力較輕" }, mixOf("exe-msc-ads", 1, 0, "2028-09"))]), say("錢卡在學費"),
  ], log) });
  assert.deepStrictEqual(log.map(function (x) { return typeof x === "string"; }), [true, false, false].concat(Array(10).fill(true), [false]), JSON.stringify(log));
  assert.strictEqual(out.by, "model"); assert.strictEqual(out.proposals.length, 1);
  assert.strictEqual(out.proposals[0].result, "撐到 2029 年 3 月，還差 34 萬", "結果由程式重算，不用模型寫的");
});

check("找方案：沒有收入就不能叫他存錢或晚一年；家裡金額寫錯要擋；程式算出家裡還要出多少", async function () {
  const log = [], plan = await funded(true, { saving: 0, family_open: true }), ok = mixOf("exe-msc-ads", 0, 50), p = function (why) { return ["submit", { finding: "貸款多一點，家裡就少出一點", risk: "英鎊上漲", proposals: [Object.assign({ title: "如果貸款 50 萬", why: why }, ok)] }]; };
  const out = await A.propose(plan, { program_id: "exe-msc-ads" }, { today: TODAY, model: acting([["try_plan", mixOf("exe-msc-ads", 1, 0)], ["try_plan", mixOf("exe-msc-ads", 0, 0, "2028-09")], ["try_plan", ok], p("家裡再出 30 萬"), p("開學前多存一點錢"), p("家裡壓力較小，但沒有備用金"), p("家裡再出 26 萬就夠")], log) });
  assert.deepStrictEqual(log.map(function (x) { return typeof x === "string"; }), [true, true, false, true, true, true, false], JSON.stringify(log));
  assert.deepStrictEqual(out.proposals[0].sources, { self: 30, family: 100, family_more: 26, loan: 50, short: 0, total: 206 });
  assert.strictEqual(out.proposals[0].repay.monthly, A.loanExample(plan, 500000).options.find(function (o) { return o.id === "MOE-STUDY-ABROAD"; }).monthly, "還款和貸款試算同一個公式");
});

check("找方案：家裡金額固定就不叫家裡加錢；說了不想貸款就不試貸款；學生說的存款金額優先", async function () {
  const fixed = await A.propose(await funded(false, { saving: 0, family_open: false }), { program_id: "exe-msc-ads" }, { today: TODAY, model: null });
  assert.ok(fixed.proposals.length && fixed.proposals.every(function (p) { return p.sources.family_more === 0 && !/家裡(?:再)?出/.test(p.result); }));
  const none = await A.propose(await funded(false, { saving: 0, family_open: true }), { program_id: "exe-msc-ads", wish: "不想貸款" }, { today: TODAY, model: null });
  assert.ok(none.proposals.length && none.proposals.every(function (p) { return p.loan_wan === 0; }));
  assert.strictEqual(Planner.context(await funded(false, { saving: 0 }), { program_id: "exe-msc-ads", today: TODAY, wish: "每月最多存 1 萬" }).save_cap, 1);
  const plan = await funded(false, { saving: 10000, family_open: false }); assert.deepStrictEqual([plan.report.funds.saving_twd, plan.report.funds.family_open], [10000, false]);
  const rev = plan.revision; await A.handle(plan, { type: "funds", own: 300000, family: 1000000, saving: 0, family_open: false, budget: null }, { today: TODAY, data: data, model: null });
  assert.ok(plan.revision > rev && plan.report.funds.saving_twd === 0, "只改每月能存多少，也要重新規劃");
});

// ---------- 對話主畫面：聽懂一句話 ----------
const Guide = require("../system/a/guide.js");
check("小柴聽話：不用 AI 也聽得懂常見說法；國字、1 萬 5、最多、還沒談都對", function () {
  const h = Guide.ruleListen;
  assert.deepStrictEqual(h("政大資管，平均82，想讀資料科學", "background"), { university: "政大", department: "資管", fields: ["data science"], grade_percent: 82 });
  assert.strictEqual(h("台大中文系，成績大概七十八", "background").grade_percent, 78);
  assert.deepStrictEqual(h("爸媽說最多一百五十萬", "family"), { family_wan: 150, family_open: false });
  assert.deepStrictEqual(h("還沒跟他們講欸", "family"), { family_wan: 0, family_open: true });
  assert.deepStrictEqual(h("靠自己", "family"), { family_wan: 0, family_open: false });
  assert.deepStrictEqual(h("我還是學生，存款五萬", "self"), { saving_wan: 0, own_wan: 5 });
  assert.deepStrictEqual(Guide.saidNumbers("一百五十、八十二、六點五、1萬5"), [1.5, 150, 82, 6.5]);
  assert.deepStrictEqual([h("存款改成 20 萬", null), h("我爸說可以出到180萬", null), h("貸款最多50萬可以嗎", null)], [{ own_wan: 20 }, { family_wan: 180 }, {}]);
  assert.deepStrictEqual(h("想看巴斯大學", null), {}, "計畫後提到的學校不是自己的母校");
});
check("小柴聽話：AI 編的數字、太長或反問的回話、評論條件的話都不用；漏聽的由規則補上", async function () {
  const ai = function (out) { return { json: async function () { return Object.assign({ intent: "facts", facts: [], wish: "", school: "", reply: "", mood: "calm" }, out); } }; };
  let r = await Guide.listen({ text: "政大資管", asking: "background" }, { model: ai({ facts: [{ key: "university", text: "政大", number: 0 }, { key: "department", text: "資管", number: 0 }, { key: "grade_percent", text: "", number: 90 }], reply: "平均 90 很棒" }) });
  assert.deepStrictEqual(r.facts, { university: "政大", department: "資管" }, "他沒說成績，不能自己填"); assert.strictEqual(r.reply, "");
  r = await Guide.listen({ text: "爸媽說最多150萬", asking: "family" }, { model: ai({ facts: [{ key: "family_wan", text: "", number: 150 }], reply: "有上限就好規劃了" }) });
  assert.deepStrictEqual(r.facts, { family_wan: 150, family_open: false }); assert.strictEqual(r.reply, "有上限就好規劃了");
  ["你存款多少？", "跨度不小，要加油", "保證你會錄取", "這句話真的非常非常長長長長長長長長長長長長長長長長長長長長長長長長長長長長長長長長長長長長長長長"].forEach(function (t) { assert.strictEqual(Guide.cleanReply(t, "嗨"), "", t); });
  r = await Guide.listen({ text: "給爸媽看的版本", has_plan: false }, { model: ai({ intent: "paper" }) }); assert.strictEqual(r.intent, "chat", "還沒有計畫不能跳到家長版");
  r = await Guide.listen({ text: "看別校", has_plan: true, programs: [{ id: "a", name: "甲" }] }, { model: ai({ intent: "school", school: "不存在" }) }); assert.deepStrictEqual([r.intent, r.school], ["ask", ""]);
  r = await Guide.listen({ text: "存款10萬", asking: "own" }, { model: { json: async function () { throw new Error("斷線"); } } }); assert.deepStrictEqual([r.by, r.facts.own_wan === undefined ? null : r.facts.own_wan], ["rule", r.facts.own_wan === undefined ? null : 10]);
});
check("小柴聽話：沒同意資料使用說明前不聽；沒同意用 AI 就不送 AI", async function () {
  assert.strictEqual(await A.listen(A.createPlan(), { text: "政大" }, { model: null }), null);
  let called = 0; const r = await A.listen(await quick({ today: TODAY, data: data }), { text: "我不想貸款" }, { model: { json: async function () { called += 1; } } });
  assert.deepStrictEqual([called, r.intent, r.by], [0, "wish", "rule"]);
});

// ---------- 範圍外與閒聊：不能掉回罐頭句（2026-12-19 使用者遇到「想看上海的」） ----------
check("範圍外與閒聊：老實說沒有、並帶回正題；收錄過的學校和英國的地方不能說沒有", async function () {
  const ai = function (out) { return { json: async function () { return Object.assign({ intent: "chat", facts: [], wish: "", school: "", out: "none", topic: "", reply: "", mood: "calm" }, out); } }; }, at = { has_plan: true, programs: [{ id: "exe", name: "艾希特大學 資料科學碩士" }], known: ["艾希特大學", "帝國學院"] };
  for (const model of [null, ai({ intent: "out", out: "country", topic: "上海" })]) { const r = await Guide.listen(Object.assign({ text: "想看上海的" }, at), { model: model }); assert.deepStrictEqual([r.intent, r.out], ["out", "country"]); assert.ok(/上海/.test(r.reply) && /英國/.test(r.reply), r.reply); }
  let r = await Guide.listen(Object.assign({ text: "帝國學院有嗎" }, at), { model: ai({ intent: "out", out: "school", topic: "帝國學院" }) }); assert.strictEqual(r.intent, "ask", "資料裡有的學校要去查，不能說沒收錄");
  r = await Guide.listen(Object.assign({ text: "蘇格蘭的呢" }, at), { model: ai({ intent: "out", out: "country", topic: "蘇格蘭" }) }); assert.strictEqual(r.intent, "change");
  r = await Guide.listen(Object.assign({ text: "幫我寫自傳" }, at), { model: ai({ intent: "paper" }) }); assert.strictEqual(r.intent, "chat", "不是要給家裡看的就不開家長版");
  r = await Guide.listen(Object.assign({ text: "那邊呢" }, at), { model: ai({ intent: "out", out: "country", topic: "火星" }) }); assert.ok(!/火星/.test(r.reply), "他沒說過的地名不能冒出來");
  for (const t of ["你好", "謝謝", "太貴了吧", "我爸媽不同意怎麼辦", "不知道欸", "asdf", "哈哈"]) { r = await Guide.listen(Object.assign({ text: t }, at), { model: null }); assert.ok(r.reply && !/請說明|可以詢問|例如「/.test(r.reply), t + "：" + r.intent + " " + r.reply); }
});
check("改看倫敦、改看蘇格蘭：沒有 AI 也會生效，當地的排前面；再換一次不會和舊的混在一起", async function () {
  const d = { today: TODAY, data: data, model: null }, plan = await funded(false), go = async function (t) { await A.handle(plan, { type: "message", text: t }, d); const r = plan.report; return r.picks.map(function (id) { return r.candidates.find(function (c) { return c.program_id === id; }); }); };
  let top = await go("改看倫敦的課程"); assert.ok(/倫敦/.test(top[0].school_name_zh), top[0].school_name_zh); assert.deepStrictEqual(plan.report.asked_for.city_names, ["倫敦"]);
  top = await go("蘇格蘭的學校呢"); assert.ok(/格拉斯哥|愛丁堡|聖安德魯斯/.test(top[0].school_name_zh), top[0].school_name_zh); assert.ok(plan.profile.goal.city_preference.include.indexOf("London") === -1);
  await go("不要倫敦"); assert.deepStrictEqual(plan.profile.goal.city_preference, { include: [], exclude: ["London"], none: false });
  const said = await A.handle(plan, { type: "message", text: "嗯嗯" }, d); assert.ok(said[said.length - 1].shrug, "聽不懂要標記，畫面才不會顯示罐頭句");
});

check("貸款試算：借 110、120 萬不能停在 100 萬的月付（信貸上限不影響教育部貸款）", async function () {
  const plan = await funded(false), of = function (n) { return A.loanExample(plan, n * 10000).options.find(function (o) { return o.id === "MOE-STUDY-ABROAD"; }); };
  // 獨立用年金公式核對：年利率 2.835%，寬限後 108 期
  const pay = function (p) { const r = .02835 / 12; return Math.round(p * r / (1 - Math.pow(1 + r, -108))); };
  [10, 50, 100, 110, 120].forEach(function (n) { const o = of(n); assert.strictEqual(o.loan_amount, n * 10000); assert.ok(Math.abs(o.monthly - pay(n * 10000)) <= 1, n + " 萬月付 " + o.monthly + "，公式 " + pay(n * 10000)); assert.ok(Math.abs(o.student_grace_monthly - Math.round(n * 10000 * .03085 / 12)) <= 1, n + " 萬寬限期 " + o.student_grace_monthly); });
  const bank = A.loanExample(plan, 1200000).options.find(function (o) { return o.id !== "MOE-STUDY-ABROAD"; }); assert.deepStrictEqual([bank.loan_amount, bank.shortfall_twd], [1000000, 200000], "信貸仍以自己的上限為準");
});

// ---------- 沒有 AI 也能改條件 ----------
check("AI 連不上時，用打的一樣能改預算和城市", async function () {
  const d = { today: TODAY, data: data }, plan = await walk(await begin(d), d);
  await A.handle(plan, { type: "message", text: "預算改成 300 萬" }, d);
  assert.strictEqual(plan.profile.finance.budget_cap_twd, 3000000);
  await A.handle(plan, { type: "message", text: "不要倫敦" }, d);
  assert.ok(plan.report.candidates.every(function (c) { return !c.in_london; }));
});

// ---------- 信、行事曆、存錢、官網檢查 ----------
check("問學校的信：只問查不到的、不放任何財務資料；填過保險就不再問", async function () {
  const d = { today: TODAY, data: data }, plan = await walk(await begin(d), d), c = plan.report.candidates.find(function (x) { return x.program_id === "exe-msc-ads"; });
  const t = Tools.letter(c, { intake: "2027-09" });
  assert.ok(/compulsory insurance/.test(t.body) && /MSc Advanced Data Science/.test(t.body) && /September 2027/.test(t.subject));
  assert.ok(!/NT\$|£|[\u4e00-\u9fff]|undefined|null/.test(t.body), t.body);
  assert.ok(!/compulsory insurance/.test(Tools.letter(c, { insuranceKnown: true }).body));
});

check("每月要存多少與行事曆：月數不多算、一行不超過 75 位元組、沒有完整日期的不放", function () {
  assert.deepStrictEqual(Tools.monthlySaving(758871, "2027-09", "2026-12-19"), { months: 8, amount: 94900 }, "758,871÷8＝94,858.9，進位到百元");
  assert.strictEqual(Tools.monthlySaving(100, "2026-12", "2026-12-19"), null);
  const ics = Tools.calendar([{ date: "2027-03-31", text: "回覆艾希特大學要不要去，這裡故意寫得很長很長很長很長很長很長很長很長很長", url: "https://example.ac.uk/a" }, { date: "2027-03", text: "簽證" }], "20261219T000000Z");
  assert.strictEqual(ics.split("BEGIN:VEVENT").length - 1, 1);
  assert.ok(/DTSTART;VALUE=DATE:20270331\r\nDTEND;VALUE=DATE:20270401/.test(ics));
  ics.split("\r\n").forEach(function (l) { assert.ok(Buffer.byteLength(l) <= 75, l); });
});

check("官網檢查：金額要整個對上、照 robots.txt 的規定", function () {
  assert.ok(Check.hasAmount("fee £34,815 per year", 34815) && Check.hasAmount("£34815.00", 34815));
  assert.ok(!Check.hasAmount("£134,815", 34815) && !Check.hasAmount("£34,8150", 34815));
  const r = "User-agent: *\nDisallow: /search\nDisallow: /*.pdf$\nAllow: /search/about\n\nUser-agent: other\nDisallow: /";
  assert.deepStrictEqual(["/course", "/search?q=1", "/search/about", "/a.pdf", "/a.pdf?x=1"].map(function (p) { return Check.allowedBy(r, p); }), [true, false, true, false, true]);
  assert.ok(!Check.allowedBy("User-agent: *\nDisallow: /", "/x") && Check.allowedBy("", "/x") && Check.allowedBy("User-agent: *\nDisallow:", "/x"));
});

queue.then(function () { fs.rmSync(process.env.PLAN_DIR, { recursive: true, force: true }); if (failed) { console.log(failed + " 項失敗"); process.exit(1); } });
