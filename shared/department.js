/* 科系 → 背景類別 → 建議的申請領域。瀏覽器（一打科系就先選好領域）和伺服器（比對主修）用同一份。 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Departments = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var TAGS = [
    [/資管|資訊管理|information management/i, "information management"],
    [/資工|資訊工程|資訊科學|電腦科學|資科|computer science/i, "computing"],
    [/統計/, "statistics"],
    [/數學/, "mathematics"],
    [/經濟/, "economics"],
    [/企管|企業管理|國際企業|國企|工商管理|財金|財務金融|財管|財務管理|金融|會計|國貿|國際貿易|商學|行銷|business/i, "business"],
    [/電機|電子|機械|土木|化工|化學工程|工業工程|工管|工程/, "engineering"],
    [/物理|化學系|生命科學|生物/, "natural science"],
    [/社會|政治|心理|公共行政|公行|法律/, "social science"],
    [/中文|外文|文學|歷史|史學|哲學|語文|語言|英文|日文|英語|日語/, "humanities"],
  ];
  var FIELDS = { computing: ["computer science", "data science"], "information management": ["data science", "business analytics"], mathematics: ["data science"], statistics: ["data science"], engineering: ["data science", "computer science"], economics: ["business analytics", "data science"], business: ["business analytics"] };
  function tagsOf(dept) { return TAGS.filter(function (d) { return d[0].test(String(dept || "")); }).map(function (d) { return d[1]; }).filter(function (t, n, all) { return all.indexOf(t) === n; }); }
  function fieldsFor(tags) { return [].concat.apply([], (tags || []).map(function (t) { return FIELDS[t] || []; })).filter(function (t, n, all) { return all.indexOf(t) === n; }); }
  return { TAGS: TAGS, tagsOf: tagsOf, fieldsFor: fieldsFor };
});
