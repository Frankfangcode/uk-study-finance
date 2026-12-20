import { FIELDS } from "./config.js";
import { app } from "./state.js";

var $ = function (id) {
  return document.getElementById(id);
};
var still = matchMedia("(prefers-reduced-motion: reduce)");

function el(tag, cls, text) {
  var n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}
function button(cls, text, onClick, sub) {
  var b = el("button", cls, text);
  b.type = "button";
  if (sub) b.appendChild(el("small", null, sub));
  b.addEventListener("click", onClick);
  return b;
}
function face(kind, happy) {
  var f = el("span", "critter-face" + (happy ? " happy" : ""));
  f.setAttribute("data-kind", kind);
  f.setAttribute("aria-hidden", "true");
  return f;
}
function today() {
  var d = new Date();
  return (
    d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0")
  );
}
function month(t) {
  var m = String(t || "").match(/^(\d{4})-(\d{2})/);
  return m ? m[1] + " 年 " + Number(m[2]) + " 月" : "";
}

function nt(n) {
  return "NT$" + Math.round(n).toLocaleString("en-US");
}
function wan(n) {
  return n > 0 && n < 5000 ? "不到 1 萬" : Math.round(n / 10000).toLocaleString("en-US") + " 萬";
}
function tens(n) {
  return n.toLocaleString("en-US") + " 萬";
}
function wait(ms) {
  return new Promise(function (r) {
    setTimeout(r, ms);
  });
}
function day(t) {
  return String(t || "")
    .slice(0, 10)
    .replace(/-/g, "/");
}
function valuesOf(doc) {
  var v = {};
  doc.fields.forEach(function (d) {
    v[d.key] = String(d.value);
  });
  return v;
}
function field(name, ph, value) {
  var l = el("label", "field"),
    i = el("input");
  l.appendChild(el("span", "name", name));
  i.type = "text";
  i.placeholder = ph;
  i.maxLength = 60;
  i.autocomplete = "off";
  if (value !== undefined && value !== null) i.value = value;
  l.appendChild(i);
  return { label: l, input: i };
}

/** 分段開關：滑塊先拉長再到位；手指換方向時從目前位置接著走。 */
function segment(names, at, label, go) {
  var seg = el("div", "seg"),
    knob = el("i"),
    anim = null;
  seg.setAttribute("role", "group");
  seg.setAttribute("aria-label", label);
  seg.appendChild(knob);
  function set(n, quiet) {
    if (n === at) return;
    var w = knob.offsetWidth,
      from = anim && anim.playState === "running" ? new DOMMatrix(getComputedStyle(knob).transform).m41 : at * w,
      to = n * w;
    at = n;
    seg.querySelectorAll("button").forEach(function (x, k) {
      x.setAttribute("aria-pressed", String(k === n));
    });
    if (anim) anim.cancel();
    knob.style.transform = "translateX(" + n * 100 + "%)";
    if (!still.matches)
      anim = knob.animate(
        [
          { transform: "translateX(" + from + "px)" },
          {
            transform: "translateX(" + (from + (to - from) * 0.8) + "px) scaleX(1.14)",
            offset: 0.35,
            easing: "ease-out",
          },
          { transform: "translateX(" + (to + (to - from) * 0.05) + "px) scaleX(.98)", offset: 0.7 },
          { transform: "translateX(" + to + "px)" },
        ],
        { duration: 300, easing: "cubic-bezier(.05,.8,.15,1)" }
      );
    if (!quiet) go(n);
  }
  names.forEach(function (t, n) {
    var b = button("", t, function () {
      set(n);
    });
    b.setAttribute("aria-pressed", String(n === at));
    seg.appendChild(b);
  });
  knob.style.transform = "translateX(" + at * 100 + "%)";
  return {
    node: seg,
    set: function (n) {
      set(n);
    },
  };
}

