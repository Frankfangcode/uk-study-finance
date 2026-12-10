// 留學財務長 AI 前端：只跟 /api/plan、/api/answer 說話，事件用 SSE 逐筆收。

const STAGES = [
  ["INTAKE", "接案", "A"],
  ["CONSENT", "授權", "A"],
  ["PROFILE", "畫像", "A"],
  ["RUN_B", "選校獎學金", "B"],
  ["RUN_C", "資金貸款", "C"],
  ["RUN_D", "產品比較", "D"],
  ["AGGREGATE", "彙整", "A"],
  ["REVIEW", "合規審查", "E"],
  ["PRESENT", "呈現", "A"],
];
const AGENT_NAMES = { A: "統籌", B: "選校獎學金", C: "資金貸款", D: "產品比較", E: "合規治理" };
const REASONS = {
  no_consent: "沒有取得授權，只能提供公開資訊。",
  profile_incomplete: "畫像缺少必要欄位，請補齊後再送出。",
  b_failed: "選校資料暫時無法提供，無法往下試算。",
  review_failed: "合規審查無法完成，依規定不呈現結果（fail-closed）。",
  REVISE: "合規審查要求修改，修改完成前不呈現。",
  BLOCK: "合規審查判定不適合由系統提供，請洽真人專員。",
};

const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const twd = (n) => (n == null ? "—" : "NT$" + Math.round(n).toLocaleString("en-US"));
const pct = (x) => (x == null ? "—" : (x * 100).toFixed(1) + "%");
const LIGHT_TEXT = { green: "正常", yellow: "偏重", red: "過重" };

const state = {
  planId: null,
  revision: 0,
  results: {},      // agent → {source, env}
  prev: null,       // 上一版的摘要，用來顯示「改條件前後差多少」
  current: null,
  schoolIdx: 0,
  agents: {},
};

const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// 吉祥物「小財」
const buddy = $("#buddy");
const buddyButton = $("#buddy-btn");
const buddyFigure = $(".buddy-figure", buddyButton);
const buddyMini = $("#buddy-mini");
const buddyRecall = $("#buddy-recall");
let buddyReaction;
let buddyMode = "full";

function setBuddyMode(mode) {
  buddyMode = mode;
  buddy.hidden = mode === "gone";
  buddyRecall.hidden = !buddy.hidden;
  const mini = mode === "mini";
  buddy.classList.toggle("mini", mini);
  buddyMini.textContent = mini ? "+" : "−";
  buddyMini.title = mini ? "放大" : "縮小";
  buddyMini.setAttribute("aria-label", mini ? "放大小財" : "縮小小財");
  try { localStorage.setItem("buddy-mode", mode); } catch {}
}

try {
  const savedMode = localStorage.getItem("buddy-mode");
  if (savedMode === "mini" || savedMode === "gone") setBuddyMode(savedMode);
} catch {}

buddyMini.addEventListener("click", () => setBuddyMode(buddyMode === "mini" ? "full" : "mini"));
$("#buddy-hide").addEventListener("click", () => {
  setBuddyMode("gone");
  buddyRecall.focus();
});
buddyRecall.addEventListener("click", () => {
  setBuddyMode("full");
  buddyButton.focus();
});

buddyButton.addEventListener("pointermove", (event) => {
  if (REDUCED || event.pointerType !== "mouse") return;
  const rect = buddyButton.getBoundingClientRect();
  buddyFigure.style.setProperty("--buddy-x", `${(event.clientX - rect.left - rect.width / 2) / 10}px`);
  buddyFigure.style.setProperty("--buddy-y", `${(event.clientY - rect.top - rect.height / 2) / 10}px`);
});
buddyButton.addEventListener("pointerleave", () => {
  buddyFigure.style.removeProperty("--buddy-x");
  buddyFigure.style.removeProperty("--buddy-y");
});
buddyButton.addEventListener("click", () => {
  buddyReaction?.cancel();
  if (REDUCED) {
    buddyReaction = buddyFigure.animate([{ opacity: .68 }, { opacity: 1 }], 220);
    return;
  }
  const resting = getComputedStyle(buddyFigure).transform;
  buddyReaction = buddyFigure.animate([
    { transform: resting },
    { transform: "scale(1.07, .91)", offset: .18 },
    { transform: "translateY(-22px) rotate(-6deg) scale(.96, 1.06)", offset: .53 },
    { transform: "scale(1.04, .96)", offset: .84 },
    { transform: resting },
  ], { duration: 520, easing: "ease-in-out" });
});


