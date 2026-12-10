/**
 * C 的 fin-calc 工具層（modules/c/tools.js）與固定 7 步流程（modules/c/pipeline.js）。
 * 照 agent_c 的 MCP 框架：工具名、參數、回傳欄位相同；HW2 C 分頁第六節的計算範例逐格核對。
 * 從 tests/acceptance.js 載入；也可以單獨跑 node tests/c-tools.js。
 */
var assert = require("assert");
var T = require("../modules/c/tools.js");
var P = require("../modules/c/pipeline.js");
var Base = require("../agents/base.js");
var Coordinator = require("../agents/coordinator.js");
var G = require("../modules/guided/flow.js");
var loadApp = require("./fake-dom.js").loadApp;
var HW2 = require("./fixtures/request_hw2.json");
var GLA = require("./fixtures/request_glasgow.json");

var passed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log("PASS  " + name);
  } catch (err) {
    console.error("FAIL  " + name);
    console.error("      " + (err && err.stack ? err.stack : err));
    process.exitCode = 1;
  }
}

function clone(x) { return JSON.parse(JSON.stringify(x)); }
var FX = 41.0;

check("工具表：8 個唯讀工具，名稱與 agent_c 的 fin-calc-mcp 相同", function () {
  assert.deepStrictEqual(Object.keys(T.TOOLS).sort(),
    ["amortize", "cost_calc", "dsr", "fx_rate", "fx_settlement", "gap_calc", "loan_match", "scenario_sim"]);
  Object.keys(T.TOOLS).forEach(function (name) {
    assert.strictEqual(T.TOOLS[name].annotations.readOnlyHint, true);
    assert.strictEqual(T.TOOLS[name].annotations.idempotentHint, true);
  });
});

check("權限：B 只能呼叫 fx_rate；C 可呼叫全部；D 沒有權限", function () {
  assert.deepStrictEqual(T.listTools("B").map(function (t) { return t.name; }), ["fx_rate"]);
  assert.strictEqual(T.listTools("C").length, 8);
  assert.strictEqual(T.listTools("D").length, 0);
  assert.throws(function () { T.callTool("B", "cost_calc", {}); }, function (e) { return e.code === "forbidden"; });
  assert.throws(function () { T.callTool("D", "fx_rate", { currency: "GBP" }); }, function (e) { return e.code === "forbidden"; });
  assert.strictEqual(T.callTool("B", "fx_rate", { currency: "GBP", snapshot_id: "fx_demo_hw2" }).rate, 41);
});

check("每個工具回傳都附 formula、source_url、updated_at", function () {
  var outs = [
    T.callTool("C", "fx_rate", { currency: "GBP" }),
    T.callTool("C", "cost_calc", { tuition: 1, monthly_living: 1, months: 1, one_off_foreign: 0, fx: 41 }),
    T.callTool("C", "gap_calc", { total_cost_twd: 10, own_funds_twd: 0, family_support_twd: 0 }),
    T.callTool("C", "loan_match", { loan_amount: 500000, degree: "master" }),
    T.callTool("C", "amortize", { principal: 1000, annual_rate: 0.03, amortize_months: 12 }),
    T.callTool("C", "dsr", { monthly_payment: 1, monthly_income: 10 }),
    T.callTool("C", "scenario_sim", { base: { tuition: 1, monthly_living: 1, months: 1, one_off_foreign: 0, fx: 41, own_funds_twd: 0, family_support_twd: 0 } }),
    T.callTool("C", "fx_settlement", { tuition_foreign: 1, fx: 41 }),
  ];
  outs.forEach(function (o) {
    assert.ok("formula" in o && "source_url" in o && "updated_at" in o, o.tool + " 少了出處欄位");
    assert.ok(o.tool);
  });
  assert.ok(outs[0].source_url.indexOf("rate.bot.com.tw") >= 0);
  assert.ok(/moe\.edu\.tw/.test(outs[3].source_url));
});

