/**
 * B｜選校獎學金的工具層（原稿 B 第三節「工具」）。全部是程式，不呼叫模型：
 *   query_programs、convert_grade、match_scholarships、estimate_cost、check_sources，另加分層、預算比對、時程。
 * 規則：查不到就是 null 並標「待確認」，不當成 0；學校不在台灣學校分級名單上一律標「不受理」。
 */
"use strict";

const fs = require("fs");
const path = require("path");
const C = require("../../modules/c/engine.js");
const TWD_EXPENSES = 55000, RESERVE_RATIO = 0.05; // 和 system/c/agent.js、modules/c/tools.js 的預設相同（測試會比對兩邊算出來一樣）

const DATA_DIR = path.join(__dirname, "..", "..", "data");
const { TIER_LABEL, TIER_BOUNDS, normalizeUniversity, convertGrade, tierOf } = require("./grading.js");
const STALE_DAYS = 365;

function readJson(file, fallback) {
  const full = path.join(DATA_DIR, file);
  if (!fs.existsSync(full)) return fallback;
  return JSON.parse(fs.readFileSync(full, "utf8"));
}

function loadData(overrides) {
  const data = {
    programs: readJson("programs.json", []),
    gradeTiers: readJson("grade_tiers.json", []),
    scholarships: readJson("scholarships.json", []),
    schoolMoney: readJson("school_money.json", []),
    costParams: readJson("cost_params.json", {}),
    universities: readJson("tw_universities.json", []),
  };
  return Object.assign(data, overrides || {});
}

function tagsOf(list) {
  return (list || []).map(function (t) { return String(t).toLowerCase().trim(); });
}

/** query_programs：國家、領域標籤先篩一輪（城市偏好在硬條件與放寬時處理）。 */
function queryPrograms(projection, data) {
  const goal = projection.goal || {};
  const countries = tagsOf(goal.countries);
  const wanted = tagsOf(goal.field_tags);
  return (data.programs || []).filter(function (p) {
    if (p.approved === false) return false;
    if (countries.length && countries.indexOf("uk") === -1 && countries.indexOf("united kingdom") === -1 && countries.indexOf("英國") === -1) return false;
    if (!wanted.length) return true;
    const tags = tagsOf(p.field_tags);
    return wanted.some(function (w) { return tags.indexOf(w) !== -1; });
  });
}

function cityAllowed(program, goal, relaxed) {
  if (relaxed) return { ok: true };
  const pref = goal.city_preference || {};
  const exclude = tagsOf(pref.exclude);
  const include = tagsOf(pref.include);
  const city = String(program.city || "").toLowerCase();
  if (exclude.indexOf(city) !== -1 || (program.in_london && exclude.indexOf("london") !== -1)) return { ok: false, reason: (program.in_london ? "位於倫敦" : "位於 " + program.city) + "，不符合你的地區條件" };
  if (include.length && include.indexOf(city) === -1 && !(program.in_london && include.indexOf("london") !== -1)) return { ok: false, reason: "位於 " + program.city + "，不符合你的地區條件" };
  return { ok: true };
}

/** 語言：達標進主清單；差一點、但達到語言先修課最低分的放「需讀語言先修課」區；沒成績標待確認。 */
function englishCheck(program, academic) {
  const req = program.english;
  const test = academic.language_test || {};
  if (!req || req.ielts_overall === null || req.ielts_overall === undefined) return { zone: "main", status: "pending", note: "學程的語言要求待確認" };
  if (!test.type || test.score === null || test.score === undefined) return { zone: "main", status: "pending", note: "還沒有語言成績，結果待語言成績確認" };
  if (String(test.type).toUpperCase() !== "IELTS") return { zone: "main", status: "pending", note: "目前只比對 IELTS，" + test.type + " 需向學校確認換算" };
  const expected = test.is_expected ? "（預計分數，待語言成績確認）" : "";
  if (test.score >= req.ielts_overall) return { zone: "main", status: test.is_expected ? "expected" : "ok", note: "IELTS " + test.score + " 達到要求 " + req.ielts_overall + expected };
  if (req.presessional_min_overall !== null && req.presessional_min_overall !== undefined && test.score >= req.presessional_min_overall) {
    return { zone: "presessional", status: "presessional", note: "雅思 " + test.score.toFixed(1) + " 未達門檻 " + req.ielts_overall.toFixed(1) + "，可先修讀語言課程（最低 " + req.presessional_min_overall.toFixed(1) + "）" + expected };
  }
  return { zone: "excluded", status: "fail", note: "雅思 " + test.score.toFixed(1) + " 未達門檻 " + req.ielts_overall.toFixed(1) + expected };
}

