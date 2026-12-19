/* 留學柴務長的小工具：寫信問學校、加進行事曆、每個月要存多少。都是固定規則，不經過 AI；瀏覽器和測試（Node）共用。 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ShibaTools = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /** 這一所還有哪些事沒查到，值得寫信問。insuranceKnown：學生已經填過保險。 */
  function asks(c, insuranceKnown) {
    var list = [], it = (c.cost && c.cost.items) || {};
    if (!insuranceKnown) list.push({ id: "insurance", zh: "是否有指定保險與金額", en: "Are international students required to pay for any compulsory insurance (for example medical or travel insurance) in addition to the Immigration Health Surcharge? If so, how much is it for the whole course?" });
    if (!it.tuition || it.tuition.amount == null) list.push({ id: "tuition", zh: "國際學生學費", en: "What is the tuition fee for international students on this course?" });
    if (!c.grade || c.grade.status !== "ok" || c.grade.in_range) list.push({ id: "grade", zh: "你的學校適用的成績門檻", en: "What minimum average does a graduate of my university in Taiwan need for this course?" });
    if (!(c.timeline || []).some(function (t) { return t.date && /申請截止/.test(t.task) && !/獎學金/.test(t.task); })) list.push({ id: "deadline", zh: "申請截止日", en: "What is the application deadline for international students?" });
    if (c.english && c.english.status === "pending" && /學程的語言要求待確認/.test(c.english.note || "")) list.push({ id: "english", zh: "雅思總分與單科門檻", en: "What IELTS score (overall and in each component) is required?" });
    return list;
  }

  /** 英文信：只放查不到的問題。姓名留空格給學生自己填，不放任何財務資料。 */
  function letter(c, opts) {
    opts = opts || {};
    var list = asks(c, opts.insuranceKnown), year = String(opts.intake || c.intake || "").slice(0, 4);
    return {
      questions: list.map(function (q) { return q.zh; }),
      subject: "Enquiry about " + c.program_name + (year ? " (September " + year + " entry)" : ""),
      body: ["Dear Admissions Team,", "",
        "I am a student from Taiwan and I am interested in applying for the " + c.program_name + " at the " + c.school_name.replace(/^The /, "") + (year ? ", starting in September " + year : "") + ".",
        "", list.length === 1 ? "Could you please help me with the following question?" : "Could you please help me with the following questions?", ""]
        .concat(list.map(function (q, i) { return i + 1 + ". " + q.en; }), ["", "Thank you very much for your help.", "", "Kind regards,", "[Your name in English]"]).join("\n"),
    };
  }

  /** 從今天到開學還有幾個完整的月（至少 1）。開學以入學月 1 日算。 */
  function monthsUntil(intake, today) {
    var m = String(intake || "").match(/^(\d{4})-(\d{2})/), t = String(today).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m || !t) return null;
    var n = (m[1] - t[1]) * 12 + (m[2] - t[2]) - (Number(t[3]) > 1 ? 1 : 0);
    return n >= 1 ? n : null;
  }
  /** 缺口平均到每個月要存多少；無條件進位到百元，存滿一定夠。 */
  function monthlySaving(gap, intake, today) {
    var n = monthsUntil(intake, today);
    if (!n || !(gap > 0)) return null;
    return { months: n, amount: Math.ceil(gap / n / 100) * 100 };
  }

  function esc(t) { return String(t).replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/\r?\n/g, "\\n"); }
  /** 行事曆規定一行最多 75 個位元組，中文要折行，折在字和字中間。 */
  function fold(line) {
    var out = "", size = 0;
    Array.from(line).forEach(function (ch) {
      var code = ch.codePointAt(0), n = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
      if (size + n > 73) { out += "\r\n "; size = 1; }
      out += ch; size += n;
    });
    return out;
  }
  /** 日期 → .ics 檔（Apple、Google、Outlook 行事曆都能開）。只放有完整日期的；兩週前和三天前各提醒一次。 */
  function calendar(events, stamp) {
    var lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//uk-study-finance//advisor//ZH", "CALSCALE:GREGORIAN"], seen = {};
    events.forEach(function (e) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date || "") || seen[e.date + e.text]) return;
      seen[e.date + e.text] = 1;
      var d = new Date(e.date + "T00:00:00Z"), next = new Date(d.getTime() + 86400000), key = 0;
      Array.from(e.date + e.text).forEach(function (ch) { key = (key * 31 + ch.codePointAt(0)) >>> 0; });
      lines.push("BEGIN:VEVENT", "UID:" + e.date + "-" + key.toString(16) + "@uk-study-finance.local", "DTSTAMP:" + stamp, "DTSTART;VALUE=DATE:" + e.date.replace(/-/g, ""), "DTEND;VALUE=DATE:" + next.toISOString().slice(0, 10).replace(/-/g, ""), "SUMMARY:" + esc(e.text));
      if (e.url) lines.push("DESCRIPTION:" + esc("日期以學校公告為準 " + e.url));
      ["-P14D", "-P3D"].forEach(function (t) { lines.push("BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + esc(e.text), "TRIGGER:" + t, "END:VALARM"); });
      lines.push("END:VEVENT");
    });
    lines.push("END:VCALENDAR");
    return lines.map(fold).join("\r\n") + "\r\n";
  }

  /** 這台電腦記住過的編號（新的在最後）。舊版只存一個編號，一樣讀得懂；add 有值就加進去。 */
  function savedIds(raw, add) {
    var list = String(raw || "").split(",").filter(function (x) { return /^p-[0-9a-f]{32}$/.test(x); });
    if (add) list = list.filter(function (x) { return x !== add; }).concat([add]);
    return list;
  }

  /** 改條件前後，哪幾所的「還差多少」變了（差 5 千以上才算）。before、after：{ 編號: 缺口 } */
  function changed(before, after) {
    return Object.keys(after).filter(function (id) { return before[id] !== undefined && Math.abs(after[id] - before[id]) >= 5000; });
  }

  function w(n) { return Math.round(n / 10000); }
  /** 獎學金的萬元數：總費用取整減掉「扣完獎學金」取整。全站都用這個，同一筆不會有的寫 21 萬、有的寫 22 萬。 */
  function awardWan(total, award) { return award > 0 ? w(total) - w(total - award) : 0; }
  /** 總費用 − 獎學金 − 可動用資金 ＝ 缺口，單位萬，按計算機一定對。 */
  function inWan(total, gap, award, have) {
    if (!(award > 0)) return { total: w(total), award: 0, have: w(total) - w(gap), gap: w(gap) };
    return { total: w(total), award: awardWan(total, award), have: w(have), gap: w(total - award) - w(have) };
  }

  function addMonths(ym, n) { var y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)) - 1 + n; return y + Math.floor(m / 12) + "-" + String((m % 12 + 12) % 12 + 1).padStart(2, "0"); }
  /**
   * 錢能撐到什麼時候。把一年總費用排進月份，從手上的錢一筆一筆扣，看扣到哪裡不夠。
   * c：{ total, tuition, award, deposit, deposit_ym, visa, living, months, intake }，金額是台幣；have、loan、save 也是台幣（save＝開學前每個月存的）。
   * 時間是假設：簽證在開學前 2 個月、機票前 1 個月、學費（扣掉訂金和獎學金）在開學當月一次付清、貸款在開學當月入帳。
   * 預備金是總費用裡多留的 5%，排在最後，不算進每月支出；各筆相加一定等於 總費用 − 獎學金。
   */
  function runway(c, have, loan, save, now) {
    var net = c.total - (c.award || 0), reserve = Math.round(c.total - c.total / 1.05), deposit = c.deposit && c.deposit_ym && c.deposit_ym >= now && c.deposit_ym < c.intake ? c.deposit : 0;
    var visaAt = addMonths(c.intake, -2), flyAt = addMonths(c.intake, -1), monthly = Math.round(c.living / c.months), fly = net - reserve - (c.tuition - (c.award || 0)) - c.visa - monthly * c.months, pays = [];
    if (deposit) pays.push({ ym: c.deposit_ym, kind: "deposit", amount: deposit });
    pays.push({ ym: visaAt < now ? now : visaAt, kind: "visa", amount: c.visa }, { ym: flyAt < now ? now : flyAt, kind: "travel", amount: fly }, { ym: c.intake, kind: "tuition", amount: c.tuition - (c.award || 0) - deposit });
    for (var n = 0; n < c.months; n++) pays.push({ ym: addMonths(c.intake, n), kind: "living", amount: monthly });
    pays.sort(function (a, b) { return a.ym.localeCompare(b.ym); }); // 同一個月先付學費再付生活費：排序是穩定的，學費先放進去
    var saving = Math.max(0, monthsUntil(c.intake, now + "-01") || 0), inflow = have + loan + save * saving, spent = 0, stop = null, paid = 0;
    pays.forEach(function (p) { spent += p.amount; p.ok = !stop && spent <= inflow; if (p.ok) { if (p.kind === "living") paid += 1; } else if (!stop) stop = p; });
    var need = pays.filter(function (p) { return p.kind !== "living"; }).reduce(function (s, p) { return s + p.amount; }, 0);
    return {
      pays: pays, reserve: reserve, monthly: monthly, saving_months: saving, inflow: inflow, net: net, gap: net - inflow, start_gap: Math.max(0, need - inflow),
      state: !stop ? (inflow + 5000 >= net ? "done" : "thin") : stop.kind === "living" ? "study" : "before", // before＝開學前就不夠；study＝讀到一半；thin＝到畢業但沒有備用金
      paid: paid, until: paid ? addMonths(c.intake, paid - 1) : null, end: addMonths(c.intake, c.months - 1),
    };
  }

  return { runway: runway, addMonths: addMonths, savedIds: savedIds, changed: changed, inWan: inWan, awardWan: awardWan, asks: asks, letter: letter, monthsUntil: monthsUntil, monthlySaving: monthlySaving, calendar: calendar };
});
