/**
 * D｜產品比較 Agent（原稿 D 分頁）。
 * 四類工具（匯款、換匯情境、支付工具、保險對照）都是程式，費率來自組員的 modules/d；匯率與金額來自 C。
 * Agentic 模式：
 *   - 重新規劃：全職學生的信用卡每家額度上限 NT$20,000（R-05），月生活費刷不下時改試算外幣簽帳金融卡或信用卡＋簽帳卡組合
 *   - 自我檢查：來源與更新日期、本行與合作標示、行銷用語、數字是否都來自工具
 *   - 模型只寫白話說明；E 退件時依 issues 修正重送
 * 排序只依年總成本；資料過期或缺來源的不排序；保險不排序。沒有任何本行或合作產品（欄位固定 false）。
 */
"use strict";

const Pay = require("../../modules/d/payments.js");
const Products = require("../../modules/d/products.js");
const Base = require("../../agents/base.js");
const Contract = require("../contract.js");

const STUDENT_CARD_LIMIT_TWD = 20000; // 信用卡業務機構管理辦法第 23 條：全職學生每家額度不超過新臺幣 2 萬元
const STUDENT_CARD_ISSUERS_MAX = 3;   // 以 3 家發卡機構為限
const DECLARATION_TWD = 500000;       // 單筆結匯達等值新臺幣 50 萬元以上須填申報書（R-07）
const BANNED = ["推薦你", "建議你辦", "快來申請", "最划算", "一定要辦", "立即申辦", "建議投保", "幫你投保"];

function round(n) { return Math.round(n); }

/** remittance_calc：學費怎麼匯。學校收不收、有沒有報價照組員資料；沒有報價就不排名。 */
function remittance(schoolRef, tuitionGbp, fxRate) {
  const amountTwd = tuitionGbp != null && fxRate ? round(tuitionGbp * fxRate) : null;
  const channels = Pay.compare({ school_id: schoolRef, fee_purpose: "tuition", amount_due: tuitionGbp, currency: "GBP" });
  const accounts = tuitionGbp != null && fxRate ? Products.compare({ amountGbp: tuitionGbp, fxRate: fxRate, count: 1 }).fxAccounts : [];
  return {
    tuition_gbp: tuitionGbp,
    tuition_twd_est: amountTwd,
    declaration_required: amountTwd != null ? amountTwd >= DECLARATION_TWD : null,
    channels: (channels.channels || []).map(function (c) { return { name: c.name, school_acceptance: c.school_acceptance, source_url: c.source_url || null, own_bank: false, partner: false }; }),
    ranking: channels.ranking || null,
    bank_side_fees: accounts.map(function (a) { return { label: a.label, fee_twd: a.feeTwd == null ? null : a.feeTwd, excludes_spread: !a.spreadIncluded, status: a.status }; }),
    note: (channels.channels || []).length ? (channels.ranking ? channels.message : "學校認可的管道對台灣付款人沒有公開報價，不排名、不選最便宜") : "這所學校的付款管道還沒收錄，請看學校付款頁",
  };
}

/** fx_plan_sim：一次換 vs 分 3 批換，在基準與 ±10% 匯率下各要多少台幣。只呈現差異，不預測匯率。 */
function fxPlan(needGbp, fxRate) {
  if (needGbp == null || !fxRate) return null;
  const rates = { base: fxRate, up: fxRate * 1.1, down: fxRate * 0.9 };
  return {
    need_gbp: needGbp,
    lump_sum_twd: round(needGbp * fxRate),
    split_three_twd: {
      all_base: round(needGbp * fxRate),
      rising: round(needGbp / 3 * (rates.base + (rates.base + rates.up) / 2 + rates.up)),
      falling: round(needGbp / 3 * (rates.base + (rates.base + rates.down) / 2 + rates.down)),
    },
    note: "分批換匯是情境演練：匯率上升時先換比較省、下降時晚換比較省，本站不預測匯率",
  };
}