check("空白參數不當 0：缺參數直接報錯，不重試", function () {
  assert.throws(function () { T.callTool("C", "cost_calc", { tuition: 1, monthly_living: "", months: 12, one_off_foreign: 0, fx: 41 }); },
    function (e) { return e.code === "bad_input" && /monthly_living/.test(e.message); });
  assert.throws(function () { T.callTool("C", "fx_rate", { currency: "GBP", snapshot_id: "nope" }); }, function (e) { return e.code === "not_found"; });
});

// ---------- HW2 C 分頁第六節：計算範例 ----------

check("HW2：總成本 2,271,465、缺口 766,465、建議貸款 770,000", function () {
  var cost = T.cost_calc({ tuition: 32000, monthly_living: 1500, months: 12, one_off_foreign: 1300, fx: FX, twd_expenses: 60000 });
  assert.strictEqual(cost.total_cost_twd, 2271465);
  var gap = T.gap_calc({ total_cost_twd: cost.total_cost_twd, own_funds_twd: 300000, family_support_twd: 1000000, confirmed_scholarship_twd: 5000 * FX });
  assert.strictEqual(gap.gap_twd, 766465);
  assert.strictEqual(gap.suggested_loan_twd, 770000);
});

check("HW2：教育部貸款寬限期月息 1,980（全額補貼後 0）、攤還月付 8,086、108 期、負擔比 14.7% 綠燈", function () {
  var res = T.loan_match({ loan_amount: 770000, degree: "master", family_income_twd: 1000000, duration_months: 12, monthly_income: 55000 });
  var moe = res.options.filter(function (o) { return o.loan_id === "MOE-STUDY-ABROAD"; })[0];
  assert.strictEqual(moe.grace_monthly, 1980);
  assert.strictEqual(moe.student_grace_monthly, 0);
  assert.strictEqual(moe.monthly, 8086);
  assert.strictEqual(moe.amortize_months, 108);
  assert.strictEqual(moe.dsr.dsr, 0.147);
  assert.strictEqual(moe.dsr.light, "green");
  assert.ok(res.options.length >= 2, "完成標準：至少 2 種貸款方案");
});

check("HW2：五個情境的缺口、貸款、月付、負擔比與表格逐格相同", function () {
  var base = {
    tuition: 32000, monthly_living: 1500, months: 12, one_off_foreign: 1300, fx: FX, twd_expenses: 60000,
    own_funds_twd: 300000, family_support_twd: 1000000, confirmed_scholarship_foreign: 5000,
    loan_rate: 0.02835, amortize_months: 108, loan_cap: 1200000, monthly_income: 55000,
  };
  var got = {};
  T.scenario_sim({ base: base }).scenarios.forEach(function (s) { got[s.id] = s; });
  var expected = {
    base: [766465, 770000, 8086, 0.147],
    fx_up_10: [966812, 970000, 10187, 0.185],
    scholarship_lost: [971465, 980000, 10292, 0.187],
    rate_up_1: [766465, 770000, 8442, 0.153],
    fx_up_10_and_scholarship_lost: [1192312, 1200000, 12602, 0.229],
  };
  Object.keys(expected).forEach(function (id) {
    var s = got[id];
    assert.deepStrictEqual([s.gap_twd, s.loan_amount, s.monthly, s.dsr], expected[id], id);
  });
  assert.strictEqual(got.fx_up_10_and_scholarship_lost.loan_capped, true);
});

check("HW2：結匯 1,312,000 須申報；寬限期利率 3.086% 時月付仍是 8,086", function () {
  var s = T.fx_settlement({ tuition_foreign: 32000, fx: FX });
  assert.strictEqual(s.suggested_amount_twd, 1312000);
  assert.strictEqual(s.needs_declaration, true);
  assert.strictEqual(T.amortize({ principal: 770000, annual_rate: 0.02835, grace_months: 36, amortize_months: 108, grace_rate: 0.03086 }).monthly, 8086);
});

