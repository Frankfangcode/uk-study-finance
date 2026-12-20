import { $, el, still, wait } from "./base.js";
import { CREW } from "./config.js";
import { app } from "./state.js";

// ---------- 主角：一次只有一隻；換的時候動物先動，背景顏色晚一拍 ----------
var pet = { kind: null, live: null };
function showPet(kind, mood) {
  document.body.setAttribute("data-who", kind);
  if (pet.kind !== kind) {
    if (pet.live) pet.live.destroy();
    var host = $("pet-body");
    host.textContent = "";
    pet.live = window.Critters3D
      ? window.Critters3D.mount(host, kind, { size: 208, yaw: 0.25, alive: true })
      : null;
    if (!pet.live) {
      var img = el("img");
      img.alt = "";
      img.src = "assets/critters/" + kind + ".webp";
      host.appendChild(img);
    }
    pet.kind = kind;
    host.classList.remove("in");
    void host.offsetWidth;
    host.classList.add("in");
  }
  if (pet.live && mood) pet.live.set(mood);
}
// 回彈：手放開時輕輕彈高 4% 就停穩（壓扁在 CSS 的 :active，一碰就有）
document.addEventListener(
  "pointerup",
  function (e) {
    var b = e.target.closest && e.target.closest(".pick, .btn, .dock button, .trio button, .chip, .way");
    if (!b || b.disabled || still.matches) return;
    b.animate(
      [
        { transform: "translateY(2px) scale(1.015, .94)", easing: "cubic-bezier(.05,.8,.15,1)" },
        { transform: "translateY(-1px) scale(.985, 1.04)", offset: 0.45, easing: "ease-in-out" },
        { transform: "none" },
      ],
      { duration: 300 }
    );
  },
  { passive: true }
);

// 互動：滑鼠移到哪，動物看到哪；點一下會跳
document.addEventListener(
  "pointermove",
  function (e) {
    if (e.movementX || e.movementY) document.body.classList.add("moved");
    if (!pet.live || e.pointerType === "touch" || still.matches) return;
    var r = $("pet").getBoundingClientRect();
    pet.live.turn(
      Math.max(-0.7, Math.min(0.7, (e.clientX - r.left - r.width / 2) / 500)),
      Math.max(-0.25, Math.min(0.25, -(e.clientY - r.top - r.height / 2) / 900))
    );
  },
  { passive: true }
);

// ---------- 換場 ----------
var sceneNo = 0;
async function scene(build, opts) {
  opts = opts || {};
  var mine = ++sceneNo,
    box = $("scene");
  document.body.classList.remove("chatting");
  $("chat").hidden = true;
  $("composer").hidden = true;
  box.hidden = false;
  if (box.childNodes.length && !still.matches) {
    box.classList.add("leaving");
    await wait(110);
    if (mine !== sceneNo) return;
  }
  box.textContent = "";
  box.classList.remove("leaving");
  $("stage").classList.toggle("wide", !!opts.wide);
  document.body.classList.remove("moved"); // 換頁後滑鼠還停在原處，等真的移動才顯示滑過效果，免得像已經選好
  build(box);
  var i = 0;
  Array.prototype.forEach.call(box.querySelectorAll("h1, .note, .go, .paper"), function (n) {
    n.classList.add("step-in");
    n.style.setProperty("--i", i++);
  });
  scrollTo(0, 0);
  var h = box.querySelector("h1"),
    input = opts.home ? null : box.querySelector("input:not([type=file])");
  if (input && matchMedia("(pointer: fine)").matches) input.focus({ preventScroll: true });
  else if (h) {
    h.tabIndex = -1;
    h.focus({ preventScroll: true });
  }
}
function act(name, ms) {
  // 演完就回到原本的樣子
  if (!pet.live) return;
  clearTimeout(app.petTimer);
  if (name === "celebrate") cheerAll();
  if (window.Critters3D.STATES.indexOf(name) !== -1) {
    pet.live.set(name);
    if (ms)
      app.petTimer = setTimeout(function () {
        if (pet.live && !app.busy) pet.live.set($("say").value.trim() ? "listen" : "idle");
      }, ms);
  } else pet.live.play(name);
}

// ---------- 四隻夥伴：平常在旁邊，輪到誰做事誰就動起來；點牠們看細節 ----------
var mates = {};
/** 換成會動的：頁面穩定後一隻一隻來，平常各自有小習慣。 */
function wakeMates() {
  if (!window.Critters3D) return;
  var list = Object.keys(mates);
  (function next(n) {
    var x = mates[list[n]];
    if (!x) return;
    setTimeout(function () {
      if (!x.live) {
        var k = CREW[list[n]].kind;
        x.live = window.Critters3D.mount(x.face, k, {
          size: 80,
          yaw: k === "squirrel" ? -0.3 : k === "pigeon" ? -0.22 : 0.2,
          alive: true,
        });
        if (x.live) x.live.play("hello", 120);
      }
      next(n + 1);
    }, 260);
  })(0);
}
/** 輪到誰，誰就做自己的工作；其他的看著牠。 */
function team(agent) {
  var order = Object.keys(mates),
    at = order.indexOf(agent);
  order.forEach(function (k, n) {
    var x = mates[k],
      on = k === agent;
    x.node.classList.toggle("on", on);
    if (!x.live) return;
    x.live.set(on ? "work" : "idle");
    x.live.turn(at === -1 || on ? null : at > n ? 0.45 : -0.45, 0);
  });
  if (pet.live && at !== -1) pet.live.turn(at < 2 ? -0.4 : 0.4, -0.05);
  else if (pet.live) pet.live.turn(null, 0);
}
/** 好消息：大家跟著開心，一隻接一隻。 */
function cheerAll() {
  Object.keys(mates).forEach(function (k, n) {
    var x = mates[k];
    if (!x.live) return;
    setTimeout(
      function () {
        x.live.set("happy");
        setTimeout(function () {
          if (!x.node.classList.contains("on")) x.live.set("idle");
        }, 2600);
      },
      140 + n * 110
    );
  });
}

/** 算學校的時候：夥伴依序動一下。 */
function startRelay() {
  var order = ["B", "C", "D", "E"],
    now = -1;
  act("think");
  function show(a) {
    var n = order.indexOf(a);
    if (n > now) {
      now = n;
      team(a);
    }
  }
  show("B");
  return {
    to: show,
    finish: async function (ran, live) {
      if (!still.matches) {
        var rest = order.filter(function (a) {
          return ran.indexOf(a) !== -1 && order.indexOf(a) > now;
        });
        await wait(320);
        for (var k = 0; k < rest.length; k++) {
          if (!live()) break;
          show(rest[k]);
          await wait(320);
        }
      }
      team(null);
    },
  };
}

export { act, mates, pet, scene, showPet, startRelay, team, wakeMates };
