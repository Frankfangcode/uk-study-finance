"use strict";

const Guide = require("./guide.js");
const Tools = require("../../advisor/tools.js");
const LOAN_MAX = 120,
  SAVE_MAX = 3,
  MAX_STEPS = 24;
const TIER = { safety: "保底", match: "適中", reach: "夢幻", pending: "待確認" };
const INTAKES = ["2027-09", "2028-09"];

function wan(n) {
  return Math.round(n / 10000);
}
function ym(t) {
  return t.slice(0, 4) + " 年 " + Number(t.slice(5, 7)) + " 月";
}

/** 這次規劃的所有條件。plan：A 的規劃；opts：{ program_id, wish, today } */
function context(plan, opts) {
  const f = plan.profile.finance || {},
    list = plan.report.candidates.filter(function (c) {
      return c.budget && c.budget.estimate_twd && !c.language_class;
    }),
    wish = String(opts.wish || "")
      .trim()
      .slice(0, 100);
  return {
    plan: plan,
    list: list,
    own: f.own_funds_twd,
    support: f.family_support_twd || 0,
    have: f.own_funds_twd + (f.family_support_twd || 0),
    save: saidSave(wish, f.monthly_saving_twd || 0),
    loan_max: loanCap(wish),
    no_loan: /(?:不|別|沒)(?:想|要|能|打算|考慮|用|可以)*(?:去|再)?(?:貸款|借)(?![^，。；]*(?:超過|最多))/.test(
      wish
    ),
    intake: plan.report.intake || INTAKES[0],
    today: opts.today,
    now: opts.today.slice(0, 7),
    wish: wish,
    notes: (plan.notes || []).slice(),
    focus:
      list.find(function (c) {
        return c.program_id === opts.program_id;
      }) ||
      list[0] ||
      null,
  };
}
/** 「貸款最多 50 萬」「不想欠超過三十萬」：之後每條路都不超過這個數（萬，取 10 的倍數）。 */
function loanCap(wish) {
  const part = wish.split(/[，。；、]/).find(function (t) {
      return /欠|貸|借/.test(t) && /最多|超過|上限|以內|以下/.test(t);
    }),
    n = part ? Guide.saidNumbers(part)[0] : undefined;
  return n === undefined ? LOAN_MAX : Math.min(LOAN_MAX, Math.floor((n >= 1000 ? n / 10000 : n) / 10) * 10);
}
/** 學生在補充條件裡說每月最多存多少，就以那個為準（元）。 */
function saidSave(wish, now) {
  const m = /存[^，。；、\d]{0,4}(\d{1,2}(?:\.\d)?)\s*萬/.exec(wish);
  return m ? Math.min(now || Infinity, Number(m[1]) * 10000) : now;
}

/**
 * 一個組合從現在排到畢業。m：{ loan（萬）, award（openAwards 的一組或 null）, intake, save（沒有收入的人如果先工作，假設每月存幾萬） }
 * change 是壓力測試：fx_pct 英鎊漲跌、no_award 沒拿到獎學金、support 其他支援剩幾成、no_save 存不了錢、no_loan 貸不到。
 */
