"use strict";

const Extract = require("./extract.js");
const { setField } = require("./profile.js");
const { level2Granted } = require("./session.js");
// ---------- 看結果時直接點的調整：不經過 AI，立刻重算 ----------

const CITY_CHOICES = {
  any: { include: [], exclude: [], none: true },
  no_london: { include: [], exclude: ["London"], none: false },
  london: { include: ["London"], exclude: [], none: false },
};
function adjustPatch(plan, path, value) {
  if (path === "city")
    return Object.prototype.hasOwnProperty.call(CITY_CHOICES, value)
      ? { goal: { city_preference: JSON.parse(JSON.stringify(CITY_CHOICES[value])) } }
      : null;
  if (path === "language") {
    if (value === "none") return { academic: {} };
    if (value && typeof value === "object")
      return Number.isInteger(value.toefl) && value.toefl >= 0 && value.toefl <= 120
        ? { academic: { language_test: { type: "TOEFL", score: value.toefl, is_expected: false } } }
        : null;
    return typeof value === "number" && value >= 4 && value <= 9 && (value * 2) % 1 === 0
      ? { academic: { language_test: { type: "IELTS", score: value, is_expected: false } } }
      : null;
  }
  if (path === "filters") {
    const v = value && typeof value === "object" ? value : {},
      city = adjustPatch(plan, "city", v.city);
    if (
      !city ||
      INTAKES.indexOf(v.intake) === -1 ||
      !(v.budget === null || (Number.isInteger(v.budget) && v.budget > 0 && v.budget <= 100000000))
    )
      return null;
    return {
      goal: { city_preference: city.goal.city_preference, intake: v.intake },
      finance: v.budget === null ? { budget_open: true } : { budget_cap_twd: v.budget },
    };
  }
  if (path === "cards") {
    if (!level2Granted(plan)) return null;
    if (value === "graduated") return { status: { full_time_student: false, cards_held: 0 } };
    return [0, 1, 2, 3].indexOf(value) !== -1 ? { status: { full_time_student: true, cards_held: value } } : null;
  }
  return null;
}

// 前端的輸入框只會送這些數字欄位；其他欄位（學校、授權等）一律不收。
const FIELD_PATHS = [
  "finance.budget_cap_twd",
  "finance.own_funds_twd",
  "finance.family_support_twd",
  "finance.expected_monthly_income_twd",
  "status.cards_held",
];
// Level 2（財務授權）才能收的欄位；預算上限是選校要用的，Level 1 就能收。
const LEVEL2_PATHS = [
  "finance.own_funds_twd",
  "finance.family_support_twd",
  "finance.family_income_band",
  "finance.expected_monthly_income_twd",
];
const HUMAN_WORDS = /轉真人|真人專員|找真人|找專員|人工客服|真人客服/;
const NOT_HUMAN = /不(?:用|要|需要|必)(?:轉|找)?(?:真人|專員|人工)/;
function wantsHuman(text) {
  return HUMAN_WORDS.test(text) && !NOT_HUMAN.test(text);
}

const INTAKES = ["2027-09", "2028-09"];
const GRADE_SCALES = ["100", "4.3", "4.0"];
function currentUi(plan) {
  const last = plan.transcript
    .slice()
    .reverse()
    .find(function (m) {
      return m.role !== "user" && m.ui;
    });
  return last ? last.ui : null;
}
/**
 * 畫面上點選的答案：程式直接收，不經過 AI（馬上換頁、也不花錢）。
 * 只收「現在正在問的那一題」，而且值要在允許範圍內；不合就回 null。
 */
function choicePatch(plan, path, value) {
  if (plan.state !== "PROFILE" || plan.asked.indexOf(path) === -1) return null;
  const calc = LEVEL2_PATHS.indexOf(path) !== -1;
  if (calc && !level2Granted(plan)) return null;
  if (calc && value === "unknown") return { patch: {}, skip: true };
  if (path === "academic.language_test") {
    if (value === "none") return { patch: {}, skip: true };
    return typeof value === "number" && adjustPatch(plan, "language", value)
      ? { patch: adjustPatch(plan, "language", value) }
      : null;
  }
  if (path === "goal.countries") return value === "UK" ? { patch: { goal: { countries: ["UK"] } } } : null;
  if (path === "goal.intake") return INTAKES.indexOf(value) !== -1 ? { patch: { goal: { intake: value } } } : null;
  if (path === "goal.field_tags") {
    const ok =
      Array.isArray(value) &&
      value.length &&
      value.length <= Extract.FIELD_TAGS.length &&
      value.every(function (t) {
        return Extract.FIELD_TAGS.indexOf(t) !== -1;
      });
    return ok ? { patch: { goal: { field_tags: Array.from(new Set(value)) } } } : null;
  }
  if (path === "academic.grade") {
    if (!value || typeof value.number !== "number" || GRADE_SCALES.indexOf(value.scale) === -1) return null;
    const key = value.scale === "100" ? "percentage_avg" : "gpa";
    const patch = { academic: { grade_scale: value.scale } };
    patch.academic[key] = value.number;
    return Extract.sanitizePatch(patch).academic[key] === undefined ? null : { patch: patch };
  }
  if (path === "finance.family_income_band")
    return Extract.INCOME_BANDS.indexOf(value) !== -1
      ? { patch: { finance: { family_income_band: value } } }
      : null;
  if (path === "finance.budget_cap_twd" && value === "open") return { patch: { finance: { budget_open: true } } };
  if (FIELD_PATHS.indexOf(path) !== -1 && path.indexOf("finance.") === 0 && typeof value === "number") {
    const patch = Extract.sanitizePatch(setField(path, value));
    return patch.finance[path.split(".")[1]] === undefined ? null : { patch: patch };
  }
  return null;
}