check("沒有缺口時不貸款；家庭年收入超過上限排除教育部；沒收入時燈號無法判斷", function () {
  var gap = T.gap_calc({ total_cost_twd: 1000000, own_funds_twd: 800000, family_support_twd: 500000 });
  assert.strictEqual(gap.gap_twd, -300000);
  assert.strictEqual(gap.suggested_loan_twd, 0);
  var res = T.loan_match({ loan_amount: 770000, degree: "master", family_income_twd: 2500000, duration_months: 12 });
  assert.ok(res.excluded.some(function (e) { return e.loan_id === "MOE-STUDY-ABROAD"; }));
  assert.strictEqual(T.dsr({ monthly_payment: 8086, monthly_income: null }).light, "unknown");
});

check("信貸用下限 +3 個百分點排序：照下限算利息較少，但保守值較多，所以教育部排第一", function () {
  var r = T.loan_match({ loan_amount: 960000, degree: "master", family_income_twd: 1140000, duration_months: 12, monthly_income: 55000 });
  var moe = r.options[0];
  var personal = r.options[1];
  assert.strictEqual(moe.loan_id, "MOE-STUDY-ABROAD");
  assert.strictEqual(moe.rate, 0.02835);
  assert.ok(personal.rate_is_floor && personal.stress.rate === 0.05598);
  assert.ok(personal.total_interest_student < moe.total_interest_student);
  assert.ok(personal.stress.total_interest_student > moe.total_interest_student);
  assert.ok(personal.notes.some(function (n) { return n.indexOf("排序用這個保守值") >= 0; }));
});

// ---------- 固定 7 步流程與共用信封 ----------

check("流程：HW2 請求端到端，信封 9 個欄位，數字與工具相同", function () {
  var run = P.runC(HW2, { now: "2026-12-10T00:00:00+08:00" });
  assert.strictEqual(run.state, "completed");
  var env = run.envelope;
  assert.deepStrictEqual(Object.keys(env).sort(),
    ["agent", "ai_generated", "assumptions", "generated_at", "payload", "plan_id", "revision", "sources", "status"]);
  assert.strictEqual(env.agent, "C");
  assert.strictEqual(env.status, "ok");
  assert.strictEqual(env.ai_generated, true);
  var s = env.payload.schools[0];
  assert.deepStrictEqual([s.total_cost_twd, s.gap_twd, s.loan_amount], [2271465, 766465, 770000]);
  assert.strictEqual(s.loans[0].monthly, 8086);
  assert.strictEqual(s.fx_settlement.needs_declaration, true);
  assert.strictEqual(s.scenarios.length, 5);
  assert.strictEqual(env.payload.fx_snapshot_id, "fx_demo_hw2");
  assert.deepStrictEqual(s.for_D, { monthly_living_foreign: 1500, currency: "GBP", months: 12, tuition_foreign: 32000, deposit_foreign: 2000, fx_snapshot_id: "fx_demo_hw2" });
  assert.ok(env.sources.some(function (x) { return x.field === "fx_rate"; }));
  assert.ok(env.assumptions.some(function (a) { return a.indexOf("快照 fx_demo_hw2") >= 0; }));
});

check("流程：缺自備款回 input-required 並列出 missing_fields；同意等級不足回 auth-required", function () {
  var run = P.runC(GLA);
  assert.strictEqual(run.state, "input-required");
  assert.deepStrictEqual(run.missing_fields.map(function (m) { return m.field; }), ["own_funds_twd"]);
  var low = clone(HW2);
  low.consent_level = 1;
  assert.strictEqual(P.runC(low).state, "auth-required");
});

