/**
 * B｜選校獎學金 Agent（原稿 B 第三節「執行順序」）。
 * 固定順序的工作流程＋四處 Agentic 模式：
 *   - 重新規劃：候選不到 6 個時放寬一個條件回到篩選，最多 2 輪；語言、成績、主修不放寬。
 *   - 自我檢查：來源自檢，不通過的欄位改標「待確認」。
 *   - 模型：寫分層理由（只能引用工具算出的數字，數字核對不過就改用規則句型）。
 *   - 人在迴圈：放寬紀錄與預計語言分數的結果都揭露給學生。
 */
"use strict";

const E = require("./engine.js");
const CTools = require("../../modules/c/tools.js");
const Base = require("../../agents/base.js");
const Contract = require("../contract.js");

const MIN_CANDIDATES = 6;
const MAX_RELAX_ROUNDS = 2;
const BUDGET_RELAX_PCT = 10;

function fxFor(snapshotId) {
  const out = CTools.callTool("B", "fx_rate", { currency: "GBP", snapshot_id: snapshotId || undefined });
  return { rate: out.rate, snapshot_id: out.fx_snapshot_id, as_of: out.as_of || null, is_estimate: !!out.is_estimate, source_url: out.source_url || null };
}

/** 一個學程走完硬條件，回傳是否進清單與原因。relax：已放寬的條件。 */
function evaluateProgram(program, projection, ctx, relax) {
  const academic = projection.academic || {};
  const goal = projection.goal || {};
  const reasons = [];
  const grade = E.convertGrade(academic, program.school_id, program.degree_class_required, ctx.data);
  if (grade.status === "not_listed") return { excluded: true, reasons: [grade.note], grade: grade };
  if (grade.status === "ok" && !grade.meets) return { excluded: true, reasons: [grade.gpa_rule ? "GPA " + grade.student_pct + " 未達最低考慮門檻 " + grade.threshold : "成績 " + grade.student_pct + "% 未達門檻 " + grade.threshold + "%（" + grade.degree_class + "）"], grade: grade };
  const english = E.englishCheck(program, academic);
  if (english.zone === "excluded") return { excluded: true, reasons: [english.note], grade: grade, english: english };
  const major = E.majorCheck(program, academic);
  if (!major.ok) return { excluded: true, reasons: [major.note], grade: grade, english: english, major: major };
  const city = E.cityAllowed(program, goal, relax.city);
  if (!city.ok) return { excluded: true, relaxable: "city", reasons: [city.reason], grade: grade, english: english, major: major };
  const cost = E.estimateCost(program, ctx.data);
  const budget = E.budgetCheck(cost, (projection.finance || {}).budget_cap_twd, ctx.fx.rate);
  let overBudgetRelaxed = false;
  if (budget.status === "over") {
    const limit = budget.budget_twd * (1 + BUDGET_RELAX_PCT / 100);
    if (!(relax.budget && budget.estimate_twd <= limit)) {
      return { excluded: true, relaxable: "budget", reasons: ["估算約 NT$" + budget.estimate_twd.toLocaleString("en-US") + "，超出預算 NT$" + budget.over_twd.toLocaleString("en-US")], grade: grade, english: english, major: major, cost: cost, budget: budget };
    }
    overBudgetRelaxed = true;
  }
  const tier = E.tierOf(grade, academic);
  if (grade.status !== "ok") reasons.push(grade.note);
  if (grade.range_note) reasons.push(grade.range_note);
  if (english.status !== "ok") reasons.push(english.note);
  if (major.status !== "ok") reasons.push(major.note);
  if (overBudgetRelaxed) reasons.push("超出預算 NT$" + budget.over_twd.toLocaleString("en-US") + "（放寬預算 " + BUDGET_RELAX_PCT + "% 後納入）");
  if (relax.city && (goal.city_preference || {}).exclude) {
    const before = E.cityAllowed(program, goal, false);
    if (!before.ok) reasons.push(before.reason + "（放寬城市後納入）");
  }
  return { excluded: false, zone: english.zone, tier: tier || "pending", grade: grade, english: english, major: major, cost: cost, budget: budget, notes: reasons };
}

