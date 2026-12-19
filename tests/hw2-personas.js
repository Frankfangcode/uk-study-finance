/**
 * 原稿的 10 個測試畫像（A 第十一節、B 第七節）：含缺欄位、拒絕授權、改條件三類。
 * 預期答案是照 data/ 的原始門檻與費用人工推的（算式寫在旁邊），不是抄程式的輸出。從第一題走到結果，不呼叫外部服務。
 * 門檻：差距＝平均 − 該校門檻上限；0–3 要拚一下、3–8 差不多、8 以上把握較大；低於下限不列。
 */
"use strict";
const assert = require("assert");
const A = require("../system/a/agent.js");
const BEngine = require("../system/b/engine.js");

const data = BEngine.loadData();
const d = { today: "2026-12-19", data: data };
const BASE = { school: "國立政治大學 資訊管理學系", grade: { scale: "100", number: 82 }, language: "none", field: ["data science"], budget: 3300000, own: 300000, family: 1000000 };

async function run(p) {
  p = Object.assign({}, BASE, p);
  const plan = A.createPlan(), asked = [];
  await A.handle(plan, { type: "start" }, d);
  await A.handle(plan, { type: "consent", level: 1, choice: "grant_form" }, d);
  const answers = { "academic.grade": p.grade, "academic.language_test": p.language, "goal.countries": "UK", "goal.field_tags": p.field, "goal.intake": "2027-09", "finance.budget_cap_twd": p.budget, "finance.own_funds_twd": p.own, "finance.family_support_twd": p.family };
  for (let i = 0; i < 20 && ["PRESENT", "HUMAN"].indexOf(plan.state) === -1; i++) {
    if (plan.state === "CONSENT") { await A.handle(plan, { type: "consent", level: 2, choice: p.refuse ? "refuse" : "grant" }, d); continue; }
    const path = plan.asked[0];
    asked.push(path);
    if (p.missing === path && asked.filter(function (x) { return x === path; }).length === 1) { await A.handle(plan, { type: "message", text: "嗯…" }, d); continue; }
    await A.handle(plan, path === "academic.university" ? { type: "message", text: p.school } : { type: "choice", path: path, value: answers[path] }, d);
  }
  return { plan: plan, asked: asked, r: plan.report };
}
function tier(r, id) { const c = r.candidates.concat(r.presessional).find(function (x) { return x.program_id === id; }); return c ? c.tier : null; }
function out(r, id) { return r.excluded.some(function (x) { return x.program_id === id; }); }

