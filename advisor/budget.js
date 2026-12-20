import { month, tens, today, wan } from "./base.js";
import { INTAKES, TIER } from "./config.js";
import { app } from "./state.js";
import { mix } from "./storage.js";

// ---------- 結果 ----------
/** 全站同一所學校只用這一個金額：松鼠算的；還沒填資金時用貓頭鷹的估算（同一個算法）。 */
/** 全站的缺口都用這一個算法：含開學前會存的錢，不含還沒到手的獎學金。 */
function money(c) {
  var m = moneyOf(c);
  if (
    m.gap !== null &&
    m.total &&
    c.cost &&
    !c.language_class &&
    funds() !== null &&
    app.result.r.candidates.indexOf(c) !== -1
  ) {
    var p = planFor(c, funds(), { loan: 0, award: "", save: 0 });
    m.gap = p.gap;
    m.saved = (app.result.r.funds.saving_twd || 0) * p.saving_months;
  }
  return m;
}
function moneyOf(c) {
  var s =
      app.result.r.finance &&
      (app.result.r.finance.schools || []).find(function (x) {
        return x.school_id === c.program_id;
      }),
    rate = c.budget && c.budget.fx_rate;
  var m = {
    total: c.budget && c.budget.estimate_twd ? c.budget.estimate_twd : null,
    gap: null,
    sure: false,
    school: s || null,
    award: c.offer && c.offer.scholarship_gbp && rate ? Math.round(c.offer.scholarship_gbp * rate) : 0,
  };
  if (s && s.status === "ok")
    return Object.assign(m, {
      total: s.total_cost_twd,
      gap: s.gap_twd,
      loans: s.loans || [],
      sure: !s.conditional,
      told: !!s.conditional,
      award: s.confirmed_scholarship_twd || 0,
    });
  if (s && s.reference)
    return Object.assign(m, {
      total: s.reference.total_cost_twd,
      gap: s.reference.gap_twd,
      award: s.reference.confirmed_scholarship_twd || 0,
    });
  return m;
}
function award(m) {
  return m.award;
}
function over(c) {
  return c.budget && c.budget.status === "over" ? c.budget.over_twd : 0;
}
/** 不能說「符合條件」的原因；null 代表真的符合。 */
function doubt(r, c) {
  return c.outside
    ? "outside"
    : c.language_unknown
      ? "language"
      : over(c)
        ? "over"
        : r.budget_twd && !money(c).total
          ? "tuition"
          : null;
}
function fits(r) {
  return (r.candidates || []).filter(function (c) {
    return !doubt(r, c);
  });
}
function awardText(m) {
  return tens(window.ShibaTools.awardWan(m.total, award(m)));
}
function span(list) {
  var a = Math.min.apply(null, list),
    b = Math.max.apply(null, list);
  return wan(a) === wan(b)
    ? wan(a)
    : (a < 5000 ? "0" : Math.round(a / 10000).toLocaleString("en-US")) + "～" + wan(b);
}
function gapText(g) {
  return g === null ? "" : g <= 0 ? "資金足夠" : "缺口 " + wan(g);
}
/** 要先讀語言課程的學校，語言課程費用還沒算，不能說資金足夠。 */
function schoolGap(c, m) {
  return c.language_class ? "另加語言課程" : gapText(m.gap);
}
function admitted(c) {
  return !!(c.offer && c.offer.offer && c.offer.offer !== "none");
}
function label(c) {
  return admitted(c)
    ? ["offer", "已錄取"]
    : c.tier === "pending" && c.grade && c.grade.status === "need_percentage"
      ? ["pending", "尚未分級"]
      : [c.tier || "pending", TIER[c.tier] || TIER.pending];
}
function title(t) {
  return String(t).replace(/（轉換型）|（轉換學程）/g, "（轉換課程，適合非本科系）");
}
/** 系統裡的記錄換成對學生說的話；學校的英文條件標明是原文。 */
function plainly(t) {
  t = String(t)
    .replace("學程的語言要求待確認", "學校未公布雅思門檻，需向學校確認")
    .replace(/^還沒有語言成績，結果待語言成績確認$/, "尚未比對語言門檻")
    .replace(/^主修可能符合，要看修課比例：/, "科系可能符合，學校會審查修課內容。學校原文：")
    .replace(/^主修符合：/, "科系符合。學校原文：")
    .replace(/^主修不符：/, "科系不符。學校原文：")
    .replace(/^需要百分制平均才能比較，本站不自行把 GPA 換算成百分制$/, "補上百分制平均，即可比對成績門檻")
    .replace(/^這是給非相關背景的轉換型學程：/, "此課程僅收非相關科系背景。學校原文：")
    .replace(/語言先修課/g, "語言課程")
    .replace(/學程/g, "課程")
    .replace(/校方強制保險/g, "學校指定保險")
    .replace(/NT\$([\d,]{6,})/g, function (x, n) {
      return wan(Number(n.replace(/,/g, "")));
    });
  return /2:[12]/.test(t) ? t + "（2:1、2:2 為英國學位等第）" : t;
}
function chosen() {
  return (app.result.r.picks || [])
    .map(function (id) {
      return app.result.r.candidates.find(function (c) {
        return c.program_id === id;
      });
    })
    .filter(Boolean);
}
function funds() {
  var f = app.result.r.funds;
  return f && typeof f.own_twd === "number" && typeof f.support_twd === "number"
    ? f.own_twd + f.support_twd
    : null;
}
function gapsOf(r) {
  var out = {};
  ((r.finance && r.finance.schools) || []).forEach(function (s) {
    var v = s.status === "ok" ? s : s.reference;
    if (v) out[s.school_id] = v.gap_twd;
  });
  return out;
}
function gapRange(r) {
  var g = gapsOf(r),
    list = Object.keys(g).map(function (k) {
      return g[k];
    });
  return list.length ? { lo: Math.min.apply(null, list), hi: Math.max.apply(null, list) } : null;
}
function gapWords(g) {
  return g.hi <= 0 ? "資金足夠" : g.lo <= 0 ? "缺口最高 " + wan(g.hi) : "缺口 " + span([g.lo, g.hi]);
}
function broken(agent) {
  return (app.result.r.unavailable || []).indexOf(agent) !== -1;
}
function target() {
  var all = app.result.r.candidates,
    can = function (c) {
      return c && money(c).total && !c.language_class;
    };
  var now = all.find(function (c) {
    return c.program_id === app.focus;
  });
  if (can(now)) return now;
  return all.filter(admitted).find(can) || chosen().find(can) || all.find(can) || null;
}
/** 選的那筆獎學金；還沒到手，畫面一律寫「如果申請到」。 */
function awardOf(c, m) {
  return m.award && (!m.intake || m.intake === "2027-09")
    ? window.ShibaTools.openAwards(c, today()).find(function (a) {
        return a.id === m.award;
      }) || null
    : null;
}
function planFor(c, have, m) {
  var x = moneyOf(c),
    a = awardOf(c, m),
    gbp = c.offer && c.offer.scholarship_gbp ? c.offer.scholarship_gbp : a ? a.gbp : 0;
  return window.ShibaTools.runway(
    window.ShibaTools.planInput(c, {
      visaDate: m.visaDate,
      total: x.total,
      award_gbp: gbp,
      intake: m.intake || app.result.r.intake || INTAKES[0][1],
      today: today(),
    }),
    have,
    m.loan * 10000,
    savingOf(m),
    today().slice(0, 7)
  );
}
/** 開學前每月存多少：沒有收入的人選了「先工作」那條路，用那條路假設的金額。 */
function savingOf(m) {
  return m.save ? m.save * 10000 : (app.result.r.funds || {}).saving_twd || 0;
}
var shortOf = window.ShibaTools.shortOf;
function sourcesOf(c, m, p) {
  var f = app.result.r.funds || {};
  var summary = window.ShibaTools.fundingSummary(p, {
    total: moneyOf(c).total,
    own: f.own_twd || 0,
    saving: savingOf(m),
    support: f.support_twd || 0,
    loanWan: m.loan,
  });
  summary.hoped = !!awardOf(c, m);
  return summary;
}

