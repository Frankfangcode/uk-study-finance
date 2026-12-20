"use strict";

const Base = require("../../agents/base.js");
const Tools = require("../../advisor/tools.js");
const {
  LOAN_MAX,
  awardsOf,
  cleanMix,
  findProgram,
  netWan,
  otherPrograms,
  run,
  shortOf,
  sourcesOf,
  wan,
} = require("./scenario.js");
/** 把獎學金的截止日說成課程申請的截止日：真 AI 常犯，學生會以為課程 1/28 就關。回傳說錯的日期。 */
function grantDates(ctx, text) {
  const days = {};
  ctx.list.forEach(function (c) {
    awardsOf(ctx, c).forEach(function (a) {
      if (a.closes && a.closes !== (c.deadline || {}).date) days[Tools.ymd(a.closes).slice(5)] = 1;
    });
  });
  const parts = String(text).split(/[，。；\n]/),
    bad = [];
  Object.keys(days).forEach(function (d) {
    const has = new RegExp("(?:^|[^\\d])" + d.replace("/", "\\/") + "(?!\\d)");
    parts.forEach(function (t, i) {
      if (!has.test(t) || /獎學金|減免/.test(t)) return;
      const before = parts[i - 1] || "";
      if (
        /送出|送件|送申請|課程/.test(t) ||
        (/截止|^\s*(?:20\d\d\/)?\d+\/\d+\s*前?$/.test(t) &&
          /送出|送件|課程|大學(?:的)?申請/.test(before) &&
          !/獎學金/.test(before))
      )
        bad.push(d);
    });
  });
  return bad.filter(function (x, i, a) {
    return a.indexOf(x) === i;
  });
}
const PUSHY = /家裡|家人|爸|媽|父母|家長|長輩/;
/** 文字裡的數字都要是工具算過的；「貸款 N 萬」「還差 N 萬」要和那個方案一致。數字核對不收「萬」，所以先換成同單位的數字再對。 */
function checkText(text, proposals, facts, ctx, question) {
  // question：正在回答學生的問題時給，他自己問到的事可以談
  const problems = Base.verifySummary(
    text
      .replace(/保證人/g, "擔保的人")
      .replace(/(\d+(?:\.\d+)?)\s*萬/g, "$1 ")
      .replace(/([\d,]+)\s*英鎊/g, "$1 "),
    { facts: facts }
  ).problems;
  proposals.forEach(function (p) {
    const said = p.title + "。" + p.why,
      one = function (re, right, name) {
        let m;
        while ((m = re.exec(said)))
          if (right.indexOf(Number(m[1])) === -1)
            problems.push(
              "「" + p.title + "」的" + name + "寫成 " + m[1] + " 萬，和方案的 " + right[0] + " 萬不同"
            );
      };
    one(/(?:貸款|借)\s*(\d+(?:\.\d+)?)\s*萬/g, [p.loan_wan], "貸款");
    if (!ctx) return;
    let s, r;
    try {
      const c = findProgram(ctx, p.program_id),
        m = cleanMix(ctx, c, p);
      r = run(ctx, c, m);
      s = sourcesOf(ctx, m, r);
    } catch (err) {
      return;
    }
    said.split(/[，。；]/).forEach(function (t) {
      const x = /(?:還差|仍差|另外準備|還缺|差)\s*(?:約)?\s*(\d+(?:\.\d+)?)\s*萬/.exec(t);
      if (x && Number(x[1]) !== s.short && !(Number(x[1]) === wan(r.start_gap) && /開學前|學費/.test(t)))
        problems.push(
          "「" +
            p.title +
            "」到畢業一共還差 " +
            s.short +
            " 萬，不是 " +
            x[1] +
            " 萬" +
            (Number(x[1]) === wan(r.start_gap) ? "（那是開學前的缺口，要寫「開學前差 " + x[1] + " 萬」）" : "")
        );
    });
    if (!s.short && /(?:沒有|沒留|沒|無)(?:留|剩)?(?:任何)?備用金/.test(said))
      problems.push("「" + p.title + "」的金額已經包含備用金，不能說沒有");
    if (!p.award_id && /(?:已經|確定)(?:有|拿到|申請到)[^，。；]{0,8}獎學金/.test(said))
      problems.push("「" + p.title + "」沒有算獎學金，不能說拿到了");
  });
  if (ctx)
    grantDates(ctx, text).forEach(function (d) {
      problems.push(
        d + " 是獎學金的截止日，不是課程申請的截止日，寫成「要先拿到錄取，才能在 " + d + " 前申請獎學金」"
      );
    });
  if (ctx) {
    // 標題那句沒有對應到某一條路：只要那個數字是「開學前」的缺口，就一定要寫開學前
    const total = {},
      early = {},
      note = function (c, m) {
        const r = run(ctx, c, m);
        total[shortOf(r)] = 1;
        if (r.start_gap) early[wan(r.start_gap)] = shortOf(r);
      };
    note(ctx.focus, { loan: 0, award: null, intake: ctx.intake, save: 0 });
    proposals.forEach(function (p) {
      try {
        const c = findProgram(ctx, p.program_id);
        note(c, cleanMix(ctx, c, p));
      } catch (err) {
        /* 上面已經擋過 */
      }
    });
    String(text)
      .split(/[，。；\n]/)
      .forEach(function (t) {
        const x = /(?:還差|仍差|還缺|差)\s*(?:約)?\s*(\d+)\s*萬/.exec(t);
        if (x && early[x[1]] !== undefined && !total[x[1]] && !/開學前|學費/.test(t))
          problems.push(
            x[1] + " 萬是開學前的缺口，到畢業一共還差 " + early[x[1]] + " 萬；要寫總共的，或寫清楚「開學前差」"
          );
      });
  }
  // 數字對了，話還是可能說錯：這幾句實際跑的時候出現過
  if (ctx && ctx.loan_max < LOAN_MAX) {
    let m;
    const over = /(?:貸款|借)(?:到|增加到|超過)?\s*(\d+)\s*萬/g;
    while ((m = over.exec(text)))
      if (
        Number(m[1]) > ctx.loan_max &&
        !/放寬/.test(text.slice(Math.max(0, m.index - 12), m.index + m[0].length + 8))
      )
        problems.push("他說貸款最多 " + ctx.loan_max + " 萬，不能建議更多；要提就寫「上限放寬到 N 萬」");
  }
  if (
    /申請[^，。；]{0,10}[，]?[^，。；]{0,4}(?:不用(?:花錢|錢)|免費|不花錢)|(?:不用花錢|免費)[^，。；]{0,6}申請/.test(
      text.replace(/不用另外申請/g, "")
    )
  )
    problems.push("有些學校收課程申請費，不要說申請不用花錢；可以說「不用先付訂金」");
  if (/(?:錢|資金)(?:都)?(?:夠了|沒問題)/.test(text)) problems.push("不要說錢夠了，寫出在什麼條件下能讀到畢業");
  if (PUSHY.test(text.replace(/家庭年收入/g, "")) && !(ctx && PUSHY.test(ctx.wish + ctx.notes.join(""))))
    problems.push("不要提家裡、爸媽或家人，不夠的錢寫「還差」或「另外準備」");
  if (
    /(?:跟|和|找|請|向)[^，。；]{0,4}(?:家裡|家人|爸|媽|父母)[^，。；]{0,8}(?:談|商量|拿|要|借|出|幫)/.test(text)
  )
    problems.push("不要叫學生去跟家人談錢或要錢");
  if (/(?:不能|無法|不可以|沒辦法)(?:再|申請|辦理)?(?:留學)?(?:貸款|借)/.test(text))
    problems.push("不能說學生不能貸款，能否貸款由資格和銀行決定");
  if (/今年|明年|後年/.test(text)) problems.push("不要寫今年、明年，直接寫入學年份，例如 2027 年入學");
  if (/一半/.test(text)) problems.push("不要寫「一半」，寫出實際金額");
  if (/全靠/.test(text)) problems.push("不要寫「全靠」，其他的錢也有出力");
  if (/貸滿/.test(text)) problems.push("不要寫「貸滿」，寫「如果貸款 120 萬」");
  if (/(?:建議|應該|最好|推薦)(?:你|先|去|要|再)*[^，。；]{0,4}(?:貸款|借)/.test(text))
    problems.push("貸款只能寫成試算（如果貸款 N 萬），不能說建議或應該貸款");
  if (
    ctx &&
    !ctx.save &&
    !/打工|兼職|工作|存|晚一年|延後/.test(question || "") &&
    !proposals.some(function (p) {
      return p.save_wan;
    }) &&
    /每(?:個)?月(?:再|多)?存|多存|存錢|打工|晚一年/.test(
      text.replace(/[^，。；\n]*(?:沒有收入|無法存|不用存|不靠存)[^，。；\n]*/g, "")
    )
  )
    problems.push("學生沒有收入，不要提存錢、打工或晚一年");
  const cheaper = ctx
    ? otherPrograms(ctx).filter(function (c) {
        return netWan(ctx, c) < netWan(ctx, ctx.focus);
      })
    : [];
  if (
    cheaper.length &&
    /沒有(?:其他)?(?:更|較|比較)?(?:便宜|省錢|低)|換校(?:也)?(?:省不了|不會省|沒有省)|已(?:經)?是最(?:省|便宜|低)(?!標準)/.test(
      text.replace(/最低標準/g, "")
    )
  )
    problems.push(
      "扣掉自動減免後，其實有 " +
        cheaper.length +
        " 個課程實付較低，最低是" +
        cheaper[0].school_name_zh +
        " " +
        netWan(ctx, cheaper[0]) +
        " 萬，不能說沒有"
    );
  return problems;
}
/** 數字和「萬」之間統一空一格，日期寫成年月，和畫面其他地方一樣。 */
function tidy(t) {
  return String(t || "")
    .trim()
    .replace(/(就算|即使)如果/g, "$1")
    .replace(/[。；，]$/, "")
    .replace(/(20\d\d)-(\d\d)-(\d\d)/g, function (x, y, m, d) {
      return y + "/" + Number(m) + "/" + Number(d);
    })
    .replace(/(20\d\d)-(\d\d)(?!\d)/g, function (x, y, m) {
      return y + " 年 " + Number(m) + " 月";
    })
    .replace(/IELTS\s*/gi, "雅思 ")
    .replace(/([\d%])萬/g, "$1 萬")
    .replace(/([\u4e00-\u9fff])(\d)/g, "$1 $2")
    .replace(/(\d%?)(?=[\u4e00-\u9fff])/g, "$1 ");
}

module.exports = { PUSHY, checkText, tidy };
