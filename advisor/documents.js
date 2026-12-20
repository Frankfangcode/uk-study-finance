import { ensurePlan, post } from "./api.js";
import { button, el, valuesOf } from "./base.js";
import { title } from "./budget.js";
import { chips, mine, put, speak, toChat, touched } from "./messages.js";
import { closeSheet, openSheet } from "./sheet.js";
import { act, pet } from "./stage.js";
import { app } from "./state.js";

export function createDocuments({ askNow, nextChips, sendBackground, turn }) {
  // ---------- 文件：讀取 → 確認 → 採用 ----------
  function base64(blob) {
    return new Promise(function (ok, no) {
      var f = new FileReader();
      f.onload = function () {
        ok(String(f.result).split(",")[1] || "");
      };
      f.onerror = no;
      f.readAsDataURL(blob);
    });
  }
  /** 照片先縮小再送：比較快，也順便拿掉照片裡的拍攝地點。 */
  async function shrink(file) {
    var pic = await createImageBitmap(file),
      k = Math.min(1, 2200 / Math.max(pic.width, pic.height)),
      c = el("canvas");
    c.width = Math.round(pic.width * k);
    c.height = Math.round(pic.height * k);
    var g = c.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(pic, 0, 0, c.width, c.height);
    return new Promise(function (ok) {
      c.toBlob(ok, "image/jpeg", 0.9);
    });
  }
  /** 移除一份文件：讀到的內容在伺服器上也馬上丟掉；還在讀的，讀完就丟。 */
  function discard(x) {
    x.gone = true;
    if (x.doc && app.planId)
      post("/api/document", { plan_id: app.planId, discard: x.doc.id }).catch(function () {});
  }
  /** 一次讀好幾份。每份的狀態一變就叫 tell(x)：reading → done（已帶入）｜check（學校來信，待確認）｜failed。 */
  async function readFiles(list, tell) {
    var jobs = list.map(function (f) {
      var x = { state: "reading", title: f.name || "貼上的文字", note: "讀取中", doc: null };
      tell(x);
      return { x: x, f: f };
    });
    if (pet.live) pet.live.set("think");
    try {
      await ensurePlan();
    } catch (e) {
      jobs.forEach(function (j) {
        j.x.state = "failed";
        j.x.note = "目前無法連線";
        tell(j.x);
      });
      if (pet.live) pet.live.set("idle");
      return;
    }
    var plan = app.planId;
    await Promise.all(
      jobs.map(async function (j) {
        var x = j.x,
          f = j.f,
          pdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name || ""),
          what;
        try {
          if (typeof f.text === "string") what = { text: f.text };
          else {
            if (document.documentElement.hasAttribute("data-cloud") && pdf && f.size > 2800000)
              throw new Error("雲端試用版的 PDF 上限為 2.8 MB");
            if (pdf && f.size > 8 * 1024 * 1024) throw new Error("檔案超過 8 MB");
            try {
              what = { data: await base64(pdf ? f : await shrink(f)) };
            } catch (e) {
              throw new Error("無法開啟，請改用 JPG、PNG 或 PDF");
            }
          }
          var out = await post("/api/document", Object.assign({ plan_id: plan }, what));
          x.doc = out.document;
          if (x.gone) {
            discard(x);
            return;
          }
          if (x.doc.kind === "school") {
            x.state = "check";
            x.program_id = x.doc.program_id || "";
            x.title = "學校來信";
            x.note = "請確認內容";
          } else {
            x.state = "done";
            var v = valuesOf(x.doc);
            x.title = x.doc.title;
            x.note =
              x.doc.kind === "transcript"
                ? [v.department, v.percentage_avg ? "平均 " + v.percentage_avg : v.gpa ? "GPA " + v.gpa : null]
                    .filter(Boolean)
                    .join("，") || "已讀取"
                : (v.test_type === "TOEFL" ? "托福 " : "雅思 ") + v.overall;
          }
        } catch (err) {
          x.state = "failed";
          x.note = err.status || err.message.length < 30 ? err.message : "讀取失敗，請再試一次";
        }
        if (plan === app.planId && !x.gone) tell(x);
      })
    );
    if (pet.live) pet.live.set("idle");
  }

  /** 確認一份文件讀到的內容：可以改、可以清空；學校來信會附原文對照。 */
  function confirmLetter(x, done, remove) {
    var d = x.doc;
    openSheet("shiba", "確認" + (d.title || "文件") + "內容", function (box) {
      var fm = el("form", "fill"),
        inputs = {},
        pick = null,
        now = x.values || valuesOf(d);
      fm.noValidate = true;
      if (d.kind === "school") {
        var l = el("label", "field");
        l.appendChild(el("span", "name", "課程"));
        pick = el("select");
        [{ program_id: "", label: "請選擇" }].concat(d.programs || []).forEach(function (c) {
          var o = el("option", null, title(c.label));
          o.value = c.program_id;
          pick.appendChild(o);
        });
        pick.value = x.program_id || "";
        l.appendChild(pick);
        fm.appendChild(l);
        l.insertBefore(
          el("small", null, "原文：" + [d.school_name, d.program_name].filter(Boolean).join("，")),
          pick
        );
        if (!d.program_id)
          fm.appendChild(el("p", "note", "清單中沒有的課程尚未收錄，請移除這份文件，改填成績比較其他課程"));
      }
      d.fields.forEach(function (f) {
        var l = el("label", "field"),
          opt = window.DocRules.FIELDS[f.key].options,
          i = el(opt ? "select" : f.key === "conditions" ? "textarea" : "input");
        l.appendChild(el("span", "name", f.label));
        if (opt) {
          [["", "未載明"]].concat(opt).forEach(function (o) {
            var n = el("option", null, o[1]);
            n.value = o[0];
            i.appendChild(n);
          });
        } else if (f.key === "conditions") i.rows = 3;
        else i.type = "text";
        i.value = now[f.key] === undefined ? "" : now[f.key];
        if (f.type === "number") i.inputMode = "decimal";
        if (f.quote) l.appendChild(el("small", null, "原文：" + f.quote));
        inputs[f.key] = i;
        l.appendChild(i);
        fm.appendChild(l);
      });
      d.notes.forEach(function (t) {
        fm.appendChild(el("p", "tip", t));
      });
      var tip = el("p", "note"),
        b = el("button", "btn", app.result ? "確認" : "確認並繼續");
      b.type = "submit";
      fm.appendChild(el("p", "tip", "可直接修改，不需要的欄位請留空"));
      fm.appendChild(tip);
      fm.appendChild(b);
      box.appendChild(fm);
      if (remove)
        box.appendChild(
          button("plain", "移除這份文件", function () {
            closeSheet(true);
            remove(x);
          })
        );
      fm.addEventListener("submit", function (e) {
        e.preventDefault();
        if (pick && !pick.value) {
          tip.textContent = "請選擇課程";
          pick.focus();
          return;
        }
        var v = {};
        d.fields.forEach(function (f) {
          v[f.key] = inputs[f.key].value.trim();
        });
        var bad = window.DocRules.problems(v)[0];
        if (bad) {
          tip.textContent = window.DocRules.FIELDS[bad.key].label + "：" + bad.text;
          inputs[bad.key].focus();
          return;
        }
        x.values = v;
        x.state = "done";
        x.note = "已確認";
        if (pick) {
          x.program_id = pick.value;
          x.title = pick.selectedOptions[0].textContent.split("，")[0] + "來信";
        }
        closeSheet(true);
        done();
      });
    });
  }
  function addDocs(list) {
    touched();
    toChat();
    chips([]);
    var group = [],
      asked = false;
    readFiles(list, function (x) {
      if (group.indexOf(x) === -1) {
        if (x.state !== "reading") return;
        group.push(x);
        x.node = put(el("div", "msg me file step-in"));
      }
      x.node.textContent = "";
      x.node.classList.toggle("failed", x.state === "failed");
      x.node.appendChild(el("b", null, x.title));
      x.node.appendChild(el("small", null, x.note));
      if (x.state === "reading") act("read");
      if (
        asked ||
        group.some(function (y) {
          return y.state === "reading";
        })
      )
        return;
      asked = true;
      nextDoc(group.slice());
    });
  }
  /** 一份一份確認：讀到什麼說什麼，學生點頭才採用。 */
  function nextDoc(list) {
    var x = list.shift();
    if (!x) {
      useDocs();
      return;
    }
    if (x.state === "failed") {
      speak(x.title + "讀不出來，" + x.note + "。換個檔案，或直接打字跟我說", { mood: "worry" });
      if (list.length) nextDoc(list);
      else
        app.speaking.then(function () {
          if (app.docs.length) useDocs();
          else if (!askNow("")) nextChips();
        });
      return;
    }
    var go = function () {
        app.docs.push({
          kind: x.doc.kind,
          send: { doc_id: x.doc.id, program_id: x.program_id, values: x.values || valuesOf(x.doc) },
        });
        fill(x);
        nextDoc(list);
      },
      off = function () {
        discard(x);
        x.node.classList.add("failed");
        nextDoc(list);
      };
    if (x.doc.kind === "school") {
      speak("收到學校來信，裡面的學費和期限很重要，請你核對一下", { quick: true });
      app.speaking.then(function () {
        confirmLetter(x, go, off);
      });
      chips([
        [
          "核對來信內容",
          function () {
            confirmLetter(x, go, off);
          },
        ],
        ["不用這封", off],
      ]);
      return;
    }
    var v = valuesOf(x.doc);
    if (x.doc.kind === "transcript" && v.gpa !== undefined && !v.gpa_scale) {
      // 成績單只寫 GPA 沒寫滿分：直接請學生選滿分，不給「對，用這個」，不然 GPA 會在確認時被丟掉
      speak("成績單讀好了：" + x.note + "，但上面沒寫 GPA 滿分，請選一下是 4.3 還是 4.0", { quick: true });
      app.speaking.then(function () {
        confirmLetter(x, go, off);
      });
      chips([
        [
          "選 GPA 滿分",
          function () {
            confirmLetter(x, go, off);
          },
        ],
        ["不用這份", off],
      ]);
      return;
    }
    speak((x.doc.kind === "transcript" ? "成績單讀好了：" : "語言成績讀好了：") + x.note + "。這樣對嗎？", {
      quick: true,
      move: "nod",
    });
    chips([
      [
        "對，用這個",
        function (t) {
          mine(t);
          go();
        },
      ],
      [
        "我要修改",
        function () {
          confirmLetter(x, go, off);
        },
      ],
      ["不用這份", off],
    ]);
  }
  function fill(x) {
    var v = x.values || valuesOf(x.doc);
    if (x.doc.kind !== "transcript") return;
    if (v.university) app.draft.university = v.university;
    if (v.department) app.draft.department = v.department;
    if (v.percentage_avg) {
      app.draft.grade_percent = Number(v.percentage_avg);
      delete app.draft.gpa;
    } else if (v.gpa) {
      app.draft.gpa = Number(v.gpa);
      app.draft.gpa_scale = v.gpa_scale || app.draft.gpa_scale;
      delete app.draft.grade_percent;
    }
  }
  function useDocs() {
    if (app.result) {
      if (!app.docs.length) {
        nextChips();
        return;
      }
      var list = app.docs.map(function (x) {
        return x.send;
      });
      app.docs = [];
      app.introduced = false;
      app.told = {};
      app.focus = null;
      speak("我用新文件重新算一次", { quick: true });
      turn({ type: "document", docs: list });
      return;
    }
    if (askNow(app.docs.length ? "收好了" : "")) return;
    if (!app.docs.length) return;
    speak("資料齊了，我請貓頭鷹去翻學校資料", { quick: true });
    sendBackground();
  }
  return { addDocs };
}