check("流程：學費或任何必要費用待確認就是 insufficient，不出總成本，也列出缺什麼", function () {
  var req = clone(HW2);
  req.programs[0].costs.tuition.status = "pending";
  var env = P.runC(req).envelope;
  assert.strictEqual(env.status, "insufficient");
  assert.strictEqual(env.payload.schools[0].total_cost_twd, undefined);
  req = clone(HW2);
  req.programs[0].costs.school_insurance = { status: "pending", label: "校方強制保險" };
  var school = P.runC(req).envelope.payload.schools[0];
  assert.strictEqual(school.status, "insufficient");
  assert.ok(school.note.indexOf("校方強制保險") >= 0);
  assert.strictEqual(P.runC(req).envelope.payload.missing_fields[0].field, "costs.school_insurance");
  // 生活費沒給：team 規則不用城市基準補值。
  req = clone(HW2);
  delete req.programs[0].costs.living.monthly;
  assert.strictEqual(P.runC(req).envelope.payload.schools[0].status, "insufficient");
});

check("流程：D 回傳的校方保險加進台幣支出並計預備金；hold（E 沒放行）不出確定值", function () {
  var req = clone(HW2);
  req.handoff_to_C = { mandatory_insurance_twd: 20000 };
  assert.strictEqual(P.runC(req).envelope.payload.schools[0].total_cost_twd, 2271465 + 21000);
  req = clone(HW2);
  req.programs[0].hold = "E 審查不是 PASS";
  var school = P.runC(req).envelope.payload.schools[0];
  assert.strictEqual(school.status, "insufficient");
  assert.strictEqual(school.loans, undefined);
});

check("流程：同一次規劃，後面的學校沿用第一校鎖定的匯率快照", function () {
  var req = clone(HW2);
  req.fx_snapshot_id = null;
  req.programs.push(Object.assign(clone(req.programs[0]), { program_id: "second" }));
  var env = P.runC(req).envelope;
  var ids = env.payload.schools.map(function (s) { return s.fx.fx_snapshot_id; });
  assert.strictEqual(ids[0], ids[1]);
  assert.strictEqual(env.payload.fx_snapshot_id, ids[0]);
});

check("說明禁用字與 agent_c BANNED 相同；「不保證」照樣可以", function () {
  ["一定", "保證", "絕對", "穩過", "肯定能", "必定", "推薦你", "建議你選", "最划算"].forEach(function (w) {
    assert.ok(Base.FORBIDDEN_WORDS.indexOf(w) >= 0, w);
    assert.strictEqual(Base.verifySummary("這個方案" + w + "。").ok, false, w);
  });
  assert.strictEqual(Base.verifySummary("試算不保證核貸。").ok, true);
});

// ---------- 接到 team 的 agent 與頁面 ----------

check("C agent：走固定流程產生共用信封，explanation_by 記錄說明作者，工具層總成本與頁面計算器一致", function () {
  var result = Coordinator.runSync(Coordinator.demoCase());
  var cost = result.agents.filter(function (a) { return a.module === "C"; })[0];
  assert.strictEqual(cost.data.c_state, "completed");
  var env = cost.data.envelope;
  assert.strictEqual(env.agent, "C");
  assert.strictEqual(env.payload.explanation_by, "rule");
  assert.strictEqual(env.payload.explanation, cost.summary);
  Object.keys(cost.data.plans).forEach(function (key) {
    var entry = cost.data.plans[key];
    if (entry.released) assert.strictEqual(entry.tools_check.consistent, true, key);
  });
  assert.ok(/貸款方案（每個方案都借 NT\$[0-9,]+ 來比，先看月付負擔再比總利息，不保證核貸）/.test(cost.summary));
  assert.ok(cost.summary.indexOf("不得拆單規避申報") >= 0);
});

check("C agent：還有待確認時信封是 insufficient，說明只寫還缺什麼，不出貸款金額", function () {
  var state = G.createState();
  Object.assign(state.profile, { intakeYear: "2027", savings: "500000", family: "1000000", monthlyCap: "20000" });
  state.selected = ["glasgow"];
  var result = Coordinator.runSync(state);
  var cost = result.agents.filter(function (a) { return a.module === "C"; })[0];
  assert.strictEqual(cost.data.envelope.status, "insufficient");
  assert.ok(cost.summary.indexOf("的貸款比較：尚未確定") >= 0);
  assert.strictEqual(cost.summary_rejected, false);
});

