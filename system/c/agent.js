/**
 * C｜資金缺口與貸款 Agent（原稿 C 分頁）。
 * 固定 7 步管線照 modules/c/pipeline.js（不讓模型決定計算順序）；這裡負責：
 *   - 把 B 的成本 JSON 與 A 分給 C 的畫像組成請求
 *   - 校方強制保險：沒有金額就照組員規則列待確認（該校不出確定值），另算一份「不含校保的參考值」，只給小計與預估缺口
 *   - 學生自報校保（附來源）時改算條件試算，標「依學生自報」
 *   - 第 7 步白話說明：模型寫、數字逐一核對、禁用字檢查，不通過重寫最多 2 次，仍不過用規則句型
 *   - E 退件（REVISE）時依 issues 修正說明後重送
 */
"use strict";

const P = require("../../modules/c/pipeline.js");
const Base = require("../../agents/base.js");
const Contract = require("../contract.js");

const DEFAULT_TWD_EXPENSES = 55000; // 機票等台幣支出，沿用引導流程的預設假設
const INSURANCE_LABEL = "校方強制保險";
const BANNED = ["一定", "保證", "絕對", "穩過", "肯定能", "必定", "推薦你", "建議你選", "最划算"];

function cProfile(projection) {
  const f = projection.finance || {};
  return {
    own_funds_twd: f.own_funds_twd,
    family_support_twd: f.family_support_twd,
    family_income_band: f.family_income_band || null,
    expected_monthly_income_twd: f.expected_monthly_income_twd == null ? null : f.expected_monthly_income_twd,
    degree: (projection.goal || {}).degree || "master",
  };
}

/** 一所學校的請求。insurance：{ amount, source, self_reported } 或 null（待確認）。withInsurance=false 時算參考值。 */
function programRequest(cost, insurance, withInsurance) {
  const prog = JSON.parse(JSON.stringify(cost));
  const known = insurance && insurance.amount !== null && insurance.amount !== undefined;
  prog.costs.other_one_off = [];
  if (withInsurance) {
    prog.costs.other_one_off.push({ item: INSURANCE_LABEL, label: INSURANCE_LABEL, amount: known ? insurance.amount : null, currency: "GBP", self_reported: !!(insurance && insurance.self_reported), source: insurance ? insurance.source || null : null });
  }
  delete prog.costs.school_insurance;
  return prog;
}

function buildRequest(projection, ctx, withInsurance) {
  return {
    plan_id: ctx.plan_id,
    revision: ctx.revision,
    consent_level: ctx.consent_level,
    fx_snapshot_id: ctx.fx_snapshot_id || null,
    profile: cProfile(projection),
    twd_expenses_twd: ctx.twd_expenses_twd == null ? DEFAULT_TWD_EXPENSES : ctx.twd_expenses_twd,
    programs: (ctx.cost_json || []).map(function (cost) {
      return programRequest(cost, (ctx.insurance || {})[cost.program_id] || null, withInsurance);
    }),
  };
}

function money(n) {
  return n === null || n === undefined ? "待確認" : "NT$" + Math.round(n).toLocaleString("en-US");
}

/** 規則句型：只放管線算出的數字。 */
function templateExplanation(payload) {
  const lines = [];
  (payload.schools || []).forEach(function (s) {
    const name = s.university + " " + s.program;
    if (s.status === "ok") {
      const tag = s.conditional ? "（依學生自報的校方保險試算，非確定值）" : "";
      lines.push(name + "：總成本 " + money(s.total_cost_twd) + "，資金缺口 " + money(s.gap_twd) + "，建議貸款 " + money(s.loan_amount) + tag + "。貸款只呈現可能符合的條件，實際核貸與利率以銀行審核為準。");
    } else if (s.reference) {
      lines.push(name + "：校方強制保險金額還不知道，確定值尚未確定；不含校保的已知小計 " + money(s.reference.total_cost_twd) + "，預估缺口 " + money(s.reference.gap_twd) + "（非確定值）。");
    } else {
      lines.push(name + "：" + (s.note || "資料不足，確定值尚未確定") + "。");
    }
  });
  return lines.join("\n");
}

/** 交給 AI 寫說明的資料：學校多的時候只給範圍和幾個例子，不整包送；說明裡的數字也只對這一份核對。 */
function explainFacts(payload) {
  const schools = payload.schools || [];
  const ok = schools.filter(function (s) { return s.status === "ok"; });
  const ref = schools.filter(function (s) { return s.status !== "ok" && s.reference; });
  function range(list, pick) {
    const v = list.map(pick).filter(function (n) { return typeof n === "number"; });
    return v.length ? { min: Math.min.apply(null, v), max: Math.max.apply(null, v) } : null;
  }
  return {
    schools_total: schools.length,
    computed: ok.slice(0, 4).map(function (s) {
      return { university: s.university, program: s.program, conditional: s.conditional, total_cost_twd: s.total_cost_twd, gap_twd: s.gap_twd, loan_amount: s.loan_amount,
        loans: (s.loans || []).slice(0, 2).map(function (l) { return { name: l.name, monthly_payment_twd: l.monthly, grace_months: l.grace_months, rate_is_floor: l.rate_is_floor, burden: l.dsr && l.dsr.label }; }) };
    }),
    reference_only_total: ref.length,
    no_number_total: schools.length - ok.length - ref.length,
    reference_total_twd_range: range(ref, function (s) { return s.reference.total_cost_twd; }),
    reference_gap_twd_range: range(ref, function (s) { return s.reference.gap_twd; }),
    pending_reason: ref.length ? "校方強制保險待確認，確定的總成本與缺口尚未確定；參考值不含這一項" : null,
    missing_fields: payload.missing_fields || [],
  };
}

