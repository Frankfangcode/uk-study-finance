/**
 * 本機伺服器：提供網站靜態檔，並開對話 API 給多 agent 系統用。
 *   POST /api/session         開一份新規劃，回傳開場訊息
 *   POST /api/turn            { plan_id, input } → 這一次新增的訊息與規劃狀態
 *   POST /api/document        { plan_id, data 或 text } → 讀一份文件，回傳等學生確認的欄位（檔案不存）
 *   POST /api/whatif          { plan_id, program_id, living_monthly_gbp, fx_change_pct } → 只試算，不改結果
 *   POST /api/loan            { plan_id, amount } → 借這麼多每月還多少（金額由學生選）
 *   POST /api/notes           AI 在背景寫的說明；不擋學生操作，條件改了就作廢
 *   POST /api/advise          { plan_id, program_id, wish, text, kind } → 回答學生的問題：kind 是 ask（問事實）或 advise（能不能去、選哪條）
 *   POST /api/note            { plan_id, drop } → 刪掉「小柴記得的事」其中一件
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

const Store = require("./store.js");
const http = require("http");
const { api } = require("./api.js");
const { model, plans, sweep } = require("./sessions.js");
const { send, serveStatic } = require("./transport.js");
const PORT = Number(process.env.PORT || 8090);
const HOST = "127.0.0.1";

setInterval(
  function () {
    sweep();
    Store.sweep();
  },
  10 * 60 * 1000
).unref(); // 每 10 分鐘清一次：沒人用的時候也會真的刪掉，和開始頁寫的一致

const server = http.createServer(function (req, res) {
  try {
    const url = new URL(req.url, "http://" + HOST);
    if (url.pathname.startsWith("/api/"))
      return api(req, res, url).catch(function (err) {
        console.error("api failed", err);
        if (!res.headersSent) send(res, 500, { error: "伺服器錯誤" });
      });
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
    console.log(
      model
        ? "模型：" + model.model + "（金鑰從環境變數讀取）"
        : "沒有 ANTHROPIC_API_KEY：不能上傳文件和問小柴，其他功能照常"
    );
  });
}

module.exports = { server: server, plans: plans };
