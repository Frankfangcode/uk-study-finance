import { post } from "./api.js";
import { el, link, still, wait } from "./base.js";
import { stepsOf } from "./budget.js";
import { app } from "./state.js";

function stepList(c, links) {
  var list = stepsOf(c),
    ol = el("ol", "next");
  list.forEach(function (x) {
    var li = el("li"),
      b = el("div");
    li.appendChild(
      el(
        "span",
        "when" + (x.date || x.after ? "" : " now"),
        x.date ? window.ShibaTools.ymd(x.date) + " 前" : x.label || (x.after ? "錄取後" : "現在")
      )
    );
    b.appendChild(el("b", null, x.title));
    b.appendChild(el("span", "why", x.why));
    if (links && /^https:\/\//.test(x.url || "")) {
      b.lastChild.appendChild(document.createTextNode(" "));
      b.lastChild.appendChild(link("官網", x.url));
    }
    li.appendChild(b);
    ol.appendChild(li);
  });
  if (!list.length) ol.appendChild(el("li", null, "依學校來信的日期付款就好"));
  return ol;
}
/**
 * 五個 agent 找方案：伺服器每做一步就送一行，畫面照順序演出來（每步間隔 .45 秒，讓人讀得完）；做了什麼就顯示什麼。
 * 同一所學校、同一個條件只找一次；切到別所再回來，接著看同一份。
 */
function crewRun(c) {
  var key = [c.program_id, app.result.revision, app.wish, app.memo.join(";")].join("|");
  if (app.crews[key]) return app.crews[key];
  var run = (app.crews[key] = { steps: [], shown: 0, out: null, failed: false, paint: function () {} }),
    id = app.planId;
  (async function () {
    try {
      var res = await fetch("/api/crew", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan_id: id, program_id: c.program_id, wish: app.wish }),
      });
      if (!res.ok) throw new Error("crew " + res.status);
      var reader = res.body.getReader(),
        dec = new TextDecoder(),
        rest = "",
        got = null;
      for (;;) {
        var part = await reader.read(),
          lines;
        rest += dec.decode(part.value || new Uint8Array(), { stream: !part.done });
        lines = rest.split("\n");
        rest = lines.pop();
        lines.filter(Boolean).forEach(function (l) {
          var x = JSON.parse(l);
          if (x.step) run.steps.push(x.step);
          else if (x.done) got = x.done;
        });
        if (part.done) break;
      }
      if (!got) throw new Error("crew empty");
      run.steps = got.steps;
      run.out = got;
    } catch (err) {
      run.failed = true;
      delete app.crews[key];
    }
  })();
  (async function () {
    // 一步一步顯示；一陣子沒有新步驟，就是小柴在比較和寫結論
    var quiet = 0;
    for (;;) {
      if (run.shown < run.steps.length) {
        run.shown += 1;
        run.weighing = false;
        quiet = 0;
        run.paint();
        await wait(still.matches ? 60 : 450);
      } else if (run.out || run.failed) {
        run.over = true;
        run.paint();
        return;
      } else {
        await wait(120);
        quiet += 1;
        if (quiet === 18 && run.shown > 1) {
          run.weighing = true;
          run.paint();
        }
      }
    }
  })();
  return run;
}
/** 貸款 n 萬每月還多少；算過的記起來。 */
async function loanOf(n) {
  if (!app.loans[n]) {
    try {
      var out = await post("/api/loan", { plan_id: app.planId, amount: n * 10000 });
      app.loans[n] =
        out.options.find(function (o) {
          return o.id === "MOE-STUDY-ABROAD";
        }) || out.options[0];
    } catch (err) {
      return null;
    }
  }
  return app.loans[n];
}

export { crewRun, loanOf, stepList };
