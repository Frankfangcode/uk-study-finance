"use strict";

const Tools = require("../../advisor/tools.js");
const { tidy } = require("./proposal-checks.js");
const {
  INTAKES,
  LOAN_MAX,
  SAVE_MAX,
  TIER,
  autoOf,
  awardsOf,
  cleanMix,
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
} = require("./scenario.js");
/** 提案由程式重算；比現況差的、重複的不採用。 */
function settle(ctx, raw, base) {
  const out = [],
    seen = {};
  (raw || []).forEach(function (p) {
    let c, m;
    try {
      c = findProgram(ctx, p.program_id);
      m = cleanMix(ctx, c, p);
    } catch (err) {
      return;
    }
    const key = keyOf(Object.assign({}, p, { intake: m.intake, save_wan: m.save })),
      r = run(ctx, c, m),
      src = sourcesOf(ctx, m, r),
      moved = c.program_id !== ctx.focus.program_id;
    if (seen[key] || out.length >= 3 || rank(r) < rank(base)) return;
    seen[key] = 1;
    out.push({
      title: tidy(p.title).slice(0, 30),
      why: tidy(p.why).slice(0, 130),
      program_id: c.program_id,
      school: c.school_name_zh,
      program: c.program_name_zh,
      loan_wan: m.loan,
      save_wan: m.save,
      intake: m.intake,
      key: key,
      award: m.award
        ? { id: m.award.id, gbp: m.award.gbp, max: m.award.max, auto: m.award.auto, closes: m.award.closes }
        : null,
      state: r.state,
      result:
        (m.award
          ? m.award.auto
            ? "學校確認減免的話，"
            : "如果申請到，"
          : m.save
            ? "如果每月存得到 " + m.save + " 萬，"
            : "") + outcome(r),
      sources: src,
      repay: m.loan && ctx.repay ? ctx.repay(m.loan) : null,
      insurance_known: insuranceKnown(ctx, c),
      lead: moved ? "B" : m.award ? "C" : "D",
    });
  });
  return out;
}