function withoutAward(c, m) {
  var award = awardOf(c, m);
  if (!award || award.auto || funds() === null) return "";
  var T = window.ShibaTools;
  var keep = T.retainedDiscount(T.openAwards(c, today()), award);
  var alternative = Object.assign({}, m, { award: keep ? keep.id : "" });
  var gap = shortOf(planFor(c, funds(), alternative));
  var condition = keep ? "如果只拿到學校確認的 " + T.gbp(keep.gbp) + " 自動減免" : "如果沒拿到這筆獎學金";
  return "。" + condition + (gap ? "，還差 " + gap + " 萬" : "，照這個方案也夠用");
}

/** 這條路靠什麼才走得到畢業：前提一定說出來，不說「錢夠了」。 */
function need(c, m, src) {
  var a = awardOf(c, m),
    list = [
      a ? (a.auto ? "學校確認減免" : "申請到獎學金") : null,
      m.loan ? "貸款 " + m.loan + " 萬核准" : null,
      m.save ? "開學前每月存 " + m.save + " 萬" : null,
    ].filter(Boolean);
  return (
    (list.length ? list.join("、") + "後" : "") +
    (src.short ? "還差 " + src.short + " 萬" : list.length ? "，可以讀到畢業" : "目前的資金足夠")
  );
}
/** 下一步：只列會影響錢的事，最多三件，照時間排。 */
function stepsOf(c) {
  var m = mix(),
    from =
      app.before && app.before.program_id !== c.program_id
        ? app.result.r.candidates.find(function (x) {
            return x.program_id === app.before.program_id;
          })
        : null,
    a = from
      ? window.ShibaTools.openAwards(from, today()).filter(function (x) {
          return !x.auto && x.closes;
        })[0]
      : null;
  return window.ShibaTools.nextSteps(c, {
    today: today(),
    admitted: admitted(c),
    intake: (admitted(c) ? null : m.intake) || app.result.r.intake,
    short: funds() === null ? 0 : shortOf(planFor(c, funds(), m)),
    route: m.pick ? { award: m.award, loan: m.loan, save: m.save } : null,
    also: from ? { name: from.school_name_zh, closes: a ? a.closes : null } : null,
  });
}
function reach(p) {
  return p.state === "done" || p.state === "thin";
}
/** 來信已載明保險（含免付）。 */
function insured(c) {
  return !!(c.offer && c.offer.insurance_gbp !== undefined);
}