function candidateFrom(program, result, projection, ctx) {
  const scholarships = E.matchScholarships(projection, program, ctx.data, ctx.today);
  return {
    program_id: program.program_id,
    school_id: program.school_id,
    school_name: program.school_name,
    school_name_zh: program.school_name_zh,
    program_name: program.program_name,
    program_name_zh: program.program_name_zh,
    city: program.city,
    in_london: !!program.in_london,
    intake: program.intake,
    duration_months: program.duration_months,
    url: program.tuition && program.tuition.source_url,
    tier: result.tier,
    tier_label: E.TIER_LABEL[result.tier],
    zone: result.zone,
    grade: result.grade,
    english: result.english,
    major: result.major,
    cost: result.cost,
    budget: result.budget,
    notes: result.notes,
    scholarships: scholarships,
    timeline: E.timeline(program, scholarships, ctx.data),
    reason: null,
    reason_by: null,
  };
}

/** 規則句型：模型不可用或數字核對不過時用。只放工具算出的數字。 */
function templateReason(c) {
  const g = c.grade || {};
  const parts = [];
  if (g.status === "ok") parts.push("你的平均 " + g.student_pct + "%，這所學校對你學校的 " + g.degree_class + " 門檻是 " + g.threshold + "%，差距 " + g.gap + " 分，所以列為" + c.tier_label);
  else parts.push("成績門檻待確認（" + (g.note || "資料不足") + "），先列為待確認");
  if (c.budget && c.budget.status === "within") parts.push("學費、生活費、簽證費與 IHS 合計約 NT$" + c.budget.estimate_twd.toLocaleString("en-US") + "，在預算內");
  else if (c.budget && c.budget.status === "over") parts.push("學費、生活費、簽證費與 IHS 合計約 NT$" + c.budget.estimate_twd.toLocaleString("en-US") + "，超出預算 NT$" + c.budget.over_twd.toLocaleString("en-US"));
  else if (c.budget && c.budget.status === "undetermined") parts.push("預算未能判定");
  return parts.join("；");
}

async function writeReasons(candidates, model) {
  for (const c of candidates) {
    c.reason = templateReason(c);
    c.reason_by = "rule";
  }
  if (!model || !candidates.length) return;
  const facts = candidates.map(function (c) {
    return { program_id: c.program_id, school: c.school_name_zh, program: c.program_name_zh, tier: c.tier_label, grade: c.grade, english: c.english && c.english.note, major: c.major && c.major.note, budget: c.budget, notes: c.notes };
  });
  let out;
  try {
    out = await model.json({
      system: Base.SYSTEM_PROMPT + "\n你是 B 選校獎學金 Agent，替每個候選學程寫一句分層理由（30 到 70 字），讀者是準備去英國讀碩士的台灣學生。只能引用提供的數字，不可自行計算或估計。",
      messages: [{ role: "user", content: "候選學程與工具結果：\n" + JSON.stringify(facts) }],
      schema: { type: "object", properties: { reasons: { type: "array", items: { type: "object", properties: { program_id: { type: "string" }, reason: { type: "string" } }, required: ["program_id", "reason"], additionalProperties: false } } }, required: ["reasons"], additionalProperties: false },
      effort: "low",
    });
  } catch (err) {
    return;
  }
  (out.reasons || []).forEach(function (r) {
    const c = candidates.find(function (x) { return x.program_id === r.program_id; });
    if (!c) return;
    const fact = facts.find(function (f) { return f.program_id === r.program_id; });
    const check = Base.verifySummary(r.reason, { facts: fact });
    if (check.ok) {
      c.reason = r.reason;
      c.reason_by = "model";
    } else {
      c.reason_rejected = check.problems;
    }
  });
}

/**
 * 執行 B。ctx：{ plan_id, revision, data, model, fx_snapshot_id, today }
 * projection：A 依欄位分配表交給 B 的畫像子集。
 */
