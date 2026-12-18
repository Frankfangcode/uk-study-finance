/* 和顧問聊：多 agent 系統的前端。所有字串都用 textContent 放進畫面，不當 HTML 解讀。 */
(function () {
  "use strict";

  var STATES = [
    { id: "CONSENT", label: "授權", agent: "A", note: "說明資料用途、分級同意" },
    { id: "PROFILE", label: "了解你", agent: "A", note: "從對話整理畫像、缺什麼才追問" },
    { id: "RUN_B", label: "選校與獎學金", agent: "B", note: "成績換算、篩選、分三層、獎學金判定" },
    { id: "RUN_C", label: "成本與貸款", agent: "C", note: "總成本、缺口、貸款與情境" },
    { id: "RUN_D", label: "付款工具", agent: "D", note: "學費怎麼匯、生活費怎麼刷、保險" },
    { id: "REVIEW", label: "合規審查", agent: "E", note: "R-01～R-13，退件會退回對應 agent" },
    { id: "PRESENT", label: "給你結果", agent: "A", note: "彙整報告、可以改條件或追問" },
  ];
  var ORDER = STATES.map(function (s) { return s.id; });
  var STEP_TEXT = { consent: "A 記錄授權", ask: "A 追問", dispatch: "派工給", review: "E 審查", revision: "A 改版重算", human: "轉真人", narrative_rejected: "A 串場說明的數字沒對上，改用固定句型", answer_rejected: "回答的數字沒對上，不回答", extract_failed: "抽取失敗，改用規則解析" };

  var planId = null;
  var busy = false;
  var $ = function (id) { return document.getElementById(id); };

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }
  function money(n) { return n === null || n === undefined ? "待確認" : "NT$" + Math.round(n).toLocaleString("en-US"); }
  function gbp(n) { return n === null || n === undefined ? "待確認" : "£" + Number(n).toLocaleString("en-GB"); }

  function setBusy(on) {
    busy = on;
    $("say").disabled = on || !planId;
    $("send").disabled = on || !planId;
    document.body.classList.toggle("adv-busy", on);
  }

  async function post(path, body) {
    var res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    var json = await res.json().catch(function () { return { error: "伺服器回應格式錯誤" }; });
    if (!res.ok) throw new Error(json.error || "伺服器錯誤");
    return json;
  }

  // ---------- 對話 ----------

  function addMessage(m) {
    var li = el("li", "adv-msg " + (m.role === "user" ? "me" : "ai"));
    if (m.text) {
      m.text.split("\n").forEach(function (line) { li.appendChild(el("p", null, line)); });
    }
    if (m.ui && m.role !== "user") li.appendChild(renderUi(m.ui));
    $("log").appendChild(li);
    li.scrollIntoView({ behavior: "smooth", block: "end" });
  }

  function renderUi(ui) {
    var box = el("div", "adv-ui");
    if (ui.type === "consent") {
      ui.options.forEach(function (o) {
        var b = el("button", "g-option adv-choice");
        b.type = "button";
        b.appendChild(el("span", "g-option-t", o.label));
        if (o.note) b.appendChild(el("span", "g-option-s", o.note));
        b.addEventListener("click", function () { lockUi(box); turn({ type: "consent", level: ui.level, choice: o.id }, o.label); });
        box.appendChild(b);
      });
    } else if (ui.type === "questions" && ui.fields && ui.fields.length) {
      var hint = el("p", "src", "也可以直接填在這裡：");
      box.appendChild(hint);
      var shown = 0;
      ui.fields.forEach(function (f) {
        if (/grade|countries|field_tags|intake|university|department|family_income_band/.test(f.path)) return; // 這些用說的比較準
        var row = el("form", "adv-field");
        var input = el("input");
        input.type = "number"; input.inputMode = "numeric"; input.placeholder = f.label + "（台幣）";
        input.setAttribute("aria-label", f.label);
        var b = el("button", "btn secondary", "填入");
        b.type = "submit";
        row.appendChild(input); row.appendChild(b);
        row.addEventListener("submit", function (e) {
          e.preventDefault();
          var v = Number(input.value);
          if (!isFinite(v) || input.value === "") return;
          turn({ type: "field", path: f.path, value: v }, f.label + "：" + money(v));
        });
        box.appendChild(row);
        shown += 1;
      });
      if (!shown) hint.remove(); // 這一題沒有輸入框（學校、科系、領域這類用說的比較準），就不要叫學生去填
    } else if (ui.type === "report") {
      renderReport(ui.report, ui.review);
      var go = el("button", "btn secondary", "看完整結果");
      go.type = "button";
      go.addEventListener("click", function () { $("report").scrollIntoView({ behavior: "smooth" }); });
      box.appendChild(go);
    } else if (ui.type === "human") {
      box.appendChild(el("p", "src", "轉介單 " + ui.ticket.id + "：" + ui.ticket.reason));
    } else if (ui.type === "answer") {
      box.appendChild(el("p", "src", "用到的工具：" + (ui.tools_used.join("、") || "沒有")));
    }
    return box;
  }

  function lockUi(box) { box.querySelectorAll("button").forEach(function (b) { b.disabled = true; }); }

  async function turn(input, echo) {
    if (busy || !planId) return;
    if (echo) addMessage({ role: "user", text: echo });
    setBusy(true);
    var waiting = el("li", "adv-msg ai adv-wait", "思考中…");
    $("log").appendChild(waiting);
    try {
      var out = await post("/api/turn", { plan_id: planId, input: input });
      waiting.remove();
      out.messages.filter(function (m) { return !(m.role === "user" && input.type === "message"); }).forEach(addMessage);
      renderPlan(out.plan);
    } catch (err) {
      waiting.remove();
      addMessage({ role: "assistant", text: "出了點問題：" + err.message });
    } finally {
      setBusy(false);
      $("say").focus();
    }
  }

  // ---------- 右邊：協作進度 ----------

  function renderPlan(plan) {
    var current = plan.state === "AGGREGATE" ? "REVIEW" : plan.state === "REVISION" ? "RUN_B" : plan.state;
    var idx = ORDER.indexOf(current);
    var ol = $("states");
    ol.textContent = "";
    STATES.forEach(function (s, i) {
      var li = el("li", "adv-state" + (i < idx ? " done" : i === idx ? " current" : ""));
      li.appendChild(el("span", "adv-agent a-" + s.agent, s.agent));
      var t = el("div");
      t.appendChild(el("strong", null, s.label));
      t.appendChild(el("span", "src", s.note));
      li.appendChild(t);
      ol.appendChild(li);
    });
    if (plan.state === "HUMAN") ol.appendChild(el("li", "adv-state current", "已轉真人專員"));
    var tr = $("trace");
    tr.textContent = "";
    (plan.trace || []).forEach(function (t) {
      var text = (STEP_TEXT[t.step] || t.step) + (t.step === "dispatch" ? " " + t.detail : t.detail && typeof t.detail === "string" ? "：" + t.detail : "");
      tr.appendChild(el("li", null, t.at.slice(11, 19) + "　" + text));
    });
    $("trace-count").textContent = (plan.trace || []).length + " 筆・第 " + plan.revision + " 版";
  }

  // ---------- 右邊：結果 ----------

  function section(title) {
    var s = el("section", "card adv-sec");
    s.appendChild(el("h3", null, title));
    return s;
  }

  function renderReport(r, review) {
    var box = $("report");
    box.textContent = "";
    box.hidden = false;
    var head = section("你的規劃");
    head.appendChild(el("p", null, r.narrative));
    head.appendChild(el("p", "src", r.profile_summary));
    box.appendChild(head);

    var tiers = [["reach", "夢幻"], ["match", "適中"], ["safety", "保底"], ["pending", "待確認"]];
    var list = section("選校清單（B）");
    tiers.forEach(function (t) {
      var items = (r.candidates || []).filter(function (c) { return c.tier === t[0]; });
      if (!items.length) return;
      list.appendChild(el("h4", "adv-tier t-" + t[0], t[1] + "　" + items.length + " 個"));
      items.forEach(function (c) { list.appendChild(candidateCard(c, r)); });
    });
    if ((r.presessional || []).length) {
      list.appendChild(el("h4", "adv-tier", "需讀語言先修課　" + r.presessional.length + " 個"));
      r.presessional.forEach(function (c) { list.appendChild(candidateCard(c, r)); });
    }
    (r.relax_log || []).forEach(function (x) { list.appendChild(el("p", "src", "第 " + x.round + " 輪" + x.label + "（放寬前主清單 " + x.before + " 個）")); });
    if ((r.excluded || []).length) {
      var ex = el("details", "g-more");
      ex.appendChild(el("summary", null, "沒有列入的學程 " + r.excluded.length + " 個"));
      var body = el("div", "g-more-body");
      r.excluded.forEach(function (e) { body.appendChild(el("p", "src", e.school_name_zh + " " + e.program_name_zh + "：" + e.reasons.join("；"))); });
      ex.appendChild(body);
      list.appendChild(ex);
    }
    box.appendChild(list);

    if (r.finance) {
      var fin = section("成本、缺口與貸款（C）");
      (r.finance.schools || []).forEach(function (s) {
        var row = el("div", "adv-fin");
        row.appendChild(el("strong", null, s.university + "　" + s.program));
        if (s.status === "ok") {
          row.appendChild(el("p", null, (s.conditional ? "條件試算（校保依你自報）" : "確定試算") + "：總成本 " + money(s.total_cost_twd) + "，缺口 " + money(s.gap_twd) + "，建議貸款 " + money(s.loan_amount)));
          (s.loans || []).slice(0, 2).forEach(function (l) { row.appendChild(el("p", "src", l.name + "：可能符合條件，寬限期後每月約 " + money(l.monthly_payment || (l.amortize && l.amortize.monthly_payment)) + "，實際以銀行審核為準")); });
        } else if (s.reference) {
          row.appendChild(el("p", null, "確定值尚未確定（校方強制保險待確認）。參考：不含校保的小計 " + money(s.reference.total_cost_twd) + "，預估缺口 " + money(s.reference.gap_twd)));
          row.appendChild(el("p", "src", "知道學校有沒有要求保險的話，跟我說學校和金額，附上學校網址或回信日期"));
        } else row.appendChild(el("p", null, s.note || "資料不足"));
        fin.appendChild(row);
      });
      if (r.finance.explanation) fin.appendChild(el("p", "src", r.finance.explanation));
      box.appendChild(fin);
    }

    if (r.products) {
      var pd = section("付款工具（D）");
      (r.products.schools || []).forEach(function (s) {
        var row = el("div", "adv-fin");
        row.appendChild(el("strong", null, s.university));
        row.appendChild(el("p", null, "學費約 " + money(s.remittance.tuition_twd_est) + "：" + s.remittance.note + (s.remittance.declaration_required ? "；單筆結匯達 50 萬要填申報書" : "")));
        if (s.cards && s.cards.replan) row.appendChild(el("p", "src", s.cards.replan.reason + "；可以改用：" + s.cards.replan.options.map(function (o) { return o.label; }).join("／")));
        if (s.fx_plan) row.appendChild(el("p", "src", "生活費 " + gbp(s.fx_plan.need_gbp) + "：一次換約 " + money(s.fx_plan.lump_sum_twd) + "；分 3 批換，英鎊一路漲約 " + money(s.fx_plan.split_three_twd.rising) + "、一路跌約 " + money(s.fx_plan.split_three_twd.falling)));
        pd.appendChild(row);
      });
      pd.appendChild(el("p", "src", r.products.insurance.referral));
      box.appendChild(pd);
    }

    var time = section("時程待辦");
    var seen = {};
    var items = [];
    (r.candidates || []).forEach(function (c) { (c.timeline || []).forEach(function (t) { var k = t.task; if (!seen[k]) { seen[k] = 1; items.push(t); } }); });
    items.sort(function (a, b) { return String(a.date || "9999").localeCompare(String(b.date || "9999")); }).slice(0, 12).forEach(function (t) {
      time.appendChild(el("p", null, (t.date || "日期待確認") + "　" + t.task));
    });
    box.appendChild(time);

    var rv = section("合規審查（E）");
    rv.appendChild(el("p", null, "審查結果：" + (review.status === "PASS" ? "通過" : review.status) + "　稽核編號 " + review.audit_log_id + (review.retry_count ? "（退件 " + review.retry_count + " 次後通過）" : "")));
    (review.disclosures || []).forEach(function (d) { rv.appendChild(el("p", "src", d)); });
    (r.reminders || []).forEach(function (d) { rv.appendChild(el("p", "src", d)); });
    box.appendChild(rv);
  }

  // 學程一多（現在約 30 個候選），全部展開要滑很久：每個學程先只顯示一行，點開才看理由、獎學金與提醒。
  function candidateCard(c) {
    var card = el("details", "adv-cand");
    var head = el("summary");
    head.appendChild(el("strong", null, c.school_name_zh + "　" + c.program_name_zh));
    var brief = [];
    if (c.budget && c.budget.estimate_twd) brief.push("估算 " + money(c.budget.estimate_twd) + (c.budget.status === "over" ? "（超出預算）" : ""));
    if ((c.scholarships || []).some(function (s) { return s.verdict !== "not_eligible"; })) brief.push("有獎學金可看");
    if (brief.length) head.appendChild(el("span", "src adv-brief", brief.join("・")));
    card.appendChild(head);
    card.appendChild(el("p", "src", c.program_name + "・" + c.city + "・" + c.intake + " 入學"));
    if (c.reason) card.appendChild(el("p", null, c.reason));
    if (c.budget && c.budget.estimate_twd) card.appendChild(el("p", "src", "估算 " + money(c.budget.estimate_twd) + (c.budget.status === "over" ? "，超出預算 " + money(c.budget.over_twd) : "，在預算內") + "（學費、生活費、簽證費與 IHS；不含預備金、機票與校保）"));
    var sch = (c.scholarships || []).map(function (s) { return s.name + "：" + s.verdict_label; });
    if (sch.length) card.appendChild(el("p", "src", "獎學金　" + sch.join("；")));
    (c.notes || []).forEach(function (n) { card.appendChild(el("p", "src", n)); });
    if (c.url && /^https:\/\//.test(c.url)) { // 只開 https 連結
      var a = el("a", null, "學程頁");
      a.href = c.url; a.target = "_blank"; a.rel = "noopener";
      card.appendChild(a);
    }
    return card;
  }

  // ---------- 開始 ----------

  async function start() {
    $("log").textContent = "";
    $("report").hidden = true;
    planId = null;
    setBusy(true);
    try {
      var out = await post("/api/session");
      planId = out.plan.plan_id;
      out.messages.forEach(addMessage);
      renderPlan(out.plan);
      if (!out.model_available) addMessage({ role: "assistant", text: "提醒：這台伺服器沒有設定 AI 金鑰，只能用不靠 AI 的一題一題問答。" });
    } catch (err) {
      addMessage({ role: "assistant", text: "連不上本機伺服器（" + err.message + "）。這個頁面要用 npm start 開的本機伺服器打開。" });
    } finally {
      setBusy(false);
    }
  }

  $("compose").addEventListener("submit", function (e) {
    e.preventDefault();
    var text = $("say").value.trim();
    if (!text) return;
    $("say").value = "";
    turn({ type: "message", text: text }, text);
  });
  $("say").addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("compose").requestSubmit(); }
  });
  $("human").addEventListener("click", function () { turn({ type: "human" }, "我想找真人專員"); });
  $("restart").addEventListener("click", start);
  start();
})();
