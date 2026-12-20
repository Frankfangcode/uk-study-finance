// 英國境外學生簽證。用 UTC 日曆算日期，首尾兩天都算入存款期間。
(function (root) {
  "use strict";
  const visaURL = "https://www.gov.uk/guidance/financial-evidence-for-student-and-child-student-route-applicants";
  const bankURL = "https://www.gla.ac.uk/international/support/practicalinformationinternationalstudents/banking/";
  const bankItems = [
    "有效護照或銀行接受的身分證件",
    "英國住址證明，例如租約或宿舍證明",
    "學校出具的在學或開戶證明，先問是否須指定銀行抬頭",
    "依銀行要求備妥 eVisa 身分證明或分享碼、聯絡電話與電子信箱",
  ];
  function date(value, n = 0) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const d = new Date(value + "T00:00:00Z");
    if (!Number.isFinite(+d) || d.toISOString().slice(0, 10) !== value) return null;
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function windowFor(submit, proof, rule = {}) {
    const hold = rule.hold_days || 28,
      age = rule.apply_within_days || 31;
    if (!date(submit)) return null;
    const earliest = date(submit, -age),
      latest = date(submit, -1);
    const end = proof || latest;
    if (!date(end) || end < earliest || end > submit)
      return { error: "結算日須在 " + earliest + " 至 " + submit + " 之間，並於送件前取得證明。" };
    return { start: date(end, 1 - hold), end, earliest, submit, hold, age };
  }
  function milestones(submit, proof, rule) {
    const w = windowFor(submit, proof, rule);
    if (!w || w.error) return [];
    return [
      { date: date(submit, -35), text: "確認住宿訂金與繳費期限（假設提醒日，金額待確認，未另加總）" },
      { date: w.start, text: "最晚備足簽證存款，連續 " + w.hold + " 天不得低於門檻" },
      { date: date(submit, -7), text: "確認學校已核發 CAS（入學確認函），未取得前先別送件。假設提醒日" },
      { date: w.end, text: "財力證明結算日，申請前 " + w.age + " 天內" },
      { date: submit, text: "預計送出英國學生簽證申請" },
    ].sort((a, b) => a.date.localeCompare(b.date));
  }
  function node(tag, text) {
    const n = document.createElement(tag);
    if (text) n.textContent = text;
    return n;
  }
  function link(url, text) {
    const a = node("a", text);
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  }
  function bank() {
    const box = node("details");
    box.className = "departure";
    box.append(node("summary", "英國開戶行前清單"));
    for (const text of bankItems) {
      const label = node("label"),
        input = node("input");
      input.type = "checkbox";
      label.append(input, " " + text);
      box.append(label);
    }
    box.append(
      link(bankURL, "格拉斯哥大學開戶指引"),
      node("p", "各家要求不同，請先向銀行確認。勾選只留在本畫面。")
    );
    return box;
  }
  function planner(intake, rule = {}, onChange, plan = {}, readOnly = false) {
    const box = node("section");
    box.className = "departure";
    box.append(node("h3", "簽證財力與行前時程"));
    const initial = new Date(intake + "-01T00:00:00Z");
    initial.setUTCMonth(initial.getUTCMonth() - 2);
    function field(title) {
      const label = node("label", title),
        input = node("input");
      input.type = "date";
      label.append(input);
      box.append(label);
      return input;
    }
    const submit = field("預計簽證送件日"),
      proof = field(readOnly ? "對帳單結算日" : "對帳單結算日（可改）");
    submit.value = plan.visaDate || initial.toISOString().slice(0, 10);
    proof.value = plan.proofDate || date(submit.value, -1);
    if (readOnly) submit.disabled = proof.disabled = true;
    const out = node("div");
    out.setAttribute("aria-live", "polite");
    box.append(
      out,
      node(
        "p",
        "預設在開學前兩個月送件、前一天結算。實際日期依 CAS、銀行與宿舍通知。台灣學生通常免附，仍可能被要求補件。"
      ),
      node("p", "請備妥涵蓋整段期間的對帳單或銀行證明。只顯示一天的餘額不足以證明連續持有。"),
      link(visaURL, "核對英國政府財力證明規定")
    );
    function update() {
      const w = windowFor(submit.value, proof.value, rule);
      out.replaceChildren();
      onChange?.(w?.start && w.submit.slice(0, 7) <= intake ? w : null);
      if (!w || w.error) {
        out.append(node("p", w?.error || "請填預計送件日"));
        return;
      }
      out.append(node("p", "結算日最早為 " + w.earliest + "，距送件日不可超過 " + w.age + " 天。"));
      for (const m of milestones(w.submit, w.end, rule)) out.append(node("p", m.date + "　" + m.text));
      if (w.submit >= intake + "-01")
        out.append(
          node("p", "送件日已到開學月份或更晚，請向學校確認入學期限。晚於開學月份時，付款表沿用預設月份。")
        );
    }
    // 一頁資金計畫列印時沿用畫面的送件日及結算日，不列印整份互動表單。
    if (readOnly) {
      const w = windowFor(submit.value, proof.value, rule);
      const summary = node("p", w?.start
        ? "預計 " + w.start + " 備足存款、" + w.end + " 結算、" + w.submit + " 送件。送件前確認 CAS、住宿訂金與期限。"
        : w?.error || "請確認簽證送件日。");
      summary.className = "departure-print";
      box.append(summary);
    }
    submit.onchange = () => {
      proof.value = date(submit.value, -1) || "";
      update();
    };
    proof.onchange = update;
    update();
    return box;
  }
  const api = { windowFor, milestones, planner, bank, bankItems };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Departure = api;
})(globalThis);
