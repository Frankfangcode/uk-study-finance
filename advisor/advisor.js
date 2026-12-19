/* 留學柴務長：先給結果，邊看邊補。
   首頁只問真正會改變選校的四項（或上傳文件自動帶入）→ 馬上看到選校與費用 → 其他條件都在結果頁的「規劃條件」隨時調整。
   語氣對象是準備申請英國碩士的大學生與應屆畢業生，規則見 DESIGN.md。所有字串都用 textContent 放進畫面，不當 HTML 解讀。 */
(function () {
  "use strict";

  var CREW = {
    A: { kind: "shiba", name: "小柴", open: "問小柴" },
    B: { kind: "owl", name: "貓頭鷹", open: "選校清單", work: "比對入學門檻" },
    C: { kind: "squirrel", name: "松鼠", open: "費用明細", work: "試算總費用" },
    D: { kind: "pigeon", name: "信鴿", open: "付款方式", work: "比較付款方式" },
    E: { kind: "turtle", name: "烏龜", open: "注意事項", work: "核對內容" },
  };
  var TIER = { safety: "保底", match: "適中", reach: "夢幻", pending: "待確認" };
  var TIER_HINT = { safety: "高於門檻 8 分以上", match: "高於門檻 3 到 8 分", reach: "剛達門檻", pending: "門檻未公布" };
  var FIELDS = [["資料科學", "data science"], ["資訊科學", "computer science"], ["商業分析", "business analytics"], ["人工智慧", "artificial intelligence"]];
  var SCALES = [["百分制", "100", "例如 82"], ["GPA 4.3", "4.3", "例如 3.6"], ["GPA 4.0", "4.0", "例如 3.4"]];
  var INTAKES = [["2027 年 9 月", "2027-09"], ["2028 年 9 月", "2028-09"]];

  // 只有想看貸款補助時才會問的兩題
  var Q = {
    "finance.family_income_band": { why: "用於判斷教育部留學貸款的申請資格與利息補助", picks: [["114 萬以下", "<=114萬"], ["114～120 萬", "114-120萬"], ["120～200 萬", "120-200萬"], ["200 萬以上", ">200萬"]] },
    "finance.expected_monthly_income_twd": { why: "用於評估畢業後的還款負擔", money: true, picks: [["4 萬", 40000], ["5 萬", 50000], ["6 萬", 60000], ["8 萬", 80000]] },
  };

  var $ = function (id) { return document.getElementById(id); };
  var still = matchMedia("(prefers-reduced-motion: reduce)");
  var planId = null, busy = false, saved = false, result = null, known = null, trace = [], reopen = null, turnNo = 0, modelReady = true, schools = [];

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }
  function button(cls, text, onClick, sub) {
    var b = el("button", cls, text);
    b.type = "button";
    if (sub) b.appendChild(el("small", null, sub));
    b.addEventListener("click", onClick);
    return b;
  }
  function face(kind, happy) { var f = el("span", "critter-face" + (happy ? " happy" : "")); f.setAttribute("data-kind", kind); f.setAttribute("aria-hidden", "true"); return f; }
  function today() { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function month(t) { var m = String(t || "").match(/^(\d{4})-(\d{2})/); return m ? m[1] + " 年 " + Number(m[2]) + " 月" : ""; }

  async function post(path, body) {
    var res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    var json = await res.json().catch(function () { return {}; });
    if (!res.ok) { var e = new Error(json.error || "連不上伺服器"); e.status = res.status; throw e; }
    return json;
  }

  // 網路閃一下就自己再拿一次；伺服器用 turn_id 認得是同一次，不會重算
  async function sendTurn(input) {
    var body = { plan_id: planId, input: input, turn_id: "t-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10) };
    for (var n = 0; ; n++) {
      try { return await post("/api/turn", body); } catch (err) { if (err.status || n >= 3) throw err; await wait(600 * (n + 1)); }
    }
  }

  // ---------- 主角：一次只有一隻；換的時候動物先動，背景顏色晚一拍 ----------
  var pet = { kind: null, live: null };
  function showPet(kind, mood) {
    document.body.setAttribute("data-who", kind);
    if (pet.kind !== kind) {
      if (pet.live) pet.live.destroy();
      var host = $("pet-body");
      host.textContent = "";
      pet.live = window.Critters3D ? window.Critters3D.mount(host, kind, { size: 208, yaw: .25, alive: true }) : null;
      if (!pet.live) { var img = el("img"); img.alt = ""; img.src = "assets/critters/" + kind + ".webp"; host.appendChild(img); }
      pet.kind = kind;
      host.classList.remove("in"); void host.offsetWidth; host.classList.add("in");
    }
    if (pet.live && mood) pet.live.set(mood);
  }
  // 回彈：手放開時輕輕彈高 4% 就停穩（壓扁在 CSS 的 :active，一碰就有）
  document.addEventListener("pointerup", function (e) {
    var b = e.target.closest && e.target.closest(".pick, .btn, .dock button, .trio button, .chip, .way");
    if (!b || b.disabled || still.matches) return;
    b.animate([{ transform: "translateY(2px) scale(1.015, .94)", easing: "cubic-bezier(.05,.8,.15,1)" }, { transform: "translateY(-1px) scale(.985, 1.04)", offset: .45, easing: "ease-in-out" }, { transform: "none" }], { duration: 300 });
  }, { passive: true });

  // 互動：滑鼠移到哪，動物看到哪；點一下會跳
  document.addEventListener("pointermove", function (e) {
    if (e.movementX || e.movementY) document.body.classList.add("moved");
    if (!pet.live || e.pointerType === "touch" || still.matches) return;
    var r = $("pet").getBoundingClientRect();
    pet.live.turn(Math.max(-.7, Math.min(.7, (e.clientX - r.left - r.width / 2) / 500)), Math.max(-.25, Math.min(.25, -(e.clientY - r.top - r.height / 2) / 900)));
  }, { passive: true });

  // ---------- 換場 ----------
  var sceneNo = 0;
  async function scene(build, opts) {
    opts = opts || {};
    var mine = ++sceneNo, box = $("scene"); document.body.classList.remove("chatting"); $("chat").hidden = true; $("composer").hidden = true; box.hidden = false;
    if (box.childNodes.length && !still.matches) { box.classList.add("leaving"); await wait(110); if (mine !== sceneNo) return; }
    box.textContent = "";
    box.classList.remove("leaving");
    $("stage").classList.toggle("wide", !!opts.wide);
    document.body.classList.remove("moved"); // 換頁後滑鼠還停在原處，等真的移動才顯示滑過效果，免得像已經選好
    build(box);
    var i = 0;
    Array.prototype.forEach.call(box.querySelectorAll("h1, .note, .go, .paper"), function (n) { n.classList.add("step-in"); n.style.setProperty("--i", i++); });
    scrollTo(0, 0);
    var h = box.querySelector("h1"), input = opts.home ? null : box.querySelector("input:not([type=file])");
    if (input && matchMedia("(pointer: fine)").matches) input.focus({ preventScroll: true });
    else if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  }

  function nt(n) { return "NT$" + Math.round(n).toLocaleString("en-US"); }
  function wan(n) { return n > 0 && n < 5000 ? "不到 1 萬" : Math.round(n / 10000).toLocaleString("en-US") + " 萬"; }
  function tens(n) { return n.toLocaleString("en-US") + " 萬"; }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function day(t) { return String(t || "").slice(0, 10).replace(/-/g, "/"); }

  // ---------- 送出：先立刻有反應；伺服器算完，四隻動物依序交棒，再揭曉結果 ----------
  async function turn(input, onText) {
    if (busy || !planId) return;
    busy = true;
    var mine = ++turnNo, seen = trace.length, relay = null, done = false;
    var thinking = setTimeout(function () { act(onText ? "read" : "think"); }, 200);
    (async function watch() {
      await wait(500);
      while (!done && mine === turnNo) {
        try { var p = await post("/api/progress", { plan_id: planId }); if (!done && mine === turnNo && /[BCDE]/.test(p.agent) && !onText) { if (!relay) relay = startRelay(); relay.to(p.agent); } } catch (e) { /* 進度只是輔助，查不到就算了 */ }
        await wait(400);
      }
    })();
    try {
      var out = await sendTurn(input);
      done = true; clearTimeout(thinking);
      if (mine !== turnNo) return; // 已經重新規劃：舊的回應丟掉
      trace = out.plan.trace || []; known = out.plan.known || known;
      var ran = trace.slice(Math.min(seen, trace.length)).map(function (t) { return t.step === "dispatch" ? t.detail : t.step === "review" ? "E" : null; }).filter(Boolean);
      var msgs = out.messages.filter(function (m) { return m.role !== "user"; });
      var report = msgs.map(function (m) { return m.ui; }).find(function (u) { return u && u.type === "report"; });
      if (report) {
        closeSheet(true);
        // 第一次看到結果才演完整接力；之後調整條件要快，直接換數字
        if (!result || relay) { if (!relay) relay = startRelay(); await relay.finish(ran, function () { return mine === turnNo; }); }
        if (mine !== turnNo) return;
      }
      busy = false;
      if (pet.live && !report) pet.live.set("idle");
      var asks = msgs.some(function (m) { return m.ui && (m.ui.type === "questions" || m.ui.type === "consent" || m.ui.type === "human"); });
      if (onText && !report && !asks) { onText(msgs); return; }
      follow(msgs, out.plan);
    } catch (err) {
      done = true; clearTimeout(thinking);
      if (mine !== turnNo) return;
      busy = false;
      if (pet.live) pet.live.set("idle");
      if (err.status === 404) { problem("這份規劃已過期", "重新規劃", start); return; }
      if (onText) { onText([{ text: "暫時無法回覆，請再試一次。" }]); return; }
      problem("暫時無法完成", "再試一次", function () { turn(input); }, "你填寫的資料都已保留");
    }
  }

  function problem(title, label, retry, why) {
    closeSheet(true); toChat(); showPet("shiba"); speak(title + (why ? "，" + why.replace(/。$/, "") : ""), { mood: "worry" }); chips([[label, retry]].concat(result ? [["回到計畫", function () { told = {}; showResult(); }]] : []));
  }

  /** 伺服器的回覆 → 下一個畫面。 */
  function follow(msgs, plan) {
    var main = msgs.slice().reverse().find(function (m) { return m.ui; }) || msgs[msgs.length - 1];
    if (!main) return;
    var ui = main.ui || {};
    if (ui.type === "report") {
      var old = result;
      // 伺服器只回一句話（沒有變化、或資料不合規定）：留在結果頁，把那句話顯示出來
      if (old && main.text && main.text !== ui.report.narrative) { result.note = main.text; result.changed = false; showResult(); return; }
      result = { r: ui.report, review: ui.review, revision: plan.revision, changed: !!old && old.revision !== plan.revision };
      result.before = old && !old.r.public_only && !result.r.public_only ? gapRange(old.r) : null; result.was = old ? gapsOf(old.r) : {}; result.had = old ? fits(old.r).length : null; result.was_public = old ? !!old.r.public_only : null;
      docs = []; loans = {};
      showResult(); writeNotes(); return;
    }
    if (!main.ui && result) { result.note = main.text; result.changed = false; showResult(); return; }
    if (ui.type === "form_error") {
      if (sheet.open && homeError) { homeError(ui.text); return; }
      ["grade_percent", "gpa", "gpa_scale"].concat(/成績|計分|百分制|GPA/.test(ui.text) ? [] : ["university", "department"]).forEach(function (k) { delete draft[k]; }); docs = [];
      speak(plainly(ui.text), { quick: true, mood: "worry" }); askNow(""); return;
    }
    if (ui.type === "blocked") { problem("這次未能產生結果", "再試一次", function () { turn({ type: "retry" }); }, "你填寫的資料都已保留"); return; }
    if (ui.type === "human") { if (result) openPeople(); else start(); return; }
    if (ui.type === "questions" && Q[ui.fields[0].path]) { closeSheet(true); ask(ui.fields[0]); return; }
    closeSheet(true); if (!askNow("")) nextChips();
  }

  /** AI 在背景寫的說明，好了就換上；不擋畫面，沒寫成也不影響結果。 */
  async function writeNotes() {
    if (!modelReady || !result || result.r.notes_by_ai) return;
    var rev = result.revision, id = planId;
    try { var out = await post("/api/notes", { plan_id: id }); if (out.notes && result && planId === id && result.revision === rev) { result.r = out.notes.report; result.review = out.notes.review; } } catch (e) { /* 保留固定寫法 */ }
  }

  // ---------- 首頁：四項資料，或上傳文件自動帶入 ----------
  var homeError = null, opening = null;
  async function start() {
    closeSheet(true);
    if (planId && !saved) post("/api/forget", { plan_id: planId }).catch(function () {}); // 沒儲存就重新規劃：伺服器上的資料一起清掉
    result = null; known = null; trace = []; draft = {}; asking = null; docs = []; later = []; told = {}; introduced = false; cardNode = null; repaintCard = null; $("chat").textContent = ""; $("restart").hidden = true; document.body.classList.remove("has-plan"); team(null); focus = null; loans = {}; crews = {}; wish = ""; before = null; carry = null; try { sessionStorage.removeItem("shiba-mix"); } catch (e) { /* 沒有也沒關係 */ } reopen = null; planId = null; opening = null; here(null); busy = false; saved = false; turnNo++; speaking = Promise.resolve();
    greet();
  }
  /** 第一次要用到伺服器時才開一份規劃（上傳或送出）。 */
  function ensurePlan() {
    if (planId) return Promise.resolve();
    if (!opening) opening = (async function () {
      var mine = turnNo, out = await post("/api/session");
      await post("/api/turn", { plan_id: out.plan.plan_id, input: { type: "consent", level: 1, choice: out.model_available ? "grant_ai" : "grant_form" } });
      if (mine !== turnNo) throw new Error("已重新開始");
      planId = out.plan.plan_id; modelReady = out.model_available; here(planId); $("restart").hidden = false;
    })().catch(function (e) { opening = null; throw e; });
    return opening;
  }
  function home() {
    var k = known || {}, scale = Math.max(0, SCALES.findIndex(function (x) { return x[1] === k.scale; })), touched2 = !!k.field_tags, picked = (k.field_tags || []).slice();
    openSheet("owl", "背景資料", function (box) {
      var f = el("form", "home"), list = el("div", "chips"), tip = el("p", "note"); f.noValidate = true; box.appendChild(f);
      var goal = el("div", "field"); goal.appendChild(el("span", "name", "申請領域（可複選）")); goal.appendChild(list); list.setAttribute("role", "group"); list.setAttribute("aria-label", "申請領域，可複選"); f.appendChild(goal);
      FIELDS.forEach(function (x) { var b = button("pick", x[0], function () { touched2 = true; clear(); var at = picked.indexOf(x[1]); if (at === -1) picked.push(x[1]); else picked.splice(at, 1); paint(); }); b.setAttribute("data-tag", x[1]); list.appendChild(b); });
      function paint() { Array.prototype.forEach.call(list.children, function (b) { b.setAttribute("aria-pressed", String(picked.indexOf(b.getAttribute("data-tag")) !== -1)); }); }
      var uni = field("學校", "例如 國立政治大學", k.university), dept = field("科系", "例如 資訊管理學系", k.department), avg = field("平均成績", SCALES[scale][2], k.number), pct = field("百分制平均（選填）", "例如 82", k.percentage);
      uni.input.setAttribute("list", "schools"); avg.input.inputMode = "decimal"; pct.input.inputMode = "decimal";
      pct.label.appendChild(el("small", null, "多數英國大學以百分制公布台灣學生門檻，補上才能分出保底、適中與夢幻"));
      var seg = segment(SCALES.map(function (x) { return x[0]; }), scale, "計分方式", function (n) { scale = n; avg.input.placeholder = SCALES[n][2]; pct.label.hidden = n === 0; });
      avg.label.appendChild(seg.node); pct.label.hidden = scale === 0; [uni.label, dept.label, avg.label, pct.label, tip].forEach(function (n) { f.appendChild(n); });
      dept.input.addEventListener("input", function () { if (touched2) return; var t = window.Departments.fieldsFor(window.Departments.tagsOf(dept.input.value)); if (t.length) { picked = t; paint(); } }); paint();
      var go = el("button", "btn", "更新結果"); go.type = "submit"; f.appendChild(go);
      function clear() { tip.textContent = ""; f.querySelectorAll(".wrong").forEach(function (n) { n.remove(); }); }
      function wrong(where, text) { clear(); var n = el("p", "note wrong", text); n.setAttribute("role", "alert"); where.appendChild(n); var i = where.querySelector("input, button"); if (i) i.focus(); }
      f.addEventListener("input", clear); homeError = function (t) { clear(); tip.textContent = t; go.disabled = false; };
      f.addEventListener("submit", function (e) {
        e.preventDefault(); if (busy || go.disabled) return;
        var n = Number(avg.input.value.trim()), max = Number(SCALES[scale][1]), more = pct.input.value.trim(), p = Number(more);
        if (!picked.length) { wrong(goal, "請至少選擇一個申請領域"); return; }
        if (!uni.input.value.trim()) { wrong(uni.label, "請填寫學校"); return; }
        if (!dept.input.value.trim()) { wrong(dept.label, "請填寫科系"); return; }
        if (!avg.input.value.trim() || !isFinite(n) || n <= 0 || n > max) { wrong(avg.label, "請填寫 0 到 " + SCALES[scale][1] + " 之間的數字"); return; }
        if (max === 100 && n <= 4.3) { wrong(avg.label, "這個數字較接近 GPA，請切換計分方式"); return; }
        if (scale && more && (!isFinite(p) || p <= 4.3 || p > 100)) { wrong(pct.label, "請填寫百分制平均，例如 82"); return; }
        go.disabled = true; clear(); turn({ type: "background", university: uni.input.value.trim(), department: dept.input.value.trim(), grade: { scale: SCALES[scale][1], number: n, percentage: scale && more ? p : null }, field_tags: picked.slice(), docs: [] });
      });
    });
  }
  function valuesOf(doc) { var v = {}; doc.fields.forEach(function (d) { v[d.key] = String(d.value); }); return v; }
  function field(name, ph, value) { var l = el("label", "field"), i = el("input"); l.appendChild(el("span", "name", name)); i.type = "text"; i.placeholder = ph; i.maxLength = 60; i.autocomplete = "off"; if (value !== undefined && value !== null) i.value = value; l.appendChild(i); return { label: l, input: i }; }

  /** 分段開關：滑塊先拉長再到位；手指換方向時從目前位置接著走。 */
  function segment(names, at, label, go) {
    var seg = el("div", "seg"), knob = el("i"), anim = null; seg.setAttribute("role", "group"); seg.setAttribute("aria-label", label); seg.appendChild(knob);
    function set(n, quiet) {
      if (n === at) return;
      var w = knob.offsetWidth, from = anim && anim.playState === "running" ? new DOMMatrix(getComputedStyle(knob).transform).m41 : at * w, to = n * w;
      at = n;
      seg.querySelectorAll("button").forEach(function (x, k) { x.setAttribute("aria-pressed", String(k === n)); });
      if (anim) anim.cancel();
      knob.style.transform = "translateX(" + n * 100 + "%)";
      if (!still.matches) anim = knob.animate([{ transform: "translateX(" + from + "px)" }, { transform: "translateX(" + (from + (to - from) * .8) + "px) scaleX(1.14)", offset: .35, easing: "ease-out" }, { transform: "translateX(" + (to + (to - from) * .05) + "px) scaleX(.98)", offset: .7 }, { transform: "translateX(" + to + "px)" }], { duration: 300, easing: "cubic-bezier(.05,.8,.15,1)" });
      if (!quiet) go(n);
    }
    names.forEach(function (t, n) { var b = button("", t, function () { set(n); }); b.setAttribute("aria-pressed", String(n === at)); seg.appendChild(b); });
    knob.style.transform = "translateX(" + at * 100 + "%)";
    return { node: seg, set: function (n) { set(n); } };
  }

  function openPrivacy() {
    openSheet("turtle", "資料使用說明", function (box) {
      box.appendChild(facts([
        "用途：你提供的背景、文件與金額，僅用於本次選校與費用試算，不作行銷用途，也不會用於貸款審核",
        "AI 處理：文件內容、你輸入的文字與試算結果，會傳送至 Anthropic（美國）的 AI 模型，用於讀取文件、規劃資金方案、回答問題與撰寫說明；所有金額由程式計算",
        "文件：檔案讀取後不留存，只保留你確認過的欄位。姓名與學號可先遮蔽",
        "保存：資料暫存 2 小時後刪除。選擇「儲存規劃」才會保留在這台電腦，最長 180 天",
        "撤回：選擇「重新規劃」會清除未儲存的資料；「注意事項」可刪除所有資料，並撤回同意"]));
    });
  }

  // 記住：只在這台電腦的瀏覽器留一組編號，資料在本機伺服器的檔案裡
  function rememberedAll(add) {
    try { if (add === null) localStorage.removeItem("shiba-plan"); else if (add) localStorage.setItem("shiba-plan", window.ShibaTools.savedIds(localStorage.getItem("shiba-plan"), add).join(",")); return window.ShibaTools.savedIds(localStorage.getItem("shiba-plan")); } catch (e) { return []; }
  }
  function remembered(id) { return rememberedAll(id).pop() || null; } // 最近記住的那一份
  function forgetId(id) { var rest = rememberedAll().filter(function (x) { return x !== id; }); rememberedAll(null); rest.forEach(rememberedAll); }
  /** 這個分頁正在看的那一份：重新整理會自動接回；關掉分頁就沒有了。 */
  function here(id) { try { if (id === null) sessionStorage.removeItem("shiba-now"); else if (id) sessionStorage.setItem("shiba-now", id); return sessionStorage.getItem("shiba-now"); } catch (e) { return null; } }
  async function resume(id, quiet) {
    if (busy) return;
    busy = true;
    var mine = ++turnNo;
    try {
      var out = await post("/api/resume", { plan_id: id });
      if (mine !== turnNo) return;
      planId = out.plan.plan_id; modelReady = out.model_available; trace = out.plan.trace || []; known = out.plan.known; saved = out.plan.saved; busy = false; told = {}; introduced = false; chips([]); here(planId); $("restart").hidden = false;
      toChat(); showPet("shiba"); speak(quiet ? "我們接著剛剛的繼續" : "歡迎回來，這是上次的規劃", { quick: true, move: "wave" }); follow(out.messages, out.plan);
    } catch (err) {
      if (mine !== turnNo) return;
      busy = false;
      // 重新整理時伺服器還在算：等它算完再接回，不能把資料丟掉
      if (err.status === 409 || (quiet && !err.status)) {
        if (!told.waiting) { told.waiting = true; toChat(); showPet("shiba"); speak("等我一下，正在接回你的規劃"); }
        $("restart").hidden = false; act("think");
        setTimeout(function () { if (mine === turnNo) resume(id, quiet); }, 1000); return;
      }
      if (quiet) { here(null); start(); return; }
      if (err.status === 404) { forgetId(id); problem("找不到上次的規劃", "重新規劃", start, "可能已過期或刪除"); } else problem("暫時無法開啟", "再試一次", function () { resume(id); });
    }
  }

  // ---------- 貸款補助的兩題 ----------
  function ask(f) {
    var q = Q[f.path], send = function (t, value) { mine(t); act("nod"); turn({ type: "choice", path: f.path, value: value }); };
    asking = null; toChat(); speak(plainly(f.ask) + "？" + q.why, { quick: true });
    chips(q.picks.map(function (p) { return [p[0], function (t) { send(t, p[1]); }]; }).concat([["略過", function (t) { send(t, "unknown"); }], ["先不要", function () { turn({ type: "back" }); }]]));
  }

  // ---------- 結果 ----------
  /** 全站同一所學校只用這一個金額：松鼠算的；還沒填資金時用貓頭鷹的估算（同一個算法）。 */
  function money(c) {
    var s = result.r.finance && (result.r.finance.schools || []).find(function (x) { return x.school_id === c.program_id; }), rate = c.budget && c.budget.fx_rate;
    var m = { total: c.budget && c.budget.estimate_twd ? c.budget.estimate_twd : null, gap: null, sure: false, school: s || null, award: c.offer && c.offer.scholarship_gbp && rate ? Math.round(c.offer.scholarship_gbp * rate) : 0 };
    if (s && s.status === "ok") return Object.assign(m, { total: s.total_cost_twd, gap: s.gap_twd, loans: s.loans || [], sure: !s.conditional, told: !!s.conditional, award: s.confirmed_scholarship_twd || 0 });
    if (s && s.reference) return Object.assign(m, { total: s.reference.total_cost_twd, gap: s.reference.gap_twd, award: s.reference.confirmed_scholarship_twd || 0 });
    return m;
  }
  function award(m) { return m.award; }
  function over(c) { return c.budget && c.budget.status === "over" ? c.budget.over_twd : 0; }
  /** 不能說「符合條件」的原因；null 代表真的符合。 */
  function doubt(r, c) { return c.outside ? "outside" : c.language_unknown ? "language" : over(c) ? "over" : r.budget_twd && !money(c).total ? "tuition" : null; }
  function fits(r) { return (r.candidates || []).filter(function (c) { return !doubt(r, c); }); }
  function awardText(m) { return tens(window.ShibaTools.awardWan(m.total, award(m))); }
  function span(list) { var a = Math.min.apply(null, list), b = Math.max.apply(null, list); return wan(a) === wan(b) ? wan(a) : (a < 5000 ? "0" : Math.round(a / 10000).toLocaleString("en-US")) + "～" + wan(b); }
  function gapText(g) { return g === null ? "" : g <= 0 ? "資金足夠" : "缺口 " + wan(g); }
  /** 要先讀語言課程的學校，語言課程費用還沒算，不能說資金足夠。 */
  function schoolGap(c, m) { return c.language_class ? "另加語言課程" : gapText(m.gap); }
  function admitted(c) { return !!(c.offer && c.offer.offer && c.offer.offer !== "none"); }
  function label(c) { return admitted(c) ? ["offer", "已錄取"] : c.tier === "pending" && c.grade && c.grade.status === "need_percentage" ? ["pending", "尚未分級"] : [c.tier || "pending", TIER[c.tier] || TIER.pending]; }
  function title(t) { return String(t).replace(/（轉換型）|（轉換學程）/g, "（轉換課程，適合非本科系）"); }
  /** 系統裡的記錄換成對學生說的話；學校的英文條件標明是原文。 */
  function plainly(t) {
    t = String(t).replace("學程的語言要求待確認", "學校未公布雅思門檻，需向學校確認").replace(/^還沒有語言成績，結果待語言成績確認$/, "尚未比對語言門檻").replace(/^主修可能符合，要看修課比例：/, "科系可能符合，學校會審查修課內容。學校原文：").replace(/^主修符合：/, "科系符合。學校原文：").replace(/^主修不符：/, "科系不符。學校原文：").replace(/^需要百分制平均才能比較，本站不自行把 GPA 換算成百分制$/, "補上百分制平均，即可比對成績門檻").replace(/^這是給非相關背景的轉換型學程：/, "此課程僅收非相關科系背景。學校原文：").replace(/語言先修課/g, "語言課程").replace(/學程/g, "課程").replace(/校方強制保險/g, "學校指定保險").replace(/NT\$([\d,]{6,})/g, function (x, n) { return wan(Number(n.replace(/,/g, ""))); });
    return /2:[12]/.test(t) ? t + "（2:1、2:2 為英國學位等第）" : t;
  }
  function chosen() { return (result.r.picks || []).map(function (id) { return result.r.candidates.find(function (c) { return c.program_id === id; }); }).filter(Boolean); }
  function funds() { var f = result.r.funds; return f && typeof f.own_twd === "number" && typeof f.family_twd === "number" ? f.own_twd + f.family_twd : null; }
  function gapsOf(r) { var out = {}; ((r.finance && r.finance.schools) || []).forEach(function (s) { var v = s.status === "ok" ? s : s.reference; if (v) out[s.school_id] = v.gap_twd; }); return out; }
  function gapRange(r) { var g = gapsOf(r), list = Object.keys(g).map(function (k) { return g[k]; }); return list.length ? { lo: Math.min.apply(null, list), hi: Math.max.apply(null, list) } : null; }
  function gapWords(g) { return g.hi <= 0 ? "資金足夠" : g.lo <= 0 ? "缺口最高 " + wan(g.hi) : "缺口 " + span([g.lo, g.hi]); }
  function broken(agent) { return (result.r.unavailable || []).indexOf(agent) !== -1; }
  function again(box, what) { box.appendChild(el("p", null, what + "暫時無法提供，其他結果不受影響")); box.appendChild(button("pick", "重新計算", function () { closeSheet(true); turn({ type: "retry" }); })); }

  /**
   * 結果頁只回答一件事：去這所學校，錢能撐到什麼時候，怎麼撐到畢業。
   * 小柴走到哪裡，錢就夠到哪裡。拉貸款和每月存款都在瀏覽器裡算（ShibaTools.runway），不用等伺服器。
   */
  var focus = null, loans = {}, crews = {}, wish = "";
  function mix(next) { // 拉到哪裡：這個分頁記得；按了「儲存計畫」才跟著留在這台電腦
    try {
      if (next === null) { sessionStorage.removeItem("shiba-mix"); localStorage.removeItem("shiba-mix"); return { loan: 0, save: 0, family: 0 }; }
      if (next) { sessionStorage.setItem("shiba-mix", JSON.stringify(next)); if (saved) localStorage.setItem("shiba-mix", JSON.stringify(next)); return next; }
      var m = JSON.parse(sessionStorage.getItem("shiba-mix") || (saved && localStorage.getItem("shiba-mix")) || "{}"); return { loan: Math.min(120, Math.max(0, Number(m.loan) || 0)), save: Math.min(5, Math.max(0, Number(m.save) || 0)), family: Math.min(500, Math.max(0, Math.round(Number(m.family) || 0))), intake: INTAKES.some(function (t) { return t[1] === m.intake; }) ? m.intake : undefined };
    } catch (err) { return next || { loan: 0, save: 0, family: 0 }; }
  }
  function target() {
    var all = result.r.candidates, can = function (c) { return c && money(c).total && !c.language_class; };
    var now = all.find(function (c) { return c.program_id === focus; }); if (can(now)) return now;
    return all.filter(admitted).find(can) || chosen().find(can) || all.find(can) || null;
  }
  function planFor(c, have, m) {
    var it = c.cost.items, fx = c.budget.fx_rate, x = money(c), o = c.offer || {};
    return window.ShibaTools.runway({ total: x.total, award: award(x), tuition: Math.round(it.tuition.amount * fx), visa: Math.round(((it.visa_fee.amount || 0) + (it.health_surcharge.amount || 0)) * fx), living: Math.round(it.living.amount * fx), months: it.living.months, intake: m.intake || result.r.intake || INTAKES[0][1], deposit: Math.round((o.deposit_gbp || 0) * fx), deposit_ym: (o.deposit_deadline || "").slice(0, 7) }, have + (m.family || 0) * 10000, m.loan * 10000, m.save * 10000, today().slice(0, 7));
  }

  /** 計畫：小柴走到哪裡，錢就夠到哪裡；下面是錢從哪裡來。full＝抽屜裡的完整版，多了拉桿和付款時間。回傳重畫的函式。 */
  function planView(box, c, full) {
    var r = result.r, have = funds(), m = mix(), x = money(c), src = r.funds || {}, famNow = src.family_twd > 0, open = src.family_open !== false, last = null; if (admitted(c)) delete m.intake;
    var head = el("h2", "plan-head"), lead = el("p", "lead"), road = el("div", "road"), walker = el("span", "walker"), fillBar = el("i"), stats = el("div", "sources"), list = el("div", "spend pays"), back = el("p", "tip"), start, at0;
    if (!full) box.appendChild(el("p", "plan-name", c.school_name_zh + "　" + title(c.program_name_zh)));
    walker.appendChild(face("shiba")); road.appendChild(fillBar); road.appendChild(walker); road.setAttribute("aria-hidden", "true"); [head, lead, road, stats].forEach(function (n) { box.appendChild(n); });
    function miles() {
      start = planFor(c, have, { loan: 0, save: 0, intake: m.intake }); var pre = start.saving_months || 1; at0 = pre / (pre + c.cost.items.living.months);
      road.querySelectorAll(".mile, b").forEach(function (n) { n.remove(); });
      [["現在", 0], ["開學 " + day(start.pays.find(function (p) { return p.kind === "tuition"; }).ym), at0], ["畢業", 1]].forEach(function (t) { var n = el("span", "mile" + (t[1] === 1 ? " end" : t[1] ? "" : " start"), t[0]); n.style.left = t[1] * 100 + "%"; road.appendChild(n); if (t[1] && t[1] < 1) { var tick = el("b"); tick.style.left = t[1] * 100 + "%"; road.appendChild(tick); } });
    }
    miles();
    if (full) {
      var tune = el("section", "tune"), home = slider("家裡" + (famNow ? "再" : "") + "出", 0, Math.max(50, Math.ceil(start.net / 100000) * 10), 1, m.family, tens, function (n) { m.family = n; paint(true); });
      /** 已經排好家裡要出多少時，貸款或存款多一點，家裡就少一點，合計剛好讀到畢業。 */
      var share = function () { if (open && m.family) { var q = planFor(c, have, { loan: m.loan, save: m.save, family: 0, intake: m.intake }); m.family = Math.max(0, Math.ceil((q.gap - 5000) / 10000)); home.show(m.family); } paint(true); };
      tune.appendChild(slider("如果貸款", 0, 120, 10, m.loan, tens, function (n) { m.loan = n; share(); }).node); tune.appendChild(home.node);
      if (start.saving_months) tune.appendChild(slider("開學前每月存", 0, 5, .5, m.save, function (n) { return n ? n + " 萬" : "0"; }, function (n) { m.save = n; share(); }).node);
      tune.appendChild(back); tune.appendChild(button("plain", "貸款條件與獎學金", openHelp)); box.appendChild(tune);
      box.appendChild(el("h3", null, "什麼時候要付")); box.appendChild(list);
      var warn = admitted(c) ? allDates([c]).filter(function (t) { return !t.date && t.text.indexOf(c.school_name_zh) === 0; })[0] : null; if (warn) box.appendChild(el("p", "note", warn.text));
      box.appendChild(el("p", "fine left", "估算值" + (insured(c) || x.told ? "" : "，不含學校可能要求的保險") + "。假設學費在開學時一次付清，實際依學校通知。"));
    } else { var acts = el("div", "plan-acts"); acts.appendChild(button("pick", "自己調整", openPlan)); acts.appendChild(button("pick", "給家裡看的一頁", openPaper)); box.appendChild(acts); }
    function place(to) { walker.style.left = to * 100 + "%"; fillBar.style.transform = "scaleX(" + to + ")"; }
    function paint(moved) {
      if (moved) { mix(m); if (repaintCard) repaintCard(); var ways = document.querySelector(".crew:not(.old)"); if (ways && ways.repaint) ways.repaint(); } else { m = mix(); if (admitted(c)) delete m.intake; miles(); }
      var p = planFor(c, have, m), short = Math.max(0, p.gap), more = Math.max(0, Math.ceil((p.gap - 5000) / 10000)), mixed = m.loan || m.save || m.family, now = p.state === "before" ? "目前還不夠付學費" : p.state === "study" ? p.until ? "目前可以撐到 " + month(p.until) : "目前只夠付學費" : "目前可以讀到畢業，但沒有備用金";
      if (open && more) { head.textContent = "家裡" + (famNow || m.family ? "再" : "") + "出 " + more + " 萬，就能讀到畢業"; lead.textContent = now; }
      else {
        head.textContent = p.state === "before" ? "還不夠付學費" : p.state === "study" ? p.until ? "錢可以撐到 " + month(p.until) : "只夠付學費" : p.state === "thin" ? "可以讀到畢業" : mixed ? "這樣可以讀到畢業" : "資金準備好了";
        lead.textContent = p.state === "before" ? "開學前還差 " + wan(p.start_gap) : p.state === "study" ? (p.paid ? "夠付 " + p.paid + " 個月生活費，" : "開學後沒有生活費，") + "畢業前還差 " + wan(short) : p.state === "thin" ? "但沒有留備用金，最好再多準備 " + wan(short) : "也留了 " + wan(p.reserve) + "備用金";
      }
      place(p.state === "before" ? Math.min(.94, p.inflow / (p.inflow + p.start_gap)) * at0 : p.state === "study" ? at0 + (1 - at0) * p.paid / c.cost.items.living.months : 1); road.className = "road " + p.state;
      fillSources(stats, { self: Math.round((src.own_twd || 0) / 10000) + m.save * p.saving_months, family: Math.round((src.family_twd || 0) / 10000) + m.family, loan: m.loan, short: Math.max(0, Math.round(p.gap / 10000)), total: Math.round(p.net / 10000) }, openFunds);
      if (p.state === "done" && last && last !== "done") { walker.classList.remove("cheer"); void walker.offsetWidth; walker.classList.add("cheer"); } last = p.state;
      if (!full) return;
      repay(); list.textContent = "";
      var name = { deposit: "訂金", visa: "簽證與英國健保", travel: "機票等", tuition: "學費" + (p.pays[0].kind === "deposit" ? "餘額" : "") }, months = p.pays.filter(function (y) { return y.kind === "living"; });
      p.pays.filter(function (y) { return y.kind !== "living"; }).forEach(function (y) { line(day(y.ym), name[y.kind], wan(y.amount), y.ok ? "" : "不夠"); });
      line(day(months[0].ym) + " 起", "生活費，每月", wan(p.monthly), p.paid === months.length ? "" : p.paid ? "夠付 " + p.paid + " 個月" : "不夠"); line("隨時", "備用金", wan(p.reserve), p.state === "done" ? "" : "不夠");
    }
    function line(when, what, amount, bad) { var d = el("div", "line"), a = el("span", null, what); a.insertBefore(el("small", null, when), a.firstChild); d.appendChild(a); var v = el("b", null, amount); if (bad) v.appendChild(el("small", "bad", bad)); d.appendChild(v); list.appendChild(d); }
    /** 貸款的每月還款：伺服器用松鼠同一個公式算，算過的記起來。 */
    async function repay() {
      var n = m.loan; if (!n) { back.textContent = "拉動看看，小柴走到終點就代表錢夠讀到畢業"; return; }
      if (!loans[n]) { back.textContent = " "; if (!await loanOf(n)) { if (m.loan === n) back.textContent = "暫時無法計算還款金額"; return; } }
      if (m.loan !== n) return;
      var l = loans[n]; back.textContent = (l.grace_months ? "前 3 年" + (l.student_grace_monthly ? "每月付利息 " + nt(l.student_grace_monthly) : "不用還") + "，之後" : "") + "每月還 " + nt(l.monthly) + "，分 " + l.amortize_months / 12 + " 年。能否核貸由銀行決定";
    }
    place(0); requestAnimationFrame(function () { requestAnimationFrame(function () { paint(); }); });
    return paint;
  }
  function openPlan() { var c = target(); if (c && funds() !== null) openSheet("squirrel", "調整分配", function (box) { planView(box, c, true); }); }
  /**
   * 五個 agent 找方案：伺服器每做一步就送一行，畫面照順序演出來（每步間隔 .45 秒，讓人讀得完）；做了什麼就顯示什麼。
   * 同一所學校、同一個條件只找一次；切到別所再回來，接著看同一份。
   */
  function crewRun(c) {
    var key = [c.program_id, result.revision, wish].join("|"); if (crews[key]) return crews[key];
    var run = crews[key] = { steps: [], shown: 0, out: null, failed: false, paint: function () {} }, id = planId;
    (async function () {
      try {
        var res = await fetch("/api/crew", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plan_id: id, program_id: c.program_id, wish: wish }) });
        if (!res.ok) throw new Error("crew " + res.status);
        var reader = res.body.getReader(), dec = new TextDecoder(), rest = "", got = null;
        for (;;) {
          var part = await reader.read(), lines; rest += dec.decode(part.value || new Uint8Array(), { stream: !part.done }); lines = rest.split("\n"); rest = lines.pop();
          lines.filter(Boolean).forEach(function (l) { var x = JSON.parse(l); if (x.step) run.steps.push(x.step); else if (x.done) got = x.done; });
          if (part.done) break;
        }
        if (!got) throw new Error("crew empty");
        run.steps = got.steps; run.out = got;
      } catch (err) { run.failed = true; delete crews[key]; }
    })();
    (async function () { // 一步一步顯示；一陣子沒有新步驟，就是小柴在比較和寫結論
      var quiet = 0;
      for (;;) {
        if (run.shown < run.steps.length) { run.shown += 1; run.weighing = false; quiet = 0; run.paint(); await wait(still.matches ? 60 : 450); }
        else if (run.out || run.failed) { run.over = true; run.paint(); return; }
        else { await wait(120); quiet += 1; if (quiet === 18 && run.shown > 1) { run.weighing = true; run.paint(); } }
      }
    })();
    return run;
  }
  /** 貸款 n 萬每月還多少；算過的記起來。 */
  async function loanOf(n) { if (!loans[n]) { try { var out = await post("/api/loan", { plan_id: planId, amount: n * 10000 }); loans[n] = out.options.find(function (o) { return o.id === "MOE-STUDY-ABROAD"; }) || out.options[0]; } catch (err) { return null; } } return loans[n]; }
  /** 錢從哪裡來：一條比例圖＋四格。go：點「自己」「家裡」可以改。 */
  function fillSources(box, s, go) {
    var bar = el("div", "share"), grid = el("div", "from"), rows = [["自己", s.self, "self"], ["家裡", s.family, "family"], ["貸款", s.loan, "loan"], ["還差", s.short, "short"]]; box.textContent = ""; bar.setAttribute("aria-hidden", "true");
    if (go) box.appendChild(el("p", "from-total", "一共要準備 " + s.total + " 萬"));
    rows.forEach(function (x) { if (x[1] > 0) { var i = el("i", "m-" + x[2]); i.style.flexGrow = x[1]; bar.appendChild(i); } }); box.appendChild(bar);
    rows.forEach(function (x, n) { if (!go && !x[1]) return; var d = el(go && n < 2 ? "button" : "div", "src m-" + x[2]), name = el("span"); if (go && n < 2) { d.type = "button"; d.addEventListener("click", go); } name.appendChild(el("i", "sw")); name.appendChild(document.createTextNode(x[0])); d.appendChild(name); d.appendChild(el("b", null, Math.round(x[1]) + " 萬")); grid.appendChild(d); }); box.appendChild(grid);
  }
  function crewBox(c, m) {
    var sec = el("section", "crew"), title = el("h3"), log = el("div", "log"), done = el("div", "plans"), stamp = result.revision + "|" + wish, all = false;
    if (carry && (carry.stamp !== stamp || (c.program_id !== carry.program_id && c.program_id !== carry.of))) { carry = null; before = null; }
    var run = carry ? carry.run : crewRun(c); // 套用「換一所」的做法後，仍看得到原本那幾個
    sec.run = run; sec.appendChild(title); sec.appendChild(log); sec.appendChild(done);
    function row(s, live) { var d = el("div", "step" + (live ? " live" : "")), t = el("p"); d.appendChild(face(CREW[s.agent].kind)); t.appendChild(el("b", null, CREW[s.agent].name)); t.appendChild(document.createTextNode(s.text)); d.appendChild(t); return d; }
    run.paint = function () {
      var seen = run.steps.slice(0, run.shown); if (!run.over && run.weighing) seen = seen.concat({ agent: "A", text: "正在比較剛才試過的做法" }); var now = seen[seen.length - 1];
      title.textContent = !run.over ? wish ? "依你的條件重新分配中" : "大家正在分配錢從哪裡來" : run.failed ? "這次沒有完成規劃" : !run.out.proposals.length ? "目前的資金足夠" : run.out.proposals.some(function (p) { return p.state === "done" || p.state === "thin" || p.state === "family"; }) ? "錢可以這樣分" : "目前最接近的做法";
      log.textContent = ""; (run.over ? all ? seen : [] : seen.slice(-3)).forEach(function (s, i, a) { log.appendChild(row(s, !run.over && i === a.length - 1)); });
      if (!run.over) { if (!now) log.appendChild(row({ agent: "A", text: "先看看錢可以從哪裡來" }, true)); team(now && now.agent !== "A" ? now.agent : null); if (now) act(now.agent === "A" ? "think" : "count"); atEnd(); return; }
      done.textContent = "";
      if (run.failed) done.appendChild(button("pick", "重新規劃", function () { tellPlan({ quiet: true }); }));
      else {
        var o = run.out; done.appendChild(el("p", "finding", o.finding));
        if (o.wish_missed) done.appendChild(el("p", "note", "這次沒能依你的條件重新規劃，以下是一般做法")); else if (o.fell_back && o.proposals.length) done.appendChild(el("p", "note", "AI 這次沒有完成，以下是用固定算法找到的做法"));
        o.proposals.forEach(function (p) { done.appendChild(way(p, o)); });
        if (o.risk) done.appendChild(row({ agent: "E", text: o.risk }, false));
        done.appendChild(button("plain", all ? "收起過程" : "看看怎麼找出來的，共 " + run.steps.length + " 步", function () { all = !all; run.paint(); }));
      }
      sec.ready = true; if (sec.over) { var go = sec.over; sec.over = null; go(); }
    };
    function way(p) {
      var now = mix(), cur = target(), intake = result.r.intake || INTAKES[0][1], on = cur && p.program_id === cur.program_id && now.loan === p.loan_wan && now.save === p.save_wan && (now.family || 0) === p.sources.family_more && (now.intake || intake) === p.intake;
      var b = el("button", "way" + (on ? " on" : "")), head = el("span", "way-head"); b.type = "button"; b.setAttribute("aria-pressed", String(!!on));
      head.appendChild(face(CREW[p.lead].kind)); head.appendChild(el("b", null, p.title)); b.appendChild(head);
      b.appendChild(el("span", "way-end " + p.state, p.result + (p.intake !== intake ? "，" + month(p.intake) + "入學" : ""))); var from = el("span", "sources mini"); fillSources(from, { self: p.sources.self, family: p.sources.family + p.sources.family_more, loan: p.sources.loan, short: p.sources.short, total: p.sources.total }); b.appendChild(from);
      b.appendChild(el("span", "way-why", p.why)); if (p.repay) b.appendChild(el("span", "way-why", "貸款" + (p.repay.grace_years ? "前 " + p.repay.grace_years + " 年" + (p.repay.grace_monthly ? "每月付利息 " + nt(p.repay.grace_monthly) : "不用還") + "，之後" : "") + "每月還 " + nt(p.repay.monthly) + "，分 " + p.repay.years + " 年" + (p.insurance_known ? "" : "。試算未計入學校保險")));
      b.appendChild(el("span", "way-go", on ? "已選這個，再按一次取消" : "選這個"));
      b.addEventListener("click", function () {
        if (busy) return; touched(); holdUntil = 0;
        if (on) { var old = before || { program_id: c.program_id, mix: { loan: 0, save: 0, family: 0 } }; before = null; mix(old.mix); focus = old.program_id; mine("先不要選這個"); speak("好，先放回來，慢慢比較", { quick: true, move: "nod" }); }
        else {
          if (!before) before = { program_id: cur.program_id, mix: { loan: now.loan, save: now.save, family: now.family, intake: now.intake } };
          mix({ loan: p.loan_wan, save: p.save_wan, family: p.sources.family_more, intake: p.intake }); focus = p.program_id; carry = { program_id: p.program_id, run: run, of: carry ? carry.of : c.program_id, stamp: stamp };
          var ok = p.state === "done" || p.state === "thin" || p.state === "family"; mine("選「" + p.title + "」");
          speak(p.sources.family_more ? "好，就照這樣分。下一步是跟家裡談，我幫你整理成一頁，直接拿給他們看" : ok ? "好，就照這樣分，這個做法可以讀到畢業" : "好，先照這個來。還差的部分，可以再看看獎學金", { quick: true, move: ok ? "celebrate" : "nod", mood: ok ? "happy" : "idle" });
        }
        told.key = [result.revision, focus, wish].join("|"); run.paint(); speaking = speaking.then(function () { drop(target()); }); speaking.then(nextChips);
      });
      return b;
    }
    run.paint(); sec.repaint = function () { if (run.over) run.paint(); }; return sec;
  }
  var before = null, carry = null;
  /** 來信已載明保險（含免付）。 */
  function insured(c) { return !!(c.offer && c.offer.insurance_gbp !== undefined); }
  function action(a, what) { if (!what) return; var g = el("div", "go"); g.appendChild(button("btn", what[0], what[1])); a.appendChild(g); }

  /** 目前的條件，一排就好；點了直接改。沒補的用橘色。 */
  function quickbar() {
    var r = result.r, k = known || {}, q = el("div", "quick"), city = cityOf((r.asked_for || {}).city), pill = function (text, go, missing) { q.appendChild(button("pill" + (missing ? " missing" : ""), text, go)); };
    pill(k.school ? k.grade || "背景" : "背景未填", function () { home(); }, !r.has_percentage);
    pill(k.language || "雅思未填", openLanguage, !k.language);
    var picked = [r.intake && r.intake !== INTAKES[0][1] ? month(r.intake) : null, r.budget_twd ? wan(r.budget_twd) + "內" : null, city === "london" ? "僅倫敦" : city === "no_london" ? "排除倫敦" : null].filter(Boolean);
    pill(picked.length ? picked.join("、") : "篩選", openFilters);
    return q;
  }

  function cityOf(c) { c = c || {}; return (c.exclude || []).indexOf("London") !== -1 ? "no_london" : (c.include || []).indexOf("London") !== -1 ? "london" : "any"; }

  function openLanguage() {
    var now = (result.r.asked_for || {}).language, ielts = now && now.type === "IELTS" ? now.score : null;
    openSheet("owl", "語言成績", function (box) {
      box.appendChild(choices("雅思總分", [["5.5", 5.5], ["6.0", 6], ["6.5", 6.5], ["7.0", 7], ["7.5 以上", 7.5]], ielts, adjust("language", openSchools)));
      var fm = el("form", "fill"), t = field("托福總分", "0～120", now && now.type === "TOEFL" ? now.score : null), b = el("button", "pick", "套用托福成績"), tip = el("p", "note"); b.type = "submit"; t.input.inputMode = "numeric"; fm.noValidate = true; fm.appendChild(t.label); fm.appendChild(tip); fm.appendChild(b);
      fm.addEventListener("submit", function (e) { e.preventDefault(); var n = Number(t.input.value); if (!t.input.value.trim() || !Number.isInteger(n) || n < 0 || n > 120) { tip.textContent = "請填寫 0 到 120 的整數"; t.input.focus(); return; } adjust("language", openSchools)({ toefl: n }); }); box.appendChild(fm);
      box.appendChild(el("p", "tip", "多數學校以雅思公布門檻，托福分數需向學校確認"));
      if (modelReady) box.appendChild(button("plain", "上傳雅思或托福成績單", function () { closeSheet(true); pickFile(); }));
      if (now) box.appendChild(button("plain", "清除語言成績", function () { adjust("language", openSchools)("none"); }));
    });
  }

  function openFilters() {
    var r = result.r, intake = r.intake || INTAKES[0][1], city = cityOf((r.asked_for || {}).city), cap = r.budget_twd ? Math.round(r.budget_twd / 10000) : 410;
    openSheet("owl", "篩選條件", function (box) {
      box.appendChild(toggles("入學時間", INTAKES, intake, function (v) { intake = v; }));
      box.appendChild(toggles("地區", [["不限", "any"], ["排除倫敦", "no_london"], ["僅倫敦", "london"]], city, function (v) { city = v; }));
      var b = slider("總費用上限", 150, 410, 10, cap, function (n) { return n > 400 ? "不限" : n + " 萬"; }, function (n) { cap = n; }); box.appendChild(b.node);
      box.appendChild(el("p", "tip", "倫敦的生活費標準較高。總費用包含學費、生活費、簽證、機票與預備金"));
      var g = el("div", "go"); g.appendChild(button("btn", "套用", function () { adjust("filters", openSchools)({ intake: intake, budget: cap > 400 ? null : cap * 10000, city: city }); })); box.appendChild(g);
    });
  }

  /** 資金：拉動時在瀏覽器裡直接相減，按「套用」才送出。 */
  function openFunds() {
    var r = result.r, f = r.funds || {}, own = Math.round((f.own_twd || 0) / 10000), family = Math.round((f.family_twd || 0) / 10000), saving = Math.min(3, Math.round((f.saving_twd || 0) / 10000)), open = f.family_open !== false;
    openSheet("squirrel", "資金試算", function (box) {
      var out = el("p", "big-gap"), sub = el("p", "tip"); out.setAttribute("aria-live", "polite");
      var touched = !!f.own_twd || !!f.family_twd, one = target(), pool = one ? [one] : r.candidates || [], extra = pool.some(function (c) { return c.language_class; }), left = pool.filter(function (c) { return !c.language_class; }).map(function (c) { var m = money(c); return m.total ? m.total - award(m) : null; }).filter(function (n) { return n !== null; });
      function paint() {
        var have = (own + family) * 10000, g = left.map(function (n) { return n - have; });
        if (!g.length) { out.textContent = extra ? "需另加語言課程費用" : "目前沒有可試算的課程"; sub.textContent = extra ? "語言課程費用尚未計入，套用後可查看其他費用" : ""; return; }
        out.textContent = have || touched ? gapWords({ lo: Math.min.apply(null, g), hi: Math.max.apply(null, g) }) : "輸入金額後顯示缺口"; out.classList.toggle("ok", !!have && Math.max.apply(null, g) <= 0);
        sub.textContent = (have ? "可動用資金 " + tens(own + family) : "填寫大約金額即可") + (extra ? "。需先修語言課程的課程另計" : "");
      }
      box.appendChild(out); box.appendChild(sub);
      box.appendChild(slider("自己現在有", 0, 300, 5, own, tens, function (n) { own = n; touched = true; paint(); }, 2000).node);
      box.appendChild(toggles("開學前每月能存", [["還沒有收入", 0], ["1 萬", 1], ["2 萬", 2], ["3 萬以上", 3]], saving, function (v) { saving = v; }));
      box.appendChild(slider("家裡可以出", 0, 500, 5, family, tens, function (n) { family = n; touched = true; paint(); }, 2000).node);
      box.appendChild(toggles("家裡的部分", [["還沒談，或可以再談", true], ["就是這個金額", false]], open, function (v) { open = v; })); paint();
      var g = el("div", "go"); g.appendChild(button("btn", "套用", function () { closeSheet(true); mix({ loan: 0, save: 0, family: 0, intake: mix().intake }); turn({ type: "funds", own: own * 10000, family: family * 10000, saving: saving * 10000, family_open: open, budget: r.budget_twd || null }); })); box.appendChild(g);
      var fine = el("p", "fine"); fine.appendChild(document.createTextNode("套用即表示同意以此金額試算。")); fine.appendChild(button("plain inline", "資料使用說明", openPrivacy)); box.appendChild(fine);
    });
  }

  /** 拉桿＋可以直接輸入的數字，兩邊同步。most：輸入框允許比拉桿更大的數字。 */
  function slider(name, min, max, step, now, show, go, most) {
    var l = el("div", "slide"), head = el("span"), i = el("input"), v = most ? el("input", "amount") : el("b"); head.appendChild(el("span", null, name));
    i.type = "range"; i.min = min; i.max = max; i.step = step; i.value = Math.min(now, max); i.setAttribute("aria-label", name);
    function paint(n) { i.style.setProperty("--at", Math.min(100, (n - min) / (max - min) * 100) + "%"); if (most) v.value = n; else v.textContent = show(n); i.setAttribute("aria-valuetext", show(n)); }
    if (most) { v.type = "text"; v.inputMode = "numeric"; v.setAttribute("aria-label", name + "，萬元"); var w = el("span", "amount-box"); w.appendChild(v); w.appendChild(el("span", null, "萬")); head.appendChild(w); v.addEventListener("input", function () { var n = Math.min(most, Number(v.value.replace(/\D/g, "")) || 0); i.value = Math.min(n, max); i.style.setProperty("--at", Math.min(100, (n - min) / (max - min) * 100) + "%"); go(n); }); v.addEventListener("focus", function () { v.select(); }); } else head.appendChild(v);
    i.addEventListener("input", function () { var n = Number(i.value); paint(n); go(n); });
    l.appendChild(head); l.appendChild(i); paint(now);
    return { node: l, input: i, show: function (n) { i.value = Math.min(n, max); paint(n); } };
  }

  // ---------- 時程 ----------
  function datesKnown() { return !result.r.intake || result.r.intake === "2027-09"; } // 官網日期都是 2027 入學的；選 2028 就只列信上寫的期限
  function todoLine(t) { var d = el("div", "todo"); d.appendChild(el("b", null, t.date ? day(t.date) + (t.before ? " 前" : " 起") : "優先")); d.appendChild(el("span", null, t.text)); return d; }
  /** 待辦與日期。沒有日期的排最前面：條件衝突、該考的語言考試。已錄取的學校不再列申請截止日。 */
  function allDates(picks) {
    var now = today(), list = [], seen = {}, r = result.r, test = (r.asked_for || {}).language, offers = r.candidates.filter(admitted);
    var ielts = test && test.type === "IELTS" ? test.score : null;
    offers.forEach(function (c) {
      var need = c.offer.offer_ielts;
      if (need && ielts !== null && ielts < need) list.push({ date: "", text: c.school_name_zh + " 錄取條件為雅思 " + need.toFixed(1) + "，目前 " + ielts.toFixed(1) + " 未達標，需重考，或詢問學校是否提供語言課程" });
      else if (need && !test) list.push({ date: "", text: "準備語言成績，" + c.school_name_zh + " 錄取條件為雅思 " + need.toFixed(1) });
      if (c.offer.intake && r.intake && c.offer.intake !== r.intake) list.push({ date: "", text: c.school_name_zh + " 錄取通知適用 " + month(c.offer.intake) + "入學，延後入學需向學校申請" });
    });
    if (!offers.length && !test) { var top = Math.max.apply(null, picks.map(function (c) { return c.ielts_required || 0; }).concat(0)); list.push({ date: "", text: "報名語言考試" + (top ? "，優先考慮的課程最高要求雅思 " + top.toFixed(1) : "") }); }
    if (!offers.length && ielts !== null && (r.language_unlock || []).length) { var most = r.language_unlock[r.language_unlock.length - 1].count, next = r.language_unlock.find(function (x) { return x.count >= most / 2; }); list.push({ date: "", text: "雅思達 " + next.score.toFixed(1) + " 可增加 " + next.count + " 個課程" }); }
    picks.concat(r.candidates.filter(function (c) { return c.offer && picks.indexOf(c) === -1; })).forEach(function (c) { (c.timeline || []).forEach(function (t) {
      var grant = /獎學金/.test(t.task), visa = /簽證/.test(t.task);
      if (admitted(c) && !t.own && t.scholarship !== "government" && !visa) return;
      if (!t.date || t.date < now.slice(0, t.date.length) || (!t.own && !datesKnown())) return;
      if (visa && !offers.length) return; // 還沒錄取，簽證先不用排進待辦
      var text = t.own ? t.task : visa ? "取得 CAS 後即可申請學生簽證" : !grant ? c.school_name_zh + " 入學申請截止" : t.scholarship === "auto" ? c.school_name_zh + " 獎學金審查期限，無須另外申請" : t.scholarship === "government" ? t.task : c.school_name_zh + " 獎學金申請截止，須先提交入學申請";
      if (seen[t.date + text]) return; seen[t.date + text] = 1;
      list.push({ date: t.date, before: !visa, text: text, url: t.source_url, own: !!t.own });
    }); });
    return list.sort(function (a, b) { return a.date.localeCompare(b.date); });
  }
  function openDates(dates) {
    openSheet("turtle", "申請時程", function (box) {
      dates.forEach(function (t) { box.appendChild(todoLine(t)); });
      var none = chosen().filter(function (c) { return !admitted(c) && !(c.timeline || []).some(function (t) { return t.date && !t.own && /申請截止/.test(t.task) && !t.scholarship; }); });
      if (none.length) box.appendChild(el("p", "note", none.map(function (c) { return c.school_name_zh; }).join("、") + "未公布申請截止日，需向學校確認"));
      var full = dates.filter(function (t) { return t.date.length === 10; });
      if (full.length) box.appendChild(button("pick", "加入行事曆", function () { download("英國碩士申請時程.ics", "text/calendar", window.ShibaTools.calendar(full.map(function (t) { return { date: t.date, text: t.text, url: t.url }; }), new Date().toISOString().replace(/[-:]|\.\d+/g, ""))); this.textContent = "已下載，開啟檔案即可加入"; }));
      box.appendChild(el("p", "tip", "多數課程採滾動式審查，建議提早申請並預留簽證時間。日期以學校公告為準"));
    });
  }
  function download(name, type, text) { var a = el("a"); a.href = URL.createObjectURL(new Blob([text], { type: type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000); }
  function schoolButton(c, row) {
    var m = money(c), b = button(row ? "row" : "", "", function () { openSchool(c, !!row); });
    if (!row) b.appendChild(el("span", "tier " + label(c)[0], label(c)[1]));
    var s = el("span", "who-school", c.school_name_zh); s.appendChild(el("small", null, title(c.program_name_zh)));
    if (c.outside) s.appendChild(el("small", "ask", "不在所選地區")); else if (c.language_unknown && !admitted(c)) s.appendChild(el("small", "ask", "雅思門檻待確認"));
    b.appendChild(s);
    var k = el("span", "cost", m.total ? wan(m.total) : "學費待公布"); if (award(m) && !row) k.appendChild(el("small", null, "獎學金 −" + awardText(m))); if (!row) if (m.gap !== null || c.language_class) k.appendChild(el("small", m.gap !== null && m.gap <= 0 && !c.language_class ? "ok" : null, schoolGap(c, m)));
    if (over(c)) k.appendChild(el("small", "over", "超出預算 " + wan(over(c)))); b.appendChild(k);
    return b;
  }

  // ---------- 抽屜：五隻動物就是五個入口 ----------


  var sheet = $("sheet");
  function openSheet(kind, title, build) {
    $("sheet-face").setAttribute("data-kind", kind); $("sheet-title").textContent = title;
    var body = $("sheet-body"); body.textContent = ""; build(body);
    Array.prototype.slice.call(body.children, 0, 10).forEach(function (n, i) { n.classList.add("step-in"); n.style.setProperty("--i", i); });
    sheet.classList.remove("closing");
    if (window.Critters3D) window.Critters3D.pause(true);
    if (!sheet.open) sheet.showModal();
    body.scrollTop = 0;
    $("sheet-title").focus({ preventScroll: true });
  }
  function closeSheet(now) {
    if (!sheet.open) return;
    if (now || still.matches) { sheet.classList.remove("closing"); sheet.close(); return; }
    sheet.classList.add("closing"); setTimeout(function () { if (sheet.classList.contains("closing")) { sheet.classList.remove("closing"); sheet.close(); } }, 190);
  }
  $("sheet-x").addEventListener("click", function () { closeSheet(); });
  sheet.addEventListener("close", function () { if (window.Critters3D) window.Critters3D.pause(false); });
  sheet.addEventListener("cancel", function (e) { e.preventDefault(); closeSheet(); });
  sheet.addEventListener("click", function (e) { if (e.target === sheet) closeSheet(); });

  function link(text, url) { var a = el("a", null, text); a.href = url; a.target = "_blank"; a.rel = "noopener"; return a; }
  function facts(list) { var u = el("ul", "facts"); list.filter(Boolean).forEach(function (t) { var li = el("li"); if (typeof t === "string") li.textContent = t; else li.appendChild(t); u.appendChild(li); }); return u; }
  function fold(title, build) { var d = el("details", "more"), b = el("div", "more-body"); d.appendChild(el("summary", null, title)); build(b); d.appendChild(b); return d; }
  function more(title, list) { return fold(title, function (b) { var u = el("ul"); list.forEach(function (t) { u.appendChild(el("li", null, t)); }); b.appendChild(u); }); }
  function backTo(box, text, go) { box.appendChild(button("plain back", "‹ " + text, go)); }
  /** 一排選項：點了就重算。 */
  function choices(name, list, now, go) { return toggles(name, list, now, function (v, b) { if (busy) return; b.classList.add("on"); go(v); }); }
  /** 一排單選：只記下選了哪個。 */
  function toggles(name, list, now, go) {
    var w = el("div", "choose"), c = el("div", "chips"); w.appendChild(el("p", "name", name)); w.appendChild(c); c.setAttribute("role", "group"); c.setAttribute("aria-label", name);
    list.forEach(function (x) { var b = button("pick", x[0], function () { if (x[1] === now) return; now = x[1]; Array.prototype.forEach.call(c.children, function (n) { n.setAttribute("aria-pressed", String(n === b)); }); go(x[1], b); }); b.setAttribute("aria-pressed", String(x[1] === now)); c.appendChild(b); });
    return w;
  }
  function adjust(path, then) { return function (v) { if (busy) return; reopen = then || null; closeSheet(true); turn({ type: "adjust", path: path, value: v }); }; }

  function openSchools() {
    var r = result.r;
    openSheet("owl", "選校清單，" + r.candidates.length + " 個課程", function (box) {
      var relaxed = (r.relax_log || []).map(function (x) { return x.relaxed; }), city = cityOf((r.asked_for || {}).city), london = r.candidates.filter(function (c) { return c.in_london; }).length, none = r.candidates.filter(function (c) { return !money(c).total; }).length;
      box.appendChild(quickbar());
      if (relaxed.indexOf("city") !== -1) box.appendChild(el("p", "note", city === "london" ? (london ? "倫敦僅 " + london + " 個課程符合條件，另列其他城市供參考" : "倫敦目前沒有符合條件的課程，另列其他城市供參考") : "符合條件的課程較少，另列其他城市供參考"));
      if (relaxed.indexOf("budget") !== -1) box.appendChild(el("p", "note", "預算內的課程較少，另列超出預算 10% 以內的課程"));
      var groupOf = function (c) { return admitted(c) ? "offer" : c.tier === "pending" && c.grade && c.grade.status === "need_percentage" ? "ungraded" : c.tier; }, NAME = Object.assign({ offer: "已錄取", ungraded: "尚未分級" }, TIER), HINT = Object.assign({ offer: "", ungraded: "補上百分制平均即可分級" }, TIER_HINT);
      ["offer", "safety", "match", "reach", "ungraded", "pending"].forEach(function (t) {
        var list = r.candidates.filter(function (c) { return groupOf(c) === t; }).sort(function (a, b) { return (doubt(r, a) ? 1 : 0) - (doubt(r, b) ? 1 : 0) || (money(a).total || 1e12) - (money(b).total || 1e12); });
        if (!list.length) return;
        var g = el("section", "group"), h = el("h3"); h.appendChild(el("span", "tier " + (t === "ungraded" ? "pending" : t), NAME[t])); if (HINT[t]) h.appendChild(el("small", null, HINT[t])); g.appendChild(h);
        list.slice(0, 3).forEach(function (c) { g.appendChild(schoolButton(c, true)); });
        if (list.length > 3) { var all1 = button("plain", "再看 " + (list.length - 3) + " 個", function () { all1.remove(); list.slice(3).forEach(function (c) { g.appendChild(schoolButton(c, true)); }); }); g.appendChild(all1); }
        box.appendChild(g);
      });
      if ((r.presessional || []).length) { var g = el("section", "group"); g.appendChild(el("h3", null, "需先修語言課程，" + r.presessional.length + " 個")); r.presessional.forEach(function (c) { g.appendChild(schoolButton(c, true)); }); box.appendChild(g); }
      if ((r.excluded || []).length) box.appendChild(button("plain", "未列入的 " + r.excluded.length + " 個課程", openExcluded));
    });
  }
  /** 沒列入的，依原因歸類，一種原因一行。 */
  function openExcluded() {
    openSheet("owl", "未列入的課程", function (box) {
      backTo(box, "選校清單", openSchools);
      var kinds = [[/雅思/, "雅思未達門檻"], [/超出預算/, "超出預算"], [/成績|GPA/, "成績未達門檻"], [/地區條件/, "不在所選地區"], [/主修|轉換型/, "科系不符"], [/./, "學校不受理"]], by = {};
      result.r.excluded.forEach(function (e) { var k = kinds.find(function (x) { return x[0].test(e.reasons.join()); })[1]; (by[k] = by[k] || []).push(e.school_name_zh + title(e.program_name_zh)); });
      kinds.forEach(function (x) { if (by[x[1]]) { box.appendChild(el("h3", null, x[1])); box.appendChild(el("p", "plainlist", by[x[1]].join("、"))); } });
    });
  }
  function openSchool(c, fromList) {
    var m = money(c);
    openSheet("owl", c.school_name_zh, function (box) {
      if (fromList) backTo(box, "選校清單", openSchools);
      var p = el("p", null); p.appendChild(el("span", "tier " + label(c)[0], label(c)[1])); box.appendChild(p);
      if (c.language_class) box.appendChild(el("p", "note", "需先完成語言課程，費用未計入"));
      box.appendChild(el("p", "who-school", title(c.program_name_zh))); box.lastChild.appendChild(el("small", null, c.school_name + "，" + c.program_name));
      if (c.reason && !admitted(c)) box.appendChild(el("p", null, plainly(c.reason)));
      if (c.language_unknown && !admitted(c)) box.appendChild(el("p", "note", "學校未公布雅思門檻，申請前需向學校確認"));
      if (c.conversion) box.appendChild(el("p", "tip", "轉換課程以非相關科系為主要對象，本科系建議優先申請進階課程"));
      if (c.offer) {
        box.appendChild(el("p", "tip", (c.offer.offer === "conditional" ? "有條件錄取。" : "") + [c.offer.tuition_gbp !== undefined ? "學費" : null, c.offer.deposit_deadline || c.offer.accept_deadline ? "期限" : null, c.offer.scholarship_gbp ? "獎學金" : null, insured(c) ? "保險" : null].filter(Boolean).join("、") + "依 " + day(c.offer.at) + " 上傳的來信" + (c.offer.conditions ? "。待補條件：" + c.offer.conditions : "")));
        box.appendChild(button("plain", "移除這封來信", function () { closeSheet(true); turn({ type: "drop_letter", program_id: c.program_id }); }));
      }
      // 只留比較學校時真的會看的四件事
      var last = (c.timeline || []).filter(function (t) { return t.date && /申請截止/.test(t.task) && !t.scholarship; })[0], can = (c.scholarships || []).filter(function (x) { return x.verdict !== "not_eligible" && !(admitted(c) && c.offer.scholarship_gbp && x.auto); }), key = el("div", "keys");
      function fact(name, value, go) { var n = go ? button("key", "", go) : el("div", "key"); n.appendChild(el("span", "name", name)); n.appendChild(el("span", "value", value)); key.appendChild(n); }
      fact("一年費用", (m.total ? wan(m.total) : "學費待公布") + (m.gap !== null || c.language_class ? "，" + schoolGap(c, m) : ""), function () { openMoney(c); });
      fact("雅思", c.offer && c.offer.offer_ielts ? c.offer.offer_ielts.toFixed(1) : c.ielts_required ? c.ielts_required.toFixed(1) : "未公布，需向學校確認");
      if (!admitted(c)) fact("申請截止", last && datesKnown() ? day(last.date) : "未公布，需向學校確認"); else if (c.offer.accept_deadline) fact("回覆期限", day(c.offer.accept_deadline));
      if (c.offer && c.offer.scholarship_gbp) fact("已獲獎學金", "£" + c.offer.scholarship_gbp.toLocaleString("en-GB")); else if (can.length) fact("獎學金", can.map(function (x) { return (x.amount && x.amount.currency === "GBP" ? "£" + x.amount.amount.toLocaleString("en-GB") : "有") + (x.auto ? "，自動審查" : x.deadline ? "，" + day(x.deadline) + " 截止" : ""); })[0]);
      box.appendChild(key);
      if (c.major && c.major.status === "pending" && !admitted(c)) box.appendChild(el("p", "tip", "科系是否符合，學校會看你修過的課程"));
      var acts = el("div", "tools");
      if (m.total && !c.language_class && result.r.candidates.indexOf(c) !== -1) action(box, ["看這所的資金計畫", function () { focus = c.program_id; closeSheet(true); showResult(); }]);
      if (window.ShibaTools.asks(c, m.sure || m.told).length) acts.appendChild(button("pick", "詢問學校", function () { openLetter(c, fromList); }, "英文信範本"));
      box.appendChild(acts);
      if (/^https:\/\//.test(c.url || "")) { var u = el("p"); u.appendChild(link("課程官方網頁", c.url)); box.appendChild(u); }
    });
  }
  function grantLine(s) {
    var f = document.createDocumentFragment(); f.appendChild(/^https:\/\//.test(s.source_url || "") ? link(s.name, s.source_url) : document.createTextNode(s.name));
    f.appendChild(document.createTextNode((s.amount && s.amount.amount && s.amount.currency === "GBP" ? "，£" + s.amount.amount.toLocaleString("en-GB") : "") + (s.auto ? "，無須另外申請" : s.deadline ? "，" + day(s.deadline) + " 截止" : s.reasons && s.reasons[0] ? "，" + s.reasons[0].text : ""))); return f;
  }

  // ---------- 費用 ----------
  /** 費用明細，單位是萬的整數；最後一項吸收四捨五入的差，各項相加一定等於總費用。 */
  function costRows(c, m, it, rate) {
    var k = function (gbp) { return Math.round(gbp * rate / 10000); }, rows = [{ name: "學費", n: k(it.tuition.amount) }, { name: "生活費", n: k(it.living.amount) }];
    rows.push({ name: "簽證、健保、機票與備用金", n: Math.round(m.total / 10000) - rows[0].n - rows[1].n });
    return rows;
  }
  /** 只回答兩件事：錢花在哪、還差多少。 */
  function openMoney(c) {
    var picks = chosen(), who = c && c.program_id ? c : picks[0];
    openSheet("squirrel", "費用明細", function (box) {
      if (!who) { box.appendChild(el("p", null, "目前沒有可試算的課程")); return; }
      var m = money(who), it = who.cost.items, rate = who.budget && who.budget.fx_rate, set = picks.indexOf(who) === -1 ? [who].concat(picks) : picks;
      if (set.length > 1) { var tabs = el("div", "chips"); set.forEach(function (x) { var b = button("pick", x.school_name_zh, function () { openMoney(x); }); b.setAttribute("aria-pressed", String(x === who)); tabs.appendChild(b); }); box.appendChild(tabs); }
      if (!m.total) { box.appendChild(el("p", null, "學校尚未公布學費，公布後即可試算")); return; }
      var rows = costRows(who, m, it, rate), bar = el("div", "share"), list = el("div", "spend"), all = Math.round(m.total / 10000); bar.setAttribute("aria-hidden", "true");
      rows.forEach(function (x, n) { var seg = el("i", "c" + n); seg.style.flexGrow = x.n; bar.appendChild(seg); });
      function line(name, value, cls, n) { var d = el("div", "line" + (cls ? " " + cls : "")), a = el("span", null, name); if (n !== undefined) a.classList.add("dot", "c" + n); d.appendChild(a); d.appendChild(el("b", null, value)); list.appendChild(d); }
      rows.forEach(function (x, n) { line(x.name, tens(x.n), "", n); });
      line("一年合計", tens(all), "total");
      if (m.gap !== null) {
        var w = window.ShibaTools.inWan(m.total, m.gap, award(m), funds());
        if (award(m)) line("學校獎學金", "−" + tens(w.award));
        line("你的資金", "−" + tens(w.have));
        if (!who.language_class) line(w.gap > 0 ? "還差" : "剩下", tens(Math.abs(w.gap)), w.gap > 0 ? "total need" : "total ok");
      }
      box.appendChild(bar); box.appendChild(list);
      if (broken("C")) again(box, "資金試算"); else action(box, funds() === null ? ["試算資金缺口", openFunds] : null);
      if (who.language_class) box.appendChild(el("p", "note", "需先完成語言課程，這筆費用還沒算進來"));
      if (admitted(who) && who.visa_funds) { var v = who.visa_funds, p = el("p", "tip", "申請簽證前，帳戶要有約 " + wan(v.total_gbp * rate) + "，並連續存放 " + v.hold_days + " 天。這是存款，不是額外花費；台灣學生通常不用附證明。"); p.appendChild(link("官方說明", v.source_url)); box.appendChild(p); }
      var foot = el("p", "fine left", "估算值，以 1 英鎊 " + rate + " 元計算" + (insured(who) || m.told ? "" : "，不含學校可能要求的保險") + "。"); if (!(who.offer && who.offer.tuition_gbp !== undefined) && /^https?:/.test(it.tuition.source_url || "")) foot.appendChild(link("學費官網", it.tuition.source_url)); box.appendChild(foot);
    });
  }
  /** 缺口的下一步，三條路各講一句。借款金額由學生自己選，不從缺口帶入（組內規則）。 */
  function openHelp() {
    var r = result.r;
    openSheet("squirrel", "補足資金缺口", function (box) {
      var out = el("div"), no = 0, timer = null, amount = 50; out.setAttribute("aria-live", "polite");
      box.appendChild(el("h3", null, "留學貸款"));
      box.appendChild(slider("借款金額", 10, 120, 10, amount, tens, function (n) { amount = n; clearTimeout(timer); timer = setTimeout(load, 90); }).node); box.appendChild(out); load();
      async function load() {
        var mine = ++no, x = null;
        try { x = await post("/api/loan", { plan_id: planId, amount: amount * 10000 }); } catch (err) { /* 下面會顯示 */ }
        if (mine !== no) return;
        out.textContent = "";
        var gov = x && x.options.find(function (o) { return o.id === "MOE-STUDY-ABROAD"; }), bank = x && x.options.find(function (o) { return o.id !== "MOE-STUDY-ABROAD"; }), l = gov || bank;
        if (!l) { out.appendChild(el("p", "tip", "暫時無法試算，請再調整一次")); return; }
        out.appendChild(el("p", "big-gap", "每月還 " + nt(l.monthly)));
        out.appendChild(el("p", "tip", gov ? "教育部留學貸款，分 9 年還。前 3 年" + (gov.student_grace_monthly ? "只付利息，每月 " + nt(gov.student_grace_monthly) : "不用還") : "一般信用貸款，需有穩定收入或保證人，實際利率通常更高"));
      }
      box.appendChild(el("p", "tip", "家庭年收入 200 萬以下可申請，能否核貸由銀行決定"));
      if (!r.income_known) box.appendChild(button("plain", "看看利息補助", function () { closeSheet(true); reopen = openHelp; turn({ type: "loan_questions" }); }));
      var can = {}; (r.candidates || []).forEach(function (c) { (c.scholarships || []).forEach(function (x) { if (x.verdict !== "not_eligible") can[x.id] = x; }); });
      var ids = Object.keys(can).map(function (k) { return can[k]; }).sort(function (a, b) { return (b.auto ? 1 : 0) - (a.auto ? 1 : 0); });
      if (ids.length) { box.appendChild(el("h3", null, "獎學金")); box.appendChild(facts(ids.slice(0, 3).map(grantLine))); }
      var cheap = fits(r).filter(function (c) { return money(c).total && !c.language_class && !admitted(c); }).sort(function (a, b) { return money(a).total - money(b).total; })[0];
      if (cheap) { box.appendChild(el("h3", null, "費用最低的學校")); box.appendChild(schoolButton(cheap, true)); }
    });
  }

  /** 第一層只講怎麼付；銀行、換匯、保險的比較錄取後才用得到，放在下一頁。 */
  function openPay() {
    var r = result.r, p = r.products, who = chosen()[0], o = (who && who.offer) || {}, rate = who && who.budget && who.budget.fx_rate, living = who && who.cost.items.living.monthly;
    openSheet("pigeon", "付款方式", function (box) {
      if (o.deposit_gbp) { box.appendChild(el("h3", null, "訂金")); box.appendChild(el("p", null, "£" + o.deposit_gbp.toLocaleString("en-GB") + (o.deposit_deadline ? "，" + day(o.deposit_deadline) + " 前付給學校" : "") + "，之後會從學費扣掉。")); }
      box.appendChild(el("h3", null, "學費")); box.appendChild(el("p", null, "錄取後，依學校寄來的繳費通知匯款。一次匯超過 50 萬元，銀行會請你填一張申報書，照實填寫即可，不要為了避開而拆開匯。"));
      box.appendChild(el("h3", null, "生活費")); box.appendChild(el("p", null, (living && rate ? "每月約 " + wan(living * rate) + "。" : "") + "刷台灣信用卡，多數會加收 1.5% 手續費；學生卡每家額度最多 2 萬元，通常不夠用。"));
      box.appendChild(el("p", "note", "匯款前，先確認帳戶是學校官網公布的"));
      if (broken("D")) again(box, "銀行比較"); else if (p) box.appendChild(button("pick", "比較銀行、換匯與保險", openCompare, "錄取後再看也來得及"));
    });
  }
  function openCompare() {
    var r = result.r, p = r.products, who = chosen()[0], s = (p.schools || []).find(function (x) { return who && x.school_id === who.program_id; }) || p.schools[0];
    openSheet("pigeon", "銀行、換匯與保險", function (box) {
      backTo(box, "付款方式", openPay);
      var bank = (s.remittance.bank_side_fees || []).filter(function (f) { return f.fee_twd != null; }).sort(function (a, b) { return a.fee_twd - b.fee_twd; }), line = function (list, name, value) { var d = el("div", "line"); d.appendChild(el("span", null, name)); d.appendChild(el("b", null, value)); list.appendChild(d); };
      if (bank.length) { box.appendChild(el("h3", null, "匯款手續費")); var a = el("div", "spend"); bank.forEach(function (f) { line(a, f.label.split("｜")[0], nt(f.fee_twd)); }); box.appendChild(a); box.appendChild(el("p", "tip", "不含各家匯率的差異")); }
      var fee = s.cards ? s.cards.cards.filter(function (c) { return c.year_fee_twd != null; }).sort(function (a, b) { return a.year_fee_twd - b.year_fee_twd; }) : [];
      if (fee.length && fee.every(function (f) { return f.year_fee_twd === fee[0].year_fee_twd; })) { box.appendChild(el("h3", null, "刷卡手續費")); box.appendChild(el("p", null, "我們查了 " + fee.length + " 張常見的卡，費率都一樣。生活費全部刷卡的話，一年約多付 " + nt(fee[0].year_fee_twd) + "。")); }
      else if (fee.length) { box.appendChild(el("h3", null, "生活費全部刷卡，一年的手續費")); var b = el("div", "spend"); fee.forEach(function (f) { line(b, f.label.split("｜").pop().replace(/（.*/, ""), nt(f.year_fee_twd)); }); box.appendChild(b); }
      if (s.fx_plan) { var f = s.fx_plan, more1 = f.split_three_twd.rising - f.lump_sum_twd; box.appendChild(el("h3", null, "英鎊要一次換，還是分次換")); box.appendChild(el("p", null, "分三次換可以分散匯率風險，但不一定比較省。以一年生活費來說，期間英鎊漲或跌 10%，大約差 " + nt(more1) + "。")); }
      box.appendChild(el("h3", null, "保險")); box.appendChild(facts(["英國健保：一定要付，已算在費用裡", "學校要求的保險：" + (insured(who) ? (who.offer.insurance_gbp ? "已依來信算進費用" : "來信說明不用買") : "不一定有，錄取後問學校"), "自己加買的保險：可以不買，常見的是緊急送醫和財物遺失"]));
      box.appendChild(el("p", "tip", "以上只列條件，不推薦任何一家，我們也沒有和銀行或保險公司合作"));
    });
  }

  // ---------- 注意事項、資料管理 ----------
  function openCare() {
    openSheet("turtle", "注意事項", function (box) {
      var seen = {}, list = (result.review.disclosures || []).concat((result.r.reminders || []).filter(function (t) { return /付款工具/.test(t); })).filter(function (t) { var k = t.replace(/[。；，、\s]/g, "").slice(0, 10); if (seen[k]) return false; seen[k] = 1; return true; });
      var top = [/假學校/, /AI 輔助/, /官方公告/], isTop = function (t) { return top.some(function (x) { return x.test(t); }); }, clean = function (t) { return plainly(t.replace(/。$/, "")); };
      box.appendChild(facts(list.filter(isTop).map(clean)));
      var rest = list.filter(function (t) { return !isTop(t); }).map(clean);
      if (rest.length) box.appendChild(more("其他說明", rest));
      var dates = allDates(chosen()); if (dates.length) box.appendChild(button("pick", "申請時程", function () { openDates(dates); }, "截止日與期限，可加入行事曆"));
      box.appendChild(el("h3", null, "資料管理"));
      box.appendChild(el("p", "tip", saved ? "規劃已儲存在這台電腦，同一台電腦的使用者均可開啟" : "尚未儲存，資料將於 2 小時後刪除"));
      var gone = el("div", "tools"), first = button("pick quiet-pick", "刪除我的資料", function () { first.remove(); gone.appendChild(button("pick", "確認刪除", forget, "含先前儲存的規劃，並撤回同意")); gone.appendChild(button("pick quiet-pick", "取消", openCare)); }); gone.appendChild(first); box.appendChild(gone);
      box.appendChild(button("plain", "資料使用說明", openPrivacy));
    });
  }
  async function forget() {
    var ids = [planId].concat(rememberedAll()).filter(function (x, n, a) { return x && a.indexOf(x) === n; }); // 以前儲存的也一起刪，「刪除」就是全部刪除
    try { for (var n = 0; n < ids.length; n++) await post("/api/forget", { plan_id: ids[n] }); rememberedAll(null); mix(null); start(); } catch (err) { problem("尚未刪除", "再試一次", forget); }
  }
  function openPeople() {
    openSheet("shiba", "官方諮詢管道", function (box) {
      var row = function (t, name, url) { var f = document.createDocumentFragment(); f.appendChild(document.createTextNode(t + "：")); f.appendChild(link(name, url)); return f; };
      box.appendChild(facts([row("公費獎學金", "教育部留學獎學金網站", "https://www.scholarship.moe.gov.tw/scholarship/index/index"), row("學生簽證", "英國政府網站", "https://www.gov.uk/student-visa"), "留學貸款：承辦留學貸款的銀行", "學費、保險與申請條件：學校招生單位"]));
      var c = chosen()[0]; if (c) box.appendChild(button("pick", "詢問" + c.school_name_zh, function () { openLetter(c); }, "英文信範本"));
    });
  }
  function openLetter(c, fromList) {
    var m = money(c), t = window.ShibaTools.letter(c, { intake: result.r.intake, insuranceKnown: m.sure || m.told });
    openSheet("pigeon", "詢問" + c.school_name_zh, function (box) {
      backTo(box, c.school_name_zh, function () { openSchool(c, fromList); });
      box.appendChild(facts(t.questions));
      var a = el("textarea", "letter"); a.readOnly = true; a.rows = 12; a.lang = "en"; a.value = "Subject: " + t.subject + "\n\n" + t.body; a.setAttribute("aria-label", "英文信範本"); box.appendChild(a);
      var g = el("div", "go"), b = button("btn", "複製信件", async function () { try { await navigator.clipboard.writeText(a.value); } catch (e) { a.select(); document.execCommand("copy"); } b.textContent = "已複製"; setTimeout(function () { b.textContent = "複製信件"; }, 2000); }); g.appendChild(b); box.appendChild(g);
      var p = el("p", "tip", "寄出前請補上英文姓名。收到回覆後可直接上傳，費用會自動更新。"); if (/^https:\/\//.test(c.url || "")) p.appendChild(link("課程官方網頁", c.url)); box.appendChild(p);
    });
  }

  // ---------- 文件：讀取 → 確認 → 採用 ----------
  function base64(blob) { return new Promise(function (ok, no) { var f = new FileReader(); f.onload = function () { ok(String(f.result).split(",")[1] || ""); }; f.onerror = no; f.readAsDataURL(blob); }); }
  /** 照片先縮小再送：比較快，也順便拿掉照片裡的拍攝地點。 */
  async function shrink(file) {
    var pic = await createImageBitmap(file), k = Math.min(1, 2200 / Math.max(pic.width, pic.height)), c = el("canvas"); c.width = Math.round(pic.width * k); c.height = Math.round(pic.height * k);
    var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(pic, 0, 0, c.width, c.height);
    return new Promise(function (ok) { c.toBlob(ok, "image/jpeg", .9); });
  }
  /** 移除一份文件：讀到的內容在伺服器上也馬上丟掉；還在讀的，讀完就丟。 */
  function discard(x) { x.gone = true; if (x.doc && planId) post("/api/document", { plan_id: planId, discard: x.doc.id }).catch(function () {}); }
  /** 一次讀好幾份。每份的狀態一變就叫 tell(x)：reading → done（已帶入）｜check（學校來信，待確認）｜failed。 */
  async function readFiles(list, tell) {
    var jobs = list.map(function (f) { var x = { state: "reading", title: f.name || "貼上的文字", note: "讀取中", doc: null }; tell(x); return { x: x, f: f }; });
    if (pet.live) pet.live.set("think");
    try { await ensurePlan(); } catch (e) { jobs.forEach(function (j) { j.x.state = "failed"; j.x.note = "目前無法連線"; tell(j.x); }); if (pet.live) pet.live.set("idle"); return; }
    var plan = planId;
    await Promise.all(jobs.map(async function (j) {
      var x = j.x, f = j.f, pdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name || ""), what;
      try {
        if (typeof f.text === "string") what = { text: f.text };
        else { if (pdf && f.size > 8 * 1024 * 1024) throw new Error("檔案超過 8 MB"); try { what = { data: await base64(pdf ? f : await shrink(f)) }; } catch (e) { throw new Error("無法開啟，請改用 JPG、PNG 或 PDF"); } }
        var out = await post("/api/document", Object.assign({ plan_id: plan }, what)); x.doc = out.document; if (x.gone) { discard(x); return; }
        if (x.doc.kind === "school") { x.state = "check"; x.program_id = x.doc.program_id || ""; x.title = "學校來信"; x.note = "請確認內容"; }
        else { x.state = "done"; var v = valuesOf(x.doc); x.title = x.doc.title; x.note = x.doc.kind === "transcript" ? [v.department, v.percentage_avg ? "平均 " + v.percentage_avg : v.gpa ? "GPA " + v.gpa : null].filter(Boolean).join("，") || "已讀取" : (v.test_type === "TOEFL" ? "托福 " : "雅思 ") + v.overall; }
      } catch (err) { x.state = "failed"; x.note = err.status || err.message.length < 30 ? err.message : "讀取失敗，請再試一次"; }
      if (plan === planId && !x.gone) tell(x);
    }));
    if (pet.live) pet.live.set("idle");
  }

  /** 確認一份文件讀到的內容：可以改、可以清空；學校來信會附原文對照。 */
  function confirmLetter(x, done, remove) {
    var d = x.doc;
    openSheet("shiba", "確認" + (d.title || "文件") + "內容", function (box) {
      var fm = el("form", "fill"), inputs = {}, pick = null, now = x.values || valuesOf(d); fm.noValidate = true;
      if (d.kind === "school") {
        var l = el("label", "field"); l.appendChild(el("span", "name", "課程")); pick = el("select"); [{ program_id: "", label: "請選擇" }].concat(d.programs || []).forEach(function (c) { var o = el("option", null, title(c.label)); o.value = c.program_id; pick.appendChild(o); });
        pick.value = x.program_id || ""; l.appendChild(pick); fm.appendChild(l); l.insertBefore(el("small", null, "原文：" + [d.school_name, d.program_name].filter(Boolean).join("，")), pick); if (!d.program_id) fm.appendChild(el("p", "note", "清單中沒有的課程尚未收錄，請移除這份文件，改填成績比較其他課程"));
      }
      d.fields.forEach(function (f) {
        var l = el("label", "field"), opt = window.DocRules.FIELDS[f.key].options, i = el(opt ? "select" : f.key === "conditions" ? "textarea" : "input"); l.appendChild(el("span", "name", f.label));
        if (opt) { [["", "未載明"]].concat(opt).forEach(function (o) { var n = el("option", null, o[1]); n.value = o[0]; i.appendChild(n); }); } else if (f.key === "conditions") i.rows = 3; else i.type = "text";
        i.value = now[f.key] === undefined ? "" : now[f.key]; if (f.type === "number") i.inputMode = "decimal";
        if (f.quote) l.appendChild(el("small", null, "原文：" + f.quote));
        inputs[f.key] = i; l.appendChild(i); fm.appendChild(l);
      });
      d.notes.forEach(function (t) { fm.appendChild(el("p", "tip", t)); });
      var tip = el("p", "note"), b = el("button", "btn", result ? "確認" : "確認並繼續"); b.type = "submit"; fm.appendChild(el("p", "tip", "可直接修改，不需要的欄位請留空")); fm.appendChild(tip); fm.appendChild(b); box.appendChild(fm);
      if (remove) box.appendChild(button("plain", "移除這份文件", function () { closeSheet(true); remove(x); }));
      fm.addEventListener("submit", function (e) {
        e.preventDefault();
        if (pick && !pick.value) { tip.textContent = "請選擇課程"; pick.focus(); return; }
        var v = {}; d.fields.forEach(function (f) { v[f.key] = inputs[f.key].value.trim(); });
        var bad = window.DocRules.problems(v)[0];
        if (bad) { tip.textContent = window.DocRules.FIELDS[bad.key].label + "：" + bad.text; inputs[bad.key].focus(); return; }
        x.values = v; x.state = "done"; x.note = "已確認"; if (pick) { x.program_id = pick.value; x.title = pick.selectedOptions[0].textContent.split("，")[0] + "來信"; }
        closeSheet(true); done();
      });
    });
  }

  // ---------- 家長版摘要 ----------
  /** 拿去跟家裡談的一頁：要多少、錢從哪裡來、什麼時候付、要跟家裡確認什麼。內容跟著結果頁目前選的做法。 */
  async function openPaper() {
    var c = target(); if (!c) return;
    var r = result.r, have = funds(), m = mix(), x = money(c), f = r.funds || {}; if (admitted(c)) delete m.intake;
    if (m.loan) await loanOf(m.loan);
    closeSheet(true); showPet("shiba", "idle");
    var p = planFor(c, have || 0, m), net = Math.round(p.net / 10000), family = Math.round((f.family_twd || 0) / 10000) + m.family, self = Math.round((f.own_twd || 0) / 10000) + m.save * p.saving_months, short = have === null ? 0 : Math.max(0, Math.round(p.gap / 10000)), open = f.family_open !== false, ask = family + (open ? short : 0);
    var name = c.school_name_zh, intake = m.intake || r.intake || INTAKES[0][1], lead = have === null ? "一年總共要準備約 " + net + " 萬" : ask ? "一年總共要準備約 " + net + " 萬，希望家裡支援 " + ask + " 萬" : "一年總共要準備約 " + net + " 萬，" + (short ? "還差 " + short + " 萬" : "不需要家裡出錢");
    var tuition = p.pays.filter(function (y) { return y.kind === "tuition"; })[0], l = m.loan ? loans[m.loan] : null, sch = x.school, up = sch ? ((sch.status === "ok" ? sch.scenarios : (sch.reference || {}).scenarios) || []).find(function (y) { return y.id === "fx_up_10"; }) : null, more = up && x.gap !== null ? up.gap_twd - x.gap : 0;
    scene(function (box) {
      var bar = el("div", "go no-print"), share = navigator.share && matchMedia("(pointer: coarse)").matches;
      if (share) bar.appendChild(button("btn", "分享", function () { navigator.share({ title: "英國碩士資金計畫", text: name + " " + title(c.program_name_zh) + "\n" + lead + (m.loan ? "\n其中貸款 " + m.loan + " 萬" : "") + "\n" + day(today()) + " 估算，由 AI 輔助產生，僅供參考。" }).catch(function () {}); }));
      bar.appendChild(button(share ? "plain" : "btn", "列印或另存 PDF", function () { window.print(); })); bar.appendChild(button("plain", "返回結果", showResult)); box.appendChild(bar);
      var a = el("article", "paper"); box.appendChild(a);
      a.appendChild(el("h1", null, "去" + name + "讀碩士的資金計畫")); a.appendChild(el("p", "tip", title(c.program_name_zh) + "，" + month(intake) + "入學，就讀 " + c.duration_months + " 個月" + (admitted(c) ? "，已錄取" : "，尚未申請"))); a.appendChild(el("p", "big-line", lead));
      if (have !== null) { a.appendChild(el("h2", null, "錢從哪裡來")); table([["自己", self + " 萬" + (m.save ? "（每月存 " + m.save + " 萬，存 " + p.saving_months + " 個月）" : "")], ask || open ? ["家裡", ask + " 萬"] : null, m.loan ? ["留學貸款（試算）", m.loan + " 萬"] : null, !open && short ? ["還差", short + " 萬"] : null, award(x) ? ["學校獎學金", "已從總額扣除 " + wan(award(x))] : null]); }
      a.appendChild(el("h2", null, "什麼時候要付"));
      var label2 = { deposit: "訂金", visa: "簽證與英國健保", travel: "機票等", tuition: "學費" + (p.pays[0].kind === "deposit" ? "餘額" : "") };
      table(p.pays.filter(function (y) { return y.kind !== "living"; }).map(function (y) { return [day(y.ym) + "　" + label2[y.kind], wan(y.amount)]; }).concat([[day(intake) + " 起　生活費，每月", wan(p.monthly)], ["隨時　備用金", wan(p.reserve)]]));
      if (l) { a.appendChild(el("h2", null, "貸款怎麼還")); a.appendChild(el("p", null, (l.grace_months ? "前 3 年" + (l.student_grace_monthly ? "每月付利息 " + nt(l.student_grace_monthly) : "不用還") + "，之後" : "") + "每月還 " + nt(l.monthly) + "，分 " + l.amortize_months / 12 + " 年。依教育部留學貸款試算，能否核貸由銀行決定")); }
      a.appendChild(el("h2", null, ask ? "想跟家裡確認" : "申請前先確認"));
      a.appendChild(facts([
        ask ? ask + " 萬可以準備到多少？最大一筆是學費 " + wan(tuition.amount) + "，" + month(tuition.ym) + "前要付" : null,
        m.loan || short ? "家庭年收入是否在 200 萬以下？這會決定能不能申請教育部留學貸款" : null,
        more > 0 ? "英鎊漲 10% 會多 " + wan(more) + (ask ? "，這筆由誰準備？" : "，要另外準備") : null,
        c.visa_funds ? "申請簽證前，誰的帳戶可以放約 " + wan(c.visa_funds.total_gbp * c.budget.fx_rate) + "、連續 " + c.visa_funds.hold_days + " 天？這是存款證明，不是額外花費，台灣學生通常免附" : null]));
      var others = chosen().filter(function (y) { return y !== c && money(y).total && !y.language_class; }).slice(0, 2);
      if (others.length && !admitted(c)) a.appendChild(el("p", "tip", "其他考慮中的學校：" + others.map(function (y) { return y.school_name_zh + "約 " + wan(money(y).total); }).join("、")));
      a.appendChild(el("p", "tip", "生活費採英國簽證最低標準，實際可能更高" + (insured(c) || x.told ? "" : "；學校可能要求的保險未計入") + (intake !== "2027-09" ? "；以 2027 年學費估算" : "") + "。匯款前請核對學校官網公布的帳戶，留意假學校與假房東"));
      a.appendChild(el("p", "tip", "學費依 " + (c.offer && c.offer.tuition_gbp !== undefined ? "學校來信" : c.school_name + " 官網（" + day(c.cost.items.tuition.updated_at) + "）") + "，生活費與簽證依 gov.uk（" + day(c.cost.items.living.updated_at) + "），1 英鎊＝" + c.budget.fx_rate + " 元。" + day(today()) + " 由留學柴務長試算，AI 輔助產生，僅供參考，決定前請向學校與銀行確認"));
      function table(list) { var t = el("table", "sum"), bd = el("tbody"); list.filter(Boolean).forEach(function (y) { var tr = el("tr"), th = el("th", null, y[0]); th.scope = "row"; tr.appendChild(th); tr.appendChild(el("td", null, y[1])); bd.appendChild(tr); }); t.appendChild(bd); a.appendChild(t); }
    }, { wide: true });
  }


  // ---------- 對話：小柴一次問一件事，答案都從聊天裡來 ----------
  /** draft：聊到現在知道的；asking：正在問哪一題；docs：已確認、還沒送出的文件；later：還沒出計畫前學生問的問題。 */
  var draft = {}, asking = null, docs = [], later = [], told = {}, speaking = Promise.resolve(), introduced = false, cardNode = null, repaintCard = null, petTimer = null;

  function toChat() { document.body.classList.add("chatting"); $("scene").hidden = true; $("scene").textContent = ""; $("chat").hidden = false; $("composer").hidden = false; }
  var holdUntil = 0; // 剛把做法捲到開頭：先別被拉到最底
  function atEnd() { var l = $("chat"); if (Date.now() < holdUntil) return; l.scrollTo({ top: l.scrollHeight, behavior: still.matches ? "auto" : "smooth" }); }
  function put(node) { $("chat").appendChild(node); requestAnimationFrame(atEnd); return node; }
  function act(name, ms) { // 演完就回到原本的樣子
    if (!pet.live) return; clearTimeout(petTimer);
    if (name === "celebrate") cheerAll();
    if (window.Critters3D.STATES.indexOf(name) !== -1) { pet.live.set(name); if (ms) petTimer = setTimeout(function () { if (pet.live && !busy) pet.live.set($("say").value.trim() ? "listen" : "idle"); }, ms); } else pet.live.play(name);
  }
  function mine(text) { var b = el("div", "msg me step-in"); b.appendChild(el("p", null, text)); put(b); }
  /** 小柴說一段話：先停一下像在想，再一句一句出來，嘴巴跟著動。mood 是說完後的表情。 */
  function speak(text, opts) {
    opts = opts || {};
    speaking = speaking.then(async function () {
      var b = el("div", "msg shiba"), p = el("p"), dots = el("span", "dots"); dots.appendChild(el("i")); dots.appendChild(el("i")); dots.appendChild(el("i")); b.setAttribute("aria-busy", "true"); b.appendChild(dots); put(b);
      await wait(still.matches ? 0 : opts.quick ? 160 : 420);
      dots.remove(); b.appendChild(p); b.removeAttribute("aria-busy");
      var parts = String(text).split(/(?<=[，。？：])/), at = 0; act("talk");
      parts.forEach(function (t) { var s = el("span", "bit", t); s.style.setProperty("--d", at + "ms"); at += still.matches ? 0 : 90 + t.length * 22; p.appendChild(s); });
      atEnd(); await wait(Math.min(at, 2600));
      if (opts.move) act(opts.move); act(opts.mood || "idle", opts.mood && opts.mood !== "idle" ? 4200 : 0);
      if (opts.after) opts.after();
    }).catch(function (e) { console.error(e); });
    return speaking;
  }
  /** 輸入框上面的快速回答。每一項：[顯示文字, 按下去做什麼]。 */
  function chips(list) {
    var box = $("chips"); box.textContent = "";
    (list || []).filter(function (x) { return modelReady || (x[1] !== pickFile && !/已經錄取|獎學金/.test(x[0])); }).forEach(function (x, i) { var b = button("chip step-in", x[0], function () { if (busy) return; touched(); holdUntil = 0; x[1](x[0]); }); b.style.setProperty("--i", i); box.appendChild(b); });
    requestAnimationFrame(atEnd);
  }
  function touched() { if (pet.live) pet.live.touch(); }

  var ASK = {
    background: { text: "先認識你一下：念哪間學校、什麼系？平均成績大概多少？一次說完就好", chips: function () { return [["上傳成績單", pickFile], ["我已經錄取了", function (t) { mine(t); speak("恭喜你。把錄取通知傳上來，我直接照上面的學費和期限算", { move: "celebrate", mood: "happy" }); chips([["上傳錄取通知", pickFile], ["手邊沒有檔案", function (x) { mine(x); speak("沒關係，用你的成績也能算。" + ASK.background.text); chips(ASK.background.chips().slice(0, 1)); }]]); }], ["看例子", function () { $("say").value = "政大資管，平均 82，想讀資料科學"; $("say").focus(); act("listen"); }]]; } },
    school: { text: "你念哪間學校？", chips: function () { return [["上傳成績單", pickFile]]; } },
    department: { text: "是什麼系呢？", chips: function () { return [["上傳成績單", pickFile]]; } },
    grade: { text: "平均成績大概多少？百分制或 GPA 都可以", chips: function () { return [["上傳成績單", pickFile]].concat([75, 80, 85].map(function (n) { return ["大約 " + n + " 分", function (t) { answer(t, { grade_percent: n }); }]; })); } },
    scale: { text: "你們學校的 GPA 滿分是 4.3 還是 4.0？", chips: function () { return ["4.3", "4.0"].map(function (s) { return [s, function (t) { answer(t, { gpa_scale: s }); }]; }); } },
    fields: { text: "想往哪個方向念？", chips: function () { return FIELDS.map(function (f) { return [f[0], function (t) { answer(t, { fields: [f[1]] }); }]; }); } },
    family: { text: "接著看錢。家裡大概能支援多少？還沒談過也沒關係", money: true, chips: function () { return [["還沒跟家裡談", { family_wan: 0, family_open: true }], ["大概 100 萬", { family_wan: 100, family_open: true }], ["大概 150 萬", { family_wan: 150, family_open: true }], ["最多 150 萬", { family_wan: 150, family_open: false }], ["不靠家裡", { family_wan: 0, family_open: false }]].map(function (x) { return [x[0], function (t) { answer(t, x[1]); }]; }); } },
    self: { text: "那你自己呢？現在有多少存款、每個月能存多少？", money: true, chips: function () { return [["還是學生，沒什麼存款", { own_wan: 0, saving_wan: 0 }], ["學生，存款 10 萬", { own_wan: 10, saving_wan: 0 }], ["在工作，存款 30 萬，每月存 1 萬", { own_wan: 30, saving_wan: 1 }], ["在工作，存款 60 萬，每月存 2 萬", { own_wan: 60, saving_wan: 2 }]].map(function (x) { return [x[0], function (t) { answer(t, x[1]); }]; }); } },
    own: { text: "現在自己手上大概有多少存款？", money: true, chips: function () { return [0, 10, 30, 60].map(function (n) { return [n ? n + " 萬" : "還沒有存款", function (t) { answer(t, { own_wan: n }); }]; }); } },
    saving: { text: "開學前，每個月大概能存多少？", money: true, chips: function () { return [["還沒有收入", 0], ["1 萬", 1], ["2 萬", 2], ["3 萬以上", 3]].map(function (x) { return [x[0], function (t) { answer(t, { saving_wan: x[1] }); }]; }); } },
  };
  /** 還缺什麼就問什麼；回傳要問的題目，都齊了回傳 null。 */
  function missing() {
    var d = draft;
    if (!result) {
      if (docs.some(function (x) { return x.kind === "school"; }) && !d.university && !d.department) return null; // 只有錄取通知：先算那一所
      var grade = d.grade_percent !== undefined || d.gpa !== undefined;
      if (!d.university && !d.department && !grade) return "background"; if (!d.university) return "school"; if (!d.department) return "department"; if (!grade) return "grade";
      if (d.grade_percent === undefined && !d.gpa_scale) return "scale";
      if (!(d.fields || []).length) { var guess = window.Departments.fieldsFor(window.Departments.tagsOf(d.department)); if (guess.length) { d.fields = guess; d.guessed = true; } else return "fields"; }
      return null;
    }
    if (d.family_wan === undefined) return "family"; if (d.own_wan === undefined && d.saving_wan === undefined) return "self"; if (d.own_wan === undefined) return "own"; if (d.saving_wan === undefined) return "saving";
    return null;
  }
  function askNow(lead, opts) {
    asking = missing(); var q = ASK[asking]; if (!q) return false;
    $("agree").hidden = false; $("agree-text").textContent = q.money ? "回答金額即表示同意用來試算" : "傳送即表示同意";
    speak((lead ? lead + "。" : "") + q.text, Object.assign({ quick: true, after: function () { if ($("say") && matchMedia("(pointer: fine)").matches) $("say").focus({ preventScroll: true }); } }, opts)); chips(q.chips()); return true;
  }
  /** 點快速回答：內容已經確定，不用經過 AI。 */
  function answer(text, facts) { holdUntil = 0; mine(text); chips([]); act("nod"); take({ intent: "facts", facts: facts, reply: "", mood: "calm" }); }

  /** 學生打字送出。 */
  async function hear(text) {
    if (busy || !text) return;
    if (text.length > 280) { $("say").value = ""; grow(); addDocs([{ text: text }]); return; } // 整封信貼進來：當成文件讀
    touched(); holdUntil = 0; mine(text); chips([]); $("say").value = ""; grow(); busy = true; act("think"); $("send").disabled = true;
    var out = null;
    try { await ensurePlan(); out = await post("/api/listen", { plan_id: planId, text: text, asking: asking }); } catch (e) { busy = false; $("send").disabled = false; if (e.status === 404) { expired(); return; } speak("連線不太穩，剛剛那句我沒聽到，再傳一次好嗎", { mood: "worry" }); $("say").value = text; return; }
    busy = false; $("send").disabled = false; take(out, text);
  }
  function expired() { speak("這份規劃放太久已經清掉了，我們重新開始", { mood: "worry" }); chips([["重新開始", start]]); }

  /** 聽懂之後：有新資料就更新，有限制就重新找做法，有問題就去查。 */
  function take(out, text) {
    var f = out.facts || {}, had = result ? funds() : null, k = Object.keys(f), mood = out.mood === "calm" ? "idle" : out.mood === "think" ? "idle" : out.mood;
    k.forEach(function (x) { if (x === "fields") { draft.fields = f.fields; draft.guessed = false; } else draft[x] = f[x]; });
    if (f.grade_percent !== undefined) { delete draft.gpa; delete draft.gpa_scale; }
    var lead = out.reply || (k.length ? "記下來了" : "");
    if (!result) {
      if (out.question && text) { later.push(text); lead = out.intent === "change" ? "好，等學校出來我就照這個調整" : "這題我先記著，等計畫出來就查給你"; }
      if (!k.length && !lead) lead = "我還不太確定你的意思";
      if (askNow(lead, { mood: mood })) return;
      speak(lead + (draft.guessed ? "。依你的科系，先看" + draft.fields.map(fieldName).join("和") + "，之後想換再跟我說" : "") + "。我請貓頭鷹去翻學校資料", { quick: true }); sendBackground(); return;
    }
    if (k.length) {
      if (["university", "department", "grade_percent", "gpa", "gpa_scale", "fields"].some(function (x) { return f[x] !== undefined; }) && known && (f.fields || f.grade_percent !== undefined || f.gpa !== undefined)) { speak(lead + "，我重新比對一次", { quick: true, mood: mood }); sendBackground(); return; }
      if (f.ielts !== undefined) { speak(lead + "，我用這個成績再比對一次", { quick: true }); turn({ type: "adjust", path: "language", value: f.ielts }); return; }
      if (askNow(lead, { mood: mood })) return;
      speak(lead + (had === null ? "。錢的部分都有了，我請大家一起算" : "，我重新算一次"), { quick: true, mood: mood }); sendFunds(); return;
    }
    if (out.intent === "wish" && funds() !== null) { chips([]); mix({ loan: 0, save: 0, family: 0 }); wish = [wish, out.wish].filter(Boolean).join("，").slice(0, 100); speak(lead || "了解，我請大家照這個條件重新找", { quick: true, move: "nod" }); carry = null; before = null; tellPlan({ quiet: true }); return; }
    if (out.intent === "school" && out.school) { var c = result.r.candidates.find(function (x) { return x.program_id === out.school; }); if (c) { pickSchool(c, lead); return; } }
    if (out.intent === "paper") { openPaper(); return; } if (out.intent === "save") { keepIt(); return; } if (out.intent === "schools") { openSchools(); nextChips(); return; } if (out.intent === "costs") { openMoney(); nextChips(); return; }
    if (out.intent === "dates") { var ds = allDates(chosen()); if (ds.length) { openDates(ds); nextChips(); return; } }
    if (out.intent === "out") { speak(lead, { quick: true, mood: "idle", move: "shake" }); if (out.out === "field") chips(ASK.fields.chips()); else if (out.out === "school") chips([["看看現在有的學校", openSchools], ["回到我的計畫", function () { drop(target()); nextChips(); }]]); else nextChips(); return; }
    if (out.intent === "chat" || !text) { speak(lead || "這句我沒有聽懂，換個說法再跟我說一次", { quick: true, mood: mood }); nextChips(); return; }
    if (out.intent === "change" && lead) speak(lead, { quick: true, move: "nod" });
    lookUp(text);
  }
  function fieldName(t) { var f = FIELDS.find(function (x) { return x[1] === t; }); return f ? f[0] : t; }

  /** 問題交給會查資料的小柴（可以用工具查學校、獎學金、重新試算）。 */
  function lookUp(text) {
    act("read"); chips([]); var w = put(el("div", "msg shiba")), d = el("span", "dots"); d.appendChild(el("i")); d.appendChild(el("i")); d.appendChild(el("i")); w.appendChild(d);
    var gone = function () { w.remove(); };
    turn({ type: "message", text: text }, function (msgs) { gone(); msgs.filter(function (m) { return m.text; }).forEach(function (m) { speak(m.shrug ? "這個我還調整不了。可以換的有英國的城市、預算、入學時間和申請領域，直接跟我說就好" : plainly(m.text), { quick: true }); }); speaking.then(nextChips); });
    (function tidy() { if (!w.isConnected) return; if (!busy) { gone(); return; } setTimeout(tidy, 200); })();
  }

  function sendBackground() {
    var d = draft, only = !d.university && !d.department, list = docs.map(function (x) { return x.send; }); introduced = false;
    turn(only ? { type: "background", docs: list } : { type: "background", university: d.university, department: d.department, grade: { scale: d.grade_percent !== undefined ? "100" : d.gpa_scale, number: d.grade_percent !== undefined ? d.grade_percent : d.gpa, percentage: null }, field_tags: d.fields, docs: list });
  }
  function sendFunds() {
    mix({ loan: 0, save: 0, family: 0 }); wish = ""; carry = null; before = null;
    turn({ type: "funds", own: draft.own_wan * 10000, family: draft.family_wan * 10000, saving: Math.min(100, draft.saving_wan) * 10000, family_open: draft.family_open !== false, budget: (result && result.r.budget_twd) || null });
  }

  /** 伺服器算完（或從抽屜改了東西）都會到這裡：小柴把新的結果說出來。 */
  function showResult() {
    var r = result.r, all = r.candidates || [], c = all.length ? target() : null; toChat(); $("restart").hidden = false; document.body.classList.add("has-plan"); showPet("shiba");
    fromServer(); asking = null; $("agree").hidden = true;
    if (reopen) { var next = reopen; reopen = null; setTimeout(function () { if (result) next(); }, 450); }
    if (result.note) { speak(plainly(result.note), { quick: true }); result.note = null; nextChips(); return; }
    if (!c) { speak(r.only_letters && !all.length ? "這封來信拿掉了。跟我說你的學校、科系和成績，我改幫你找課程" : all.length ? "這些課程的學費學校都還沒公布，先換個方向或條件看看" : "照現在的條件找不到課程，放寬一點試試", { mood: "worry" }); chips([["調整條件", openFilters], ["換個方向", function () { draft.fields = []; speak(ASK.fields.text, { quick: true }); chips(ASK.fields.chips()); }]]); return; }
    // 換了地區、領域或入學時間：從新條件裡最適合的重新看起，不停在原本那所
    var asked = r.asked_for || {}, sig = JSON.stringify([asked.city, asked.fields, r.intake]), moved = told.sig !== undefined && told.sig !== sig; told.sig = sig;
    if (moved) { focus = null; carry = null; before = null; c = target() || c; }
    focus = c.program_id;
    if (draft.ielts !== undefined && !(known || {}).language) { var v = draft.ielts; delete draft.ielts; turn({ type: "adjust", path: "language", value: v }); return; }
    if (funds() === null) { introduce(c); return; }
    var key = [result.revision, focus, wish].join("|"); if (told.key === key) { nextChips(); return; } told.key = key; if (moved) { mix({ loan: 0, save: 0, family: 0 }); tellMoved(asked); } tellPlan({});
  }
  /** 伺服器記得的資料帶回對話（重新整理、從抽屜改過之後）。 */
  function fromServer() {
    var k = known || {}, f = result.r.funds; if (k.university) draft.university = k.university; if (k.department) draft.department = k.department; if (k.field_tags) draft.fields = k.field_tags;
    if (k.scale === "100") draft.grade_percent = k.number; else if (k.number) { draft.gpa = k.number; draft.gpa_scale = k.scale; }
    if (f && typeof f.own_twd === "number") { draft.own_wan = Math.round(f.own_twd / 10000); draft.family_wan = Math.round((f.family_twd || 0) / 10000); draft.saving_wan = Math.round((f.saving_twd || 0) / 10000); draft.family_open = f.family_open !== false; }
  }

  /** 換條件之後：先說找到幾個，再列出來；地區內太少時講清楚。 */
  function tellMoved(asked) {
    var all = fits(result.r), near = all.filter(function (c) { return !c.outside; }), names = (asked.city_names || []), place = names.length ? (names.length > 2 ? "這個地區" : names.join("和")) : "", some = result.r.candidates.some(function (c) { return c.outside; });
    var row = chosen().filter(function (y) { return money(y).total && !y.language_class && (!place || !some || !y.outside); });
    if (place && !near.length) { speak(place + "目前沒有符合你條件的課程，我先列其他地方的給你參考", { mood: "worry", quick: true }); return; }
    speak((place || "新條件") + "有 " + near.length + " 個課程符合" + (place && some ? "，比較少，其他地區的我放在選校清單後面" : ""), { quick: true, mood: "happy" });
    speaking = speaking.then(function () { schoolRow(row); });
  }
  function schoolRow(list) { var row = el("div", "msg wide schools step-in"); list.forEach(function (y) { row.appendChild(schoolButton(y)); }); if (list.length) put(row); }

  /** 第一個成果：學校和一年費用先出來，再問錢。 */
  function introduce(c) {
    var set = chosen().filter(function (y) { return money(y).total && !y.language_class; }), n = fits(result.r).length || result.r.candidates.length;
    if (!introduced) {
      introduced = true; var offer = result.r.candidates.filter(admitted)[0], totals = set.map(function (y) { return money(y).total; });
      if (offer) speak("看到了，" + offer.school_name_zh + "的" + title(offer.program_name_zh) + "，一年大約 " + wan(money(offer).total - award(money(offer))), { move: "celebrate", mood: "happy" });
      else speak("找到 " + n + " 個你可以申請的課程。" + (set.length > 1 ? "先看這 " + set.length + " 所，" : "") + "一年大約要準備 " + span(totals), { mood: "happy" });
      speaking = speaking.then(function () { schoolRow(offer ? [offer] : set); });
    }
    speaking.then(function () { askNow(""); });
  }

  /** 計畫：一張會更新的卡片，加上五個 agent 找到的做法。 */
  function tellPlan(opts) {
    var c = target(); if (!c) return; focus = c.program_id; var m = mix(); if (admitted(c)) delete m.intake;
    var p = planFor(c, funds(), m), open = (result.r.funds || {}).family_open !== false, more = Math.max(0, Math.ceil((p.gap - 5000) / 10000));
    if (!opts.quiet) speak(p.state === "done" && !more ? "算好了，以你目前的資金，去" + c.school_name_zh + "可以讀到畢業" : "先看現在的狀況。去" + c.school_name_zh + "一共要準備 " + wan(p.net) + (more ? "，目前還差 " + more + " 萬" : ""), { quick: true, move: p.state === "done" ? "celebrate" : null, mood: p.state === "done" ? "happy" : open ? "idle" : "worry" });
    speaking = speaking.then(function () { drop(c); if (opts.ways !== false) return ways(c); });
    speaking.then(function () { nextChips(); });
  }
  /** 計畫卡只有一張：有變化就移到最新的位置。 */
  function drop(c) {
    if (cardNode) cardNode.remove(); cardNode = el("section", "msg wide plan step-in"); var re = planView(cardNode, c, false); repaintCard = function () { if (cardNode && cardNode.isConnected) re(); }; put(cardNode);
  }
  async function ways(c) {
    Array.prototype.forEach.call(document.querySelectorAll(".crew"), function (n) { n.classList.add("old"); n.querySelectorAll("button").forEach(function (b) { b.disabled = true; }); });
    act("count"); var box = put(crewBox(c, mix())); box.classList.add("msg", "wide");
    await new Promise(function (go) { box.over = go; if (box.ready) go(); });
    team(null); var good = box.run.out && box.run.out.proposals.some(function (p) { return p.state === "done" || p.state === "thin" || p.state === "family"; });
    act(box.run.failed ? "worry" : good ? "happy" : "worry", 3600); if (!box.run.failed) act(good ? "hop" : "nod");
    holdUntil = Date.now() + 2200; setTimeout(function () { box.scrollIntoView({ behavior: still.matches ? "auto" : "smooth", block: "start" }); }, 60);
    if (later.length) { var q = later.shift(); setTimeout(function () { speak("對了，你剛剛提到「" + q + "」", { quick: true, after: function () { lookUp(q); } }); }, 2400); }
  }
  function pickSchool(c, lead) {
    if (!money(c).total || c.language_class) { openSchool(c); nextChips(); return; }
    focus = c.program_id; carry = null; before = null; told.key = [result.revision, focus, wish].join("|");
    if (funds() === null) { openSchool(c); askNow(""); return; }
    mix({ loan: 0, save: 0, family: 0 }); speak(lead || "好，改看" + c.school_name_zh, { quick: true }); tellPlan({});
  }
  async function keepIt() {
    if (saved) { speak("已經儲存好了，關掉再回來也找得到", { quick: true }); nextChips(); return; }
    try { var out = await post("/api/save", { plan_id: planId }); saved = true; mix(mix()); remembered(planId); speak("存好了，會留在這台電腦到 " + day(out.expires_at) + "，想刪除隨時可以在烏龜那裡刪", { quick: true, move: "bow", mood: "happy" }); } catch (e) { speak("剛剛沒有存成功，再試一次好嗎", { mood: "worry" }); }
    nextChips();
  }
  /** 有計畫之後，下一步可以做什麼。 */
  function nextChips() {
    if (!result) return; if (missing()) { askNow(""); return; }
    var say = function (t) { return [t, function (x) { mine(x); if (/[？?]/.test(x)) lookUp(x); else { act("nod"); take({ intent: "wish", facts: {}, wish: x, reply: "", mood: "calm" }); } }]; }, f = result.r.funds || {}, l = [["給家裡看的一頁", function () { openPaper(); }]];
    if (!/貸款/.test(wish)) l.push(say("我不想貸款"), say("貸款最多 50 萬")); if (f.saving_twd && !/延後/.test(wish)) l.push(say("不想延後入學"));
    if (wish) l.push(["清除條件", function (t) { mine(t); wish = ""; carry = null; before = null; mix({ loan: 0, save: 0, family: 0 }); chips([]); speak("好，條件都拿掉，重新找一次", { quick: true }); tellPlan({ quiet: true }); }]);
    l.push(["換一所學校", openSchools]); if (!(known || {}).language) l.push(["補雅思成績", openLanguage]); l.push(say("有哪些獎學金可以申請？")); if (!saved) l.push(["儲存計畫", keepIt]); chips(l);
  }

  // ---------- 文件：直接丟進對話 ----------
  function pickFile() { $("file").click(); }
  function addDocs(list) {
    touched(); toChat(); chips([]); var group = [], asked = false;
    readFiles(list, function (x) {
      if (group.indexOf(x) === -1) { if (x.state !== "reading") return; group.push(x); x.node = put(el("div", "msg me file step-in")); }
      x.node.textContent = ""; x.node.classList.toggle("failed", x.state === "failed"); x.node.appendChild(el("b", null, x.title)); x.node.appendChild(el("small", null, x.note));
      if (x.state === "reading") act("read");
      if (asked || group.some(function (y) { return y.state === "reading"; })) return; asked = true; nextDoc(group.slice());
    });
  }
  /** 一份一份確認：讀到什麼說什麼，學生點頭才採用。 */
  function nextDoc(list) {
    var x = list.shift(); if (!x) { useDocs(); return; }
    if (x.state === "failed") { speak(x.title + "讀不出來，" + x.note + "。換個檔案，或直接打字跟我說", { mood: "worry" }); if (list.length) nextDoc(list); else speaking.then(function () { if (docs.length) useDocs(); else if (!askNow("")) nextChips(); }); return; }
    var go = function () { docs.push({ kind: x.doc.kind, send: { doc_id: x.doc.id, program_id: x.program_id, values: x.values || valuesOf(x.doc) } }); fill(x); nextDoc(list); }, off = function () { discard(x); x.node.classList.add("failed"); nextDoc(list); };
    if (x.doc.kind === "school") { speak("收到學校來信，裡面的學費和期限很重要，請你核對一下", { quick: true }); speaking.then(function () { confirmLetter(x, go, off); }); chips([["核對來信內容", function () { confirmLetter(x, go, off); }], ["不用這封", off]]); return; }
    speak((x.doc.kind === "transcript" ? "成績單讀好了：" : "語言成績讀好了：") + x.note + "。這樣對嗎？", { quick: true, move: "nod" });
    chips([["對，用這個", function (t) { mine(t); go(); }], ["我要修改", function () { confirmLetter(x, go, off); }], ["不用這份", off]]);
  }
  function fill(x) {
    var v = x.values || valuesOf(x.doc); if (x.doc.kind !== "transcript") return;
    if (v.university) draft.university = v.university; if (v.department) draft.department = v.department;
    if (v.percentage_avg) { draft.grade_percent = Number(v.percentage_avg); delete draft.gpa; } else if (v.gpa) { draft.gpa = Number(v.gpa); draft.gpa_scale = v.gpa_scale || draft.gpa_scale; delete draft.grade_percent; }
  }
  function useDocs() {
    if (result) { if (!docs.length) { nextChips(); return; } var list = docs.map(function (x) { return x.send; }); docs = []; introduced = false; told = {}; focus = null; speak("我用新文件重新算一次", { quick: true }); turn({ type: "document", docs: list }); return; }
    if (askNow(docs.length ? "收好了" : "")) return; if (!docs.length) return;
    speak("資料齊了，我請貓頭鷹去翻學校資料", { quick: true }); sendBackground();
  }

  // ---------- 四隻夥伴：平常在旁邊，輪到誰做事誰就動起來；點牠們看細節 ----------
  var mates = {};
  [["B", openSchools], ["C", openMoney], ["D", openPay], ["E", openCare]].forEach(function (d) {
    var c = CREW[d[0]], b = button("mate", "", function () { var x = mates[d[0]]; if (x.live) x.live.play("hello"); if (result) d[1](); else if (d[0] === "E") openPrivacy(); else speak({ B: "貓頭鷹負責查學校，知道你的成績後就會開工", C: "松鼠負責算錢，等等會把每一筆都列給你看", D: "信鴿負責付款，什麼時候付、怎麼匯都問牠" }[d[0]], { quick: true }); }), f = face(c.kind); b.appendChild(f); b.appendChild(el("span", null, c.open)); b.dataset.agent = d[0]; $("dock").appendChild(b); mates[d[0]] = { node: b, live: null, face: f };
  });
  /** 換成會動的：頁面穩定後一隻一隻來，平常各自有小習慣。 */
  function wakeMates() {
    if (!window.Critters3D) return; var list = Object.keys(mates);
    (function next(n) { var x = mates[list[n]]; if (!x) return; setTimeout(function () { if (!x.live) { var k = CREW[list[n]].kind; x.live = window.Critters3D.mount(x.face, k, { size: 80, yaw: k === "squirrel" ? -.3 : k === "pigeon" ? -.22 : .2, alive: true }); if (x.live) x.live.play("hello", 120); } next(n + 1); }, 260); })(0);
  }
  /** 輪到誰，誰就做自己的工作；其他的看著牠。 */
  function team(agent) {
    var order = Object.keys(mates), at = order.indexOf(agent);
    order.forEach(function (k, n) { var x = mates[k], on = k === agent; x.node.classList.toggle("on", on); if (!x.live) return; x.live.set(on ? "work" : "idle"); x.live.turn(at === -1 || on ? null : at > n ? .45 : -.45, 0); });
    if (pet.live && at !== -1) pet.live.turn(at < 2 ? -.4 : .4, -.05); else if (pet.live) pet.live.turn(null, 0);
  }
  /** 好消息：大家跟著開心，一隻接一隻。 */
  function cheerAll() { Object.keys(mates).forEach(function (k, n) { var x = mates[k]; if (!x.live) return; setTimeout(function () { x.live.set("happy"); setTimeout(function () { if (!x.node.classList.contains("on")) x.live.set("idle"); }, 2600); }, 140 + n * 110); }); }

  /** 算學校的時候：夥伴依序動一下。 */
  function startRelay() {
    var order = ["B", "C", "D", "E"], now = -1; act("think");
    function show(a) { var n = order.indexOf(a); if (n > now) { now = n; team(a); } }
    show("B");
    return { to: show, finish: async function (ran, live) { if (!still.matches) { var rest = order.filter(function (a) { return ran.indexOf(a) !== -1 && order.indexOf(a) > now; }); await wait(320); for (var k = 0; k < rest.length; k++) { if (!live()) break; show(rest[k]); await wait(320); } } team(null); } };
  }

  // ---------- 輸入框 ----------
  function grow() { var t = $("say"); t.style.height = "auto"; t.style.height = Math.min(120, t.scrollHeight) + "px"; }
  $("say").addEventListener("input", function () { grow(); touched(); if (!busy && pet.live) pet.live.set(this.value.trim() ? "listen" : "idle"); });
  $("say").addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); hear(this.value.trim()); } }); // 注音選字按 Enter 不會送出
  $("composer").addEventListener("submit", function (e) { e.preventDefault(); hear($("say").value.trim()); });
  $("attach").addEventListener("click", pickFile); $("agree-link").addEventListener("click", openPrivacy);
  $("file").addEventListener("change", function () { var l = Array.prototype.slice.call(this.files, 0, 4); this.value = ""; if (l.length) addDocs(l); });
  var dragging = 0;
  document.addEventListener("dragenter", function (e) { if (!modelReady || $("chat").hidden || !e.dataTransfer || Array.prototype.indexOf.call(e.dataTransfer.types, "Files") === -1) return; dragging++; document.body.classList.add("dropping"); act("want"); });
  document.addEventListener("dragover", function (e) { if (document.body.classList.contains("dropping")) e.preventDefault(); });
  document.addEventListener("dragleave", function () { if (dragging && !--dragging) { document.body.classList.remove("dropping"); act("idle"); } });
  document.addEventListener("drop", function (e) { if (!document.body.classList.contains("dropping")) return; e.preventDefault(); dragging = 0; document.body.classList.remove("dropping"); act("hop"); var l = Array.prototype.slice.call(e.dataTransfer.files, 0, 4); if (l.length) addDocs(l); });
  // 摸摸頭：在牠身上來回滑會瞇眼；點一下會反應
  var strokes = 0, strokeAt = 0;
  $("pet").addEventListener("pointermove", function (e) { var n = Date.now(); if (n - strokeAt > 400) strokes = 0; strokeAt = n; strokes += Math.abs(e.movementX) + Math.abs(e.movementY); if (strokes > 260 && !busy) { strokes = 0; act("enjoy", 1600); } });
  $("pet").addEventListener("pointerdown", function () { if (!pet.live || busy) return; touched(); act(["hop", "wave", "coin", "twitch"][Math.floor(Math.random() * 4)]); });

  function greet() {
    toChat(); showPet("shiba"); act("wave"); asking = "background"; $("agree").hidden = false; $("agree-text").textContent = "傳送即表示同意";
    speak("嗨，我是小柴。想去英國念碩士，錢要從哪裡來，我陪你一步一步算清楚", { quick: true }); askNow("");
    if (remembered()) { var old = remembered(); speaking.then(function () { if (result || !$("chips").firstChild) return; $("chips").insertBefore(button("chip on", "繼續上次的規劃", function () { resume(old); }), $("chips").firstChild); }); }
  }

  // ---------- 啟動 ----------
  $("restart").addEventListener("click", function () {
    if (!result || saved) { start(); return; }
    openSheet("shiba", "尚未儲存這份規劃", function (box) {
      box.appendChild(el("p", null, "重新規劃後，目前的結果將無法恢復"));
      var t = el("div", "tools"); t.appendChild(button("pick", "儲存後重新規劃", async function () { try { await post("/api/save", { plan_id: planId }); remembered(planId); start(); } catch (err) { this.textContent = "儲存失敗，請再試一次"; } })); t.appendChild(button("pick quiet-pick", "不儲存，重新規劃", start)); box.appendChild(t);
    });
  });
  (async function boot() {
    toChat(); showPet("shiba");
    try {
      var out = await fetch("/api/options").then(function (x) { return x.json(); });
      modelReady = out.model_available; $("attach").hidden = !modelReady; // AI 連不上時不放上傳
      schools = out.universities || []; schools.forEach(function (n) { var o = el("option"); o.value = n; $("schools").appendChild(o); });
    } catch (e) { /* 沒有學校名單也能自己打 */ }
    if (here()) resume(here(), true); else start();
  })();
  if (window.Critters3D) setTimeout(function () { window.Critters3D.warm(); setTimeout(wakeMates, 500); }, 900);
})();
