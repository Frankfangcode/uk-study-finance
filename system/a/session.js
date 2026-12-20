"use strict";

const Contract = require("../contract.js");
const crypto = require("crypto");
const INCOME_TWD = { "<=114萬": 1140000, "114-120萬": 1200000, "120-200萬": 2000000, ">200萬": 2000001 }; // 和 modules/c/pipeline.js 的級距一樣（測試會比對）
const CONSENT_DAYS = 180; // 原稿：授權有效期 180 天（示意值）

function newId() {
  return "p-" + crypto.randomBytes(16).toString("hex");
}

/** 這台電腦的今天（台灣半夜用世界標準時間會差一天）。 */
function today() {
  return Contract.nowIso().slice(0, 10);
}

function addDays(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function createPlan() {
  const planId = newId();
  return {
    plan_id: planId,
    revision: 1,
    state: "INTAKE",
    use_model: false,
    profile: {
      plan_id: planId,
      revision: 1,
      consent: {
        consent_level: 0,
        consent_expires_at: null,
        marketing_consent: false,
        special_status_consent: false,
        uses_offshore_model: false,
      },
      academic: {},
      goal: { degree: "master" },
      finance: {},
      status: {},
    },
    rounds: 0,
    attempts: {},
    asked: [],
    skipped: [],
    snapshots: [],
    unclear: [],
    level2: "not_asked",
    transcript: [],
    results: {},
    review: null,
    retries: 0,
    insurance: {},
    offers: {}, // 學生上傳、確認過的學校來信：program_id → 學費、訂金、期限、獎學金
    pins: [], // 學生自己放進「先看」的學程
    unavailable: {}, // 這一輪試了 3 次還是失敗的 agent
    proposals: {}, // 剛讀完、還等學生確認的文件：編號 → 提案
    docs: {}, // 已採用的文件：transcript、language → 採用日期（學校來信記在 offers）
    history: [],
    ticket: null,
    trace: [],
  };
}

function say(plan, text, extra) {
  const msg = Object.assign({ role: "assistant", text: text }, extra || {});
  plan.transcript.push(msg);
  return msg;
}

function trace(plan, step, detail) {
  plan.trace.push({ at: Contract.nowIso(), state: plan.state, step: step, detail: detail || null });
}

// ---------- RUN_B → RUN_C → RUN_D → AGGREGATE → REVIEW ----------

function modelFor(plan, deps) {
  return deps.model && plan.use_model ? deps.model : null;
}
/** 共用筆記：學生自己說過、會影響錢的事（原話）。五隻都讀得到；學生可以在「小柴記得的事」刪掉。 */
function addNotes(plan, list) {
  plan.notes = (plan.notes || [])
    .concat(
      (list || []).filter(function (n) {
        return !(plan.notes || []).some(function (o) {
          return o.indexOf(n) !== -1;
        });
      })
    )
    .slice(-8);
}
function dropNote(plan, text) {
  plan.notes = (plan.notes || []).filter(function (n) {
    return n !== text;
  });
  return plan.notes;
}
function level2Granted(plan) {
  return (plan.profile.consent.consent_level || 0) >= 2;
}

module.exports = {
  CONSENT_DAYS,
  INCOME_TWD,
  addDays,
  addNotes,
  createPlan,
  dropNote,
  level2Granted,
  modelFor,
  say,
  today,
  trace,
};
