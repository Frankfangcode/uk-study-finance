/**
 * 從 agent_c（Python 版 C）搬過來的功能：貸款方案比較、負擔比燈號、利率 +1 情境、
 * 結匯申報提醒、匯率快照，以及說明文字的禁用字與重試。
 * 從 tests/acceptance.js 載入；也可以單獨跑 node tests/c-agentc.js。
 */
var assert = require("assert");
var C = require("../engine.js");
var Base = require("../agents/base.js");
var loadApp = require("./fake-dom.js").loadApp;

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

function byId(list, id) { return list.filter(function (o) { return o.id === id; })[0]; }

check("負擔比燈號：≤20% 綠、≤30% 黃、其餘紅；沒有收入是無法判斷", function () {
  assert.strictEqual(C.dsrLight(20).light, "green");
  assert.strictEqual(C.dsrLight(20.01).light, "yellow");
  assert.strictEqual(C.dsrLight(30).light, "yellow");
  assert.strictEqual(C.dsrLight(30.5).light, "red");
  assert.strictEqual(C.dsrLight(null).light, "unknown");
  assert.ok(C.dsrLight(25).advice.indexOf("降低缺口") >= 0);
});

check("攤還：寬限期只繳息，之後本息平均攤還；總利息是兩段相加", function () {
  var s = C.amortize(1000000, 0.02835, 36, 108, 0.03085);
  assert.strictEqual(s.graceMonthly, 2570.83);
  assert.strictEqual(s.monthly, C.monthlyPayment(1000000, 0.02835, 108));
  assert.strictEqual(s.graceInterestTotal, 92550); // 1,000,000 × 3.085% ÷ 12 × 36，用未捨入的月息算
  assert.strictEqual(s.totalInterest, Math.round((s.graceInterestTotal + s.amortizeInterestTotal) * 100) / 100);
});

check("貸款比較：先看月付負擔再比總利息；信貸一律用下限 +3 個百分點的保守值", function () {
  // 有月收入 55,000：信貸保守月付約 14,417（26%，黃燈），教育部 10,502（19%，綠燈）→ 教育部排第一，
  // 雖然沒填家庭年收入時教育部的總利息比較高。
  var none = C.compareLoans({ amountTwd: 1000000, moe: C.moeLoanInput({ degree: "master" }), courseMonths: 12, incomeMonthly: 55000 });
  assert.strictEqual(none.ok, true);
  assert.deepStrictEqual(none.options.map(function (o) { return o.id; }), ["moe-study-abroad", "personal-unsecured"]);
  var moe = byId(none.options, "moe-study-abroad");
  var personal = byId(none.options, "personal-unsecured");
  assert.strictEqual(moe.dsr.light, "green");
  assert.strictEqual(personal.stress.dsr.light, "yellow");
  assert.ok(personal.stress.totalInterestStudent < moe.totalInterestStudent, "總利息信貸較少，但月付負擔優先");
  assert.strictEqual(personal.rateIsFloor, true);
  assert.strictEqual(personal.stress.rate, 0.05598);
  assert.ok(personal.totalInterestStudent < personal.stress.totalInterestStudent, "排序用保守值，不用拿不到的下限");
  assert.strictEqual(personal.graceMonths, 0);
  assert.ok(personal.notes.some(function (n) { return n.indexOf("DBR 22 倍") >= 0; }));
  assert.ok(moe.notes.some(function (n) { return n.indexOf("家庭年收入沒填") >= 0; }), "沒填收入要提醒補貼先以 0 計");
  assert.ok(none.rankingBasis.indexOf("先比月付負擔（負擔比燈號 綠 → 黃 → 紅），同燈號再比學生實際負擔的總利息") >= 0);

  // 同燈號才比總利息：月收入很高時兩個都是綠燈，信貸保守總利息較少就排前面。
  var rich = C.compareLoans({ amountTwd: 1000000, moe: C.moeLoanInput({ degree: "master" }), incomeMonthly: 200000 });
  assert.ok(rich.options.every(function (o) { return (o.stress || o).dsr.light === "green"; }));
  assert.deepStrictEqual(rich.options.map(function (o) { return o.id; }), ["personal-unsecured", "moe-study-abroad"]);

  // 沒有月收入：判斷不了燈號，先比月付（信貸保守月付較高）→ 教育部排第一。
  var noIncome = C.compareLoans({ amountTwd: 1000000, moe: C.moeLoanInput({ degree: "master" }) });
  assert.deepStrictEqual(noIncome.options.map(function (o) { return o.id; }), ["moe-study-abroad", "personal-unsecured"]);
  assert.ok(noIncome.rankingBasis.indexOf("先比月付，再比學生實際負擔的總利息") >= 0);
});