function fieldAllowed(plan, path, value) {
  if (FIELD_PATHS.indexOf(path) === -1) return false;
  if (typeof value !== "number" || !isFinite(value)) return false;
  return true;
}
/**
 * 還沒同意算錢時，送給 AI 的文字只留「預算」相關的金額，其他金額一律換成（金額）：存款、家裡能出多少、年收入、月薪都不會送出去。
 * 用「只留哪些」而不是「拿掉哪些」：漏認的說法會被遮掉，不會漏送。成績、年份、百分比不是金額，不動。
 */
const CN = "[一二兩三四五六七八九十百千]";
const MONEY = new RegExp(
  "(?:NT\\$|£|\\$)?\\s?(?:(?:[\\d０-９][\\d０-９,，.]*|" +
    CN +
    "+)\\s*(?:幾|多)?\\s*(?:百萬|萬|千元|元|塊|英鎊)(?:[\\d０-９]|" +
    CN +
    ")?|\\d{1,3}(?:,\\d{3})+|\\d{5,})",
  "g"
);
const BUDGET = /預算|最多|上限|總共|全部|學費|費用/;
const PRIVATE = /自備|存|積蓄|收入|月薪|薪水|爸|媽|父|母|家裡|家人|家長|出/;
function withoutMoney(plan, text) {
  const t = String(text || "");
  if (level2Granted(plan) || ((plan.asked || [])[0] === "finance.budget_cap_twd" && !PRIVATE.test(t))) return t;
  let from = 0;
  return t.replace(MONEY, function (hit, at) {
    const before = t.slice(from, at);
    from = at + hit.length;
    const b = before.search(/(?:預算|最多|上限|總共|全部|學費|費用)(?!.*(?:預算|最多|上限|總共|全部|學費|費用))/);
    return b !== -1 && BUDGET.test(before) && !PRIVATE.test(before.slice(b).replace(/能出|出國|出發/g, ""))
      ? hit
      : (/^\s/.test(hit) ? " " : "") + "（金額）";
  });
}
/** 再遮一層：講到存款、家人、收入的那一小段，沒寫「萬」的數字也遮掉（「存款30，家裡150，每個月存五千」）。年份、月份不動。 */
function maskMoney(text) {
  return String(text || "")
    .replace(/(\d)[,，](?=\d{3}(?!\d))/g, "$1")
    .split(/([，,。；;、\n])/)
    .map(function (part) {
      if (
        !/存|積蓄|收入|月薪|薪水|賺|支援|補助|贊助|爸|媽|父母|家裡|家人|每個?月|英鎊|£|手上|現金|(?:可以|能|會)出|出到/.test(
          part
        )
      )
        return part;
      return part.replace(
        /£?\s*(?:\d[\d,.]*|[一二兩三四五六七八九十百千零]{2,}|[一二兩三四五六七八九十](?=\s*(?:億|萬|千|百|元|塊)))\s*(?:億|千萬|百萬|萬|千|百)?\s*(?:元|塊|英鎊|鎊)?(?![\d一二兩三四五六七八九十百千零]|\s*(?:年|月|日|號|歲|分))/g,
        "（金額）"
      );
    })
    .join("");
}
/** 沒有 Level 2 授權時，把財務欄位從抽出來的資料拿掉（學生順口說了也不收）。 */
function onlyConsented(plan, patch) {
  if (level2Granted(plan) || !patch.finance) return patch;
  LEVEL2_PATHS.forEach(function (p) {
    delete patch.finance[p.split(".")[1]];
  });
  return patch;
}
/** 給模型看的「已知畫像」：不含授權紀錄；沒有 Level 2 時不含財務欄位。 */
function knownForModel(plan) {
  const known = JSON.parse(
    JSON.stringify({
      academic: plan.profile.academic,
      goal: plan.profile.goal,
      finance: plan.profile.finance,
      status: plan.profile.status,
    })
  );
  return onlyConsented(plan, known);
}

module.exports = {
  GRADE_SCALES,
  INTAKES,
  adjustPatch,
  choicePatch,
  currentUi,
  fieldAllowed,
  knownForModel,
  maskMoney,
  onlyConsented,
  wantsHuman,
  withoutMoney,
};
