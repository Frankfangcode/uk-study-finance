"use strict";

const CTools = require("../../modules/c/tools.js");
const { INCOME_TWD, level2Granted } = require("./session.js");
/**
 * 「如果借這麼多」：金額由學生自己選，不從缺口推算（組內規則：保險還不知道時，不據參考缺口給貸款建議）。
 * 條件和公式用松鼠同一個 loan_match 工具。
 */
/**
 * loan_match 為了公平比較，會把各方案壓到同一個金額（信貸上限 100 萬，教育部也跟著變 100 萬）。
 * 這裡是單看「借這麼多要還多少」，所以各方案照自己的上限重算；利率、期數沿用 loan_match 的結果。
 */
function ownAmount(o, amount) {
  const principal = Math.min(amount, o.cap_twd == null ? amount : o.cap_twd);
  if (o.loan_amount === principal) return o;
  const s = CTools.callTool("C", "amortize", {
    principal: principal,
    annual_rate: o.rate,
    grace_months: o.grace_months,
    amortize_months: o.amortize_months,
    grace_rate: o.grace_rate,
  });
  return Object.assign({}, o, {
    loan_amount: principal,
    shortfall_twd: amount - principal,
    monthly: s.monthly,
    student_grace_monthly: Math.round(s.grace_monthly * (1 - (o.grace_subsidy_share || 0))),
    dsr: null,
  });
}
function loanExample(plan, amount) {
  if (!level2Granted(plan) || !(amount >= 100000 && amount <= 1200000)) throw new Error("金額超出範圍");
  const f = plan.profile.finance || {},
    out = CTools.callTool("C", "loan_match", {
      loan_amount: amount,
      degree: "master",
      family_income_twd: INCOME_TWD[f.family_income_band] === undefined ? null : INCOME_TWD[f.family_income_band],
      monthly_income: f.expected_monthly_income_twd == null ? null : f.expected_monthly_income_twd,
    });
  return {
    loan_amount: amount,
    options: out.options.map(function (raw) {
      const o = ownAmount(raw, amount);
      return {
        id: o.loan_id,
        name: o.name,
        loan_amount: o.loan_amount,
        cap_twd: o.cap_twd,
        shortfall_twd: o.shortfall_twd,
        grace_months: o.grace_months,
        student_grace_monthly: o.student_grace_monthly,
        monthly: o.monthly,
        amortize_months: o.amortize_months,
        rate_is_floor: o.rate_is_floor,
        light: o.dsr && o.dsr.light,
        source_url: o.source_url,
        updated_at: o.updated_at,
      };
    }),
    excluded: (out.excluded || []).map(function (x) {
      return x.reason || x.name || String(x);
    }),
    note: "只是試算，能不能借以銀行審核為準",
  };
}

module.exports = { loanExample };
