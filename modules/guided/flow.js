/**
 * 引導流程：個人資料 → 選校與待確認項目 → 成本計算 → 合規檢查。
 * 計算全部交給既有模組：A.buildStudentPlan（內含 C.calculatePlan）、C.simulateScenarios、
 * E.review、A.summarize。這裡只管步驟、欄位驗證和畫面，不另寫一套算術。
 *
 * 規則：
 * - 待確認的必要費用不會被預設成 0。學生要自己選「無此費用／已確認金額／仍待確認」。
 * - 沒有填來源，就不能改成「無此費用」或「另計」。
 * - 學生填的來源一律標「學生自報，非本站查證」。
 * - E 不是 PASS 時，總成本、缺口、貸款、月付一律顯示「尚未確定」。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("../a/aggregate.js"),
      require("../b/programmes.js"),
      require("../c/engine.js"),
      require("../e/review.js")
    );
  } else {
    root.GuidedFlow = factory(root.AModule, root.BModule, root.CModule, root.EModule);
    if (root.document && root.document.getElementById) {
      root.GuidedFlow.controller = root.GuidedFlow.mount(root.document);
    }
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (A, B, C, E) {
  "use strict";

  var STEPS = [
    { n: 1, title: "你的狀況" },
    { n: 2, title: "選學校" },
    { n: 3, title: "看結果" },
    { n: 4, title: "檢查來源" },
  ];
  // E 的審查結果，換成學生看得懂的說法（程式裡的值不變）。
  var VERDICT_TEXT = { PASS: "通過", "退修": "需要補資料", "轉真人": "需要人工確認" };
  var SELF_REPORTED = "學生自報，非本站查證";
  var NOT_FINAL = "尚未確定";
  var DEMO_SOURCE = "示範：虛構來源";
  var MIN_SOURCE_LENGTH = 5;
  var RESOLVABLE_FEE = "school-insurance";
  // 財務授權（A 的 Level 2）：協調者要有這份授權，才會派工給 C／D／E。格式同 Coordinator.demoCase()。
  var CONSENT_LEVEL = 2;
  var CONSENT_DAYS = 180;

  // kind: int 整數、num 數字。positive: 必須大於 0。required: 不能留空。
  var FIELDS = [
    { id: "intakeYear", group: "basic", label: "預計入學年（西元）", kind: "int", required: true, positive: true, min: 2026, max: 2040, placeholder: "例如 2027", hint: "本站收錄的是 2027 年 9 月入學的學費，填別的年份會改標成假設" },
    { id: "courseMonths", group: "basic", label: "課程長度（月）", kind: "int", required: true, positive: true, def: "12", hint: "用來估簽證醫療附加費 IHS，實際月數以學校發的 CAS 為準" },
    { id: "savings", group: "funds", label: "自備款（台幣）", kind: "num", required: true, zeroOk: true, placeholder: "沒有請填 0" },
    { id: "family", group: "funds", label: "家庭支援（台幣）", kind: "num", required: true, zeroOk: true, placeholder: "沒有請填 0" },
    { id: "awardedTwd", group: "funds", label: "已核定獎學金（台幣）", kind: "num", placeholder: "沒有就留空", hint: "只填已經拿到核定通知的；學校的學費減免在第 2 步勾選，這裡不要重複填" },
    { id: "otherScholarshipTwd", group: "funds", label: "其他已入帳獎學金（台幣）", kind: "num", placeholder: "沒有就留空", hint: "錢已經入帳的才填" },
    { id: "monthlyCap", group: "repay", label: "可接受的每月還款上限（台幣）", kind: "num", required: true, positive: true, placeholder: "例如 15000", hint: "結果會拿估算的月付跟這個數字比" },
    { id: "fxRate", group: "more", label: "匯率假設（1 英鎊換多少台幣）", kind: "num", required: true, positive: true, def: "41", tag: "假設", hint: "打開網頁時自動帶入今天的市場中間價，抓不到就用 41；銀行實際賣出價通常會貴一點" },
    { id: "livingMonthly", group: "more", label: "每月生活費（英鎊）", kind: "num", required: true, zeroOk: true, def: "1500", tag: "假設", hint: "1,500 是示例，不是官方數字" },
    { id: "livingMonths", group: "more", label: "生活費月數", kind: "int", required: true, positive: true, def: "12", tag: "假設" },
    { id: "otherGbp", group: "more", label: "其他外幣支出（英鎊）", kind: "num", required: true, zeroOk: true, def: "0", tag: "假設" },
    { id: "twdExpenses", group: "more", label: "台幣支出，如機票（台幣）", kind: "num", required: true, zeroOk: true, def: "55000", tag: "假設" },
    { id: "reservePct", group: "more", label: "預備金比例（%）", kind: "num", required: true, zeroOk: true, def: "5", tag: "假設", hint: "換算成台幣的合計再多留這個比例，不留就填 0" },
    { id: "ratePct", group: "more", label: "貸款年利率（%，寬限期後）", kind: "num", required: true, zeroOk: true, def: "2.835", tag: "教育部", tagClass: "sourced", hint: "教育部留學貸款是郵政一年期定儲機動利率 1.685% 加 1.15%，實際以承貸銀行為準；寬限期 3 年只繳息，利率 3.085%，額度上限 120 萬，不保證核貸" },
    { id: "termMonths", group: "more", label: "寬限期後攤還期數（月）", kind: "int", required: true, positive: true, def: "108", tag: "教育部", tagClass: "sourced", positiveMsg: "攤還期數必須大於 0。0 期或負數算不出月付，不能顯示成月付 0。" },
  ];
  // more 是已有預設的假設，收在「確認一下」頁的「匯率、生活費和貸款條件」裡，有錯才自動打開。
  var ADVANCED = { id: "more", title: "匯率、生活費和貸款條件", note: "已有預設，可以不改" };

  // 教育部留學貸款（碩士）：寬限期、寬限期利率、額度上限照教育部；
  // 引導流程沒有問家庭年收入，所以不算寬限期利息補貼（保守估計）。
  function loanFor(v = {}, profile = {}) {
    return C.moeLoanInput({
      degree: "master",
      familyIncomeTwd: numOrNull(profile.incomeBand),
      siblingsAbroad: profile.incomeBand === "2000001" && profile.siblings === "2" ? 2 : 0,
      annualRate: v.ratePct / 100,
      termMonths: v.termMonths,
    });
  }

  function isBlank(v) {
    return v === null || v === undefined || String(v).trim() === "";
  }

  function numOrNull(v) {
    if (isBlank(v)) return null;
    var n = Number(String(v).trim());
    return isFinite(n) ? n : null;
  }

  function createState() {
    var profile = { fxShockPct: "10", fxSnapshotId: "" };
    FIELDS.forEach(function (f) { profile[f.id] = f.def || ""; });
    return {
      step: 1,
      demo: false,
      profile: profile,
      academic: {},
      selected: [],
      awards: {},
      pending: {},
      errors: {},
      stepError: "",
      q: 0,            // 目前大步裡的第幾頁（一次只問一題）
      awardChoice: "", // 獎學金那一題選了「還沒有」或「有」
      open: {},   // 哪些可以收合的區塊目前是打開的（重畫後維持原樣）
    };
  }

  // opts.optional：這次可以留空的欄位（例如從 C 頁帶資料時，C 頁沒有「每月還款上限」）。
  function validateProfile(profile, opts) {
    var errors = {};
    var values = {};
    var optional = (opts && opts.optional) || [];
    FIELDS.forEach(function (f) {
      var raw = profile[f.id];
      var name = "「" + f.label + "」";
      if (isBlank(raw)) {
        values[f.id] = null;
        if (f.required && optional.indexOf(f.id) < 0) errors[f.id] = name + "不能留空。" + (f.zeroOk ? "若這次是 0，請填 0，空白不會被當成 0。" : "");
        return;
      }
      var n = Number(String(raw).trim());
      values[f.id] = isFinite(n) ? n : null;
      if (!isFinite(n)) { errors[f.id] = name + "要填數字。"; return; }
      if (n < 0) { errors[f.id] = f.positive && f.positiveMsg ? f.positiveMsg : name + "不能是負數。"; return; }
      if (f.positive && n === 0) { errors[f.id] = f.positiveMsg || name + "必須大於 0。"; return; }
      if (f.kind === "int" && Math.floor(n) !== n) { errors[f.id] = name + "要填整數。"; return; }
      if (f.min !== undefined && n < f.min) { errors[f.id] = name + "不能早於 " + f.min + "。"; return; }
      if (f.max !== undefined && n > f.max) { errors[f.id] = name + "不能晚於 " + f.max + "。"; }
    });
    return { ok: Object.keys(errors).length === 0, errors: errors, values: values };
  }

  /** 學生勾選授權：寫入 state.consent（A 的 P.fromDemoState 會讀），180 天後到期。now 可傳入以固定時間（測試用）。 */
  function grantConsent(state, now) {
    var start = now === undefined ? Date.now() : new Date(now).getTime();
    state.consent = {
      consent_level: CONSENT_LEVEL,
      consent_expires_at: new Date(start + CONSENT_DAYS * 24 * 60 * 60 * 1000).toISOString(),
      marketing_consent: false,
      special_status_consent: false,
      uses_offshore_model: false,
    };
    return state.consent;
  }

  /** 取消勾選：清掉授權，之後協調者不再派工給 C／D／E。 */
  function revokeConsent(state) {
    delete state.consent;
  }

  function consentHtml(state) {
    var c = state.consent;
    var status = c
      ? '<div class="src"><span class="tag ok">已授權</span> 到期日 ' + esc(String(c.consent_expires_at).slice(0, 10)) + "，取消勾選就會立刻撤回</div>"
      : '<div class="src"><span class="tag pending">未授權</span> 不勾也能繼續試算，只是「AI 助理（試作）」不會用你的資料做成本、貸款與金融工具試算</div>';
    return "<fieldset><legend>財務資料授權</legend>" +
      '<label class="g-choice"><input type="checkbox" data-g-consent="1"' + (c ? " checked" : "") + " /> " +
      "<span>我同意本站用我填的自備款、家庭支援和獎學金做成本、缺口與貸款試算，也交給「AI 助理（試作）」做成本、金融工具和來源檢查</span></label>" +
      '<p class="fine">資料只留在你的瀏覽器裡，不會送出，也不會拿去行銷；授權 ' + CONSENT_DAYS + " 天後到期</p>" + status + "</fieldset>";
  }

  function pendingEntry(state, key) {
    if (!state.pending[key]) {
      state.pending[key] = { choice: "pending", source: "", amount: "", applied: { flag: "pending" }, error: "" };
    }
    return state.pending[key];
  }

  /**
   * 把學生在「待確認項目」的選擇套用到這所學校的校保。
   * 被擋下時維持（或退回）待確認，絕不會留下沒有來源的 none／extra。
   */
  function applyPending(state, key) {
    var entry = pendingEntry(state, key);
    entry.error = "";
    if (entry.choice === "pending") {
      entry.applied = { flag: "pending" };
      return { ok: true, flag: "pending" };
    }
    var source = String(entry.source || "").trim();
    function block(message) {
      entry.applied = { flag: "pending" };
      entry.error = message;
      return { ok: false, error: message };
    }
    var target = entry.choice === "none" ? "「無此費用」" : "「另計」";
    if (!source) {
      return block("沒有填來源，不能改成" + target + "，這一筆維持待確認。請填校方網址或說明（例如校方回信的日期與寄件單位）；還拿不到來源就選 (c) 仍待確認。本站不會把未知的費用當成 0。");
    }
    if (source.length < MIN_SOURCE_LENGTH) {
      return block("來源太短，看不出是哪一份文件，不能改成" + target + "，這一筆維持待確認。請寫清楚網址，或是誰、哪一天回覆的。");
    }
    if (entry.choice === "none") {
      entry.applied = { flag: "none", source: source };
      return { ok: true, flag: "none" };
    }
    if (entry.choice === "amount") {
      if (isBlank(entry.amount)) return block("選「已確認金額」要填金額，空白不會被當成 0。這一筆維持待確認。");
      var amount = numOrNull(entry.amount);
      if (amount === null) return block("金額要填數字。這一筆維持待確認。");
      if (amount < 0) return block("金額不能是負數。這一筆維持待確認。");
      if (amount === 0) return block("金額是 0 的話，請改選 (a)「學校確認不用付」並附上來源。這一筆維持待確認。");
      entry.applied = { flag: "extra", amount: amount, source: source };
      return { ok: true, flag: "extra" };
    }
    return block("請先選一個處理方式。");
  }

  function sourceUrlOf(text) {
    return /^https?:\/\/\S+$/i.test(text) ? text : "";
  }

  function insuranceFor(state, key) {
    var applied = state.pending[key] && state.pending[key].applied;
    if (!applied || applied.flag === "pending") return { flag: "pending" };
    var source = { label: applied.source, url: sourceUrlOf(applied.source) };
    if (applied.flag === "none") return { flag: "none", amount: 0, zeroEvidence: true, source: source };
    return { flag: "extra", amount: applied.amount, zeroEvidence: false, source: source };
  }

  function intakeYearOf(programme) {
    var year = parseInt(String(programme.intake || ""), 10);
    return isFinite(year) ? year : null;
  }

  /** 對一所已選學校跑完整條既有流程：A（含 C）→ E → A.summarize → C 情境模擬。 */
  function evaluate(state, key) {
    var programme = B.buildOutput(key);
    if (!programme || !programme.tuition || programme.tuition.amount == null) {
      return { ok: false, key: key, programme: programme, error: "這個學程還不能試算。" };
    }
    var checked = validateProfile(state.profile);
    if (!checked.ok) {
      var first = Object.keys(checked.errors)[0];
      return { ok: false, key: key, programme: programme, error: "第 1 步的資料還沒填好：" + checked.errors[first] };
    }
    var v = checked.values;
    var yearMismatch = intakeYearOf(programme) !== v.intakeYear;
    programme.course_length_months = v.courseMonths;

    var awardedIds = Object.keys(state.awards[key] || {}).filter(function (id) { return state.awards[key][id]; });
    var schoolAwards = (programme.scholarships || []).filter(function (item) { return awardedIds.indexOf(item.id) !== -1; });
    var waiverGbp = schoolAwards.reduce(function (sum, item) { return sum + (item.amount_gbp || 0); }, 0);
    var awardedTwd = v.awardedTwd || 0;
    var otherTwd = v.otherScholarshipTwd || 0;

    var published = A.buildStudentPlan({
      programme: programme,
      depositPaid: null,
      insurance: insuranceFor(state, key),
      awardedWaiverGbp: waiverGbp,
      tuitionAssumption: yearMismatch,
      depositAssumption: yearMismatch,
      snapshot_id: "snap-guided-" + programme.program_id,
      assumptions: {
        fxRate: v.fxRate,
        fxSnapshot: C.fxSnapshot(state.profile.fxSnapshotId, "GBP"),
        reserveRate: v.reservePct / 100,
        livingMonthlyGbp: v.livingMonthly,
        livingMonths: v.livingMonths,
        otherGbp: v.otherGbp,
        twdExpenses: v.twdExpenses,
        savings: v.savings,
        family: v.family,
        manualScholarshipTwd: awardedTwd + otherTwd,
        incomeMonthly: null,
        loan: loanFor(v,state.profile),
      },
    });
    if (!published || !published.ok || !published.plan || published.plan.ok === false) {
      return {
        ok: false,
        key: key,
        programme: programme,
        error: (published && published.plan && published.plan.error) || (published && published.error) || "這份方案還不能算。",
      };
    }
    var plan = published.plan;
    var review = A.reviewSnapshot(published, E.review);
    var summary = A.summarize(published, review);

    var funding = published.funding || {};
    var simAwards = [];
    // A.fundingCheck 把「現金欄剛好等於減免」視為同一筆、只計一次；這時落空情境也只算那一筆。
    if (awardedTwd > 0 && !funding.warning) {
      simAwards.push({ id: "student-awarded", name: "已核定獎學金", amount: awardedTwd, currency: "TWD", countedTwd: awardedTwd });
    }
    if (waiverGbp > 0 && funding.waiverTwd > 0) {
      simAwards.push({ id: schoolAwards[0].id, name: schoolAwards[0].name, amount: waiverGbp, currency: "GBP", countedTwd: funding.waiverTwd });
    }
    var sim = C.simulateScenarios(plan, {
      fxShockPct: numOrNull(state.profile.fxShockPct),
      awardedScholarships: simAwards,
      reviewVerdict: summary.complete ? review.verdict : "未放行",
    });

    return {
      ok: true,
      key: key,
      programme: programme,
      values: v,
      yearMismatch: yearMismatch,
      published: published,
      plan: plan,
      scenario: published.scenario,
      review: review,
      summary: summary,
      sim: sim,
      funding: funding,
      monthlyCap: v.monthlyCap,
      selfReported: plan.lines.filter(function (line) { return E.presentLine(line).selfReported; }),
    };
  }

  var HOW_TO_FIX = {
    "school-insurance": "問學校這個學程有沒有強制保險、要多少錢，拿到網址或學校回信後，回第 2 步的「待確認項目」填寫",
    ihs: "回第 1 步確認課程長度；這個長度的 IHS 規則本站還沒核對完，不會自己編數字",
  };

  /** 還缺什麼：每一筆擋住放行的項目，以及學生可以怎麼補。 */
  function missingItems(model) {
    var out = [];
    if (!model.ok) return out;
    model.plan.lines.forEach(function (line) {
      var view = E.presentLine(line);
      if (view.blocked) {
        out.push({ id: line.id, name: line.name, why: view.reason, how: HOW_TO_FIX[line.id] || "補上來源，或回前面的步驟修正這一欄" });
      } else if (line.inclusion === "pending" || (!line.known && line.inclusion !== "included")) {
        out.push({ id: line.id, name: line.name, why: "金額還不知道，不能當成 0", how: HOW_TO_FIX[line.id] || "回第 1 步補上這一欄" });
      }
    });
    model.review.blockers.forEach(function (item) {
      if (item.id === "scenario" || item.id === "assumptions" || item.id === "catalog") {
        out.push({ id: item.id, name: item.name, why: "網站本身的資料檢查沒過（" + item.code + "）", how: "這一項要由製作團隊修正，你這邊不用處理" });
      }
    });
    return out;
  }

  function demoState() {
    var state = createState();
    state.demo = true;
    state.step = 3;
    Object.assign(state.profile, {
      intakeYear: "2027",
      courseMonths: "12",
      savings: "600000",
      family: "900000",
      awardedTwd: "200000",
      otherScholarshipTwd: "0",
      fxRate: "41",
      monthlyCap: "15000",
    });
    state.selected = B.list().slice(0,2).map(function (p) { return p.key; });
    state.selected.forEach(function (key, index) {
      var entry = pendingEntry(state, key);
      if (index === 0) {
        entry.choice = "none";
        entry.source = DEMO_SOURCE + "（虛構的校方回信，不是真實文件）";
      } else {
        entry.choice = "amount";
        entry.amount = "300";
        entry.source = DEMO_SOURCE + "（虛構的收費通知，£300 也是虛構金額）";
      }
      applyPending(state, key);
    });
    return state;
  }

  // ---------- 畫面 ----------

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function link(url, label) {
    if (!url || !/^https?:\/\//i.test(url)) return esc(label || "");
    return '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(label || url) + "</a>";
  }

  function money(n, currency) {
    if (n === null || n === undefined || n === "") return "—";
    var value = Number(n);
    if (!isFinite(value)) return "—";
    if (currency === "GBP") return "£" + value.toLocaleString("en-GB", { maximumFractionDigits: 2 });
    return "NT$" + Math.round(value).toLocaleString("en-US");
  }

  function finalOr(n) {
    return n === null || n === undefined ? NOT_FINAL : money(n);
  }

  function signed(n) {
    if (n === null || n === undefined) return "";
    if (n === 0) return "不變";
    return (n > 0 ? "＋" : "−") + money(Math.abs(n));
  }

  function schoolTitle(programme) {
    return esc(programme.school_name_zh) + " · " + esc(programme.program_name_zh);
  }

  function demoBanner(state) {
    if (!state.demo) return "";
    return '<div class="g-demo" role="note"><span><b>示範用虛構個案</b>　個人資料、資金和校方強制保險的來源與金額都是虛構的，來源都標著「' + DEMO_SOURCE +
      "」；學費、訂金、IHS 和簽證費仍是本站查到的公告數字，也不代表學校真的有或沒有這筆費用</span>" +
      '<button class="btn secondary" type="button" data-g-action="reset">清除示範，自己填</button></div>';
  }

  // ---------- 一次只問一題 ----------
  // 第 1 步拆成幾頁：每頁只驗證自己的欄位；最後一頁「確認一下」才整步驗證（leaveStep），和原本按「下一步」的規則相同。
  // 每一頁都畫在 HTML 裡，只有目前這一頁沒有 hidden；所以重畫、前後切換都不會遺失填過的資料。
  var STEP1_PAGES = [
    { id: "intake", fields: ["intakeYear"] },
    { id: "length", fields: ["courseMonths"] },
    { id: "funds", fields: ["savings", "family"] },
    { id: "award", fields: ["awardedTwd", "otherScholarshipTwd"] },
    { id: "repay", fields: ["monthlyCap"] },
    { id: "review", fields: null },
  ];

  /** 某一大步有哪些頁：第 1 步固定六頁；第 2 步是選學校，加上每所已選學校的校保一頁；第 3、4 步各一頁。 */
  function pageIds(state, step) {
    if (step === 1) return STEP1_PAGES.map(function (p) { return p.id; });
    if (step === 2) return ["pick"].concat(state.selected.map(function (key) { return "ins-" + key; }));
    return ["result"];
  }

  function progress(state) {
    var done = 0;
    var total = 0;
    STEPS.forEach(function (s) {
      var n = s.n === 2 ? Math.max(2, 1 + state.selected.length) : pageIds(state, s.n).length;
      if (s.n < state.step) done += n;
      total += n;
    });
    return { index: Math.min(total, done + state.q + 1), total: total };
  }

  function fieldById(id) {
    return FIELDS.filter(function (f) { return f.id === id; })[0];
  }

  function stepper(state) {
    var items = STEPS.map(function (s) {
      var cls = "g-step" + (s.n === state.step ? " current" : s.n < state.step ? " done" : "");
      return '<li><button type="button" class="' + cls + '" data-g-action="goto" data-g-step="' + s.n + '"' +
        (s.n === state.step ? ' aria-current="step"' : "") + ' aria-label="第 ' + s.n + " 步：" + esc(s.title) + '"><span class="g-step-n">' + s.n +
        '</span><span class="g-step-t">' + esc(s.title) + "</span></button></li>";
    }).join("");
    return '<ol class="g-stepper" aria-label="步驟">' + items + "</ol>";
  }

  // 每一步由負責的動物陪著：第 1 步小柴問狀況、第 2 步貓頭鷹選學校、第 3 步松鼠算錢、第 4 步烏龜檢查來源。
  var RING_CRITTER = { 1: "shiba", 2: "owl", 3: "squirrel", 4: "turtle" };
  var RING_NAME = { 1: "小柴", 2: "貓頭鷹", 3: "松鼠", 4: "烏龜" };

  // 上方：返回、四個大步驟、小柴拿著的進度圈（小柴用 CSS 背景圖，流程裡不放 <img>）。
  function topBar(state) {
    var p = progress(state);
    var first = state.step === 1 && state.q === 0;
    var back = first ? '<span class="g-back g-back-empty" aria-hidden="true"></span>'
      : '<button class="g-back" type="button" data-g-action="prev" aria-label="回上一頁"></button>';
    return '<div class="g-top">' + back + stepper(state) +
      '<p class="g-chapter">第 ' + state.step + " 步・" + esc(STEPS[state.step - 1].title) + "</p>" +
      '<div class="g-ring" data-critter="' + RING_CRITTER[state.step] + '" style="--p:' + (p.index / p.total).toFixed(3) + '" role="img" aria-label="第 ' + p.index + " 頁，共 " + p.total + ' 頁，' + esc(RING_NAME[state.step]) + '陪你">' +
      '<span class="g-ring-face"></span><span class="g-ring-n">' + p.index + " / " + p.total + "</span></div></div>";
  }

  function navButtons(state) {
    var error = state.stepError ? '<div class="banner bad" role="alert">' + esc(state.stepError) + "</div>" : "";
    if (state.step === STEPS.length) {
      return error + '<div class="g-nav"><button class="btn secondary" type="button" data-page="a">看完整報告</button></div>';
    }
    var last = state.q >= pageIds(state, state.step).length - 1;
    var label = last ? "下一步：" + esc(STEPS[state.step].title) : "繼續";
    return error + '<div class="g-nav"><button class="btn g-go" type="button" data-g-action="next">' + label + "</button></div>";
  }

  function question(title, note) {
    return '<h2 class="g-q">' + title + "</h2>" + (note ? '<p class="g-q-note">' + note + "</p>" : "");
  }

  // 可以直接點的大選項：點了就填入這一欄並往下一頁。
  function optionCard(state, field, value, title, sub) {
    var on = String(state.profile[field]) === String(value);
    return '<button type="button" class="g-option' + (on ? " on" : "") + '" data-g-action="pick" data-g-set="' + field + '" data-g-value="' + esc(value) + '" aria-pressed="' + on + '">' +
      '<span class="g-option-t">' + title + "</span>" + (sub ? '<span class="g-option-s">' + sub + "</span>" : "") + "</button>";
  }

  // 匯率快照（與 C 頁、D 頁共用同一份清單）：選了就把匯率換成快照值；自己改匯率就解除。
  function fxSnapshotHtml(state) {
    var current = state.profile.fxSnapshotId || "";
    var options = ['<option value=""' + (current ? "" : " selected") + ">自己填（不鎖快照）</option>"].concat(
      Object.keys(C.FX_SNAPSHOTS).map(function (id) {
        var snap = C.fxSnapshot(id, "GBP");
        var label = snap.live ? "今天・" + snap.asOf.slice(0, 10) + "・" + snap.rate + "（市場中間價）" : id + "・" + snap.asOf.slice(0, 10) + "・" + snap.rate;
        return '<option value="' + esc(id) + '"' + (current === id ? " selected" : "") + ">" + esc(label) + "</option>";
      })
    ).join("");
    var chosen = current ? C.fxSnapshot(current, "GBP") : null;
    var note = chosen && chosen.live
      ? "用的是 " + esc(chosen.provider || "公開匯率") + " 在 " + esc(chosen.asOf.slice(0, 16).replace("T", " ")) + " UTC 的市場中間價，銀行實際換匯通常會貴一點"
      : "選了就鎖定同一份匯率，成本、金融工具和報告都用同一份；示意快照不是當天牌價";
    return '<div class="field"><label for="g-fxSnapshotId">匯率快照 <span class="tag assumption">參考價</span></label>' +
      '<select id="g-fxSnapshotId" data-g-field="fxSnapshotId" data-g-rerender="1">' + options + "</select>" +
      '<div class="src">' + note + "</div></div>";
  }

  function fieldHtml(state, f) {
    if (f.id === "fxRate") return fieldInputHtml(state, f) + fxSnapshotHtml(state);
    return fieldInputHtml(state, f);
  }

  // opts.label 換顯示名稱（錯誤訊息仍用 FIELDS 的正式名稱）；opts.prefix 在框內左邊放單位；opts.big 是題目頁的大輸入框。
  function fieldInputHtml(state, f, opts) {
    opts = opts || {};
    var error = state.errors[f.id];
    var input = '<input id="g-' + f.id + '" type="number" inputmode="decimal" step="any" data-g-field="' + f.id + '" value="' + esc(state.profile[f.id]) + '"' +
      (f.placeholder ? ' placeholder="' + esc(f.placeholder) + '"' : "") + (error ? ' aria-invalid="true"' : "") + " />";
    if (opts.prefix) input = '<div class="g-affix"><span aria-hidden="true">' + esc(opts.prefix) + "</span>" + input + "</div>";
    return '<div class="field' + (opts.big ? " g-big" : "") + '"><label for="g-' + f.id + '">' + esc(opts.label || f.label) +
      (f.tag ? ' <span class="tag ' + (f.tagClass || "assumption") + '">' + esc(f.tag) + "</span>" : "") + "</label>" + input +
      (error ? '<div class="g-error" role="alert">' + esc(error) + "</div>" : "") +
      (f.hint && opts.hint !== false ? '<div class="src">' + esc(f.hint) + "</div>" : "") + "</div>";
  }

  // 可以收合的區塊：打開或收起記在 state.open，重畫後維持原樣；force 為 true 時一定打開（例如裡面有欄位要修正）。
  function collapsible(state, key, title, note, body, force) {
    var open = force || !!state.open[key];
    return '<details class="g-more" data-g-open="' + esc(key) + '"' + (open ? " open" : "") + "><summary>" + esc(title) +
      (note ? "<small>" + esc(note) + "</small>" : "") + '</summary><div class="g-more-body">' + body + "</div></details>";
  }

  function awardOpen(state) {
    return state.awardChoice === "yes" || !isBlank(state.profile.awardedTwd) || !isBlank(state.profile.otherScholarshipTwd);
  }

  function shown(value, unit) {
    if (isBlank(value)) return '<span class="muted">還沒填</span>';
    var n = numOrNull(value);
    if (n === null) return esc(value);
    return unit === "TWD" ? money(n) : esc(n.toLocaleString("en-US")) + (unit ? " " + unit : "");
  }

  function reviewRow(state, label, value, page, fields) {
    var errors = fields.map(function (id) { return state.errors[id]; }).filter(Boolean);
    return '<div class="g-row' + (errors.length ? " bad" : "") + '"><div class="g-row-main"><span>' + label + "</span><strong>" + value + "</strong>" +
      errors.map(function (e) { return '<div class="g-error">' + esc(e) + "</div>"; }).join("") + "</div>" +
      '<button type="button" class="btn quiet" data-g-action="page" data-g-page="' + page + '">修改</button></div>';
  }

  function step1Pages(state) {
    var p = state.profile;
    var demoOffer = state.demo ? "" :
      '<div class="g-demo-offer"><span class="fine">不知道怎麼填？</span><button class="btn quiet" type="button" data-g-action="demo">先看一個示範</button></div>';
    var intake = question("你打算哪一年入學？", "本站收錄的是 2027 年 9 月入學的學費；選別的年份，學費會改標成假設") +
      '<div class="g-options">' +
      optionCard(state, "intakeYear", "2027", "2027 年 9 月", "本站有這一年的公告學費") +
      optionCard(state, "intakeYear", "2028", "2028 年 9 月", "學費先用 2027 年的數字，標成假設") + "</div>" +
      fieldInputHtml(state, fieldById("intakeYear"), { label: "其他年份", hint: false }) + demoOffer;
    var length = question("課程有多長？", "用來估簽證醫療附加費 IHS，實際月數以學校發的 CAS 為準") +
      '<div class="g-options">' +
      optionCard(state, "courseMonths", "12", "12 個月", "英國碩士多半是一年制") +
      optionCard(state, "courseMonths", "24", "24 個月", "兩年制，或含一年實習") + "</div>" +
      fieldInputHtml(state, fieldById("courseMonths"), { label: "其他月數", hint: false });
    var funds = question("你和家裡準備了多少錢？", "用台幣填，沒有就填 0") +
      fieldInputHtml(state, fieldById("savings"), { label: "你自己準備的", prefix: "NT$", big: true }) +
      fieldInputHtml(state, fieldById("family"), { label: "家裡會支援的", prefix: "NT$", big: true });
    var yes = awardOpen(state);
    var award = question("有已經核定的獎學金嗎？", "還在申請中的先不算；學校的學費減免，等一下選學校時再勾") +
      '<div class="g-options">' +
      '<button type="button" class="g-option' + (state.awardChoice === "no" && !yes ? " on" : "") + '" data-g-action="award" data-g-value="no" aria-pressed="' + (state.awardChoice === "no" && !yes) + '">' +
      '<span class="g-option-t">還沒有</span><span class="g-option-s">之後拿到再回來改</span></button>' +
      '<button type="button" class="g-option' + (yes ? " on" : "") + '" data-g-action="award" data-g-value="yes" aria-pressed="' + yes + '">' +
      '<span class="g-option-t">有，已經核定</span><span class="g-option-s">填核定或已經入帳的金額</span></button></div>' +
      '<div class="g-reveal' + (yes ? "" : " is-closed") + '">' +
      fieldInputHtml(state, fieldById("awardedTwd"), { label: "已核定的獎學金", prefix: "NT$", big: true }) +
      fieldInputHtml(state, fieldById("otherScholarshipTwd"), { label: "其他已經入帳的獎學金", prefix: "NT$", big: true }) + "</div>";
    var repay = question("如果要借錢，每個月最多能還多少？", "結果會拿估算的月付跟這個數字比") +
      '<div class="g-options g-options-3">' +
      optionCard(state, "monthlyCap", "10000", "NT$10,000", "") +
      optionCard(state, "monthlyCap", "15000", "NT$15,000", "") +
      optionCard(state, "monthlyCap", "20000", "NT$20,000", "") + "</div>" +
      fieldInputHtml(state, fieldById("monthlyCap"), { label: "其他金額", prefix: "NT$", hint: false });

    var advancedFields = FIELDS.filter(function (f) { return f.group === ADVANCED.id; });
    var advancedError = advancedFields.some(function (f) { return state.errors[f.id]; });
    var awardText = isBlank(p.awardedTwd) && isBlank(p.otherScholarshipTwd) ? "沒有"
      : [isBlank(p.awardedTwd) ? "" : "已核定 " + shown(p.awardedTwd, "TWD"), isBlank(p.otherScholarshipTwd) ? "" : "已入帳 " + shown(p.otherScholarshipTwd, "TWD")].filter(Boolean).join("，");
    var review = question("確認一下你的資料", "數字只留在你的瀏覽器裡，不會送出") +
      '<div class="g-review">' +
      reviewRow(state, "入學", isBlank(p.intakeYear) ? shown("") : esc(p.intakeYear) + " 年入學・" + shown(p.courseMonths, "個月"), 0, ["intakeYear", "courseMonths"]) +
      reviewRow(state, "自己準備的", shown(p.savings, "TWD"), 2, ["savings"]) +
      reviewRow(state, "家裡會支援的", shown(p.family, "TWD"), 2, ["family"]) +
      reviewRow(state, "獎學金", awardText, 3, ["awardedTwd", "otherScholarshipTwd"]) +
      reviewRow(state, "每月最多還", shown(p.monthlyCap, "TWD"), 4, ["monthlyCap"]) + "</div>" +
      collapsible(state, "advanced", ADVANCED.title, ADVANCED.note, '<div class="g-fields">' + advancedFields.map(function (f) { return fieldHtml(state, f); }).join("") + "</div>", advancedError) +
      consentHtml(state);
    return [intake, length, funds, award, repay, review];
  }

  function pendingStatus(entry) {
    var a = entry.applied;
    if (a.flag === "none") {
      return '<span class="tag ok">目前生效：無此費用</span><span class="tag self">' + SELF_REPORTED + "</span>" +
        '<div class="src">來源：' + link(sourceUrlOf(a.source), a.source) + "</div>";
    }
    if (a.flag === "extra") {
      return '<span class="tag ok">目前生效：另計 ' + money(a.amount, "GBP") + '</span><span class="tag self">' + SELF_REPORTED + "</span>" +
        '<div class="src">來源：' + link(sourceUrlOf(a.source), a.source) + "</div>";
    }
    return '<span class="tag pending">目前生效：待確認</span><div class="src">金額還不知道，不會當成 0；沒處理之前，結果的總成本會顯示「' + NOT_FINAL + "」</div>";
  }

  function pendingPage(state, programme) {
    var key = programme.key;
    var entry = pendingEntry(state, key);
    var ins = programme.insurance || {};
    var src = ins.source || {};
    function radio(value, title, sub) {
      return '<label class="g-option g-radio' + (entry.choice === value ? " on" : "") + '"><input type="radio" name="g-choice-' + esc(key) + '" data-g-choice="' + value + '" data-g-key="' + esc(key) + '"' +
        (entry.choice === value ? " checked" : "") + ' /><span class="g-option-t">' + title + '</span><span class="g-option-s">' + sub + "</span></label>";
    }
    var inputs = "";
    if (entry.choice === "amount") {
      inputs += '<div class="field g-big"><label for="g-amt-' + esc(key) + '">學校告知的金額</label><div class="g-affix"><span aria-hidden="true">£</span>' +
        '<input id="g-amt-' + esc(key) + '" type="number" inputmode="decimal" step="any" min="0" data-g-pending-field="amount" data-g-key="' + esc(key) + '" value="' + esc(entry.amount) + '" /></div></div>';
    }
    if (entry.choice !== "pending") {
      inputs += '<div class="field"><label for="g-src-' + esc(key) + '">來源（必填）：學校網址，或是誰、哪一天、用什麼方式回覆你的</label>' +
        '<textarea id="g-src-' + esc(key) + '" rows="2" data-g-pending-field="source" data-g-key="' + esc(key) + '" placeholder="例如 https://…　或　2026-11-20 學校 Admissions 回信，寫明本學程沒有強制保險">' + esc(entry.source) + "</textarea>" +
        '<div class="src">沒有來源就不能改，這一筆會維持待確認；你填的來源在結果裡會標成「' + SELF_REPORTED + "」</div></div>";
    }
    return '<h2 class="g-q">' + esc(programme.school_name_zh) + "　校方強制保險</h2>" +
      '<p class="g-q-note">學校有要求另外買保險嗎？這是待確認項目，本站還沒查到金額，所以不會當成 0</p>' +
      '<div class="g-status">' + pendingStatus(entry) + "</div>" +
      '<div class="g-options" role="radiogroup" aria-label="' + esc(programme.school_name_zh) + '校方強制保險的處理方式">' +
      radio("none", "(a) 學校確認不用付", "要附上學校網址或回信") +
      radio("amount", "(b) 學校給了金額", "填金額，也要附來源") +
      radio("pending", "(c) 還沒問到，先空著", "不會當成 0，結果會標尚未確定") + "</div>" +
      inputs +
      (entry.error ? '<div class="banner bad" role="alert">' + esc(entry.error) + "</div>" : "") +
      (entry.choice === "pending" ? "" :
        '<div class="row-actions"><button class="btn secondary" type="button" data-g-action="apply-pending" data-g-key="' + esc(key) + '">套用</button></div>') +
      '<p class="src">本站查到的：' + esc(src.note || "還沒有查到金額") + " " + link(src.url, src.label || "來源") + "</p>";
  }

  function step2Pages(state) {
    var year = numOrNull(state.profile.intakeYear);
    const all = B.list(),
      a = state.academic || {};
    const labels = {
      "data science": "資料科學",
      "artificial intelligence": "人工智慧",
      "business analytics": "商業分析",
      "computer science": "資訊科學",
      statistics: "統計",
    };
    const filter = (id, label, choices) =>
      '<label class="field">' +
      label +
      '<select data-academic="' +
      id +
      '"><option value="">' +
      (id === "scale" ? "請選擇" : "全部") +
      "</option>" +
      Object.entries(choices)
        .map(
          ([k, v]) =>
            '<option value="' + esc(k) + '"' + (a[id] === k ? " selected" : "") + ">" + esc(v) + "</option>"
        )
        .join("") +
      "</select></label>";
    const input = (id, label, extra) =>
      '<label class="field">' +
      label +
      '<input data-academic="' +
      id +
      '" ' +
      extra +
      ' value="' +
      esc(a[id] || "") +
      '"></label>';
    const ranks = Object.fromEntries(all.map((p) => [p.key, B.classify(p, a)]));
    const levels = ["保底", "適中", "夢幻", "待確認", "未達門檻", "不在校方受理名單"];
    const ranked = Object.values(ranks).some(Boolean);
    const matches = all.filter(
      (p) =>
        state.selected.includes(p.key) ||
        ((!a.field || p.fields?.includes(a.field)) &&
          (!a.school || p.school_id === a.school) &&
          (!ranked || !a.tier || ranks[p.key].startsWith(a.tier)))
    );
    const filters =
      all.length > 2
        ? '<div class="g-catalog">' +
          "<p>收錄 " +
          new Set(all.map((p) => p.school_id)).size +
          " 校、" +
          all.length +
          " 個學程。可填學校和平均成績看落點。</p>" +
          input("university", "台灣就讀學校", "placeholder=例如政大") +
          input("grade", "百分制平均", "type=number min=0 max=100 step=any") +
          filter("scale", "GPA 滿分制度", { "4.0": "4.0", 4.3: "4.3" }) +
          input("gpa", "GPA（可另填）", "type=number min=0 max=4.3 step=any") +
          filter("school", "英國學校", Object.fromEntries(all.map((p) => [p.school_id, p.school_name_zh]))) +
          filter("field", "方向", labels) +
          (ranked ? filter("tier", "成績落點", Object.fromEntries(levels.map((x) => [x, x]))) : "") +
          '<button type="button" class="btn secondary" data-g-action="classify">查看落點</button>' +
          '<p class="src">僅比對成績，不保證錄取。另須確認本科背景和英文條件。顯示 ' +
          matches.length +
          " 個，含已選的 " +
          state.selected.length +
          " 個。</p></div>"
        : '<p class="src">完整選校資料尚未載入，先提供兩個範例。若無法載入，請連網後重新整理。</p>';
    var cards = matches.map(function (p) {
      var on = state.selected.indexOf(p.key) !== -1;
      var mismatch = year !== null && intakeYearOf(p) !== year
        ? '<p class="src g-note">你填的入學年是 ' + esc(year) + "，這裡是 " + esc(p.intake) + " 入學的公告價；選了以後學費與訂金會標成假設</p>"
        : "";
      var awards = (p.scholarships || []).map(function (item) {
        var checked = !!(state.awards[p.key] && state.awards[p.key][item.id]);
        return '<label class="g-choice"><input type="checkbox" data-g-award="' + esc(item.id) + '" data-g-key="' + esc(p.key) + '"' + (checked ? " checked" : "") + " /> <span>我已獲核定 " +
          esc(item.name) + "，" + money(item.amount_gbp, "GBP") + " " + esc(item.type) + "，只扣一次</span></label>" +
          '<div class="src">沒勾就當還沒核定，不算進資金　' + link(item.source.url, "獎學金來源") + "</div>";
      }).join("");
      var funding = p.funding_reference;
      var more = '<p class="src">學費來源：' + link(p.tuition.source.url, p.tuition.source.label) + "，查閱 " + esc(p.tuition.source.consulted) + "<br>訂金來源：" +
        link(p.deposit.source.url, p.deposit.source.label) + "，查閱 " + esc(p.deposit.source.consulted) + "</p>";
      if (funding) {
        more += '<p class="src">' + esc(B.fundingReferenceText(funding)) + " " + link(funding.source.url, funding.source.label) + " · " + link(funding.eligibility_url, "申請資格") + "</p>";
      }
      return '<article class="g-school' + (on ? " selected" : "") + '">' +
        '<label class="g-school-pick"><input type="checkbox" data-g-programme="' + esc(p.key) + '"' + (on ? " checked" : "") + (p.tuition.amount==null?" disabled":"") + " />" +
        '<span class="g-school-name">' + esc(p.school_name_zh) + (ranks[p.key]?" · "+esc(ranks[p.key]):"") + "</span>" +
        '<span class="g-school-prog">' + esc(p.program_name_zh) + "・" + esc(p.program_name) + "・" + esc(p.intake) + " 入學</span>" +
        '<span class="g-school-nums"><span><small>學費 ' + esc(p.tuition.year) + "</small>" + (p.tuition.amount==null?"待確認，暫不能試算":money(p.tuition.amount, "GBP")) + "</span>" +
        "<span><small>訂金</small>" + (p.deposit.amount==null?"待確認":money(p.deposit.amount, "GBP")+"（抵學費）") + "</span>" +
        '<span><small>校方強制保險</small><span class="unknown">待確認</span></span></span></label>' +
        mismatch + awards + collapsible(state, "src-" + p.key, "資料來源", "", more) + "</article>";
    }).join("");
    var pick = question("想看哪幾間學校？", "可複選學程比較預算，未公布的訂金須另向學校確認") +
      filters + '<div class="g-schools">' + cards + "</div>";
    var chosen = B.list().filter(function (p) { return state.selected.indexOf(p.key) !== -1; });
    return [pick].concat(chosen.map(function (p) { return pendingPage(state, p); }));
  }

  function lineTag(line, view) {
    if (view.blocked) return '<span class="tag bad">不顯示</span>';
    if (line.inclusion === "pending") return '<span class="tag pending">待確認</span>';
    if (view.selfReported) return '<span class="tag self">' + SELF_REPORTED + "</span>";
    if (line.inclusion === "included") return '<span class="tag">已含</span>';
    if (line.assumption) return '<span class="tag assumption">假設</span>';
    if (line.sourceUrl) return '<span class="tag sourced">有來源</span>';
    return '<span class="tag pending">待確認</span>';
  }

  function sourceLine(line, view) {
    if (view.selfReported) return '<div class="src">' + SELF_REPORTED + "：" + link(line.sourceUrl, line.source) + "</div>";
    if (line.sourceUrl) return '<div class="src">' + link(line.sourceUrl, line.source || line.sourceUrl) + "</div>";
    return "";
  }

  function feeTable(plan) {
    var rows = plan.lines.map(function (line) {
      var view = E.presentLine(line);
      var amount = view.blocked ? "不顯示" : line.amount === null ? "未知" : money(line.amount, line.currency === "GBP" ? "GBP" : "TWD");
      var counted = view.blocked || line.contributeTwd === null ? "不計入" : money(line.contributeTwd);
      if (!view.blocked && line.inclusion === "included") counted = "已含，不另加";
      if (!view.blocked && line.inclusion === "none" && line.known) counted = "無此費用";
      return "<tr><td>" + esc(line.name) + "<br>" + lineTag(line, view) + (view.blocked ? '<div class="src">' + esc(view.reason) + "</div>" : "") +
        sourceLine(line, view) + '</td><td class="num">' + amount + '</td><td class="num">' + counted + "</td></tr>";
    }).join("");
    return '<div class="g-scroll"><table><thead><tr><th>項目</th><th class="num">金額</th><th class="num">計入成本（未含預備金）</th></tr></thead><tbody>' + rows + "</tbody></table></div>";
  }

  function capNote(payment, cap) {
    if (payment === null || payment === undefined || cap === null) return "";
    return payment > cap
      ? '<div class="src"><span class="tag bad">超過月付上限</span></div>'
      : '<div class="src"><span class="tag ok">在月付上限內</span></div>';
  }

  function scenarioTable(model) {
    var sim = model.sim;
    if (!sim.ok) return '<div class="banner bad" role="alert">' + esc(sim.error) + "</div>";
    function cell(value, delta, isBase) {
      if (value === null) return '<td class="num">' + NOT_FINAL + "</td>";
      return '<td class="num">' + money(value) + (isBase ? "" : '<div class="src">' + esc(signed(delta)) + "</div>") + "</td>";
    }
    var rows = sim.scenarios.map(function (item) {
      var isBase = item.id === "baseline";
      var pay = item.monthlyPayment === null
        ? '<td class="num">' + NOT_FINAL + "</td>"
        : '<td class="num">' + money(item.monthlyPayment) + (isBase ? "" : '<div class="src">' + esc(signed(item.delta.monthlyPayment)) + "</div>") + capNote(item.monthlyPayment, model.monthlyCap) + "</td>";
      return "<tr><td>" + esc(item.label) + '<div class="src">匯率 ' + esc(item.fxRate) + (item.scholarshipLost ? " · 已核定獎學金不計入" : "") + "</div></td>" +
        (sim.confirmed ? cell(item.finalTotal, item.delta.finalTotal, isBase) : cell(item.knownSubtotal, item.delta.knownSubtotal, isBase)) +
        cell(item.available, item.delta.available, isBase) +
        cell(item.confirmedGap, item.delta.confirmedGap, isBase) +
        cell(item.loanAmount, item.delta.loanAmount, isBase) + pay + "</tr>";
    }).join("");
    var status = sim.confirmed
      ? '<p class="fine">每格第二行是與基準的差額。這是演練，不是預測。</p>'
      : '<div class="banner"><span class="tag pending">' + NOT_FINAL + "</span> " + esc(sim.unconfirmedReason) + "下表的已知小計不是總成本。</div>";
    return status + '<div class="g-scroll"><table><thead><tr><th>情境</th><th class="num">' + (sim.confirmed ? "總成本" : "已知小計（不是總成本）") +
      '</th><th class="num">可用資金</th><th class="num">資金缺口</th><th class="num">建議貸款</th><th class="num">每月還款</th></tr></thead><tbody>' + rows + "</tbody></table></div>" +
      '<p class="fine">' + esc(sim.scholarshipNote) + "</p>";
  }

  function missingList(model) {
    var items = missingItems(model);
    if (!items.length) return "";
    return '<ul class="list">' + items.map(function (item) {
      return "<li><b>" + esc(item.name) + "</b>：" + esc(item.why) + '<div class="src">怎麼補：' + esc(item.how) + "</div></li>";
    }).join("") + "</ul>";
  }

  /**
   * 結果分三種：
   * - final：必要費用都已核、E 通過，A.summarize 放行確定值。
   * - estimate：E 通過，但必要費用裡有學生自報（A 的 blocked_by_self_report）。照 C 頁的做法顯示「依學生自報的估算」，
   *   數字取自同一份 plan，確定值那一列仍是「尚未確定」。
   * - missing：還有待確認的必要費用，只給已知小計和怎麼補。
   */
  function resultKind(model) {
    var s = model.summary;
    if (s.complete) return "final";
    var conditional = !!s.blocked_by_self_report && model.scenario && model.scenario.complete === true &&
      model.review && model.review.verdict === "PASS" && model.plan.finalTotal !== null && model.plan.finalTotal !== undefined;
    return conditional ? "estimate" : "missing";
  }

  function finalRow(s) {
    return '<div class="kpis g-final">' +
      '<div class="kpi alt"><span>總成本</span><strong>' + finalOr(s.final_total_twd) + "</strong></div>" +
      '<div class="kpi alt"><span>資金缺口</span><strong>' + finalOr(s.confirmed_gap_twd) + "</strong></div>" +
      '<div class="kpi alt"><span>建議貸款</span><strong>' + finalOr(s.loan_amount_twd) + "</strong></div>" +
      '<div class="kpi alt"><span>每月還款</span><strong>' + finalOr(s.monthly_payment_twd) + "</strong></div></div>";
  }

  function loanText(model, monthly) {
    var plan = model.plan;
    return "以教育部留學貸款（碩士）試算，缺口向上取整到萬元，最多貸 " + money(plan.loanCap) +
      "；寬限期 " + esc(plan.graceMonths) + " 個月每月自付利息約 " + money(plan.graceInterestStudentMonthly) +
      "，之後 " + esc(model.values.termMonths) + " 期每月還 " + money(monthly) + "，年利率 " + esc(model.values.ratePct) + "%";
  }

  function answerBlock(model, kind) {
    var s = model.summary;
    var plan = model.plan;
    if (kind === "final") {
      var noLoan = s.loan_amount_twd === 0;
      return '<div class="g-answer final"><div class="g-answer-label">總成本 <span class="tag ok">確定</span></div>' +
        '<strong class="g-answer-total">' + money(s.final_total_twd) + "</strong>" +
        '<div class="g-answer-grid">' +
        "<div><span>還缺多少錢</span><strong>" + money(s.confirmed_gap_twd) + "</strong></div>" +
        "<div><span>建議貸款</span><strong>" + money(s.loan_amount_twd) + "</strong></div>" +
        "<div><span>每月還款</span><strong>" + money(s.monthly_payment_twd) + "</strong>" + capNote(s.monthly_payment_twd, model.monthlyCap) + "</div></div>" +
        '<p class="g-answer-note">' + (noLoan ? "可用資金已經蓋過總成本，這組假設下不需要貸款" : loanText(model, s.monthly_payment_twd)) +
        "；這是依你的假設算的，不是學校或銀行的報價，也不保證核貸</p></div>" +
        (s.loan_shortfall_twd > 0 ? '<div class="banner bad">缺口超過貸款額度上限，不足的 ' + money(s.loan_shortfall_twd) + " 要另外想辦法：提高自備款、家庭支援或改選學程</div>" : "");
    }
    if (kind === "estimate") {
      var names = model.selfReported.map(function (line) { return esc(line.name); }).join("、") || "部分必要費用";
      var estNoLoan = plan.loanAmount === 0;
      return '<div class="g-answer"><div class="g-answer-label">預估總成本 <span class="tag self">估算</span></div>' +
        '<strong class="g-answer-total">' + money(plan.finalTotal) + "</strong>" +
        '<div class="g-answer-grid">' +
        "<div><span>還缺多少錢</span><strong>" + money(plan.confirmedGap) + "</strong></div>" +
        "<div><span>建議貸款</span><strong>" + money(plan.loanAmount) + "</strong></div>" +
        // 估算值還沒放行，不拿來判斷付不付得起（和 A 的規則一致），所以這裡不比月付上限。
        "<div><span>每月還款</span><strong>" + money(plan.monthlyPayment) + "</strong></div></div>" +
        '<p class="g-answer-note"><span class="tag self">' + SELF_REPORTED + "</span>「" + names +
        "」是依你填的來源算的，本站沒有查證；拿到學校的書面確認後，這裡才會變成確定值。" +
        (estNoLoan ? "可用資金已經蓋過總成本，這組假設下不需要貸款" : loanText(model, plan.monthlyPayment)) + "</p></div>" +
        (plan.loanShortfall > 0 ? '<div class="banner bad">缺口超過貸款額度上限，不足的 ' + money(plan.loanShortfall) + " 要另外想辦法：提高自備款、家庭支援或改選學程</div>" : "") +
        '<p class="g-final-title">確定值：等學校確認後才會出現</p>' + finalRow(s);
    }
    return '<div class="banner" role="status"><div><b>還差一步才算得出總成本</b>　這些費用還不知道金額：' + missingList(model) +
      '<div class="row-actions"><button class="btn secondary" type="button" data-g-action="goto" data-g-step="2">回第 2 步補資料</button></div></div></div>' +
      finalRow(s) +
      '<p class="muted">目前算得出來的部分是 ' + money(s.known_subtotal_twd) + "，這是已知小計、含預備金，還沒算進待確認的費用，不是總成本</p>";
  }

  function resultCard(state, model) {
    var title = "<h3>" + schoolTitle(model.programme) + "</h3>";
    if (!model.ok) return '<article class="card g-result">' + title + '<div class="banner bad" role="alert">' + esc(model.error) + "</div></article>";
    var kind = resultKind(model);
    var warn = (model.funding && model.funding.warning) ? '<div class="banner">' + esc(model.funding.warning) + "</div>" : "";
    var mismatch = model.yearMismatch ? '<div class="banner">你填的入學年和這個學程收錄的 ' + esc(model.programme.intake) + " 不同，學費與訂金標成假設</div>" : "";
    var key = model.key;
    var shock = '<div class="field g-shock"><label for="g-fxShockPct-' + esc(key) + '">英鎊漲跌幅度（%）<span class="tag assumption">演練</span></label>' +
      '<input id="g-fxShockPct-' + esc(key) + '" type="number" inputmode="decimal" step="any" data-g-field="fxShockPct" data-g-rerender="1" value="' + esc(state.profile.fxShockPct) + '" />' +
      '<div class="src">改完按 Tab 或點別處就會重算；預設 10% 是演練用的假設，不是匯率預測</div></div>';
    return '<article class="card g-result">' + title + mismatch + warn + answerBlock(model, kind) +
      '<div data-language="'+esc(key)+'"></div>' +
      collapsible(state, "fees-" + key, "費用明細", model.plan.lines.length + " 項", feeTable(model.plan)) +
      collapsible(state, "sim-" + key, "如果英鎊漲跌、獎學金落空", "情境演練", shock + scenarioTable(model)) + "</article>";
  }

  function overview(models) {
    if (models.length < 2) return "";
    var rows = models.map(function (m) {
      if (!m.ok) return "<tr><td>" + schoolTitle(m.programme) + '</td><td colspan="5">' + esc(m.error) + "</td></tr>";
      var s = m.summary;
      var kind = resultKind(m);
      if (kind === "estimate") {
        return "<tr><td>" + schoolTitle(m.programme) + '</td><td data-label="狀態"><span class="tag self">估算</span></td><td class="num" data-label="總成本">' + money(m.plan.finalTotal) +
          '</td><td class="num" data-label="還缺多少">' + money(m.plan.confirmedGap) + '</td><td class="num" data-label="建議貸款">' + money(m.plan.loanAmount) + '</td><td class="num" data-label="每月還款">' + money(m.plan.monthlyPayment) + "</td></tr>";
      }
      return "<tr><td>" + schoolTitle(m.programme) + '</td><td data-label="狀態">' + (kind === "final" ? '<span class="tag ok">確定</span>' : '<span class="tag pending">' + NOT_FINAL + "</span>") +
        '</td><td class="num" data-label="總成本">' + finalOr(s.final_total_twd) + '</td><td class="num" data-label="還缺多少">' + finalOr(s.confirmed_gap_twd) +
        '</td><td class="num" data-label="建議貸款">' + finalOr(s.loan_amount_twd) + '</td><td class="num" data-label="每月還款">' + finalOr(s.monthly_payment_twd) + "</td></tr>";
    }).join("");
    return '<article class="card"><h3>' + (models.length===2?"兩所一起比":"學程比較") + '</h3><div class="g-scroll"><table class="g-compare"><thead><tr><th>學程</th><th>狀態</th><th class="num">總成本</th><th class="num">還缺多少</th><th class="num">建議貸款</th><th class="num">每月還款</th></tr></thead><tbody>' +
      rows + '</tbody></table></div><p class="fine">標「估算」的可以先看個大概，但不是確定值；「' + NOT_FINAL + "」的學程還缺資料，不能拿來比高低</p></article>";
  }

  function loanCheck(profile, models) {
    if (!models.some((m) => m.ok && m.plan.loanAmount > 0)) return "";
    function select(field, label, choices) {
      return (
        "<label>" +
        label +
        '<select data-g-field="' +
        field +
        '" data-g-rerender="1">' +
        choices
          .map(
            ([value, text]) =>
              '<option value="' +
              value +
              '"' +
              (profile[field] === value ? " selected" : "") +
              ">" +
              text +
              "</option>"
          )
          .join("") +
        "</select></label>"
      );
    }
    const terms = loanFor(undefined, profile);
    const result = !profile.incomeBand
      ? "尚未確認資格，先按無補助估算。"
      : !terms.eligible
        ? "依目前資料未符合收入條件，下列貸款只是假設，不能當作可用資金。"
        : "符合收入條件，寬限期利息" +
          (terms.subsidyShare === 1 ? "全額補助" : terms.subsidyShare ? "補助一半" : "自行負擔") +
          "，仍須銀行審核。";
    return (
      '<section class="departure"><h3>試算有貸款，先確認資格與利息補助</h3><p>教育部留學貸款通常限家庭年收入 200 萬以下。</p>' +
      select("incomeBand", "家庭年收入（新台幣，選填）", [
        ["", "暫不提供"],
        ["1140000", "114 萬以下"],
        ["1200000", "超過 114 萬至 120 萬"],
        ["2000000", "超過 120 萬至 200 萬"],
        ["2000001", "超過 200 萬"],
      ]) +
      (profile.incomeBand === "2000001"
        ? select("siblings", "本人與兄弟姊妹共兩人以上同時出國留學？", [
            ["", "否或待確認"],
            ["2", "是"],
          ])
        : "") +
      '<p role="status">' +
      result +
      '</p><a href="https://edu.law.moe.gov.tw/LawContent.aspx?id=FL028967" target="_blank" rel="noopener">核對教育部貸款辦法</a></section>'
    );
  }
  function renderStep3(state, models) {
    return (
      question("你的結果", "依你填的資料試算，不是學校或銀行的報價，也不保證核貸") +
      loanCheck(state.profile, models) +
      (
        overview(models) +
        models
          .map(function (m) {
            return resultCard(state, m);
          })
          .join("")
      ).replaceAll("建議貸款", loanFor(undefined, state.profile).eligible ? "建議貸款" : "假設貸款") +
      "<div data-departure></div>" +
      '<p class="fine g-section">想比較刷卡、外幣帳戶怎麼付學費比較省？ <button class="btn quiet" type="button" data-page="d" data-d-tab="cards">看付款與金融工具</button></p>'
    );
  }

  function reviewRows(model) {
    return model.plan.lines.map(function (line) {
      var view = E.presentLine(line);
      var verdict;
      var detail;
      if (view.blocked) {
        verdict = '<span class="tag bad">要補</span>';
        detail = esc(view.reason);
      } else if (line.inclusion === "pending" || (!line.known && line.inclusion !== "included")) {
        verdict = '<span class="tag pending">要補</span>';
        detail = "金額還不知道，不能當成 0，也不能說總額已經算完";
      } else {
        verdict = '<span class="tag ok">通過</span>';
        detail = view.selfReported ? '<span class="tag self">' + SELF_REPORTED + "</span>來源：" + link(line.sourceUrl, line.source)
          : line.inclusion === "included" ? "已含在學費，不重複算" + (line.assumption ? "，金額是假設" : "")
          : line.assumption ? '<span class="tag assumption">假設</span>有標明是假設，可以顯示'
          : '<span class="tag sourced">有來源</span>' + link(line.sourceUrl, line.source || "來源");
      }
      return "<tr><td>" + esc(line.name) + "</td><td>" + verdict + "</td><td>" + detail + "</td></tr>";
    }).join("");
  }

  function reviewCard(model) {
    var title = "<h3>" + schoolTitle(model.programme) + "</h3>";
    if (!model.ok) return '<article class="card g-result">' + title + '<div class="banner bad" role="alert">' + esc(model.error) + "</div></article>";
    var review = model.review;
    var s = model.summary;
    var pass = review.verdict === "PASS";
    var verdictText = VERDICT_TEXT[review.verdict] || review.verdict;
    var headNote = pass
      ? "每一筆必要費用都有金額，假設也都標明了"
      : review.verdict === "轉真人" ? "有假設或判斷要由人來選定，先不要當成檢查通過" : "還有費用不知道金額或缺來源，不能說總額已經算完";
    var head = '<div class="banner' + (pass ? " ok" : review.verdict === "轉真人" ? " bad" : "") + '"><div>來源檢查：<b>' + esc(verdictText) + "</b>　" + headNote +
      (review.self_reported.length ? "；其中 " + review.self_reported.length + " 項來源是" + SELF_REPORTED : "") + "</div></div>";
    var missing = pass ? "" : "<h4>還缺什麼</h4>" + missingList(model) +
      '<div class="row-actions"><button class="btn secondary" type="button" data-g-action="goto" data-g-step="2">回第 2 步補資料</button></div>';
    var rejected = (model.published.rejected || []).map(function (item) {
      return '<div class="banner bad">「' + esc(item.name) + "」格式檢查沒通過：" + esc(item.reason) + "</div>";
    }).join("");
    return '<article class="card g-result">' + title + head + rejected + missing +
      '<div class="g-scroll"><table><thead><tr><th>項目</th><th>結果</th><th>說明</th></tr></thead><tbody>' + reviewRows(model) +
      "<tr><td>本站資料目錄</td><td>" + (review.catalog_ok ? '<span class="tag ok">通過</span>' : '<span class="tag bad">要補</span>') + "</td><td>" +
      (review.catalog_ok ? "查過的數字都有來源，待確認的沒有偷填金額" : "目錄有問題，請看「數字來源」頁") + "</td></tr>" +
      "</tbody></table></div>" +
      '<p class="g-final-title">確定值</p>' + finalRow(s) + "</article>";
  }

  function renderStep4(state, models) {
    return question("這些數字從哪裡來？", "每一筆費用都要有來源或標明是假設，不知道的不會當成 0；這裡列出哪些數字可以放心、哪些還要補") +
      models.map(reviewCard).join("") +
      '<p class="fine">來源檢查通過，只代表每個數字都有來源或標示，不等於正式 Demo 放行，目前仍是尚未放行，也不是錄取、簽證或貸款的承諾；標「' +
      SELF_REPORTED + "」的項目，請自己留好原始文件</p>";
  }

  function renderHtml(state, results) {
    var ids = pageIds(state, state.step);
    state.q = Math.max(0, Math.min(ids.length - 1, state.q || 0));
    var pages;
    if (state.step === 1) pages = step1Pages(state);
    else if (state.step === 2) pages = step2Pages(state);
    else {
      var models = results || state.selected.map(function (key) { return evaluate(state, key); });
      pages = [state.step === 3 ? renderStep3(state, models) : renderStep4(state, models)];
    }
    var body = pages.map(function (html, i) {
      return '<section class="g-page" data-g-page="' + ids[i] + '"' + (i === state.q ? "" : " hidden") + ">" + html + "</section>";
    }).join("");
    return '<div class="g-flow g-at-' + state.step + '" data-g-q="' + state.q + '">' + topBar(state) + demoBanner(state) +
      '<div class="g-body">' + body + navButtons(state) + "</div></div>";
  }

  // ---------- 操作 ----------

  /** 檢查目前這一大步能不能往下走（整步一起驗證）。擋下時把原因寫進 state，並停在看得到錯誤的那一頁。 */
  function leaveStep(state) {
    state.stepError = "";
    if (state.step === 1) {
      var checked = validateProfile(state.profile);
      state.errors = checked.errors;
      if (!checked.ok) {
        state.stepError = "有 " + Object.keys(checked.errors).length + " 個欄位要修正，改好才能到下一步。";
        state.q = STEP1_PAGES.length - 1;
        return false;
      }
      return true;
    }
    if (state.step === 2) {
      if (!state.selected.length) {
        state.stepError = "請至少選一個學程。";
        state.q = 0;
        return false;
      }
      var blocked = state.selected.filter(function (key) { return !applyPending(state, key).ok; });
      if (blocked.length) {
        state.stepError = "有待確認項目的選擇被擋下（見上方紅字）。補上來源，或改選 (c) 還沒問到，再按下一步。";
        state.q = 1 + state.selected.indexOf(blocked[0]);
        return false;
      }
      return true;
    }
    return true;
  }

  /** 跳到某一大步。往前跳要先通過中間每一步的檢查；往回跳時，第 1 步落在「確認一下」，第 2 步落在第一所學校的校保頁。 */
  function goTo(state, target) {
    target = Math.max(1, Math.min(STEPS.length, target));
    if (target === state.step) return true;
    if (target < state.step) {
      state.stepError = "";
      state.step = target;
      state.q = target === 1 ? STEP1_PAGES.length - 1 : target === 2 && state.selected.length ? 1 : 0;
      return true;
    }
    while (state.step < target) {
      if (!leaveStep(state)) return false;
      state.step += 1;
      state.q = 0;
    }
    return true;
  }

  /** 「繼續」：只檢查這一頁；這一大步的最後一頁才整步檢查並進到下一大步。 */
  function nextPage(state) {
    var ids = pageIds(state, state.step);
    state.stepError = "";
    if (state.q >= ids.length - 1) return goTo(state, state.step + 1);
    var id = ids[state.q];
    if (state.step === 1) {
      var fields = STEP1_PAGES[state.q].fields || [];
      var all = validateProfile(state.profile).errors;
      var errors = {};
      fields.forEach(function (f) { if (all[f]) errors[f] = all[f]; });
      state.errors = errors;
      if (Object.keys(errors).length) return false;
    } else if (state.step === 2) {
      if (id === "pick" && !state.selected.length) {
        state.stepError = "請至少選一個學程。";
        return false;
      }
      if (id.indexOf("ins-") === 0 && !applyPending(state, id.slice(4)).ok) {
        state.stepError = "有待確認項目的選擇被擋下（見上方紅字）。補上來源，或改選 (c) 還沒問到，再按下一步。";
        return false;
      }
    }
    state.q += 1;
    return true;
  }

  /** 「回上一頁」：同一大步裡往回一頁；已經是第一頁就回到上一大步的最後一頁。 */
  function prevPage(state) {
    state.stepError = "";
    state.errors = {};
    if (state.q > 0) {
      state.q -= 1;
      return true;
    }
    if (state.step === 1) return false;
    state.step -= 1;
    state.q = pageIds(state, state.step).length - 1;
    return true;
  }

  function mount(document) {
    var rootEl = document.getElementById("g-root");
    var state = createState();
    if (typeof window !== "undefined" && window.fetch && window.location?.protocol !== "file:") {
      B.loadCatalog()
        .then(() => {
          if (state.step === 2 && state.q === 0) render();
        })
        .catch(() => {
          /* 保留離線範例 */
        });
    }

    function render() {
      const results = state.step === 3 ? state.selected.map((key) => evaluate(state, key)) : null;
      const interactive = results && typeof window !== "undefined" && window.Departure;
      // 修改收入級距或匯率情境時，保留學生填的行前日期和語言班報價。
      const previous = new Map();
      if (interactive)
        rootEl.querySelectorAll("[data-language],[data-departure]").forEach((slot) => {
          previous.set(slot.dataset.language || "departure", Array.from(slot.children));
        });
      rootEl.innerHTML = renderHtml(state, results);
      if (!interactive) return;
      const intake = state.profile.intakeYear + "-09";
      rootEl
        .querySelector("[data-departure]")
        ?.append(...(previous.get("departure") || [window.Departure.planner(intake), window.Departure.bank()]));
      rootEl.querySelectorAll("[data-language]").forEach((slot) => {
        const key = slot.dataset.language;
        if (previous.has(key)) return slot.append(...previous.get(key));
        const m = results.find((x) => x.key === key);
        slot.append(
          window.Presession.panel({
            school: m.programme.school_id,
            intake,
            monthly: m.values.livingMonthly,
            fx: m.values.fxRate,
            total: m.plan.finalTotal,
            gap: m.plan.confirmedGap,
          })
        );
      });
    }

    function replaceState(next) {
      Object.keys(state).forEach(function (k) { delete state[k]; });
      Object.assign(state, next);
    }

    function attr(target, name) {
      return target && target.getAttribute ? target.getAttribute(name) : null;
    }

    // 打字時只更新資料，不重畫，免得輸入框失去焦點。
    function capture(target) {
      const academic = attr(target,"data-academic");
      if (academic) { state.academic[academic]=target.value; return true; }
      var field = attr(target, "data-g-field");
      if (field) {
        state.profile[field] = target.value;
        if (field === "fxRate" || field === "fxSnapshotId") state.fxTouched = true;
        if (field === "fxSnapshotId") {
          var snap = C.fxSnapshot(target.value, "GBP");
          if (snap) state.profile.fxRate = String(snap.rate);
        }
        if (field === "fxRate" && state.profile.fxSnapshotId) {
          var locked = C.fxSnapshot(state.profile.fxSnapshotId, "GBP");
          if (!locked || Number(target.value) !== locked.rate) state.profile.fxSnapshotId = "";
        }
        return true;
      }
      var pendingField = attr(target, "data-g-pending-field");
      var key = attr(target, "data-g-key");
      if (pendingField && key) {
        pendingEntry(state, key)[pendingField] = target.value;
        return true;
      }
      return false;
    }

    document.addEventListener("input", function (event) {
      capture(event.target);
    });

    // 收合區塊打開或收起時記下來，重畫後維持原樣（toggle 事件不會冒泡，所以在捕獲階段聽）。
    document.addEventListener("toggle", function (event) {
      var key = attr(event.target, "data-g-open");
      if (key) state.open[key] = !!event.target.open;
    }, true);

    document.addEventListener("change", function (event) {
      var target = event.target;
      if (capture(target)) {
        if (attr(target, "data-g-rerender") || (attr(target,"data-academic") && target.tagName==="SELECT")) render();
        return;
      }
      var key = attr(target, "data-g-key");
      var programme = attr(target, "data-g-programme");
      if (programme) {
        var at = state.selected.indexOf(programme);
        if (target.checked && at === -1) state.selected.push(programme);
        if (!target.checked && at !== -1) state.selected.splice(at, 1);
        // 保持 B 的列出順序，不因點選先後而變。
        var order = B.list().map(function (p) { return p.key; });
        state.selected.sort(function (a, b) { return order.indexOf(a) - order.indexOf(b); });
        state.stepError = "";
        render();
        return;
      }
      var choice = attr(target, "data-g-choice");
      if (choice && key) {
        var entry = pendingEntry(state, key);
        entry.choice = choice;
        entry.error = "";
        render();
        return;
      }
      if (attr(target, "data-g-consent")) {
        if (target.checked) grantConsent(state);
        else revokeConsent(state);
        render();
        return;
      }
      var award = attr(target, "data-g-award");
      if (award && key) {
        if (!state.awards[key]) state.awards[key] = {};
        state.awards[key][award] = !!target.checked;
        render();
      }
    });

    document.addEventListener("click", function (event) {
      var btn = event.target && event.target.closest ? event.target.closest("[data-g-action]") : null;
      if (!btn) return;
      var action = btn.getAttribute("data-g-action");
      var reminder = "";
      var moved;
      if (action === "classify") {render(); return;}
      if (action === "next") moved = nextPage(state);
      else if (action === "prev") moved = prevPage(state);
      else if (action === "goto") moved = goTo(state, Number(btn.getAttribute("data-g-step")));
      else if (action === "page") { state.q = Number(btn.getAttribute("data-g-page")) || 0; state.stepError = ""; }
      else if (action === "pick") {
        // 大選項：填入這一欄後直接往下一頁（這一頁的欄位照樣檢查）。
        state.profile[btn.getAttribute("data-g-set")] = btn.getAttribute("data-g-value");
        moved = nextPage(state);
      }
      else if (action === "award") {
        if (btn.getAttribute("data-g-value") === "no") {
          state.awardChoice = "no";
          state.profile.awardedTwd = "";
          state.profile.otherScholarshipTwd = "";
          moved = nextPage(state);
        } else {
          state.awardChoice = "yes";
        }
      }
      else if (action === "apply-pending") {
        applyPending(state, btn.getAttribute("data-g-key"));
      }
      else if (action === "demo") replaceState(demoState());
      else if (action === "reset") { replaceState(createState()); useLiveFx(); }
      else return;
      // 一次只問一題之後，擋下的原因都直接寫在這一頁上，小柴不再重複跳出同一句提醒，只把舊的提醒收起來。
      reminder = "";
      render();
      if (action !== "apply-pending" && typeof scrollTo === "function") scrollTo(0, 0);
      if (document.defaultView) {
        document.dispatchEvent(new document.defaultView.CustomEvent("buddy:validation", { detail: reminder }));
      }
    });

    // 即時匯率：網頁抓到今天的市場參考價後呼叫。使用者還沒自己改過匯率（也不是示範個案）才自動套用；
    // 不管有沒有套用都重畫，讓快照選單出現「今天」。
    var liveId = null;
    function useLiveFx() {
      var snap = liveId ? C.fxSnapshot(liveId, "GBP") : null;
      if (!snap || state.fxTouched || state.demo) return false;
      state.profile.fxSnapshotId = liveId;
      state.profile.fxRate = String(snap.rate);
      return true;
    }
    function applyLiveFx(id) {
      liveId = id;
      // 使用者正在引導流程裡打字：先不動，免得重畫搶走游標；下次重畫時選單就會有「今天」。
      var active = document.activeElement;
      if (active && rootEl.contains && rootEl.contains(active) && /^(INPUT|SELECT|TEXTAREA)$/.test(active.tagName || "")) return false;
      var applied = useLiveFx();
      render();
      return applied;
    }

    render();
    return { state: state, render: render, applyLiveFx: applyLiveFx };
  }

  return {
    STEPS: STEPS,
    FIELDS: FIELDS,
    SELF_REPORTED: SELF_REPORTED,
    NOT_FINAL: NOT_FINAL,
    DEMO_SOURCE: DEMO_SOURCE,
    createState: createState,
    validateProfile: validateProfile,
    loanFor: loanFor,
    applyPending: applyPending,
    insuranceFor: insuranceFor,
    evaluate: evaluate,
    missingItems: missingItems,
    demoState: demoState,
    grantConsent: grantConsent,
    revokeConsent: revokeConsent,
    CONSENT_DAYS: CONSENT_DAYS,
    goTo: goTo,
    renderHtml: renderHtml,
    mount: mount,
  };
});