check("貸款比較：同額比較——缺口超過部分方案上限時，都用借得到的最小金額算；最多可借與不足額另列", function () {
  var cmp = C.compareLoans({ amountTwd: 1500000, moe: C.moeLoanInput({ degree: "master" }), courseMonths: 24, incomeMonthly: 55000 });
  var moe = byId(cmp.options, "moe-study-abroad");
  var personal = byId(cmp.options, "personal-unsecured");
  assert.strictEqual(cmp.compareAmountTwd, 1000000);
  assert.strictEqual(moe.loanAmount, 1000000);
  assert.strictEqual(personal.loanAmount, 1000000);
  assert.strictEqual(moe.maxLoanTwd, 1200000);
  assert.strictEqual(moe.shortfall, 300000);
  assert.strictEqual(personal.maxLoanTwd, 1000000);
  assert.strictEqual(personal.shortfall, 500000);
  assert.ok(cmp.rankingBasis.indexOf("每個方案都借同樣的 NT$1,000,000") >= 0);
  assert.ok(cmp.note.indexOf("用每個方案都借得到的金額比較") >= 0);
  assert.ok(moe.notes.some(function (n) { return n.indexOf("第一年最多撥貸 NT$600,000") >= 0; }));
  var oneYear = C.compareLoans({ amountTwd: 1500000, courseMonths: 12 });
  assert.ok(!byId(oneYear.options, "moe-study-abroad").notes.some(function (n) { return n.indexOf("第一年") >= 0; }));
  // 缺口在所有上限內：每個方案都借全額，不另列最多可借。
  var small = C.compareLoans({ amountTwd: 800000 });
  assert.strictEqual(small.compareAmountTwd, 800000);
  small.options.forEach(function (o) { assert.strictEqual(o.loanAmount, 800000); assert.strictEqual(o.shortfall, 0); });
});

check("貸款比較：家庭年收入超過 200 萬就排除教育部貸款，除非 2 人以上同時出國", function () {
  var rich = C.compareLoans({ amountTwd: 800000, moe: C.moeLoanInput({ degree: "master", familyIncomeTwd: 2500000 }) });
  assert.deepStrictEqual(rich.options.map(function (o) { return o.id; }), ["personal-unsecured"]);
  assert.strictEqual(rich.excluded[0].id, "moe-study-abroad");
  var siblings = C.compareLoans({ amountTwd: 800000, moe: C.moeLoanInput({ degree: "master", familyIncomeTwd: 2500000, siblingsAbroad: 2 }) });
  assert.strictEqual(siblings.excluded.length, 0);
  assert.strictEqual(C.moeLoanInput({ degree: "master", familyIncomeTwd: 2500000, siblingsAbroad: 2 }).eligible, true);
  var subsidy = C.compareLoans({ amountTwd: 800000, moe: C.moeLoanInput({ degree: "master", familyIncomeTwd: 1000000 }) });
  assert.strictEqual(byId(subsidy.options, "moe-study-abroad").studentGraceMonthly, 0);
});

check("貸款比較：缺口未知或不需要貸款時不比較，不把空白當 0", function () {
  assert.strictEqual(C.compareLoans({ amountTwd: null }).ok, false);
  assert.ok(C.compareLoans({ amountTwd: 0 }).error.indexOf("不需要貸款") >= 0);
});

check("情境模擬：利率 +1 個百分點只改月付，不改總成本與缺口；每列都有燈號", function () {
  var plan = C.calculatePlan({
    fees: [{ id: "tuition", name: "學費", amount: 1000000, currency: "TWD", inclusion: "extra", required: true }],
    fxRate: 41,
    reserveRate: 0,
    funds: { savings: 0, family: 0, scholarship: 0 },
    loan: C.moeLoanInput({ degree: "master" }),
    incomeMonthly: 55000,
  });
  var sim = C.simulateScenarios(plan, { reviewVerdict: "PASS" });
  var base = byId(sim.scenarios, "baseline");
  var up = byId(sim.scenarios, "rate-up");
  assert.strictEqual(up.label, "貸款利率 +1 個百分點");
  assert.strictEqual(up.annualRate, 0.03835);
  assert.strictEqual(up.finalTotal, base.finalTotal);
  assert.strictEqual(up.confirmedGap, base.confirmedGap);
  assert.strictEqual(up.monthlyPayment, C.monthlyPayment(1000000, 0.03835, 108));
  assert.ok(up.delta.monthlyPayment > 0);
  sim.scenarios.forEach(function (s) { assert.ok(s.dsr && s.dsr.light); });
  assert.strictEqual(C.simulateScenarios(plan, { rateShockPp: 0 }).ok, false);
});

check("結匯申報：單筆達 50 萬元提醒要填申報書、不得拆單；未達不提醒", function () {
  var big = C.fxSettlement(12196, 41);
  assert.strictEqual(big.amountTwd, 500036);
  assert.strictEqual(big.needsDeclaration, true);
  assert.ok(big.note.indexOf("不得拆單") >= 0);
  assert.strictEqual(C.fxSettlement(12000, 41).needsDeclaration, false);
  assert.strictEqual(C.fxSettlement(null, 41), null);
});