function run(ctx, c, m, change) {
  const x = change || {},
    it = c.cost.items,
    fx = c.budget.fx_rate * (1 + (x.fx_pct || 0) / 100),
    o = c.offer || {},
    fin =
      ((ctx.plan.report.finance || {}).schools || []).find(function (s) {
        return s.school_id === c.program_id;
      }) || {};
  const base =
      fin.status === "ok"
        ? fin.total_cost_twd
        : fin.reference
          ? fin.reference.total_cost_twd
          : c.budget.estimate_twd,
    foreign = it.tuition.amount + it.living.amount + (it.visa_fee.amount || 0) + (it.health_surcharge.amount || 0);
  const award = o.scholarship_gbp || (m.award && !x.no_award ? m.award.gbp : 0),
    have = ctx.own + ctx.support * (x.support === undefined ? 1 : x.support);
  const r = Tools.runway(
    Tools.planInput(c, {
      total: base + Math.round(foreign * (fx - c.budget.fx_rate) * 1.05),
      award_gbp: award,
      fx: fx,
      intake: m.intake,
      today: ctx.today,
    }),
    have,
    x.no_loan ? 0 : m.loan * 10000,
    x.no_save ? 0 : saveOf(ctx, m),
    ctx.now
  );
  r.award = Math.round(award * c.budget.fx_rate);
  return r;
}
function saveOf(ctx, m) {
  return m.save ? m.save * 10000 : ctx.save;
}
function insuranceKnown(ctx, c) {
  return !!ctx.plan.insurance[c.program_id];
}
/** 還差多少萬，才能讀到畢業並留下備用金。 */
const shortOf = Tools.shortOf;
function sourcesOf(ctx, m, r) {
  return Tools.fundingSummary(r, {
    total: r.net + r.award,
    own: ctx.own,
    saving: saveOf(ctx, m),
    support: ctx.support,
    loanWan: m.loan,
  });
}
/** 一個組合的白話結果；畫面和模型看到的是同一句。 */
function outcome(r) {
  const n = shortOf(r);
  if (r.state === "done" || !n) return "可以讀到畢業，還有備用金";
  if (r.state === "thin") return "可以讀到畢業，備用金少 " + n + " 萬";
  if (r.state === "before")
    return "還不夠付學費，開學前差 " + Math.max(1, wan(r.start_gap)) + " 萬，到畢業一共差 " + n + " 萬";
  return (r.until ? "撐到 " + ym(r.until) : "付得出學費，但沒有生活費") + "，還差 " + n + " 萬";
}
/** 比較兩個結果好壞用：先看能撐到哪，再看缺口。 */
function rank(r) {
  return { before: 0, study: 1, thin: 2, done: 3 }[r.state] * 1e9 - r.gap;
}