/** 固定找法：沒有 AI 也找得到方案；AI 沒完成時也用這個。 */
function searchPlans(ctx, log) {
  const c = ctx.focus,
    offered = c.offer && c.offer.offer && c.offer.offer !== "none",
    raw = [],
    say = function (agent, text) {
      if (log) log(agent, text);
    },
    awards = awardsOf(ctx, c),
    best = awards.filter(function (a) {
      return !a.auto;
    })[0],
    auto = awards.filter(function (a) {
      return a.auto;
    })[0];
  const base = run(ctx, c, { loan: 0, award: null, intake: ctx.intake }),
    add = function (title, why, x, mix) {
      const m = {
        loan: mix.loan || 0,
        award: mix.award || null,
        intake: mix.intake || ctx.intake,
        save: mix.save || 0,
      };
      say(
        x === c ? "C" : "B",
        x.school_name_zh + (mixText(m, ctx) ? "，" + mixText(m, ctx) : "") + "：" + outcome(run(ctx, x, m))
      );
      raw.push({
        title: title,
        why: why,
        program_id: x.program_id,
        award_id: m.award ? m.award.id : "",
        loan_wan: m.loan,
        intake: m.intake,
        save_wan: m.save,
      });
    };
  say("C", c.school_name_zh + "：" + outcome(base));
  const worst = function (m) {
    const t = stress(ctx, c, m),
      id =
        ["award_lost", "support_half", "saving_zero", "fx_up"].filter(function (k) {
          return t[k] && t[k].short_wan;
        })[0] || "fx_up";
    return t[id].say;
  };
  if (base.state === "done" && !best) {
    const t = worst({ loan: 0, award: null, intake: ctx.intake });
    say("E", t);
    return {
      base: base,
      raw: [],
      proposals: [],
      risk: t,
      finding: "以目前的資金，可以在" + c.school_name_zh + "讀到畢業，也留有備用金",
    };
  }
  /** 最少要貸多少才夠；補不滿就用上限。 */
  const enough = function (x, award, intake) {
    if (ctx.no_loan) return 0;
    for (let l = 0; l <= ctx.loan_max; l += 10)
      if (!shortOf(run(ctx, x, { loan: l, award: award, intake: intake || ctx.intake }))) return l;
    return ctx.loan_max;
  };
  const left = function (x, award, loan) {
    return shortOf(run(ctx, x, { loan: loan, award: award, intake: ctx.intake }));
  };
  if (best) {
    const l = enough(c, best);
    add(
      "申請到獎學金，" + (best.max > best.gbp ? "至少" : "") + "少付 " + Tools.savesWan(c, best.gbp) + " 萬",
      l
        ? "少付 " + Tools.savesWan(c, best.gbp) + " 萬，剩下的用貸款補；名額要競爭，結果還不知道"
        : "缺口補滿，不用貸款；名額要競爭，結果還不知道",
      c,
      { award: best, loan: l }
    );
  }
  const plain = enough(c, null),
    still = left(c, null, plain),
    lost = best || auto ? "沒申請到獎學金" : "";
  if (auto && raw.length < 2) {
    const l = enough(c, auto);
    add(
      best ? "只拿到自動減免" : "拿到自動減免 " + Tools.gbp(auto.gbp),
      "不用另外申請，學校確認後就從學費扣" + (l ? "；剩下的用貸款補" : ""),
      c,
      { award: auto, loan: l }
    );
  }
  if (plain)
    add(
      lost ? lost + "，貸款 " + plain + " 萬" : "如果貸款 " + plain + " 萬",
      still
        ? ctx.loan_max < LOAN_MAX
          ? "守住你說的貸款上限，還差的 " + still + " 萬要另外準備"
          : "用到教育部留學貸款的上限，還是補不滿"
        : "照原定時間入學；畢業後要自己還款",
      c,
      { loan: plain }
    );
  else if (shortOf(base))
    add(
      lost ? lost + "，自己補" : "不貸款，另外準備",
      "畢業後不用還款，但還差的 " + shortOf(base) + " 萬要先準備好",
      c,
      {}
    );
  if (!offered) {
    const other = otherPrograms(ctx).filter(function (x) {
        return netWan(ctx, c) - netWan(ctx, x) >= 5;
      })[0],
      deal = other && autoOf(ctx, other);
    if (other)
      add(
        "多申請" + other.school_name_zh,
        (deal ? "有 " + Tools.gbp(deal.gbp) + "的自動減免，" : "") +
          "實付少 " +
          (netWan(ctx, c) - netWan(ctx, other)) +
          " 萬" +
          (other.tier === "pending" ? "，錄取把握還看不出來" : "，錄取機會「" + TIER[other.tier] + "」") +
          "。原本的學校照樣申請",
        other,
        { award: deal, loan: enough(other, deal) }
      );
    if (ctx.save && still && ctx.intake === INTAKES[0])
      add("晚一年入學", "多一年存款；2028 年學費尚未公布，以 2027 年估算", c, {
        loan: enough(c, null, INTAKES[1]),
        intake: INTAKES[1],
      });
    // 沒有收入、每條路都補不滿：給一條走得通的，先工作再去
    if (
      !ctx.save &&
      still &&
      ctx.intake === INTAKES[0] &&
      raw.every(function (p) {
        return shortOf(run(ctx, findProgram(ctx, p.program_id), cleanMix(ctx, findProgram(ctx, p.program_id), p)));
      })
    ) {
      let best1 = null;
      for (let n = 1; n <= SAVE_MAX && !best1; n++)
        for (let l = 0; l <= (ctx.no_loan ? 0 : ctx.loan_max) && !best1; l += 10)
          if (!shortOf(run(ctx, c, { loan: l, award: null, intake: INTAKES[1], save: n })))
            best1 = { loan: l, save: n };
      const go = best1 || { loan: ctx.no_loan ? 0 : ctx.loan_max, save: SAVE_MAX };
      add(
        "先工作存錢，2028 年入學",
        "開學前每月存 " +
          go.save +
          " 萬" +
          (go.loan ? "，再貸款 " + go.loan + " 萬" : "") +
          (best1 ? "就夠" : "，還是不夠") +
          "；代價是晚一年，2028 年學費還沒公布",
        c,
        { loan: go.loan, save: go.save, intake: INTAKES[1] }
      );
    }
  }
  const work = raw.findIndex(function (x) {
    return x.save_wan;
  });
  if (work !== -1 && raw.length > 3) {
    const keep = raw.filter(function (x, n) {
      return n === work || (x.program_id === c.program_id && (!x.award_id || (best && x.award_id === best.id)));
    });
    raw.splice.apply(raw, [0, raw.length].concat(keep));
  } // 走得通的那條一定要看得到
  const swap = raw.findIndex(function (x) {
    return x.program_id !== c.program_id;
  });
  if (best && swap > 2) raw.splice(1, 0, raw.splice(swap, 1)[0]); // 三條路：申請到、改申實付較低的、都沒有
  if (best && raw.length > 3 && raw[1].program_id !== c.program_id) {
    const least = raw.findIndex(function (x) {
      return x.program_id === c.program_id && !x.award_id;
    });
    raw.splice(2, 0, raw.splice(least, 1)[0]);
  }
  const risk = worst(
    best
      ? { loan: enough(c, best), award: best, intake: ctx.intake }
      : { loan: plain, award: null, intake: ctx.intake }
  );
  say("E", risk);
  return {
    base: base,
    raw: raw,
    proposals: settle(ctx, raw, base),
    risk: risk,
    finding:
      raw.length &&
      raw.every(function (p) {
        const x = findProgram(ctx, p.program_id);
        return p.save_wan || shortOf(run(ctx, x, cleanMix(ctx, x, p)));
      })
        ? "照現在的資金，" +
          ctx.intake.slice(0, 4) +
          " 年入學補不滿，最好的情況還差 " +
          Math.min.apply(
            null,
            raw
              .filter(function (p) {
                return !p.save_wan;
              })
              .map(function (p) {
                const x = findProgram(ctx, p.program_id);
                return shortOf(run(ctx, x, cleanMix(ctx, x, p)));
              })
          ) +
          " 萬"
        : best
          ? "有一筆 " +
            Tools.range(best.main) +
            "獎學金還能申請，申請到" +
            (best.max > best.gbp ? "至少" : "") +
            "能少付 " +
            Tools.savesWan(c, best.gbp) +
            " 萬"
          : "以你目前的資金，" + outcome(base),
  };
}

module.exports = { searchPlans, settle };