/** card_compare：月生活費用刷卡的年淨成本，與學生卡額度檢查；額度不足時重新規劃。 */
function cards(monthlyGbp, months, fxRate, status) {
  if (monthlyGbp == null || !months || !fxRate) return null;
  const compared = Products.compare({ amountGbp: monthlyGbp, fxRate: fxRate, count: 1 });
  const monthlyTwd = round(monthlyGbp * fxRate);
  const list = compared.cards.map(function (c) {
    const yearFee = c.feeTwd == null ? null : c.feeTwd * months;
    return { label: c.label, fee_pct: c.feePct == null ? null : c.feePct, monthly_fee_twd: c.feeTwd == null ? null : c.feeTwd, year_fee_twd: yearFee, status: c.status, own_bank: false, partner: false };
  });
  const ranked = list.filter(function (c) { return c.year_fee_twd != null; }).sort(function (a, b) { return a.year_fee_twd - b.year_fee_twd; });
  const student = status && status.full_time_student === true;
  const held = status && typeof status.cards_held === "number" ? status.cards_held : null;
  let limit = null;
  let replan = null;
  if (student) {
    const issuers = Math.min(STUDENT_CARD_ISSUERS_MAX, Math.max(1, held || 1));
    limit = { per_card_twd: STUDENT_CARD_LIMIT_TWD, issuers_max: STUDENT_CARD_ISSUERS_MAX, usable_twd: issuers * STUDENT_CARD_LIMIT_TWD, monthly_need_twd: monthlyTwd, enough: monthlyTwd <= issuers * STUDENT_CARD_LIMIT_TWD, note: "全職學生以 3 家發卡機構為限、每家額度不超過新臺幣 2 萬元，發卡機構會通知父母" };
    if (!limit.enough) {
      const debit = compared.fxAccounts.map(function (a) { return { label: a.label, per_transfer_fee_twd: a.feeTwd == null ? null : a.feeTwd, status: a.status }; });
      replan = {
        reason: "每月生活費約 NT$" + monthlyTwd.toLocaleString("en-US") + "，超過學生信用卡可用額度 NT$" + limit.usable_twd.toLocaleString("en-US"),
        options: [
          { id: "fx-debit", label: "外幣帳戶＋外幣簽帳金融卡：直接扣外幣存款，不占信用額度", accounts: debit },
          { id: "combo", label: "信用卡＋簽帳卡組合：信用卡支付 NT$" + limit.usable_twd.toLocaleString("en-US") + " 以內，其餘用簽帳卡", credit_twd: limit.usable_twd, debit_twd: monthlyTwd - limit.usable_twd },
        ],
      };
    }
  }
  return { monthly_spend_gbp: monthlyGbp, monthly_spend_twd: monthlyTwd, months: months, cards: list, ranking: ranked.map(function (c) { return c.label; }), ranking_basis: "年手續費由低到高（不含匯差與回饋）", student_limit: limit, replan: replan };
}

function templateExplanation(payload) {
  const lines = [];
  (payload.schools || []).forEach(function (s) {
    const r = s.remittance;
    let line = s.university + "：";
    if (r.tuition_twd_est != null) line += "學費約 NT$" + r.tuition_twd_est.toLocaleString("en-US") + "，";
    line += r.note + "。";
    if (r.declaration_required) line += "單筆結匯達新臺幣 50 萬元，要填外匯收支申報書，不要拆單。";
    lines.push(line);
    if (s.cards && s.cards.replan) lines.push(s.cards.replan.reason + "，可以改用外幣簽帳金融卡，或信用卡加簽帳卡組合。");
  });
  lines.push("保險只做條件對照，不推薦保單，需要投保請洽登錄業務員。匯款前確認收款帳戶是學校官方公告的，小心假學校、假房東、假獎學金。");
  return lines.join("\n");
}

