/* 分頁列：
   1. 量出每個分頁展開後的實際寬度（--full），展開和收合才會用同樣的速度平順漸變，不會先停一下再縮。
   2. 窄螢幕時分頁列可左右捲，換頁會把目前分頁捲進畫面。
   只動外觀與捲動位置，切頁邏輯在 app.js。 */
(function () {
  "use strict";
  var nav = document.querySelector && document.querySelector("nav");
  if (!nav || typeof MutationObserver === "undefined") return;
  var buttons = Array.prototype.slice.call(nav.querySelectorAll(".nav-btn"));

  function measure() {
    buttons.forEach(function (btn) {
      var saved = btn.getAttribute("style") || "";
      btn.style.transition = "none";
      btn.style.maxWidth = "none";
      btn.style.padding = "0 18px 0 14px";
      var full = Math.ceil(btn.scrollWidth) + 1;
      btn.setAttribute("style", saved);
      btn.style.setProperty("--full", full + "px");
    });
  }

  function reveal() {
    var current = nav.querySelector('[aria-current="page"]');
    if (!current || nav.scrollWidth <= nav.clientWidth) return;
    // 等展開的漸變跑完，寬度才是最後的寬度。
    setTimeout(function () {
      var left = current.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2;
      nav.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
    }, 500);
  }

  // 「詳細資料」選單：點了某一頁、點選單外面或按 Esc 就收起來。
  var more = nav.querySelector(".nav-more");
  if (more && more.addEventListener && document.addEventListener) {
    more.addEventListener("click", function (event) {
      if (event.target.closest && event.target.closest("[data-page]")) more.removeAttribute("open");
    });
    document.addEventListener("click", function (event) {
      if (more.hasAttribute("open") && !more.contains(event.target)) more.removeAttribute("open");
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && more.hasAttribute("open")) {
        more.removeAttribute("open");
        var summary = more.querySelector("summary");
        if (summary) summary.focus();
      }
    });
  }

  measure();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
  new MutationObserver(reveal).observe(nav, { subtree: true, attributes: true, attributeFilter: ["aria-current"] });
  reveal();
})();
