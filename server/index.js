/**
 * 本機伺服器：提供網站靜態檔，並開對話 API 給多 agent 系統用。
 *   POST /api/session         開一份新規劃，回傳開場訊息
 *   POST /api/turn            { plan_id, input } → 這一次新增的訊息與規劃狀態
 *   GET  /api/health          有沒有可用的模型
 * 只綁 127.0.0.1；只開放網站用得到的檔案（.env.local、.git、node_modules、server 原始碼都不給讀）。
 * 規劃只存在記憶體（原稿的短期記憶），2 小時沒動就刪除。
 * 執行：npm start（會讀 .env.local 的 ANTHROPIC_API_KEY；沒有金鑰時自動改成一題一題問的備援模式）。
 */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const A = require("../system/a/agent.js");
const L = require("../system/llm.js");
const BEngine = require("../system/b/engine.js");

const ROOT = path.join(__dirname, "..");
const PORT = Number(process.env.PORT || 8090);
const HOST = "127.0.0.1";
const TTL_MS = 2 * 60 * 60 * 1000;
const MAX_BODY = 32 * 1024;
const MAX_PLANS = 500; // 記憶體上限：同時最多這麼多份規劃
const PUBLIC_DIRS = ["assets", "modules", "agents", "shared", "advisor"];
const PUBLIC_FILES = ["index.html", "advisor.html", "styles.css", "app.js", "engine.js", "favicon.ico"];
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".webp": "image/webp", ".png": "image/png", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml" };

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

function readBody(req) {
  return new Promise(function (resolve, reject) {
    let size = 0;
    const chunks = [];
    req.on("data", function (c) { size += c.length; if (size > MAX_BODY) { reject(new Error("內容太大")); req.destroy(); } else chunks.push(c); });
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
  if (req.method !== "POST") return send(res, 405, { error: "只接受 POST" });
  if (!/^application\/json\b/i.test(String(req.headers["content-type"] || ""))) return send(res, 415, { error: "只接受 JSON" });
  let body;
  try { body = await readBody(req); } catch (err) { return send(res, 400, { error: err.message }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return send(res, 400, { error: "內容格式錯誤" });
  sweep();
  if (url.pathname === "/api/session") {
    if (plans.size >= MAX_PLANS) return send(res, 503, { error: "目前同時進行的規劃太多，請稍後再試" });
    const plan = A.createPlan();
    plans.set(plan.plan_id, { plan: plan, touched: Date.now(), busy: false });
    const messages = await A.handle(plan, { type: "start" }, { model: model, data: data });
    return send(res, 200, { plan: publicPlan(plan), messages: messages, model_available: !!model });
  }
  if (url.pathname === "/api/turn") {
    const entry = plans.get(String(body.plan_id || ""));
    if (!entry) return send(res, 404, { error: "找不到這份規劃，可能已過期，請重新開始" });
    if (entry.busy) return send(res, 409, { error: "上一句還在處理中" });
    const input = body.input && typeof body.input === "object" ? body.input : {};
    if (["consent", "message", "field", "human"].indexOf(input.type) === -1) return send(res, 400, { error: "不支援的輸入" });
    entry.busy = true;
    entry.touched = Date.now();
    try {
      const messages = await A.handle(entry.plan, input, { model: model, data: data });
      return send(res, 200, { plan: publicPlan(entry.plan), messages: messages });
    } catch (err) {
      console.error("turn failed", err);
      return send(res, 500, { error: "處理時出錯，請再試一次；一直失敗可以按「真人」" });
    } finally {
      entry.busy = false;
    }
  }
  return send(res, 404, { error: "沒有這個 API" });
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
  server.listen(PORT, HOST, function () {
    console.log("留學財務長 AI（本機）：http://" + HOST + ":" + PORT + "/");
    console.log(model ? "模型：" + model.model + "（金鑰從環境變數讀取）" : "沒有 ANTHROPIC_API_KEY：AI 連不上，改用一題一題問的備援模式");
  });
}

module.exports = { server: server, plans: plans };
