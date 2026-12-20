import { $, wait } from "./base.js";
import { app } from "./state.js";
import { here } from "./storage.js";

async function post(path, body) {
  var res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  var json = await res.json().catch(function () {
    return {};
  });
  if (!res.ok) {
    var e = new Error(json.error || "連不上伺服器");
    e.status = res.status;
    throw e;
  }
  return json;
}

// 網路閃一下就自己再拿一次；伺服器用 turn_id 認得是同一次，不會重算
async function sendTurn(input) {
  var body = {
    plan_id: app.planId,
    input: input,
    turn_id: "t-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10),
  };
  for (var n = 0; ; n++) {
    try {
      return await post("/api/turn", body);
    } catch (err) {
      if (err.status || n >= 3) throw err;
      await wait(600 * (n + 1));
    }
  }
}

/** AI 在背景寫的說明，好了就換上；不擋畫面，沒寫成也不影響結果。 */
async function writeNotes() {
  if (!app.modelReady || !app.result || app.result.r.notes_by_ai) return;
  var rev = app.result.revision,
    id = app.planId;
  try {
    var out = await post("/api/notes", { plan_id: id });
    if (out.notes && app.result && app.planId === id && app.result.revision === rev) {
      app.result.r = out.notes.report;
      app.result.review = out.notes.review;
    }
  } catch (e) {
    /* 保留固定寫法 */
  }
}
/** 第一次要用到伺服器時才開一份規劃（上傳或送出）。 */
function ensurePlan() {
  if (app.planId) return Promise.resolve();
  if (!app.opening)
    app.opening = (async function () {
      var mine = app.turnNo,
        out = await post("/api/session");
      await post("/api/turn", {
        plan_id: out.plan.plan_id,
        input: { type: "consent", level: 1, choice: out.model_available ? "grant_ai" : "grant_form" },
      });
      if (mine !== app.turnNo) throw new Error("已重新開始");
      app.planId = out.plan.plan_id;
      app.modelReady = out.model_available;
      here(app.planId);
      $("restart").hidden = false;
    })().catch(function (e) {
      app.opening = null;
      throw e;
    });
  return app.opening;
}

export { ensurePlan, post, sendTurn, writeNotes };
