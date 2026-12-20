import {
  button,
  choices,
  el,
  facts,
  field,
  month,
  pickFile,
  segment,
  slider,
  tens,
  toggles,
  wan,
} from "./base.js";
import { award, cityOf, gapWords, money, plainly, target } from "./budget.js";
import { FIELDS, INTAKES, Q, SCALES } from "./config.js";
import { chips, mine, speak, toChat } from "./messages.js";
import { closeSheet, openSheet } from "./sheet.js";
import { act } from "./stage.js";
import { app } from "./state.js";
import { mix } from "./storage.js";

export function createProfile({ adjust, openSchools, turn }) {
  function home() {
    var k = app.known || {},
      scale = Math.max(
        0,
        SCALES.findIndex(function (x) {
          return x[1] === k.scale;
        })
      ),
      touched2 = !!k.field_tags,
      picked = (k.field_tags || []).slice();
    openSheet("owl", "背景資料", function (box) {
      var f = el("form", "home"),
        list = el("div", "chips"),
        tip = el("p", "note");
      f.noValidate = true;
      box.appendChild(f);
      var goal = el("div", "field");
      goal.appendChild(el("span", "name", "申請領域（可複選）"));
      goal.appendChild(list);
      list.setAttribute("role", "group");
      list.setAttribute("aria-label", "申請領域，可複選");
      f.appendChild(goal);
      FIELDS.forEach(function (x) {
        var b = button("pick", x[0], function () {
          touched2 = true;
          clear();
          var at = picked.indexOf(x[1]);
          if (at === -1) picked.push(x[1]);
          else picked.splice(at, 1);
          paint();
        });
        b.setAttribute("data-tag", x[1]);
        list.appendChild(b);
      });
      function paint() {
        Array.prototype.forEach.call(list.children, function (b) {
          b.setAttribute("aria-pressed", String(picked.indexOf(b.getAttribute("data-tag")) !== -1));
        });
      }
      var uni = field("學校", "例如 國立政治大學", k.university),
        dept = field("科系", "例如 資訊管理學系", k.department),
        avg = field("平均成績", SCALES[scale][2], k.number),
        pct = field("百分制平均（選填）", "例如 82", k.percentage);
      uni.input.setAttribute("list", "schools");
      avg.input.inputMode = "decimal";
      pct.input.inputMode = "decimal";
      pct.label.appendChild(
        el("small", null, "多數英國大學以百分制公布台灣學生門檻，補上才能分出保底、適中與夢幻")
      );
      var seg = segment(
        SCALES.map(function (x) {
          return x[0];
        }),
        scale,
        "計分方式",
        function (n) {
          scale = n;
          avg.input.placeholder = SCALES[n][2];
          pct.label.hidden = n === 0;
        }
      );
      avg.label.appendChild(seg.node);
      pct.label.hidden = scale === 0;
      [uni.label, dept.label, avg.label, pct.label, tip].forEach(function (n) {
        f.appendChild(n);
      });
      dept.input.addEventListener("input", function () {
        if (touched2) return;
        var t = window.Departments.fieldsFor(window.Departments.tagsOf(dept.input.value));
        if (t.length) {
          picked = t;
          paint();
        }
      });
      paint();
      var go = el("button", "btn", "更新結果");
      go.type = "submit";
      f.appendChild(go);
      function clear() {
        tip.textContent = "";
        f.querySelectorAll(".wrong").forEach(function (n) {
          n.remove();
        });
      }
      function wrong(where, text) {
        clear();
        var n = el("p", "note wrong", text);
        n.setAttribute("role", "alert");
        where.appendChild(n);
        var i = where.querySelector("input, button");
        if (i) i.focus();
      }
      f.addEventListener("input", clear);
      app.homeError = function (t) {
        clear();
        tip.textContent = t;
        go.disabled = false;
      };
      f.addEventListener("submit", function (e) {
        e.preventDefault();
        if (app.busy || go.disabled) return;
        var n = Number(avg.input.value.trim()),
          max = Number(SCALES[scale][1]),
          more = pct.input.value.trim(),
          p = Number(more);
        if (!picked.length) {
          wrong(goal, "請至少選擇一個申請領域");
          return;
        }
        if (!uni.input.value.trim()) {
          wrong(uni.label, "請填寫學校");
          return;
        }
        if (!dept.input.value.trim()) {
          wrong(dept.label, "請填寫科系");
          return;
        }
        if (!avg.input.value.trim() || !isFinite(n) || n <= 0 || n > max) {
          wrong(avg.label, "請填寫 0 到 " + SCALES[scale][1] + " 之間的數字");
          return;
        }
        if (max === 100 && n <= 4.3) {
          wrong(avg.label, "這個數字較接近 GPA，請切換計分方式");
          return;
        }
        if (scale && more && (!isFinite(p) || p <= 4.3 || p > 100)) {
          wrong(pct.label, "請填寫百分制平均，例如 82");
          return;
        }
        go.disabled = true;
        clear();
        turn({
          type: "background",
          university: uni.input.value.trim(),
          department: dept.input.value.trim(),
          grade: { scale: SCALES[scale][1], number: n, percentage: scale && more ? p : null },
          field_tags: picked.slice(),
          docs: [],
        });
      });
    });
  }

  function openPrivacy() {
    openSheet("turtle", "資料使用說明", function (box) {
      box.appendChild(
        facts([
          "用途：你提供的背景、文件與金額，僅用於本次選校與費用試算，不作行銷用途，也不會用於貸款審核",
          "AI 處理：文件內容、你輸入的文字、你提過會影響錢的事與試算結果，會傳送至 Anthropic（美國）的 AI 模型，用於讀取文件、規劃資金方案、回答問題與撰寫說明；所有金額由程式計算",
          "文件：檔案讀取後不留存，只保留你確認過的欄位。姓名與學號可先遮蔽",
          "保存：資料暫存 2 小時後刪除。選擇「儲存規劃」才會保留在這台電腦，最長 180 天",
          "撤回：選擇「重新規劃」會清除未儲存的資料；「注意事項」可刪除所有資料，並撤回同意",
        ])
      );
    });
  }

  // ---------- 貸款補助的兩題 ----------
  function ask(f) {
    var q = Q[f.path],
      send = function (t, value) {
        mine(t);
        act("nod");
        turn({ type: "choice", path: f.path, value: value });
      };
    app.asking = null;
    toChat();
    speak(plainly(f.ask) + "？" + q.why, { quick: true });
    chips(
      q.picks
        .map(function (p) {
          return [
            p[0],
            function (t) {
              send(t, p[1]);
            },
          ];
        })
        .concat([
          [
            "略過",
            function (t) {
              send(t, "unknown");
            },
          ],
          [
            "先不要",
            function () {
              turn({ type: "back" });
            },
          ],
        ])
    );
  }

  /** 目前的條件，一排就好；點了直接改。沒補的用橘色。 */
  function quickbar() {
    var r = app.result.r,
      k = app.known || {},
      q = el("div", "quick"),
      city = cityOf((r.asked_for || {}).city),
      pill = function (text, go, missing) {
        q.appendChild(button("pill" + (missing ? " missing" : ""), text, go));
      };
    pill(
      k.school ? k.grade || "背景" : "背景未填",
      function () {
        home();
      },
      !r.has_percentage
    );
    pill(k.language || "雅思未填", openLanguage, !k.language);
    var picked = [
      r.intake && r.intake !== INTAKES[0][1] ? month(r.intake) : null,
      r.budget_twd ? wan(r.budget_twd) + "內" : null,
      city === "london" ? "僅倫敦" : city === "no_london" ? "排除倫敦" : null,
    ].filter(Boolean);
    pill(picked.length ? picked.join("、") : "篩選", openFilters);
    return q;
  }

  function openLanguage() {
    var now = (app.result.r.asked_for || {}).language,
      ielts = now && now.type === "IELTS" ? now.score : null;
    openSheet("owl", "語言成績", function (box) {
      box.appendChild(
        choices(
          "雅思總分",
          [
            ["5.5", 5.5],
            ["6.0", 6],
            ["6.5", 6.5],
            ["7.0", 7],
            ["7.5 以上", 7.5],
          ],
          ielts,
          adjust("language", openSchools)
        )
      );
      var fm = el("form", "fill"),
        t = field("托福總分", "0～120", now && now.type === "TOEFL" ? now.score : null),
        b = el("button", "pick", "套用托福成績"),
        tip = el("p", "note");
      b.type = "submit";
      t.input.inputMode = "numeric";
      fm.noValidate = true;
      fm.appendChild(t.label);
      fm.appendChild(tip);
      fm.appendChild(b);
      fm.addEventListener("submit", function (e) {
        e.preventDefault();
        var n = Number(t.input.value);
        if (!t.input.value.trim() || !Number.isInteger(n) || n < 0 || n > 120) {
          tip.textContent = "請填寫 0 到 120 的整數";
          t.input.focus();
          return;
        }
        adjust("language", openSchools)({ toefl: n });
      });
      box.appendChild(fm);
      box.appendChild(el("p", "tip", "多數學校以雅思公布門檻，托福分數需向學校確認"));
      if (app.modelReady)
        box.appendChild(
          button("plain", "上傳雅思或托福成績單", function () {
            closeSheet(true);
            pickFile();
          })
        );
      if (now)
        box.appendChild(
          button("plain", "清除語言成績", function () {
            adjust("language", openSchools)("none");
          })
        );
    });
  }

  function openFilters() {
    var r = app.result.r,
      intake = r.intake || INTAKES[0][1],
      city = cityOf((r.asked_for || {}).city),
      cap = r.budget_twd ? Math.round(r.budget_twd / 10000) : 410;
    openSheet("owl", "篩選條件", function (box) {
      box.appendChild(
        toggles("入學時間", INTAKES, intake, function (v) {
          intake = v;
        })
      );
      box.appendChild(
        toggles(
          "地區",
          [
            ["不限", "any"],
            ["排除倫敦", "no_london"],
            ["僅倫敦", "london"],
          ],
          city,
          function (v) {
            city = v;
          }
        )
      );
      var b = slider(
        "總費用上限",
        150,
        410,
        10,
        cap,
        function (n) {
          return n > 400 ? "不限" : n + " 萬";
        },
        function (n) {
          cap = n;
        }
      );
      box.appendChild(b.node);
      box.appendChild(el("p", "tip", "倫敦的生活費標準較高。總費用包含學費、生活費、簽證、機票與預備金"));
      var g = el("div", "go");
      g.appendChild(
        button("btn", "套用", function () {
          adjust("filters", openSchools)({ intake: intake, budget: cap > 400 ? null : cap * 10000, city: city });
        })
      );
      box.appendChild(g);
    });
  }

  /** 資金：拉動時在瀏覽器裡直接相減，按「套用」才送出。 */
  function openFunds() {
    var r = app.result.r,
      f = r.funds || {},
      own = Math.round((f.own_twd || 0) / 10000),
      support = Math.round((f.support_twd || 0) / 10000),
      saving = Math.round((f.saving_twd || 0) / 1000) / 10;
    openSheet("squirrel", "資金試算", function (box) {
      var out = el("p", "big-gap"),
        sub = el("p", "tip");
      out.setAttribute("aria-live", "polite");
      var touched = !!f.own_twd || !!f.support_twd,
        one = target(),
        pool = one ? [one] : r.candidates || [],
        extra = pool.some(function (c) {
          return c.language_class;
        }),
        left = pool
          .filter(function (c) {
            return !c.language_class;
          })
          .map(function (c) {
            var m = money(c);
            return m.total ? m.total - award(m) : null;
          })
          .filter(function (n) {
            return n !== null;
          });
      function paint() {
        var have = (own + support) * 10000,
          g = left.map(function (n) {
            return n - have;
          });
        if (!g.length) {
          out.textContent = extra ? "需另加語言課程費用" : "目前沒有可試算的課程";
          sub.textContent = extra ? "語言課程費用尚未計入，套用後可查看其他費用" : "";
          return;
        }
        out.textContent =
          have || touched
            ? gapWords({ lo: Math.min.apply(null, g), hi: Math.max.apply(null, g) })
            : "輸入金額後顯示缺口";
        out.classList.toggle("ok", !!have && Math.max.apply(null, g) <= 0);
        sub.textContent =
          (have ? "可動用資金 " + tens(own + support) : "填寫大約金額即可") +
          (extra ? "。需先修語言課程的課程另計" : "");
      }
      box.appendChild(out);
      box.appendChild(sub);
      box.appendChild(
        slider(
          "自己現在有",
          0,
          300,
          5,
          own,
          tens,
          function (n) {
            own = n;
            touched = true;
            paint();
          },
          2000
        ).node
      );
      box.appendChild(
        slider(
          "開學前每月能存",
          0,
          5,
          0.5,
          saving,
          function (n) {
            return n ? n + " 萬" : "還沒有收入";
          },
          function (n) {
            saving = n;
          }
        ).node
      );
      box.appendChild(
        slider(
          "其他支援",
          0,
          500,
          5,
          support,
          tens,
          function (n) {
            support = n;
            touched = true;
            paint();
          },
          2000
        ).node
      );
      box.appendChild(el("p", "tip", "例如家人或公司補助，沒有就留 0"));
      paint();
      var g = el("div", "go");
      g.appendChild(
        button("btn", "套用", function () {
          closeSheet(true);
          mix({ loan: 0, award: "", intake: mix().intake });
          turn({
            type: "funds",
            own: own * 10000,
            support: support * 10000,
            saving: Math.round(saving * 10000),
            budget: r.budget_twd || null,
          });
        })
      );
      box.appendChild(g);
      var fine = el("p", "fine");
      fine.appendChild(document.createTextNode("套用即表示同意以此金額試算。"));
      fine.appendChild(button("plain inline", "資料使用說明", openPrivacy));
      box.appendChild(fine);
    });
  }
  return { ask, openFilters, openFunds, openPrivacy, quickbar };
}