function awardsOf(ctx, c) {
  return Tools.openAwards(c, ctx.today);
}
function cleanMix(ctx, c, input) {
  const loan = typeof input.loan_wan === "number" ? input.loan_wan : 0,
    intake = INTAKES.indexOf(input.intake) === -1 ? ctx.intake : input.intake,
    want = String(input.award_id || "");
  if (!(loan >= 0 && loan <= LOAN_MAX && loan % 10 === 0))
    throw new Error("貸款要在 0 到 " + LOAN_MAX + " 萬之間，以 10 萬為單位");
  if (loan > ctx.loan_max) throw new Error("學生說貸款最多 " + ctx.loan_max + " 萬");
  if (loan && ctx.no_loan) throw new Error("學生說了不想貸款");
  const save = input.save_wan ? Number(input.save_wan) : 0;
  if (save && (ctx.save || intake === ctx.intake))
    throw new Error("save_wan 只給沒有收入、先工作再晚一年入學的組合用");
  if (save && !(save >= 1 && save <= SAVE_MAX && save % 1 === 0))
    throw new Error("假設每月存款要在 1 到 " + SAVE_MAX + " 萬之間");
  if (intake !== ctx.intake && !ctx.save && !save)
    throw new Error("他沒有收入，晚一年入學要搭配先工作存錢（save_wan），不然不會多出錢");
  if (c.offer && c.offer.offer && c.offer.offer !== "none" && intake !== c.offer.intake && c.offer.intake)
    throw new Error("錄取通知只適用 " + c.offer.intake + " 入學");
  const award = want
    ? awardsOf(ctx, c).find(function (a) {
        return a.id === want;
      })
    : null;
  if (want && !award) throw new Error("這所學校沒有這筆還能申請的獎學金");
  if (award && intake !== ctx.intake)
    throw new Error("獎學金只給 " + ctx.intake.slice(0, 4) + " 年入學的，延後就不能用");
  return { loan: loan, award: award, intake: intake, save: save };
}
function findProgram(ctx, id) {
  const c = ctx.list.find(function (x) {
    return x.program_id === id;
  });
  if (!c) throw new Error("清單裡沒有這個 program_id");
  return c;
}
function mixText(m, ctx) {
  return [
    m.award ? (m.award.auto ? "自動減免 " : "拿到獎學金 ") + Tools.gbp(m.award.gbp) : null,
    m.loan ? "貸款 " + m.loan + " 萬" : null,
    m.save ? "先工作每月存 " + m.save + " 萬" : null,
    m.intake !== ctx.intake ? "改 " + ym(m.intake) + "入學" : null,
  ]
    .filter(Boolean)
    .join("、");
}
/** 不用申請就會減的那組；比較學校要看扣掉它之後實際要付多少，不能只看原價。 */
function autoOf(ctx, c) {
  return (
    awardsOf(ctx, c).find(function (a) {
      return a.auto;
    }) || null
  );
}
function netWan(ctx, c) {
  const a = autoOf(ctx, c);
  return wan(c.budget.estimate_twd - (a ? a.gbp * c.budget.fx_rate : 0));
}
/** 可以拿來比較的其他課程，照實付由低到高（不含門檻不明、不合地區、轉換課程）。 */
function otherPrograms(ctx) {
  return ctx.list
    .filter(function (c) {
      return c.program_id !== ctx.focus.program_id && !c.language_unknown && !c.outside && !c.conversion;
    })
    .sort(function (a, b) {
      return netWan(ctx, a) - netWan(ctx, b);
    });
}
function awardBrief(c, a) {
  return {
    award_id: a.id,
    gbp: a.gbp,
    could_be_up_to_gbp: a.max > a.gbp ? a.max : undefined,
    worth_wan: Tools.savesWan(c, a.gbp),
    automatic: a.auto,
    includes:
      a.parts.length > 1
        ? a.parts.map(function (x) {
            return (x.auto ? "自動減免 " : "要申請 ") + x.gbp;
          })
        : undefined,
    places: a.places,
    requirement: a.need || undefined,
    apply_by: a.closes,
    result_by: a.result_by,
    needs_offer_first: a.needs_offer,
  };
}

/** 每個組合最可能出錯的假設，程式先全部算好，烏龜只挑最要緊的一個。 */
const TESTS = {
  award_lost: "獎學金沒申請到",
  support_half: "其他支援只拿到一半",
  saving_zero: "開學前存不了錢",
  loan_refused: "貸款沒有核准",
  fx_up: "英鎊漲 10%",
};
function stress(ctx, c, m) {
  const out = {},
    add = function (id, change) {
      const r = run(ctx, c, m, change),
        n = shortOf(r);
      out[id] = {
        if: TESTS[id],
        short_wan: n,
        say: "如果" + TESTS[id] + "，" + (n ? "會還差 " + n + " 萬" : "還是夠讀到畢業"),
      };
    };
  if (m.award) add("award_lost", { no_award: true });
  if (ctx.support) add("support_half", { support: 0.5 });
  if (saveOf(ctx, m)) add("saving_zero", { no_save: true });
  if (m.loan) add("loan_refused", { no_loan: true });
  add("fx_up", { fx_pct: 10 });
  return out;
}

function keyOf(p) {
  return [p.program_id, p.award_id || "", p.loan_wan, p.intake, p.save_wan || 0].join("|");
}

module.exports = {
  INTAKES,
  LOAN_MAX,
  MAX_STEPS,
  SAVE_MAX,
  TESTS,
  TIER,
  autoOf,
  awardBrief,
  awardsOf,
  cleanMix,
  context,
  findProgram,
  insuranceKnown,
  keyOf,
  mixText,
  netWan,
  otherPrograms,
  outcome,
  rank,
  run,
  shortOf,
  sourcesOf,
  stress,
  wan,
  ym,
};
