/**
 * C 頁（成本與貸款）的畫面：下一步、費用明細、貸款比較、情境模擬、計算出處、共用信封。
 * 從 app.js 拆出來，跟 tools.js、pipeline.js 放在一起。數字都來自 CModule／CTools／CPipeline，
 * 這裡只負責組 HTML；共用的小工具（$、esc、money…）由 app.js 透過 CView.create(h) 傳進來。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CView = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function create(h) {
    var $ = h.$, esc = h.esc, link = h.link, money = h.money, numOrNull = h.numOrNull;
    var verdictClass = h.verdictClass, findLine = h.findLine, feeTable = h.feeTable;
    var C = h.C, E = h.E, CTools = h.CTools, CPipeline = h.CPipeline, B = h.B;

    function pctText(rate) {
      if (rate === null || rate === undefined) return "—";
      return parseFloat((rate * 100).toFixed(3)) + "%";
    }

    // C 頁給人看的情境 JSON。E 沒放行時，確定值一律遮成 null。
    function scenarioForDisplay(scenario, summary, review) {
      if (summary.complete || !scenario.complete) return scenario;
      var copy = JSON.parse(JSON.stringify(scenario));
      copy.complete = false;
      ["final_total_twd", "confirmed_gap_twd", "loan_amount_twd", "loan_needed_twd", "loan_shortfall_twd", "monthly_payment_twd", "grace_interest_monthly_twd", "grace_interest_student_monthly_twd", "burden_percent"].forEach(function (key) {
        copy[key] = null;
      });
      copy.review_verdict = review.verdict;
      return copy;
    }

    function signed(n, formatter) {
      if (n === null || n === undefined) return "";
      if (n === 0) return "不變";
      return (n > 0 ? "＋" : "−") + formatter(Math.abs(n));
    }

    // 情境模擬表。確定值只在 A.summarize（已套 E 審查）放行時才有；否則只列已知小計與可用資金的變化。
    function scenarioSection(model) {
      var shock = numOrNull($("fx-shock").value);
      var head = '<article class="card"><h3>情境模擬</h3>' +
        '<p class="fine">這是演練，不是預測：只算「如果發生了，數字會變多少」。其他條件沿用左邊的假設，不保證核貸。</p>';
      if (shock === null) {
        return head + '<div class="banner bad">匯率變動幅度留空時先不模擬，不會默默當成 10%。</div></article>';
      }
      var programme = model.programme;
      var funding = model.published.funding || {};
      var awarded = [];
      if ($("awarded").checked && programme.scholarships && programme.scholarships.length && funding.waiverTwd > 0) {
        awarded.push({
          id: programme.scholarships[0].id,
          name: programme.scholarships[0].name,
          amount: programme.scholarships[0].amount_gbp,
          currency: "GBP",
          countedTwd: funding.waiverTwd,
        });
      }
      var sim = C.simulateScenarios(model.plan, {
        fxShockPct: shock,
        awardedScholarships: awarded,
        reviewVerdict: model.summary.complete ? model.review.verdict : "未放行",
      });
      if (!sim.ok) return head + '<div class="banner bad">' + esc(sim.error) + "</div></article>";

      function cell(value, delta, isBase) {
        if (value === null) return '<td class="num">尚未確定</td>';
        var change = isBase ? "" : '<div class="src">' + esc(signed(delta, money)) + "</div>";
        return '<td class="num">' + money(value) + change + "</td>";
      }
      var rows = sim.scenarios.map(function (item) {
        var isBase = item.id === "baseline";
        var burden = item.burdenPercent === null ? "" : '<div class="src">負擔比 ' + esc(item.burdenPercent) + "%</div>";
        var pay = item.monthlyPayment === null
          ? '<td class="num">尚未確定</td>'
          : '<td class="num">' + money(item.monthlyPayment) + (isBase ? "" : '<div class="src">' + esc(signed(item.delta.monthlyPayment, money)) + "</div>") + burden + "</td>";
        return "<tr><td>" + esc(item.label) + '<div class="src">匯率 ' + esc(item.fxRate) + (item.scholarshipLost ? " · 獎學金不計入" : "") + "</div></td>" +
          (sim.confirmed ? cell(item.finalTotal, item.delta.finalTotal, isBase) : cell(item.knownSubtotal, item.delta.knownSubtotal, isBase)) +
          cell(item.available, item.delta.available, isBase) +
          cell(item.confirmedGap, item.delta.confirmedGap, isBase) +
          cell(item.loanAmount, item.delta.loanAmount, isBase) +
          pay + "</tr>";
      }).join("");
      var status = sim.confirmed
        ? '<div class="banner ok">必要費用都有金額、E 審查 PASS。下表是這組假設下的試算，每格第二行是與基準的差額。</div>'
        : '<div class="banner"><span class="tag pending">尚未確定</span> ' + esc(sim.unconfirmedReason) + "下表的已知小計不是總成本，缺口、貸款、月付維持空白。</div>";
      return head + status +
        '<div class="g-scroll scenario-table"><table><thead><tr><th>情境</th><th class="num">' + (sim.confirmed ? "總成本（台幣）" : "已知小計（不是總成本）") +
        '</th><th class="num">可用資金</th><th class="num">資金缺口</th><th class="num">建議貸款</th><th class="num">每月還款</th></tr></thead><tbody>' + rows + "</tbody></table></div>" +
        '<p class="fine">' + esc(sim.scholarshipNote) + (sim.hasAwardedScholarship ? "「落空」只針對已勾選核定的減免；其他已入帳的獎學金不動。" : "") +
        " 匯率變動幅度 " + esc(sim.fxShockPct) + "% 可在左邊調整。</p></article>";
    }

    // ---- C 頁：下一步、貸款比較、燈號、匯率快照、結匯提醒 ----
    function dsrTag(d) {
      if (!d) return "";
      var cls = d.light === "green" ? "ok" : d.light === "yellow" ? "pending" : d.light === "red" ? "bad" : "";
      return '<span class="tag ' + cls + '" title="' + esc(d.advice || d.note || "") + '">' + esc(d.label) + "</span>";
    }

    // 費用代號 → 左邊要改的欄位。
    var FEE_FIELD = {
      "school-insurance": "ins-flag",
      tuition: "tuition",
      ihs: "course-months",
      living: "living-m",
      "twd-expenses": "twd",
      other: "other-gbp",
    };

    function stepItem(text, focusId, page) {
      var btn = "";
      if (focusId) btn = ' <button type="button" class="step-go" data-focus="' + esc(focusId) + '">去填</button>';
      else if (page) btn = ' <button type="button" class="step-go" data-page="' + esc(page) + '">前往</button>';
      return "<li>" + text + btn + "</li>";
    }

    function nextStepsCard(model) {
      var plan = model.plan;
      var summary = model.summary;
      var review = model.review;
      var items = [];
      var seen = {};
      plan.lines.forEach(function (line) {
        var view = E.presentLine(line);
        var missing = line.inclusion === "pending" || (line.amount === null && line.inclusion !== "included");
        if (!missing && !view.blocked) return;
        if (seen[line.id]) return;
        seen[line.id] = true;
        var field = FEE_FIELD[line.id] || null;
        if (line.id === "school-insurance") {
          items.push(stepItem(view.blocked
            ? "<b>校方強制保險</b>：" + esc(view.reason) + "。在「來源」填校方網址或回信日期。"
            : "<b>校方強制保險</b>待確認：寫信或查學校頁面，確認有沒有強制保險。有就選「另計」填金額；沒有就選「無此費用」並勾零費證據。兩種都要在「來源」填網址或回信日期。",
            view.blocked ? "ins-src" : field));
        } else {
          items.push(stepItem("<b>" + esc(line.name) + "</b>" + (view.blocked ? "：" + esc(view.reason) : "待確認：向來源確認金額後填入。"), field));
        }
      });
      if (model.scenario.complete && !summary.complete) {
        items.push(stepItem("金額都齊了，但 E 審查是「" + esc(review.verdict) + "」。到 E 頁看要補哪些證據。", null, "e"));
      }
      if (plan.loanEligible === false) {
        items.push(stepItem("家庭年收入超過 200 萬，不符教育部留學貸款資格。若本人與兄弟姊妹 2 人以上同時出國就勾選例外；否則看下方一般信用貸款。", "siblings"));
      } else if ($("family-income").value === "") {
        items.push(stepItem("選家庭年收入，才知道寬限期利息有沒有教育部補貼（現在先以沒有補貼計）。", "family-income"));
      }
      var shortfall = summary.complete ? summary.loan_shortfall_twd : (plan.reference ? plan.reference.loanNeeded - plan.reference.loan : null);
      if (shortfall > 0) {
        items.push(stepItem("缺口比貸款上限多 " + money(shortfall) + "：提高自備款或家庭支援，或看下方貸款比較。", "savings"));
      }
      if (plan.incomeMonthly === null || plan.incomeMonthly <= 0) {
        items.push(stepItem("沒填出國後月收入，算不出負擔比；還款要改看保證人或家庭收入。", "income"));
      } else if (summary.complete && plan.burdenPercent !== null) {
        var d = C.dsrLight(plan.burdenPercent);
        if (d.light === "yellow" || d.light === "red") items.push(stepItem("負擔比 " + plan.burdenPercent + "% " + dsrTag(d) + "：" + esc(d.advice), "savings"));
      }
      if (!items.length) {
        items.push(stepItem("C 這邊的數字都齊了。到 A 頁看各校彙整，到 D 頁看怎麼付學費。", null, "a"));
      }
      return '<article class="card next-steps"><h3>下一步</h3><ol class="step-list">' + items.join("") + "</ol></article>";
    }

    function fxLine(plan) {
      var snap = plan.fxSnapshot;
      if (!snap) return '<p class="fine">匯率 ' + esc(plan.fxRate) + ' <span class="tag assumption">假設</span>，沒有鎖快照。</p>';
      if (snap.live) {
        return '<p class="fine">匯率 ' + esc(snap.rate) + '，今天的市場參考價 <span class="tag assumption">市場中間價</span>（' + link(snap.sourceUrl, snap.provider || "來源") +
          "，" + esc(snap.asOf.slice(0, 16).replace("T", " ")) + " UTC 更新）。不是銀行賣出價，實際換匯通常較貴。</p>";
      }
      return '<p class="fine">匯率 ' + esc(snap.rate) + "，快照 " + esc(snap.id) + "（" + esc(snap.asOf.slice(0, 10)) + '）<span class="tag assumption">示意</span>，不是當天牌價。</p>';
    }

    function settlementLine(plan, programme) {
      var gbp = plan.deposit && plan.deposit.balanceDue !== null && plan.deposit.balanceDue !== undefined
        ? plan.deposit.balanceDue
        : programme && programme.tuition ? programme.tuition.amount : null;
      if (gbp === null || gbp === undefined || !plan.fxRate) return "";
      var st = CTools.callTool("C", "fx_settlement", { tuition_foreign: gbp, fx: plan.fxRate });
      if (!st.needs_declaration) return "";
      return '<p class="fine"><span class="tag pending">結匯申報</span> 學費一次匯約 ' + money(st.suggested_amount_twd) + "，達申報門檻。" + esc(st.note) + "</p>";
    }

    // 照 fin-calc 工具層的介面呼叫（同 agent_c 的 MCP 工具）：頁面只是呼叫者「C」，不自己算。
    function cTool(name, args) {
      return CTools.callTool("C", name, args);
    }

    function pageRateOverrides() {
      return {
        annual_rate: numOrNull($("rate").value),
        grace_rate: numOrNull($("grace-rate").value),
        amortize_months: numOrNull($("term").value),
        grace_months: numOrNull($("grace").value),
      };
    }

    function loanCompareCard(model) {
      var plan = model.plan;
      var summary = model.summary;
      var head = '<article class="card"><h3>貸款方案比較</h3>';
      var amount = null;
      var label = "";
      if (summary.complete && summary.confirmed_gap_twd !== null) {
        amount = plan.loanNeeded;
        label = "以建議貸款 " + money(amount) + "（未套上限）比較。";
      } else if (!model.scenario.complete && plan.reference) {
        amount = plan.reference.loanNeeded;
        label = "還有待確認項目，先用暫估缺口換成的 " + money(amount) + " 比較，<b>不是確定值</b>。";
      }
      if (amount === null) {
        return head + '<p class="muted">E 審查放行後才比較貸款方案。</p></article>';
      }
      if (!(amount > 0)) return head + '<p class="muted">沒有資金缺口，不需要貸款。</p></article>';
      var cmp = cTool("loan_match", {
        loan_amount: amount,
        degree: "master",
        family_income_twd: numOrNull($("family-income").value),
        duration_months: numOrNull($("course-months").value),
        monthly_income: plan.incomeMonthly,
        siblings_abroad: $("siblings").checked ? 2 : 0,
        rate_overrides: pageRateOverrides(),
      });
      var rows = cmp.options.map(function (o) {
        var rate = o.rate_is_floor ? pctText(o.rate) + ' 起<div class="src">保守 ' + pctText(o.stress.rate) + "</div>" : pctText(o.grace_rate) + "／" + pctText(o.rate);
        var graceShare = o.grace_months > 0 && plan.incomeMonthly > 0 ? Math.round(o.student_grace_monthly / plan.incomeMonthly * 1000) / 10 : null;
        var grace = o.grace_months > 0
          ? money(o.student_grace_monthly) + '<div class="src">' + esc(o.grace_months) + " 個月只繳息" +
            (graceShare === null ? "" : "，約月收入 " + esc(graceShare) + "%") + "</div>"
          : "無寬限期";
        var monthly = money(o.monthly) + (o.stress ? '<div class="src">保守 ' + money(o.stress.monthly) + "</div>" : "");
        var interest = money(o.total_interest_student) + (o.stress ? '<div class="src">保守 ' + money(o.stress.total_interest_student) + "</div>" : "");
        var d = o.stress ? o.stress.dsr : o.dsr;
        var notes = o.notes.map(function (n) { return "<li>" + esc(n) + "</li>"; }).join("") +
          "<li>公式：" + esc(o.formula) + "</li>" +
          "<li>來源：" + link(o.source_url, o.source_label) + "，" + esc(o.updated_at) + " 查核。</li>";
        // 手機上表格改成一張卡片，data-label 是每格的欄名。
        return '<tr><td class="lt-rank" data-label="排名">' + esc(o.rank) + '</td><td class="lt-name" data-label="方案"><span class="lt-rank-badge">' + esc(o.rank) + '</span><span class="line-name">' + esc(o.name) + '</span> <span class="tag">' + esc(o.provider_type) + "</span>" +
          '<details class="row-more"><summary title="說明與來源" aria-label="說明與來源">i</summary><ul class="more-list src">' + notes + "</ul></details></td>" +
          '<td class="num" data-label="比較金額">' + money(o.loan_amount) + (o.max_loan_twd > o.loan_amount ? '<div class="src">最多可借 ' + money(o.max_loan_twd) + "</div>" : "") +
          (o.shortfall_twd > 0 ? '<div class="src">只靠它還缺 ' + money(o.shortfall_twd) + "</div>" : "") + "</td>" +
          '<td class="num" data-label="年利率">' + rate + "</td>" +
          '<td class="num" data-label="寬限期每月">' + grace + "</td>" +
          '<td class="num" data-label="攤還月付">' + monthly + "</td>" +
          '<td class="num" data-label="學生總利息">' + interest + "</td>" +
          '<td data-label="負擔比">' + dsrTag(d) + (d.dsr === null ? "" : '<div class="src">' + (o.stress ? "保守 " : "") + esc(Math.round(d.dsr * 1000) / 10) + "%</div>") + "</td></tr>";
      }).join("");
      var excluded = cmp.excluded.map(function (x) {
        return '<p class="fine"><span class="tag bad">不符資格</span> ' + esc(x.name) + "：" + esc(x.reasons.join("")) + "</p>";
      }).join("");
      return head + '<p class="fine">' + label + " " + esc(cmp.ranking_basis) + "</p>" + excluded +
        '<div class="g-scroll scenario-table loan-wrap"><table class="loan-table"><thead><tr><th>#</th><th>方案</th><th class="num">比較金額</th><th class="num">年利率</th>' +
        '<th class="num">寬限期每月</th><th class="num">攤還月付</th><th class="num">學生總利息</th><th>負擔比</th></tr></thead><tbody>' + rows + "</tbody></table></div>" +
        '<p class="fine">' + esc(cmp.note) + " 燈號：≤20% 綠、≤30% 黃、其餘紅，用攤還月付判斷；寬限期只繳息，每月金額比攤還期低，" +
        "所以另外列出佔月收入的比例。在學期間通常沒有收入，寬限期利息多半要由家庭先負擔。</p></article>";
    }

    // 固定 7 步流程（照 agent_c）跑一次這個方案，得到共用信封；E 沒放行時只回 insufficient。
    function cEnvelope(model) {
      var key = (model.programme && model.programme.program_id) || $("preset").value;
      return CPipeline.runC(CPipeline.requestFromPublished([{
        key: key,
        published: model.published,
        released: !!model.summary.complete,
        hold: model.scenario.complete ? "E 審查不是 PASS，確定值先不輸出" : null,
        courseMonths: numOrNull($("course-months").value),
      }], {
        plan_id: "plan-" + key,
        livingMonths: numOrNull($("living-months").value),
        familyIncomeTwd: numOrNull($("family-income").value),
        siblingsAbroad: $("siblings").checked ? 2 : 0,
        loanRateOverrides: pageRateOverrides(),
      }), { now: model.published.snapshot && model.published.snapshot.published_at });
    }

    // 每個數字的公式與出處：列出這次用到的 fin-calc 工具。
    function provenanceCard(model, run) {
      var school = run.envelope && run.envelope.payload.schools[0];
      var rows = [];
      function row(tool, what, formula, src, updated) {
        rows.push("<tr><td><code>" + esc(tool) + "</code></td><td>" + esc(what) + "</td><td>" + esc(formula) + "</td><td>" +
          (src ? link(src, "來源") : '<span class="tag assumption">純計算</span>') + (updated ? '<div class="src">' + esc(String(updated).slice(0, 10)) + "</div>" : "") + "</td></tr>");
      }
      if (school && school.status === "ok") {
        var cost = school.cost_breakdown;
        row("fx_rate", "匯率 " + school.fx.rate, school.fx.fx_snapshot_id ? "快照 " + school.fx.fx_snapshot_id : "學生自填的假設", null, school.fx.as_of);
        row("cost_calc", "總成本 " + money(cost.total_cost_twd), cost.formula, cost.source_url, cost.updated_at);
        row("gap_calc", "缺口 " + money(school.gap_twd) + "、建議貸款 " + money(school.loan_amount), school.gap_calc.formula, null, school.gap_calc.updated_at);
        school.loans.forEach(function (o) {
          row("loan_match", o.name + " 月付 " + money(o.monthly), o.formula, o.source_url, o.updated_at);
        });
        row("scenario_sim", school.scenarios.length + " 個壓力情境", "每個情境以 cost_calc → gap_calc → amortize → dsr 重算", null, null);
      } else if (school) {
        rows.push('<tr><td colspan="4">' + esc(school.note) + "</td></tr>");
      }
      if (school && school.fx_settlement) {
        row("fx_settlement", "結匯 " + money(school.fx_settlement.suggested_amount_twd), school.fx_settlement.formula + "。" + school.fx_settlement.basis, null, school.fx_settlement.updated_at);
      }
      var check = "";
      if (school && school.status === "ok" && model.summary.final_total_twd !== null) {
        var same = Math.abs(school.total_cost_twd - model.summary.final_total_twd) <= 1;
        check = '<p class="fine">' + (same ? '<span class="tag ok">核對一致</span>' : '<span class="tag bad">核對不一致</span>') +
          " 工具層 cost_calc 與頁面計算器的總成本" + (same ? "相同（差 1 元以內是捨入）。" : "不同，請回報。") + "</p>";
      }
      return '<details class="card more-card"><summary>計算出處（fin-calc 工具）</summary>' +
        '<p class="fine">照 agent_c 的 MCP 工具介面：每個數字都由唯讀工具算出，附公式與來源。網站沒有真的伺服器，工具在瀏覽器裡執行。</p>' + check +
        '<div class="g-scroll"><table class="fee-table"><thead><tr><th>工具</th><th>結果</th><th>公式</th><th>出處</th></tr></thead><tbody>' + rows.join("") + "</tbody></table></div></details>";
    }

    function renderC(model) {
      var programme = model.programme || B.buildOutput($("preset").value);
      var ihs = C.ihsAmountGbp($("course-months").value);
      $("ihs").value = ihs.amount === null ? "待確認" : String(ihs.amount);
      $("visa-fee").value = String(C.VISA_FEE_OUTSIDE_GBP);
      if (!model.ok) {
        $("c-results").innerHTML = '<div class="banner bad">' + esc(model.error) + "</div>";
        return;
      }
      var plan = model.plan;
      var scenario = model.scenario;
      var review = model.review;
      // 跟 A 頁一樣：確定值只從 A.summarize（已套 E 審查）拿，不直接讀 scenario。
      var summary = model.summary;
      var banner;
      if (summary.complete) {
        banner = '<div class="banner ok">必要費用都有金額。下面的確定總額仍是這組假設下的試算，不是學校或銀行報價。正式 Demo 尚未放行。</div>';
      } else if (scenario.complete) {
        var why = review.blockers.map(function (item) {
          return esc(item.name) + "：" + esc(E.presentLine(findLine(plan, item.id) || {}).reason || item.code);
        }).join("；");
        banner = '<div class="' + verdictClass(review.verdict) + '">金額都填了，但 E 審查是「' + esc(review.verdict) + "」，所以確定總額、確定缺口、建議貸款都空著。" +
          esc(review.note) + (why ? "原因：" + why : "") + "</div>";
      } else {
        banner = '<div class="banner">還有待確認項目，所以確定總額、確定缺口、建議貸款都空著。照下面「下一步」補齊就會算出來。</div>';
      }
      var rejectedNote = (model.published.rejected || []).map(function (item) {
        return '<div class="banner bad">「' + esc(item.name) + "」被契約檢查拒收：" + esc(item.reason) + "。這一筆先當待確認，不計入總額；改好欄位就會重算。</div>";
      }).join("");
      var depositLine = "待付學費餘額：";
      if (!plan.deposit || plan.deposit.balanceDue === null) depositLine += "尚未確認";
      else depositLine += money(plan.deposit.balanceDue, "GBP") + "（訂金" + (plan.deposit.paid ? "已付" : "未付") + "）。總學費不因訂金改變。";
      var loanLine = "";
      if (summary.complete && summary.monthly_payment_twd !== null) {
        var graceText = "";
        if (plan.graceMonths > 0 && summary.grace_interest_student_monthly_twd !== null) {
          graceText = "寬限期 " + esc(plan.graceMonths) + " 個月每月只繳息 " + money(summary.grace_interest_student_monthly_twd) +
            (plan.subsidyShare > 0 ? "（已扣教育部補貼 " + (plan.subsidyShare === 1 ? "全額" : "一半") + "）" : "") + "，之後";
        }
        loanLine = '<p class="muted">' + esc(plan.loanProduct || "貸款") + "：" + graceText +
          esc(plan.termMonths) + " 期每月 " + money(summary.monthly_payment_twd) +
          "（年利率 " + pctText(plan.graceRate) + "／" + pctText(plan.annualRate) + "）" +
          (plan.burdenPercent === null ? "" : "，負擔比 " + plan.burdenPercent + "% " + dsrTag(C.dsrLight(plan.burdenPercent))) + "。不保證核貸。</p>";
      }
      var loanNotes = (plan.loanNotes || []).map(function (note) {
        return '<div class="banner bad">' + esc(note) + "</div>";
      }).join("");
      // 第四張卡：確定時是建議貸款；還有待確認時改放暫估缺口（已知小計已經在第一張，不重複放暫估總額）。
      var lastLabel = "建議貸款（假設）";
      var lastValue = summary.loan_amount_twd === null ? "尚未確定" : money(summary.loan_amount_twd);
      if (!summary.complete && summary.reference_only) {
        lastLabel = "暫估缺口（不是確定值）";
        lastValue = money(summary.reference_only.gap);
      }
      var shown = scenarioForDisplay(scenario, summary, review);
      var cRun = cEnvelope(model);
      var jsonTitle = shown === scenario ? "交給 A 的情境 JSON" : "情境 JSON（E 還沒放行，確定值先遮成 null）";
      $("c-results").innerHTML = banner + rejectedNote + loanNotes +
        '<div class="kpis"><div class="kpi"><span>已知小計</span><strong>' + money(summary.known_subtotal_twd) + "</strong></div>" +
        '<div class="kpi alt"><span>確定總額</span><strong>' + (summary.final_total_twd === null ? "尚未確定" : money(summary.final_total_twd)) + "</strong></div>" +
        '<div class="kpi alt"><span>確定缺口</span><strong>' + (summary.confirmed_gap_twd === null ? "尚未確定" : money(summary.confirmed_gap_twd)) + "</strong></div>" +
        '<div class="kpi warn"><span>' + lastLabel + "</span><strong>" + lastValue + "</strong></div></div>" +
        nextStepsCard(model) +
        '<article class="card"><h3>費用明細</h3><p class="fine">' + esc(depositLine) + "</p>" + fxLine(plan) + settlementLine(plan, programme) + loanLine + feeTable(plan) + "</article>" +
        loanCompareCard(model) +
        scenarioSection(model) +
        provenanceCard(model, cRun) +
        '<details class="card more-card"><summary>' + jsonTitle + '</summary><pre class="json">' + esc(JSON.stringify(shown, null, 2)) + "</pre></details>" +
        '<details class="card more-card"><summary>共用信封 c_result（' + esc(cRun.state) + (cRun.envelope ? "・" + esc(cRun.envelope.status) : "") + '）</summary><pre class="json">' +
        esc(JSON.stringify(cRun.envelope || cRun, null, 2)) + "</pre></details>" +
        '<details class="card more-card"><summary>IHS 怎麼算</summary><p class="fine">' + esc(ihs.reason || "") + "</p></details>";
      $("tuition-src").innerHTML = programme && programme._tuitionEdited
        ? "你改過學費，這格改標假設，不再掛校方公布價。"
        : "來源：" + link(programme.tuition.source.url, programme.tuition.source.label) + "。";
      $("deposit-src").innerHTML = programme && programme._depositEdited
        ? "你改過訂金，這格改標假設。訂金仍不另加總成本。"
        : "來源：" + link(programme.deposit.source.url, programme.deposit.source.label) + "。已含在學費裡。";
    }

    return {
      renderC: renderC,
      scenarioForDisplay: scenarioForDisplay,
      nextStepsCard: nextStepsCard,
      loanCompareCard: loanCompareCard,
      fxLine: fxLine,
    };
  }

  return { create: create };
});
