import { $, button, el, pickFile, still, wait } from "./base.js";
import { act, pet } from "./stage.js";
import { app } from "./state.js";

function toChat() {
  document.body.classList.add("chatting");
  $("scene").hidden = true;
  $("scene").textContent = "";
  $("chat").hidden = false;
  $("composer").hidden = false;
}
function atEnd() {
  var l = $("chat");
  if (Date.now() < app.holdUntil) return;
  l.scrollTo({ top: l.scrollHeight, behavior: still.matches ? "auto" : "smooth" });
}
function put(node) {
  $("chat").appendChild(node);
  requestAnimationFrame(atEnd);
  return node;
}
function mine(text) {
  var b = el("div", "msg me step-in");
  b.appendChild(el("p", null, text));
  put(b);
}
/** 小柴說一段話：先停一下像在想，再一句一句出來，嘴巴跟著動。mood 是說完後的表情。 */
function speak(text, opts) {
  opts = opts || {};
  app.speaking = app.speaking
    .then(async function () {
      var b = el("div", "msg shiba"),
        p = el("p"),
        dots = el("span", "dots");
      dots.appendChild(el("i"));
      dots.appendChild(el("i"));
      dots.appendChild(el("i"));
      b.setAttribute("aria-busy", "true");
      b.appendChild(dots);
      put(b);
      await wait(still.matches ? 0 : opts.quick ? 160 : 420);
      dots.remove();
      b.appendChild(p);
      b.removeAttribute("aria-busy");
      var parts = String(text).split(/(?<=[，。？：])/),
        at = 0;
      act("talk");
      parts.forEach(function (t) {
        var s = el("span", "bit", t);
        s.style.setProperty("--d", at + "ms");
        at += still.matches ? 0 : 90 + t.length * 22;
        p.appendChild(s);
      });
      atEnd();
      await wait(Math.min(at, 2600));
      if (opts.move) act(opts.move);
      act(opts.mood || "idle", opts.mood && opts.mood !== "idle" ? 4200 : 0);
      if (opts.after) opts.after();
    })
    .catch(function (e) {
      console.error(e);
    });
  return app.speaking;
}
/** 輸入框上面的快速回答。每一項：[顯示文字, 按下去做什麼]。 */
function chips(list) {
  var box = $("chips");
  box.textContent = "";
  (list || [])
    .filter(function (x) {
      return app.modelReady || (x[1] !== pickFile && !/已經錄取/.test(x[0]));
    })
    .forEach(function (x, i) {
      var b = button("chip step-in", x[0], function () {
        if (app.busy) return;
        touched();
        app.holdUntil = 0;
        x[1](x[0]);
      });
      b.style.setProperty("--i", i);
      box.appendChild(b);
    });
  requestAnimationFrame(atEnd);
}
function touched() {
  if (pet.live) pet.live.touch();
}
/** 「我到底能不能去、該選哪條」：用畫面上同一組方案回答，不重算。 */
/** 最近幾句對話，讓「這兩筆」「那所」聽得懂指什麼。卡片只取標題和第一行。 */
function lastSaid(now) {
  return Array.prototype.slice
    .call($("chat").querySelectorAll(".msg.me, .msg.shiba, .grants, .crew:not(.old) h3"))
    .slice(-7)
    .map(function (n) {
      var t = n.textContent.replace(/\s+/g, " ").trim();
      return (n.classList.contains("me") ? "學生：" : "小柴：") + t.slice(0, 200);
    })
    .filter(function (t) {
      return t.length > 4 && t !== "學生：" + now;
    })
    .slice(-5);
}

// ---------- 輸入框 ----------
function grow() {
  var t = $("say");
  t.style.height = "auto";
  t.style.height = Math.min(120, t.scrollHeight) + "px";
}

export { atEnd, chips, grow, lastSaid, mine, put, speak, toChat, touched };