// 數字從 0 跳到目標值
function countUp(el) {
  const to = Number(el.dataset.count);
  const fmt = (v) => (el.dataset.prefix || "") + Math.round(v).toLocaleString("en-US") + (el.dataset.suffix || "");
  if (REDUCED || !isFinite(to)) { el.textContent = fmt(to); return; }
  const from = Number(el.dataset.from || 0), t0 = performance.now(), dur = 1100;
  const step = (t) => {
    const k = Math.min((t - t0) / dur, 1), e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(from + (to - from) * e);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// 報告畫好後：依序進場、數字跳動、儀表與長條從 0 長出來
function animateReport(root) {
  [...root.children].forEach((c, i) => c.style.setProperty("--i", i));
  root.querySelectorAll("[data-count]").forEach(countUp);
  root.querySelectorAll(".lcd-num[data-dsr]").forEach((el) => {
    const to = Number(el.dataset.dsr);
    if (REDUCED) return;
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min((t - t0) / 1200, 1), e = 1 - Math.pow(1 - k, 3);
      el.textContent = (to * e).toFixed(1);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  const grow = root.querySelectorAll("[data-grow-w], [data-grow-left], [data-grow-dash]");
  grow.forEach((el) => {
    if (el.dataset.growW) el.style.width = el.dataset.growFromW || "0%";
    if (el.dataset.growLeft) el.style.left = "0%";
    if (el.dataset.growDash) el.setAttribute("stroke-dasharray", `0 ${el.dataset.growTotal}`);
  });
  requestAnimationFrame(() => requestAnimationFrame(() => grow.forEach((el) => {
    if (el.dataset.growW) el.style.width = el.dataset.growW;
    if (el.dataset.growLeft) el.style.left = el.dataset.growLeft;
    if (el.dataset.growDash) el.setAttribute("stroke-dasharray", el.dataset.growDash);
  })));
}

// ───────── 初始化 ─────────
async function loadAgents() {
  try {
    const r = await fetch("/api/agents");
    state.agents = await r.json();
  } catch { state.agents = {}; }
  const bar = $("#agents-bar");
  const pills = ["B", "C", "D", "E"].map((a) => {
    const mode = state.agents[a]?.mode || "mock";
    return `<span class="agent-pill"><span class="dot ${mode}"></span>${a} ${AGENT_NAMES[a]}
      <span class="src ${mode}">${mode === "live" ? "即時" : "示意"}</span></span>`;
  });
  bar.innerHTML = `<span class="agent-pill a"><span class="dot live"></span>A 統籌<span class="src mock">本頁暫代</span></span>${pills.join("")}
    <span class="fx-note">匯率快照 ${esc(state.agents.fx_snapshot_id || "")}</span>`;
}

function renderTimeline() {
  $("#timeline").innerHTML = STAGES.map(([id, name, agent]) => `
    <li class="tl-item" id="tl-${id}" data-state="pending">
      <span class="tl-icon"></span>
      <span class="tl-name">${name}<small>${agent} ${AGENT_NAMES[agent]}</small></span>
      <span class="tl-msg"></span>
      <span class="tl-src"></span>
    </li>`).join("");
}

function syncConsent() {
  const level = Number(new FormData($("#plan-form")).get("consent_level"));
  const step = $("#finance-step");
  step.classList.toggle("disabled-step", level < 2);
  step.querySelectorAll("input, select").forEach((el) => {
    if (el.name !== "budget_cap_twd") el.disabled = level < 2;
  });
}

// ───────── 表單 → 請求 ─────────
function numOrNull(v) {
  if (v == null) return null;
  const t = String(v).replace(/[,\s]/g, "");
  return t === "" ? null : Number(t);
}

// 金額欄位：輸入時自動三位一撇，游標留在原本那位數字後面
function formatMoneyInput(el) {
  const caretDigits = el.value.slice(0, el.selectionStart ?? el.value.length).replace(/\D/g, "").length;
  const digits = el.value.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  el.value = digits ? Number(digits).toLocaleString("en-US") : "";
  let pos = 0, seen = 0;
  while (pos < el.value.length && seen < caretDigits) { if (/\d/.test(el.value[pos])) seen++; pos++; }
  if (document.activeElement === el) el.setSelectionRange(pos, pos);
}
document.addEventListener("input", (e) => { if (e.target.matches?.("[data-money]")) formatMoneyInput(e.target); });

function buildBody() {
  const f = new FormData($("#plan-form"));
  const level = Number(f.get("consent_level"));
  const finance = { budget_cap_twd: numOrNull(f.get("budget_cap_twd")) };
  if (level >= 2) {
    Object.assign(finance, {
      own_funds_twd: numOrNull(f.get("own_funds_twd")),
      family_support_twd: numOrNull(f.get("family_support_twd")),
      family_income_band: f.get("family_income_band"),
      expected_monthly_income_twd: numOrNull(f.get("expected_monthly_income_twd")),
      other_unsecured_debt: f.get("other_unsecured_debt") === "on",
    });
  }
  return {
    plan_id: state.planId,
    consent: { level, marketing: f.get("marketing") === "on", offshore: f.get("offshore") === "on" },
    profile: {
      academic: {
        university: f.get("university"), department: f.get("department"),
        language_test: { type: "IELTS", score: numOrNull(f.get("ielts")), is_expected: true },
        graduation_date: f.get("graduation_date"),
      },
      goal: {
        countries: [f.get("country")], field_tags: [f.get("field")], degree: f.get("degree"),
        city_preference: { exclude: f.get("exclude_london") === "on" ? ["London"] : [] },
        intake: f.get("intake"),
      },
      finance,
      twd_expenses_twd: level >= 2 ? numOrNull(f.get("twd_expenses_twd")) : null,
      // 資料最小化：Level 1 不送任何 Level 2 欄位
      status: level >= 2 ? { full_time_student: true, age: numOrNull(f.get("age")), cards_held: numOrNull(f.get("cards_held")) } : null,
    },
  };
}

// ───────── SSE ─────────
async function postStream(url, body) {
  const resp = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!resp.ok || !resp.body) {
    const msg = await resp.text();
    throw new Error(msg || resp.statusText);
  }
  const reader = resp.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      for (const line of chunk.split("\n")) {
        if (line.startsWith("data:")) onEvent(JSON.parse(line.slice(5)));
      }
    }
  }
}

function onEvent(ev) {
  switch (ev.type) {
    case "stage": {
      const li = $(`#tl-${ev.stage}`);
      if (!li) return;
      if (li.dataset.state !== ev.state) {
        const icon = $(".tl-icon", li);
        icon.classList.remove("pop"); void icon.offsetWidth; icon.classList.add("pop");
        li.classList.remove("flash"); void li.offsetWidth; li.classList.add("flash");
      }
      li.dataset.state = ev.state;
      if (ev.message) $(".tl-msg", li).textContent = ev.message;
      if (ev.source) $(".tl-src", li).innerHTML = `<span class="src ${ev.source}">${ev.source === "live" ? "即時" : "示意"}</span>`;
      const agent = { RUN_B: "B", RUN_C: "C", RUN_D: "D", REVIEW: "E" }[ev.stage];
      if (agent && (ev.state === "skipped" || ev.state === "error")) delete state.results[agent];
      break;
    }
    case "plan":
      setPlan(ev.plan_id, ev.revision);
      break;
    case "rerun":
      $("#rerun-note").textContent = state.revision > 1
        ? `第 ${ev.revision} 版：依改動只重跑 ${ev.agents.join("、") || "（無）"}` : "";
      break;
    case "result":
      state.results[ev.agent] = { source: ev.source, env: ev.envelope };
      break;
    case "ask":
      showAsk(ev);
      break;
    case "paused":
      $("#submit-btn").disabled = true;
      break;
    case "done":
      finish(ev);
      break;
  }
}

function setPlan(planId, revision) {
  state.planId = planId;
  state.revision = revision;
  $("#plan-chip").textContent = planId;
  $("#plan-chip").classList.remove("muted");
  const rc = $("#rev-chip");
  rc.hidden = false;
  rc.textContent = `第 ${revision} 版`;
}

// ───────── 追問（C 回 input-required） ─────────
function showAsk(ev) {
  const card = $("#ask-card");
  card.hidden = false;
  card.innerHTML = `
    <b>${esc(AGENT_NAMES[ev.agent])}需要補一項資料</b>
    <div class="hint" style="color:inherit">${esc(ev.message)}</div>
    <form id="ask-form">
      ${ev.fields.map((f) => `<label>${esc(f.label)}（NT$）
        <input name="${esc(f.key)}" type="text" inputmode="numeric" data-money placeholder="例：300,000" required autofocus></label>`).join("")}
      <button class="primary" type="submit">送出，繼續試算</button>
    </form>`;
  $("#ask-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const answers = {};
    for (const [k, v] of new FormData(e.target)) answers[k] = numOrNull(v);
    // 把答案也填回左邊表單，下次改條件時才會帶著
    for (const [k, v] of Object.entries(answers)) {
      const input = $(`#plan-form [name="${k}"]`);
      if (input) input.value = v.toLocaleString("en-US");
    }
    card.hidden = true;
    $("#tl-RUN_C").dataset.state = "running";
    try {
      await postStream("/api/answer", { plan_id: state.planId, answers });
    } catch (err) {
      finish({ ok: false, reason: String(err) });
    }
  });
}

