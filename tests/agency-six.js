"use strict";
const assert = require("node:assert/strict");
const B = require("../modules/b/programmes");
const G = require("../modules/guided/flow");
const C = require("../modules/c/engine");
const data = require("../system/b/engine").loadData();
const Guide = require("../system/a/guide");
const D = require("../shared/departure");
const L = require("../shared/presession");
const catalog = require("../shared/presession-data");
function check(name, fn) {
  fn();
  console.log("PASS  " + name);
}
B.register(data);
const programs = B.list(),
  state = G.demoState();
check("引導版共用 20 校 47 學程，44 個可試算，未知訂金及學費保留空值", () => {
  assert.equal(new Set(programs.map((x) => x.school_id)).size, 20);
  assert.equal(programs.length, 47);
  assert.equal(programs.filter((p) => p.deposit.amount == null).length, 35);
  assert.equal(programs.filter((p) => p.tuition.amount == null).length, 3);
  for (const p of programs.filter((p) => p.tuition.amount)) assert.equal(G.evaluate(state, p.key).ok, true, p.key);
});
check("百分制能分三層，同制度 GPA 只核對門檻", () => {
  const ranks = programs.map((p) => B.classify(p, { university: "政大", grade: "84" }));
  for (const tier of ["保底", "適中", "夢幻"]) assert.ok(ranks.some((r) => r.startsWith(tier)));
  const m = programs.find((p) => p.school_id === "manchester");
  assert.match(B.classify(m, { university: "政大", scale: "4.0", gpa: "3.6" }), /已達 GPA/);
  assert.equal(B.classify(m, { university: "政大", grade: "90" }), "待確認");
});
check("存款首尾共 28 天，結算日 31 天邊界、跨閏日與無效日期", () => {
  const w = D.windowFor("2027-08-01");
  assert.equal(w.start, "2027-07-04");
  assert.equal(w.end, "2027-07-31");
  assert.equal(w.earliest, "2027-07-01");
  assert.equal(D.windowFor(w.submit, w.earliest).start, "2027-06-04");
  assert.ok(D.windowFor(w.submit, "2027-06-30").error);
  assert.ok(D.windowFor(w.submit, "2027-08-02").error);
  assert.equal(D.windowFor("2028-03-28").start, "2028-02-29");
  assert.equal(D.windowFor("2027-02-29"), null);
});
check("CAS 與住宿訂金明示假設，提醒依實際日期排序", () => {
  const items = D.milestones("2027-08-01", "2027-07-01");
  assert.deepEqual(
    items.map((x) => x.date),
    items.map((x) => x.date).sort()
  );
  for (const k of ["CAS", "住宿訂金"]) assert.match(items.find((x) => x.text.includes(k)).text, /假設/);
});
check("語言班 17 校有報價，未核實班別及其他學年不套用", () => {
  assert.deepEqual(Object.keys(catalog).sort(), [...new Set(programs.map((x) => x.school_id))].sort());
  assert.equal(Object.values(catalog).filter((x) => x.courses.length).length, 17);
  assert.deepEqual(L.courses("bristol", "2028-09"), []);
  assert.equal(L.estimate({ weeks: 6, fee: null, weekly: 200 }), null);
  for (const x of Object.values(catalog)) assert.match(x.url, /^https:\/\//);
});
check("布里斯托預繳學費不重算，保留原本餘裕，UCL 線上只加申請費", () => {
  const [b, s] = L.courses("bristol", "2027-09");
  assert.equal(b.fee, b.deposit);
  assert.equal(s.fee, 3750);
  const x = L.estimate({ ...b, weekly: 200, fx: 40, total: 2000000, gap: -100000 });
  assert.deepEqual(x, { living: 2000, gbp: 8140, extra: 325600, total: 2325600, gap: 225600 });
  const u = L.courses("ucl", "2027-09")[0];
  assert.equal(L.estimate({ ...u, fee: 8000, weekly: L.weeklyCost(u, 1203) }).gbp, 8090);
  assert.equal(L.estimate({ ...b, weekly: 200, fx: 40, gap: -500000 }).gap, 0);
});
check("教育部貸款收入門檻、手足例外及寬限期利息", () => {
  const loan = (incomeBand, siblings) => G.loanFor({ ratePct: 2.835, termMonths: 72 }, { incomeBand, siblings });
  assert.equal(loan("").subsidyShare, 0);
  assert.equal(loan("1140000").subsidyShare, 1);
  assert.equal(loan("1200000").subsidyShare, 0.5);
  assert.equal(loan("2000000").eligible, true);
  assert.equal(loan("2000001").eligible, false);
  assert.equal(loan("2000001", "2").eligible, true);
  const s = G.demoState();
  assert.match(G.renderHtml(s), /確認資格與利息補助/);
  s.profile.incomeBand = "1140000";
  assert.equal(G.evaluate(s, "glasgow").plan.graceInterestStudentMonthly, 0);
  s.profile.incomeBand = "2000001";
  assert.doesNotMatch(G.renderHtml(s), /建議貸款/);
});
check("開戶文件與兩區財力基準，簽證存款不重複列為生活費", () => {
  assert.ok(D.bankItems.some((x) => x.includes("住址")));
  for (const [london, rate] of [
    [true, 1570],
    [false, 1203],
  ]) {
    const fees = C.buildStudentFees({
      london,
      courseLengthMonths: 12,
      livingMonthlyGbp: 1400,
      livingMonths: 12,
    }).fees;
    assert.ok(fees.find((x) => x.id === "living").note.includes("£" + rate + " × 9"));
    assert.equal(fees.find((x) => x.id === "living").amount, 16800);
    assert.equal(
      fees.some((x) => x.amount === rate * 9),
      false
    );
  }
});
(async () => {
  const heard = await Guide.listen(
    {
      has_plan: true,
      known: ["布里斯托大學"],
      text: "剛剛算的布里斯托大學，如果要多讀 10 週語言班，學費和生活費還要多準備多少？",
    },
    {}
  );
  assert.equal(heard.intent, "ask");
  assert.deepEqual(heard.facts, {});
  console.log("PASS  問英國語言班費用不會覆寫台灣母校");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