async function run(projection, ctx) {
  const data = ctx.data || E.loadData();
  const fx = fxFor(ctx.fx_snapshot_id);
  const today = ctx.today || new Date().toISOString().slice(0, 10);
  const inner = { data: data, fx: fx, today: today };
  const pool = E.queryPrograms(projection, data);
  const relaxOrder = ((projection.goal || {}).relax_order || ["city", "budget"]).filter(function (r) { return r === "city" || r === "budget"; });
  const relax = { city: false, budget: false };
  const relaxLog = [];
  let evaluated;
  let round = 0;
  while (true) {
    evaluated = pool.map(function (p) { return { program: p, result: evaluateProgram(p, projection, inner, relax) }; });
    const main = evaluated.filter(function (e) { return !e.result.excluded && e.result.zone === "main"; });
    if (main.length >= MIN_CANDIDATES || round >= MAX_RELAX_ROUNDS) break;
    const nextRelax = relaxOrder.find(function (r) { return !relax[r] && evaluated.some(function (e) { return e.result.relaxable === r; }); });
    if (!nextRelax) break;
    relax[nextRelax] = true;
    round += 1;
    relaxLog.push({ round: round, relaxed: nextRelax, label: nextRelax === "city" ? "放寬城市偏好" : "納入超出預算 " + BUDGET_RELAX_PCT + "% 以內的學程", before: main.length });
  }
  const kept = evaluated.filter(function (e) { return !e.result.excluded; }).map(function (e) { return candidateFrom(e.program, e.result, projection, inner); });
  const main = kept.filter(function (c) { return c.zone === "main"; });
  const presessional = kept.filter(function (c) { return c.zone === "presessional"; });
  const excluded = evaluated.filter(function (e) { return e.result.excluded; }).map(function (e) {
    return { program_id: e.program.program_id, school_name_zh: e.program.school_name_zh, program_name_zh: e.program.program_name_zh, reasons: e.result.reasons };
  });
  await writeReasons(kept, ctx.model);
  const sourceProblems = E.checkSources(kept, today);
  const tiersCovered = ["reach", "match", "safety"].filter(function (t) { return main.some(function (c) { return c.tier === t; }); });
  const reminders = [];
  if (main.length < MIN_CANDIDATES) reminders.push("候選不足：放寬 " + relaxLog.length + " 輪後主清單只有 " + main.length + " 個學程（目標 " + MIN_CANDIDATES + " 個）");
  if (tiersCovered.length < 3 && main.length) {
    reminders.push(tiersCovered.length ? "三層沒有都涵蓋：目前只有" + tiersCovered.map(function (t) { return E.TIER_LABEL[t]; }).join("、") : "三層都還不能判定：成績門檻或百分制平均待確認");
  }
  if (((projection.academic || {}).language_test || {}).is_expected) reminders.push("語言成績是預計分數，篩選結果待語言成績確認");
  const sources = [];
  kept.forEach(function (c) {
    Object.keys(c.cost.items).forEach(function (k) {
      const it = c.cost.items[k];
      if (it && it.source_url) sources.push({ field: c.program_id + "." + k, url: it.source_url, updated_at: it.updated_at || null });
    });
    if (c.grade && c.grade.source_url) sources.push({ field: c.program_id + ".grade_threshold", url: c.grade.source_url, updated_at: c.grade.updated_at || null });
  });
  const payload = {
    candidates: main,
    presessional: presessional,
    excluded: excluded,
    relax_log: relaxLog,
    reminders: reminders,
    source_problems: sourceProblems,
    fx: fx,
    cost_json: kept.map(E.toCostJson),
  };
  return Contract.envelope({
    plan_id: ctx.plan_id,
    revision: ctx.revision,
    agent: "B",
    status: main.length >= MIN_CANDIDATES ? "ok" : "insufficient",
    payload: payload,
    assumptions: ["生活費以英國簽證財力門檻當保守起點", "預算比對不含校方強制保險與機票", "分層界線（3 分、8 分）是初始假設"],
    sources: sources,
    ai_generated: kept.some(function (c) { return c.reason_by === "model"; }),
  });
}

module.exports = { run: run, evaluateProgram: evaluateProgram, templateReason: templateReason, MIN_CANDIDATES: MIN_CANDIDATES };