// ───────── 結束與報告 ─────────
function summary() {
  const c = state.results.C?.env?.payload?.schools?.[state.schoolIdx];
  if (!c) return null;
  const best = c.loans?.[0];
  return { total: c.total_cost_twd, gap: c.gap_twd, loan: c.loan_amount, monthly: best?.monthly, dsr: best?.dsr?.dsr };
}

function finish(ev) {
  $("#submit-btn").classList.remove("busy");
  $("#submit-btn").disabled = false;
  $("#submit-btn").textContent = "依新條件重新試算";
  $("#reset-btn").hidden = !state.planId;
  if (ev.ok) {
    state.prev = state.current && state.current.revision !== state.revision ? state.current : state.prev;
    state.current = { revision: state.revision, ...summary() };
  }
  renderReport(ev);
}

function delta(key) {
  const p = state.prev;
  if (!p || p[key] == null || state.current?.[key] == null) return "";
  const d = state.current[key] - p[key];
  if (Math.abs(d) < 1e-9) return `<div class="delta same">與第 ${p.revision} 版相同</div>`;
  return `<div class="delta ${d > 0 ? "up" : "down"}">較第 ${p.revision} 版 ${d > 0 ? "▲ +" : "▼ −"}${twd(Math.abs(d))}</div>`;
}

