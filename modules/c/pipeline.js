/**
 * C 的固定 7 步流程：照 agent_c/agent_c.py 的 check_request → compute_program → run_c。
 * 順序寫死，模型不決定；每個數字都由 CTools（fin-calc 工具層）算，流程只負責串接。
 *
 *   1. 驗證輸入（同意等級、必要欄位）→ auth-required／input-required
 *   2. fx_rate      取匯率快照，同一次規劃後續學校沿用同一份
 *   3. cost_calc    總成本
 *   4. gap_calc     缺口與建議貸款
 *   5. loan_match   貸款方案配對（含 dsr 燈號）
 *   6. scenario_sim 壓力情境；fx_settlement 結匯申報提醒
 *   7. 說明         由 agent 層產生，記錄 explanation_by
 *
 * 輸出是 HW2 定義的共用信封（9 個欄位）：
 *   plan_id、revision、agent、status、payload、assumptions、sources、generated_at、ai_generated
 *
 * 和 agent_c 不同的地方（team 規則優先）：
 *   - 生活費沒給就回 insufficient，不用城市基準補值（未知不當成任何數字）。
 *   - 任何必要費用 status 是 pending，該校就是 insufficient，不出總成本與缺口。
 *   - prog.hold 有值（例如 E 審查沒有 PASS）時同樣不出確定值，note 寫原因。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./tools.js"), require("./engine.js"));
  else root.CPipeline = factory(root.CTools, root.CModule);
})(typeof globalThis !== "undefined" ? globalThis : this, function (T, C) {
  "use strict";

  var REQUIRED_PROFILE_FIELDS = {
    own_funds_twd: "自備款（台幣）",
    family_support_twd: "家庭支援（台幣）",
    degree: "學位別",
  };
  var REQUIRED_CONSENT_LEVEL = 2; // C 需要 Level 2 財務授權
  var PENDING = ["pending", "待確認"];

  function blank(v) {
    return v === null || v === undefined || (typeof v === "string" && v.trim() === "");
  }

  function call(name, args) {
    return T.callTool("C", name, args);
  }

  // ------------------------------------------------------- 1. 驗證輸入
  function checkRequest(req) {
    req = req || {};
    if ((Number(req.consent_level) || 0) < REQUIRED_CONSENT_LEVEL) {
      return { auth_required: true, missing: [], missing_fields: [] };
    }
    var profile = req.profile || {};
    var missing = Object.keys(REQUIRED_PROFILE_FIELDS).filter(function (k) { return blank(profile[k]); });
    if (!req.programs || !req.programs.length) missing.push("programs");
    return {
      auth_required: false,
      missing: missing,
      missing_fields: missing.map(function (k) { return { field: k, label: REQUIRED_PROFILE_FIELDS[k] || "學程成本資料（B）" }; }),
    };
  }

  // family_income_twd（數字）或 family_income_band（如 "<=114萬"）→ 年收入上限。
  function parseIncomeBand(profile) {
    profile = profile || {};
    if (!blank(profile.family_income_twd)) return Number(profile.family_income_twd);
    var band = profile.family_income_band;
    if (!band) return null;
    var m = /([\d.]+)\s*萬/.exec(String(band));
    if (m) return Number(m[1]) * 10000;
    m = /[\d,]+/.exec(String(band));
    return m ? Number(m[0].replace(/,/g, "")) : null;
  }

  function insufficient(pid, prog, note, missing, extra) {
    var out = {
      school_id: pid,
      university: prog.university || null,
      program: prog.program || null,
      status: "insufficient",
      note: note,
      missing_fields: missing || [],
      assumptions: [],
      sources: [],
    };
    Object.keys(extra || {}).forEach(function (k) { out[k] = extra[k]; });
    return out;
  }

  // ------------------------------------------------- 2〜6 逐校試算
  function computeProgram(prog, req, snapshotId) {
    // 學程可以帶自己的 profile 覆寫（team 每校快照的可用資金各自計算）。
    var profile = Object.assign({}, req.profile || {}, prog.profile || {});
    var costs = prog.costs || {};
    var assumptions = [];
    var sources = [];
    var pid = prog.program_id || "unknown";
    var tuition = costs.tuition || {};
    var currency = tuition.currency || "GBP";

    // 2. 匯率（就算後面不能算，也先鎖快照，讓同一次規劃一致）
    var fx = call("fx_rate", { currency: currency, snapshot_id: snapshotId });
    if (prog.fx_rate_override !== undefined && prog.fx_rate_override !== null) {
      // 學生自己填的匯率：不是任何快照，照實標成假設。
      fx = Object.assign({}, fx, { rate: Number(prog.fx_rate_override), fx_snapshot_id: null, as_of: null, is_estimate: true, note: "學生自填的匯率假設" });
    }
    var fxInfo = { rate: fx.rate, as_of: fx.as_of, is_estimate: fx.is_estimate, fx_snapshot_id: fx.fx_snapshot_id };

    if (blank(tuition.amount) || PENDING.indexOf(tuition.status) >= 0) {
      return insufficient(pid, prog, "學費待確認，此學程缺口尚未完整", [{ field: "costs.tuition", label: "學費" }], { fx: fxInfo });
    }
    var pendingItems = [];
    Object.keys(costs).forEach(function (key) {
      var c = costs[key];
      if (c && typeof c === "object" && !Array.isArray(c) && PENDING.indexOf(c.status) >= 0) {
        pendingItems.push({ field: "costs." + key, label: c.label || key });
      }
    });
    var living = costs.living || {};
    if (blank(living.monthly)) pendingItems.push({ field: "costs.living", label: "生活費" });
    var settle = call("fx_settlement", { tuition_foreign: Number(tuition.amount), fx: fx.rate });
    if (pendingItems.length) {
      return insufficient(pid, prog, "還有待確認的必要費用：" + pendingItems.map(function (p) { return p.label; }).join("、") + "。待確認不當成 0，總成本與缺口尚未確定。",
        pendingItems, { fx: fxInfo, fx_settlement: settle });
    }
    if (prog.hold) {
      return insufficient(pid, prog, prog.hold, [], { fx: fxInfo, fx_settlement: settle });
    }

    if (fx.fx_snapshot_id) {
      sources.push({ field: "fx_rate", url: fx.source_url, updated_at: fx.updated_at });
      if (fx.is_estimate) assumptions.push(currency + " 匯率採 " + fx.rate + "（快照 " + fx.fx_snapshot_id + "，" + String(fx.as_of).slice(0, 10) + "，示意）");
    } else {
      assumptions.push(currency + " 匯率採 " + fx.rate + "（學生自填的假設，不是快照）");
    }

    var months = Number(prog.duration_months || living.months || 12);
    var livingMonths = Number(living.months || months);
    var monthlyLiving = Number(living.monthly);

    var oneOff = 0;
    ["visa_fee", "health_surcharge"].forEach(function (key) {
      if (costs[key] && !blank(costs[key].amount)) oneOff += Number(costs[key].amount);
    });
    (costs.other_one_off || []).forEach(function (item) { oneOff += Number(item.amount) || 0; });

    // 學程可以帶自己的台幣支出與預備金比例（team 的每校快照各自發布）；沒有就用請求層級的值。
    var twdRaw = blank(prog.twd_expenses_twd) ? req.twd_expenses_twd : prog.twd_expenses_twd;
    var twdExpenses = Number(twdRaw || 0);
    if (blank(twdRaw)) assumptions.push("未提供機票等台幣支出，以 0 計");
    var reserveRatio = blank(prog.reserve_ratio) ? req.reserve_ratio : prog.reserve_ratio;
    var handoff = req.handoff_to_C || {};
    if (!blank(handoff.mandatory_insurance_twd)) {
      twdExpenses += Number(handoff.mandatory_insurance_twd);
      assumptions.push("已納入 D 回傳的學校強制保險費 NT$" + Number(handoff.mandatory_insurance_twd).toLocaleString("en-US"));
    }

    Object.keys(costs).forEach(function (key) {
      var c = costs[key];
      if (c && typeof c === "object" && c.source_url) sources.push({ field: key, url: c.source_url, updated_at: c.updated_at || null });
    });

    // 只扣「確定符合」的獎學金（B 與 C 的約定 2）。台幣計價的另外記，不隨匯率變動。
    var schForeignEquiv = 0;
    var schTwdFixed = 0;
    var schTwd = 0;
    var pendingSch = [];
    (prog.scholarships || []).forEach(function (s) {
      if (blank(s.amount_total_est)) return;
      if (s.eligibility !== "eligible") { pendingSch.push(s.id); return; }
      var sCur = (s.currency || currency).toUpperCase();
      var amt = Number(s.amount_total_est);
      if (sCur === "TWD" || sCur === "NTD") {
        schTwdFixed += amt;
        schTwd += amt;
        return;
      }
      var sFx = sCur === currency ? fx : call("fx_rate", { currency: sCur, snapshot_id: fx.fx_snapshot_id });
      schTwd += amt * sFx.rate;
      schForeignEquiv += amt * sFx.rate / fx.rate;
    });
    if (pendingSch.length) assumptions.push("申請中或可能符合的獎學金（" + pendingSch.join(", ") + "）未計入可用資金");

    // 3. 總成本
    var cost = call("cost_calc", {
      tuition: Number(tuition.amount), monthly_living: monthlyLiving, months: livingMonths,
      one_off_foreign: oneOff, fx: fx.rate, twd_expenses: twdExpenses, reserve_ratio: reserveRatio,
    });
    assumptions = assumptions.concat(cost.assumptions || []);
    // 4. 缺口
    var gap = call("gap_calc", {
      total_cost_twd: cost.total_cost_twd, own_funds_twd: Number(profile.own_funds_twd),
      family_support_twd: Number(profile.family_support_twd), confirmed_scholarship_twd: schTwd,
    });

    var income = blank(profile.expected_monthly_income_twd) ? null : Number(profile.expected_monthly_income_twd);
    if (!income) assumptions.push("未提供畢業後預期月收入，負擔比無法計算，需以保證人或家庭收入評估");
    var familyIncome = parseIncomeBand(profile);
    if (familyIncome === null) assumptions.push("未提供家庭年收入，寬限期利息以「無補貼」保守估計");

    // 5. 貸款配對
    var loans = { options: [], excluded: [], ranking_basis: null };
    if (gap.suggested_loan_twd > 0) {
      loans = call("loan_match", {
        loan_amount: gap.suggested_loan_twd, degree: profile.degree, family_income_twd: familyIncome,
        rate_overrides: req.loan_rate_overrides || null,
        duration_months: months, monthly_income: income, siblings_abroad: Number(profile.siblings_abroad) || 0,
      });
      assumptions.push("利率為機動計息試算值，實際以銀行公告為準");
      loans.options.forEach(function (o) {
        sources.push({ field: "loan:" + o.loan_id, url: o.source_url, updated_at: o.updated_at });
      });
    }

    // 6. 情境：用教育部留學貸款的條件（若符合），否則用排名第一的方案。
    var ref = loans.options.filter(function (o) { return o.loan_id === "MOE-STUDY-ABROAD"; })[0] || loans.options[0] || null;
    var refCap = null;
    if (ref) refCap = ref.loan_id === "MOE-STUDY-ABROAD" ? C.MOE_LOAN.capByDegree[profile.degree === "phd" ? "phd" : "master"] : C.PERSONAL_LOAN.capTwd;
    var scen = call("scenario_sim", {
      base: {
        tuition: Number(tuition.amount), monthly_living: monthlyLiving, months: livingMonths,
        one_off_foreign: oneOff, fx: fx.rate, twd_expenses: twdExpenses, reserve_ratio: reserveRatio,
        own_funds_twd: Number(profile.own_funds_twd), family_support_twd: Number(profile.family_support_twd),
        confirmed_scholarship_foreign: schForeignEquiv, confirmed_scholarship_twd: schTwdFixed,
        loan_rate: ref ? ref.rate : null, amortize_months: ref ? ref.amortize_months : null,
        loan_cap: refCap, monthly_income: income,
      },
    });

    return {
      school_id: pid,
      university: prog.university || null,
      program: prog.program || null,
      city: prog.city || null,
      in_london: prog.in_london === undefined ? null : prog.in_london,
      duration_months: months,
      status: "ok",
      currency: currency,
      fx: fxInfo,
      cost_breakdown: cost,
      total_cost_twd: cost.total_cost_twd,
      confirmed_scholarship_twd: T.yuan(schTwd),
      gap_twd: gap.gap_twd,
      surplus_twd: gap.surplus_twd,
      loan_amount: gap.suggested_loan_twd,
      gap_calc: gap,
      loans: loans.options,
      loans_excluded: loans.excluded,
      ranking_basis: loans.ranking_basis,
      fx_settlement: settle,
      scenarios: scen.scenarios,
      // 交給 D 的欄位
      for_D: {
        monthly_living_foreign: monthlyLiving,
        currency: currency,
        months: livingMonths,
        tuition_foreign: Number(tuition.amount),
        deposit_foreign: tuition.deposit === undefined ? null : tuition.deposit,
        fx_snapshot_id: fx.fx_snapshot_id,
      },
      missing_fields: [],
      assumptions: assumptions,
      sources: sources,
    };
  }

  function unique(list) {
    var out = [];
    list.forEach(function (x) { if (out.indexOf(x) === -1) out.push(x); });
    return out.sort();
  }

  /**
   * 完整跑一次 C。回傳 { state, missing_fields?, envelope? }：
   *   state = "auth-required" | "input-required" | "completed" | "failed"
   * opts.now 可以固定 generated_at（測試用）。
   */
  function runC(req, opts) {
    opts = opts || {};
    var check = checkRequest(req);
    if (check.auth_required) return { state: "auth-required", note: "需要 Level " + REQUIRED_CONSENT_LEVEL + " 財務授權", missing_fields: [] };
    if (check.missing.length) return { state: "input-required", missing_fields: check.missing_fields };

    var snapshotId = req.fx_snapshot_id || null;
    var schools = [];
    try {
      req.programs.forEach(function (prog) {
        var school = computeProgram(prog, req, snapshotId);
        schools.push(school);
        if (school.fx && school.fx.fx_snapshot_id) snapshotId = school.fx.fx_snapshot_id; // 後續學校沿用同一快照
      });
    } catch (err) {
      return { state: "failed", error: String((err && err.message) || err), note: "工具重試後仍失敗，這部分暫時無法提供" };
    }

    var ok = schools.filter(function (s) { return s.status === "ok"; });
    var missing = [];
    schools.forEach(function (s) {
      (s.missing_fields || []).forEach(function (m) { missing.push(Object.assign({ school_id: s.school_id }, m)); });
    });
    var envelope = {
      plan_id: req.plan_id || null,
      revision: req.revision == null ? null : req.revision,
      agent: "C",
      status: ok.length === schools.length ? "ok" : "insufficient",
      payload: {
        fx_snapshot_id: snapshotId,
        schools: schools,
        missing_fields: missing,
        explanation: null,
        explanation_by: null,
      },
      assumptions: unique([].concat.apply([], schools.map(function (s) { return s.assumptions || []; }))),
      sources: [].concat.apply([], schools.map(function (s) { return s.sources || []; })),
      generated_at: opts.now || new Date().toISOString(),
      ai_generated: true,
    };
    return { state: "completed", missing_fields: missing, envelope: envelope };
  }

  // 第 7 步：把說明與作者寫回信封（作者是模型名稱或「規則模板」與原因，方便 E 稽核）。
  function attachExplanation(envelope, text, by) {
    if (!envelope || !envelope.payload) return envelope;
    envelope.payload.explanation = text;
    envelope.payload.explanation_by = by;
    return envelope;
  }

  /**
   * team 介面：把 A 已發布的快照（含 C 的 plan）轉成 agent_c 格式的請求，不重算任何數字。
   * entries: [{ key, published, released, hold }]
   * opts: { plan_id, revision, livingMonths, consent_level }
   */
  function requestFromPublished(entries, opts) {
    opts = opts || {};
    var snapshotId = null;
    var programs = entries.map(function (item) {
      var published = item.published;
      var plan = published.plan;
      var programme = published.programme || {};
      var costs = {};
      var otherOneOff = [];
      var twd = 0;
      var twdKnown = false;
      if (plan.fxSnapshot && !snapshotId) snapshotId = plan.fxSnapshot.id;
      plan.lines.forEach(function (line) {
        var pending = line.inclusion === "pending" || (!line.known && line.inclusion !== "included" && line.inclusion !== "none");
        if (pending) {
          costs[line.id] = { status: "pending", label: line.name };
          return;
        }
        if (line.inclusion === "included" || line.inclusion === "none") return;
        if (line.id === "tuition") {
          costs.tuition = {
            amount: line.amount, currency: line.currency, status: "verified",
            deposit: plan.deposit ? plan.deposit.amount : null,
            source_url: line.sourceUrl || null,
          };
        } else if (line.id === "living") {
          var months = opts.livingMonths || 12;
          costs.living = { monthly: line.amount / months, months: months, currency: line.currency, status: "assumption" };
        } else if (line.currency === "TWD") {
          twd += line.amount;
          twdKnown = true;
        } else {
          otherOneOff.push({ item: line.name, amount: line.amount });
        }
      });
      if (!costs.tuition) costs.tuition = costs.tuition || { status: "pending", label: "學費" };
      costs.other_one_off = otherOneOff;
      var scholarship = plan.funds && plan.funds.scholarship > 0 ? plan.funds.scholarship : 0;
      return {
        program_id: item.key,
        university: programme.school_name_zh || programme.school_name || item.key,
        program: programme.program_name || null,
        duration_months: item.courseMonths || programme.course_length_months || null,
        costs: costs,
        twd_expenses_twd: twdKnown ? twd : null,
        reserve_ratio: plan.reserveRate,
        fx_rate_override: plan.fxSnapshot ? null : plan.fxRate,
        profile: {
          own_funds_twd: plan.funds ? plan.funds.savings : null,
          family_support_twd: plan.funds ? plan.funds.family : null,
          expected_monthly_income_twd: plan.incomeMonthly,
        },
        scholarships: scholarship ? [{ id: "counted-scholarships", eligibility: "eligible", amount_total_est: scholarship, currency: "TWD" }] : [],
        hold: item.released ? null : (item.hold || "E 審查沒有 PASS，確定值先不輸出"),
      };
    });
    return {
      plan_id: opts.plan_id || "plan-site",
      revision: opts.revision == null ? 1 : opts.revision,
      // 網站上是學生自己操作自己的資料，視同已給 Level 2 同意；正式版由 A 帶入。
      consent_level: opts.consent_level == null ? REQUIRED_CONSENT_LEVEL : opts.consent_level,
      fx_snapshot_id: snapshotId,
      profile: {
        own_funds_twd: entries.length ? entries[0].published.plan.funds.savings : null,
        family_support_twd: entries.length ? entries[0].published.plan.funds.family : null,
        degree: "master",
        family_income_twd: opts.familyIncomeTwd == null ? null : opts.familyIncomeTwd,
        siblings_abroad: opts.siblingsAbroad || 0,
      },
      loan_rate_overrides: opts.loanRateOverrides || null,
      programs: programs,
    };
  }

  return {
    requestFromPublished: requestFromPublished,
    REQUIRED_PROFILE_FIELDS: REQUIRED_PROFILE_FIELDS,
    REQUIRED_CONSENT_LEVEL: REQUIRED_CONSENT_LEVEL,
    checkRequest: checkRequest,
    parseIncomeBand: parseIncomeBand,
    computeProgram: computeProgram,
    runC: runC,
    attachExplanation: attachExplanation,
  };
});
