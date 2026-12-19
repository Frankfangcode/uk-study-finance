/* 上傳文件的欄位規矩：瀏覽器的確認畫面和伺服器用同一份，學生看到的提醒和伺服器的檢查才會一致。 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.DocRules = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /** key → 哪種文件、型別、給學生看的名稱、合理範圍。順序就是確認畫面的順序。 */
  var FIELDS = {
    university: { kind: "transcript", type: "text", label: "學校" },
    department: { kind: "transcript", type: "text", label: "科系" },
    percentage_avg: { kind: "transcript", type: "number", label: "平均（百分制）", min: 30, max: 100 },
    gpa: { kind: "transcript", type: "number", label: "GPA", min: 0.5, max: 4.3 },
    gpa_scale: { kind: "transcript", type: "pick", label: "GPA 滿分", options: [["4.3", "4.3"], ["4.0", "4.0"]] },
    core_course_avg: { kind: "transcript", type: "number", label: "程式、數學、統計科目平均", min: 30, max: 100, computed: true },
    test_type: { kind: "language", type: "pick", label: "考試", options: [["IELTS", "雅思"], ["TOEFL", "托福"]] },
    overall: { kind: "language", type: "number", label: "總分", min: 1, max: 120 },
    test_date: { kind: "language", type: "date", label: "考試日期" },
    offer: { kind: "school", type: "pick", label: "錄取結果", options: [["conditional", "有條件錄取"], ["unconditional", "無條件錄取"], ["none", "非錄取通知"]] },
    tuition_gbp: { kind: "school", type: "number", label: "學費（英鎊）", min: 3000, max: 100000 },
    deposit_gbp: { kind: "school", type: "number", label: "訂金（英鎊）", min: 0, max: 50000 },
    deposit_deadline: { kind: "school", type: "date", label: "訂金繳納期限" },
    accept_deadline: { kind: "school", type: "date", label: "錄取回覆期限" },
    insurance_gbp: { kind: "school", type: "number", label: "學校指定保險（英鎊，免付填 0）", min: 0, max: 10000 },
    scholarship_gbp: { kind: "school", type: "number", label: "學校獎學金（英鎊）", min: 1, max: 100000 },
    scholarship_name: { kind: "school", type: "text", label: "獎學金名稱" },
    offer_ielts: { kind: "school", type: "number", label: "雅思條件（總分）", min: 4, max: 9 },
    conditions: { kind: "school", type: "text", label: "待補條件", max: 400 },
  };
  function spec(key) { return Object.prototype.hasOwnProperty.call(FIELDS, key) ? FIELDS[key] : null; }

  function realDate(v) {
    var m = String(v).match(/^(20\d{2})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    var d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return d.toISOString().slice(0, 10) === v ? v : null;
  }

  /** 一個欄位的值整理成該有的型別；不合規定回 null。AI 讀出來的和學生改過的，都走同一關。 */
  function cleanValue(key, value) {
    var f = spec(key);
    if (!f || value === null || value === undefined) return null;
    var raw = String(value).trim();
    if (!raw) return null;
    if (f.type === "text") return raw.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, f.max || 60);
    if (f.type === "date") return realDate(raw.replace(/\//g, "-"));
    if (f.type === "pick") {
      if (key === "gpa_scale" && raw === "4") raw = "4.0";
      var hit = f.options.filter(function (o) { return o[0].toLowerCase() === raw.toLowerCase() || o[1] === raw; })[0];
      return hit ? hit[0] : null;
    }
    var t = raw.replace(/^[£$]\s*/, "").replace(/，/g, ",");
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(t)) return null; // 逗號只能是千分位：「2,0000」多半是打錯
    var n = Number(t.replace(/,/g, ""));
    return isFinite(n) && n >= f.min && n <= f.max ? n : null;
  }

  function badScore(v) {
    if (v.overall === undefined) return false;
    if (v.test_type === "IELTS") return v.overall > 9 || v.overall * 2 % 1 !== 0;
    return v.test_type === "TOEFL" && !(v.overall <= 6 ? v.overall * 2 % 1 === 0 : v.overall % 1 === 0); // 托福有 0–120 和新制 1–6 兩種
  }
  /** 哪些欄位有問題、要怎麼改；空陣列＝可以用。values 的值是畫面上的字，清空的欄位不算。 */
  function problems(values) {
    var out = [], v = {};
    Object.keys(values || {}).forEach(function (k) {
      var f = spec(k), raw = String(values[k] === null || values[k] === undefined ? "" : values[k]).trim();
      if (!f || !raw) return;
      var c = cleanValue(k, raw);
      if (c !== null) { v[k] = c; return; }
      out.push({ key: k, text: f.type === "date" ? "日期格式為 2027-03-31" : f.type === "number" ? "請填寫 " + f.min.toLocaleString("en-US") + " 到 " + f.max.toLocaleString("en-US") + " 之間的數字" : "請重新選擇" });
    });
    if (v.scholarship_gbp !== undefined && v.tuition_gbp !== undefined && v.scholarship_gbp > v.tuition_gbp) out.push({ key: "scholarship_gbp", text: "獎學金高於學費，請確認位數" });
    if (v.deposit_gbp !== undefined && v.tuition_gbp !== undefined && v.deposit_gbp > v.tuition_gbp) out.push({ key: "deposit_gbp", text: "訂金高於學費，請確認位數" });
    if (v.gpa !== undefined && v.percentage_avg === undefined && !v.gpa_scale) out.push({ key: "gpa", text: "請選擇 GPA 滿分為 4.3 或 4.0" });
    if (v.gpa !== undefined && v.gpa_scale && v.gpa > Number(v.gpa_scale)) out.push({ key: "gpa", text: "GPA 高於滿分" });
    if (badScore(v)) out.push({ key: "overall", text: v.test_type === "IELTS" ? "雅思為 1 到 9，以 0.5 為單位" : "托福為 0 到 120，或新制 1 到 6" });
    return out;
  }

  return { FIELDS: FIELDS, cleanValue: cleanValue, problems: problems, badScore: badScore };
});