/** 主修：學程列出接受的背景標籤，學生科系標籤沒有交集就淘汰；任一邊不知道就標待確認、不淘汰。 */
function majorCheck(program, academic) {
  const req = program.major_requirement;
  if (!req || !req.accepted_tags || !req.accepted_tags.length) return { ok: true, status: "pending", note: "學程的主修要求待確認" };
  const mine = tagsOf(academic.background_tags);
  if (!mine.length) return { ok: true, status: "pending", note: "無法判斷科系是否符合，請向學校確認" };
  // excluded_tags：轉換型學程只收「非某些背景」（例如 any subject other than computing）。
  const excluded = tagsOf(req.excluded_tags);
  if (excluded.length && mine.some(function (t) { return excluded.indexOf(t) !== -1; })) return { ok: false, status: "fail", note: "這是給非相關背景的轉換型學程：" + req.text };
  const accepted = tagsOf(req.accepted_tags);
  if (accepted.indexOf("any") !== -1 || mine.some(function (t) { return accepted.indexOf(t) !== -1; })) return { ok: true, status: "ok", note: "主修符合：" + req.text };
  // possible_tags：學校要求看修課比例，這些背景可能符合也可能不符合，不淘汰、標待確認。
  const possible = tagsOf(req.possible_tags);
  if (mine.some(function (t) { return possible.indexOf(t) !== -1; })) return { ok: true, status: "pending", note: "主修可能符合，要看修課比例：" + req.text };
  return { ok: false, status: "fail", note: "主修不符：" + req.text };
}

/** estimate_cost：學費、訂金、生活費、簽證費、IHS；只用英鎊，換台幣一律交給 C 的匯率工具（原稿 B 和 C 的約定 1）。 */
function estimateCost(program, data) {
  const params = data.costParams || {};
  const living = (params.living_monthly_gbp || {})[program.in_london ? "london" : "outside_london"] || null;
  const months = program.duration_months;
  const ihs = C.ihsAmountGbp(months);
  const visa = params.visa_fee_gbp || null;
  const tuition = program.tuition || {};
  const items = {
    tuition: { amount: tuition.amount === undefined ? null : tuition.amount, status: tuition.amount == null ? "pending" : tuition.status || "verified", source_url: tuition.source_url || null, updated_at: tuition.updated_at || null, academic_year: tuition.academic_year || null },
    deposit: program.deposit ? { amount: program.deposit.amount, counts_toward_tuition: program.deposit.counts_toward_tuition !== false, source_url: program.deposit.source_url, updated_at: program.deposit.updated_at } : null,
    living: { monthly: living ? living.amount : null, months: months || null, amount: living && months ? living.amount * months : null, status: living && months ? "baseline" : "pending", source_url: living ? living.source_url : null, updated_at: living ? living.updated_at : null, note: "以簽證財力門檻當保守起點" },
    visa_fee: { amount: visa ? visa.amount : null, status: visa ? "verified" : "pending", source_url: visa ? visa.source_url : null, updated_at: visa ? visa.updated_at : null },
    health_surcharge: { amount: ihs.amount, status: ihs.amount == null ? "pending" : "computed", note: ihs.band || ihs.reason, source_url: (params.ihs_per_year_gbp || {}).source_url || null },
    school_insurance: program.school_insurance || { amount: null, status: "pending" },
  };
  const required = ["tuition", "living", "visa_fee", "health_surcharge"];
  const known = required.every(function (k) { return items[k].amount !== null && items[k].amount !== undefined; });
  const total = known ? required.reduce(function (sum, k) { return sum + items[k].amount; }, 0) : null;
  return { currency: "GBP", items: items, total_gbp: total, complete: known && items.school_insurance.amount !== null, note: items.school_insurance.amount === null ? "校方強制保險待確認，總額不含這一項" : null };
}