check("匯率快照：數值標示意；匯率對得上才帶進情境 JSON，自己改匯率就不帶", function () {
  var snap = C.fxSnapshot("fx_20261202_1000", "GBP");
  assert.strictEqual(snap.rate, 41.2);
  assert.strictEqual(snap.isEstimate, true);
  assert.strictEqual(C.fxSnapshot("nope"), null);
  function scenarioAt(fx) {
    var plan = C.calculatePlan({
      fees: [{ id: "tuition", name: "學費", amount: 100, currency: "GBP", inclusion: "extra", required: true }],
      fxRate: fx, reserveRate: 0, funds: {}, fxSnapshot: snap,
    });
    return C.toScenario(plan);
  }
  assert.strictEqual(scenarioAt(41.2).fx_snapshot_id, "fx_20261202_1000");
  assert.strictEqual(scenarioAt(41.2).fx_as_of, "2026-12-02T10:00:00+08:00");
  assert.strictEqual(scenarioAt(41).fx_snapshot_id, null);
});

check("說明文字：「保證」「一定」被擋，「不保證」「不一定」可以", function () {
  assert.strictEqual(Base.verifySummary("這筆貸款保證核貸。").ok, false);
  assert.strictEqual(Base.verifySummary("你一定拿得到。").ok, false);
  assert.strictEqual(Base.verifySummary("試算結果不保證核貸，也不一定適用。").ok, true);
});

check("說明文字：沒通過檢查會帶著問題重寫，最多重試 2 次，仍不過才退回模板", function () {
  var agent = Base.makeAgent({
    id: "test", module: "C", title: "測試",
    compute: function () { return { data: {}, template: "這是規則模板。" }; },
  });
  var prompts = [];
  function model(replies) {
    return {
      provider: "fake",
      generateSync: function (req) { prompts.push(req.prompt); return replies.shift(); },
    };
  }
  var ok = agent.runSync({}, { model: model(["保證核貸。", "試算不保證核貸。"]) });
  assert.strictEqual(ok.attempts, 2);
  assert.strictEqual(ok.summary, "試算不保證核貸。");
  assert.ok(prompts[1].indexOf("上一版沒有通過檢查") >= 0 && prompts[1].indexOf("保證") >= 0);
  var bad = agent.runSync({}, { model: model(["一定過。", "一定過。", "一定過。", "不會用到"]) });
  assert.strictEqual(bad.attempts, 3);
  assert.strictEqual(bad.summary_rejected, true);
  assert.strictEqual(bad.summary, "這是規則模板。");
});

check("畫面 C 頁：KPI 不重複；下一步列出校保並可跳到欄位；有貸款比較與結匯提醒", function () {
  var app = loadApp();
  var html = app.html("c-results");
  assert.ok(html.indexOf("<span>暫估總額</span>") < 0, "暫估總額和已知小計一樣，不再重複");
  assert.ok(html.indexOf("<span>暫估缺口（不是確定值）</span>") >= 0);
  assert.ok(html.indexOf("若只看已知名目") < 0);
  assert.ok(html.indexOf("<h3>下一步</h3>") >= 0);
  assert.ok(html.indexOf('data-focus="ins-flag"') >= 0);
  assert.ok(html.indexOf('data-focus="family-income"') >= 0);
  assert.ok(html.indexOf("<h3>貸款方案比較</h3>") >= 0);
  assert.ok(html.indexOf("教育部留學貸款") >= 0 && html.indexOf("一般信用貸款") >= 0);
  assert.ok(html.indexOf("不是確定值") >= 0);
  assert.ok(html.indexOf("結匯申報") >= 0 && html.indexOf("不得拆單") >= 0);
  assert.ok(html.indexOf("利率 +1 個百分點") >= 0);
});

check("畫面 C 頁：選家庭年收入後不再提醒；超過 200 萬時比較表排除教育部，勾 2 人出國就恢復", function () {
  var app = loadApp();
  app.set("family-income", "1140000");
  assert.ok(app.html("c-results").indexOf('data-focus="family-income"') < 0);
  app.set("family-income", "2000001");
  var html = app.html("c-results");
  assert.ok(html.indexOf("不符資格</span> 教育部留學貸款") >= 0);
  assert.ok(html.indexOf('data-focus="siblings"') >= 0);
  app.set("siblings", true);
  assert.ok(app.html("c-results").indexOf("不符資格</span> 教育部留學貸款") < 0);
});

check("畫面 C 頁：選匯率快照會換匯率並寫進 JSON；自己改匯率就解除快照", function () {
  var app = loadApp();
  app.set("fx-snapshot", "fx_20261202_1000");
  assert.strictEqual(app.value("fx"), "41.2");
  var html = app.html("c-results");
  assert.ok(html.indexOf("&quot;fx_snapshot_id&quot;: &quot;fx_20261202_1000&quot;") >= 0 || html.indexOf('"fx_snapshot_id": "fx_20261202_1000"') >= 0);
  assert.ok(html.indexOf("快照 fx_20261202_1000") >= 0);
  app.set("fx", "42");
  assert.strictEqual(app.value("fx-snapshot"), "");
  assert.ok(app.html("c-results").indexOf("沒有鎖快照") >= 0);
});

if (process.exitCode) console.error("\nC agent_c port tests failed.");
else console.log("\nAll " + passed + " C agent_c port tests passed.");
