"use strict";

const CTools = require("../../modules/c/tools.js");
const Contract = require("../contract.js");
const { publicReview, runPipeline } = require("./pipeline.js");
const { createPlan, say, today, trace } = require("./session.js");
// ---------- 記住這次結果（學生自己按了才存） ----------

const SAVED = [
  "notes",
  "plan_id",
  "revision",
  "use_model",
  "profile",
  "skipped",
  "level2",
  "results",
  "report",
  "review",
  "insurance",
  "offers",
  "pins",
  "unavailable",
  "docs",
  "quick",
  "only_letters",
  "fx_snapshot_id",
  "history",
  "need_loan",
];
/** 存下來的只有確認過的欄位和算好的結果；聊天內容、上傳的檔案都不存。 */
function toSaved(plan) {
  if (plan.state !== "PRESENT" || !plan.report || !plan.review || plan.review.review_status !== "PASS")
    return null;
  const out = { version: 1, saved_at: Contract.nowIso(), expires_at: plan.profile.consent.consent_expires_at };
  SAVED.forEach(function (k) {
    out[k] = plan[k];
  });
  return JSON.parse(JSON.stringify(out));
}
/** 讀回來：過期、格式不對、沒通過審查的都不收。 */
function fromSaved(s, now) {
  if (
    !s ||
    s.version !== 1 ||
    !s.report ||
    !s.review ||
    s.review.review_status !== "PASS" ||
    !s.profile ||
    !s.profile.consent ||
    !(s.expires_at >= (now || today()))
  )
    return null;
  const plan = createPlan();
  SAVED.forEach(function (k) {
    if (s[k] !== undefined) plan[k] = s[k];
  });
  const f = plan.report.funds;
  if (f && f.support_twd === undefined && typeof f.family_twd === "number") {
    f.support_twd = f.family_twd;
    delete f.family_twd;
    delete f.family_open;
  } // 2026-12-20 以前存的欄位名
  try {
    if (plan.fx_snapshot_id)
      CTools.callTool("C", "fx_rate", { currency: "GBP", snapshot_id: plan.fx_snapshot_id });
  } catch (err) {
    plan.fx_snapshot_id = null;
  } // 匯率快照已經不在了：下次重算用最新的
  plan.state = "PRESENT";
  plan.saved_at = s.saved_at;
  plan.saved = true;
  trace(plan, "resumed", null);
  say(plan, plan.report.narrative, {
    ui: { type: "report", report: plan.report, review: publicReview(plan.review) },
  });
  return plan;
}

/**
 * 隔一段時間再打開：用最新的資料重算一次，說出變了什麼（匯率、學費、獎學金、過了的期限）。
 * 算不出來就留著原本的結果，不讓學生看到壞掉的畫面。
 */
async function refresh(plan, deps) {
  const now = (deps && deps.today) || today(),
    before = JSON.parse(JSON.stringify(plan)),
    old = before.report;
  try {
    plan.quick = true;
    plan.revision += 1;
    plan.profile.revision = plan.revision;
    plan.fx_snapshot_id = null;
    await runPipeline(plan, Object.assign({}, deps, { model: null }));
    if (plan.state !== "PRESENT" || !plan.report || !plan.review || plan.review.review_status !== "PASS")
      throw new Error("重算沒有通過審查");
    if ((old.candidates || []).length && !(plan.report.candidates || []).length)
      throw new Error("重算後一個課程都沒有，多半是資料讀不到");
  } catch (err) {
    console.error("重新打開時沒有更新：" + (err && err.message));
    Object.keys(before).forEach(function (k) {
      plan[k] = before[k];
    });
    plan.changes = null;
    return null;
  }
  plan.changes = {
    since: String(plan.saved_at || "").slice(0, 10),
    list: whatChanged(old, plan.report, String(plan.saved_at || "").slice(0, 10), now),
  };
  return plan.changes;
}
/** 兩份結果差在哪。回傳 [{ program_id（null 是全部都影響）, text }]，影響最大的在前。 */
function whatChanged(a, b, since, now) {
  const out = [],
    was = {},
    wan = function (n) {
      return Math.round(Math.abs(n) / 10000);
    };
  (a.candidates || []).forEach(function (c) {
    was[c.program_id] = c;
  });
  const first = (b.candidates || []).find(function (c) {
    return was[c.program_id] && was[c.program_id].budget && c.budget;
  });
  if (first) {
    const r0 = was[first.program_id].budget.fx_rate,
      r1 = first.budget.fx_rate;
    if (r0 && r1 && Math.abs(r1 - r0) >= 0.1)
      out.push({
        program_id: null,
        text:
          "英鎊從 " +
          r0 +
          " 元變成 " +
          r1 +
          " 元，一年的費用大約" +
          (r1 > r0 ? "多" : "少") +
          " " +
          wan((r1 - r0) * first.cost.total_gbp * 1.05) +
          " 萬",
      });
  }
  (b.candidates || []).forEach(function (c) {
    const o = was[c.program_id];
    if (!o) return;
    const add = function (text) {
        out.push({ program_id: c.program_id, text: text });
      },
      t0 = o.cost.items.tuition.amount,
      t1 = c.cost.items.tuition.amount,
      ids = (o.scholarships || []).map(function (s) {
        return s.id;
      });
    if (!t0 && t1) add(c.school_name_zh + "公布學費了，" + t1.toLocaleString("en-GB") + " 英鎊");
    else if (t0 && t1 && t0 !== t1)
      add(
        c.school_name_zh +
          "的學費從 " +
          t0.toLocaleString("en-GB") +
          " 改成 " +
          t1.toLocaleString("en-GB") +
          " 英鎊"
      );
    (c.scholarships || []).forEach(function (s) {
      const grant =
        s.amount && s.amount.currency === "GBP"
          ? s.amount.amount.toLocaleString("en-GB") + " 英鎊的獎學金"
          : "獎學金";
      if (s.school && ids.indexOf(s.id) === -1 && s.verdict !== "not_eligible") {
        add(c.school_name_zh + "多了一筆 " + grant);
        return;
      }
      const gone = (s.rounds || []).filter(function (x) {
          return x.closes >= since && x.closes < now;
        }),
        next = (s.rounds || []).find(function (x) {
          return x.closes >= now;
        });
      if (gone.length)
        add(
          c.school_name_zh +
            " " +
            grant +
            "，" +
            day(gone[gone.length - 1].closes) +
            " 那一輪截止了，" +
            (next ? "下一輪到 " + day(next.closes) : "這一年度沒有下一輪")
        );
    });
  });
  return out;
}
function day(t) {
  return t.slice(0, 4) + "/" + Number(t.slice(5, 7)) + "/" + Number(t.slice(8, 10));
}

module.exports = { fromSaved, refresh, toSaved, whatChanged };