check("匯率快照共用：引導流程選了快照，A 發布、C 信封與 C 頁 JSON 都帶同一個編號", function () {
  var state = G.demoState();
  state.profile.fxSnapshotId = "fx_20261202_1000";
  state.profile.fxRate = "41.2";
  var result = Coordinator.runSync(state);
  var cost = result.agents.filter(function (a) { return a.module === "C"; })[0];
  assert.strictEqual(cost.data.envelope.payload.fx_snapshot_id, "fx_20261202_1000");
  var html = G.renderHtml(Object.assign(G.createState(), { step: 1 }));
  assert.ok(html.indexOf('data-g-field="fxSnapshotId"') >= 0);
});

check("畫面 C 頁：貸款比較走 loan_match 工具；有計算出處卡與共用信封；D 頁匯率跟著 C 頁的快照", function () {
  var app = loadApp();
  var html = app.html("c-results");
  assert.ok(html.indexOf("計算出處（fin-calc 工具）") >= 0);
  assert.ok(html.indexOf("共用信封 c_result（completed・insufficient）") >= 0, "預設校保待確認，信封是 insufficient");
  assert.ok(html.indexOf("公式：") >= 0, "貸款比較的 ⓘ 要寫公式");
  app.set("fx-snapshot", "fx_20261202_1000");
  app.dispatch("click", { "data-d-tab": "cards" });
  var d = app.html("page-d");
  assert.ok(d.indexOf('value="41.2"') >= 0, "D 頁沿用 C 頁的快照匯率");
  assert.ok(d.indexOf("沿用 C 頁的匯率快照 fx_20261202_1000") >= 0);
});

check("畫面 C 頁：金額都填了但 E 沒放行時，信封帶 hold 是 insufficient，出處卡與信封都不露出確定值", function () {
  var app = loadApp();
  app.set("deposit-paid", "unpaid");
  app.set("ins-flag", "none");
  app.set("ins-evidence", true);
  app.set("ins-amt", "0");
  var html = app.html("c-results");
  assert.ok(html.indexOf("<span>確定總額</span><strong>尚未確定</strong>") >= 0, "前提：E 沒放行");
  assert.ok(html.indexOf("共用信封 c_result（completed・insufficient）") >= 0);
  assert.ok(html.indexOf("E 審查不是 PASS，確定值先不輸出") >= 0);
  assert.ok(html.indexOf("核對一致") < 0);
  assert.ok(html.indexOf("&quot;total_cost_twd&quot;") < 0, "信封不能有總成本");
});

check("C 頁填了保險金額與來源（學生自報）就能放行：確定總額、核對一致、信封 ok；下一步會提醒填來源", function () {
  var app = loadApp();
  var html = app.html("c-results");
  assert.ok(html.indexOf("兩種都要在「來源」填網址或回信日期") >= 0);
  app.set("ins-flag", "extra");
  app.set("ins-amt", "500");
  html = app.html("c-results");
  assert.ok(html.indexOf("<span>確定總額</span><strong>尚未確定</strong>") >= 0, "沒有來源仍待確認");
  app.set("ins-src", "校方 2026-11-20 回信");
  html = app.html("c-results");
  assert.ok(/<span>確定總額<\/span><strong>NT\$/.test(html), "有來源就放行");
  assert.ok(html.indexOf("核對一致") >= 0);
  assert.ok(html.indexOf("共用信封 c_result（completed・ok）") >= 0);
  assert.ok(html.indexOf("學生自報") >= 0);
});