/** 預算比對：用 C 的匯率工具換成台幣再比。學費待確認時「預算未能判定」，不移出清單。 */
/** 和松鼠的總成本同一個算法：英鎊費用換台幣＋機票等台幣支出，再留預備金。全站只有這一個總額。 */
function fullTwd(totalGbp, fxRate) { return Math.round((totalGbp * fxRate + TWD_EXPENSES) * (1 + RESERVE_RATIO)); }
/** awardGbp：學校已確定給這位學生的獎學金；比預算時先扣掉，總費用本身不變。 */
function budgetCheck(cost, budgetTwd, fxRate, awardGbp) {
  // 沒有預算上限也先給估算，學生才知道大概要多少
  if (budgetTwd === null || budgetTwd === undefined) return { status: "unknown", estimate_twd: cost.total_gbp === null ? null : fullTwd(cost.total_gbp, fxRate), fx_rate: fxRate, note: "沒有預算上限" };
  if (cost.total_gbp === null) return { status: "undetermined", note: "學費或必要費用待確認，預算未能判定" };
  const twd = fullTwd(cost.total_gbp, fxRate);
  const over = twd - Math.round((awardGbp || 0) * fxRate) - budgetTwd;
  return { status: over > 0 ? "over" : "within", estimate_twd: twd, over_twd: over > 0 ? over : 0, budget_twd: budgetTwd, fx_rate: fxRate, note: "含機票等台幣支出與預備金，不含校方強制保險；匯率用 C 的快照" };
}

function daysBetween(a, b) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}

/** 簽證要準備的存款：一學年學費＋最多 9 個月生活費（gov.uk）。和「總共要花多少」是兩件事，不能拿來相加。 */
function visaFunds(program, cost, data) {
  const rule = (data.costParams || {}).visa_funds;
  const it = cost.items;
  if (!rule || it.tuition.amount == null || it.living.monthly == null || !it.living.months) return null;
  const months = Math.min(rule.living_months_max, it.living.months);
  return { tuition_gbp: it.tuition.amount, living_monthly_gbp: it.living.monthly, living_months: months, total_gbp: it.tuition.amount + it.living.monthly * months, hold_days: rule.hold_days, apply_within_days: rule.apply_within_days, taiwan_note: rule.taiwan_note, source_url: rule.source_url, updated_at: rule.updated_at };
}

/** 按學費比例給的獎學金換成這個課程的英鎊；只寫「最高幾成」、沒寫最低的，金額當作不知道。 */
function inPounds(a, program) {
  const t = (program.tuition || {}).amount; if (!a || (a.amount === null && a.max)) return null; if (!a.max_pct) return a;
  return a.pct && t ? { amount: Math.round(t * a.pct / 100), max: Math.round(t * a.max_pct / 100), currency: "GBP" } : null;
}
/** 下一個還沒過的截止日。 */
function nextRound(s, today) { const x = (s.rounds || []).find(function (y) { return !today || daysBetween(today, y.closes) >= 0; }); return x ? x.closes : null; }
/** 學校的付款規定（訂金、退費、分期）。查到的是往年的就標 last_year，畫面只能說「去年可以」。 */
function payRules(program, data, intake) {
  const x = (data.schoolMoney || []).find(function (s) { return s.school_id === program.school_id; }); if (!x) return null;
  const year = Number(String(intake || program.intake || "2027").slice(0, 4)), mark = function (o) { return o ? Object.assign({}, o, { last_year: !!(o.entry_year && Number(o.entry_year) < year) }) : null; };
  return { deposit: mark(x.deposit), instalments: mark(x.instalments), coverage: x.coverage || null, tips: x.tips || [], checked_at: x.checked_at };
}