const PERSONAS = [
  ["1 政大資管 82 分想讀資料科學：三級都有，每個數字都有來源", {}, function (x) {
    assert.strictEqual(tier(x.r, "exe-msc-ads"), "safety", "82−70＝12");
    assert.strictEqual(tier(x.r, "bath-msc-ds"), "match", "82−75＝7");
    assert.strictEqual(tier(x.r, "ucl-msc-ds"), "reach", "82−80＝2");
    const s = x.r.finance.schools.find(function (y) { return y.school_id === "exe-msc-ads"; });
    assert.strictEqual(s.reference.total_cost_twd, 2058871, "(30100+1203×12+558+1164)×41.2=1,905,829.6；+55,000；×1.05");
    x.r.candidates.forEach(function (c) { const y = x.r.finance.schools.find(function (z) { return z.school_id === c.program_id; }); if (c.budget.estimate_twd) assert.strictEqual(c.budget.estimate_twd, y.reference.total_cost_twd, "貓頭鷹和松鼠要是同一個總額"); });
    assert.strictEqual(s.reference.gap_twd, 758871, "2,058,871−1,300,000");
    x.r.candidates.forEach(function (c) { if (c.cost.items.tuition.amount != null) assert.ok(/^https?:/.test(c.cost.items.tuition.source_url) && c.cost.items.tuition.updated_at, c.program_id); });
  }],
  ["2 62 分：最低門檻都沒到的學校一個都不能進清單", { grade: { scale: "100", number: 62 } }, function (x) {
    ["exe-msc-ads", "exe-msc-ds", "bath-msc-ds", "ucl-msc-ds", "shef-msc-ds"].forEach(function (id) { assert.ok(out(x.r, id), id + "：62 低於 65 以上的門檻"); });
  }],
  ["3 雅思 6.0：要 6.5 的拿掉，曼徹斯特（最低 6.0 可讀語言班）放語言班區", { language: 6 }, function (x) {
    ["uog-msc-dsai", "bath-msc-ds", "leeds-msc-dsa", "ncl-msc-ds"].forEach(function (id) { assert.ok(out(x.r, id), id); });
    assert.ok(x.r.presessional.some(function (c) { return c.program_id === "man-msc-dsai-bm"; }));
    assert.strictEqual(tier(x.r, "exe-msc-ads"), "safety", "官網沒寫雅思分數的不淘汰，標待確認");
  }],
  ["4 雅思 6.5 想讀商業分析：UCL 要 7.0 拿掉，巴斯 6.5 留著", { language: 6.5, field: ["business analytics"] }, function (x) {
    assert.ok(out(x.r, "ucl-msc-ba"));
    assert.strictEqual(tier(x.r, "bath-msc-ba"), "match");
  }],
  ["5 預算 180 萬：全部超出（最便宜的也要 196 萬），放寬到 198 萬以內並寫出超出多少", { budget: 1800000 }, function (x) {
    assert.ok(x.r.relax_log.some(function (l) { return l.relaxed === "budget"; }));
    assert.ok(x.r.candidates.length > 0 && x.r.candidates.every(function (c) { return c.budget.status !== "within"; }), "一所都不在預算內");
    assert.ok(out(x.r, "exe-msc-ads"), "艾希特 2,058,871 超過放寬後的 1,980,000");
    x.r.candidates.forEach(function (c) { if (c.budget.estimate_twd) assert.ok(c.budget.estimate_twd <= 1980000, c.program_id + " " + c.budget.estimate_twd); if (c.budget.status === "over") assert.ok(/超出預算/.test(c.notes.join())); });
  }],
  ["6 GPA 3.6／4.0：不自己換算成百分制；曼徹斯特 3.0 有過，只公布百分制的標待確認", { grade: { scale: "4.0", number: 3.6 } }, function (x) {
    assert.strictEqual(tier(x.r, "man-msc-dsai-bm"), "pending");
    assert.strictEqual(tier(x.r, "exe-msc-ads"), "pending");
    assert.strictEqual(x.plan.profile.academic.percentage_avg, undefined);
  }],
  ["7 中文系 85 分：收文科的進清單，限理工的不進", { school: "國立政治大學 中國文學系", grade: { scale: "100", number: 85 } }, function (x) {
    assert.strictEqual(tier(x.r, "exe-msc-ds"), "safety", "收 humanities，85−65");
    assert.ok(out(x.r, "exe-msc-ads"), "只收電腦、數學、統計、自然科學");
    assert.ok(out(x.r, "ucl-msc-ds"));
  }],
  ["8 缺欄位：成績答不出來就再問一次，補了才往下", { missing: "academic.grade" }, function (x) {
    assert.strictEqual(x.asked.filter(function (p) { return p === "academic.grade"; }).length, 2, x.asked.join("、"));
    assert.strictEqual(x.plan.state, "PRESENT");
  }],
  ["9 拒絕提供財務資料：只有學校和公開費用，不算缺口", { refuse: true }, function (x) {
    assert.ok(x.r.public_only && !x.r.finance && !x.r.products && !x.r.funds);
    assert.ok(x.r.candidates.length >= 6);
    assert.strictEqual(x.plan.profile.finance.own_funds_twd, undefined);
  }],
  ["10 改條件：自備款以外的不重選校；只看倫敦太少會放寬；不要倫敦就沒有倫敦", {}, async function (x) {
    const runs = function () { const t = x.plan.trace.filter(function (y) { return y.step === "dispatch"; }).map(function (y) { return y.detail; }); x.plan.trace.length = 0; return t.join(""); };
    runs();
    await A.handle(x.plan, { type: "adjust", path: "cards", value: 1 }, d);
    assert.strictEqual(runs(), "D", "只影響付款工具");
    await A.handle(x.plan, { type: "adjust", path: "city", value: "no_london" }, d);
    assert.strictEqual(runs(), "BCD");
    assert.ok(x.plan.report.candidates.every(function (c) { return !c.in_london; }));
    await A.handle(x.plan, { type: "adjust", path: "city", value: "london" }, d);
    assert.ok(x.plan.report.relax_log.some(function (l) { return l.relaxed === "city"; }), "倫敦只有 3 個學程，不到 6 個");
    assert.strictEqual(x.plan.revision, 4);
  }],
];

(async function () {
  let failed = 0;
  for (const p of PERSONAS) {
    try {
      const x = await run(p[1]);
      assert.strictEqual(x.plan.state, "PRESENT", "要走到結果");
      await p[2](x);
      assert.ok(x.plan.review.review_status === "PASS" && x.plan.review.audit_log_id, "呈現的內容都要通過烏龜並有檢查編號");
      console.log("PASS  測試畫像 " + p[0]);
    } catch (err) { failed += 1; console.log("FAIL  測試畫像 " + p[0] + "\n      " + String(err && err.stack || err).split("\n").slice(0, 3).join("\n      ")); }
  }
  if (failed) process.exit(1);
})();