/** 拉桿＋可以直接輸入的數字，兩邊同步。most：輸入框允許比拉桿更大的數字。 */
function slider(name, min, max, step, now, show, go, most) {
  var l = el("div", "slide"),
    head = el("span"),
    i = el("input"),
    v = most ? el("input", "amount") : el("b");
  head.appendChild(el("span", null, name));
  i.type = "range";
  i.min = min;
  i.max = max;
  i.step = step;
  i.value = Math.min(now, max);
  i.setAttribute("aria-label", name);
  function paint(n) {
    i.style.setProperty("--at", Math.min(100, ((n - min) / (max - min)) * 100) + "%");
    if (most) v.value = n;
    else v.textContent = show(n);
    i.setAttribute("aria-valuetext", show(n));
  }
  if (most) {
    v.type = "text";
    v.inputMode = "numeric";
    v.setAttribute("aria-label", name + "，萬元");
    var w = el("span", "amount-box");
    w.appendChild(v);
    w.appendChild(el("span", null, "萬"));
    head.appendChild(w);
    v.addEventListener("input", function () {
      var n = Math.min(most, Number(v.value.replace(/\D/g, "")) || 0);
      i.value = Math.min(n, max);
      i.style.setProperty("--at", Math.min(100, ((n - min) / (max - min)) * 100) + "%");
      go(n);
    });
    v.addEventListener("focus", function () {
      v.select();
    });
  } else head.appendChild(v);
  i.addEventListener("input", function () {
    var n = Number(i.value);
    paint(n);
    go(n);
  });
  l.appendChild(head);
  l.appendChild(i);
  paint(now);
  return {
    node: l,
    input: i,
    show: function (n) {
      i.value = Math.min(n, max);
      paint(n);
    },
  };
}
function download(name, type, text) {
  var a = el("a");
  a.href = URL.createObjectURL(new Blob([text], { type: type }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(function () {
    URL.revokeObjectURL(a.href);
  }, 4000);
}

function link(text, url) {
  var a = el("a", null, text);
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener";
  return a;
}
function facts(list) {
  var u = el("ul", "facts");
  list.filter(Boolean).forEach(function (t) {
    var li = el("li");
    if (typeof t === "string") li.textContent = t;
    else li.appendChild(t);
    u.appendChild(li);
  });
  return u;
}
function fold(title, build) {
  var d = el("details", "more"),
    b = el("div", "more-body");
  d.appendChild(el("summary", null, title));
  build(b);
  d.appendChild(b);
  return d;
}
function more(title, list) {
  return fold(title, function (b) {
    var u = el("ul");
    list.forEach(function (t) {
      u.appendChild(el("li", null, t));
    });
    b.appendChild(u);
  });
}
/** 一排選項：點了就重算。 */
function choices(name, list, now, go) {
  return toggles(name, list, now, function (v, b) {
    if (app.busy) return;
    b.classList.add("on");
    go(v);
  });
}
/** 一排單選：只記下選了哪個。 */
function toggles(name, list, now, go) {
  var w = el("div", "choose"),
    c = el("div", "chips");
  w.appendChild(el("p", "name", name));
  w.appendChild(c);
  c.setAttribute("role", "group");
  c.setAttribute("aria-label", name);
  list.forEach(function (x) {
    var b = button("pick", x[0], function () {
      if (x[1] === now) return;
      now = x[1];
      Array.prototype.forEach.call(c.children, function (n) {
        n.setAttribute("aria-pressed", String(n === b));
      });
      go(x[1], b);
    });
    b.setAttribute("aria-pressed", String(x[1] === now));
    c.appendChild(b);
  });
  return w;
}
function fieldName(t) {
  var f = FIELDS.find(function (x) {
    return x[1] === t;
  });
  return f ? f[0] : t;
}

function wanOr0(n) {
  return Math.round((n || 0) / 10000) + " 萬";
}

// ---------- 文件：直接丟進對話 ----------
function pickFile() {
  $("file").click();
}

export {
  $,
  button,
  choices,
  day,
  download,
  el,
  face,
  facts,
  field,
  fieldName,
  link,
  month,
  more,
  nt,
  pickFile,
  segment,
  slider,
  still,
  tens,
  today,
  toggles,
  valuesOf,
  wait,
  wan,
  wanOr0,
};