/** match_scholarships：規則比對學位、國籍、身分、工作時數、入學許可時點、無條件錄取。 */
function matchScholarships(projection, program, data, today) {
  const academic = projection.academic || {};
  const goal = projection.goal || {};
  const intakeYear = goal.intake ? Number(String(goal.intake).slice(0, 4)) : null;
  return (data.scholarships || []).filter(function (s) {
    if (s.school_id && s.school_id !== program.school_id) return false;
    if (s.program_ids && s.program_ids.length && s.program_ids.indexOf(program.program_id) === -1) return false;
    if ((s.exclude_program_ids || []).indexOf(program.program_id) !== -1) return false;
    return true;
  }).map(function (s) {
    const reasons = [];
    let verdict = "eligible";
    const rule = s.eligibility || {};
    function fail(text, when) { verdict = "not_eligible"; reasons.push({ text: text, when_eligible: when || null }); }
    function pend(text) { if (verdict === "eligible") verdict = "pending"; reasons.push({ text: text, when_eligible: null }); }
    if (rule.degrees && rule.degrees.length && rule.degrees.indexOf(goal.degree || "master") === -1) {
      fail("限" + rule.degrees.map(function (d) { return d === "phd" ? "博士" : d === "master" ? "碩士" : d; }).join("、") + "，你申請的是碩士", rule.degree_exception_note || null);
    }
    if (rule.min_post_grad_work_hours) {
      const hours = academic.post_grad_work_hours;
      if (hours === null || hours === undefined) pend("需畢業後累積 " + rule.min_post_grad_work_hours.toLocaleString("en-US") + " 小時工作經驗，應屆畢業生通常不符");
      else if (hours < rule.min_post_grad_work_hours) fail("需要畢業後至少 " + rule.min_post_grad_work_hours.toLocaleString("en-US") + " 小時工作經驗，你目前 " + hours.toLocaleString("en-US") + " 小時", "累積滿 " + rule.min_post_grad_work_hours.toLocaleString("en-US") + " 小時後的申請年度");
    }
    if (rule.requires_graduated && !academic.graduation_date) pend("需已取得學士學位");
    if (rule.requires_unconditional_offer) pend("需取得無條件錄取（unconditional offer）");
    // 有成績門檻的：確定沒到就不符合；看不出來（例如只有 GPA）標 unsure，自動減免先不算進錢裡
    let unsure = false;
    if (s.min_class) { const g = convertGrade(academic, program.school_id, s.min_class, data); if (g.meets === false) fail("成績要達 " + s.min_class + " 等級（這所學校是 " + g.threshold + (g.gpa_rule ? "" : " 分") + "）"); else if (g.status !== "ok" && g.status !== "gpa_min_met") unsure = g.status === "need_percentage" ? "要有百分制平均才看得出來" : "看不出你的成績算不算達到"; }
    if (s.min_pct) { const u = normalizeUniversity(academic.university, data.universities), need = u && /^國立/.test(u.name_zh) ? s.min_pct.national : s.min_pct.other; if (academic.percentage_avg === null || academic.percentage_avg === undefined) unsure = "要有百分制平均才看得出來"; else if (academic.percentage_avg < need) fail("平均要 " + need + " 分以上"); }
    if (rule.conditions_note) pend(rule.conditions_note);
    if (rule.special_status_only) pend("限特殊身分類別，需要你另外同意提供身分資料才能判定");
    if (s.closed && s.closed.text) fail("今年的申請已截止（" + s.closed.text + "）", s.closed.next_round || "下一輪開放後");
    else if ((s.rounds || []).length && today && s.rounds.every(function (x) { return daysBetween(today, x.closes) < 0; })) fail("這一年度的申請都已截止", "下一年度公布後");
    else if (s.deadline && today && daysBetween(today, s.deadline) < 0) fail("今年的申請已截止（" + s.deadline + "）", "下一年度簡章公布後");
    const old = !!(s.entry_year && intakeYear && Number(s.entry_year) < intakeYear); // 查到的是往年的規定：只能當參考，不能算進錢裡
    if (old) pend("這是 " + s.entry_year + " 年入學的規定，" + intakeYear + " 年還沒公布");
    if (s.intake_years && intakeYear && s.intake_years.indexOf(intakeYear) === -1) fail("這個年度的獎學金適用 " + s.intake_years.join("、") + " 年入學，你預計 " + intakeYear + " 年入學", "對應年度的簡章");
    return {
      id: s.id, name: s.name, provider: s.provider || null, verdict: verdict, max_pct: (s.amount || {}).max_pct || null, max_gbp: (s.amount || {}).max || null,
      verdict_label: verdict === "eligible" ? "可能符合" : verdict === "pending" ? "待確認" : "不符合",
      reasons: reasons, amount: inPounds(s.amount, program), deadline: s.deadline || nextRound(s, today), counts_as_funds: false,
      school: !!s.school_id, last_year: old, unsure: unsure, rounds: s.rounds || [], needs_offer: s.needs_offer, need_zh: s.need_zh || "", min_class: s.min_class || null, places: s.places || null, stack_with: s.stack_with || [], trigger: s.trigger || null,
      auto: s.how ? s.how === "auto" : /no separate application|no application required|automatically/i.test(s.note || ""), // 官網寫明不用另外申請
      source_url: s.source_url, updated_at: s.updated_at,
    };
  });
}

