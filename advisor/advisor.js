import { headers } from "./cloud.js";
/* 留學柴務長：先給結果，邊看邊補。
   首頁只問真正會改變選校的四項（或上傳文件自動帶入）→ 馬上看到選校與費用 → 其他條件都在結果頁的「規劃條件」隨時調整。
   語氣對象是準備申請英國碩士的大學生與應屆畢業生，規則見 DESIGN.md。所有字串都用 textContent 放進畫面，不當 HTML 解讀。 */
import { $, button, el, face, pickFile } from "./base.js";
import { CREW } from "./config.js";
import { grow, toChat, touched } from "./messages.js";
import { openSheet } from "./sheet.js";
import { act, mates, pet, showPet, wakeMates } from "./stage.js";
import { app } from "./state.js";
import { here } from "./storage.js";
import { createProfile } from "./profile.js";
import { createSchools } from "./schools.js";
import { createDetails } from "./details.js";
import { createPaper } from "./paper.js";
import { createPlan } from "./plan.js";
import { createDocuments } from "./documents.js";
import { createResults } from "./results.js";
import { createConversation } from "./conversation.js";
import { createSession } from "./session.js";

// 畫面間的操作只在此處串接。事件發生時才執行的回呼，可以指向稍後建立的畫面。
const { ask, openFilters, openFunds, openPrivacy, quickbar } = createProfile({
  openSchools: (...args) => openSchools(...args),
  adjust: (...args) => adjust(...args),
  turn: (...args) => turn(...args),
});
const { grantLine, openLetter, openMoney, openSchool, openSchools, schoolButton, schoolRow } = createSchools({
  openFunds,
  quickbar,
  again: (...args) => again(...args),
  showResult: (...args) => showResult(...args),
  turn: (...args) => turn(...args),
});
const { openCare, openHelp, openPay, openPeople } = createDetails({
  openPrivacy,
  grantLine,
  openLetter,
  schoolButton,
  again: (...args) => again(...args),
  forget: (...args) => forget(...args),
  turn: (...args) => turn(...args),
});
const { openPaper } = createPaper({ showResult: (...args) => showResult(...args) });
const { crewBox, stepsView } = createPlan({
  turn: (...args) => turn(...args),
  openFunds,
  openHelp,
  openPaper,
  drop: (...args) => drop(...args),
  tellPlan: (...args) => tellPlan(...args),
  nextChips: (...args) => nextChips(...args),
});
const { addDocs } = createDocuments({
  askNow: (...args) => askNow(...args),
  nextChips: (...args) => nextChips(...args),
  sendBackground: (...args) => sendBackground(...args),
  turn: (...args) => turn(...args),
});
const { drop, fromServer, grants, introduce, pickSchool, tellChanges, tellMoved, tellPlan } = createResults({
  openSchool,
  schoolRow,
  crewBox,
  stepsView,
  askNow: (...args) => askNow(...args),
  judge: (...args) => judge(...args),
  nextChips: (...args) => nextChips(...args),
  sendFunds: (...args) => sendFunds(...args),
});
const { ASK, askNow, greet, hear, judge, nextChips, sendBackground, sendFunds } = createConversation({
  openMoney,
  openSchools,
  openPaper,
  addDocs,
  drop,
  grants,
  pickSchool,
  tellPlan,
  keepIt: (...args) => keepIt(...args),
  resume: (...args) => resume(...args),
  start: (...args) => start(...args),
  turn: (...args) => turn(...args),
});
const { adjust, again, forget, keepIt, resume, savePlan, showResult, start, turn } = createSession({
  ask,
  openFilters,
  openPeople,
  fromServer,
  introduce,
  tellChanges,
  tellMoved,
  tellPlan,
  ASK,
  askNow,
  greet,
  nextChips,
});

/** 還沒有結果時點夥伴：在牠下面冒一個小框說牠負責什麼，不寫進對話。再點一次、點別處或過幾秒就收起來。 */
var mateTip = el("div", "mate-tip"),
  tipTimer = 0;
mateTip.setAttribute("role", "status");
mateTip.hidden = true;
$("dock").parentNode.appendChild(mateTip);
function hideTip() {
  clearTimeout(tipTimer);
  mateTip.hidden = true;
  mateTip.dataset.agent = "";
}
function showTip(b, agent, text) {
  if (!mateTip.hidden && mateTip.dataset.agent === agent) return hideTip();
  mateTip.textContent = text;
  mateTip.dataset.agent = agent;
  mateTip.hidden = false;
  var yard = mateTip.parentNode.getBoundingClientRect(),
    r = b.getBoundingClientRect(),
    w = mateTip.offsetWidth,
    mid = r.left + r.width / 2 - yard.left,
    left = Math.max(8, Math.min(mid - w / 2, yard.width - w - 8));
  mateTip.style.left = left + "px";
  mateTip.style.top = r.bottom - yard.top + 6 + "px";
  mateTip.style.setProperty("--ax", mid - left + "px");
  clearTimeout(tipTimer);
  tipTimer = setTimeout(hideTip, 5000);
}
document.addEventListener("pointerdown", function (e) {
  if (!mateTip.hidden && !(e.target.closest && e.target.closest(".mate, .mate-tip"))) hideTip();
});
document.addEventListener("keydown", function (e) {
  if (e.key === "Escape" && !mateTip.hidden) hideTip();
});

