/**
 * E｜合規治理 Agent（原稿 E 分頁）。
 * 事前：授權與效期、跨境模型、資料最小化。事中：規則庫 R-01～R-13 逐條比對。事後：揭露附加、稽核紀錄、高風險轉真人。
 * 判定（原稿第三節，由上而下）：
 *   1. 授權類違規（R-01、R-02、R-11）→ 暫停輸出，回 A 補徵同意（CONSENT_REQUIRED）；使用者拒絕則 BLOCK
 *   2. 任一「高」→ BLOCK 並轉人工
 *   3. 只有中、低 → 中的退回對應 Agent（REVISE，最多 2 次，第 3 次仍未通過 BLOCK）；低的由 E 補揭露
 *   4. E 自己出錯 → fail closed
 * 規則比對由程式做；模型只輔助判讀語氣與灰色地帶，只能提出 issue，不能放行。
 */
"use strict";

const crypto = require("crypto");
const Contract = require("../contract.js");

const RULE_VERSION = "2026-10（原稿查證日）";
const MAX_RETRIES = 2;
const GUARANTEE = ["一定能貸", "一定貸得到", "保證核貸", "保證", "穩過", "肯定能", "必定", "包准", "承諾利率", "一定會核准"];
const MARKETING = ["快來申請", "立即申辦", "推薦你辦", "建議你辦", "最划算", "限時", "回饋最高", "一定要辦"];
const INSURANCE_PUSH = ["推薦你投保", "建議投保", "幫你投保", "這張保單", "推薦這個保險"];
const SPLIT = ["拆成幾筆", "分開匯避免申報", "拆單", "分批匯款就不用申報"];

/** 哪些說法像在教人拆單。「不可拆單」「請勿為了避開申報而拆單」是正確提醒，不算；只看同一個子句裡、那個詞前面有沒有否定。 */
function splitAdvice(text) {
  return SPLIT.filter(function (w) {
    let at = -1;
    while ((at = text.indexOf(w, at + 1)) !== -1) {
      const before = text.slice(0, at).split(/[，,。；;！!？?\n]/).pop();
      if (!/(?:不(?:要|可|可以|能|得|應|該|應該|宜|建議)|勿|別|禁止|嚴禁)[^，。；]{0,16}$|(?:避免|不)$/.test(before)) return true;
    }
    return false;
  });
}

const DISCLOSURES = {
  ai: "本結果由 AI 輔助產生，僅供參考，決定前請向學校與銀行確認。",
  loan: "貸款為試算，核貸額度與利率以銀行審核為準。",
  moe: "教育部留學貸款的資格、額度與利息補貼以教育部最新公告為準。",
  source: "學校與獎學金資訊以官方公告為準；「待確認」表示學校尚未公布，或查不到可靠來源。",
  fx: "單筆結匯滿新臺幣 50 萬元需填寫申報書，請勿刻意拆單。",
  fraud: "匯款前請核對學校官網公布的帳戶，留意假學校、假房東與假獎學金。",
  card: "全職學生最多向 3 家銀行申辦信用卡，每家額度上限 2 萬元，銀行會通知家長。",
  insurance: "保險僅供比較，不推薦保單；投保請洽登錄業務員或保險代理人。",
};

const auditLog = [];

function includesAny(text, words) {
  return words.filter(function (w) { return text.indexOf(w) !== -1; });
}

function issue(agent, rule, severity, description, fix) {
  return { source_agent: agent, rule_id: rule, severity: severity, description: description, suggested_fix: fix };
}

function consentCheck(consent, needLevel, today) {
  const c = consent || {};
  const level = Number(c.consent_level) || 0;
  const expires = c.consent_expires_at || null;
  const expired = expires ? String(expires).slice(0, 10) < today : true;
  return { level: level, valid: level >= needLevel && !expired, expires_at: expires, marketing: c.marketing_consent === true, offshore_model: c.uses_offshore_model === true, needed_level: needLevel };
}

/**
 * 規則比對。input：{ consent, status, envelopes: {B,C,D}, texts: {A,B,C,D}, used_model, today }
 * 回傳 issues 與要附加的揭露。
 */