async function explain(payload, model, issues) {
  if (!model) return { text: templateExplanation(payload), by: "規則模板（沒有模型）" };
  const facts = explainFacts(payload);
  let feedback = (issues || []).map(function (i) { return "- " + i.rule_id + "：" + i.description + "；修正方向：" + i.suggested_fix; }).join("\n");
  for (let attempt = 0; attempt < 3; attempt++) {
    let text;
    try {
      text = await model.text({
        system: Base.SYSTEM_PROMPT + "\n你是 C 資金缺口與貸款 Agent。寫給準備申請英國碩士的大學生，語氣專業精簡，像留學財務顧問，80 字以內，說明總費用、資金缺口與建議貸款的範圍；費用一律稱為「估算」，學校保險稱為「學校指定保險」，不要寫「參考值、確定值、校方強制保險」；不用逐校列，也不用數有幾所。寫純文字一段，不用標題、粗體或條列；金額寫成 NT$ 加千分位的完整數字，不要用「萬」。貸款一律寫「可能符合條件」，不得保證核貸或承諾利率，提到利率說明是試算值、以銀行公告為準。學生自己回報的保險金額要註明是自行回報。",
        messages: [{ role: "user", content: "計算結果：\n" + JSON.stringify(facts) + (feedback ? "\n\n上一版被退回，請修正：\n" + feedback : "") }],
        effort: "low",
      });
    } catch (err) {
      return { text: templateExplanation(payload), by: "規則模板（模型呼叫失敗：" + err.message + "）" };
    }
    const check = Base.verifySummary(text, { facts: facts });
    const banned = BANNED.filter(function (w) { return text.indexOf(w) !== -1; });
    if (check.ok && !banned.length) return { text: text, by: model.model };
    feedback = check.problems.concat(banned.map(function (w) { return "出現禁用字「" + w + "」"; })).map(function (p) { return "- " + p; }).join("\n");
  }
  return { text: templateExplanation(payload), by: "規則模板（模型說明 3 次都沒通過數字或用字檢查）" };
}

/**
 * 執行 C。ctx：{ plan_id, revision, consent_level, cost_json, insurance, fx_snapshot_id, model, issues }
 * 回傳共用信封；payload.schools 每校多 reference（不含校保的參考值）與 conditional（依學生自報）。
 */
/** 審查規定要交代的兩件事（R-04）由程式補上，不靠 AI 記得寫：沒填月薪時還款來源是什麼、負擔偏重要提醒。 */
function withRequired(text, payload, income) {
  const loans = (payload.schools || []).filter(function (s) { return s.status === "ok" && s.loan_amount > 0; }).reduce(function (all, s) { return all.concat(s.loans || []); }, []);
  const add = [];
  if (loans.length && (income === null || income === undefined) && !/家庭收入/.test(text)) add.push("沒有填希望月薪，還款先以家庭收入估算。");
  if (loans.some(function (l) { return l.dsr && l.dsr.light === "red"; }) && text.indexOf("負擔") === -1) add.push("有貸款的每月還款負擔偏重，借之前要再想一下。");
  return add.length ? text + add.join("") : text;
}

async function run(projection, ctx) {
  const official = P.runC(buildRequest(projection, ctx, true));
  if (official.state !== "completed") {
    return Contract.envelope({
      plan_id: ctx.plan_id, revision: ctx.revision, agent: "C",
      status: official.state === "failed" ? "error" : "insufficient",
      payload: { state: official.state, note: official.note || null, missing_fields: official.missing_fields || [], schools: [] },
      assumptions: [], sources: [], ai_generated: false,
    });
  }
  const env = official.envelope;
  const reference = P.runC(buildRequest(projection, ctx, false));
  const refSchools = reference.state === "completed" ? reference.envelope.payload.schools : [];
  env.payload.schools.forEach(function (s) {
    const ins = (ctx.insurance || {})[s.school_id];
    s.conditional = !!(ins && ins.self_reported && s.status === "ok");
    if (s.status !== "ok") {
      const ref = refSchools.find(function (r) { return r.school_id === s.school_id && r.status === "ok"; });
      // 參考值只給小計與預估缺口，不據此推算貸款與月付（組員規則）。
      if (ref) {
        s.reference = { total_cost_twd: ref.total_cost_twd, gap_twd: ref.gap_twd, confirmed_scholarship_twd: ref.confirmed_scholarship_twd || 0, note: "不含校方強制保險，非確定值" };
        // 壓力測試也給，但同樣只給總額與缺口；匯率和獎學金這兩種跟貸款無關，可以先看
        s.reference.scenarios = (ref.scenarios || []).filter(function (x) { return x.id !== "rate_up_1"; }).map(function (x) { return { id: x.id, label: x.label, fx: x.fx, total_cost_twd: x.total_cost_twd, gap_twd: x.gap_twd }; });
      }
    }
  });
  const writing = explain(env.payload, ctx.model, ctx.issues);
  if (ctx.onWriting) ctx.onWriting(env); // 數字已經算完，只剩說明文字
  const exp = await writing;
  P.attachExplanation(env, withRequired(exp.text, env.payload, (projection.finance || {}).expected_monthly_income_twd), exp.by);
  env.generated_at = Contract.nowIso();
  env.ai_generated = exp.by !== null && exp.by.indexOf("規則模板") !== 0;
  if (env.payload.schools.some(function (s) { return s.conditional; })) env.assumptions.push("校方強制保險依學生自報，本站沒有查證");
  return env;
}

module.exports = { run: run, explain: explain, buildRequest: buildRequest, templateExplanation: templateExplanation, withRequired: withRequired, BANNED: BANNED };
