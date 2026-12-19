/* 留學柴物長：先給結果，邊看邊補。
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
  var planId = null, busy = false, saved = false, result = null, known = null, trace = [], talk = [], reopen = null, turnNo = 0, modelReady = true, schools = [];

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
  function showPet(kind, mood, size) {
    var box = $("pet"), was = box.offsetWidth;
    box.className = "pet" + (size ? " " + size : "");
    if (pet.kind === kind && was !== box.offsetWidth && !still.matches) box.animate([{ transform: "scale(" + was / box.offsetWidth + ")" }, { transform: "none" }], { duration: 750, easing: "cubic-bezier(.05,.8,.15,1)" });
    document.body.setAttribute("data-who", kind);
    if (pet.kind !== kind) {
      if (pet.live) pet.live.destroy();
      var host = $("pet-body");
      host.textContent = "";
      pet.live = window.Critters3D ? window.Critters3D.mount(host, kind, { size: 256, yaw: kind === "squirrel" ? -.3 : .25 }) : null;
      if (!pet.live) { var img = el("img"); img.alt = ""; img.src = "assets/critters/" + kind + ".webp"; host.appendChild(img); }
      pet.kind = kind;
      host.classList.remove("in"); void host.offsetWidth; host.classList.add("in");
    }
    if (pet.live) pet.live.set(mood);
  }
  // 回彈：手放開時輕輕彈高 4% 就停穩（壓扁在 CSS 的 :active，一碰就有）
  document.addEventListener("pointerup", function (e) {
    var b = e.target.closest && e.target.closest(".pick, .btn, .dock button, .trio button");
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
  $("pet").addEventListener("pointerdown", function () { if (pet.live && !still.matches) pet.live.hop(); });

  // ---------- 換場 ----------
  var sceneNo = 0;
  async function scene(build, opts) {
    opts = opts || {};
    var mine = ++sceneNo, box = $("scene");
    if (box.childNodes.length && !still.matches) { box.classList.add("leaving"); await wait(110); if (mine !== sceneNo) return; }
    box.textContent = "";
    box.classList.remove("leaving");
    $("stage").classList.toggle("wide", !!opts.wide);
    $("dock").hidden = !opts.dock;
    document.body.classList.remove("moved"); // 換頁後滑鼠還停在原處，等真的移動才顯示滑過效果，免得像已經選好
    document.body.classList.toggle("at-home", !!opts.home);
    build(box);
    var i = 0;
    Array.prototype.forEach.call(box.querySelectorAll("h1, .lead, .quick, .road, .sources, .note, .picks > .pick, .typed > *, .go, .fine, .below, .answer, .part, .relay, .home > *"), function (n) { n.classList.add("step-in"); n.style.setProperty("--i", i++); });
    scrollTo(0, 0);
    var h = box.querySelector("h1"), input = opts.home ? null : box.querySelector("input:not([type=file])");
    if (input && matchMedia("(pointer: fine)").matches) input.focus({ preventScroll: true });
    else if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  }

  /** 標題在逗號後面才換行，不把一個詞切成兩半。 */
  function headline(t, cls, tag) { var h = el(tag || "h1", cls); String(t).split(/(?<=，)/).forEach(function (x) { h.appendChild(el("span", "clause", x)); }); return h; }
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
    var thinking = setTimeout(function () { if (pet.live) pet.live.set("think"); }, 200);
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
    closeSheet(true);
    showPet("shiba", "idle");
    scene(function (box) { box.appendChild(el("h1", null, title)); if (why) box.appendChild(el("p", "lead", why)); var g = el("div", "go"); g.appendChild(button("btn", label, retry)); if (result) g.appendChild(button("plain", "返回結果", showResult)); box.appendChild(g); });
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
      tray = []; pending = []; loans = {};
      showResult(); writeNotes(); return;
    }
    if (!main.ui && result) { result.note = main.text; result.changed = false; showResult(); return; }
    if (ui.type === "form_error") { if (homeError) homeError(ui.text); else home(ui.text); return; }
    if (ui.type === "blocked") { problem("這次未能產生結果", "再試一次", function () { turn({ type: "retry" }); }, "你填寫的資料都已保留"); return; }
    if (ui.type === "human") { if (result) openPeople(); else start(); return; }
    if (ui.type === "questions" && Q[ui.fields[0].path]) { closeSheet(true); ask(ui.fields[0]); return; }
    if (ui.type === "questions" && /^finance\./.test(ui.fields[0].path) && result) { showResult(); openFunds(); return; }
    closeSheet(true); home();
  }

  /** AI 在背景寫的說明，好了就換上；不擋畫面，沒寫成也不影響結果。 */
  async function writeNotes() {
    if (!modelReady || !result || result.r.notes_by_ai) return;
    var rev = result.revision, id = planId;
    try { var out = await post("/api/notes", { plan_id: id }); if (out.notes && result && planId === id && result.revision === rev) { result.r = out.notes.report; result.review = out.notes.review; } } catch (e) { /* 保留固定寫法 */ }
  }

  // ---------- 首頁：四項資料，或上傳文件自動帶入 ----------
  var homeError = null, opening = null, tray = [];
  async function start() {
    closeSheet(true);
    if (planId && !saved) post("/api/forget", { plan_id: planId }).catch(function () {}); // 沒儲存就重新規劃：伺服器上的資料一起清掉
    result = null; known = null; trace = []; talk = []; tray = []; pending = []; focus = null; loans = {}; crews = {}; wish = ""; before = null; carry = null; try { sessionStorage.removeItem("shiba-mix"); } catch (e) { /* 沒有也沒關係 */ } reopen = null; planId = null; opening = null; here(null); busy = false; saved = false; turnNo++;
    home();
  }
  /** 第一次要用到伺服器時才開一份規劃（上傳或送出）。 */
  function ensurePlan() {
    if (planId) return Promise.resolve();
    if (!opening) opening = (async function () {
      var mine = turnNo, out = await post("/api/session");
      await post("/api/turn", { plan_id: out.plan.plan_id, input: { type: "consent", level: 1, choice: out.model_available ? "grant_ai" : "grant_form" } });
      if (mine !== turnNo) throw new Error("已重新開始");
      planId = out.plan.plan_id; modelReady = out.model_available; here(planId);
    })().catch(function (e) { opening = null; throw e; });
    return opening;
  }
  function home(error) {
    var k = known || {}, scale = Math.max(0, SCALES.findIndex(function (x) { return x[1] === k.scale; })), touched = !!k.field_tags, picked = (k.field_tags || []).slice();
    $("restart").hidden = !planId;
    showPet("shiba", "idle", "perch");
    scene(function (box) {
      box.appendChild(headline(result ? "編輯背景資料" : "規劃你的英國碩士"));
      if (!result) box.appendChild(headline("依成績列出保底、適中與夢幻課程，並試算一年總費用", "lead", "p"));
      if (!result && remembered()) { var last = el("div", "go"); last.appendChild(button("plain", "繼續上次的規劃", function () { resume(remembered()); })); box.appendChild(last); }
      var f = el("form", "home"); f.noValidate = true; box.appendChild(f);
      var files = el("div", "tray"), chips = el("div", "chips"), tip = el("p", "note");
      if (modelReady) {
        f.appendChild(filePicker("上傳文件自動帶入", "成績單、語言成績或錄取通知", addFiles, true)); f.appendChild(files);
        var agree = el("p", "fine tight"); agree.appendChild(document.createTextNode("上傳或繼續即表示同意")); agree.appendChild(button("plain inline", "資料使用說明", openPrivacy)); f.appendChild(agree);
      }
      var goal = el("div", "field"); goal.appendChild(el("span", "name", "申請領域（可複選）")); goal.appendChild(chips); chips.setAttribute("role", "group"); chips.setAttribute("aria-label", "申請領域，可複選"); f.appendChild(goal);
      FIELDS.forEach(function (x) { var b = button("pick", x[0], function () { touched = true; clear(); var at = picked.indexOf(x[1]); if (at === -1) picked.push(x[1]); else picked.splice(at, 1); paint(); }); b.setAttribute("data-tag", x[1]); chips.appendChild(b); });
      function paint() { Array.prototype.forEach.call(chips.children, function (b) { b.setAttribute("aria-pressed", String(picked.indexOf(b.getAttribute("data-tag")) !== -1)); }); }

      var uni = field("學校", "例如 國立政治大學", k.university), dept = field("科系", "例如 資訊管理學系", k.department), avg = field("平均成績", SCALES[scale][2], k.number), pct = field("百分制平均（選填）", "例如 82", k.percentage);
      uni.input.setAttribute("list", "schools"); avg.input.inputMode = "decimal"; pct.input.inputMode = "decimal";
      pct.label.appendChild(el("small", null, "多數英國大學以百分制公布台灣學生門檻，補上才能分出保底、適中與夢幻"));
      var seg = segment(SCALES.map(function (x) { return x[0]; }), scale, "計分方式", function (n) { scale = n; avg.input.placeholder = SCALES[n][2]; pct.label.hidden = n === 0; });
      avg.label.appendChild(seg.node); pct.label.hidden = scale === 0;
      var pair = el("div", "pair"); pair.appendChild(uni.label); pair.appendChild(dept.label); f.appendChild(pair); f.appendChild(avg.label); f.appendChild(pct.label);
      // 打完科系就先選好常見的申請領域，想換再點
      function suggest() { if (touched) return; var t = window.Departments.fieldsFor(window.Departments.tagsOf(dept.input.value)); if (t.length) { picked = t; paint(); } }
      dept.input.addEventListener("input", suggest); paint();

      f.appendChild(tip);
      var go = el("button", "btn", result ? "更新結果" : "查看選校與費用"); go.type = "submit"; f.appendChild(go);
      if (result) f.appendChild(button("plain", "返回結果", showResult));
      if (!modelReady) { var fine = el("p", "fine tight"); fine.appendChild(document.createTextNode("繼續即表示同意")); fine.appendChild(button("plain inline", "資料使用說明", openPrivacy)); f.appendChild(fine); }
      // 錯誤寫在那一欄下面，手機鍵盤彈出來也看得到
      function clear() { tip.textContent = ""; f.querySelectorAll(".wrong").forEach(function (n) { n.remove(); }); }
      function wrong(where, text) { clear(); var n = el("p", "note wrong", text); n.setAttribute("role", "alert"); where.appendChild(n); var i = where.querySelector("input, button"); if (i) i.focus(); }
      f.addEventListener("input", clear);
      homeError = function (t) { clear(); tip.textContent = t; go.disabled = false; tip.scrollIntoView({ block: "center", behavior: "smooth" }); };
      if (error) tip.textContent = error;

      // ---- 文件：放進來就開始讀，讀到的直接填進欄位；錄取通知讀完直接請你確認 ----
      function drop(x) { tray.splice(tray.indexOf(x), 1); discard(x); drawTray(); }
      function drawTray() {
        files.textContent = "";
        tray.forEach(function (x) {
          var letter = x.doc && x.doc.kind === "school", b = button("doc " + x.state, "", function () { if (letter) confirmLetter(x, confirmed, drop); });
          b.appendChild(el("b", null, x.title)); b.appendChild(el("small", null, x.note)); b.disabled = !letter; files.appendChild(b);
          var off = button("doc-x", "移除", function () { drop(x); }); off.setAttribute("aria-label", "移除 " + x.title); files.appendChild(off);
        });
      }
      function blank() { return !uni.input.value.trim() && !dept.input.value.trim() && !avg.input.value.trim(); }
      function confirmed() { drawTray(); if (blank() && !tray.some(function (x) { return x.state === "reading" || x.state === "check"; })) send(); } // 只有錄取通知：確認完直接看費用
      function fill(node, value) { if (value === undefined || value === null) return; node.value = String(value); node.classList.remove("filled"); void node.offsetWidth; node.classList.add("filled"); }
      function addFiles(list) {
        clear();
        readFiles(list, function (x) {
          if (tray.indexOf(x) === -1) { if (x.state !== "reading") return; tray.push(x); }
          drawTray();
          if (x.state === "check" && !$("sheet").open && !tray.some(function (y) { return y.state === "reading"; })) confirmLetter(x, confirmed, drop);
          if (x.state !== "done") return;
          var v = {}; x.doc.fields.forEach(function (d) { v[d.key] = d.value; });
          if (x.doc.kind === "transcript") {
            tray.filter(function (y) { return y !== x && y.doc && y.doc.kind === "transcript"; }).forEach(drop); drawTray();
            fill(uni.input, v.university); fill(dept.input, v.department); suggest();
            if (v.percentage_avg !== undefined) { seg.set(0); fill(avg.input, v.percentage_avg); } else if (v.gpa !== undefined) { seg.set(v.gpa_scale === "4.0" ? 2 : 1); fill(avg.input, v.gpa); } else wrong(avg.label, "成績單未載明總平均，請補填");
          }
          if (pet.live) pet.live.hop();
        });
      }
      drawTray();

      f.addEventListener("submit", function (e) { e.preventDefault(); send(); });
      async function send() {
        if (busy || go.disabled) return;
        if (tray.some(function (x) { return x.state === "reading"; })) { tip.textContent = "文件讀取中，請稍候"; return; }
        var letter = tray.find(function (x) { return x.state === "check"; }); if (letter) { confirmLetter(letter, confirmed, drop); return; }
        var docs = tray.filter(function (x) { return x.doc; }).map(function (x) { return { doc_id: x.doc.id, program_id: x.program_id, values: x.values || valuesOf(x.doc) }; });
        var only = blank() && !result && tray.some(function (x) { return x.doc && x.doc.kind === "school"; });
        var n = Number(avg.input.value.trim()), max = Number(SCALES[scale][1]), more = pct.input.value.trim(), p = Number(more);
        if (!only) {
          if (!picked.length) { wrong(goal, "請至少選擇一個申請領域"); return; }
          if (!uni.input.value.trim()) { wrong(uni.label, "請填寫學校"); return; }
          if (!dept.input.value.trim()) { wrong(dept.label, "請填寫科系"); return; }
          if (!avg.input.value.trim() || !isFinite(n) || n <= 0 || n > max) { wrong(avg.label, "請填寫 0 到 " + SCALES[scale][1] + " 之間的數字"); return; }
          if (max === 100 && n <= 4.3) { wrong(avg.label, "這個數字較接近 GPA，請切換計分方式"); return; }
          if (scale && more && (!isFinite(p) || p <= 4.3 || p > 100)) { wrong(pct.label, "請填寫百分制平均，例如 82"); return; }
        }
        go.disabled = true; clear();
        try { await ensurePlan(); } catch (err) { homeError("目前無法連線，請稍後再試"); return; }
        turn(only ? { type: "background", docs: docs } : { type: "background", university: uni.input.value.trim(), department: dept.input.value.trim(), grade: { scale: SCALES[scale][1], number: n, percentage: scale && more ? p : null }, field_tags: picked.slice(), docs: docs });
      }
    }, { home: true });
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
      planId = out.plan.plan_id; modelReady = out.model_available; trace = out.plan.trace || []; known = out.plan.known; saved = out.plan.saved; busy = false; here(planId); $("restart").hidden = false;
      follow(out.messages, out.plan);
    } catch (err) {
      if (mine !== turnNo) return;
      busy = false;
      // 重新整理時伺服器還在算：等它算完再接回，不能把資料丟掉
      if (err.status === 409 || (quiet && !err.status)) {
        if (!$("scene").querySelector(".waiting")) scene(function (box) { box.appendChild(el("h1", "waiting", "正在接回你的規劃")); });
        $("restart").hidden = false; if (pet.live) pet.live.set("work");
        setTimeout(function () { if (mine === turnNo) resume(id, quiet); }, 1000); return;
      }
      if (quiet) { here(null); start(); return; }
      if (err.status === 404) { forgetId(id); problem("找不到上次的規劃", "重新規劃", start, "可能已過期或刪除"); } else problem("暫時無法開啟", "再試一次", function () { resume(id); });
    }
  }

  // ---------- 貸款補助的兩題 ----------
  function ask(f) {
    var q = Q[f.path], send = function (value) { turn({ type: "choice", path: f.path, value: value }); };
    showPet("squirrel", "idle");
    scene(function (box) {
      box.appendChild(headline(f.ask)); box.appendChild(el("p", "lead", q.why));
      var grid = el("div", "picks two"); q.picks.forEach(function (p) { var b = button("pick", p[0], function () { b.classList.add("on"); send(p[1]); }); grid.appendChild(b); }); box.appendChild(grid);
      var extra = el("div", "below"); extra.appendChild(button("plain", "略過", function () { send("unknown"); })); extra.appendChild(button("plain", "返回", function () { turn({ type: "back" }); })); box.appendChild(extra);
    });
  }

  // ---------- 接力：四隻動物依序交棒 ----------
  function startRelay() {
    var order = ["B", "C", "D", "E"], now = -1, title = el("h1"), list = el("ul", "relay"), seen = 0;
    order.forEach(function (a) { var li = el("li"); li.appendChild(face(CREW[a].kind)); list.appendChild(li); });
    function show(a) {
      var n = order.indexOf(a);
      if (n === -1 || n === now) return;
      now = n; seen = Date.now();
      title.textContent = CREW[a].work;
      Array.prototype.forEach.call(list.children, function (li, k) { li.className = k < n ? "done" : k === n ? "now" : ""; li.firstChild.classList.toggle("happy", k < n); });
      showPet(CREW[a].kind, "work");
    }
    title.textContent = CREW.B.work;
    var ready = scene(function (box) { box.appendChild(title); box.appendChild(list); });
    show("B");
    return {
      to: show,
      finish: async function (ran, live) {
        await ready;
        if (still.matches) return;
        var rest = order.filter(function (a) { return ran.indexOf(a) !== -1 && order.indexOf(a) > now; });
        if (live()) await wait(Math.max(0, 300 - (Date.now() - seen)));
        for (var k = 0; k < rest.length; k++) { if (!live()) return; show(rest[k]); await wait(300); }
      },
    };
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

  function showResult() {
    var r = result.r, all = r.candidates || [], c = all.length ? target() : null;
    homeError = null; $("restart").hidden = false;
    showPet("shiba", "idle", "small");
    scene(function (box) {
      if (!c) {
        var gone = r.only_letters && !all.length;
        box.appendChild(el("h1", null, gone ? "已移除來信" : all.length ? "這些課程的學費尚未公布" : "目前沒有符合條件的課程")); box.appendChild(el("p", "lead", gone ? "填寫背景資料，查看適合的課程與費用" : "可以放寬條件，或改選其他申請領域"));
        action(box, gone ? ["填寫背景資料", function () { home(); }] : ["調整條件", openFilters]); return;
      }
      focus = c.program_id;
      var have = funds(), m = mix(), x = money(c), src = r.funds || {}, famNow = src.family_twd > 0, talk2 = src.family_open !== false; // talk2：家裡的部分還能談
      var tabs = el("div", "quick tabs"), set = chosen().filter(function (y) { return money(y).total && !y.language_class; }); if (set.indexOf(c) === -1) set = [c].concat(set).slice(0, 3);
      set.forEach(function (y) { var b = button("pill", y.school_name_zh.replace(/大學$/, ""), function () { focus = y.program_id; showResult(); }); b.setAttribute("aria-pressed", String(y === c)); tabs.appendChild(b); });
      tabs.appendChild(button("pill plainpill", "其他學校", openSchools)); box.appendChild(tabs);

      var head = el("h1", "plan-head"), lead = el("p", "lead"), road = el("div", "road"), walker = el("span", "walker"), fill = el("i"), stats = el("div", "sources"), list = el("div", "spend pays"); head.setAttribute("aria-live", "polite"); walker.appendChild(face("shiba"));
      road.appendChild(fill); road.appendChild(walker); road.setAttribute("aria-hidden", "true");
      box.appendChild(head); box.appendChild(lead); box.appendChild(road);
      if (result.note) { box.appendChild(el("p", "note", result.note)); result.note = null; }
      if (admitted(c) || m.intake === (result.r.intake || INTAKES[0][1])) delete m.intake; // 錄取通知只適用那一年
      var start = planFor(c, have || 0, { loan: 0, save: 0, intake: m.intake }), pre = start.saving_months || 1, at0 = pre / (pre + c.cost.items.living.months);
      [["現在", 0], ["開學 " + day(start.pays.find(function (p) { return p.kind === "tuition"; }).ym), at0], ["畢業", 1]].forEach(function (t) { var n = el("span", "mile" + (t[1] === 1 ? " end" : t[1] ? "" : " start"), t[0]); n.style.left = t[1] * 100 + "%"; road.appendChild(n); if (t[1] && t[1] < 1) { var tick = el("b"); tick.style.left = t[1] * 100 + "%"; road.appendChild(tick); } });

      if (have === null) {
        head.textContent = "去" + c.school_name_zh + "，要準備 " + wan(x.total - award(x)); lead.textContent = broken("C") ? "資金試算暫時無法提供" : "填入你的資金，看看能撐到什麼時候"; place(0);
        if (broken("C")) box.appendChild(button("pick", "重新計算", function () { turn({ type: "retry" }); })); else action(box, ["填入我的資金", openFunds]);
      } else {
        box.appendChild(stats); box.appendChild(crewBox(c, m));
        var tune = el("section", "part tune"); tune.appendChild(el("h2", null, "自己調整"));
        tune.appendChild(slider("如果貸款", 0, 120, 10, m.loan, tens, function (n) { m.loan = n; share(); }).node);
        var home = slider("家裡" + (famNow ? "再" : "") + "出", 0, Math.max(50, Math.ceil(start.net / 100000) * 10), 1, m.family, tens, function (n) { m.family = n; paint(true); }); tune.appendChild(home.node);
        /** 已經排好家裡要出多少時，貸款或存款多一點，家裡就少一點，合計剛好讀到畢業。 */
        var share = function () { if (talk2 && m.family) { var q = planFor(c, have, { loan: m.loan, save: m.save, family: 0, intake: m.intake }); m.family = Math.max(0, Math.ceil((q.gap - 5000) / 10000)); home.show(m.family); } paint(true); };
        if (start.saving_months) tune.appendChild(slider("開學前每月存", 0, 5, .5, m.save, function (n) { return n ? n + " 萬" : "0"; }, function (n) { m.save = n; share(); }).node);
        var back = el("p", "tip"); tune.appendChild(back); tune.appendChild(button("plain", "貸款條件與獎學金", openHelp)); box.appendChild(tune);
      }
      var due = el("section", "part"); due.appendChild(el("h2", null, "什麼時候要付")); due.appendChild(list); box.appendChild(due);
      var warn = admitted(c) ? allDates([c]).filter(function (t) { return !t.date && t.text.indexOf(c.school_name_zh) === 0; })[0] : null; if (warn) due.appendChild(el("p", "note", warn.text));
      due.appendChild(el("p", "fine left", "估算值" + (insured(c) || x.told ? "" : "，不含學校可能要求的保險") + "。假設學費在開學時一次付清，實際依學校通知。"));

      var tools = el("section", "part tools two"), keep = button("pick", saved ? "已儲存計畫" : "儲存計畫", function () { remember(keep); mix(m); }, saved ? "可隨時回來繼續" : "未儲存將於 2 小時後刪除");
      tools.appendChild(button("pick", "家長版摘要", openPaper, "列印或分享")); tools.appendChild(keep); box.appendChild(tools);
      if (modelReady) { var up = el("div", "below"); up.appendChild(button("plain", "上傳錄取通知或成績單，更新計畫", function () { openUpload(); })); box.appendChild(up); }
      if (reopen) { var next = reopen; reopen = null; setTimeout(function () { if (result) next(); }, 450); }

      var last = null;
      function place(to) { walker.style.left = to * 100 + "%"; fill.style.transform = "scaleX(" + to + ")"; }
      function paint(moved) {
        var p = planFor(c, have, m), w = window.ShibaTools, short = Math.max(0, p.gap);
        if (moved) { mix(m); var ways = document.querySelector(".crew"); if (ways && ways.repaint) ways.repaint(); }
        if (have !== null) {
          var more = Math.max(0, Math.ceil((p.gap - 5000) / 10000)), mixed = m.loan || m.save || m.family, now = p.state === "before" ? "目前還不夠付學費" : p.state === "study" ? p.until ? "目前可以撐到 " + month(p.until) : "目前只夠付學費" : "目前可以讀到畢業，但沒有備用金";
          if (talk2 && more) { head.textContent = "家裡" + (famNow || m.family ? "再" : "") + "出 " + more + " 萬，就能讀到畢業"; lead.textContent = now; }
          else head.textContent = p.state === "before" ? "還不夠付學費" : p.state === "study" ? p.until ? "錢可以撐到 " + month(p.until) : "只夠付學費" : p.state === "thin" ? "可以讀到畢業" : mixed ? "這樣可以讀到畢業" : "資金準備好了";
          if (!(talk2 && more)) lead.textContent = p.state === "before" ? "開學前還差 " + wan(p.start_gap) : p.state === "study" ? (p.paid ? "夠付 " + p.paid + " 個月生活費，" : "開學後沒有生活費，") + "畢業前還差 " + wan(short) : p.state === "thin" ? "但沒有留備用金，最好再多準備 " + wan(short) : "也留了 " + wan(p.reserve) + "備用金";
          place(p.state === "before" ? Math.min(.94, p.inflow / (p.inflow + p.start_gap)) * at0 : p.state === "study" ? at0 + (1 - at0) * p.paid / c.cost.items.living.months : 1);
          road.className = "road " + p.state;
          fillSources(stats, { self: Math.round((src.own_twd || 0) / 10000) + m.save * p.saving_months, family: Math.round((src.family_twd || 0) / 10000) + m.family, loan: m.loan, short: Math.max(0, Math.round(p.gap / 10000)), total: Math.round(p.net / 10000) }, openFunds);
          if (p.state === "done" && last && last !== "done") { walker.classList.remove("cheer"); void walker.offsetWidth; walker.classList.add("cheer"); if (pet.live) { pet.live.set("happy"); if (!still.matches) pet.live.hop(); } } else if (p.state !== "done" && last === "done" && pet.live) pet.live.set("idle");
          last = p.state; repay();
        }
        list.textContent = "";
        var name = { deposit: "訂金", visa: "簽證與英國健保", travel: "機票等", tuition: "學費" + (p.pays[0].kind === "deposit" ? "餘額" : "") }, months = p.pays.filter(function (y) { return y.kind === "living"; });
        p.pays.filter(function (y) { return y.kind !== "living"; }).forEach(function (y) { line(day(y.ym), name[y.kind], wan(y.amount), have === null ? "" : y.ok ? "" : "不夠"); });
        line(day(months[0].ym) + " 起", "生活費，每月", wan(p.monthly), have === null || p.paid === months.length ? "" : p.paid ? "夠付 " + p.paid + " 個月" : "不夠"); line("隨時", "備用金", wan(p.reserve), have === null || p.state === "done" ? "" : "不夠");
        function line(when, what, amount, bad) { var d = el("div", "line"), a = el("span", null, what); a.insertBefore(el("small", null, when), a.firstChild); d.appendChild(a); var v = el("b", null, amount); if (bad) v.appendChild(el("small", "bad", bad)); d.appendChild(v); list.appendChild(d); }
      }
      /** 貸款的每月還款：伺服器用松鼠同一個公式算，算過的記起來。 */
      async function repay() {
        var n = m.loan; if (!n) { back.textContent = "拉動看看，小柴走到終點就代表錢夠讀到畢業"; return; }
        if (!loans[n]) { back.textContent = " "; if (!await loanOf(n)) { if (m.loan === n) back.textContent = "暫時無法計算還款金額"; return; } }
        if (m.loan !== n) return;
        var l = loans[n]; back.textContent = (l.grace_months ? "前 3 年" + (l.student_grace_monthly ? "每月付利息 " + nt(l.student_grace_monthly) : "不用還") + "，之後" : "") + "每月還 " + nt(l.monthly) + "，共 " + l.amortize_months / 12 + " 年。能否核貸由銀行決定";
      }
      if (have === null) paint(); else { place(0); requestAnimationFrame(function () { requestAnimationFrame(function () { paint(); }); }); }
    }, { wide: true, dock: true });
  }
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
    var sec = el("section", "part crew"), title = el("h2", null, ""), team = el("div", "team"), log = el("div", "log"), done = el("div", "plans"), stamp = result.revision + "|" + wish, all = false, draft = wish;
    if (carry && (carry.stamp !== stamp || (c.program_id !== carry.program_id && c.program_id !== carry.of))) { carry = null; before = null; }
    var run = carry ? carry.run : crewRun(c); // 套用「換一所」的方案後，仍看得到原本那幾個做法
    log.setAttribute("aria-live", "polite"); ["A", "B", "C", "D", "E"].forEach(function (k) { var f = face(CREW[k].kind); f.dataset.agent = k; team.appendChild(f); });
    sec.appendChild(title); sec.appendChild(team); sec.appendChild(log); sec.appendChild(done);
    function row(s, live) { var d = el("div", "step" + (live ? " live" : "")), t = el("p"); d.appendChild(face(CREW[s.agent].kind)); t.appendChild(el("b", null, CREW[s.agent].name)); t.appendChild(document.createTextNode(s.text)); d.appendChild(t); return d; }
    run.paint = function () {
      var seen = run.steps.slice(0, run.shown); if (!run.over && run.weighing) seen = seen.concat({ agent: "A", text: "正在比較剛才試過的做法" }); var now = seen[seen.length - 1];
      title.textContent = !run.over ? wish ? "正在依你的條件重新規劃" : "正在幫你分配錢從哪裡來" : run.failed ? "這次沒有完成規劃" : !run.out.proposals.length ? "目前的資金足夠" : run.out.proposals.some(function (p) { return p.state === "done" || p.state === "thin" || p.state === "family"; }) ? "錢可以這樣分" : "目前最接近的做法";
      sec.classList.toggle("busy", !run.over); Array.prototype.forEach.call(team.children, function (f) { f.classList.toggle("on", !run.over && f.dataset.agent === (now ? now.agent : "A")); });
      log.textContent = ""; (run.over ? all ? seen : [] : seen.slice(-3)).forEach(function (s, i, a) { log.appendChild(row(s, !run.over && i === a.length - 1)); });
      if (!run.over) { if (!now) log.appendChild(row({ agent: "A", text: "先看看錢可以從哪裡來" }, true)); return; }
      var typed = done.querySelector(".wish-line input"); if (typed) draft = typed.value;
      done.textContent = "";
      if (run.failed) { done.appendChild(button("pick", "重新規劃", function () { showResult(); })); return; }
      var o = run.out; done.appendChild(el("p", "finding", o.finding));
      if (o.wish_missed) done.appendChild(el("p", "note", "這次沒能依你的條件重新規劃，以下是一般做法")); else if (o.fell_back && o.proposals.length) done.appendChild(el("p", "note", "AI 這次沒有完成，以下是用固定算法找到的做法"));
      o.proposals.forEach(function (p) {
        var on = p.program_id === c.program_id && m.loan === p.loan_wan && m.save === p.save_wan && (m.family || 0) === p.sources.family_more && (m.intake || result.r.intake || INTAKES[0][1]) === p.intake, b = el("button", "way" + (on ? " on" : "")), head = el("span", "way-head"); b.type = "button"; b.setAttribute("aria-pressed", String(on));
        head.appendChild(face(CREW[p.lead].kind)); head.appendChild(el("b", null, p.title)); b.appendChild(head);
        b.appendChild(el("span", "way-end " + p.state, p.result + (p.intake !== (result.r.intake || INTAKES[0][1]) ? "，" + month(p.intake) + "入學" : ""))); var from = el("span", "sources mini"); fillSources(from, { self: p.sources.self, family: p.sources.family + p.sources.family_more, loan: p.sources.loan, short: p.sources.short, total: p.sources.total }); b.appendChild(from); b.appendChild(el("span", "way-why", p.why)); if (p.repay) b.appendChild(el("span", "way-why", "貸款" + (p.repay.grace_years ? "前 " + p.repay.grace_years + " 年" + (p.repay.grace_monthly ? "每月付利息 " + nt(p.repay.grace_monthly) : "不用還") + "，之後" : "") + "每月還 " + nt(p.repay.monthly) + "，分 " + p.repay.years + " 年" + (p.insurance_known ? "" : "。試算未計入學校保險"))); b.appendChild(el("span", "way-go", on ? "已套用，再按一次取消" : "套用看看"));
        b.addEventListener("click", function () {
          if (on) { var back = before || { program_id: c.program_id, mix: { loan: 0, save: 0, family: 0 } }; before = null; mix(back.mix); focus = back.program_id; }
          else { if (!before) before = { program_id: c.program_id, mix: { loan: m.loan, save: m.save, family: m.family, intake: m.intake } }; mix({ loan: p.loan_wan, save: p.save_wan, family: p.sources.family_more, intake: p.intake }); focus = p.program_id; carry = { program_id: p.program_id, run: run, of: carry ? carry.of : c.program_id, stamp: stamp }; }
          showResult(); window.scrollTo({ top: 0, behavior: still.matches ? "auto" : "smooth" });
        });
        done.appendChild(b);
      });
      if (o.risk) done.appendChild(row({ agent: "E", text: o.risk }, false));
      done.appendChild(button("plain", all ? "收起過程" : "看看怎麼找出來的，共 " + run.steps.length + " 步", function () { all = !all; run.paint(); }));
      if (modelReady) done.appendChild(asking());
    };
    function asking() {
      var f = el("form", "wish"), i = el("input"), go = button("btn small", "重新規劃", function () {}), tips = el("div", "quick"); go.type = "submit"; i.value = draft; i.maxLength = 100; i.placeholder = "你的條件，例如不想延後入學"; i.setAttribute("aria-label", "你的條件");
      f.appendChild(el("h3", null, "有其他考量？")); ["不想貸款", "貸款最多 50 萬", "不想延後入學", "只想留在這所學校"].forEach(function (t) { tips.appendChild(button("pill", t, function () { if (i.value.indexOf(t) === -1) i.value = (i.value ? i.value + "，" : "") + t; i.focus(); })); });
      f.appendChild(tips); var line = el("div", "wish-line"); line.appendChild(i); line.appendChild(go); f.appendChild(line);
      f.addEventListener("submit", function (e) { e.preventDefault(); if (!i.value.trim() && !wish) { i.focus(); return; } wish = i.value.trim(); showResult(); setTimeout(function () { var n = document.querySelector(".crew"); if (n) n.scrollIntoView({ behavior: still.matches ? "auto" : "smooth", block: "start" }); }, 60); });
      return f;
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
      if (modelReady) box.appendChild(button("plain", "上傳雅思或托福成績單", function () { openUpload(); }));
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
  async function remember(b) {
    if (saved || busy) return;
    var set = function (t, sub) { b.textContent = t; b.appendChild(el("small", null, sub)); };
    try { var out = await post("/api/save", { plan_id: planId }); saved = true; mix(mix()); remembered(planId); set("已儲存計畫", "保存在這台電腦至 " + day(out.expires_at)); if (pet.live) pet.live.hop(); } catch (err) { set("儲存失敗", "請再試一次"); }
  }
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
  var DOCK = [["B", openSchools], ["C", openMoney], ["D", openPay], ["E", openCare], ["A", openTalk]];
  DOCK.forEach(function (d) { var c = CREW[d[0]], b = button("", "", function () { d[1](); }); b.appendChild(face(c.kind)); b.appendChild(el("span", null, c.open)); $("dock").appendChild(b); });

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
      backTo(box, "問小柴", openTalk);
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
  function filePicker(name, sub, go, slim) {
    var drop = el("label", "drop" + (slim ? " slim" : "")), i = el("input"); i.type = "file"; i.multiple = true; i.accept = "image/*,application/pdf"; i.className = "sr";
    drop.appendChild(el("b", null, name)); drop.appendChild(el("small", null, sub)); drop.appendChild(i);
    var take = function (list) { list = Array.prototype.slice.call(list, 0, 4); if (list.length) go(list); };
    i.addEventListener("change", function () { take(i.files); i.value = ""; });
    drop.addEventListener("dragover", function (e) { e.preventDefault(); if (!drop.classList.contains("over")) { drop.classList.add("over"); if (pet.live) pet.live.set("happy"); } });
    drop.addEventListener("dragleave", function () { drop.classList.remove("over"); if (pet.live) pet.live.set("idle"); });
    drop.addEventListener("drop", function (e) { e.preventDefault(); drop.classList.remove("over"); if (pet.live) pet.live.set("idle"); take(e.dataTransfer.files); });
    return drop;
  }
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

  /** 結果頁隨時補上傳：讀完逐份確認，再一次更新。 */
  var pending = []; // 結果頁上傳、還沒按「更新結果」的文件；關掉抽屜再開還在
  function openUpload() {
    openSheet("shiba", "上傳文件", function (box) {
      var k = (known || {}).docs || {}, files = el("div", "tray"), tip = el("p", "note"), go = el("div", "go");
      var have = [k.transcript ? "成績單" : null, k.language ? "語言成績" : null].concat((k.letters || []).map(function (x) { return (x.school || "學校") + "來信"; })).filter(Boolean);
      if (have.length) box.appendChild(el("p", "tip", "已採用：" + have.join("、") + "。重新上傳會以新文件為準"));
      var tell = function (x) { if (x.gone) return; if (pending.indexOf(x) === -1) pending.push(x); if (box.contains(files)) draw(); };
      var remove = function (x) { if (pending.indexOf(x) !== -1) pending.splice(pending.indexOf(x), 1); discard(x); };
      box.appendChild(filePicker("選擇檔案", "成績單、語言成績、錄取通知或學校回信，可多選", function (f) { tip.textContent = ""; readFiles(f, tell); })); box.appendChild(files); box.appendChild(tip); box.appendChild(go);
      box.appendChild(fold("貼上信件內容", function (b) {
        var fm = el("form", "fill"), a = el("textarea", "letter"), s = el("button", "pick", "讀取內容"); a.rows = 6; a.maxLength = 12000; a.placeholder = "貼上學校 email 內文"; a.setAttribute("aria-label", "信件內容"); s.type = "submit"; fm.appendChild(a); fm.appendChild(s);
        fm.addEventListener("submit", function (e) { e.preventDefault(); if (a.value.trim()) { readFiles([{ text: a.value }], tell); a.value = ""; } else a.focus(); }); b.appendChild(fm);
      }));
      function check(x) { confirmLetter(x, openUpload, function (y) { remove(y); openUpload(); }); }
      function draw() {
        files.textContent = "";
        pending.forEach(function (x) { var b = button("doc " + x.state, "", function () { check(x); }); b.appendChild(el("b", null, x.title)); b.appendChild(el("small", null, x.note)); b.disabled = !x.doc; files.appendChild(b); var off = button("doc-x", "移除", function () { remove(x); draw(); }); off.setAttribute("aria-label", "移除 " + x.title); files.appendChild(off); });
        go.textContent = "";
        if (pending.some(function (x) { return x.doc; }) && !pending.some(function (x) { return x.state === "reading"; })) go.appendChild(button("btn", "更新結果", send));
      }
      function send() {
        var todo = pending.find(function (x) { return x.doc && x.state === "check"; });
        if (todo) { check(todo); return; }
        var docs = pending.filter(function (x) { return x.doc; }).map(function (x) { return { doc_id: x.doc.id, program_id: x.program_id, values: x.values || valuesOf(x.doc) }; });
        closeSheet(true); turn({ type: "document", docs: docs });
      }
      draw();
    });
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
    closeSheet(true); showPet("shiba", "idle", "small");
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
      a.appendChild(el("p", "tip", "學費依 " + (c.offer && c.offer.tuition_gbp !== undefined ? "學校來信" : c.school_name + " 官網（" + day(c.cost.items.tuition.updated_at) + "）") + "，生活費與簽證依 gov.uk（" + day(c.cost.items.living.updated_at) + "），1 英鎊＝" + c.budget.fx_rate + " 元。" + day(today()) + " 由留學柴物長試算，AI 輔助產生，僅供參考，決定前請向學校與銀行確認"));
      function table(list) { var t = el("table", "sum"), bd = el("tbody"); list.filter(Boolean).forEach(function (y) { var tr = el("tr"), th = el("th", null, y[0]); th.scope = "row"; tr.appendChild(th); tr.appendChild(el("td", null, y[1])); bd.appendChild(tr); }); t.appendChild(bd); a.appendChild(t); }
    }, { wide: true });
  }


  // ---------- 問小柴 ----------
  function openTalk() {
    openSheet("shiba", "問小柴", function (box) {
      var log = el("div", "talk"); talk.forEach(function (x) { log.appendChild(el("p", x.me ? "me" : "", x.t)); });
      var chips = el("div", "chips"), fm = el("form", "ask"), i = el("input"), b = el("button", "btn", "送出");
      i.type = "text"; i.maxLength = 500; i.autocomplete = "off"; i.placeholder = "輸入問題或想調整的條件"; i.setAttribute("aria-label", "輸入問題"); b.type = "submit";
      function say(t, me) { talk.push({ t: t, me: me }); var p = el("p", (me ? "me " : "") + "step-in", t); log.appendChild(p); p.scrollIntoView({ block: "nearest", behavior: still.matches ? "auto" : "smooth" }); return p; }
      function go(t) {
        if (busy || !t) return;
        say(t, true); i.value = ""; chips.remove(); b.disabled = true;
        var w = el("p", "step-in wait", "思考中…"); log.appendChild(w);
        turn({ type: "message", text: t }, function (msgs) { w.remove(); b.disabled = false; msgs.forEach(function (m) { if (m.text) say(plainly(m.text)); }); i.focus(); });
      }
      [funds() === null ? "哪些課程最符合我的背景？" : "哪一所的缺口最小？", "有哪些獎學金可以申請？", "改看商業分析的課程"].forEach(function (t) { chips.appendChild(button("pick", t, function () { go(t); })); });
      box.appendChild(log); if (!modelReady) box.appendChild(el("p", "tip", "目前僅能調整條件，例如「預算改成 300 萬」")); else if (!talk.length) box.appendChild(chips);
      fm.appendChild(i); fm.appendChild(b); fm.addEventListener("submit", function (e) { e.preventDefault(); go(i.value.trim()); }); box.appendChild(fm);
      box.appendChild(button("plain", "官方諮詢管道", openPeople));
    });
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
    if (here()) { showPet("shiba", "idle", "perch"); resume(here(), true); } else start();
    try {
      var out = await fetch("/api/options").then(function (x) { return x.json(); });
      schools = out.universities || []; schools.forEach(function (n) { var o = el("option"); o.value = n; $("schools").appendChild(o); });
      if (modelReady !== out.model_available) { modelReady = out.model_available; if (!modelReady && !result && !busy && !$("scene").querySelector(".home input[value]")) home(); } // AI 連不上時不放上傳
    } catch (e) { /* 沒有學校名單也能自己打 */ }
  })();
  if (window.Critters3D) setTimeout(window.Critters3D.warm, 900);
})();