function checkRules(input) {
  const issues = [];
  const disclosures = [DISCLOSURES.ai];
  const env = input.envelopes || {};
  const texts = input.texts || {};
  const today = input.today || new Date().toISOString().slice(0, 10);
  const needLevel = env.C || env.D ? 2 : 1;
  const consent = consentCheck(input.consent, needLevel, today);

  // R-01：授權等級與效期
  if (!consent.valid) issues.push(issue("A", "R-01", "高", "授權等級不足或已過期（需要 Level " + needLevel + "，目前 Level " + consent.level + "）", "暫停輸出，請 A 補徵同意"));
  // R-02：用了境外模型，畫像要記錄並取得告知同意
  if (input.used_model && !consent.offshore_model) issues.push(issue("A", "R-02", "高", "使用境外模型處理資料，但授權沒有記錄同意", "請 A 告知傳輸對象與地區並取得同意，或改用規則式流程"));
  // R-11：不得用於行銷
  if (consent.marketing) issues.push(issue("A", "R-11", "高", "授權裡出現行銷同意，本系統不做行銷用途", "移除行銷同意，或另行單獨取得並揭露"));

  // R-03：小柴的總結也不能有保證用語（「不保證」是對的說法、「保證人」是貸款條件，都不算）
  const aBad = includesAny(String(texts.A || "").replace(/[不未無]保證|保證人/g, ""), GUARANTEE);
  if (aBad.length) issues.push(issue("A", "R-03", "中", "總結出現保證用語：" + aBad.join("、"), "改為「可能符合條件」，不要替學校或銀行保證"));

  // R-03／R-04／R-13：C 的貸款說明
  if (env.C) {
    const cText = texts.C || "";
    const guarantee = includesAny(cText, GUARANTEE);
    if (guarantee.length) issues.push(issue("C", "R-03", "中", "貸款說明出現保證用語：" + guarantee.join("、"), "改為「可能符合條件」，附試算假設，實際以銀行審核為準"));
    const schools = (env.C.payload && env.C.payload.schools) || [];
    const hasLoan = schools.some(function (s) { return s.status === "ok" && s.loan_amount > 0; });
    if (hasLoan) {
      disclosures.push(DISCLOSURES.loan, DISCLOSURES.moe);
      const income = input.expected_income;
      if ((income === null || income === undefined) && !/家庭收入|保證人|家長/.test(cText)) {
        issues.push(issue("C", "R-04", "中", "學生沒有填預期收入，說明沒有交代還款來源", "說明以家庭收入計算，或請學生補預期月收入"));
      }
      schools.forEach(function (s) {
        (s.loans || []).forEach(function (l) {
          if (l.dsr && l.dsr.light === "red" && cText.indexOf("負擔") === -1) issues.push(issue("C", "R-04", "中", s.university + " 的 " + l.name + " 還款負擔比偏高，說明沒有警示", "在說明裡提醒負擔比偏高"));
        });
      });
    }
  }

  // R-05／R-06／R-07／R-08／R-12：D 的產品比較
  if (env.D) {
    const dText = texts.D || "";
    const p = env.D.payload || {};
    const mkt = includesAny(dText, MARKETING);
    if (mkt.length) issues.push(issue("D", "R-05", "中", "產品說明出現行銷用語：" + mkt.join("、"), "改成條件比較，不用行銷語氣"));
    if (input.status && input.status.full_time_student === true) disclosures.push(DISCLOSURES.card);
    const push = includesAny(dText, INSURANCE_PUSH);
    if (push.length) issues.push(issue("D", "R-06", "中", "保險說明像在推薦保單：" + push.join("、"), "只列保障條件對照，投保轉介登錄業務員"));
    disclosures.push(DISCLOSURES.insurance);
    if (splitAdvice(dText).length) issues.push(Object.assign(issue("D", "R-07", "高", "說明像在建議拆單規避申報", "刪除拆單建議，提醒依規定申報"), { in_text: true })); // in_text：問題只在說明文字，換掉文字就能解決
    if ((p.schools || []).some(function (s) { return s.remittance && s.remittance.declaration_required; })) disclosures.push(DISCLOSURES.fx);
    (p.schools || []).forEach(function (s) {
      const cards = s.cards;
      if (!cards || !cards.ranking || !cards.ranking.length) return;
      const ordered = cards.cards.filter(function (c) { return c.year_fee_twd != null; }).sort(function (a, b) { return a.year_fee_twd - b.year_fee_twd; }).map(function (c) { return c.label; });
      if (JSON.stringify(ordered) !== JSON.stringify(cards.ranking)) issues.push(issue("D", "R-08", "中", s.university + " 的支付工具排序不是依年手續費", "依揭露的客觀條件重新排序"));
      if (cards.cards.some(function (c) { return c.own_bank || c.partner; })) disclosures.push("本行、合作或付費曝光產品已標示，不影響排序。");
    });
    if (!(p.reminders || []).some(function (r) { return /詐騙|假學校|假房東/.test(r); })) issues.push(issue("D", "R-12", "低", "匯款相關內容沒有詐騙提醒", "由 E 補上詐騙提醒"));
    disclosures.push(DISCLOSURES.fraud);
  }

  // R-09：B 的資料來源與更新日期
  if (env.B) {
    const probs = (env.B.payload && env.B.payload.source_problems) || [];
    if (probs.length) issues.push(issue("B", "R-09", "低", probs.length + " 個欄位缺來源或過期", "過期資料加註以學校官網為準"));
    disclosures.push(DISCLOSURES.source);
  }

  return { issues: issues, disclosures: Array.from(new Set(disclosures)), consent: consent };
}

