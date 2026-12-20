"use strict";

const A = require("../system/a/agent.js");
const Store = require("./store.js");
const { MAX_PLANS, crewKey, data, keep, model, plans, publicPlan } = require("./sessions.js");
const { SECURITY_HEADERS, send } = require("./transport.js");
/** 不改規劃狀態、或只管存取的幾個接口。 */
async function extras(res, name, body) {
  const id = String(body.plan_id || "");
  if (name === "/api/forget") {
    // 撤回同意：記憶體和檔案一起刪；找不到也回成功，不透露有沒有這份
    const gone = plans.get(id);
    // 重新規劃只清暫存，避免舊分頁誤刪另一頁存好的計畫。明確刪除仍照常處理。
    if (body.only_unsaved && (!gone || gone.plan.saved)) return send(res, 200, { forgotten: false });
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
      await A.refresh(plan, { data: data });
      if (plans.size >= MAX_PLANS) return send(res, 503, { error: "目前同時進行的規劃太多，請稍後再試" });
      entry = { plan: plan, touched: Date.now(), busy: false };
      plans.set(id, entry);
    }
    const last = A.lastCard(entry.plan);
    if (!last || (entry.plan.profile.consent.consent_level || 0) < 1)
      return send(res, 404, { error: "還沒有可以接回的內容" });
    const changes = entry.plan.changes || null;
    entry.plan.changes = null; // 只說一次
    return send(res, 200, {
      plan: publicPlan(entry.plan),
      messages: [last],
      model_available: !!model,
      changes: changes,
    });
  }
  const entry = plans.get(id);
  if (!entry) return send(res, 404, { error: "找不到這份規劃，可能已過期，請重新開始" });
  if (name === "/api/notes") {
    // 同一份規劃一次只寫一篇；後來的要求排隊，等前一篇作廢或寫完，再看最新版需不需要寫
    const alive = function () {
      return plans.get(id) === entry;
    };
    const mine = (entry.writing || Promise.resolve())
      .then(function () {
        return alive() && !entry.plan.report.notes_by_ai
          ? A.writeNotes(entry.plan, { model: model, data: data, alive: alive })
          : null;
      })
      .catch(function (err) {
        console.error("notes failed", err && err.message);
        return null;
      });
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
    try {
      const heard = await A.listen(
        entry.plan,
        { text: body.text, asking: typeof body.asking === "string" ? body.asking.slice(0, 20) : null },
        { model: model, data: data }
      );
      return heard ? send(res, 200, heard) : send(res, 409, { error: "要先同意資料使用說明" });
    } finally {
      entry.listening -= 1;
    }
  }
  if (name === "/api/advise") {
    // 「我到底能不能去、該選哪條」：用畫面上同一組方案回答
    if (typeof body.text !== "string" || !body.text.trim()) return send(res, 400, { error: "沒有內容" });
    if ((entry.advising || 0) >= 2) return send(res, 429, { error: "上一題還在想" });
    const program = String(body.program_id || ""),
      wish = typeof body.wish === "string" ? body.wish.trim().slice(0, 100) : "",
      done =
        entry.crews &&
        (entry.crews.get(crewKey(entry.plan, program, wish)) ||
          (entry.latest &&
            entry.latest.at === [entry.plan.revision, program, wish].join("|") &&
            entry.latest.out));
    entry.advising = (entry.advising || 0) + 1;
    try {
      const out = await A.advise(
        entry.plan,
        {
          program_id: program,
          wish: wish,
          text: body.text,
          kind: body.kind === "ask" ? "ask" : "advise",
          before: (Array.isArray(body.before) ? body.before : [])
            .filter(function (x) {
              return typeof x === "string";
            })
            .slice(-5)
            .map(function (x) {
              return x.slice(0, 220);
            }),
          proposals: done ? done.proposals : null,
        },
        { model: model }
      );
      return out ? send(res, 200, out) : send(res, 409, { error: "要先填資金" });
    } finally {
      entry.advising -= 1;
    }
  }
  if (name === "/api/note") {
    // 刪掉「小柴記得的事」其中一件；沒有這件也回目前的清單
    const notes = A.dropNote(entry.plan, String(body.drop || "").slice(0, 100));
    if (entry.plan.saved) keep(entry.plan);
    return send(res, 200, { notes: notes });
  }
  if (name === "/api/crew") {
    const program = String(body.program_id || ""),
      wish = typeof body.wish === "string" ? body.wish.trim().slice(0, 100) : "",
      key = crewKey(entry.plan, program, wish);
    if (entry.plan.state !== "PRESENT" || !A.level2Granted(entry.plan))
      return send(res, 409, { error: "要先填資金" });
    entry.crews = entry.crews || new Map();
    if ((entry.crewing || 0) >= 3) return send(res, 429, { error: "還在規劃其他學校，請稍候" });
    res.writeHead(
      200,
      Object.assign(
        { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
        SECURITY_HEADERS
      )
    );
    const write = function (x) {
      if (!res.destroyed) res.write(JSON.stringify(x) + "\n");
    };
    let out = entry.crews.get(key);
    if (!out) {
      // 找過的就不再問一次模型；學生關掉畫面或刪除資料，就停下來不再送資料出去
      entry.crewing = (entry.crewing || 0) + 1;
      try {
        out = await A.propose(
          entry.plan,
          { program_id: program, wish: wish },
          {
            model: model,
            alive: function () {
              return plans.get(id) === entry && !res.destroyed;
            },
            onStep: function (s) {
              write({ step: s });
            },
          }
        );
      } catch (err) {
        console.error("crew failed", err && err.message);
        out = null;
      } finally {
        entry.crewing -= 1;
      }
      if (out) {
        if (entry.crews.size > 20) entry.crews.clear();
        entry.crews.set(key, out);
        entry.latest = { at: [entry.plan.revision, program, wish].join("|"), out: out };
      }
    }
    write(out ? { done: out } : { error: "這次沒有找到方案" });
    return res.end();
  }
  if (name === "/api/loan") {
    if (!Number.isInteger(body.amount) || body.amount % 10000 !== 0)
      return send(res, 400, { error: "金額超出範圍" });
    try {
      return send(res, 200, A.loanExample(entry.plan, body.amount));
    } catch (err) {
      return send(res, 400, { error: "金額超出範圍，或還沒同意算錢" });
    }
  }
  if (name === "/api/save") {
    if (!keep(entry.plan)) return send(res, 409, { error: "要先有結果才能記住" });
    entry.plan.saved = true;
    return send(res, 200, { saved: true, expires_at: entry.plan.profile.consent.consent_expires_at });
  }
  if (name === "/api/whatif") {
    const living = body.living_monthly_gbp,
      fx = body.fx_change_pct;
    const ok =
      typeof living === "number" &&
      living >= 500 &&
      living <= 4000 &&
      Number.isInteger(fx) &&
      fx >= -30 &&
      fx <= 30 &&
      fx % 5 === 0;
    if (!ok) return send(res, 400, { error: "試算的數字超出範圍" });
    if (entry.plan.state !== "PRESENT" || !A.level2Granted(entry.plan) || !entry.plan.results.C)
      return send(res, 409, { error: "要先算過錢才能試" });
    try {
      return send(
        res,
        200,
        A.whatIf(entry.plan, {
          program_id: String(body.program_id || ""),
          living_monthly_gbp: living,
          fx_change_pct: fx,
        })
      );
    } catch (err) {
      return send(res, 400, { error: "這一所現在不能試算" });
    }
  }
  if (typeof body.discard === "string") {
    A.discardDocument(entry.plan, body.discard);
    return send(res, 200, { discarded: true });
  } // 按了「移除」：讀到的內容馬上丟掉
  // 讀文件不會改規劃，所以不擋學生繼續答題；同時最多讀 4 份。讀完檔案就丟，只留抄下來的欄位等學生確認
  if ((entry.reading || 0) >= 4) return send(res, 429, { error: "同時讀取的文件太多，請稍候再上傳" });
  entry.reading = (entry.reading || 0) + 1;
  try {
    const found = await A.readDocument(
      entry.plan,
      { data: body.data, text: body.text },
      { model: model, data: data }
    );
    if (plans.get(id) !== entry) {
      entry.plan.proposals = {};
      return send(res, 404, { error: "這份規劃已經刪掉了" });
    } // 讀到一半按了刪除：讀到的也丟掉
    return send(res, 200, { document: found });
  } catch (err) {
    if (err instanceof A.DocumentError) return send(res, 422, { error: err.message });
    console.error("document failed", err && err.message);
    return send(res, 502, { error: "讀取失敗，請再試一次" });
  } finally {
    entry.reading -= 1;
  }
}

module.exports = { extras };