/** 交給 AI 寫說明的資料：各校的付款條件大多相同，只給範圍和重點，不整包送。 */
function explainFacts(payload) {
  const schools = payload.schools || [];
  const tuition = schools.map(function (s) { return s.remittance.tuition_twd_est; }).filter(function (n) { return typeof n === "number"; });
  const first = schools.find(function (s) { return s.cards && s.cards.cards; }) || {};
  const c = first.cards || null;
  return {
    schools_total: schools.length,
    tuition_twd_range: tuition.length ? { min: Math.min.apply(null, tuition), max: Math.max.apply(null, tuition) } : null,
    declaration_required: schools.some(function (s) { return s.remittance.declaration_required; }),
    declaration: { threshold_twd: 500000, rule: "單筆結匯達到這個金額要填申報書，不得拆單" },
    remittance_note: (schools[0] && schools[0].remittance.note) || null,
    living: c ? { monthly_twd: c.monthly_spend_twd, fees: c.cards.slice(0, 3).map(function (x) { return { label: x.label, fee_pct: x.fee_pct, year_fee_twd: x.year_fee_twd }; }), student_limit: c.student_limit, replan: c.replan ? { reason: c.replan.reason, options: c.replan.options.map(function (o) { return o.label; }) } : null } : null,
    student_card_rule: { max_issuers: 3, limit_per_issuer_twd: 20000, note: "全職學生適用，發卡機構會通知父母" },
    insurance: payload.insurance.lines.map(function (l) { return { name: l.name, mandatory: l.mandatory }; }),
    insurance_note: payload.insurance.referral,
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
        system: Base.SYSTEM_PROMPT + "\n你是 D 產品比較 Agent，說明學費匯款、生活費支付與保險的差異，語氣專業精簡。只比較、不推薦，不得用行銷語氣；學生卡要提示家數與每家額度上限、會通知父母；結匯達到申報金額要提醒申報、不得拆單；提醒留學詐騙。100 字以內。寫純文字一段，不用標題、粗體或條列；金額寫成 NT$ 加千分位的完整數字，不要用「萬」。",
        messages: [{ role: "user", content: "試算結果：\n" + JSON.stringify(facts) + (feedback ? "\n\n上一版被退回，請修正：\n" + feedback : "") }],
        effort: "low",
      });
    } catch (err) {
      return { text: templateExplanation(payload), by: "規則模板（模型呼叫失敗：" + err.message + "）" };
    }
    const check = Base.verifySummary(text, { facts: facts });
    const banned = BANNED.filter(function (w) { return text.indexOf(w) !== -1; });
    if (check.ok && !banned.length) return { text: text, by: model.model };
    feedback = check.problems.concat(banned.map(function (w) { return "出現行銷用語「" + w + "」"; })).map(function (p) { return "- " + p; }).join("\n");
  }
  return { text: templateExplanation(payload), by: "規則模板（模型說明 3 次都沒通過數字或用字檢查）" };
}

/**
 * ctx：{ plan_id, revision, cost_json（B 交給 C 的同一份）, fx_rate（C 的同一個快照）, model, issues }
 * projection 是 A 依欄位分配表分給 D 的畫像子集（持卡數、全職學生、年齡、城市）。
 */
async function run(projection, ctx) {
  const status = projection.status || {};
  const fx = ctx.fx_rate;
  const schools = (ctx.cost_json || []).map(function (p) {
    const tuition = p.costs && p.costs.tuition ? p.costs.tuition.amount : null;
    const living = p.costs && p.costs.living ? p.costs.living : {};
    return {
      school_id: p.program_id,
      university: p.university,
      fx_rate: fx || null,
      remittance: remittance(p.school_ref || p.program_id, tuition, fx),
      fx_plan: living.monthly != null && living.months ? fxPlan(living.monthly * living.months, fx) : null,
      cards: cards(living.monthly == null ? null : living.monthly, living.months, fx, status),
    };
  });
  const insurance = Products.insurance();
  const payload = {
    schools: schools,
    insurance: { lines: insurance.lines.map(function (l) { return { name: l.name, category: l.category, mandatory: l.mandatory, covers: l.covers }; }), note: insurance.totalNote, ranked: false, referral: "需要投保請洽登錄業務員或保險代理人，本站不推薦保單" },
    reminders: ["匯款前確認收款帳戶是學校官方公告的；小心假學校、假房東、假獎學金", "付款工具依手續費由低至高排列，本站未與任何機構合作"],
    explanation: null,
    explanation_by: null,
  };
  const writing = explain(payload, ctx.model, ctx.issues);
  if (ctx.onWriting) ctx.onWriting(); // 數字都算好了，只剩 AI 寫說明：讓其他人可以先動
  const exp = await writing;
  payload.explanation = exp.text;
  payload.explanation_by = exp.by;
  const sources = [];
  Products.cards().forEach(function (c) { (c.sourceUrls || []).forEach(function (u) { sources.push({ field: "cards." + c.id, url: u, updated_at: c.checkedAt || null }); }); });
  Products.fxAccounts().forEach(function (a) { (a.sourceUrls || []).forEach(function (u) { sources.push({ field: "fx_accounts." + a.id, url: u, updated_at: a.checkedAt || null }); }); });
  return Contract.envelope({
    plan_id: ctx.plan_id, revision: ctx.revision, agent: "D",
    status: schools.length ? "ok" : "insufficient",
    payload: payload,
    assumptions: ["刷卡與匯款費用不含匯差與回饋", "分批換匯以 3 批、匯率 ±10% 演練"],
    sources: sources,
    ai_generated: exp.by.indexOf("規則模板") !== 0,
  });
}

module.exports = { run: run, explain: explain, templateExplanation: templateExplanation, cards: cards, fxPlan: fxPlan, remittance: remittance, STUDENT_CARD_LIMIT_TWD: STUDENT_CARD_LIMIT_TWD, BANNED: BANNED };
