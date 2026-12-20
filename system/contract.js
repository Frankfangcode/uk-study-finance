/**
 * HW2 原稿 A 第七節：共用信封、學生畫像、欄位分配、必要欄位與追問順序。
 * 畫像格式與各 agent 能拿到的欄位沿用 modules/a/profile.js（Andy 已照原稿實作），這裡只補：
 *   - 建立共用信封（欄位照原稿 9 個）
 *   - 每個欄位的白話問題、所屬層級（必要／試算需要／選填）與追問順序
 * 只在 Node 執行；不呼叫外部服務、不計算任何金額。
 */
"use strict";

const Profile = require("../modules/a/profile.js");
const Contract = require("../shared/contract.js");

// 原稿 A 第七節第 4 點：先問「沒有就無法開始」，再問「沒有會降低準確度」，最後才是選填；一次最多問 3 題。
const QUESTIONS = [
  { path: "academic.university", tier: "required", label: "就讀學校", ask: "就讀學校與科系" },
  { path: "academic.department", tier: "required", label: "科系", ask: "就讀科系" },
  { path: "academic.grade", tier: "required", label: "成績", ask: "在校平均成績" },
  // 語言是選校的硬條件（原稿 B 第 2 步），但很多人還沒考：問一次，可以跳過
  { path: "academic.language_test", tier: "helpful", label: "語言成績", ask: "語言成績" },
  { path: "goal.countries", tier: "required", label: "目標國家", ask: "想去哪個國家讀？目前只做英國。" },
  { path: "goal.field_tags", tier: "required", label: "想讀的領域", ask: "申請領域" },
  { path: "goal.intake", tier: "required", label: "預計入學", ask: "入學時間" },
  { path: "finance.budget_cap_twd", tier: "required", label: "預算上限", ask: "預算上限" },
  { path: "finance.own_funds_twd", tier: "calc", label: "自備款", ask: "自備資金" },
  { path: "finance.family_support_twd", tier: "calc", label: "其他支援", ask: "其他支援（例如家人、公司補助）" },
  // 下面兩題只有算貸款時才用得到；要先知道學校保險才會算貸款，所以到那時候才問（when: "loan"）
  { path: "finance.family_income_band", tier: "calc", when: "loan", label: "家庭年收入級距", ask: "家庭年收入" },
  { path: "finance.expected_monthly_income_twd", tier: "calc", when: "loan", label: "畢業後預期月收入", ask: "畢業後預期月薪" },
  { path: "goal.city_preference", tier: "optional", label: "城市偏好", ask: "有想去或不想去的城市嗎？例如不要倫敦。" },
  { path: "goal.relax_order", tier: "optional", label: "可以放寬的條件", ask: "如果符合條件的學校太少，你比較能接受放寬城市，還是放寬預算？" },
  { path: "status.cards_held", tier: "optional", label: "持卡數", ask: "你現在有幾張信用卡？用來比較海外刷卡和學生卡額度。" },
];
const TIER_ORDER = { required: 0, helpful: 0, calc: 1, optional: 2 }; // helpful：順著必要題一起問，但不答也能往下走
const MAX_QUESTIONS_PER_TURN = 3;
const MAX_FOLLOW_UP_ROUNDS = 3;

function at(obj, path) {
  return path.split(".").reduce(function (value, key) {
    return value && typeof value === "object" && Object.prototype.hasOwnProperty.call(value, key) ? value[key] : undefined;
  }, obj);
}

function absent(value) {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return !value.trim();
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

/** 某個問題對應的欄位是否已經有答案。 */
function answered(profile, path) {
  if (path === "academic.grade") {
    return !absent(at(profile, "academic.grade_scale")) &&
      (!absent(at(profile, "academic.gpa")) || !absent(at(profile, "academic.percentage_avg")));
  }
  // 學生說「還沒想」預算：不替他編一個上限，記成未定就算回答過了
  if (path === "finance.budget_cap_twd" && at(profile, "finance.budget_open") === true) return true;
  if (path === "academic.language_test") return !absent(at(profile, "academic.language_test.type")) && !absent(at(profile, "academic.language_test.score"));
  if (path === "goal.city_preference") {
    var pref = at(profile, "goal.city_preference");
    return !!pref && (!absent(pref.include) || !absent(pref.exclude) || pref.none === true);
  }
  return !absent(at(profile, path));
}

/**
 * 還缺哪些欄位，依原稿的追問順序排好。
 * opts.skipped：學生說「不知道／不想回答」的欄位，選填與試算需要的就不再問（試算需要的由 C 用預設值並列入 assumptions）。
 */
function missing(profile, opts) {
  var skipped = (opts && opts.skipped) || [];
  return QUESTIONS.filter(function (q) {
    if (answered(profile, q.path)) return false;
    if (q.when === "loan" && !(opts && opts.loan)) return false;
    if (q.tier !== "required" && skipped.indexOf(q.path) !== -1) return false;
    return true;
  }).sort(function (a, b) { return TIER_ORDER[a.tier] - TIER_ORDER[b.tier]; });
}

/** 這一輪要問的題目：同一層級的先問，一次最多 3 題。 */
function nextQuestions(profile, opts) {
  var list = missing(profile, opts);
  if (!list.length) return [];
  var tier = list[0].tier;
  return list.filter(function (q) { return q.tier === tier; }).slice(0, MAX_QUESTIONS_PER_TURN);
}

/** 必要欄位都齊了才能派工給 B（原稿：必要欄位缺少不派工）。 */
function readyToDispatch(profile) {
  return missing(profile).every(function (q) { return q.tier !== "required"; });
}

function nowIso() {
  var d = new Date();
  var tz = -d.getTimezoneOffset();
  var sign = tz >= 0 ? "+" : "-";
  var pad = function (n) { return String(Math.floor(Math.abs(n))).padStart(2, "0"); };
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds()) +
    sign + pad(tz / 60) + ":" + pad(tz % 60);
}

/** 原稿 A 第七節第 1 點的共用信封。payload 由各 agent 自己定義。 */
function envelope(fields) {
  return {
    plan_id: fields.plan_id,
    revision: fields.revision,
    agent: fields.agent,
    status: fields.status || "ok",
    generated_at: fields.generated_at || nowIso(),
    payload: fields.payload === undefined ? null : fields.payload,
    assumptions: fields.assumptions || [],
    sources: fields.sources || [],
    ai_generated: fields.ai_generated === true,
  };
}

/** 依原稿的欄位分配表，只把該 agent 需要的欄位交出去（資料最小化）。 */
function projectFor(profile, agent) {
  return Profile.projectProfile(profile, agent);
}

module.exports = {
  QUESTIONS: QUESTIONS,
  MAX_QUESTIONS_PER_TURN: MAX_QUESTIONS_PER_TURN,
  MAX_FOLLOW_UP_ROUNDS: MAX_FOLLOW_UP_ROUNDS,
  at: at,
  answered: answered,
  missing: missing,
  nextQuestions: nextQuestions,
  readyToDispatch: readyToDispatch,
  envelope: envelope,
  validateEnvelope: Contract.validateEnvelope,
  projectFor: projectFor,
  nowIso: nowIso,
};
