/**
 * 本機伺服器：提供網站靜態檔，並開對話 API 給多 agent 系統用。
 *   POST /api/session         開一份新規劃，回傳開場訊息
 *   POST /api/turn            { plan_id, input } → 這一次新增的訊息與規劃狀態
 *   POST /api/document        { plan_id, data 或 text } → 讀一份文件，回傳等學生確認的欄位（檔案不存）
 *   POST /api/whatif          { plan_id, program_id, living_monthly_gbp, fx_change_pct } → 只試算，不改結果
 *   POST /api/loan            { plan_id, amount } → 借這麼多每月還多少（金額由學生選）
 *   POST /api/notes           AI 在背景寫的說明；不擋學生操作，條件改了就作廢
 *   POST /api/listen          { plan_id, text, asking } → 小柴聽懂一句話：說了哪些資料、想做什麼、回一句；不改規劃
 *   POST /api/crew            { plan_id, program_id, wish } → 五個 agent 找資金方案；一行一筆 JSON，邊做邊送每一步
 *   POST /api/save            記住這次結果（學生自己按）；/api/resume 讀回來；/api/forget 全部刪掉、收回同意
 *   GET  /api/options         首頁的學校名單、AI 能不能用
 *   GET  /api/health          有沒有可用的模型
 * 只綁 127.0.0.1；只開放網站用得到的檔案（.env.local、.git、node_modules、server 原始碼都不給讀）。
 * 規劃平常只存在記憶體（原稿的短期記憶），2 小時沒動就刪除；學生按「記住」才寫進 .plans/（見 store.js）。
 * 執行：npm start（會讀 .env.local 的 ANTHROPIC_API_KEY；沒有金鑰時不能上傳文件和問小柴，其他照常）。
 */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const A = require("../system/a/agent.js");
const L = require("../system/llm.js");
const BEngine = require("../system/b/engine.js");
const Store = require("./store.js");

const ROOT = path.join(__dirname, "..");
const PORT = Number(process.env.PORT || 8090);
const HOST = "127.0.0.1";
const TTL_MS = 2 * 60 * 60 * 1000;
const MAX_BODY = 32 * 1024;
const MAX_UPLOAD = 11.5 * 1024 * 1024; // 8 MB 的檔案轉成文字傳輸約 10.7 MB；只有 /api/document 能收這麼大
const MAX_PLANS = 500; // 記憶體上限：同時最多這麼多份規劃
const PUBLIC_DIRS = ["assets", "modules", "agents", "shared", "advisor"];
const PUBLIC_FILES = ["index.html", "advisor.html", "styles.css", "app.js", "engine.js", "favicon.ico"];
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".webp": "image/webp", ".png": "image/png", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml" };

const STATE_AGENT = { RUN_B: "B", RUN_C: "C", RUN_D: "D", AGGREGATE: "A", REVIEW: "E" };
const plans = new Map();
const usage = { input: 0, output: 0, calls: 0 };
const model = L.createModel({ log: function (x) { usage.calls += 1; usage.input += (x.usage && x.usage.input_tokens) || 0; usage.output += (x.usage && x.usage.output_tokens) || 0; } });
const data = BEngine.loadData();

// 不讓別的網站用 iframe 嵌入（避免誘騙點同意卡）；不送來源網址
const SECURITY_HEADERS = { "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Content-Security-Policy": "frame-ancestors 'none'; object-src 'none'; base-uri 'self'", "Referrer-Policy": "no-referrer" };

function send(res, status, body, type) {
  res.writeHead(status, Object.assign({ "Content-Type": type || "application/json; charset=utf-8", "Cache-Control": "no-store" }, SECURITY_HEADERS));
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req, max) {
  return new Promise(function (resolve, reject) {
    let size = 0;
    const chunks = [];
    req.on("data", function (c) { size += c.length; if (size > max) { reject(new Error("內容太大")); req.destroy(); } else chunks.push(c); });
    req.on("end", function () { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}); } catch (e) { reject(new Error("JSON 格式錯誤")); } });
    req.on("error", reject);
  });
}

/** 給前端看的規劃狀態：不含逐字稿以外的內部資料。 */
function publicPlan(plan) {
  return {
    plan_id: plan.plan_id,
    revision: plan.revision,
    state: plan.state,
    use_model: plan.use_model,
    consent: { level: plan.profile.consent.consent_level, expires_at: plan.profile.consent.consent_expires_at, ai: plan.profile.consent.uses_offshore_model },
    profile_summary: A.summaryOfProfile(plan.profile),
    trace: plan.trace.slice(-30),
    history: plan.history,
    ticket: plan.ticket,
    saved: !!plan.saved,
    known: A.knownAbout(plan),
  };
}

