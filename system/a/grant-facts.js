"use strict";
const Tools = require("../../advisor/tools.js");

/** 「1 萬 6 千」寫成「16,000」，AI 照抄才過得了數字核對。 */
function plainPounds(t) {
  return String(t).replace(
    /(\d+) 萬(?: (\d) 千)?(?=[^\d]*英鎊)|(\d+) 千(?=[^\d]*(?:\d[^\d]*)*英鎊)/g,
    function (x, a, b, c) {
      return (a ? Number(a) * 10000 + Number(b || 0) * 1000 : Number(c) * 1000).toLocaleString("en-GB");
    }
  );
}
/** 一所學校的獎學金與訂金：算進計畫的、要先問的、查過但不能拿的，以及查到什麼程度。 */
function grantFacts(ctx, c) {
  const sets = Tools.openAwards(c, ctx.today),
    choices = Tools.awardChoices(c, ctx.today),
    rules = c.pay_rules || {},
    by = {},
    parts = [],
    dep = Tools.depositOf(c, ctx.today);
  (c.scholarships || []).forEach(function (s) {
    by[s.id] = s;
  });
  sets.forEach(function (a) {
    a.parts.forEach(function (x) {
      if (
        !parts.some(function (y) {
          return y.id === x.id;
        })
      )
        parts.push(x);
    });
  });
  const mates = function (x) {
    return parts.filter(function (y) {
      return (
        y !== x &&
        sets.some(function (a) {
          return (
            a.parts.some(function (z) {
              return z.id === x.id;
            }) &&
            a.parts.some(function (z) {
              return z.id === y.id;
            })
          );
        })
      );
    });
  };
  return {
    school: c.school_name_zh,
    can_get: parts.map(function (x) {
      const s = by[x.id] || {},
        m = mates(x);
      return {
        gbp: x.gbp,
        could_be_up_to_gbp: x.max > x.gbp ? x.max : undefined,
        saves_wan: Tools.savesWan(c, x.gbp),
        how: x.auto
          ? "自動減免，不用另外申請，錄取後請學校確認"
          : "要申請" + (x.needs_offer ? "，要先有錄取" : "，不用先有錄取"),
        together_with: m.length
          ? "可以和 " +
            m
              .map(function (y) {
                return Tools.gbp(y.gbp);
              })
              .join("、") +
            " 那筆一起拿"
          : parts.length > 1
            ? "不能和這所的其他筆一起拿"
            : undefined,
        do_by: x.trigger ? x.trigger.by + " 前" + (x.trigger.do === "deposit" ? "付訂金" : "接受錄取") : undefined,
        apply_by: x.closes || undefined,
        result_by: x.result_by || undefined,
        later_rounds: x.later.length ? x.later : undefined,
        places: x.places || undefined,
        grade: s.min_class && !s.unsure ? "你的平均已經達到這所學校的 2:1 等級" : undefined,
        conditions:
          plainPounds(
            (s.reasons || [])
              .map(function (r) {
                return r.text;
              })
              .join("；")
          ) || undefined,
      };
    }),
    combine:
      choices.length > 1 ? "沒寫可以一起拿的，只能選一筆" : parts.length > 1 ? "這幾筆可以一起拿" : undefined,
    deposit: dep
      ? Tools.gbp(dep.gbp) +
        "，" +
        (dep.due ? Tools.ymd(dep.due) + " 前" : "期限看錄取信") +
        (dep.refund_zh ? "；退費：" + dep.refund_zh : "")
      : "訂金規定沒查到，看錄取信",
    course_deadline: (c.deadline || {}).date || "學校沒公布",
    ask_school_first: Tools.maybeAwards(c, ctx.today).map(function (a) {
      return { gbp: a.gbp, why: a.need };
    }),
    amount_unknown: (c.scholarships || [])
      .filter(function (s) {
        return s.school && !s.last_year && s.verdict !== "not_eligible" && !s.amount && (s.max_pct || s.max_gbp);
      })
      .map(function (s) {
        return {
          name: s.name,
          up_to: s.max_pct ? "學費的 " + s.max_pct + "%" : s.max_gbp + " 英鎊",
          apply_by: s.deadline || undefined,
        };
      }),
    cannot: (c.scholarships || [])
      .filter(function (s) {
        return s.school && s.verdict === "not_eligible";
      })
      .map(function (s) {
        return s.name + "：" + (((s.reasons || [])[0] || {}).text || "條件不符");
      }),
    last_year_only: (c.scholarships || [])
      .filter(function (s) {
        return s.school && s.last_year;
      })
      .map(function (s) {
        return s.name;
      }),
    other_ways: (rules.tips || []).map(function (t) {
      return (
        t.text +
        (t.pct && c.cost.items.tuition.amount
          ? "（約省 " + Tools.savesWan(c, (c.cost.items.tuition.amount * t.pct) / 100) + " 萬）"
          : "")
      );
    }),
    coverage: (rules.coverage || {}).note || "這所的獎學金頁沒有查完整",
  };
}

// 同一個數字可能出現在很多地方。英鎊金額旁的台幣折抵要與該筆獎學金配對。
function checkAwardSavings(text, schools) {
  const problems = [];
  // 只核對直接換算的數字，支付後的餘額、缺口與貸款都不是節省額。
  const forward =
    /([\d,]+)\s*英鎊(?:的)?[\u4e00-\u9fff]{0,12}?[（(，,。]?\s*(?:這筆|換算下來|折合)?(?:約|可|能|大約)?(?:少付|省下|省|減免|等於)?\s*(?:約|合)?(?:新?台幣)?\s*(\d+(?:\.\d+)?)\s*萬/g;
  const reverse = /(\d+(?:\.\d+)?)\s*萬\s*[（(]\s*([\d,]+)\s*英鎊/g;
  const pairs = [
    ...Array.from(text.matchAll(forward), (m) => [m[1], m[2], m[0]]),
    ...Array.from(text.matchAll(reverse), (m) => [m[2], m[1], m[0]]),
  ];
  for (const [gbp, wan, phrase] of pairs) {
    if (/差|缺|貸款|訂金|總額|學費餘額|還要|實付|預算/.test(phrase)) continue;
    const amount = Number(gbp.replace(/,/g, ""));
    const allowed = schools
      .flatMap((s) => s.can_get)
      .filter((a) => a.gbp === amount)
      .map((a) => a.saves_wan);
    if (allowed.length && !allowed.includes(Number(wan))) {
      problems.push(
        Tools.gbp(amount) + " 的獎學金請依 saves_wan 寫約省 " + [...new Set(allowed)].join(" 或 ") + " 萬"
      );
    }
  }
  return problems;
}
module.exports = { grantFacts, checkAwardSavings };
