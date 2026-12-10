/* 吉祥物「小財」：分頁提示與表單驗證提醒。 */
(function () {
  "use strict";
  var buddy = document.getElementById("buddy");
  if (!buddy || !buddy.querySelector) return;

  var $ = function (sel) { return document.querySelector(sel); };
  var button = $("#buddy-btn");
  var figure = button.querySelector(".buddy-figure");
  var mini = $("#buddy-mini");
  var recall = $("#buddy-recall");
  var dialogue = $("#buddy-dialogue");
  var tip = $("#buddy-tip");
  var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var model = typeof window.mountBuddy3D === "function" ? window.mountBuddy3D(figure) : null;
  function turn(x, y) {
    if (model) model.turn(x, y);
    figure.style.setProperty("--buddy-yaw", x * 18 + "deg");
    figure.style.setProperty("--buddy-pitch", y * 14 + "deg");
  }

  // 依目前分頁給提示；沒對到的分頁用通用提示。
  var tips = {
    g: [
      "嗨，我是小財！從「引導流程」開始，四步就能走完個人資料、選校、成本和合規檢查。",
      "不知道怎麼填？可以先按「一鍵填入示範用虛構個案」看看完整流程。",
      "還沒確認的費用不要硬填 0，選「仍待確認」，結果會標成尚未確定。",
    ],
    b: ["獎學金還在申請中？要等確定核定，才會算進你的資金來源。"],
    c: [
      "右邊的「情境模擬」可以看英鎊升貶、獎學金落空時，還款壓力怎麼變。",
      "標「假設」的欄位都可以改，改完結果會馬上重算。",
    ],
    d: ["信用卡、外幣帳戶和保險只做比較，不排名、也不推薦特定產品。"],
    e: ["E 審查沒通過前，總成本和貸款都會顯示「尚未確定」，先把缺的資料補齊吧。"],
    ai: ["這一頁目前用規則模板整理說明，數字全部來自模組計算。"],
    any: ["資料只留在這個瀏覽器分頁，重新整理就會清空。"],
  };
  var tipIndex = {};
  var reaction, turnTimer, mode = "full";
  var validationMessage = "";

  function currentPage() {
    var page = (location.hash || "#g").slice(1);
    return tips[page] ? page : "any";
  }
  function nextTip() {
    var page = currentPage();
    var list = tips[page].concat(tips.any);
    var i = tipIndex[page] || 0;
    tipIndex[page] = i + 1;
    return list[i % list.length];
  }

  function setMode(next) {
    mode = next;
    buddy.hidden = next === "gone";
    recall.hidden = !buddy.hidden;
    var isMini = next === "mini";
    buddy.classList.toggle("mini", isMini);
    mini.textContent = isMini ? "+" : "−";
    mini.title = isMini ? "放大" : "縮小";
    mini.setAttribute("aria-label", isMini ? "放大小財" : "縮小小財");
    try { localStorage.setItem("buddy-mode", next); } catch (e) {}
  }
  try {
    var saved = localStorage.getItem("buddy-mode");
    if (saved === "mini" || saved === "gone") setMode(saved);
  } catch (e) {}

  function closeDialogue() {
    dialogue.hidden = true;
    button.setAttribute("aria-expanded", "false");
    dialogue.classList.remove("validation");
    validationMessage = "";
    recall.textContent = "叫回小財";
  }

  mini.addEventListener("click", function () { setMode(mode === "mini" ? "full" : "mini"); });
  $("#buddy-dismiss").addEventListener("click", function () { closeDialogue(); button.focus(); });
  buddy.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && !dialogue.hidden) { closeDialogue(); button.focus(); }
  });
  $("#buddy-hide").addEventListener("click", function () { closeDialogue(); setMode("gone"); recall.focus(); });
  recall.addEventListener("click", function () {
    setMode("full");
    if (validationMessage) showDialogue(validationMessage, true);
    recall.textContent = "叫回小財";
    button.focus();
  });
  document.addEventListener("buddy:validation", function (event) {
    if (!event.detail) {
      if (validationMessage) closeDialogue();
      return;
    }
    validationMessage = event.detail;
    if (mode === "gone") {
      recall.textContent = "小財有填寫提醒";
      return;
    }
    showDialogue(validationMessage, true);
    react(false);
  });
  // 換分頁時把舊的提示收起來，免得講的是上一頁的事。
  // app.js 用 replaceState 換網址，不會觸發 hashchange，所以也聽切頁按鈕。
  window.addEventListener("hashchange", closeDialogue);
  document.addEventListener("click", function (event) {
    if (event.target.closest && event.target.closest("[data-page]")) closeDialogue();
  });

  button.addEventListener("pointermove", function (event) {
    if (reduced || event.pointerType !== "mouse") return;
    var rect = button.getBoundingClientRect();
    var x = (event.clientX - rect.left) / rect.width - 0.5;
    var y = (event.clientY - rect.top) / rect.height - 0.5;
    turn(x * 1.25, y * 0.8);
    figure.style.setProperty("--buddy-x", x * 9 + "px");
    figure.style.setProperty("--buddy-y", y * 7 + "px");
  });
  button.addEventListener("pointerleave", function () {
    turn(0, 0);
    figure.style.removeProperty("--buddy-x");
    figure.style.removeProperty("--buddy-y");
  });
  function showDialogue(message, isValidation) {
    dialogue.classList.toggle("validation", isValidation);
    dialogue.hidden = false;
    button.setAttribute("aria-expanded", "true");
    tip.textContent = message;
  }

  function react(shouldTurn) {
    if (model) model.react();
    if (reaction) reaction.cancel();
    if (!figure.animate) return;
    if (reduced) {
      reaction = figure.animate([{ opacity: 0.68 }, { opacity: 1 }], 220);
      return;
    }
    if (shouldTurn) {
      clearTimeout(turnTimer);
      turn(0.36, -0.16);
      turnTimer = setTimeout(function () { turn(0, 0); }, 260);
    }
    var resting = getComputedStyle(figure).transform;
    reaction = figure.animate([
      { transform: resting },
      { transform: "scale(1.07, .91)", offset: 0.18 },
      { transform: "translateY(-12px) rotate(-3deg) scale(.99, 1.03)", offset: 0.53 },
      { transform: "scale(1.04, .96)", offset: 0.84 },
      { transform: resting },
    ], { duration: 520, easing: "ease-in-out" });
  }

  button.addEventListener("click", function (event) {
    showDialogue(validationMessage || nextTip(), Boolean(validationMessage));
    react(event.pointerType !== "mouse");
  });
})();