function sweep() {
  const now = Date.now();
  for (const [id, entry] of plans) if (now - entry.touched > TTL_MS) plans.delete(id);
}

/** 只接受本機頁面打來的請求：Host 要是本機（擋 DNS rebinding），有 Origin 時要是同一個本機位址（擋別的網站）。 */
function sameLocalOrigin(req) {
  const port = req.socket.localPort;
  const hosts = ["127.0.0.1:" + port, "localhost:" + port];
  if (hosts.indexOf(String(req.headers.host || "")) === -1) return false;
  const origin = req.headers.origin;
  if (origin && hosts.map(function (h) { return "http://" + h; }).indexOf(origin) === -1) return false;
  return true;
}

async function api(req, res, url) {
  if (!sameLocalOrigin(req)) return send(res, 403, { error: "只接受本機頁面的請求" });
  if (url.pathname === "/api/health") return send(res, 200, { ok: true, model: model ? model.model : null, usage: usage });
  if (url.pathname === "/api/options") return send(res, 200, { model_available: !!model, universities: (data.universities || []).map(function (u) { return u.name_zh; }) });
  if (req.method !== "POST") return send(res, 405, { error: "只接受 POST" });
  if (!/^application\/json\b/i.test(String(req.headers["content-type"] || ""))) return send(res, 415, { error: "只接受 JSON" });
  let body;
  try { body = await readBody(req, url.pathname === "/api/document" ? MAX_UPLOAD : MAX_BODY); } catch (err) { return send(res, 400, { error: err.message }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return send(res, 400, { error: "內容格式錯誤" });
  sweep();
  if (url.pathname === "/api/session") {
    if (plans.size >= MAX_PLANS) return send(res, 503, { error: "目前同時進行的規劃太多，請稍後再試" });
    const plan = A.createPlan();
    plans.set(plan.plan_id, { plan: plan, touched: Date.now(), busy: false });
    const messages = await A.handle(plan, { type: "start" }, { model: model, data: data });
    return send(res, 200, { plan: publicPlan(plan), messages: messages, model_available: !!model });
  }
  if (["/api/document", "/api/whatif", "/api/loan", "/api/notes", "/api/listen", "/api/crew", "/api/save", "/api/resume", "/api/forget"].indexOf(url.pathname) !== -1) return extras(res, url.pathname, body);
  // 即時進度：只回「現在是哪一個 agent 在做事」，規劃正在跑的時候也查得到
  if (url.pathname === "/api/progress") {
    const entry = plans.get(String(body.plan_id || ""));
    if (!entry) return send(res, 404, { error: "找不到這份規劃" });
    return send(res, 200, { busy: entry.busy, agent: Object.keys(entry.plan.active || {}).sort()[0] || STATE_AGENT[entry.plan.state] || "A" });
  }
  if (url.pathname === "/api/turn") {
    const entry = plans.get(String(body.plan_id || ""));
    if (!entry) return send(res, 404, { error: "找不到這份規劃，可能已過期，請重新開始" });
    // 斷線重拿：同一個 turn_id 再送一次，不重算，直接等（或拿）同一份結果
    const turnId = typeof body.turn_id === "string" && /^[\w-]{8,64}$/.test(body.turn_id) ? body.turn_id : null;
    if (turnId && entry.last && entry.last.id === turnId) { const again = await entry.last.reply; return send(res, again.status, again.body); }
    if (entry.busy) return send(res, 409, { error: "上一句還在處理中" });
    const input = body.input && typeof body.input === "object" ? body.input : {};
    if (["consent", "message", "field", "choice", "back", "insurance", "human", "document", "adjust", "pin", "retry", "drop_letter", "loan_questions", "funds", "background"].indexOf(input.type) === -1) return send(res, 400, { error: "不支援的輸入" });
    entry.busy = true;
    entry.touched = Date.now();
    const reply = A.handle(entry.plan, input, { model: model, data: data }).then(function (messages) {
      if (entry.plan.saved) keep(entry.plan); // 已經按過「記住」的，之後改了什麼也跟著更新
      return { status: 200, body: { plan: publicPlan(entry.plan), messages: messages } };
    }, function (err) {
      console.error("turn failed", err);
      return { status: 500, body: { error: "處理時出錯，請再試一次" } };
    }).then(function (r) { entry.busy = false; return r; });
    entry.last = { id: turnId, reply: reply };
    const done = await reply;
    return send(res, done.status, done.body);
  }
  return send(res, 404, { error: "沒有這個 API" });
}

function keep(plan) {
  try { return Store.save(plan); } catch (err) { console.error("存檔失敗", err && err.message); return false; }
}

/** 不改規劃狀態、或只管存取的幾個接口。 */
async function extras(res, name, body) {
  const id = String(body.plan_id || "");
  if (name === "/api/forget") { // 撤回同意：記憶體和檔案一起刪；找不到也回成功，不透露有沒有這份
    const gone = plans.get(id);
    if (gone) gone.plan.saved = false; // 還有一步正在算的話，算完不會又存回去
    plans.delete(id);
    Store.remove(id);
    return send(res, 200, { forgotten: true });
  }
  if (name === "/api/resume") {
    // 還在記憶體就直接接回（重新整理、上一頁再回來），答到一半也能繼續；不在了才找存檔
    let entry = plans.get(id);
    if (entry && entry.busy) return send(res, 409, { error: "還在計算，等一下再試" });
    if (!entry) {
      const plan = Store.load(id);
      if (!plan) return send(res, 404, { error: "找不到之前記住的結果，可能已經過期或刪掉了" });
      if (plans.size >= MAX_PLANS) return send(res, 503, { error: "目前同時進行的規劃太多，請稍後再試" });
      plan.use_model = plan.use_model && !!model;
      entry = { plan: plan, touched: Date.now(), busy: false };
      plans.set(id, entry);
    }
    const last = A.lastCard(entry.plan);
    if (!last || (entry.plan.profile.consent.consent_level || 0) < 1) return send(res, 404, { error: "還沒有可以接回的內容" });
    return send(res, 200, { plan: publicPlan(entry.plan), messages: [last], model_available: !!model });
  }
  const entry = plans.get(id);
  if (!entry) return send(res, 404, { error: "找不到這份規劃，可能已過期，請重新開始" });
  if (name === "/api/notes") {
    // 同一份規劃一次只寫一篇；後來的要求排隊，等前一篇作廢或寫完，再看最新版需不需要寫
    const alive = function () { return plans.get(id) === entry; };
    const mine = (entry.writing || Promise.resolve()).then(function () { return alive() && !entry.plan.report.notes_by_ai ? A.writeNotes(entry.plan, { model: model, data: data, alive: alive }) : null; }).catch(function (err) { console.error("notes failed", err && err.message); return null; });
    entry.writing = mine;
    const notes = await mine;
    if (!alive()) return send(res, 404, { error: "這份規劃已刪除" });
    if (notes && entry.plan.saved) keep(entry.plan);
    return send(res, 200, { notes: notes });
  }
  if (name !== "/api/document" && entry.busy) return send(res, 409, { error: "上一步還在處理中" });
  entry.touched = Date.now();
  if (name === "/api/listen") {
    if (typeof body.text !== "string" || !body.text.trim()) return send(res, 400, { error: "沒有內容" });
    if ((entry.listening || 0) >= 2) return send(res, 429, { error: "上一句還在聽" });
    entry.listening = (entry.listening || 0) + 1;
    try { const heard = await A.listen(entry.plan, { text: body.text, asking: typeof body.asking === "string" ? body.asking.slice(0, 20) : null }, { model: model, data: data }); return heard ? send(res, 200, heard) : send(res, 409, { error: "要先同意資料使用說明" }); } finally { entry.listening -= 1; }
  }
  if (name === "/api/crew") {
    const program = String(body.program_id || ""), wish = typeof body.wish === "string" ? body.wish.trim().slice(0, 100) : "", key = [entry.plan.revision, program, wish].join("|");
    if (entry.plan.state !== "PRESENT" || !A.level2Granted(entry.plan)) return send(res, 409, { error: "要先填資金" });
    entry.crews = entry.crews || new Map();
    if ((entry.crewing || 0) >= 3) return send(res, 429, { error: "還在規劃其他學校，請稍候" });
    res.writeHead(200, Object.assign({ "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" }, SECURITY_HEADERS));
    const write = function (x) { if (!res.destroyed) res.write(JSON.stringify(x) + "\n"); };
    let out = entry.crews.get(key);
    if (!out) { // 找過的就不再問一次模型；學生關掉畫面或刪除資料，就停下來不再送資料出去
      entry.crewing = (entry.crewing || 0) + 1;
      try { out = await A.propose(entry.plan, { program_id: program, wish: wish }, { model: model, alive: function () { return plans.get(id) === entry && !res.destroyed; }, onStep: function (s) { write({ step: s }); } }); } catch (err) { console.error("crew failed", err && err.message); out = null; } finally { entry.crewing -= 1; }
      if (out) { if (entry.crews.size > 20) entry.crews.clear(); entry.crews.set(key, out); }
    }
    write(out ? { done: out } : { error: "這次沒有找到方案" });
    return res.end();
  }
  if (name === "/api/loan") {
    if (!Number.isInteger(body.amount) || body.amount % 10000 !== 0) return send(res, 400, { error: "金額超出範圍" });
    try { return send(res, 200, A.loanExample(entry.plan, body.amount)); } catch (err) { return send(res, 400, { error: "金額超出範圍，或還沒同意算錢" }); }
  }
  if (name === "/api/save") {
    if (!keep(entry.plan)) return send(res, 409, { error: "要先有結果才能記住" });
    entry.plan.saved = true;
    return send(res, 200, { saved: true, expires_at: entry.plan.profile.consent.consent_expires_at });
  }
  if (name === "/api/whatif") {
    const living = body.living_monthly_gbp, fx = body.fx_change_pct;
    const ok = typeof living === "number" && living >= 500 && living <= 4000 && Number.isInteger(fx) && fx >= -30 && fx <= 30 && fx % 5 === 0;
    if (!ok) return send(res, 400, { error: "試算的數字超出範圍" });
    if (entry.plan.state !== "PRESENT" || !A.level2Granted(entry.plan) || !entry.plan.results.C) return send(res, 409, { error: "要先算過錢才能試" });
    try { return send(res, 200, A.whatIf(entry.plan, { program_id: String(body.program_id || ""), living_monthly_gbp: living, fx_change_pct: fx })); } catch (err) { return send(res, 400, { error: "這一所現在不能試算" }); }
  }
  if (typeof body.discard === "string") { A.discardDocument(entry.plan, body.discard); return send(res, 200, { discarded: true }); } // 按了「移除」：讀到的內容馬上丟掉
  // 讀文件不會改規劃，所以不擋學生繼續答題；同時最多讀 4 份。讀完檔案就丟，只留抄下來的欄位等學生確認
  if ((entry.reading || 0) >= 4) return send(res, 429, { error: "同時讀取的文件太多，請稍候再上傳" });
  entry.reading = (entry.reading || 0) + 1;
  try {
    const found = await A.readDocument(entry.plan, { data: body.data, text: body.text }, { model: model, data: data });
    if (plans.get(id) !== entry) { entry.plan.proposals = {}; return send(res, 404, { error: "這份規劃已經刪掉了" }); } // 讀到一半按了刪除：讀到的也丟掉
    return send(res, 200, { document: found });
  } catch (err) {
    if (err instanceof A.DocumentError) return send(res, 422, { error: err.message });
    console.error("document failed", err && err.message);
    return send(res, 502, { error: "讀取失敗，請再試一次" });
  } finally { entry.reading -= 1; }
}

function serveStatic(req, res, url) {
  let rel;
  try { rel = decodeURIComponent(url.pathname).replace(/^\/+/, ""); } catch (err) { return send(res, 404, "Not found", "text/plain; charset=utf-8"); }
  if (!rel) rel = "advisor.html";
  const parts = rel.split("/");
  const allowed = (parts.length === 1 && PUBLIC_FILES.indexOf(rel) !== -1) || (parts.length > 1 && PUBLIC_DIRS.indexOf(parts[0]) !== -1);
  if (!allowed || parts.some(function (p) { return p.startsWith(".") || p === ".."; })) return send(res, 404, "Not found", "text/plain; charset=utf-8");
  const full = path.join(ROOT, rel);
  if (!full.startsWith(ROOT + path.sep)) return send(res, 404, "Not found", "text/plain; charset=utf-8");
  fs.readFile(full, function (err, buf) {
    if (err) return send(res, 404, "Not found", "text/plain; charset=utf-8");
    send(res, 200, buf, TYPES[path.extname(full)] || "application/octet-stream");
  });
}

setInterval(function () { sweep(); Store.sweep(); }, 10 * 60 * 1000).unref(); // 每 10 分鐘清一次：沒人用的時候也會真的刪掉，和開始頁寫的一致

const server = http.createServer(function (req, res) {
  try {
    const url = new URL(req.url, "http://" + HOST);
    if (url.pathname.startsWith("/api/")) return api(req, res, url).catch(function (err) { console.error("api failed", err); if (!res.headersSent) send(res, 500, { error: "伺服器錯誤" }); });
    return serveStatic(req, res, url);
  } catch (err) {
    console.error("request failed", err);
    if (!res.headersSent) send(res, 400, "Bad request", "text/plain; charset=utf-8");
  }
});

if (require.main === module) {
  Store.sweep();
  server.listen(PORT, HOST, function () {
    console.log("留學柴務長（本機）：http://" + HOST + ":" + PORT + "/");
    console.log(model ? "模型：" + model.model + "（金鑰從環境變數讀取）" : "沒有 ANTHROPIC_API_KEY：不能上傳文件和問小柴，其他功能照常");
  });
}

module.exports = { server: server, plans: plans };
