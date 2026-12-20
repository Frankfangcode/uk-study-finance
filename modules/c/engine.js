/**
 * 留學柴務長｜C 模組：總成本、資金缺口、貸款試算
 * 規則依協作表 G-01／C-atlas-t02／t03／m01／22a1／0956a 與先讀我 Demo（台灣學生赴英碩士）。
 * 可在瀏覽器與 Node 使用，不依賴 DOM。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CModule = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var SOURCES = {
    ihs: {
      label: "GOV.UK Immigration Health Surcharge",
      url: "https://www.gov.uk/healthcare-immigration-application/how-much-pay",
      note: "學生年費 £776；超過一年且 18 個月以內收一年加半年。查閱 2026-11-12，頁面擷取未顯示更新日。",
    },
    visaFee: {
      label: "GOV.UK Student visa",
      url: "https://www.gov.uk/student-visa",
      note: "境外申請學生簽證費 £558。查閱 2026-11-12。",
    },
    visaLength: {
      label: "Immigration Rules Appendix Student ST 25.2–25.3",
      url: "https://www.gov.uk/guidance/immigration-rules/immigration-rules-appendix-student",
      note: "12 個月以上課程：開課前最多 1 個月＋課程長度＋結束後 4 個月。查閱 2026-11-12。",
    },
    maintenance: {
      label: "GOV.UK Student visa: money",
      url: "https://www.gov.uk/student-visa/money",
      note: "倫敦 £1,570、其他地區 £1,203／月，最多算 9 個月。這是簽證財力門檻，不是實際生活預算，不可與自訂生活費重複加總。查閱 2026-12-20。",
    },
    glasgowTuition: {
      label: "University of Glasgow MSc Data Science & Artificial Intelligence",
      url: "https://www.gla.ac.uk/postgraduate/taught/data-science-artificial-intelligence/",
      note: "2027-28 國際／EU 學費 £34,815；同段訂金 £2,000。頁面未標發布日；查閱紀錄見 B-20261110-m4p2、A-20261110-h29a。",
    },
    glasgowDeposit: {
      label: "University of Glasgow postgraduate deposits",
      url: "https://www.gla.ac.uk/postgraduate/feesandfunding/deposits/",
      note: "訂金抵扣學費餘額（條款 7.4，見 B-20261106-h3c9）。退費條款目前見到 2026/27 版，2027/28 適用性待確認。",
    },
    edinburghTuition: {
      label: "University of Edinburgh MSc Data Science 2027/8 fees",
      url: "https://study.ed.ac.uk/programmes/postgraduate-taught-campus-fees?programme_code=PTMSCDATSC1F&year=2027",
      note: "Academic Session 2027/8，International / EU £47,680，不含額外費用。學費頁發布 2026-10-06；見 B-20261110-k7m2／m4p1。",
    },
    edinburghDeposit: {
      label: "University of Edinburgh programme page: deposit",
      url: "https://study.ed.ac.uk/programmes/postgraduate-taught/902-data-science",
      note: "訂金 £1,500，原文 contributes towards your tuition fees；入學年 2027。見 B-20261110-m4p1。",
    },
    glasgowPayment: {
      label: "Glasgow self-funded payment methods",
      url: "https://www.gla.ac.uk/myglasgow/students/payingyourfees/selffundedpaymentmethods/",
      note: "自 2025-03-01 起不接受學生直接銀行轉帳，導向 Convera；另有 MyCampus 卡付及有條件 Direct Debit。查閱 2026-11-10，見 D-20261110-d08h。",
    },
  };

  // 教育部留學貸款（碩士）。來源與 agent_c/params.py 相同，2026-12-09 查核。
  // 利率 = 郵政儲金一年期定期儲金機動利率（指標）＋加碼，機動計息；指標調整時只改 postFloatingRate。
  var MOE_LOAN = {
    id: "moe-study-abroad",
    name: "教育部留學貸款",
    postFloatingRate: 0.01685,
    postRateAsOf: "2024-03-27",
    markupGrace: 0.014,
    markupAfter: 0.0115,
    capByDegree: { master: 1200000, phd: 2400000 },
    firstYearCapByDegree: { master: 600000 },
    oneShotMaxMonths: 15,
    graceYearsByDegree: { master: 3, phd: 5 },
    termYearsByDegree: { master: 12, phd: 16 },
    familyIncomeCap: 2000000,
    // 寬限期利息補貼：家庭年收入 ≤ 114 萬全額、≤ 120 萬半額，其餘自付。
    subsidy: [{ maxIncome: 1140000, share: 1 }, { maxIncome: 1200000, share: 0.5 }],
    sourceUrl: "https://ws.moe.edu.tw/001/Upload/7/relfile/6629/91840/567e02e1-900e-4d7f-b783-1001a761dc87.pdf",
    sourceLabel: "教育部〈留學貸款常見問答〉第二十七題（112/9/28 修正）",
    postRateUrl: "https://www.cna.com.tw/postwrite/chi/366531",
    consulted: "2026-12-09",
  };
  function rate5(n) { return Math.round(n * 1e5) / 1e5; }
  MOE_LOAN.graceRate = rate5(MOE_LOAN.postFloatingRate + MOE_LOAN.markupGrace); // 3.085%
  MOE_LOAN.rate = rate5(MOE_LOAN.postFloatingRate + MOE_LOAN.markupAfter);       // 2.835%

  // 依學位給教育部留學貸款的預設條件：寬限期只繳息，之後本息平均攤還。
  function moeLoanTerms(degree, familyIncomeTwd, siblingsAbroad) {
    var d = degree === "phd" ? "phd" : "master";
    var graceYears = MOE_LOAN.graceYearsByDegree[d];
    var share = moeSubsidyShare(familyIncomeTwd);
    var income = asNum(familyIncomeTwd);
    return {
      product: MOE_LOAN.id,
      degree: d,
      productName: MOE_LOAN.name,
      annualRate: MOE_LOAN.rate,
      graceRate: MOE_LOAN.graceRate,
      graceMonths: graceYears * 12,
      termMonths: (MOE_LOAN.termYearsByDegree[d] - graceYears) * 12,
      capTwd: MOE_LOAN.capByDegree[d],
      subsidyShare: share,
      familyIncomeTwd: income,
      siblingsAbroad: asNum(siblingsAbroad) || 0,
      eligible: income === null || income <= MOE_LOAN.familyIncomeCap || (asNum(siblingsAbroad) || 0) >= 2,
    };
  }

  // 頁面與 agent 共用：以教育部條件為底，使用者有填的利率、期數蓋過預設；額度上限與補貼一律照教育部。
  function moeLoanInput(opts) {
    opts = opts || {};
    var terms = moeLoanTerms(opts.degree, opts.familyIncomeTwd, opts.siblingsAbroad);
    ["annualRate", "graceRate", "termMonths", "graceMonths"].forEach(function (key) {
      var v = asNum(opts[key]);
      if (v !== null) terms[key] = v;
    });
    return terms;
  }

  // 寬限期利息由教育部補貼的比例。家庭年收入沒填就當 0（保守估計，不假設有補貼）。
  function moeSubsidyShare(familyIncomeTwd) {
    var income = asNum(familyIncomeTwd);
    if (income === null) return 0;
    for (var i = 0; i < MOE_LOAN.subsidy.length; i++) {
      if (income <= MOE_LOAN.subsidy[i].maxIncome) return MOE_LOAN.subsidy[i].share;
    }
    return 0;
  }

  // 建議貸款不能超過額度上限；超過的部分要另外籌措，不默默吞掉。
  function capLoan(needed, capTwd) {
    var cap = asNum(capTwd);
    if (needed === null || needed === undefined) return null;
    if (cap === null || cap < 0) return needed;
    return Math.min(needed, cap);
  }

  // 一般信用貸款（他行）。2.598% 是央行公布的五大銀行消費性貸款平均利率，學生通常拿不到，
  // 所以只當「下限」：比較與排序一律用下限 +3 個百分點的保守值。來源與 agent_c/params.py 相同。
  var PERSONAL_LOAN = {
    id: "personal-unsecured",
    name: "一般信用貸款",
    providerType: "他行",
    rate: 0.02598,
    rateIsFloor: true,
    floorStressAdd: 0.03,
    capTwd: 1000000,
    graceMonths: 0,
    termMonths: 84,
    notes: [
      "利率 2.598% 是央行公布的五大銀行消費性貸款平均利率（2026 年 10 月），實際依個人信用條件核定，通常較高。",
      "無擔保債務總額以月收入 22 倍為上限（DBR 22 倍）；學生沒有收入時需要保證人。",
    ],
    sourceUrl: "https://www.cbc.gov.tw/tw/cp-302-194209-e9729-1.html",
    sourceLabel: "中央銀行〈115年10月五大銀行新承做放款平均利率〉",
    consulted: "2026-11-20",
  };

  // 還款負擔比燈號（月付 ÷ 出國後月收入）：≤20% 綠、≤30% 黃、其餘紅。
  var DSR_LIGHTS = [
    { maxPercent: 20, light: "green", label: "綠燈", advice: "負擔在正常範圍。" },
    { maxPercent: 30, light: "yellow", label: "黃燈", advice: "負擔偏重，建議降低缺口（提高自備款、改選生活費較低的城市）。" },
  ];
  var DSR_RED = { light: "red", label: "紅燈", advice: "負擔偏高，不建議當成優先方案；先降低缺口或拉長攤還期數。" };
  var DSR_UNKNOWN = { light: "unknown", label: "無法判斷", advice: "沒有出國後月收入，要改用保證人或家庭收入評估還款能力。" };

  function dsrLight(burdenPercent) {
    var p = asNum(burdenPercent);
    if (p === null) return { light: DSR_UNKNOWN.light, label: DSR_UNKNOWN.label, advice: DSR_UNKNOWN.advice, burdenPercent: null };
    for (var i = 0; i < DSR_LIGHTS.length; i++) {
      if (p <= DSR_LIGHTS[i].maxPercent) {
        return { light: DSR_LIGHTS[i].light, label: DSR_LIGHTS[i].label, advice: DSR_LIGHTS[i].advice, burdenPercent: p };
      }
    }
    return { light: DSR_RED.light, label: DSR_RED.label, advice: DSR_RED.advice, burdenPercent: p };
  }

  function burdenOf(payment, income) {
    var inc = asNum(income);
    if (payment === null || payment === undefined || inc === null || inc <= 0) return null;
    return round2((payment / inc) * 100);
  }

  // 寬限期只繳息，之後本息平均攤還。回傳月付與兩段總利息（未扣補貼）。
  function amortize(principal, annualRate, graceMonths, termMonths, graceRate) {
    var p = asNum(principal) || 0;
    var g = asNum(graceMonths) || 0;
    var gr = asNum(graceRate);
    if (gr === null) gr = asNum(annualRate) || 0;
    var graceMonthly = graceInterestMonthly(p, gr);
    var monthly = monthlyPayment(p, annualRate, termMonths);
    // 總利息用未四捨五入的月付算，避免捨入誤差乘上期數（與 agent_c amortize 相同）。
    var graceTotal = round2(p * (gr / 12) * g);
    var amortTotal = round2(rawMonthlyPayment(p, annualRate, termMonths) * termMonths - p);
    return {
      principal: p,
      graceMonthly: graceMonthly,
      monthly: monthly,
      graceMonths: g,
      termMonths: termMonths,
      graceInterestTotal: graceTotal,
      amortizeInterestTotal: amortTotal,
      totalInterest: round2(graceTotal + amortTotal),
    };
  }

  /**
   * 貸款方案比較（搬自 agent_c loan_match）：依資格篩選，依「學生實際負擔的總利息」由低到高排序。
   * 利率只有下限的方案用下限 +3 個百分點的保守值排序，避免拿不到的低利率排到前面。
   * 承辦身分（本行／他行）只標示，不影響排序。
   *
   * opts.amountTwd      要借的金額（通常是建議貸款或暫估貸款）
   * opts.moe            moeLoanInput 的結果（沿用頁面上的利率、期數、家庭年收入）
   * opts.courseMonths   學制月數（超過 15 個月時，教育部第一年最多撥 60 萬）
   * opts.incomeMonthly  出國後月收入（算負擔比燈號）
   * opts.siblingsAbroad 本人與兄弟姊妹同時出國人數（≥2 時不受家庭年收入限制）
   */
  function compareLoans(opts) {
    opts = opts || {};
    var amount = asNum(opts.amountTwd);
    if (amount === null || amount <= 0) {
      return { ok: false, error: amount === null ? "缺口還沒算出來，先不比較貸款。" : "沒有資金缺口，不需要貸款。", options: [], excluded: [] };
    }
    var moe = opts.moe || moeLoanInput({ degree: "master" });
    var income = asNum(opts.incomeMonthly);
    var courseMonths = asNum(opts.courseMonths);
    var siblings = asNum(opts.siblingsAbroad);
    if (siblings === null) siblings = asNum(moe.siblingsAbroad) || 0;
    var options = [];
    var products = [];
    var excluded = [];

    // 同額比較：每個方案都用 compareAmount（缺口與各方案上限中最小者）算月付與總利息，
    // 排名才公平；各方案最多能借多少、還缺多少另外列出。
    function build(p, compareAmount) {
      var maxLoan = Math.min(amount, p.capTwd);
      var loanAmount = compareAmount;
      var notes = [];
      if (amount > p.capTwd) {
        notes.push("缺口超過額度上限 NT$" + p.capTwd.toLocaleString("en-US") + "，只靠這個方案時不足的 NT$" +
          Math.round(amount - p.capTwd).toLocaleString("en-US") + " 需要另行籌措。");
      }
      if (p.firstYearCapTwd && courseMonths !== null && courseMonths > p.oneShotMaxMonths && maxLoan > p.firstYearCapTwd) {
        notes.push("學制超過 " + p.oneShotMaxMonths + " 個月，第一年最多撥貸 NT$" + p.firstYearCapTwd.toLocaleString("en-US") + "。");
      }
      var sched = amortize(loanAmount, p.rate, p.graceMonths, p.termMonths, p.graceRate);
      var share = p.subsidyShare || 0;
      var studentGraceMonthly = round2(sched.graceMonthly * (1 - share));
      var studentInterest = round2(sched.amortizeInterestTotal + sched.graceInterestTotal * (1 - share));
      var burden = burdenOf(sched.monthly, income);
      var stress = null;
      if (p.rateIsFloor) {
        var sRate = rate5(p.rate + p.floorStressAdd);
        var s = amortize(loanAmount, sRate, p.graceMonths, p.termMonths, null);
        var sBurden = burdenOf(s.monthly, income);
        stress = { rate: sRate, monthly: s.monthly, totalInterestStudent: s.totalInterest, burdenPercent: sBurden, dsr: dsrLight(sBurden) };
        notes.push("利率只有下限：若實際利率高 " + Math.round(p.floorStressAdd * 100) + " 個百分點（" + (sRate * 100).toFixed(3) +
          "%），月付約 NT$" + Math.round(s.monthly).toLocaleString("en-US") + "、總利息約 NT$" +
          Math.round(s.totalInterest).toLocaleString("en-US") + "；排序用這個保守值。");
      }
      return {
        id: p.id,
        name: p.name,
        providerType: p.providerType,
        loanAmount: loanAmount,
        maxLoanTwd: maxLoan,
        capTwd: p.capTwd,
        shortfall: round2(amount - maxLoan),
        rate: p.rate,
        graceRate: p.graceRate === undefined ? p.rate : p.graceRate,
        rateIsFloor: !!p.rateIsFloor,
        graceMonths: p.graceMonths,
        termMonths: p.termMonths,
        graceMonthly: sched.graceMonthly,
        subsidyShare: share,
        studentGraceMonthly: studentGraceMonthly,
        monthly: sched.monthly,
        totalInterestStudent: studentInterest,
        burdenPercent: burden,
        dsr: dsrLight(burden),
        repaymentSource: income !== null && income > 0 ? "本人" : "保證人或家庭",
        stress: stress,
        notes: notes.concat(p.notes || []),
        sourceUrl: p.sourceUrl,
        sourceLabel: p.sourceLabel,
        consulted: p.consulted,
      };
    }

    var moeReasons = [];
    var famIncome = asNum(moe.familyIncomeTwd);
    if (siblings < 2 && famIncome !== null && famIncome > MOE_LOAN.familyIncomeCap) {
      moeReasons.push("家庭年收入超過 NT$" + MOE_LOAN.familyIncomeCap.toLocaleString("en-US") + "（本人與兄弟姊妹 2 人以上同時出國除外）。");
    }
    if (moeReasons.length) {
      excluded.push({ id: MOE_LOAN.id, name: MOE_LOAN.name, reasons: moeReasons });
    } else {
      products.push({
        id: MOE_LOAN.id,
        name: MOE_LOAN.name,
        providerType: "本行承辦",
        rate: asNum(moe.annualRate) === null ? MOE_LOAN.rate : asNum(moe.annualRate),
        graceRate: asNum(moe.graceRate) === null ? MOE_LOAN.graceRate : asNum(moe.graceRate),
        capTwd: asNum(moe.capTwd) === null ? MOE_LOAN.capByDegree[moe.degree || "master"] : asNum(moe.capTwd),
        firstYearCapTwd: MOE_LOAN.firstYearCapByDegree[moe.degree || "master"] || null,
        oneShotMaxMonths: MOE_LOAN.oneShotMaxMonths,
        graceMonths: asNum(moe.graceMonths) === null ? 36 : asNum(moe.graceMonths),
        termMonths: asNum(moe.termMonths) === null ? 108 : asNum(moe.termMonths),
        subsidyShare: asNum(moe.subsidyShare) || 0,
        notes: (famIncome === null ? ["家庭年收入沒填：資格與寬限期補貼待確認，補貼先以 0 計。"] : [])
          .concat(["利率 = 郵政一年期定儲機動利率 1.685% + 加碼（寬限期內 1.4%、寬限期後 1.15%），機動計息，實際以承貸銀行公告為準。"]),
        sourceUrl: MOE_LOAN.sourceUrl,
        sourceLabel: MOE_LOAN.sourceLabel,
        consulted: MOE_LOAN.consulted,
      });
    }
    products.push(PERSONAL_LOAN);
    var compareAmount = products.reduce(function (m, p) { return Math.min(m, p.capTwd); }, amount);
    options = products.map(function (p) { return build(p, compareAmount); });

    // 排序：先看月付負擔，再比總利息。利率只有下限的方案一律用保守值（下限 +3 個百分點）。
    //   有月收入：負擔比燈號 綠 < 黃 < 紅，同燈號比學生總利息。
    //   沒有月收入：判斷不了燈號，先比月付，再比學生總利息。
    var TIER = { green: 0, yellow: 1, red: 2 };
    var hasIncome = income !== null && income > 0;
    function burdenKey(o) {
      var v = o.stress || o;
      return hasIncome ? TIER[(v.dsr || o.dsr).light] : v.monthly;
    }
    options.sort(function (a, b) {
      var d = burdenKey(a) - burdenKey(b);
      if (d !== 0) return d;
      return (a.stress || a).totalInterestStudent - (b.stress || b).totalInterestStudent;
    });
    options.forEach(function (o, i) { o.rank = i + 1; });
    return {
      ok: true,
      amountTwd: amount,
      compareAmountTwd: compareAmount,
      options: options,
      excluded: excluded,
      rankingBasis: "每個方案都借同樣的 NT$" + Math.round(compareAmount).toLocaleString("en-US") +
        (hasIncome
          ? "，先比月付負擔（負擔比燈號 綠 → 黃 → 紅），同燈號再比學生實際負擔的總利息"
          : "，沒有出國後月收入、判斷不了燈號，所以先比月付，再比學生實際負擔的總利息") +
        "（利率只有下限的方案以下限 +3 個百分點計）；本行或他行承辦不影響排序。",
      note: compareAmount < amount
        ? "缺口 NT$" + Math.round(amount).toLocaleString("en-US") + " 超過部分方案的上限，所以用每個方案都借得到的金額比較；各方案最多可借多少另外列出。不保證核貸。"
        : "不保證核貸。",
    };
  }

  // 結匯申報提醒（搬自 agent_c fx_settlement）：單筆結匯達新臺幣 50 萬元以上要填申報書。
  var SETTLEMENT_DECLARATION_TWD = 500000;
  function fxSettlement(amountForeign, fxRate) {
    var a = asNum(amountForeign);
    var fx = asNum(fxRate);
    if (a === null || fx === null || fx <= 0) return null;
    var twd = Math.round(a * fx);
    return {
      amountTwd: twd,
      needsDeclaration: twd >= SETTLEMENT_DECLARATION_TWD,
      thresholdTwd: SETTLEMENT_DECLARATION_TWD,
      note: "單筆結匯達新臺幣 50 萬元以上須填申報書；不得拆單規避申報。",
    };
  }

  // 匯率快照（搬自 agent_c FX_SNAPSHOTS）：同一次規劃鎖定同一份。數值都是示意，不是當天牌價，
  // 一律標假設；正式版要改成抓臺灣銀行牌告後寫入新快照。
  var FX_SNAPSHOTS = {
    fx_demo_hw2: {
      asOf: "2026-10-28T10:00:00+08:00",
      rates: { GBP: 41.0 },
      isEstimate: true,
      sourceUrl: "https://rate.bot.com.tw/xrt",
      note: "HW2 計算範例用的假設匯率",
    },
    fx_20261202_1000: {
      asOf: "2026-12-02T10:00:00+08:00",
      rates: { GBP: 41.2 },
      isEstimate: true,
      sourceUrl: "https://rate.bot.com.tw/xrt",
      note: "HW3 範例的快照編號；數值為示意",
    },
  };

  function fxSnapshot(id, currency) {
    var snap = FX_SNAPSHOTS[id];
    var cur = (currency || "GBP").toUpperCase();
    if (!snap || snap.rates[cur] === undefined) return null;
    return {
      id: id, currency: cur, rate: snap.rates[cur], asOf: snap.asOf, isEstimate: snap.isEstimate,
      sourceUrl: snap.sourceUrl, note: snap.note, live: !!snap.live, provider: snap.provider || null,
    };
  }

  // 加一份新的匯率快照（例如網頁抓到的今天市場參考價）。之後 fxSnapshot、CTools.fx_rate、
  // 引導流程的快照選單都看得到它。數值不合理就不收，回 false。
  function registerFxSnapshot(id, snap) {
    if (!id || !/^[A-Za-z0-9_-]+$/.test(id) || !snap || !snap.rates || !snap.asOf) return false;
    var gbp = asNum(snap.rates.GBP);
    if (gbp === null || gbp <= 0 || gbp > 1000) return false;
    FX_SNAPSHOTS[id] = {
      asOf: String(snap.asOf),
      rates: { GBP: gbp },
      isEstimate: snap.isEstimate !== false,
      sourceUrl: snap.sourceUrl || "",
      note: snap.note || "",
      live: !!snap.live,
      provider: snap.provider || null,
    };
    return true;
  }

  var IHS_YEAR_GBP = 776;
  var VISA_FEE_OUTSIDE_GBP = 558;
  var MAINTENANCE_NON_LONDON_GBP = 1203, MAINTENANCE_LONDON_GBP = 1570;
  var MAINTENANCE_MONTHS_MAX = 9;

  function isBlank(v) {
    return v === null || v === undefined || v === "";
  }

  function asNum(v) {
    if (isBlank(v)) return null;
    var n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function ihsAmountGbp(courseLengthMonths) {
    var n = asNum(courseLengthMonths);
    if (n === null || n <= 0) {
      return {
        amount: null,
        visaMonthsMax: null,
        band: null,
        complete: false,
        reason: "課程長度未知，IHS 不可預設。",
      };
    }
    if (n < 6) {
      return {
        amount: null,
        visaMonthsMax: null,
        band: null,
        complete: false,
        reason: "短於 6 個月的課程，本模組尚未核對 IHS 規則原文，標待查、不編造。",
      };
    }
    var before = 1;
    var after = n >= 12 ? 4 : 2;
    var visaMax = before + n + after;
    var amount = null;
    var band = null;
    if (visaMax <= 12) {
      amount = IHS_YEAR_GBP;
      band = "一年（未超過 12 個月）";
    } else if (visaMax <= 18) {
      amount = IHS_YEAR_GBP + IHS_YEAR_GBP / 2;
      band = "一年加半年（超過 12 個月且不超過 18 個月）";
    } else if (visaMax < 24) {
      amount = IHS_YEAR_GBP * 2;
      band = "兩整年（超過 18 個月且未滿 2 年）";
    } else {
      return {
        amount: null,
        visaMonthsMax: visaMax,
        band: null,
        complete: false,
        reason: "簽證期間已達 2 年或以上，GOV.UK 該頁未在本專題核到完整算法，標待查。",
      };
    }
    return {
      amount: amount,
      visaMonthsMax: visaMax,
      band: band,
      complete: true,
      reason:
        "課程 " +
        n +
        " 個月，依 ST 25.3 最長簽證 " +
        visaMax +
        " 個月（開課前 " +
        before +
        "＋課程＋結束後 " +
        after +
        "）。",
    };
  }

  function suggestLoan(gap) {
    if (gap === null || gap === undefined) return null;
    if (gap <= 0) return 0;
    return Math.ceil(gap / 10000) * 10000;
  }

  function monthlyPayment(principal, annualRate, months) {
    if (principal === null || principal === undefined) return null;
    if (principal <= 0 || !months || months <= 0) return 0;
    var r = (asNum(annualRate) || 0) / 12;
    if (r === 0) return round2(principal / months);
    var pow = Math.pow(1 + r, months);
    return round2((principal * r * pow) / (pow - 1));
  }

  function rawMonthlyPayment(principal, annualRate, months) {
    if (!principal || principal <= 0 || !months || months <= 0) return 0;
    var r = (asNum(annualRate) || 0) / 12;
    if (r === 0) return principal / months;
    var pow = Math.pow(1 + r, months);
    return (principal * r * pow) / (pow - 1);
  }

  function graceInterestMonthly(principal, annualRate) {
    if (principal === null || principal === undefined) return null;
    if (principal <= 0) return 0;
    return round2(principal * ((asNum(annualRate) || 0) / 12));
  }

  function resolveFees(fees) {
    var byId = {};
    var conflicts = [];
    var rejected = [];
    (fees || []).forEach(function (fee, idx) {
      if (!fee || !fee.id) {
        rejected.push({ index: idx, reason: "缺 fee_id，拒收。" });
        return;
      }
      if (!Object.prototype.hasOwnProperty.call(fee, "amount")) {
        rejected.push({ id: fee.id, reason: "完全缺 amount 欄，拒收此版，不把缺欄當成 null（C-0956a S4）。" });
        return;
      }
      var version = asNum(fee.version);
      if (version === null) version = 1;
      var prev = byId[fee.id];
      if (!prev) {
        byId[fee.id] = Object.assign({}, fee, { version: version });
        return;
      }
      if (prev.version === version) {
        var sameAmount = asNum(prev.amount) === asNum(fee.amount) && prev.inclusion === fee.inclusion;
        if (sameAmount) return;
        conflicts.push({
          id: fee.id,
          version: version,
          reason: "同 fee_id 同版本內容不一致，標衝突、不輸出確定總額。",
        });
        byId[fee.id]._conflict = true;
        return;
      }
      if (version > prev.version) byId[fee.id] = Object.assign({}, fee, { version: version });
    });
    return { byId: byId, conflicts: conflicts, rejected: rejected };
  }

  function feeContributes(fee) {
    if (!fee || fee._conflict) return { known: false, amount: 0, pending: true };
    var inc = fee.inclusion || "extra";
    if (inc === "included") return { known: true, amount: 0, pending: false };
    if (inc === "none") {
      if (fee.zeroEvidence) return { known: true, amount: 0, pending: false };
      return { known: false, amount: 0, pending: true, reason: "標「無此費用」但缺零費證據，不能填 0。" };
    }
    if (inc === "pending") return { known: false, amount: 0, pending: true };
    if (inc === "extra") {
      var amt = asNum(fee.amount);
      if (amt === null) return { known: false, amount: 0, pending: true };
      return { known: true, amount: amt, pending: false };
    }
    return { known: false, amount: 0, pending: true };
  }

  function toTwd(amount, currency, fxRate) {
    if (amount === 0) return 0;
    if (currency === "TWD" || currency === "NTD") return amount;
    return amount * fxRate;
  }

  function calculatePlan(input) {
    input = input || {};
    var fxRate = asNum(input.fxRate);
    var reserveRate = asNum(input.reserveRate);
    if (reserveRate === null) reserveRate = 0;
    if (reserveRate < 0) {
      return { ok: false, error: "預備金比例不能是負數。不留預備金請填 0。" };
    }
    var termInput = asNum(input.loan && input.loan.termMonths);
    if (termInput !== null && termInput <= 0) {
      return { ok: false, error: "攤還期數必須大於 0。0 期或負數算不出月付，不能顯示成月付 0。" };
    }
    var funds = input.funds || {};
    var savings = asNum(funds.savings) || 0;
    var family = asNum(funds.family) || 0;
    var scholarship = asNum(funds.scholarship) || 0;
    var available = savings + family + scholarship;

    var warnings = [];
    if (fxRate === null || fxRate <= 0) {
      return { ok: false, error: "匯率缺失或無效。若使用假設匯率，請標明為假設。" };
    }

    var resolved = resolveFees(input.fees);
    resolved.conflicts.forEach(function (c) {
      warnings.push(c.reason + "（" + c.id + " v" + c.version + "）");
    });
    resolved.rejected.forEach(function (r) {
      warnings.push(r.reason + (r.id ? "（" + r.id + "）" : ""));
    });

    var lines = [];
    var gbpKnown = 0;
    var twdKnown = 0;
    var pending = resolved.conflicts.length > 0;
    var requiredMissing = false;

    Object.keys(resolved.byId).forEach(function (id) {
      var fee = resolved.byId[id];
      var part = feeContributes(fee);
      var currency = fee.currency || "TWD";
      var twd = part.known ? toTwd(part.amount, currency, fxRate) : null;
      if (part.pending) pending = true;
      if (fee.required && part.pending) requiredMissing = true;
      if (part.known) {
        if (currency === "GBP") gbpKnown += part.amount;
        else twdKnown += part.amount;
      }
      lines.push({
        id: fee.id,
        version: fee.version,
        name: fee.name || fee.id,
        amount: asNum(fee.amount),
        currency: currency,
        inclusion: fee.inclusion || "extra",
        known: part.known,
        contributeTwd: twd,
        source: fee.source || "",
        sourceUrl: fee.sourceUrl || "",
        assumption: !!fee.assumption,
        zeroEvidence: !!fee.zeroEvidence,
        selfReported: !!fee.selfReported,
        note: fee.note || part.reason || "",
        conflict: !!fee._conflict,
      });
    });

    var deposit = input.deposit || null;
    var tuitionFee = resolved.byId[(deposit && deposit.partOfFeeId) || "tuition"] || resolved.byId["tuition-01"];
    var depositInfo = null;
    if (deposit && asNum(deposit.amount) !== null) {
      var depAmt = asNum(deposit.amount);
      var tuitionAmt = tuitionFee ? asNum(tuitionFee.amount) : null;
      var paidKnown = deposit.paid === true || deposit.paid === false;
      var paid = paidKnown ? deposit.paid === true : null;
      var balance = !paidKnown || tuitionAmt === null ? null : tuitionAmt - (paid ? depAmt : 0);
      depositInfo = {
        amount: depAmt,
        currency: deposit.currency || "GBP",
        paid: paid,
        partOfFeeId: (deposit && deposit.partOfFeeId) || (tuitionFee && tuitionFee.id) || "tuition",
        balanceDue: balance,
        note: paidKnown
          ? "訂金是學費預付，不另加總成本；已付或未付只改待付餘額。"
          : "付款狀態未知，不假設已付或未付，待付餘額留空。",
      };
    }

    var baseTwd = twdKnown + gbpKnown * fxRate;
    var knownSubtotalRaw = round2(baseTwd);
    var knownSubtotal = round2(baseTwd * (1 + reserveRate));
    var complete = !pending && !requiredMissing && resolved.conflicts.length === 0;
    var finalTotal = complete ? knownSubtotal : null;
    var confirmedGap = complete ? round2(finalTotal - available) : null;
    var loanIn = input.loan || {};
    var capTwd = asNum(loanIn.capTwd);
    var loanNeeded = suggestLoan(confirmedGap);
    var loan = capLoan(loanNeeded, capTwd);
    var loanShortfall = loanNeeded === null ? null : round2(loanNeeded - loan);
    var annualRate = asNum(loanIn.annualRate);
    var graceRateIn = asNum(loanIn.graceRate);
    var graceRate = graceRateIn === null ? annualRate : graceRateIn;
    var termMonths = asNum(loanIn.termMonths);
    var graceMonths = asNum(loanIn.graceMonths) || 0;
    var subsidyShare = asNum(loanIn.subsidyShare);
    if (subsidyShare === null || subsidyShare < 0) subsidyShare = 0;
    if (subsidyShare > 1) subsidyShare = 1;
    var payment = loan === null || annualRate === null || termMonths === null ? null : monthlyPayment(loan, annualRate, termMonths);
    var gracePay = loan === null || graceRate === null ? null : graceInterestMonthly(loan, graceRate);
    var graceStudent = gracePay === null ? null : round2(gracePay * (1 - subsidyShare));
    var income = asNum(input.incomeMonthly);
    var burden = burdenOf(payment, income);

    var refTotal = knownSubtotal;
    var refGap = round2(refTotal - available);
    var refNeeded = suggestLoan(refGap);
    var refLoan = capLoan(refNeeded, capTwd);

    // 貸款提醒：額度上限、資格。只是提醒，不擋計算。
    var loanNotes = [];
    var shortfallForNote = complete ? loanShortfall : round2(refNeeded - refLoan);
    if (capTwd !== null && shortfallForNote > 0) {
      loanNotes.push("缺口超過貸款額度上限 NT$" + capTwd.toLocaleString("en-US") + "，不足的 NT$" +
        Math.round(shortfallForNote).toLocaleString("en-US") + " 需要另行籌措（提高自備款、家庭支援或改選學程）。");
    }
    if (loanIn.eligible === false) {
      loanNotes.push("家庭年收入超過 200 萬元，除非本人與兄弟姊妹 2 人以上同時出國，否則不符教育部留學貸款申請資格。");
    }

    return {
      ok: true,
      complete: complete,
      lines: lines,
      deposit: depositInfo,
      fxRate: fxRate,
      reserveRate: reserveRate,
      gbpKnown: round2(gbpKnown),
      twdKnown: round2(twdKnown),
      knownSubtotalRaw: knownSubtotalRaw,
      knownSubtotal: knownSubtotal,
      finalTotal: finalTotal,
      available: round2(available),
      funds: { savings: savings, family: family, scholarship: scholarship },
      confirmedGap: confirmedGap,
      loanAmount: loan,
      loanNeeded: loanNeeded,
      loanCap: capTwd,
      loanShortfall: loanShortfall,
      loanProduct: loanIn.productName || null,
      loanEligible: loanIn.eligible !== false,
      loanNotes: loanNotes,
      monthlyPayment: payment,
      graceInterestMonthly: graceMonths > 0 ? gracePay : 0,
      graceInterestStudentMonthly: graceMonths > 0 ? graceStudent : 0,
      graceMonths: graceMonths,
      graceRate: graceRate,
      subsidyShare: subsidyShare,
      termMonths: termMonths,
      annualRate: annualRate,
      incomeMonthly: income,
      burdenPercent: burden,
      dsr: dsrLight(burden),
      fxSnapshot: input.fxSnapshot && input.fxSnapshot.rate === fxRate ? input.fxSnapshot : null,
      reference: complete
        ? null
        : {
            total: refTotal,
            gap: refGap,
            loan: refLoan,
            loanNeeded: refNeeded,
            monthlyPayment:
              annualRate === null || termMonths === null ? null : monthlyPayment(refLoan, annualRate, termMonths),
            note: "僅就已知名目加預備金的暫估，待確認項目未計入，不是確定總額或確定缺口。",
          },
      warnings: warnings,
      pending: pending,
      requiredMissing: requiredMissing,
    };
  }

  var PRESETS = {
    glasgow: {
      id: "glasgow-dsai-2027",
      school: "University of Glasgow",
      schoolZh: "格拉斯哥大學",
      program: "MSc Data Science & Artificial Intelligence",
      programZh: "資料科學與人工智慧碩士",
      intake: "2027-09",
      courseLengthMonths: 12,
      tuitionGbp: 34815,
      depositGbp: 2000,
      city: "Glasgow（非倫敦）",
      tuitionSource: SOURCES.glasgowTuition,
      depositSource: SOURCES.glasgowDeposit,
    },
    edinburgh: {
      id: "edinburgh-ds-2027",
      school: "University of Edinburgh",
      schoolZh: "愛丁堡大學",
      program: "MSc Data Science",
      programZh: "資料科學碩士",
      intake: "2027-09",
      courseLengthMonths: 12,
      tuitionGbp: 47680,
      depositGbp: 1500,
      city: "Edinburgh（非倫敦）",
      tuitionSource: SOURCES.edinburghTuition,
      depositSource: SOURCES.edinburghDeposit,
    },
  };

  // 校保預設待確認。opts.schoolInsuranceSource 是學生自己向校方確認後填的來源
  // （{ label, url }）；有填才會帶進來，並標成學生自報，不是本站查證。
  function schoolInsuranceFee(opts) {
    var fee = {
      id: "school-insurance",
      version: 1,
      name: "校方強制保險",
      amount: isBlank(opts.schoolInsuranceGbp) ? null : asNum(opts.schoolInsuranceGbp),
      currency: "GBP",
      inclusion: opts.schoolInsuranceFlag || "pending",
      required: true,
      zeroEvidence: !!opts.schoolInsuranceZeroEvidence,
      assumption: false,
      note: "格拉斯哥與愛丁堡目前都是待確認（D-20261110-d07g、B-20261110-k7m2），不能當 0。",
    };
    var src = opts.schoolInsuranceSource;
    if (src && typeof src.label === "string" && src.label.trim()) {
      fee.source = src.label.trim();
      fee.sourceUrl = src.url || "";
      fee.selfReported = true;
      fee.note = "學生自報，非本站查證。本站查到的校方頁面仍沒有這筆費用的明文。";
    }
    return fee;
  }

  function buildStudentFees(opts) {
    opts = opts || {};
    var maintenance = opts.london ? MAINTENANCE_LONDON_GBP : MAINTENANCE_NON_LONDON_GBP;
    var proofMonths = Math.min(MAINTENANCE_MONTHS_MAX, opts.courseLengthMonths || 9);
    var ihs = ihsAmountGbp(opts.courseLengthMonths);
    var fees = [
      {
        id: "tuition",
        version: 1,
        name: "學費",
        amount: asNum(opts.tuitionGbp),
        currency: "GBP",
        inclusion: "extra",
        required: true,
        source: opts.tuitionSource && opts.tuitionSource.label,
        sourceUrl: opts.tuitionSource && opts.tuitionSource.url,
        assumption: !!opts.tuitionAssumption,
        note: opts.tuitionNote || "",
      },
      {
        id: "deposit",
        version: 1,
        name: "訂金（學費預付）",
        amount: asNum(opts.depositGbp),
        currency: "GBP",
        inclusion: "included",
        required: false,
        source: opts.depositSource && opts.depositSource.label,
        sourceUrl: opts.depositSource && opts.depositSource.url,
        assumption: !!opts.depositAssumption,
        note: opts.depositGbp == null ? "訂金待確認，請向學校核對金額、繳費期限及是否抵學費。" : opts.depositAssumption ? "訂金金額已改過公布價，這是假設，不另加總成本。" : "已含在學費內，不另加總成本。",
      },
      {
        id: "ihs",
        version: 1,
        name: "IHS（簽證醫療附加費）",
        amount: ihs.amount,
        currency: "GBP",
        inclusion: ihs.complete ? "extra" : "pending",
        required: true,
        source: SOURCES.ihs.label,
        sourceUrl: SOURCES.ihs.url,
        assumption: false,
        note: ihs.reason + (ihs.band ? "級距：" + ihs.band + "。" : ""),
      },
      {
        id: "visa-fee",
        version: 1,
        name: "學生簽證費（境外申請）",
        amount: VISA_FEE_OUTSIDE_GBP,
        currency: "GBP",
        inclusion: "extra",
        required: true,
        source: SOURCES.visaFee.label,
        sourceUrl: SOURCES.visaFee.url,
        assumption: false,
        note: SOURCES.visaFee.note,
      },
      {
        id: "living",
        version: 1,
        name: "生活費（自訂預算）",
        amount: (function () {
          var monthly = asNum(opts.livingMonthlyGbp);
          var months = asNum(opts.livingMonths);
          if (monthly === null || months === null) return null;
          return monthly * months;
        })(),
        currency: "GBP",
        inclusion: asNum(opts.livingMonthlyGbp) === null || asNum(opts.livingMonths) === null ? "pending" : "extra",
        required: true,
        source: "",
        sourceUrl: "",
        assumption: true,
        note:
          "假設。簽證財力門檻參考（" + (opts.london ? "倫敦" : "非倫敦") + "）：£" +
          maintenance + " × " + proofMonths + " 個月＝£" + maintenance * proofMonths +
          "，見 GOV.UK money 頁；門檻不是實際生活費，也不與本列重複加總。未填不當作 0。",
      },
      {
        id: "other-gbp",
        version: 1,
        name: "其他外幣支出",
        amount: asNum(opts.otherGbp),
        currency: "GBP",
        inclusion: asNum(opts.otherGbp) === null ? "pending" : "extra",
        required: false,
        assumption: true,
        note: "假設。空白不是 0。若填 0，只代表這次試算沒有另列其他外幣費。",
      },
      {
        id: "twd-expenses",
        version: 1,
        name: "台幣支出（機票等）",
        amount: asNum(opts.twdExpenses),
        currency: "TWD",
        inclusion: isBlank(opts.twdExpenses) ? "pending" : "extra",
        required: true,
        assumption: true,
        note: "假設。專題原稿出現過 55,000 與 60,000 兩種寫法，組員尚未選定，本欄由使用者自填。",
      },
      schoolInsuranceFee(opts),
    ];
    if (!isBlank(opts.commercialInsuranceTwd) && asNum(opts.commercialInsuranceTwd) > 0) {
      fees.push({
        id: "commercial-insurance",
        version: 1,
        name: "商業／旅行保險（選用）",
        amount: asNum(opts.commercialInsuranceTwd),
        currency: "TWD",
        inclusion: "extra",
        required: false,
        assumption: true,
        note: "假設。選用項；若已含在台幣支出「機票與保險」合併欄，請勿再加。",
      });
    }
    return { fees: fees, ihs: ihs };
  }

  function toScenario(plan, meta) {
    meta = meta || {};
    var complete = !!(plan && plan.ok && plan.complete);
    var deposit = null;
    if (plan && plan.deposit) {
      deposit = {
        amount: plan.deposit.amount,
        currency: plan.deposit.currency,
        paid: plan.deposit.paid,
        part_of_fee_id: plan.deposit.partOfFeeId,
        balance_due: plan.deposit.balanceDue,
      };
    }
    var scenario = {
      module: "C",
      version: meta.version || "c-mvp-20261112",
      plan_id: meta.plan_id || null,
      revision: meta.revision == null ? 1 : meta.revision,
      snapshot_id: meta.snapshot_id || null,
      complete: complete,
      currency_out: "TWD",
      known_subtotal_twd: plan && plan.ok ? plan.knownSubtotal : null,
      final_total_twd: complete ? plan.finalTotal : null,
      confirmed_gap_twd: complete ? plan.confirmedGap : null,
      available_funds_twd: plan && plan.ok ? plan.available : null,
      funds: plan && plan.ok ? plan.funds : null,
      loan_amount_twd: complete ? plan.loanAmount : null,
      loan_needed_twd: complete ? plan.loanNeeded : null,
      loan_shortfall_twd: complete ? plan.loanShortfall : null,
      loan_cap_twd: plan && plan.ok ? plan.loanCap : null,
      monthly_payment_twd: complete ? plan.monthlyPayment : null,
      grace_interest_monthly_twd: complete ? plan.graceInterestMonthly : null,
      grace_interest_student_monthly_twd: complete ? plan.graceInterestStudentMonthly : null,
      burden_percent: complete ? plan.burdenPercent : null,
      deposit: deposit,
      fx_rate: plan ? plan.fxRate : null,
      fx_snapshot_id: plan && plan.fxSnapshot ? plan.fxSnapshot.id : null,
      fx_as_of: plan && plan.fxSnapshot ? plan.fxSnapshot.asOf : null,
      reserve_rate: plan ? plan.reserveRate : null,
      warnings: (plan && plan.warnings) || [],
    };
    if (!complete && plan && plan.reference) {
      scenario.reference_only = {
        total: plan.reference.total,
        gap: plan.reference.gap,
        loan: plan.reference.loan,
        note: plan.reference.note || "僅已知名目暫估，不是確定總額",
      };
    }
    return scenario;
  }

  /**
   * 情境模擬：匯率變動、已核定獎學金落空，以及兩者同時發生時，還款壓力怎麼變。
   * 這是演練，不是預測。吃 calculatePlan 的輸出，不改原方案。
   *
   * opts.fxShockPct           匯率變動幅度（%），預設 10，必須大於 0 且小於 100。
   * opts.awardedScholarships  已核定的獎學金：[{ name, amount, currency, countedTwd }]。
   *                           未核定的不要放進來（本來就沒計入資金，也就沒有落空情境）。
   *                           countedTwd 是基準方案已計入資金的台幣額；沒給就用 amount 換算。
   * opts.reviewVerdict        E 審查結果。不是 "PASS"（含沒給）就不輸出確定值。
   *
   * 規則跟 calculatePlan 一樣：必要費用待確認時，確定總額、缺口、貸款、月付都是 null，
   * 只有已知小計與可用資金的變化；未知金額不當 0。
   */
  var SCENARIO_FX_SHOCK_DEFAULT_PCT = 10;
  var SCENARIO_RATE_SHOCK_DEFAULT_PP = 1;

  function scholarshipTwd(amount, currency, fxRate) {
    if (currency === "TWD" || currency === "NTD") return amount;
    // 與 A.fundingCheck 相同：外幣減免換成台幣後取整到元。
    return Math.round(amount * fxRate);
  }

  function diff(value, base) {
    if (value === null || value === undefined || base === null || base === undefined) return null;
    return round2(value - base);
  }

  function simulateScenarios(plan, opts) {
    opts = opts || {};
    if (!plan || plan.ok !== true) {
      return { ok: false, error: (plan && plan.error) || "沒有可用的基準方案，無法做情境模擬。" };
    }
    var pct = opts.fxShockPct === undefined ? SCENARIO_FX_SHOCK_DEFAULT_PCT : asNum(opts.fxShockPct);
    if (pct === null || pct <= 0 || pct >= 100) {
      return { ok: false, error: "匯率變動幅度要填大於 0、小於 100 的百分比。留空或 0 不會被當成預設的 10%。" };
    }
    var baseFx = plan.fxRate;
    var reserve = plan.reserveRate || 0;
    var funds = plan.funds || { savings: 0, family: 0, scholarship: 0 };
    var reviewPass = opts.reviewVerdict === "PASS";
    var confirmed = !!plan.complete && reviewPass;

    var awards = [];
    (opts.awardedScholarships || []).forEach(function (item) {
      var amount = asNum(item && item.amount);
      if (amount === null || amount <= 0) return;
      var currency = item.currency || "GBP";
      var counted = asNum(item.countedTwd);
      if (counted === null) counted = scholarshipTwd(amount, currency, baseFx);
      awards.push({ id: item.id || null, name: item.name || "已核定獎學金", amount: amount, currency: currency, countedTwd: counted });
    });
    var countedTotal = awards.reduce(function (sum, item) { return sum + item.countedTwd; }, 0);
    // 已核定額不可能超過基準已計入的獎學金；超過代表輸入對不上，不硬算。
    if (countedTotal > (funds.scholarship || 0) + 0.005) {
      return { ok: false, error: "已核定獎學金的台幣額超過基準方案計入的獎學金，兩邊對不上，先不模擬。" };
    }
    var hasAwarded = awards.length > 0;

    var ratePp = opts.rateShockPp === undefined ? SCENARIO_RATE_SHOCK_DEFAULT_PP : asNum(opts.rateShockPp);
    if (ratePp === null || ratePp <= 0 || ratePp >= 20) {
      return { ok: false, error: "利率變動幅度要填大於 0、小於 20 的百分點。" };
    }

    function run(id, label, fxFactor, lost, rateAdd) {
      var fx = Math.round(baseFx * fxFactor * 1e6) / 1e6;
      var known = round2((plan.twdKnown + plan.gbpKnown * fx) * (1 + reserve));
      var scholarship = (funds.scholarship || 0) - countedTotal;
      if (!lost) {
        awards.forEach(function (item) {
          scholarship += fxFactor === 1 ? item.countedTwd : scholarshipTwd(item.amount, item.currency, fx);
        });
      }
      var available = round2((funds.savings || 0) + (funds.family || 0) + scholarship);
      var total = confirmed ? known : null;
      var gap = confirmed ? round2(total - available) : null;
      var needed = suggestLoan(gap);
      var loan = capLoan(needed, plan.loanCap);
      var rate = plan.annualRate === null ? null : rate5(plan.annualRate + (rateAdd || 0));
      var payment = loan === null || rate === null || plan.termMonths === null
        ? null
        : monthlyPayment(loan, rate, plan.termMonths);
      var burden = burdenOf(payment, plan.incomeMonthly);
      return {
        id: id,
        label: label,
        fxRate: fx,
        scholarshipLost: !!lost,
        annualRate: rate,
        rateShocked: !!rateAdd,
        confirmed: confirmed,
        status: confirmed ? "確定" : "尚未確定",
        knownSubtotal: known,
        available: available,
        scholarshipCounted: round2(scholarship),
        finalTotal: total,
        confirmedGap: gap,
        loanAmount: loan,
        loanShortfall: needed === null ? null : round2(needed - loan),
        monthlyPayment: payment,
        burdenPercent: burden,
        dsr: dsrLight(burden),
      };
    }

    var pctText = String(pct);
    var up = 1 + pct / 100;
    var down = 1 - pct / 100;
    var baseline = run("baseline", "基準（目前方案）", 1, false);
    var list = [
      baseline,
      run("fx-up", "英鎊兌台幣 +" + pctText + "%", up, false),
      run("fx-down", "英鎊兌台幣 −" + pctText + "%", down, false),
    ];
    if (plan.annualRate !== null && plan.annualRate !== undefined) {
      list.push(run("rate-up", "貸款利率 +" + ratePp + " 個百分點", 1, false, ratePp / 100));
    }
    if (hasAwarded) {
      list.push(run("scholarship-lost", "已核定的獎學金落空", 1, true));
      list.push(run("worst", "最壞情況：英鎊 +" + pctText + "% 且獎學金落空", up, true));
    }
    list.forEach(function (item) {
      item.delta = {
        knownSubtotal: diff(item.knownSubtotal, baseline.knownSubtotal),
        available: diff(item.available, baseline.available),
        finalTotal: diff(item.finalTotal, baseline.finalTotal),
        confirmedGap: diff(item.confirmedGap, baseline.confirmedGap),
        loanAmount: diff(item.loanAmount, baseline.loanAmount),
        monthlyPayment: diff(item.monthlyPayment, baseline.monthlyPayment),
        burdenPercent: diff(item.burdenPercent, baseline.burdenPercent),
      };
    });

    var reason = null;
    if (!plan.complete) reason = "還有待確認的必要費用，確定總額、缺口、貸款與月付都不輸出，只有已知小計的變化。";
    else if (!reviewPass) reason = "E 審查不是 PASS，確定值不輸出，只有已知小計的變化。";

    return {
      ok: true,
      kind: "演練，不是預測",
      fxShockPct: pct,
      rateShockPp: ratePp,
      baseFxRate: baseFx,
      confirmed: confirmed,
      status: confirmed ? "確定" : "尚未確定",
      unconfirmedReason: reason,
      hasAwardedScholarship: hasAwarded,
      awardedScholarships: awards,
      scholarshipNote: hasAwarded
        ? "外幣計價的減免，台幣價值會跟著情境匯率重算。"
        : "沒有已核定的獎學金，所以沒有「落空」與「最壞情況」；未核定的本來就不計入資金。",
      scenarios: list,
    };
  }

  return {
    simulateScenarios: simulateScenarios,
    SCENARIO_FX_SHOCK_DEFAULT_PCT: SCENARIO_FX_SHOCK_DEFAULT_PCT,
    SCENARIO_RATE_SHOCK_DEFAULT_PP: SCENARIO_RATE_SHOCK_DEFAULT_PP,
    PERSONAL_LOAN: PERSONAL_LOAN,
    DSR_LIGHTS: DSR_LIGHTS,
    dsrLight: dsrLight,
    amortize: amortize,
    compareLoans: compareLoans,
    SETTLEMENT_DECLARATION_TWD: SETTLEMENT_DECLARATION_TWD,
    fxSettlement: fxSettlement,
    FX_SNAPSHOTS: FX_SNAPSHOTS,
    fxSnapshot: fxSnapshot,
    registerFxSnapshot: registerFxSnapshot,
    SOURCES: SOURCES,
    PRESETS: PRESETS,
    IHS_YEAR_GBP: IHS_YEAR_GBP,
    VISA_FEE_OUTSIDE_GBP: VISA_FEE_OUTSIDE_GBP,
    MAINTENANCE_LONDON_GBP: MAINTENANCE_LONDON_GBP,
    MAINTENANCE_NON_LONDON_GBP: MAINTENANCE_NON_LONDON_GBP,
    MAINTENANCE_MONTHS_MAX: MAINTENANCE_MONTHS_MAX,
    ihsAmountGbp: ihsAmountGbp,
    suggestLoan: suggestLoan,
    capLoan: capLoan,
    MOE_LOAN: MOE_LOAN,
    moeLoanTerms: moeLoanTerms,
    moeLoanInput: moeLoanInput,
    moeSubsidyShare: moeSubsidyShare,
    monthlyPayment: monthlyPayment,
    rawMonthlyPayment: rawMonthlyPayment,
    graceInterestMonthly: graceInterestMonthly,
    calculatePlan: calculatePlan,
    buildStudentFees: buildStudentFees,
    toScenario: toScenario,
    asNum: asNum,
  };
});
