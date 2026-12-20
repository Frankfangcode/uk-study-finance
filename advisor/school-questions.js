/** 兩個介面共用校名與追問判斷。只讀學校公開資料，不需要學生的資金。 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./tools.js"));
  else root.SchoolQuestions = factory(root.ShibaTools);
})(typeof self !== "undefined" ? self : this, function (Tools) {
  "use strict";
  /** 這句話提到哪幾所學校（中文簡稱、英文名、常見縮寫）。回傳 school_id。 */
  function schoolsIn(text, all) {
    const t = String(text || "").toLowerCase(),
      hit = [],
      NICK = { ucl: ["ucl"], kcl: ["kcl", "國王學院"], "st-andrews": ["聖安德魯", "st andrews"] };
    (all || []).forEach(function (c) {
      if (hit.indexOf(c.school_id) !== -1) return;
      const zh = String(c.school_name_zh || "").replace(/(?:理工)?大學$/, ""),
        en = String(c.school_name || "")
          .toLowerCase()
          .replace(/university of |university|college london/g, "")
          .trim();
      if (
        [zh, en].concat(NICK[c.school_id] || []).some(function (n) {
          return n && n.length >= 2 && t.indexOf(n) !== -1;
        })
      )
        hit.push(c.school_id);
    });
    return hit;
  }

  function recentSchools(history, all, count) {
    const ids = [];
    for (const line of history.slice().reverse()) {
      for (const id of schoolsIn(line, all)) {
        if (!ids.includes(id)) ids.push(id);
      }
      if (ids.length >= count) break;
    }
    return ids.slice(0, count).reverse();
  }

  function publicQuestion(text, all, history, today) {
    const named = schoolsIn(text, all);
    const pair = /[兩2](?:間|所|校)/.test(text);
    const refersBack = /^(?:那|這|它|他|剛才|剛剛|前面)(?:兩|2|一)?(?:所|間|校|家|們)/.test(text.trim());
    const ids = named.length ? named : refersBack ? recentSchools(history, all, pair ? 2 : 1) : [];
    if (!ids.length && /訂金|押金|獎學金|減免/.test(text)) {
      return { answer: "我還沒對上選校清單裡的學校，請告訴我完整校名" };
    }
    if (/訂金|押金/.test(text) && /多少|幾[元萬鎊]/.test(text) && !/退/.test(text)) {
      if (!ids.length || (pair && ids.length !== 2)) return { answer: "你想查哪些學校的訂金？請告訴我校名" };
      const amounts = ids.map((id) => {
        const c = all.find((x) => x.school_id === id);
        const dep = Tools.depositOf(c, today);
        return c.school_name_zh + (dep ? "訂金 " + Tools.gbp(dep.gbp) : "的訂金要看錄取信");
      });
      return { answer: amounts.join("，") + "，實際金額和期限以錄取信為準" };
    }
    const follow =
      named.length &&
      !/學費|費用|訂金|押金|住宿|截止|生活費/.test(text) &&
      /呢[？?]?$/.test(text) &&
      /獎學金|減免/.test(history.slice(-3).join(" "));
    if (
      ids.length &&
      (follow || (/獎學金|減免/.test(text) && /只看|哪些|幾筆|哪幾|有沒有|有哪些|清單/.test(text)))
    )
      return { grants: ids };
    return null;
  }
  return { schoolsIn, recentSchools, publicQuestion };
});