/** 時程待辦：從截止日倒推。年度簡章未公布的標「以屆時簡章為準」。 */
function timeline(program, scholarships, data) {
  const items = [];
  const params = data.costParams || {};
  if (program.deadline && program.deadline.date) items.push({ date: program.deadline.date, task: program.school_name_zh + " " + program.program_name_zh + " 申請截止", source_url: program.deadline.source_url });
  else items.push({ date: null, task: program.school_name_zh + " " + program.program_name_zh + " 申請截止日待確認，以學校公告為準", source_url: program.deadline ? program.deadline.source_url : null });
  (scholarships || []).forEach(function (s) {
    if (s.verdict === "not_eligible") return;
    items.push({ date: s.deadline, scholarship: s.auto ? "auto" : /教育部|Chevening/.test(s.provider || "") ? "government" : "school", task: s.name + (s.deadline ? " 申請截止" : " 截止日以屆時簡章為準"), source_url: s.source_url });
  });
  if (program.intake && params.visa_apply_earliest_months_before) {
    const start = new Date(program.intake + "-01T00:00:00Z");
    start.setUTCMonth(start.getUTCMonth() - params.visa_apply_earliest_months_before.amount);
    items.push({ date: start.toISOString().slice(0, 7), task: "取得 CAS 後，開課前 " + params.visa_apply_earliest_months_before.amount + " 個月起可申請學生簽證", source_url: params.visa_apply_earliest_months_before.source_url });
  }
  return items.sort(function (a, b) { return String(a.date || "9999").localeCompare(String(b.date || "9999")); });
}

/** check_sources：整份輸出裡缺來源或過期（超過一年沒核對）的欄位，改標待確認。 */
function checkSources(candidates, today) {
  const problems = [];
  candidates.forEach(function (c) {
    Object.keys(c.cost.items).forEach(function (key) {
      const item = c.cost.items[key];
      if (!item || item.amount === null || item.amount === undefined) return;
      if (key === "health_surcharge" || key === "deposit") return;
      if (!item.source_url) problems.push({ program_id: c.program_id, field: key, issue: "缺來源" });
      else if (item.updated_at && today && daysBetween(item.updated_at, today) > STALE_DAYS) problems.push({ program_id: c.program_id, field: key, issue: "超過一年沒核對（" + item.updated_at + "）" });
    });
  });
  return problems;
}

/** 交給 C 的成本 JSON（原稿 B 附錄與 agent_c 的 programs 格式）。 */
function toCostJson(candidate) {
  const it = candidate.cost.items;
  return {
    program_id: candidate.program_id,
    school_ref: candidate.school_id,
    university: candidate.school_name,
    program: candidate.program_name,
    city: candidate.city,
    in_london: candidate.in_london,
    tier: candidate.tier,
    duration_months: candidate.duration_months,
    costs: {
      tuition: { amount: it.tuition.amount, self_reported: it.tuition.status === "self_reported", currency: "GBP", academic_year: it.tuition.academic_year, deposit: it.deposit ? it.deposit.amount : null, status: it.tuition.amount == null ? "pending" : "verified", source_url: it.tuition.source_url, updated_at: it.tuition.updated_at },
      living: { monthly: it.living.monthly, months: it.living.months, currency: "GBP", status: it.living.amount == null ? "pending" : "verified", source_url: it.living.source_url, updated_at: it.living.updated_at },
      visa_fee: { amount: it.visa_fee.amount, currency: "GBP", status: it.visa_fee.amount == null ? "pending" : "verified" },
      health_surcharge: { amount: it.health_surcharge.amount, currency: "GBP", status: it.health_surcharge.amount == null ? "pending" : "computed" },
      school_insurance: { amount: it.school_insurance.amount, currency: "GBP", status: it.school_insurance.amount == null ? "pending" : "verified" },
    },
    scholarships: candidate.scholarships.map(function (s) { return { id: s.id, eligibility: s.verdict, amount_total_est: null }; }),
  };
}

module.exports = {
  visaFunds: visaFunds,
  TIER_LABEL: TIER_LABEL,
  TIER_BOUNDS: TIER_BOUNDS,
  loadData: loadData,
  normalizeUniversity: normalizeUniversity,
  convertGrade: convertGrade,
  tierOf: tierOf,
  queryPrograms: queryPrograms,
  cityAllowed: cityAllowed,
  englishCheck: englishCheck,
  majorCheck: majorCheck,
  estimateCost: estimateCost,
  budgetCheck: budgetCheck,
  matchScholarships: matchScholarships,
  timeline: timeline,
  payRules: payRules,
  checkSources: checkSources,
  toCostJson: toCostJson,
};
