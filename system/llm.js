/**
 * 模型呼叫層（只在 Node 執行）。原稿的原則：模型只做判斷與白話說明，不算數字。
 *
 * createModel() 回傳統一介面：
 *   json({ system, messages, schema, effort })   要模型照 JSON schema 回答（抽取欄位、選題、判斷）
 *   text({ system, messages, effort })           要模型寫一段文字（說明、理由、信件草稿）
 *   loop({ system, messages, tools, run, maxTurns }) 工具迴圈：模型決定呼叫哪個工具，程式執行並回傳結果
 *
 * 沒有金鑰時 createModel() 回傳 null，呼叫端一律改走規則式備援；測試用 fakeModel() 預先寫好回答，不連外部。
 * 金鑰只從環境變數 ANTHROPIC_API_KEY 讀（本機用 node --env-file=.env.local 帶入），不寫進程式或紀錄。
 */
"use strict";

const MAIN_MODEL = process.env.HW2_MAIN_MODEL || "claude-opus-5-5";
const SMALL_MODEL = process.env.HW2_SMALL_MODEL || "claude-haiku-5-5";
// Claude Opus 5.5 拒答時，由伺服器依拒答類別自動改用備援模型（官方建議預設開啟）。
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

class ModelError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = "ModelError";
    this.cause = cause;
  }
}

function textOf(response) {
  return (response.content || []).filter(function (b) { return b.type === "text"; }).map(function (b) { return b.text; }).join("");
}

function guardStop(response) {
  if (response.stop_reason === "refusal") throw new ModelError("模型拒絕回答（" + ((response.stop_details && response.stop_details.category) || "未分類") + "）");
  if (response.stop_reason === "max_tokens") throw new ModelError("模型回答被截斷");
}

// 學生在畫面前等：一次最多 20 秒、重試一次；再不行就用程式寫好的固定說明，結果照樣出來（套件預設是 10 分鐘、重試兩次）
const CLIENT_LIMITS = { timeout: 20000, maxRetries: 1 };

function createModel(opts) {
  opts = opts || {};
  if (!process.env.ANTHROPIC_API_KEY && !opts.client) return null;
  const Anthropic = require("@anthropic-ai/sdk");
  const client = opts.client || new Anthropic(CLIENT_LIMITS);
  const log = opts.log || function () {};

  async function create(params, small, timeout) {
    const model = small ? SMALL_MODEL : MAIN_MODEL;
    const body = Object.assign({ model: model, max_tokens: 16000 }, params);
    // Haiku 沒有伺服器端備援，只有主模型加 fallbacks。
    if (!small) Object.assign(body, { betas: [FALLBACK_BETA], fallbacks: "default" });
    try {
      const options = timeout ? { timeout: timeout } : undefined;
      const response = small ? await client.messages.create(body, options) : await client.beta.messages.create(body, options);
      log({ model: response.model, usage: response.usage });
      return response;
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) throw new ModelError("金鑰無效或已過期", err);
      if (err instanceof Anthropic.RateLimitError) throw new ModelError("呼叫太頻繁，請稍後再試", err);
      if (err instanceof Anthropic.APIError) throw new ModelError("模型服務錯誤（" + err.status + "）", err);
      throw new ModelError("連不上模型服務", err);
    }
  }

  return {
    provider: "anthropic",
    model: MAIN_MODEL,
    async json(req) {
      const response = await create({
        system: req.system,
        messages: req.messages,
        output_config: { effort: req.effort || "medium", format: { type: "json_schema", schema: req.schema } },
      }, req.small, req.timeout);
      guardStop(response);
      try {
        return JSON.parse(textOf(response));
      } catch (err) {
        throw new ModelError("模型回傳的 JSON 無法解析", err);
      }
    },
    async text(req) {
      const response = await create({ system: req.system, messages: req.messages, output_config: { effort: req.effort || "medium" } }, req.small);
      guardStop(response);
      return textOf(response).replace(/\[\[[A-Z_ ]+\]\]/g, "").trim(); // 模型偶爾會吐出 [[RESPONSE_START]] 這種記號
    },
    async loop(req) {
      const messages = req.messages.slice();
      const calls = [];
      for (let turn = 0; turn < (req.maxTurns || 8); turn++) {
        const response = await create({
          system: req.system,
          messages: messages,
          tools: req.tools, // 整段對話不能換工具清單，不然 API 會拒收前面的思考紀錄（400）
          output_config: { effort: req.effort || "medium" },
        });
        guardStop(response);
        messages.push({ role: "assistant", content: response.content });
        if (response.stop_reason === "pause_turn") continue;
        if (req.onTurn) req.onTurn(turn);
        const uses = response.content.filter(function (b) { return b.type === "tool_use"; });
        if (!uses.length) return { text: textOf(response).trim(), calls: calls };
        const results = [];
        for (const use of uses) {
          let output;
          let isError = false;
          try {
            output = await req.run(use.name, use.input || {});
          } catch (err) {
            output = { error: String((err && err.message) || err) };
            isError = true;
          }
          calls.push({ name: use.name, input: use.input, output: output, error: isError });
          results.push({ type: "tool_result", tool_use_id: use.id, content: JSON.stringify(output), is_error: isError || undefined });
        }
        messages.push({ role: "user", content: results });
        if (req.stop && req.stop()) return { text: "", calls: calls }; // 已經拿到要的結果（或學生按了刪除），不用再問一次
      }
      throw new ModelError("工具迴圈超過上限仍未結束");
    },
  };
}

/**
 * 測試用的假模型：依呼叫順序回傳預先寫好的答案，可以檢查程式怎麼處理模型的回答（包括故意亂寫數字）。
 * script 每一項是 { kind: "json"|"text"|"loop", reply } 或函式 (req) => reply。
 */
function fakeModel(script) {
  const queue = (script || []).slice();
  const seen = [];
  function next(kind, req) {
    seen.push({ kind: kind, req: req });
    if (!queue.length) throw new ModelError("假模型沒有準備第 " + seen.length + " 個回答（" + kind + "）");
    const item = queue.shift();
    const reply = typeof item === "function" ? item(req, kind) : item;
    if (reply instanceof Error) throw reply;
    return reply;
  }
  return {
    provider: "fake",
    model: "fake",
    seen: seen,
    remaining: function () { return queue.length; },
    async json(req) { return next("json", req); },
    async text(req) { return next("text", req); },
    async loop(req) {
      const reply = next("loop", req);
      const calls = [];
      for (const call of reply.calls || []) {
        let output;
        let isError = false;
        try { output = await req.run(call.name, call.input || {}); } catch (err) { output = { error: String(err.message || err) }; isError = true; }
        calls.push({ name: call.name, input: call.input, output: output, error: isError });
      }
      return { text: typeof reply.text === "function" ? reply.text(calls) : reply.text, calls: calls };
    },
  };
}

module.exports = { createModel: createModel, fakeModel: fakeModel, ModelError: ModelError, MAIN_MODEL: MAIN_MODEL, SMALL_MODEL: SMALL_MODEL };
