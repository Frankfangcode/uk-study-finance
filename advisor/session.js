import { post, sendTurn, writeNotes } from "./api.js";
import { $, button, day, el, wait } from "./base.js";
import { fits, funds, gapRange, gapsOf, plainly, target } from "./budget.js";
import { Q } from "./config.js";
import { chips, speak, toChat } from "./messages.js";
import { closeSheet, sheet } from "./sheet.js";
import { act, pet, showPet, startRelay, team } from "./stage.js";
import { app, resetPlan } from "./state.js";
import { leavePlan, forgetId, here, mix, remembered, rememberedAll } from "./storage.js";

export function createSession({
  ASK,
  ask,
  askNow,
  fromServer,
  greet,
  introduce,
  nextChips,
  openFilters,
  openPeople,
  tellChanges,
  tellMoved,
  tellPlan,
}) {
  // ---------- 送出：先立刻有反應；伺服器算完，四隻動物依序交棒，再揭曉結果 ----------
  async function turn(input, onText) {
    if (app.busy || !app.planId) return;
    app.busy = true;
    var mine = ++app.turnNo,
      seen = app.trace.length,
      relay = null,
      done = false;
    var thinking = setTimeout(function () {
      act(onText ? "read" : "think");
    }, 200);
    (async function watch() {
      await wait(500);
      while (!done && mine === app.turnNo) {
        try {
          var p = await post("/api/progress", { plan_id: app.planId });
          if (!done && mine === app.turnNo && /[BCDE]/.test(p.agent) && !onText) {
            if (!relay) relay = startRelay();
            relay.to(p.agent);
          }
        } catch (e) {
          /* 進度只是輔助，查不到就算了 */
        }
        await wait(400);
      }
    })();
    try {
      var out = await sendTurn(input);
      done = true;
      clearTimeout(thinking);
      if (mine !== app.turnNo) return; // 已經重新規劃：舊的回應丟掉
      app.trace = out.plan.trace || [];
      app.known = out.plan.known || app.known;
      app.memo = out.plan.notes || app.memo;
      var ran = app.trace
        .slice(Math.min(seen, app.trace.length))
        .map(function (t) {
          return t.step === "dispatch" ? t.detail : t.step === "review" ? "E" : null;
        })
        .filter(Boolean);
      var msgs = out.messages.filter(function (m) {
        return m.role !== "user";
      });
      var report = msgs
        .map(function (m) {
          return m.ui;
        })
        .find(function (u) {
          return u && u.type === "report";
        });
      if (report) {
        closeSheet(true);
        // 第一次看到結果才演完整接力；之後調整條件要快，直接換數字
        if (!app.result || relay) {
          if (!relay) relay = startRelay();
          await relay.finish(ran, function () {
            return mine === app.turnNo;
          });
        }
        if (mine !== app.turnNo) return;
      }
      app.busy = false;
      if (pet.live && !report) pet.live.set("idle");
      var asks = msgs.some(function (m) {
        return m.ui && (m.ui.type === "questions" || m.ui.type === "consent" || m.ui.type === "human");
      });
      if (onText && !report && !asks) {
        onText(msgs);
        return;
      }
      follow(msgs, out.plan);
    } catch (err) {
      done = true;
      clearTimeout(thinking);
      if (mine !== app.turnNo) return;
      app.busy = false;
      if (pet.live) pet.live.set("idle");
      if (err.status === 404) {
        problem("這份規劃已過期", "重新規劃", start);
        return;
      }
      if (onText) {
        onText([{ text: "暫時無法回覆，請再試一次。" }]);
        return;
      }
      problem(
        "暫時無法完成",
        "再試一次",
        function () {
          turn(input);
        },
        "你填寫的資料都已保留"
      );
    }
  }

  function problem(title, label, retry, why) {
    closeSheet(true);
    toChat();
    showPet("shiba");
    speak(title + (why ? "，" + why.replace(/。$/, "") : ""), { mood: "worry" });
    chips(
      [[label, retry]].concat(
        app.result
          ? [
              [
                "回到計畫",
                function () {
                  app.told = {};
                  showResult();
                },
              ],
            ]
          : []
      )
    );
  }

  /** 伺服器的回覆 → 下一個畫面。 */
  function follow(msgs, plan) {
    var main =
      msgs
        .slice()
        .reverse()
        .find(function (m) {
          return m.ui;
        }) || msgs[msgs.length - 1];
    if (!main) return;
    var ui = main.ui || {};
    if (ui.type === "report") {
      var old = app.result;
      // 伺服器只回一句話（沒有變化、或資料不合規定）：留在結果頁，把那句話顯示出來
      if (old && main.text && main.text !== ui.report.narrative) {
        app.result.note = main.text;
        app.result.changed = false;
        showResult();
        return;
      }
      app.result = {
        r: ui.report,
        review: ui.review,
        revision: plan.revision,
        changed: !!old && old.revision !== plan.revision,
      };
      app.result.before = old && !old.r.public_only && !app.result.r.public_only ? gapRange(old.r) : null;
      app.result.was = old ? gapsOf(old.r) : {};
      app.result.had = old ? fits(old.r).length : null;
      app.result.was_public = old ? !!old.r.public_only : null;
      app.docs = [];
      app.loans = {};
      showResult();
      writeNotes();
      return;
    }
    if (!main.ui && app.result) {
      app.result.note = main.text;
      app.result.changed = false;
      showResult();
      return;
    }
    if (ui.type === "form_error") {
      if (sheet.open && app.homeError) {
        app.homeError(ui.text);
        return;
      }
      ["grade_percent", "gpa", "gpa_scale"]
        .concat(/成績|計分|百分制|GPA/.test(ui.text) ? [] : ["university", "department"])
        .forEach(function (k) {
          delete app.draft[k];
        });
      app.docs = [];
      speak(plainly(ui.text), { quick: true, mood: "worry" });
      askNow("");
      return;
    }
    if (ui.type === "blocked") {
      problem(
        "這次未能產生結果",
        "再試一次",
        function () {
          turn({ type: "retry" });
        },
        "你填寫的資料都已保留"
      );
      return;
    }
    if (ui.type === "human") {
      if (app.result) openPeople();
      else start();
      return;
    }
    if (ui.type === "questions" && Q[ui.fields[0].path]) {
      closeSheet(true);
      ask(ui.fields[0]);
      return;
    }
    closeSheet(true);
    if (!askNow("")) nextChips();
  }
  let saving = false;
  async function start() {
    if (saving) return;
    closeSheet(true);
    if (app.planId && !app.saved) {
      post("/api/forget", { plan_id: app.planId, only_unsaved: true }).catch(function () {});
    }
    resetPlan();
    leavePlan();
    $("chat").textContent = "";
    $("restart").hidden = true;
    document.body.classList.remove("has-plan");
    team(null);
    greet();
  }
  async function resume(id, quiet) {
    if (app.busy) return;
    app.busy = true;
    var mine = ++app.turnNo;
    try {
      var out = await post("/api/resume", { plan_id: id });
      if (mine !== app.turnNo) return;
      app.planId = out.plan.plan_id;
      app.modelReady = out.model_available;
      app.trace = out.plan.trace || [];
      app.known = out.plan.known;
      app.saved = out.plan.saved;
      app.busy = false;
      app.told = {};
      app.introduced = false;
      app.memo = out.plan.notes || [];
      app.fresh = out.changes || null;
      chips([]);
      here(app.planId);
      $("restart").hidden = false;
      toChat();
      showPet("shiba");
      speak(quiet ? "我們接著剛剛的繼續" : "歡迎回來，這是上次的規劃", { quick: true, move: "wave" });
      follow(out.messages, out.plan);
    } catch (err) {
      if (mine !== app.turnNo) return;
      app.busy = false;
      // 重新整理時伺服器還在算：等它算完再接回，不能把資料丟掉
      if (err.status === 409 || (quiet && !err.status)) {
        if (!app.told.waiting) {
          app.told.waiting = true;
          toChat();
          showPet("shiba");
          speak("等我一下，正在接回你的規劃");
        }
        $("restart").hidden = false;
        act("think");
        setTimeout(function () {
          if (mine === app.turnNo) resume(id, quiet);
        }, 1000);
        return;
      }
      if (quiet) {
        here(null);
        start();
        return;
      }
      if (err.status === 404) {
        forgetId(id);
        problem("找不到上次的規劃", "重新規劃", start, "可能已過期或刪除");
      } else
        problem("暫時無法開啟", "再試一次", function () {
          resume(id);
        });
    }
  }
  function again(box, what) {
    box.appendChild(el("p", null, what + "暫時無法提供，其他結果不受影響"));
    box.appendChild(
      button("pick", "重新計算", function () {
        closeSheet(true);
        turn({ type: "retry" });
      })
    );
  }
  function adjust(path, then) {
    return function (v) {
      if (app.busy) return;
      app.reopen = then || null;
      closeSheet(true);
      turn({ type: "adjust", path: path, value: v });
    };
  }
  async function forget() {
    var ids = [app.planId].concat(rememberedAll()).filter(function (x, n, a) {
      return x && a.indexOf(x) === n;
    }); // 以前儲存的也一起刪，「刪除」就是全部刪除
    try {
      for (var n = 0; n < ids.length; n++) await post("/api/forget", { plan_id: ids[n] });
      rememberedAll(null);
      mix(null);
      start();
    } catch (err) {
      problem("尚未刪除", "再試一次", forget);
    }
  }

  /** 伺服器算完（或從抽屜改了東西）都會到這裡：小柴把新的結果說出來。 */
  function showResult() {
    var r = app.result.r,
      all = r.candidates || [],
      c = all.length ? target() : null;
    toChat();
    $("restart").hidden = false;
    document.body.classList.add("has-plan");
    showPet("shiba");
    fromServer();
    app.asking = null;
    $("agree").hidden = true;
    if (app.reopen) {
      var next = app.reopen;
      app.reopen = null;
      setTimeout(function () {
        if (app.result) next();
      }, 450);
    }
    if (app.result.note) {
      speak(plainly(app.result.note), { quick: true });
      app.result.note = null;
      nextChips();
      return;
    }
    if (!c) {
      speak(
        r.only_letters && !all.length
          ? "這封來信拿掉了。跟我說你的學校、科系和成績，我改幫你找課程"
          : all.length
            ? "這些課程的學費學校都還沒公布，先換個方向或條件看看"
            : "照現在的條件找不到課程，放寬一點試試",
        { mood: "worry" }
      );
      chips([
        ["調整條件", openFilters],
        [
          "換個方向",
          function () {
            app.draft.fields = [];
            speak(ASK.fields.text, { quick: true });
            chips(ASK.fields.chips());
          },
        ],
      ]);
      return;
    }
    // 換了地區、領域或入學時間：從新條件裡最適合的重新看起，不停在原本那所
    var asked = r.asked_for || {},
      sig = JSON.stringify([asked.city, asked.fields, r.intake]),
      moved = app.told.sig !== undefined && app.told.sig !== sig;
    app.told.sig = sig;
    if (moved) {
      app.focus = null;
      app.carry = null;
      app.before = null;
      c = target() || c;
    }
    app.focus = c.program_id;
    if (app.draft.ielts !== undefined && !(app.known || {}).language) {
      var v = app.draft.ielts;
      delete app.draft.ielts;
      turn({ type: "adjust", path: "language", value: v });
      return;
    }
    if (funds() === null) {
      introduce(c);
      return;
    }
    var key = [app.result.revision, app.focus, app.wish].join("|");
    if (app.told.key === key) {
      nextChips();
      return;
    }
    app.told.key = key;
    if (moved) {
      mix({ loan: 0, award: "", save: 0 });
      tellMoved(asked);
    }
    tellChanges(c);
    tellPlan({});
  }
  async function savePlan() {
    if (saving || !app.planId) return;
    const id = app.planId;
    saving = true;
    try {
      const out = await post("/api/save", { plan_id: id });
      if (id !== app.planId) return;
      app.saved = true;
      mix(mix());
      remembered(id);
      return out;
    } finally {
      saving = false;
    }
  }
  async function keepIt() {
    if (app.saved) {
      speak("已經儲存好了，關掉再回來也找得到", { quick: true });
      nextChips();
      return;
    }
    try {
      const out = await savePlan();
      if (!out) return;
      speak("存好了，會留在這台電腦到 " + day(out.expires_at) + "，想刪除隨時可以在烏龜那裡刪", {
        quick: true,
        move: "bow",
        mood: "happy",
      });
    } catch (e) {
      speak("剛剛沒有存成功，再試一次好嗎", { mood: "worry" });
    }
    nextChips();
  }
  return { adjust, again, forget, keepIt, resume, savePlan, showResult, start, turn };
}