[
  ["B", openSchools],
  ["C", openMoney],
  ["D", openPay],
  ["E", openCare],
].forEach(function (d) {
  var c = CREW[d[0]],
    b = button("mate", "", function () {
      var x = mates[d[0]];
      if (x.live) x.live.play("hello");
      if (app.result) {
        hideTip();
        d[1]();
      } else if (d[0] === "E") {
        hideTip();
        openPrivacy();
      } else
        showTip(
          b,
          d[0],
          {
            B: "貓頭鷹負責查學校，知道你的成績後就會開工",
            C: "松鼠負責算錢，等等會把每一筆都列給你看",
            D: "信鴿負責付款，什麼時候付、怎麼匯都問牠",
          }[d[0]]
        );
    }),
    f = face(c.kind);
  b.appendChild(f);
  b.appendChild(el("span", null, c.open));
  b.dataset.agent = d[0];
  $("dock").appendChild(b);
  mates[d[0]] = { node: b, live: null, face: f };
});
$("say").addEventListener("input", function () {
  grow();
  touched();
  if (!app.busy && pet.live) pet.live.set(this.value.trim() ? "listen" : "idle");
});
$("say").addEventListener("keydown", function (e) {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    hear(this.value.trim());
  }
}); // 注音選字按 Enter 不會送出
$("composer").addEventListener("submit", function (e) {
  e.preventDefault();
  hear($("say").value.trim());
});
$("attach").addEventListener("click", pickFile);
$("agree-link").addEventListener("click", openPrivacy);
$("file").addEventListener("change", function () {
  var l = Array.prototype.slice.call(this.files, 0, 4);
  this.value = "";
  if (l.length) addDocs(l);
});
var dragging = 0;
document.addEventListener("dragenter", function (e) {
  if (
    !app.modelReady ||
    $("chat").hidden ||
    !e.dataTransfer ||
    Array.prototype.indexOf.call(e.dataTransfer.types, "Files") === -1
  )
    return;
  dragging++;
  document.body.classList.add("dropping");
  act("want");
});
document.addEventListener("dragover", function (e) {
  if (document.body.classList.contains("dropping")) e.preventDefault();
});
document.addEventListener("dragleave", function () {
  if (dragging && !--dragging) {
    document.body.classList.remove("dropping");
    act("idle");
  }
});
document.addEventListener("drop", function (e) {
  if (!document.body.classList.contains("dropping")) return;
  e.preventDefault();
  dragging = 0;
  document.body.classList.remove("dropping");
  act("hop");
  var l = Array.prototype.slice.call(e.dataTransfer.files, 0, 4);
  if (l.length) addDocs(l);
});
// 摸摸頭：在牠身上來回滑會瞇眼；點一下會反應
var strokes = 0,
  strokeAt = 0;
$("pet").addEventListener("pointermove", function (e) {
  var n = Date.now();
  if (n - strokeAt > 400) strokes = 0;
  strokeAt = n;
  strokes += Math.abs(e.movementX) + Math.abs(e.movementY);
  if (strokes > 260 && !app.busy) {
    strokes = 0;
    act("enjoy", 1600);
  }
});
$("pet").addEventListener("pointerdown", function () {
  if (!pet.live || app.busy) return;
  touched();
  act(["hop", "wave", "coin", "twitch"][Math.floor(Math.random() * 4)]);
});

// ---------- 啟動 ----------
$("restart").addEventListener("click", function () {
  if (!app.result || app.saved) {
    start();
    return;
  }
  openSheet("shiba", "尚未儲存這份規劃", function (box) {
    box.appendChild(el("p", null, "重新規劃後，目前的結果將無法恢復"));
    var t = el("div", "tools");
    t.appendChild(
      button("pick", "儲存後重新規劃", async function () {
        try {
          if (await savePlan()) start();
        } catch (err) {
          this.textContent = "儲存失敗，請再試一次";
        }
      })
    );
    t.appendChild(button("pick quiet-pick", "不儲存，重新規劃", start));
    box.appendChild(t);
  });
});
(async function boot() {
  toChat();
  showPet("shiba");
  try {
    var out = await fetch("/api/options", { headers: headers() }).then(function (x) {
      return x.json();
    });
    app.modelReady = out.model_available;
    $("attach").hidden = !app.modelReady; // AI 連不上時不放上傳
    app.schools = out.universities || [];
    app.schools.forEach(function (n) {
      var o = el("option");
      o.value = n;
      $("schools").appendChild(o);
    });
  } catch (e) {
    /* 沒有學校名單也能自己打 */
  }
  if (here()) resume(here(), true);
  else start();
})();
if (window.Critters3D)
  setTimeout(function () {
    window.Critters3D.warm();
    setTimeout(wakeMates, 500);
  }, 900);
