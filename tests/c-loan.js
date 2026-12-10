/**
 * C 的貸款條件：教育部留學貸款（碩士）的額度上限、寬限期與兩段利率、寬限期利息補貼。
 * 規則與 agent_c（Python 版 C）的 params.py／fin_calc.py 相同，2026-12-09 查核。
 * 從 tests/acceptance.js 最後載入；也可以單獨跑 node tests/c-loan.js。
 */
var assert = require("assert");
var C = require("../engine.js");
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

// 只有一筆台幣學費、沒有可用資金：缺口就是學費，方便對數字。
function planWith(tuitionTwd, loan) {
  return C.calculatePlan({
    fees: [{ id: "tuition", name: "學費", amount: tuitionTwd, currency: "TWD", inclusion: "extra", required: true }],
    fxRate: 41,
    reserveRate: 0,
    funds: { savings: 0, family: 0, scholarship: 0 },
    loan: loan,
    incomeMonthly: 55000,
  });
}

check("教育部利率：寬限期內 3.085%、寬限期後 2.835%（郵政一年期定儲 1.685%＋加碼）", function () {
  assert.strictEqual(C.MOE_LOAN.graceRate, 0.03085);
  assert.strictEqual(C.MOE_LOAN.rate, 0.02835);
  var terms = C.moeLoanTerms("master");
  assert.strictEqual(terms.capTwd, 1200000);
  assert.strictEqual(terms.graceMonths, 36);
  assert.strictEqual(terms.termMonths, 108);
  assert.ok(/^https:\/\//.test(C.MOE_LOAN.sourceUrl));
});

check("額度上限：缺口 1,272,321 → 需要 1,280,000，但只能貸 1,200,000，不足 80,000 另列", function () {
  var plan = planWith(1272321, C.moeLoanInput({ degree: "master" }));
  assert.strictEqual(plan.complete, true);
  assert.strictEqual(plan.loanNeeded, 1280000);
  assert.strictEqual(plan.loanAmount, 1200000);
  assert.strictEqual(plan.loanShortfall, 80000);
  assert.ok(plan.loanNotes.some(function (n) { return n.indexOf("不足的 NT$80,000") >= 0; }), plan.loanNotes.join("；"));
  // 月付用上限後的金額算，不是用需要的金額。
  assert.strictEqual(plan.monthlyPayment, C.monthlyPayment(1200000, C.MOE_LOAN.rate, 108));
  var scenario = C.toScenario(plan, {});
  assert.strictEqual(scenario.loan_amount_twd, 1200000);
  assert.strictEqual(scenario.loan_shortfall_twd, 80000);
  assert.strictEqual(scenario.loan_cap_twd, 1200000);
});

check("沒給額度上限時照舊：不截斷、不出提醒（既有呼叫方式不受影響）", function () {
  var plan = planWith(1272321, { annualRate: 0.03, termMonths: 108, graceMonths: 0 });
  assert.strictEqual(plan.loanAmount, 1280000);
  assert.strictEqual(plan.loanShortfall, 0);
  assert.strictEqual(plan.loanNotes.length, 0);
  assert.strictEqual(plan.graceRate, 0.03, "沒給寬限期利率就沿用年利率");
});

check("寬限期：只繳息，用寬限期利率；攤還用寬限期後利率", function () {
  var plan = planWith(1000000, C.moeLoanInput({ degree: "master" }));
  assert.strictEqual(plan.loanAmount, 1000000);
  assert.strictEqual(plan.graceMonths, 36);
  assert.strictEqual(plan.graceInterestMonthly, Math.round(1000000 * 0.03085 / 12 * 100) / 100);
  assert.strictEqual(plan.monthlyPayment, C.monthlyPayment(1000000, 0.02835, 108));
});

check("寬限期利息補貼：沒填收入不算補貼；114 萬以下全額、120 萬以下半額、其餘自付", function () {
  assert.strictEqual(C.moeSubsidyShare(null), 0);
  assert.strictEqual(C.moeSubsidyShare(1140000), 1);
  assert.strictEqual(C.moeSubsidyShare(1200000), 0.5);
  assert.strictEqual(C.moeSubsidyShare(2000000), 0);
  var full = planWith(1000000, C.moeLoanInput({ degree: "master", familyIncomeTwd: 1140000 }));
  var half = planWith(1000000, C.moeLoanInput({ degree: "master", familyIncomeTwd: 1200000 }));
  var none = planWith(1000000, C.moeLoanInput({ degree: "master" }));
  assert.strictEqual(full.graceInterestStudentMonthly, 0);
  assert.strictEqual(half.graceInterestStudentMonthly, Math.round(none.graceInterestMonthly / 2 * 100) / 100);
  assert.strictEqual(none.graceInterestStudentMonthly, none.graceInterestMonthly);
});

check("家庭年收入超過 200 萬：提醒通常不符資格", function () {
  var plan = planWith(500000, C.moeLoanInput({ degree: "master", familyIncomeTwd: 2000001 }));
  assert.strictEqual(plan.loanEligible, false);
  assert.ok(plan.loanNotes.some(function (n) { return n.indexOf("不符教育部留學貸款申請資格") >= 0; }));
});

check("情境模擬也套額度上限：英鎊升值時貸款不超過 120 萬，不足額另列", function () {
  var plan = C.calculatePlan({
    fees: [{ id: "tuition", name: "學費", amount: 31000, currency: "GBP", inclusion: "extra", required: true }],
    fxRate: 41,
    reserveRate: 0,
    funds: { savings: 0, family: 0, scholarship: 0 },
    loan: C.moeLoanInput({ degree: "master" }),
  });
  var sim = C.simulateScenarios(plan, { reviewVerdict: "PASS" });
  var up = sim.scenarios.filter(function (s) { return s.id === "fx-up"; })[0];
  assert.strictEqual(up.loanAmount, 1200000);
  assert.ok(up.loanShortfall > 0);
});

check("畫面 C 頁：預設用教育部條件；愛丁堡缺口超過上限時直接提醒不足額", function () {
  var app = loadApp();
  assert.strictEqual(app.value("rate"), "0.02835");
  assert.strictEqual(app.value("grace-rate"), "0.03085");
  assert.strictEqual(app.value("grace"), "36");
  assert.strictEqual(app.value("term"), "108");
  assert.ok(app.html("c-results").indexOf("超過貸款額度上限") < 0, "格拉斯哥預設沒有超過上限");
  app.set("preset", "edinburgh");
  assert.ok(app.html("c-results").indexOf("超過貸款額度上限 NT$1,200,000") >= 0);
});

if (process.exitCode) console.error("\nC loan tests failed.");
else console.log("\nAll " + passed + " C loan tests passed.");