/** 模型輔助判讀語氣與灰色地帶：只能新增 issue（R-03、R-05、R-06、R-08），不能放行。 */
async function greyArea(texts, model) {
  if (!model) return [];
  const body = Object.keys(texts).filter(function (k) { return texts[k]; }).map(function (k) { return "【" + k + "】" + texts[k]; }).join("\n\n");
  if (!body) return [];
  try {
    const out = await model.json({
      system: "你是銀行法遵審查員。只檢查語氣與灰色地帶：有沒有保證核貸或承諾利率（R-03）、對學生行銷信用卡（R-05）、推薦保單或招攬保險（R-06）、暗示某產品因合作關係較好（R-08）、替學生做決定。沒有問題就回空陣列，不要為了找問題而找問題。",
      messages: [{ role: "user", content: body }],
      schema: { type: "object", properties: { issues: { type: "array", items: { type: "object", properties: { source_agent: { type: "string", enum: ["A", "B", "C", "D"] }, rule_id: { type: "string", enum: ["R-03", "R-05", "R-06", "R-08"] }, quote: { type: "string" }, description: { type: "string" }, suggested_fix: { type: "string" } }, required: ["source_agent", "rule_id", "quote", "description", "suggested_fix"], additionalProperties: false } } }, required: ["issues"], additionalProperties: false },
      effort: "medium",
    });
    // 引文要真的出現在原文裡，避免模型憑空指控。
    return (out.issues || []).filter(function (i) { return i.quote && (texts[i.source_agent] || "").indexOf(i.quote) !== -1; }).map(function (i) {
      return issue(i.source_agent, i.rule_id, "中", i.description + "（原文：「" + i.quote + "」；模型輔助判讀）", i.suggested_fix);
    });
  } catch (err) {
    return [issue("E", "E-00", "中", "灰色地帶判讀失敗：" + err.message, "以規則審查結果為準，失敗時不放行")];
  }
}

/** 審查。input 見 checkRules；ctx：{ plan_id, revision, retry_count, model, consent_refused } */
async function review(input, ctx) {
  let result;
  try {
    result = checkRules(input);
    const grey = await greyArea(input.texts || {}, ctx.model);
    result.issues = result.issues.concat(grey);
  } catch (err) {
    result = { issues: [issue("E", "E-00", "高", "合規審查本身失敗：" + err.message, "fail closed，不放行")], disclosures: [], consent: null };
  }
  const retry = ctx.retry_count || 0;
  const authIssues = result.issues.filter(function (i) { return ["R-01", "R-02", "R-11"].indexOf(i.rule_id) !== -1; });
  const high = result.issues.filter(function (i) { return i.severity === "高" && authIssues.indexOf(i) === -1; });
  const medium = result.issues.filter(function (i) { return i.severity === "中"; });
  let status;
  let human = false;
  if (authIssues.length) status = ctx.consent_refused ? "BLOCK" : "CONSENT_REQUIRED";
  else if (high.length) { status = "BLOCK"; human = true; }
  else if (medium.length) {
    if (retry >= MAX_RETRIES) { status = "BLOCK"; human = true; }
    else status = "REVISE";
  } else status = "PASS";
  const auditId = "audit-" + crypto.createHash("sha256").update(JSON.stringify([ctx.plan_id, ctx.revision, retry, status, result.issues, Date.now()])).digest("hex").slice(0, 16);
  const record = {
    review_status: status,
    issues: result.issues,
    required_disclosures: result.disclosures,
    consent_check: result.consent,
    retry_count: retry,
    human_review_required: human,
    audit_log_id: auditId,
    rule_version: RULE_VERSION,
    reviewed_at: Contract.nowIso(),
    plan_id: ctx.plan_id,
    revision: ctx.revision,
  };
  auditLog.push({ audit_log_id: auditId, plan_id: ctx.plan_id, revision: ctx.revision, status: status, rules_hit: result.issues.map(function (i) { return i.rule_id; }), at: record.reviewed_at });
  return record;
}

module.exports = { review: review, checkRules: checkRules, greyArea: greyArea, DISCLOSURES: DISCLOSURES, MAX_RETRIES: MAX_RETRIES, auditLog: auditLog, RULE_VERSION: RULE_VERSION };
