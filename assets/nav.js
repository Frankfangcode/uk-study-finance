/* 分頁列在窄螢幕會左右捲動：換頁時把目前那個分頁捲進畫面。只動捲動位置，不改切頁邏輯（在 app.js）。 */
(function () {
  "use strict";
  var nav = document.querySelector && document.querySelector("nav");
  if (!nav || typeof MutationObserver === "undefined") return;
  function reveal() {
    var current = nav.querySelector('[aria-current="page"]');
    if (!current) return;
    // 等展開的動畫跑完，寬度才是最後的寬度。
    setTimeout(function () {
      var left = current.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2;
      nav.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
    }, 420);
  }
  new MutationObserver(reveal).observe(nav, { subtree: true, attributes: true, attributeFilter: ["aria-current"] });
  reveal();
})();
