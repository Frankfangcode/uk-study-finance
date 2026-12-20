import { $, button, el, still } from "./base.js";

function action(a, what) {
  if (!what) return;
  var g = el("div", "go");
  g.appendChild(button("btn", what[0], what[1]));
  a.appendChild(g);
}

// ---------- 抽屜：五隻動物就是五個入口 ----------

var sheet = $("sheet");
function openSheet(kind, title, build) {
  $("sheet-face").setAttribute("data-kind", kind);
  $("sheet-title").textContent = title;
  var body = $("sheet-body");
  body.textContent = "";
  build(body);
  Array.prototype.slice.call(body.children, 0, 10).forEach(function (n, i) {
    n.classList.add("step-in");
    n.style.setProperty("--i", i);
  });
  sheet.classList.remove("closing");
  if (window.Critters3D) window.Critters3D.pause(true);
  if (!sheet.open) sheet.showModal();
  body.scrollTop = 0;
  $("sheet-title").focus({ preventScroll: true });
}
function closeSheet(now) {
  if (!sheet.open) return;
  if (now || still.matches) {
    sheet.classList.remove("closing");
    sheet.close();
    return;
  }
  sheet.classList.add("closing");
  setTimeout(function () {
    if (sheet.classList.contains("closing")) {
      sheet.classList.remove("closing");
      sheet.close();
    }
  }, 190);
}
$("sheet-x").addEventListener("click", function () {
  closeSheet();
});
sheet.addEventListener("close", function () {
  if (window.Critters3D) window.Critters3D.pause(false);
});
sheet.addEventListener("cancel", function (e) {
  e.preventDefault();
  closeSheet();
});
sheet.addEventListener("click", function (e) {
  if (e.target === sheet) closeSheet();
});
function backTo(box, text, go) {
  box.appendChild(button("plain back", "‹ " + text, go));
}

export { action, backTo, closeSheet, openSheet, sheet };
