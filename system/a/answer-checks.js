"use strict";
const { checkAwardSavings } = require("./grant-facts.js");

/** 推薦的那條到畢業差得比別條多：不能這樣建議。 */
function worsePick(text, list) {
  const flat = function (t) {
      return String(t).replace(/[\s「」『』]/g, "");
    },
    t = flat(text),
    hit = list
      .map(function (p) {
        const at = t.indexOf(flat(p.title));
        return { p: p, at: at };
      })
      .filter(function (x) {
        return x.at !== -1 && /(?:選|走|推薦|建議|先拚)[^，。；]{0,6}$/.test(t.slice(Math.max(0, x.at - 8), x.at));
      })
      .sort(function (a, b) {
        return a.at - b.at;
      })[0];
  if (!hit) return [];
  const least = list.slice().sort(function (a, b) {
    return a.sources.short - b.sources.short;
  })[0];
  return hit.p.sources.short > least.sources.short
    ? [
        "你推薦的「" +
          hit.p.title +
          "」到畢業差 " +
          hit.p.sources.short +
          " 萬，比「" +
          least.title +
          "」的 " +
          least.sources.short +
          " 萬還多，不能選它",
      ]
    : [];
}

/** 只用試算與學校資料核對數字。學生的猜測、前文與備註都不能當作金額的證據。 */
function evidenceFor(sheet, loanMax) {
  const { notes, wish, ...profile } = sheet.me;
  const evidence = { ...sheet, me: profile };
  const facts = [evidence, loanMax, 200, 0.2, 3, 14];
  const text = JSON.stringify(evidence);
  for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) facts.push(Number(m[0].replace(/,/g, "")));
  for (const [date] of text.matchAll(/20\d\d[-/]\d\d?(?:[-/]\d\d?)?/g)) {
    facts.push(date, ...date.split(/[-/]/).map(Number));
  }
  return facts;
}

/** 回傳模型應修正的地方，空陣列代表可交給最後的審查。 */
function answerProblems(text, data, list, ask) {
  const problems = checkAwardSavings(text, data.school_details);
  if (
    /(?:^|[，。；： ])他(?:的平均|可以申請|能拿|符合)|我(?:已經|剛剛?|已)?(?:逐筆|逐一)?(?:看過官網|上網查|查過官網)/.test(
      text
    )
  )
    problems.push("直接對學生說「你」，依現有紀錄交代範圍，勿聲稱親自上網查證");
  if (!ask) problems.push(...worsePick(text, list));
  if (text.length > 190) problems.push("太長，縮到 90 字，只留他問的那件事");
  if (text.length < (ask ? 8 : 40)) problems.push(ask ? "沒有回答到問題" : "太短，要有判斷、理由和現在先做哪件事");
  if (/第[一二三]條/.test(text)) problems.push("不要說第幾條，用那條路的名稱");
  if (
    /正式報告|報告的|資料(?:裡|中|只|沒有列)|這份資料|coverage|options|待確認|明細我看不到|看不到明細/.test(text)
  )
    problems.push("不要提系統裡的說法（報告、資料裡、待確認），直接跟學生說");
  const gap = (data.what_if || data.looking_at).short_until_graduation_wan;
  if (
    gap > 0 &&
    /(?:還差|缺口(?:是|為)?)\s*0(?![.\d])\s*萬|資金足夠/.test(text) &&
    !/如果|假如|申請到|核准|核貸|減免|貸款|獎學金/.test(text)
  ) {
    problems.push("這個情境到畢業還差 " + gap + " 萬，不能說已經足夠");
  }
  return problems;
}
module.exports = { answerProblems, evidenceFor };