function srcBadge(agent) {
  const s = state.results[agent]?.source;
  return s ? `<span class="src ${s}">${s === "live" ? "即時" : "示意"}</span>` : "";
}

function renderReport(ev) {
  const el = $("#report");
  $("#empty").hidden = true;
  el.hidden = false;
  if (!ev.ok) {
    el.innerHTML = `<div class="banner bad">無法呈現結果 <small>${esc(REASONS[ev.reason] || ev.reason || "")}</small></div>`;
    return;
  }
  const E = state.results.E?.env?.payload || {};
  const parts = [`<div class="banner">合規審查通過（PASS）
    <small>第 ${state.revision} 版 · audit_log_id ${esc(E.audit_log_id)}${state.results.E?.source === "mock" ? " · E 為示意審查" : ""}</small></div>`];

  const C = state.results.C?.env;
  if (C) parts.push(renderC(C));
  else parts.push(`<div class="callout warn">只有 Level 1 授權，所以沒有做資金缺口與貸款試算。要看試算，請在「授權」選 Level 2 後重新送出。</div>`);
  if (state.results.B) parts.push(renderB(state.results.B.env));
  if (state.results.D && C) parts.push(renderD(state.results.D.env));
  parts.push(renderE(state.results.E?.env));
  parts.push(renderSources());
  el.innerHTML = parts.join("");
  animateReport(el);

  const sel = $("#school-select");
  if (sel) sel.addEventListener("change", () => {
    state.schoolIdx = Number(sel.value); state.prev = null;
    state.current = { revision: state.revision, ...summary() }; renderReport(ev);
  });
}

