"use strict";

const A = require("../system/a/agent.js");
const { extras } = require("./extras.js");
const { MAX_PLANS, STATE_AGENT, data, keep, model, plans, publicPlan, sweep, usage } = require("./sessions.js");
const { MAX_BODY, MAX_UPLOAD, readBody, sameLocalOrigin, send } = require("./transport.js");
async function api(req, res, url) {
  if (!sameLocalOrigin(req)) return send(res, 403, { error: "只接受本機頁面的請求" });
  if (url.pathname === "/api/health")
    return send(res, 200, { ok: true, model: model ? model.model : null, usage: usage });
  if (url.pathname === "/api/options")
    return send(res, 200, {
      model_available: !!model,
      universities: (data.universities || []).map(function (u) {
        return u.name_zh;
      }),
    });
  if (req.method !== "POST") return send(res, 405, { error: "只接受 POST" });
  if (!/^application\/json\b/i.test(String(req.headers["content-type"] || "")))
    return send(res, 415, { error: "只接受 JSON" });
  let body;
  try {
    body = await readBody(req, url.pathname === "/api/document" ? MAX_UPLOAD : MAX_BODY);
  } catch (err) {
    return send(res, 400, { error: err.message });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return send(res, 400, { error: "內容格式錯誤" });
  sweep();
  if (url.pathname === "/api/session") {
    if (plans.size >= MAX_PLANS) return send(res, 503, { error: "目前同時進行的規劃太多，請稍後再試" });
    const plan = A.createPlan();
    plans.set(plan.plan_id, { plan: plan, touched: Date.now(), busy: false });
    const messages = await A.handle(plan, { type: "start" }, { model: model, data: data });
    return send(res, 200, { plan: publicPlan(plan), messages: messages, model_available: !!model });
  }
  if (
    [
      "/api/document",
      "/api/whatif",
      "/api/loan",
      "/api/notes",
      "/api/listen",
      "/api/note",
      "/api/advise",
      "/api/crew",
      "/api/save",
      "/api/resume",
      "/api/forget",
    ].indexOf(url.pathname) !== -1
  )
    return extras(res, url.pathname, body);
  // 即時進度：只回「現在是哪一個 agent 在做事」，規劃正在跑的時候也查得到
  if (url.pathname === "/api/progress") {
    const entry = plans.get(String(body.plan_id || ""));
    if (!entry) return send(res, 404, { error: "找不到這份規劃" });
    return send(res, 200, {
      busy: entry.busy,
      agent: Object.keys(entry.plan.active || {}).sort()[0] || STATE_AGENT[entry.plan.state] || "A",
    });
  }
  if (url.pathname === "/api/turn") {
    const entry = plans.get(String(body.plan_id || ""));
    if (!entry) return send(res, 404, { error: "找不到這份規劃，可能已過期，請重新開始" });
    // 斷線重拿：同一個 turn_id 再送一次，不重算，直接等（或拿）同一份結果
    const turnId = typeof body.turn_id === "string" && /^[\w-]{8,64}$/.test(body.turn_id) ? body.turn_id : null;
    if (turnId && entry.last && entry.last.id === turnId) {
      const again = await entry.last.reply;
      return send(res, again.status, again.body);
    }
    if (entry.busy) return send(res, 409, { error: "上一句還在處理中" });
    const input = body.input && typeof body.input === "object" ? body.input : {};
    if (
      [
        "consent",
        "message",
        "field",
        "choice",
        "back",
        "insurance",
        "human",
        "document",
        "adjust",
        "pin",
        "retry",
        "drop_letter",
        "loan_questions",
        "funds",
        "background",
      ].indexOf(input.type) === -1
    )
      return send(res, 400, { error: "不支援的輸入" });
    entry.busy = true;
    entry.touched = Date.now();
    const reply = A.handle(entry.plan, input, { model: model, data: data })
      .then(
        function (messages) {
          if (entry.plan.saved) keep(entry.plan); // 已經按過「記住」的，之後改了什麼也跟著更新
          return { status: 200, body: { plan: publicPlan(entry.plan), messages: messages } };
        },
        function (err) {
          console.error("turn failed", err);
          return { status: 500, body: { error: "處理時出錯，請再試一次" } };
        }
      )
      .then(function (r) {
        entry.busy = false;
        return r;
      });
    entry.last = { id: turnId, reply: reply };
    const done = await reply;
    return send(res, done.status, done.body);
  }
  return send(res, 404, { error: "沒有這個 API" });
}

module.exports = { api };