check("情境只有一套算法：scenario_sim 與 C 頁的 simulateScenarios 同一組數字（四捨五入到元）", function () {
  var C = require("../modules/c/engine.js");
  var base = {
    tuition: 32000, monthly_living: 1500, months: 12, one_off_foreign: 1300, fx: FX, twd_expenses: 60000,
    own_funds_twd: 300000, family_support_twd: 1000000, confirmed_scholarship_foreign: 5000,
    loan_rate: 0.02835, amortize_months: 108, loan_cap: 1200000, monthly_income: 55000,
  };
  var tool = T.scenario_sim({ base: base, scenarios: ["base", "fx_up_10", "fx_down_10", "rate_up_1"] }).scenarios;
  var plan = C.calculatePlan({
    fees: [{ id: "t", amount: 32000 + 18000 + 1300, currency: "GBP", inclusion: "extra", required: true },
      { id: "w", amount: 60000, currency: "TWD", inclusion: "extra" }],
    fxRate: FX, reserveRate: 0.05,
    funds: { savings: 300000, family: 1000000, scholarship: 205000 },
    loan: { annualRate: 0.02835, termMonths: 108, graceMonths: 0, capTwd: 1200000 },
    incomeMonthly: 55000,
  });
  var sim = C.simulateScenarios(plan, { awardedScholarships: [{ amount: 5000, currency: "GBP", countedTwd: 205000 }], reviewVerdict: "PASS" });
  var map = { base: "baseline", fx_up_10: "fx-up", fx_down_10: "fx-down", rate_up_1: "rate-up" };
  tool.forEach(function (t) {
    var e = sim.scenarios.filter(function (x) { return x.id === map[t.id]; })[0];
    assert.strictEqual(t.gap_twd, T.yuan(e.confirmedGap), t.id);
    assert.strictEqual(t.loan_amount, e.loanAmount, t.id);
    assert.strictEqual(t.monthly, T.yuan(e.monthlyPayment), t.id);
  });
  assert.ok(T.scenario_sim({ base: base }).formula.indexOf("simulateScenarios") >= 0);
});

check("C 頁畫面拆到 modules/c/view.js；手機卡片用的欄名與寬限期佔月收入比例都有", function () {
  var fs = require("fs");
  var path = require("path");
  var html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  assert.ok(html.indexOf('<script src="modules/c/view.js"></script>') < html.indexOf('<script src="app.js"></script>'));
  var appSrc = fs.readFileSync(path.join(__dirname, "../app.js"), "utf8");
  assert.ok(appSrc.indexOf("function loanCompareCard") < 0 && appSrc.indexOf("function nextStepsCard") < 0, "C 頁畫面不在 app.js 裡");
  var app = loadApp();
  var c = app.html("c-results");
  ["比較金額", "年利率", "寬限期每月", "攤還月付", "學生總利息", "負擔比"].forEach(function (label) {
    assert.ok(c.indexOf('data-label="' + label + '"') >= 0, label);
  });
  assert.ok(/36 個月只繳息，約月收入 [0-9.]+%/.test(c));
  assert.ok(c.indexOf("寬限期利息多半要由家庭先負擔") >= 0);
});

check("博士：工具層照教育部博士條件（上限 240 萬、寬限期 5 年、攤還 11 年、沒有第一年撥貸上限）", function () {
  var r = T.loan_match({ loan_amount: 2000000, degree: "phd", family_income_twd: 1000000, duration_months: 48, monthly_income: 80000 });
  var moe = r.options.filter(function (o) { return o.loan_id === "MOE-STUDY-ABROAD"; })[0];
  assert.strictEqual(moe.max_loan_twd, 2000000);
  assert.strictEqual(moe.grace_months, 60);
  assert.strictEqual(moe.amortize_months, 132);
  assert.ok(!moe.notes.some(function (n) { return n.indexOf("第一年") >= 0; }));
});

if (process.exitCode) console.error("\nC tools tests failed.");
else console.log("\nAll " + passed + " C tools tests passed.");
