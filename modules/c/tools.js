/**
 * C 的計算工具層：照 agent_c/fin_calc_mcp.py（fin-calc-mcp）的介面做成 8 個唯讀工具。
 *
 *   fx_rate、cost_calc、gap_calc、loan_match、amortize、dsr、scenario_sim、fx_settlement
 *   resources：fin://moe-loan-terms（貸款條件表）
 *
 * 網站是靜態頁，沒有真的 MCP 伺服器；這裡保留同樣的工具名、參數（snake_case）與回傳欄位，
 * 由 callTool(caller, name, args) 呼叫。規則：
 *   - 每個工具都是純計算、唯讀、同樣輸入得到同樣輸出（readOnlyHint / idempotentHint）。
 *   - 每個回傳都附 formula、source_url、updated_at，讓報告裡的每個數字都追得到出處。
 *   - 金額四捨五入到元（ROUND_HALF_UP），跟 agent_c 的 Decimal 算法對得上。
 *   - 權限照 HW3 圖 7：B 只能呼叫 fx_rate；C 可以呼叫全部；其他模組沒有權限。
 *     正式版要用 OAuth 2.1 token scope 驗證，這裡只能用程式約定。
 *   - 計算一律交給 CModule（engine.js），這裡只換成 agent_c 的介面，不另寫一套規則。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./engine.js"));
  else root.CTools = factory(root.CModule);
})(typeof globalThis !== "undefined" ? globalThis : this, function (C) {
  "use strict";

  var RESERVE_RATIO = 0.05;
  var RULES_UPDATED = "2026-12-09";
  var SETTLEMENT_BASIS = "外匯收支或交易申報辦法：新臺幣 50 萬元以上等值外匯收支須填報申報書（R-07）";

  function num(v) {
    var n = C.asNum(v);
    return n === null ? null : n;
  }

  // 四捨五入到元，遠離零（等同 Python Decimal ROUND_HALF_UP）。先收斂浮點雜訊再捨入。
  function yuan(x) {
    var v = Number(x);
    if (!isFinite(v)) return null;
    var a = Number(Math.abs(v).toFixed(6));
    var r = Math.round(a);
    return v < 0 ? -r : r;
  }

  function round3(x) {
    return Math.round(Number((x * 1000).toFixed(6))) / 1000;
  }

  function need(args, keys) {
    keys.forEach(function (k) {
      if (num(args[k]) === null) throw toolError("bad_input", "缺少或無效的參數 " + k + "（空白不會被當成 0）");
    });
  }

  function toolError(code, message) {
    var err = new Error(message);
    err.code = code;
    return err;
  }

  // ------------------------------------------------------------- 1. fx_rate
  function fxRate(args) {
    args = args || {};
    var currency = String(args.currency || "").toUpperCase();
    if (!currency) throw toolError("bad_input", "缺少 currency");
    var id = args.snapshot_id;
    if (!id) {
      id = Object.keys(C.FX_SNAPSHOTS).sort(function (a, b) {
        return C.FX_SNAPSHOTS[a].asOf < C.FX_SNAPSHOTS[b].asOf ? 1 : -1;
      })[0];
    }
    var snap = C.FX_SNAPSHOTS[id];
    if (!snap) throw toolError("not_found", "找不到匯率快照 " + id);
    var rate;
    if (currency === "TWD" || currency === "NTD") rate = 1;
    else if (snap.rates[currency] !== undefined) rate = snap.rates[currency];
    else throw toolError("not_found", "快照 " + id + " 沒有 " + currency + " 匯率");
    return {
      currency: currency,
      rate: rate,
      fx_snapshot_id: id,
      as_of: snap.asOf,
      is_estimate: snap.isEstimate,
      note: snap.note,
      formula: "取快照 " + id + " 的 " + currency + "→TWD 匯率；同一次規劃沿用同一份快照",
      source_url: snap.sourceUrl,
      updated_at: snap.asOf,
    };
  }

  // ----------------------------------------------------------- 2. cost_calc
  function costCalc(args) {
    args = args || {};
    need(args, ["tuition", "monthly_living", "months", "one_off_foreign", "fx"]);
    var fx = num(args.fx);
    var tuition = num(args.tuition);
    var living = num(args.monthly_living) * num(args.months);
    var oneOff = num(args.one_off_foreign);
    var twdExp = num(args.twd_expenses) || 0;
    var reserveRatio = num(args.reserve_ratio);
    if (reserveRatio === null) reserveRatio = RESERVE_RATIO;
    var foreign = tuition + living + oneOff;
    var subtotal = foreign * fx + twdExp;
    var reserve = subtotal * reserveRatio;
    return {
      breakdown_foreign: { tuition: tuition, living: living, one_off: oneOff, total: foreign },
      breakdown_twd: {
        tuition: yuan(tuition * fx),
        living: yuan(living * fx),
        one_off: yuan(oneOff * fx),
        twd_expenses: yuan(twdExp),
        reserve: yuan(reserve),
      },
      total_cost_twd: yuan(subtotal + reserve),
      reserve_ratio: reserveRatio,
      assumptions: ["預備金比例 " + reserveRatio * 100 + "% 是假設"],
      formula: "(tuition + monthly_living×months + one_off) × fx + twd_expenses，再 × (1 + reserve_ratio)",
      source_url: null,
      updated_at: RULES_UPDATED,
    };
  }

  // ------------------------------------------------------------ 3. gap_calc
  function gapCalc(args) {
    args = args || {};
    need(args, ["total_cost_twd", "own_funds_twd", "family_support_twd"]);
    var gap = yuan(num(args.total_cost_twd) - num(args.own_funds_twd) - num(args.family_support_twd) -
      (num(args.confirmed_scholarship_twd) || 0));
    return {
      gap_twd: gap,
      surplus_twd: gap < 0 ? -gap : 0,
      suggested_loan_twd: C.suggestLoan(gap),
      formula: "total_cost − own_funds − family_support − confirmed_scholarship；貸款 = ceil(缺口 / 10000) × 10000",
      source_url: null,
      updated_at: RULES_UPDATED,
    };
  }

  // ------------------------------------------------------------ 6. amortize
  function amortize(args) {
    args = args || {};
    need(args, ["principal", "annual_rate", "amortize_months"]);
    var p = num(args.principal);
    var rate = num(args.annual_rate);
    var g = num(args.grace_months) || 0;
    var n = num(args.amortize_months);
    var gr = num(args.grace_rate);
    if (gr === null) gr = rate;
    var graceMonthly = p * gr / 12;
    var monthly = C.rawMonthlyPayment(p, rate, n);
    var graceTotal = graceMonthly * g;
    var amortTotal = monthly * n - p;
    return {
      principal: yuan(p),
      grace_monthly: yuan(graceMonthly),
      monthly: yuan(monthly),
      grace_months: g,
      amortize_months: n,
      interest_grace_total: yuan(graceTotal),
      interest_amortize_total: yuan(amortTotal),
      total_interest: yuan(graceTotal + amortTotal),
      formula: "寬限期月息 = P × grace_rate ÷ 12；攤還月付 = P × r ÷ (1 − (1 + r)^−n)，r = 年利率 ÷ 12",
      source_url: null,
      updated_at: RULES_UPDATED,
    };
  }

  // ----------------------------------------------------------------- 7. dsr
  function dsr(args) {
    args = args || {};
    var income = num(args.monthly_income);
    var payment = num(args.monthly_payment);
    if (!income || income <= 0 || payment === null) {
      var u = C.dsrLight(null);
      return {
        dsr: null, light: u.light, label: u.label, note: u.advice,
        formula: "monthly_payment ÷ monthly_income", source_url: null, updated_at: RULES_UPDATED,
      };
    }
    var ratio = round3(payment / income);
    var d = C.dsrLight(ratio * 100);
    return {
      dsr: ratio, light: d.light, label: d.label, note: d.advice,
      formula: "monthly_payment ÷ monthly_income；≤20% 綠、≤30% 黃、其餘紅",
      source_url: null,
      updated_at: RULES_UPDATED,
    };
  }

  // ---------------------------------------------------------- 4. loan_match
  function loanMatch(args) {
    args = args || {};
    need(args, ["loan_amount"]);
    var degree = args.degree === "phd" ? "phd" : "master";
    var income = num(args.monthly_income);
    // 選填 rate_overrides：學生在頁面上改過的教育部利率與期數（改了就是學生的假設，額度上限仍照教育部）。
    var ov = args.rate_overrides || {};
    var cmp = C.compareLoans({
      amountTwd: num(args.loan_amount),
      moe: C.moeLoanInput({
        degree: degree, familyIncomeTwd: num(args.family_income_twd), siblingsAbroad: num(args.siblings_abroad) || 0,
        annualRate: num(ov.annual_rate), graceRate: num(ov.grace_rate), termMonths: num(ov.amortize_months), graceMonths: num(ov.grace_months),
      }),
      courseMonths: num(args.duration_months),
      incomeMonthly: income,
      siblingsAbroad: num(args.siblings_abroad) || 0,
    });
    if (!cmp.ok) return { options: [], excluded: [], ranking_basis: null, note: cmp.error, formula: null, source_url: null, updated_at: RULES_UPDATED };
    var options = cmp.options.map(function (o) {
      var sched = amortize({ principal: o.loanAmount, annual_rate: o.rate, grace_months: o.graceMonths, amortize_months: o.termMonths, grace_rate: o.graceRate });
      var share = o.subsidyShare || 0;
      var stress = null;
      if (o.stress) {
        var s = amortize({ principal: o.loanAmount, annual_rate: o.stress.rate, grace_months: o.graceMonths, amortize_months: o.termMonths });
        stress = {
          rate: o.stress.rate,
          monthly: s.monthly,
          total_interest_student: s.total_interest,
          dsr: dsr({ monthly_payment: s.monthly, monthly_income: income }),
        };
      }
      return {
        loan_id: o.id.toUpperCase(),
        name: o.name,
        provider_type: o.providerType,
        rank: o.rank,
        loan_amount: yuan(o.loanAmount),
        max_loan_twd: yuan(o.maxLoanTwd),
        cap_twd: o.capTwd,
        shortfall_twd: yuan(o.shortfall),
        rate: o.rate,
        grace_rate: o.graceRate,
        rate_is_estimate: true,
        rate_is_floor: o.rateIsFloor,
        stress: stress,
        grace_months: o.graceMonths,
        grace_monthly: sched.grace_monthly,
        grace_subsidy_share: share,
        student_grace_monthly: yuan(sched.grace_monthly * (1 - share)),
        amortize_months: o.termMonths,
        monthly: sched.monthly,
        total_interest_student: yuan(sched.interest_amortize_total + sched.interest_grace_total * (1 - share)),
        repayment_source: o.repaymentSource,
        dsr: dsr({ monthly_payment: sched.monthly, monthly_income: income }),
        notes: o.notes,
        formula: sched.formula,
        source_url: o.sourceUrl,
        source_label: o.sourceLabel,
        updated_at: o.consulted,
      };
    });
    return {
      loan_amount: yuan(cmp.amountTwd),
      compare_amount_twd: yuan(cmp.compareAmountTwd),
      options: options,
      excluded: cmp.excluded.map(function (x) { return { loan_id: x.id.toUpperCase(), name: x.name, reasons: x.reasons }; }),
      ranking_basis: cmp.rankingBasis,
      note: cmp.note,
      formula: "每個方案借同樣金額（缺口與各方案上限的最小值）；先比月付負擔（有月收入看燈號，沒有就看月付），再比學生總利息；利率只有下限的方案以下限 +3 個百分點計",
      source_url: C.MOE_LOAN.sourceUrl,
      updated_at: C.MOE_LOAN.consulted,
    };
  }

  // -------------------------------------------------------- 5. scenario_sim
  // 介面同 agent_c；計算交給 CModule.simulateScenarios（C 頁情境表用的同一套），兩邊不會各算各的。
  var SCENARIO_LABELS = {
    base: "基準",
    fx_up_10: "匯率 +10%",
    fx_down_10: "匯率 −10%",
    scholarship_lost: "獎學金落空",
    rate_up_1: "利率 +1%",
    fx_up_10_and_scholarship_lost: "匯率 +10% 且獎學金落空",
  };
  var DEFAULT_SCENARIOS = ["base", "fx_up_10", "scholarship_lost", "rate_up_1", "fx_up_10_and_scholarship_lost"];
  // agent_c 情境 → 引擎情境。沒有已確定獎學金時，引擎不產生落空情境，落空就等於基準、最壞就等於匯率上升。
  var ENGINE_ID = {
    base: "baseline",
    fx_up_10: "fx-up",
    fx_down_10: "fx-down",
    rate_up_1: "rate-up",
    scholarship_lost: "scholarship-lost",
    fx_up_10_and_scholarship_lost: "worst",
  };
  var FALLBACK_ID = { "scholarship-lost": "baseline", worst: "fx-up" };

  /**
   * base 需含：tuition, monthly_living, months, one_off_foreign, fx, twd_expenses,
   *           own_funds_twd, family_support_twd, confirmed_scholarship_foreign,
   *           loan_rate（null = 不符合任何貸款，只算缺口）, amortize_months, loan_cap, monthly_income
   * 選填：scholarship_fx、confirmed_scholarship_twd（台幣計價的已確定獎學金，不隨匯率變動）、reserve_ratio。
   * 情境另可要 fx_down_10（C 頁情境表有這一列）。
   */
  function scenarioSim(args) {
    args = args || {};
    var base = args.base || {};
    var ids = args.scenarios || DEFAULT_SCENARIOS;
    need(base, ["tuition", "monthly_living", "months", "one_off_foreign", "fx", "own_funds_twd", "family_support_twd"]);
    var fx = num(base.fx);
    var schFx = num(base.scholarship_fx) === null ? fx : num(base.scholarship_fx);
    var schForeign = num(base.confirmed_scholarship_foreign) || 0;
    var schTwd = num(base.confirmed_scholarship_twd) || 0;
    var rate = num(base.loan_rate);
    var reserve = num(base.reserve_ratio);
    var awards = [];
    if (schForeign > 0) awards.push({ id: "confirmed-foreign", name: "已確定獎學金（外幣）", amount: schForeign, currency: "GBP", countedTwd: schForeign * schFx });
    if (schTwd > 0) awards.push({ id: "confirmed-twd", name: "已確定獎學金（台幣）", amount: schTwd, currency: "TWD", countedTwd: schTwd });
    var plan = C.calculatePlan({
      fees: [
        { id: "tuition", name: "學費", amount: num(base.tuition), currency: "GBP", inclusion: "extra", required: true },
        { id: "living", name: "生活費", amount: num(base.monthly_living) * num(base.months), currency: "GBP", inclusion: "extra", required: true },
        { id: "other", name: "一次性外幣支出", amount: num(base.one_off_foreign), currency: "GBP", inclusion: "extra" },
        { id: "twd-expenses", name: "台幣支出", amount: num(base.twd_expenses) || 0, currency: "TWD", inclusion: "extra" },
      ],
      fxRate: fx,
      reserveRate: reserve === null ? RESERVE_RATIO : reserve,
      funds: { savings: num(base.own_funds_twd), family: num(base.family_support_twd), scholarship: schForeign * schFx + schTwd },
      loan: { annualRate: rate === null ? 0 : rate, termMonths: num(base.amortize_months) || 1, graceMonths: 0, capTwd: num(base.loan_cap) || 0 },
      incomeMonthly: num(base.monthly_income),
    });
    var sim = C.simulateScenarios(plan, { fxShockPct: 10, rateShockPp: 1, awardedScholarships: awards, reviewVerdict: "PASS" });
    if (!sim.ok) throw toolError("bad_input", sim.error);
    var byId = {};
    sim.scenarios.forEach(function (s) { byId[s.id] = s; });
    var out = ids.map(function (sid) {
      var eid = ENGINE_ID[sid];
      if (!eid) throw toolError("bad_input", "沒有這個情境：" + sid);
      var s = byId[eid] || byId[FALLBACK_ID[eid]];
      var needed = s.loanAmount === null ? null : s.loanAmount + (s.loanShortfall || 0);
      var loan = rate === null ? 0 : yuan(s.loanAmount);
      var monthly = rate === null || !loan ? 0 : yuan(s.monthlyPayment);
      var d = dsr({ monthly_payment: monthly, monthly_income: base.monthly_income });
      var cap = num(base.loan_cap) || 0;
      return {
        id: sid,
        label: SCENARIO_LABELS[sid],
        fx: s.fxRate,
        loan_rate: s.annualRate === null || rate === null ? null : s.annualRate,
        total_cost_twd: yuan(s.finalTotal),
        gap_twd: yuan(s.confirmedGap),
        loan_amount: loan,
        loan_capped: rate !== null && needed >= cap,
        loan_shortfall_twd: rate === null ? needed : yuan(s.loanShortfall || 0),
        monthly: monthly,
        dsr: d.dsr,
        light: d.light,
      };
    });
    return {
      scenarios: out,
      kind: "演練，不是預測",
      formula: "與 C 頁情境表同一套（CModule.simulateScenarios）：每個情境重算總成本 → 缺口 → 貸款（套上限）→ 攤還月付 → 負擔比；月付只算攤還期",
      source_url: null,
      updated_at: RULES_UPDATED,
    };
  }

  // ------------------------------------------------------- 8. fx_settlement
  function fxSettlementTool(args) {
    args = args || {};
    need(args, ["tuition_foreign", "fx"]);
    var st = C.fxSettlement(num(args.tuition_foreign), num(args.fx));
    return {
      suggested_amount_twd: st.amountTwd,
      needs_declaration: st.needsDeclaration,
      threshold_twd: st.thresholdTwd,
      note: st.note,
      basis: SETTLEMENT_BASIS,
      formula: "tuition_foreign × fx，達 500,000 元即須申報",
      source_url: null,
      updated_at: RULES_UPDATED,
    };
  }

  // ----------------------------------------------------------- 工具表與權限
  var READ_ONLY = { readOnlyHint: true, idempotentHint: true, openWorldHint: false };
  var TOOLS = {
    fx_rate: { fn: fxRate, description: "取匯率快照。同一次規劃請傳同一個 snapshot_id（B 與 C 共用）。" },
    cost_calc: { fn: costCalc, description: "總成本 = (學費 + 月生活費×月數 + 一次性外幣支出) × 匯率 + 台幣支出 + 預備金。" },
    gap_calc: { fn: gapCalc, description: "資金缺口與建議貸款（取整到萬元）。" },
    loan_match: { fn: loanMatch, description: "依資格篩選貸款方案，同額比較，先比月付負擔再比學生總利息。" },
    amortize: { fn: amortize, description: "寬限期只繳息，期滿後本息平均攤還。" },
    dsr: { fn: dsr, description: "還款負擔比與燈號。" },
    scenario_sim: { fn: scenarioSim, description: "在基準參數上套情境，重算缺口、貸款、月付、負擔比。" },
    fx_settlement: { fn: fxSettlementTool, description: "學費單筆結匯是否達申報門檻。" },
  };
  Object.keys(TOOLS).forEach(function (name) {
    TOOLS[name].name = name;
    TOOLS[name].annotations = READ_ONLY;
  });

  // HW3 圖 7：B 只能呼叫 fx_rate；C 可呼叫全部；D 與其他模組無權限。
  var SCOPES = { B: ["fx_rate"], C: Object.keys(TOOLS) };

  var RESOURCES = {
    "fin://moe-loan-terms": function () {
      return {
        moe: C.MOE_LOAN,
        personal: C.PERSONAL_LOAN,
        note: "教育部留學貸款與示意信貸的條件表。",
      };
    },
  };

  function listTools(caller) {
    var allowed = SCOPES[caller] || [];
    return allowed.map(function (name) {
      return { name: name, description: TOOLS[name].description, annotations: TOOLS[name].annotations };
    });
  }

  /**
   * 呼叫工具。工具失敗時重試（預設 2 次），仍失敗就丟出錯誤，由流程把那一段標「暫時無法提供」。
   * 權限不足、參數錯誤不重試。
   */
  function callTool(caller, name, args, opts) {
    var tool = TOOLS[name];
    if (!tool) throw toolError("not_found", "沒有這個工具：" + name);
    if ((SCOPES[caller] || []).indexOf(name) === -1) {
      throw toolError("forbidden", "「" + caller + "」沒有權限呼叫 " + name);
    }
    var retries = opts && typeof opts.retries === "number" ? opts.retries : 2;
    var lastErr;
    for (var i = 0; i <= retries; i++) {
      try {
        var out = tool.fn(args || {});
        out.tool = name;
        return out;
      } catch (err) {
        lastErr = err;
        if (err && (err.code === "bad_input" || err.code === "not_found" || err.code === "forbidden")) break;
      }
    }
    throw lastErr;
  }

  function readResource(uri) {
    var r = RESOURCES[uri];
    if (!r) throw toolError("not_found", "沒有這個資源：" + uri);
    return r();
  }

  return {
    TOOLS: TOOLS,
    SCOPES: SCOPES,
    RESERVE_RATIO: RESERVE_RATIO,
    listTools: listTools,
    callTool: callTool,
    readResource: readResource,
    yuan: yuan,
    fx_rate: fxRate,
    cost_calc: costCalc,
    gap_calc: gapCalc,
    loan_match: loanMatch,
    amortize: amortize,
    dsr: dsr,
    scenario_sim: scenarioSim,
    fx_settlement: fxSettlementTool,
  };
});