// 負擔比儀表：0–40% 的 270° 弧，20%／30% 有刻度（綠／黃／紅的分界）
function gauge(dsr, light) {
  const R = 96, C = 2 * Math.PI * R, SWEEP = 0.75, MAX = 0.4;
  const frac = Math.min(Math.max(dsr || 0, 0) / MAX, 1);
  const color = { green: "#7fd1a2", yellow: "#fb923c", red: "#f87171" }[light] || "#7fd1a2";
  const tick = (v) => {
    const a = (135 + (v / MAX) * 270) * Math.PI / 180;
    const p = (r) => [115 + r * Math.cos(a), 115 + r * Math.sin(a)];
    const [x1, y1] = p(R - 12), [x2, y2] = p(R + 12);
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="rgba(255,255,255,.6)" stroke-width="2" stroke-linecap="round"/>`;
  };
  return `
    <div class="gauge" role="img" aria-label="還款負擔比 ${pct(dsr)}，${LIGHT_TEXT[light] || ""}">
      <div class="gauge-glass"></div>
      <svg viewBox="0 0 230 230" aria-hidden="true">
        <defs><filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
        <circle cx="115" cy="115" r="${R}" fill="none" stroke="rgba(255,255,255,.13)" stroke-width="10" stroke-linecap="round"
          stroke-dasharray="${C * SWEEP} ${C}" transform="rotate(135 115 115)"/>
        <circle class="arc" cx="115" cy="115" r="${R}" fill="none" stroke="${color}" stroke-width="10" stroke-linecap="round" filter="url(#glow)"
          stroke-dasharray="${C * SWEEP * frac} ${C}" data-grow-dash="${C * SWEEP * frac} ${C}" data-grow-total="${C}" transform="rotate(135 115 115)"/>
        ${frac > 0.06 ? `<circle class="arc-run" cx="115" cy="115" r="${R}" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"
          style="--L:${(C * SWEEP * frac).toFixed(1)}px" stroke-dasharray="14 ${C}" stroke-dashoffset="14" transform="rotate(135 115 115)"/>` : ""}
        ${tick(0.2)}${tick(0.3)}
        <text x="${115 + 112 * Math.cos(Math.PI * 0.75)}" y="${115 + 112 * Math.sin(Math.PI * 0.75) + 14}" fill="rgba(255,255,255,.55)" font-size="10" text-anchor="middle">0%</text>
        <text x="${115 + 112 * Math.cos(Math.PI * 0.25)}" y="${115 + 112 * Math.sin(Math.PI * 0.25) + 14}" fill="rgba(255,255,255,.55)" font-size="10" text-anchor="middle">40%</text>
      </svg>
      <div class="lcd"><div><b><span class="lcd-num" ${dsr == null ? "" : `data-dsr="${(dsr * 100).toFixed(1)}"`}>${dsr == null ? "--" : (dsr * 100).toFixed(1)}</span><span style="font-size:.5em">%</span></b><small>負擔比 DSR</small></div></div>
    </div>`;
}

function renderC(env) {
  const schools = env.payload.schools || [];
  const s = schools[state.schoolIdx] || schools[0];
  if (!s) return "";
  const picker = schools.length > 1
    ? `<label style="max-width:380px">看哪一所學校<select id="school-select">${schools.map((x, i) =>
        `<option value="${i}" ${i === state.schoolIdx ? "selected" : ""}>${esc(x.university)} · ${esc(x.program)}</option>`).join("")}</select></label>` : "";
  if (s.status !== "ok") {
    return `${picker}<div class="callout warn">${esc(s.university)}：資料不足，暫時無法試算（${esc(s.reason || s.status)}）</div>`;
  }
  const best = s.loans?.[0];
  const hero = `
    <section class="hero">
      <div class="hero-main">
        <div class="eyebrow">資金缺口 · Funding gap</div>
        <div class="hero-school">${esc(s.university)} · ${esc(s.program)} · ${s.duration_months} 個月</div>
        <div class="hero-big"><span class="cur">NT$</span><span class="num-count" data-count="${Math.round(s.gap_twd)}" data-from="${state.prev?.gap ?? 0}">${Math.round(s.gap_twd).toLocaleString("en-US")}</span></div>
        ${delta("gap")}
        <div class="hero-stats">
          <div class="hero-stat"><div class="label">留學總成本</div><div class="value" data-count="${s.total_cost_twd}" data-prefix="NT$" data-from="${state.prev?.total ?? 0}">${twd(s.total_cost_twd)}</div>${delta("total")}</div>
          <div class="hero-stat"><div class="label">建議貸款額</div><div class="value" data-count="${s.loan_amount}" data-prefix="NT$" data-from="${state.prev?.loan ?? 0}">${twd(s.loan_amount)}</div>${delta("loan")}</div>
          <div class="hero-stat"><div class="label">最低攤還月付</div><div class="value" ${best ? `data-count="${best.monthly}" data-prefix="NT$" data-from="${state.prev?.monthly ?? 0}"` : ""}>${twd(best?.monthly)}</div>${delta("monthly")}</div>
        </div>
      </div>
      ${best ? `<div class="gauge-wrap">${gauge(best.dsr.dsr, best.dsr.light)}
        <div class="gauge-caption">${esc(best.name)}<br><span class="light ${best.dsr.light}">${LIGHT_TEXT[best.dsr.light]}</span>
        <small style="color:rgba(255,255,255,.6)"> · 20% 以下正常、30% 以上過重</small></div></div>` : ""}
    </section>`;

  const ex = env.payload.explanation;
  const explain = ex ? `
    <section class="glass-panel explain-card">
      <div class="section-title"><h2>白話說明</h2><span class="ai-tag">AI 產生</span></div>
      <p class="explain">${esc(ex)}</p>
      <div class="byline">撰寫：${esc(env.payload.explanation_by)}。所有數字由程式計算，文字已檢查每個數字都對得上試算結果。</div>
    </section>` : "";

  const bt = s.cost_breakdown?.breakdown_twd || {};
  const costParts = [["學費", bt.tuition, "var(--c1)"], ["生活費", bt.living, "var(--c2)"], ["簽證與健保", bt.one_off, "var(--c3)"],
    ["台幣支出", bt.twd_expenses, "var(--c4)"], ["預備金 5%", bt.reserve, "var(--c5)"]].filter((p) => p[1]);
  const sum = costParts.reduce((a, p) => a + p[1], 0) || 1;
  const fx = s.fx || {};
  const cost = `
    <section class="panel">
      <div class="section-title"><h2>成本拆解 ${srcBadge("C")}</h2>
        <span class="side-note">${esc(s.currency)} 匯率 ${fx.rate}${fx.is_estimate ? "（估計）" : ""}</span></div>
      <div class="cost-track" role="img" aria-label="成本拆解：${costParts.map((p) => `${p[0]} ${twd(p[1])}`).join("、")}">
        ${costParts.map((p) => `<span title="${p[0]}：${twd(p[1])}（${((p[1] / sum) * 100).toFixed(1)}%）" style="width:${(p[1] / sum) * 100}%;background:${p[2]}" data-grow-w="${(p[1] / sum) * 100}%"></span>`).join("")}</div>
      <div class="legend">${costParts.map((p) => `<div class="legend-item"><i style="background:${p[2]}"></i>
        <div>${p[0]}<b>${twd(p[1])}</b></div></div>`).join("")}</div>
      <div class="formula">總成本 ${twd(s.total_cost_twd)} − 自備款與家庭支援 − 已確定獎學金 ${twd(s.confirmed_scholarship_twd)} ＝ 缺口 ${twd(s.gap_twd)}<br>貸款額無條件進位到萬元：${twd(s.loan_amount)}</div>
    </section>`;

  const sc = s.scenarios || [];
  const maxM = Math.max(...sc.map((x) => x.monthly || 0), 1);
  const scen = `
    <section class="panel">
      <div class="section-title"><h2>壓力情境</h2><span class="side-note">條件變差時的攤還月付</span></div>
      <div class="bars">${sc.map((x) => {
        const w = Math.max(((x.monthly || 0) / maxM) * 100, 4);
        return `
        <div class="bar-row" title="${esc(x.label)}：月付 ${twd(x.monthly)}，缺口 ${twd(x.gap_twd)}，負擔比 ${pct(x.dsr)}">
          <span class="bar-label">${esc(x.label)}<span class="light ${x.light || "green"}">${pct(x.dsr)} ${LIGHT_TEXT[x.light] || ""}</span>
            ${x.loan_capped ? '<span class="badge warn" style="margin:2px 0 0">超過貸款上限</span>' : ""}</span>
          <div class="bar-track"><div class="bar-fill ${x.light || "green"}" style="width:calc(${w}% - 6px)" data-grow-w="calc(${w}% - 6px)"></div>
            <div class="bar-knob" style="left:calc(${w}% - 3px)" data-grow-left="calc(${w}% - 3px)"></div></div>
          <span class="bar-val">${twd(x.monthly)}<small>缺口 ${twd(x.gap_twd)}</small></span>
        </div>`;
      }).join("")}</div>
    </section>`;

  const loans = `
    <section class="panel">
      <div class="section-title"><h2>貸款方案比較</h2><span class="side-note">${esc(s.ranking_basis)}</span></div>
      <div class="table-wrap"><table>
        <thead><tr><th>#</th><th>方案</th><th class="r">利率</th><th class="r">寬限期月付</th><th class="r">攤還月付</th><th>還款負擔</th><th class="r">學生負擔總利息</th></tr></thead>
        <tbody>${(s.loans || []).map((o, i) => `
          <tr class="${i === 0 ? "top" : ""}">
            <td><span class="rank">${o.rank}</span></td>
            <td><b>${esc(o.name)}</b><span class="badge ${o.provider_type === "本行承辦" ? "own" : ""}">${esc(o.provider_type)}</span>
              <ul class="notes">${(o.notes || []).map((n) => `<li>${esc(n)}</li>`).join("")}
                <li>寬限 ${o.grace_months / 12} 年、攤還 ${o.amortize_months / 12} 年</li></ul></td>
            <td class="r">${o.rate_is_floor ? "≥ " : ""}${(o.rate * 100).toFixed(3)}%${o.rate_is_floor ? "<br><small>平均值，實際通常較高</small>" : o.rate_is_estimate ? "<br><small>試算值</small>" : ""}</td>
            <td class="r">${o.grace_months ? twd(o.student_grace_monthly) : "—<br><small>無寬限期</small>"}${o.grace_months && o.grace_subsidy_share ? `<br><small>政府補貼 ${Math.round(o.grace_subsidy_share * 100)}%</small>` : ""}</td>
            <td class="r"><b>${twd(o.monthly)}</b></td>
            <td><span class="light ${o.dsr.light}">${pct(o.dsr.dsr)} ${LIGHT_TEXT[o.dsr.light]}</span></td>
            <td class="r">${o.stress ? `${twd(o.total_interest_student)} 起<br><small>排序用保守值 ${twd(o.stress.total_interest_student)}</small>` : twd(o.total_interest_student)}</td>
          </tr>`).join("")}
        </tbody></table></div>
      ${(s.loans_excluded || []).length ? `<p class="hint">不符資格：${s.loans_excluded.map((x) => esc(x.name + "（" + x.reason + "）")).join("、")}</p>` : ""}
    </section>`;

  const st = s.fx_settlement;
  const settle = st ? `<div class="callout ${st.needs_declaration ? "warn" : ""}">
      <div><b>結匯提醒</b>　學費建議結匯 ${twd(st.suggested_amount_twd)}。${esc(st.note || "")}</div></div>` : "";

  return `${picker}${hero}${explain}<div class="grid-2col">${cost}${scen}</div>${loans}${settle}`;
}

function renderB(env) {
  const p = env.payload || {};
  const TIER = { reach: "夢幻", match: "適中", safety: "保底" };
  const ELIG = { eligible: "確定符合", possibly_eligible: "可能符合", not_eligible: "不符合" };
  return `
    <section class="panel">
      <div class="section-title"><h2>選校與獎學金 ${srcBadge("B")}</h2>
        ${(p.relaxed_constraints || []).length ? `<span class="side-note">已放寬：${p.relaxed_constraints.map(esc).join("、")}</span>` : ""}</div>
      ${(p.programs || []).map((g) => {
        const c = g.costs || {};
        const n = (v) => Number(v || 0).toLocaleString("en-US");
        return `<div class="prog-card">
          <div class="prog-head"><b>${esc(g.university)} · ${esc(g.program)}</b><span class="tier ${esc(g.tier)}">${TIER[g.tier] || esc(g.tier)}</span></div>
          <div class="kv">
            <span>${esc(g.city)}</span><span>${esc(g.course_start)} 至 ${esc(g.course_end)}（${g.duration_months} 個月）</span>
            <span>學費 ${esc(c.tuition?.currency)} ${n(c.tuition?.amount)}</span><span>月生活費 ${esc(c.living?.currency)} ${n(c.living?.monthly)}</span>
          </div>
          ${(g.scholarships || []).length ? `<ul class="notes" style="margin-top:12px">${g.scholarships.map((x) =>
            `<li>${esc(x.name || x.id)}：${ELIG[x.eligibility] || esc(x.eligibility)}${x.reason ? `（${esc(x.reason)}）` : ""}</li>`).join("")}</ul>` : ""}
        </div>`;
      }).join("")}
    </section>`;
}

function renderD(env) {
  const p = env.payload || {};
  const flags = (x) => [x.is_own_bank && '<span class="badge own">本行</span>', x.is_partner && '<span class="badge own">合作</span>',
    x.is_paid_placement && '<span class="badge warn">付費曝光</span>'].filter(Boolean).join("");
  return `
    <section class="panel">
      <div class="section-title"><h2>金融工具比較 ${srcBadge("D")}</h2><span class="side-note">${esc(p.ranking_basis)}</span></div>
      ${state.results.D?.source === "mock" ? `<p class="hint" style="margin:-6px 0 14px">示意資料：數字取自 HW2 D 分頁的假設情境（學費 £32,000、匯率 41.0），和上方學校的試算不互相引用。</p>` : ""}
      <div class="grid-2col">
        <div><h3>學費匯款</h3><div class="table-wrap"><table>
          <thead><tr><th>#</th><th>管道</th><th class="r">總成本</th></tr></thead>
          <tbody>${(p.remittance || []).map((x, i) => `<tr class="${i === 0 ? "top" : ""}"><td><span class="rank">${x.rank}</span></td><td>${esc(x.name || x.channel_id)}${flags(x)}
            <br><small>${esc(x.purpose)} · £${Number(x.amount_gbp).toLocaleString("en-US")} · ${esc(x.charge_type)}${x.needs_declaration ? " · 須申報" : ""}</small></td>
            <td class="r">${twd(x.total_cost_twd)}</td></tr>`).join("")}</tbody></table></div></div>
        <div><h3>支付工具（年淨成本）</h3><div class="table-wrap"><table>
          <thead><tr><th>#</th><th>卡片</th><th class="r">年淨成本</th></tr></thead>
          <tbody>${(p.cards || []).map((x, i) => `<tr class="${i === 0 ? "top" : ""}"><td><span class="rank">${x.rank}</span></td><td>${esc(x.name || x.card_id)}${flags(x)}
            <br><small>${esc(x.type)}${x.student_limit_ok === false ? " · 學生額度可能不足" : ""}</small></td>
            <td class="r">${twd(x.annual_net_cost_twd)}</td></tr>`).join("")}</tbody></table></div></div>
      </div>
      ${(p.insurance || []).length ? `<h3 style="margin-top:16px">保險保障對照</h3><div class="kv">${p.insurance.map((x) =>
        `<span>${esc(x.name || x.plan_id)}：${(x.coverage || []).map(esc).join("、")}</span>`).join("")}</div>
        <p class="hint">保險須由合格業務員說明，本系統不招攬。</p>` : ""}
    </section>`;
}

function renderE(env) {
  if (!env) return "";
  const p = env.payload || {};
  const cc = p.consent_check || {};
  return `
    <section class="glass-panel">
      <div class="section-title"><h2>合規審查與揭露 ${srcBadge("E")}</h2><span class="mono">${esc(p.audit_log_id)}</span></div>
      <ul class="disclosures">${(p.required_disclosures || []).map((d) => `<li>${esc(d)}</li>`).join("")}</ul>
      <p class="hint" style="margin-top:12px">授權 Level ${esc(cc.level)} · ${cc.valid ? "有效" : "無效"}${cc.expires_at ? "，到期 " + esc(cc.expires_at) : ""} · 行銷同意：${cc.marketing ? "是" : "否"}
        ${(p.issues || []).length ? ` · 已修正 ${p.issues.length} 項問題` : ""}</p>
    </section>`;
}

function renderSources() {
  const rows = [];
  for (const a of ["B", "C", "D", "E"]) {
    const env = state.results[a]?.env;
    if (!env) continue;
    for (const x of env.assumptions || []) rows.push(`<li><b>${a}</b> 假設：${esc(x)}</li>`);
    for (const x of env.sources || []) rows.push(`<li><b>${a}</b> ${esc(x.field)}：<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.url)}</a>（${esc(x.updated_at)}）</li>`);
  }
  return `<details class="panel sources-panel"><summary>假設與資料來源（${rows.length}）</summary><ul class="sources">${rows.join("")}</ul></details>`;
}

// ───────── 送出 ─────────
async function submit(e) {
  e.preventDefault();
  const btn = $("#submit-btn");
  btn.disabled = true;
  btn.textContent = "規劃中";
  btn.classList.add("busy");
  $("#ask-card").hidden = true;
  $("#rerun-note").textContent = "";
  renderTimeline();
  $("#empty").hidden = true;
  try {
    await postStream("/api/plan", buildBody());
  } catch (err) {
    finish({ ok: false, reason: "連不到系統：" + err.message });
  }
}

function resetPlan() {
  Object.assign(state, { planId: null, revision: 0, results: {}, prev: null, current: null, schoolIdx: 0 });
  $("#plan-chip").textContent = "尚未建立規劃";
  $("#plan-chip").classList.add("muted");
  $("#rev-chip").hidden = true;
  $("#report").hidden = true;
  $("#empty").hidden = false;
  $("#reset-btn").hidden = true;
  $("#submit-btn").textContent = "開始規劃";
  $("#rerun-note").textContent = "";
  renderTimeline();
}

$("#plan-form").addEventListener("submit", submit);
$("#plan-form").addEventListener("change", (e) => { if (e.target.name === "consent_level") syncConsent(); });
$("#reset-btn").addEventListener("click", resetPlan);
renderTimeline();
syncConsent();
loadAgents().then(() => document.querySelectorAll(".agents-bar > *").forEach((c, i) => c.style.setProperty("--i", i)));
