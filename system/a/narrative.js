"use strict";

const Base = require("../../agents/base.js");
const { modelFor, trace } = require("./session.js");
/**
 * 規劃時寫說明用的模型。plan.quick：數字算完就先給結果（整套計算約 30 毫秒），說明先用固定寫法，
 * AI 的說明由 writeNotes 在背景補上。學生等的是選校和費用，不是文字。
 */
function writerFor(plan, deps) {
  return plan.quick ? null : modelFor(plan, deps);
}

async function writeNarrative(plan, deps, report) {
  const facts = narrativeFacts(report);
  const model = plan.fixed_text ? null : writerFor(plan, deps);
  if (model) {
    try {
      const text = await model.text({
        system:
          Base.SYSTEM_PROMPT +
          "\n你是 A 統籌 Agent，把 B、C、D 的結果寫成一段總結，讀者是準備申請英國碩士的大學生與應屆畢業生，語氣專業、精簡、有溫度，不說教、不用口語化的比喻：先說符合條件的課程共幾個、夢幻適中保底各幾個，再說總費用或資金缺口的範圍，最後建議一項最值得補充的資料。費用一律稱為「估算」，學校保險稱為「學校指定保險」；不要寫「確定值、條件試算、參考值、主清單、校方強制保險」。只能引用 JSON 裡的數字，80 字以內，純文字一段；金額寫成 NT$ 加千分位；不要提「模組」「JSON」「欄位」這類系統用語；「學程」一律寫「課程」。",
        messages: [{ role: "user", content: JSON.stringify(facts) }],
        effort: "low",
      });
      const check = Base.verifySummary(text, { facts: facts });
      if (check.ok) return { text: text, by: model.model };
      trace(plan, "narrative_rejected", check.problems);
    } catch (err) {
      trace(plan, "narrative_failed", err.message);
    }
  }
  return { text: templateNarrative(report), by: "規則模板" };
}

/**
 * 給模型寫串場用的精簡摘要。整包 B、C、D 結果在學程多的時候很大（約 30 個候選時近 20 萬字元），
 * 模型也數不出各層數量；這裡先由程式算好它需要引用的數字，數字核對也只對這份摘要。
 */
function narrativeFacts(report) {
  const cands = report.candidates || [];
  const tiers = { reach: 0, match: 0, safety: 0, pending: 0 };
  cands.forEach(function (c) {
    if (tiers[c.tier] !== undefined) tiers[c.tier] += 1;
  });
  const out = {
    candidates_total: cands.length,
    tiers: tiers,
    tier_names: { reach: "夢幻", match: "適中", safety: "保底", pending: "待確認" },
    presessional_total: (report.presessional || []).length,
    excluded_total: (report.excluded || []).length,
    over_budget_total: cands.filter(function (c) {
      return c.budget && c.budget.status === "over";
    }).length,
    tuition_pending_total: cands.filter(function (c) {
      return !c.cost || c.cost.total_gbp === null;
    }).length,
    relaxed: (report.relax_log || []).map(function (x) {
      return x.label;
    }),
    public_only: report.public_only,
    could_not_compute: (report.unavailable || []).map(function (a) {
      return a === "C" ? "費用試算暫時無法提供" : "付款方式比較暫時無法提供";
    }),
  };
  if (report.finance) {
    const schools = report.finance.schools || [];
    const ok = schools.filter(function (x) {
      return x.status === "ok";
    });
    const ref = schools.filter(function (x) {
      return x.status !== "ok" && x.reference;
    });
    function range(list, pick) {
      const v = list.map(pick).filter(function (n) {
        return typeof n === "number";
      });
      return v.length ? { min: Math.min.apply(null, v), max: Math.max.apply(null, v) } : null;
    }
    out.finance = {
      computed_total: ok.length,
      conditional_total: ok.filter(function (x) {
        return x.conditional;
      }).length,
      reference_only_total: ref.length,
      gap_twd_range: range(ok, function (x) {
        return x.gap_twd;
      }),
      reference_gap_twd_range: range(ref, function (x) {
        return x.reference.gap_twd;
      }),
      pending_reason: ref.length ? "校方強制保險待確認，確定的總成本與缺口先不出" : null,
      missing_fields: report.finance.missing_fields || [],
    };
  }
  return out;
}

function templateNarrative(report) {
  const counts = { reach: 0, match: 0, safety: 0, pending: 0 };
  (report.candidates || []).forEach(function (c) {
    counts[c.tier] = (counts[c.tier] || 0) + 1;
  });
  const parts = [
    "符合條件的課程共 " +
      (report.candidates || []).length +
      " 個：夢幻 " +
      counts.reach +
      "、適中 " +
      counts.match +
      "、保底 " +
      counts.safety +
      "、待確認 " +
      counts.pending +
      "。",
  ];
  if ((report.unavailable || []).indexOf("C") !== -1) parts.push("費用試算暫時無法提供，選校結果不受影響。");
  else if (report.public_only) parts.push("尚未填寫資金，目前僅列出總費用。");
  else if (report.finance) {
    const s = report.finance.schools || [];
    const ok = s.filter(function (x) {
      return x.status === "ok";
    }).length;
    parts.push(ok ? ok + " 個課程已完成資金缺口與貸款試算。" : "費用為估算值，未含學校指定保險。");
  }
  return parts.join("");
}

module.exports = { writerFor, writeNarrative, narrativeFacts };