function cityOf(c) {
  c = c || {};
  return (c.exclude || []).indexOf("London") !== -1
    ? "no_london"
    : (c.include || []).indexOf("London") !== -1
      ? "london"
      : "any";
}

// ---------- 時程 ----------
function datesKnown() {
  return !app.result.r.intake || app.result.r.intake === "2027-09";
} // 官網日期都是 2027 入學的；選 2028 就只列信上寫的期限
/** 待辦與日期。沒有日期的排最前面：條件衝突、該考的語言考試。已錄取的學校不再列申請截止日。 */
function allDates(picks) {
  var now = today(),
    list = [],
    seen = {},
    r = app.result.r,
    test = (r.asked_for || {}).language,
    offers = r.candidates.filter(admitted);
  var ielts = test && test.type === "IELTS" ? test.score : null;
  offers.forEach(function (c) {
    var need = c.offer.offer_ielts;
    if (need && ielts !== null && ielts < need)
      list.push({
        date: "",
        text:
          c.school_name_zh +
          " 錄取條件為雅思 " +
          need.toFixed(1) +
          "，目前 " +
          ielts.toFixed(1) +
          " 未達標，需重考，或詢問學校是否提供語言課程",
      });
    else if (need && !test)
      list.push({ date: "", text: "準備語言成績，" + c.school_name_zh + " 錄取條件為雅思 " + need.toFixed(1) });
    if (c.offer.intake && r.intake && c.offer.intake !== r.intake)
      list.push({
        date: "",
        text: c.school_name_zh + " 錄取通知適用 " + month(c.offer.intake) + "入學，延後入學需向學校申請",
      });
  });
  if (!offers.length && !test) {
    var top = Math.max.apply(
      null,
      picks
        .map(function (c) {
          return c.ielts_required || 0;
        })
        .concat(0)
    );
    list.push({ date: "", text: "報名語言考試" + (top ? "，優先考慮的課程最高要求雅思 " + top.toFixed(1) : "") });
  }
  if (!offers.length && ielts !== null && (r.language_unlock || []).length) {
    var most = r.language_unlock[r.language_unlock.length - 1].count,
      next = r.language_unlock.find(function (x) {
        return x.count >= most / 2;
      });
    list.push({ date: "", text: "雅思達 " + next.score.toFixed(1) + " 可增加 " + next.count + " 個課程" });
  }
  picks
    .concat(
      r.candidates.filter(function (c) {
        return c.offer && picks.indexOf(c) === -1;
      })
    )
    .forEach(function (c) {
      (c.timeline || []).forEach(function (t) {
        var grant = /獎學金/.test(t.task),
          visa = /簽證/.test(t.task);
        if (admitted(c) && !t.own && t.scholarship !== "government" && !visa) return;
        if (!t.date || t.date < now.slice(0, t.date.length) || (!t.own && !datesKnown())) return;
        if (visa && !offers.length) return; // 還沒錄取，簽證先不用排進待辦
        var text = t.own
          ? t.task
          : visa
            ? "取得 CAS 後即可申請學生簽證"
            : !grant
              ? c.school_name_zh + " 入學申請截止"
              : t.scholarship === "auto"
                ? c.school_name_zh + " 獎學金審查期限，無須另外申請"
                : t.scholarship === "government"
                  ? t.task
                  : c.school_name_zh + " 獎學金申請截止，須先提交入學申請";
        if (seen[t.date + text]) return;
        seen[t.date + text] = 1;
        list.push({ date: t.date, before: !visa, text: text, url: t.source_url, own: !!t.own });
      });
    });
  return list.sort(function (a, b) {
    return a.date.localeCompare(b.date);
  });
}

export {
  admitted,
  allDates,
  award,
  awardOf,
  awardText,
  broken,
  chosen,
  cityOf,
  datesKnown,
  doubt,
  fits,
  funds,
  gapRange,
  gapWords,
  gapsOf,
  insured,
  label,
  money,
  moneyOf,
  need,
  over,
  plainly,
  planFor,
  reach,
  schoolGap,
  shortOf,
  sourcesOf,
  span,
  stepsOf,
  target,
  title,
  withoutAward,
};
