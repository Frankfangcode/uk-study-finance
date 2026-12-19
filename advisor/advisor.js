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
  // 五個 agent 是五隻動物；說法給完全不懂的人看
  var CREW = [
    { agent: "A", kind: "shiba", name: "小柴", job: "帶路、問你資料、最後整理給你看" },
    { agent: "B", kind: "owl", name: "貓頭鷹", job: "幫你挑學校、看獎學金" },
    { agent: "C", kind: "squirrel", name: "松鼠", job: "算總共要花多少、還差多少、要不要借錢" },
    { agent: "D", kind: "pigeon", name: "信鴿", job: "學費怎麼匯過去、生活費怎麼刷比較省" },
    { agent: "E", kind: "turtle", name: "烏龜", job: "檢查大家有沒有說錯，沒問題才給你看" },
  ];
  var BY_AGENT = {};
  CREW.forEach(function (c) { BY_AGENT[c.agent] = c; });
  var WORK_LINE = {
    A: "小柴在看你的回答", B: "貓頭鷹在查學校和獎學金", C: "松鼠在算錢", D: "信鴿在比付款方式", E: "烏龜在檢查有沒有說錯",
  };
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

  function face(kind, happy) {
    var f = el("span", "critter-face" + (happy ? " happy" : ""));
    f.setAttribute("data-kind", kind);
    f.setAttribute("aria-hidden", "true");
    return f;
  }

  function addMessage(m, stay) {
    var li = el("li", "adv-msg " + (m.role === "user" ? "me" : "ai"));
    var body = li;
    if (m.role !== "user") {
      li.appendChild(face("shiba"));
      body = el("div", "adv-bubble");
      li.appendChild(body);
    }
    if (m.text) {
      m.text.split("\n").forEach(function (line) { body.appendChild(el("p", null, line)); });
    }
    if (m.ui && m.role !== "user") body.appendChild(renderUi(m.ui));
    $("log").appendChild(li);
    if (stay !== true) li.scrollIntoView({ behavior: "smooth", block: "end" });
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
    var waiting = el("li", "adv-msg ai adv-wait");
    waiting.appendChild(face("shiba"));
    var wb = el("div", "adv-bubble");
    wb.appendChild(el("p", null, "小柴想一下…"));
    waiting.appendChild(wb);
    $("log").appendChild(waiting);
    waiting.scrollIntoView({ behavior: "smooth", block: "end" });
    stageShow("A", "think", "小柴在看你的回答");
    var slow = setTimeout(function () {
      wb.firstChild.textContent = "這一步要查比較多資料，大約要 10 到 30 秒，請等我一下";
    }, 3500);
    var before = lastTrace;
    try {
      var out = await post("/api/turn", { plan_id: planId, input: input });
      clearTimeout(slow);
      waiting.remove();
      out.messages.filter(function (m) { return !(m.role === "user" && input.type === "message"); }).forEach(function (m) { addMessage(m); });
      renderPlan(out.plan);
      replay(out.plan, before);
    } catch (err) {
      clearTimeout(slow);
      waiting.remove();
      stageShow("A", "idle", "出了點問題，可以再試一次");
      addMessage({ role: "assistant", text: "出了點問題：" + err.message });
    } finally {
      setBusy(false);
      $("say").focus({ preventScroll: true });
    }
  }

  // ---------- 右邊：協作進度 ----------

  // ---------- 右邊：舞台（正在做事的動物）與隊伍 ----------
  var stage = { agent: null, pet: null, timer: 0 };
  var lastTrace = 0;
  var crewStatus = { A: "work", B: "wait", C: "wait", D: "wait", E: "wait" };

  function stageShow(agent, mood, line) {
    var who = BY_AGENT[agent];
    var host = $("stage-pet");
    $("stage-name").textContent = who.name;
    $("stage-line").textContent = line || WORK_LINE[agent];
    host.setAttribute("data-kind", who.kind);
    host.setAttribute("data-mood", mood);
    if (stage.agent !== agent) {
      if (stage.pet && stage.pet.destroy) stage.pet.destroy();
      stage.pet = null;
      host.textContent = "";
      if (window.Critters3D) stage.pet = window.Critters3D.mount(host, who.kind, { size: 132, yaw: who.kind === "squirrel" ? -.3 : .25 });
      if (!stage.pet) {
        var still = el("span", "stage-still");
        still.setAttribute("aria-hidden", "true");
        host.appendChild(still);
      }
      stage.agent = agent;
      host.classList.remove("enter"); void host.offsetWidth; host.classList.add("enter");
    }
    if (stage.pet) stage.pet.set(mood === "work" ? "work" : mood === "happy" ? "happy" : mood === "think" ? "think" : "idle");
  }

  function renderCrew() {
    var ol = $("crew");
    ol.textContent = "";
    CREW.forEach(function (c) {
      var st = crewStatus[c.agent];
      var li = el("li", "crew-mate s-" + st);
      li.appendChild(face(c.kind, st === "done"));
      var t = el("div");
      t.appendChild(el("strong", null, c.name));
      t.appendChild(el("span", "src", c.job));
      li.appendChild(t);
      li.appendChild(el("span", "crew-pill", st === "work" ? "工作中" : st === "done" ? "完成" : "待命"));
      ol.appendChild(li);
    });
  }

  // 回覆回來之後，照這一輪真的發生的順序重播一次：誰被派工、誰審查（只演真的有做的步驟）
  function replay(plan, from) {
    var steps = (plan.trace || []).slice(from);
    var seq = [];
    steps.forEach(function (t) {
      if (t.step === "dispatch") String(t.detail || "").split(/[、,\s]+/).forEach(function (a) { if (BY_AGENT[a] && seq.indexOf(a) === -1) seq.push(a); });
      if (t.step === "review" && seq.indexOf("E") === -1) seq.push("E");
    });
    clearTimeout(stage.timer);
    var finish = function () {
      if (plan.state === "PRESENT") stageShow("A", "happy", "結果整理好了，在下面");
      else if (plan.state === "HUMAN") stageShow("A", "idle", "已經幫你轉給真人專員");
      else stageShow("A", "idle", plan.state === "CONSENT" ? "等你選一下" : "換你說說看");
    };
    if (!seq.length) { finish(); return; }
    seq.forEach(function (a) { crewStatus[a] = "wait"; });
    renderCrew();
    var i = 0;
    var next = function () {
      if (i > 0) { crewStatus[seq[i - 1]] = "done"; }
      if (i >= seq.length) { crewStatus.A = "done"; renderCrew(); finish(); return; }
      crewStatus[seq[i]] = "work"; renderCrew();
      stageShow(seq[i], "work");
      i += 1;
      stage.timer = setTimeout(next, matchMedia("(prefers-reduced-motion: reduce)").matches ? 250 : 1100);
    };
    next();
  }

  function renderPlan(plan) {
    lastTrace = (plan.trace || []).length;
    if (plan.state === "PROFILE" || plan.state === "CONSENT" || plan.state === "INTAKE") crewStatus.A = "work";
    renderCrew();
    var tr = $("trace");
    tr.textContent = "";
    (plan.trace || []).forEach(function (t) {
      var text = (STEP_TEXT[t.step] || t.step) + (t.step === "dispatch" ? " " + t.detail : t.detail && typeof t.detail === "string" ? "：" + t.detail : "");
      tr.appendChild(el("li", null, t.at.slice(11, 19) + "　" + text));
    });
    $("trace-count").textContent = (plan.trace || []).length + " 筆・第 " + plan.revision + " 版";
  }

  // ---------- 右邊：結果 ----------

  function section(title, agent, plain) {
    var s = el("section", "card adv-sec");
    var h = el("div", "adv-sec-head");
    if (agent) h.appendChild(face(BY_AGENT[agent].kind, true));
    var t = el("div");
    t.appendChild(el("h3", null, title));
    if (plain) t.appendChild(el("p", "src", plain));
    h.appendChild(t);
    s.appendChild(h);
    return s;
  }

  function renderReport(r, review) {
    var box = $("report");
    box.textContent = "";
    box.hidden = false;
    var head = section("小柴幫你整理好了", "A", "先看這段，細節在下面每一隻動物的區塊");
    head.appendChild(el("p", null, r.narrative));
    head.appendChild(el("p", "src", r.profile_summary));
    box.appendChild(head);

    var tiers = [["reach", "夢幻"], ["match", "適中"], ["safety", "保底"], ["pending", "待確認"]];
    var list = section("貓頭鷹挑的學校", "B", "依你的成績和學校公布的門檻分四組，點一下學校可以看理由和獎學金");
    var legend = el("dl", "adv-legend");
    [["夢幻", "成績剛好過門檻，有機會但競爭大"], ["適中", "比門檻高 3 到 8 分，比較穩"], ["保底", "比門檻高 8 分以上"], ["待確認", "學校沒公布台灣學生的門檻，要再確認"]].forEach(function (x) {
      legend.appendChild(el("dt", null, x[0])); legend.appendChild(el("dd", null, x[1]));
    });
    list.appendChild(legend);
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
      var fin = section("松鼠算的錢", "C", "總成本＝學費加生活費加簽證和健保；缺口＝總成本減掉你和家裡能出的錢");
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
      var pd = section("信鴿的付款建議", "D", "學費怎麼匯過去、生活費怎麼刷比較不吃手續費");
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

    var time = section("接下來要做的事", "A", "照日期排好，日期待確認的以學校公告為準");
    var seen = {};
    var items = [];
    (r.candidates || []).forEach(function (c) { (c.timeline || []).forEach(function (t) { var k = t.task; if (!seen[k]) { seen[k] = 1; items.push(t); } }); });
    items.sort(function (a, b) { return String(a.date || "9999").localeCompare(String(b.date || "9999")); }).slice(0, 12).forEach(function (t) {
      time.appendChild(el("p", null, (t.date || "日期待確認") + "　" + t.task));
    });
    box.appendChild(time);

    var rv = section("烏龜檢查過了", "E", "烏龜會擋掉保證過件、推銷保單這類說法，也會補上你該知道的提醒");
    rv.appendChild(el("p", null, "檢查結果：" + (review.status === "PASS" ? "通過" : review.status) + (review.retry_count ? "（退回修改 " + review.retry_count + " 次後通過）" : "")));
    rv.appendChild(el("p", "src", "檢查紀錄編號 " + review.audit_log_id));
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

  function welcome() {
    var li = el("li", "adv-hello");
    var head = el("div", "adv-hello-head");
    head.appendChild(face("shiba", true));
    var ht = el("div");
    ht.appendChild(el("h2", null, "我是小柴，帶你算出去英國讀碩士要準備多少錢"));
    ht.appendChild(el("p", "src", "大約 3 到 5 分鐘・不確定的地方說「不知道」就好・資料只用在這次試算"));
    head.appendChild(ht);
    li.appendChild(head);
    var how = el("ol", "adv-how");
    ["你用自己的話說說：讀哪裡、成績多少、想讀什麼、預算大概多少", "我們五隻分頭查：挑學校、算錢、比付款方式，最後檢查有沒有說錯", "你拿到一份清單：可以申請哪些學校、總共要多少錢、還差多少"].forEach(function (t) { how.appendChild(el("li", null, t)); });
    li.appendChild(how);
    var team = el("ul", "adv-hello-team");
    CREW.forEach(function (c) {
      var m = el("li");
      m.appendChild(face(c.kind));
      m.appendChild(el("strong", null, c.name));
      m.appendChild(el("span", "src", c.job));
      team.appendChild(m);
    });
    li.appendChild(team);
    $("log").appendChild(li);
  }

  async function start() {
    $("log").textContent = "";
    $("report").hidden = true;
    planId = null;
    crewStatus = { A: "work", B: "wait", C: "wait", D: "wait", E: "wait" };
    stageShow("A", "idle", "先選一下資料怎麼用，我們就開始");
    welcome();
    setBusy(true);
    try {
      var out = await post("/api/session");
      planId = out.plan.plan_id;
      // 剛打開時停在最上面：先讓人看到小柴的介紹，不要一載入就捲走
      out.messages.forEach(function (m) { addMessage(m, true); });
      renderPlan(out.plan);
      if (!out.model_available) addMessage({ role: "assistant", text: "現在 AI 連不上（伺服器沒有設定金鑰），我先改成一題一題問你。" }, true);
      window.scrollTo(0, 0);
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
