import { ensurePlan, post } from "./api.js";
import { $, button, el, fieldName } from "./base.js";
import { allDates, chosen, funds, plainly, target } from "./budget.js";
import { createIntake } from "./intake.js";
import { chips, grow, lastSaid, mine, put, speak, toChat, touched } from "./messages.js";
import { act, showPet } from "./stage.js";
import { app } from "./state.js";
import { mix, remembered } from "./storage.js";
import { openDates } from "./timeline.js";

export function createConversation({
  addDocs,
  drop,
  grants,
  keepIt,
  openMoney,
  openPaper,
  openSchools,
  pickSchool,
  resume,
  start,
  tellPlan,
  turn,
}) {
  const { ASK, askNow, missing, awaitingFunds, whileConfirming } = createIntake({ take, grants });

  /** 學生打字送出。 */
  async function hear(text) {
    if (app.busy || !text) return;
    if (!awaitingFunds() && text.length > 280) {
      $("say").value = "";
      grow();
      addDocs([{ text: text }]);
      return;
    } // 整封信貼進來：當成文件讀
    if (whileConfirming(text)) {
      $("say").value = "";
      grow();
      return;
    }
    touched();
    app.holdUntil = 0;
    mine(text);
    chips([]);
    $("say").value = "";
    grow();
    app.busy = true;
    act("think");
    $("send").disabled = true;
    var out = null;
    var pending = awaitingFunds();
    try {
      await ensurePlan();
      out = await post("/api/listen", {
        plan_id: app.planId,
        text: text,
        asking: pending ? "confirm" : app.asking,
      });
    } catch (e) {
      app.busy = false;
      $("send").disabled = false;
      if (e.status === 404) {
        expired();
        return;
      }
      speak("連線不太穩，剛剛那句我沒聽到，再傳一次好嗎", { mood: "worry" });
      $("say").value = text;
      return;
    }
    app.busy = false;
    $("send").disabled = false;
    if (pending) {
      var corrected = out.early && Object.keys(out.early).length;
      if (corrected) Object.assign(app.early, out.early);
      askNow(corrected ? "金額更新了" : "如果金額有誤，可以說「存款改成 20 萬」，或按「我重新說」");
      return;
    }
    take(out, text);
  }
  function expired() {
    speak("這份規劃放太久已經清掉了，我們重新開始", { mood: "worry" });
    chips([["重新開始", start]]);
  }

  /** 聽懂之後：有新資料就更新，有限制就重新找做法，有問題就去查。 */
  function take(out, text) {
    if (out.memo) {
      var news = out.memo.length > app.memo.length;
      app.memo = out.memo;
    }
    if (out.early && Object.keys(out.early).length) app.early = Object.assign(app.early || {}, out.early);
    var f = out.facts || {},
      had = app.result ? funds() : null,
      k = Object.keys(f),
      mood = out.mood === "calm" ? "idle" : out.mood === "think" ? "idle" : out.mood;
    k.forEach(function (x) {
      if (x === "fields") {
        app.draft.fields = f.fields;
        app.draft.guessed = false;
      } else app.draft[x] = f[x];
    });
    if (f.grade_percent !== undefined) {
      delete app.draft.gpa;
      delete app.draft.gpa_scale;
    }
    var lead = out.reply || (k.length ? "記下來了" : "");
    if (!app.result) {
      if (out.question && text) {
        app.later.push(text);
        lead = out.intent === "change" ? "好，等學校出來我就照這個調整" : "這題我先記著，等計畫出來就查給你";
      }
      if (!k.length && !lead) lead = "我還不太確定你的意思";
      if (askNow(lead, { mood: mood })) return;
      speak(
        lead +
          (app.draft.guessed
            ? "。依你的科系，先看" + app.draft.fields.map(fieldName).join("和") + "，之後想換再跟我說"
            : "") +
          "。我請貓頭鷹去翻學校資料",
        { quick: true }
      );
      sendBackground();
      return;
    }
    if (k.length) {
      if (
        ["university", "department", "grade_percent", "gpa", "gpa_scale", "fields"].some(function (x) {
          return f[x] !== undefined;
        }) &&
        app.known &&
        (f.fields || f.grade_percent !== undefined || f.gpa !== undefined)
      ) {
        speak(lead + "，我重新比對一次", { quick: true, mood: mood });
        sendBackground();
        return;
      }
      if (f.ielts !== undefined) {
        speak(lead + "，我用這個成績再比對一次", { quick: true });
        turn({ type: "adjust", path: "language", value: f.ielts });
        return;
      }
      if (askNow(lead, { mood: mood })) return;
      speak(lead + (had === null ? "。資料齊了，我請大家先找不用還的錢" : "，我重新算一次"), {
        quick: true,
        mood: mood,
      });
      sendFunds(out.wish);
      return;
    }
    if (out.intent === "advise" && funds() !== null) {
      judge(text);
      return;
    }
    if (news && out.intent !== "wish" && out.intent !== "ask" && funds() !== null) {
      chips([]);
      speak((lead || "這件事我記下來了") + "。我請大家照這個再看一次", { quick: true, move: "nod", mood: mood });
      app.carry = null;
      app.before = null;
      mix({ loan: 0, award: "", save: 0 });
      tellPlan({ quiet: true });
      return;
    }
    // 用問的就回答他問的那件事；說「看費用」「看清單」才打開對應的頁面
    var asks = !!text && /[?？]|嗎|呢$|多少|什麼時候|何時|幾|為什麼|怎麼|哪/.test(text);
    if (
      funds() !== null &&
      text &&
      (out.intent === "ask" ||
        (asks && ["costs", "dates", "schools", "school"].indexOf(out.intent) !== -1) ||
        (asks &&
          out.intent === "chat" &&
          /金額|錢|費|學校|大學|課程|獎學金|減免|貸款|訂金|申請|英鎊|萬|計畫|雅思|簽證|這個|那個|這筆|那筆|這所|那所/.test(
            text
          )))
    ) {
      judge(text, "ask");
      return;
    }
    if (out.intent === "wish" && funds() !== null) {
      chips([]);
      mix({ loan: 0, award: "", save: 0 });
      app.wish = [app.wish, out.wish].filter(Boolean).join("，").slice(0, 100);
      speak(lead || "了解，我請大家照這個條件重新找", { quick: true, move: "nod" });
      app.carry = null;
      app.before = null;
      tellPlan({ quiet: true });
      return;
    }
    if (out.intent === "school" && out.school) {
      var c = app.result.r.candidates.find(function (x) {
        return x.program_id === out.school;
      });
      if (c) {
        pickSchool(c, lead);
        return;
      }
    }
    if (out.intent === "paper") {
      openPaper();
      return;
    }
    if (out.intent === "save") {
      keepIt();
      return;
    }
    if (out.intent === "schools") {
      openSchools();
      nextChips();
      return;
    }
    if (out.intent === "costs") {
      openMoney();
      nextChips();
      return;
    }
    if (out.intent === "dates") {
      var ds = allDates(chosen());
      if (ds.length) {
        openDates(ds);
        nextChips();
        return;
      }
    }
    if (out.intent === "out") {
      speak(lead, { quick: true, mood: "idle", move: "shake" });
      if (out.out === "field") chips(ASK.fields.chips());
      else if (out.out === "school")
        chips([
          ["看看現在有的學校", openSchools],
          [
            "回到我的計畫",
            function () {
              drop(target());
              nextChips();
            },
          ],
        ]);
      else nextChips();
      return;
    }
    if (out.intent === "chat" || !text) {
      speak(lead || "這句我沒有聽懂，換個說法再跟我說一次", { quick: true, mood: mood });
      nextChips();
      return;
    }
    if (out.intent === "change" && lead) speak(lead, { quick: true, move: "nod" });
    lookUp(text);
  }

  /** 問題交給會查資料的小柴（可以用工具查學校、獎學金、重新試算）。 */
  function lookUp(text) {
    act("read");
    chips([]);
    var w = put(el("div", "msg shiba")),
      d = el("span", "dots");
    d.appendChild(el("i"));
    d.appendChild(el("i"));
    d.appendChild(el("i"));
    w.appendChild(d);
    var gone = function () {
      w.remove();
    };
    turn({ type: "message", text: text }, function (msgs) {
      gone();
      msgs
        .filter(function (m) {
          return m.text;
        })
        .forEach(function (m) {
          speak(
            m.shrug
              ? "這個我還調整不了。可以換的有英國的城市、預算、入學時間和申請領域，直接跟我說就好"
              : plainly(m.text),
            { quick: true }
          );
        });
      app.speaking.then(nextChips);
    });
    (function tidy() {
      if (!w.isConnected) return;
      if (!app.busy) {
        gone();
        return;
      }
      setTimeout(tidy, 200);
    })();
  }

  function sendBackground() {
    var d = app.draft,
      only = !d.university && !d.department,
      list = app.docs.map(function (x) {
        return x.send;
      });
    app.introduced = false;
    turn(
      only
        ? { type: "background", docs: list }
        : {
            type: "background",
            university: d.university,
            department: d.department,
            grade: {
              scale: d.grade_percent !== undefined ? "100" : d.gpa_scale,
              number: d.grade_percent !== undefined ? d.grade_percent : d.gpa,
              percentage: null,
            },
            field_tags: d.fields,
            docs: list,
          }
    );
  }
  function sendFunds(limit) {
    mix({ loan: 0, award: "", save: 0 });
    app.wish = String(limit || "").slice(0, 100);
    app.carry = null;
    app.before = null;
    turn({
      type: "funds",
      own: Math.round(app.draft.own_wan * 10000),
      support: Math.round(app.draft.support_wan * 10000),
      saving: Math.round(Math.min(100, app.draft.saving_wan) * 10000),
      budget: (app.result && app.result.r.budget_twd) || null,
    });
  }
  async function judge(text, kind) {
    var c = target();
    if (!c) return;
    chips([]);
    act("think");
    var w = put(el("div", "msg shiba")),
      d = el("span", "dots");
    d.appendChild(el("i"));
    d.appendChild(el("i"));
    d.appendChild(el("i"));
    w.appendChild(d);
    app.busy = true;
    var answeringPlan = app.planId;
    var from = app.carry ? (app.carry.program_id === c.program_id ? app.carry.of : c.program_id) : c.program_id,
      out = null;
    try {
      out = await post("/api/advise", {
        plan_id: app.planId,
        program_id: from,
        wish: app.wish,
        text: text,
        kind: kind || "advise",
        before: lastSaid(text),
      });
    } catch (e) {
      /* 下面會說 */
    }
    if (app.planId !== answeringPlan) {
      w.remove();
      return;
    }
    app.busy = false;
    w.remove();
    speak(out ? out.text : "剛剛沒有想完，再問我一次好嗎", {
      quick: true,
      move: out ? "nod" : null,
      mood: out ? "idle" : "worry",
    });
    if (out && out.schools)
      app.speaking = app.speaking.then(function () {
        grants(out.schools, true);
      });
    else app.speaking.then(nextChips);
  }
  /** 有計畫之後，下一步可以做什麼。 */
  function nextChips() {
    if (!app.result) return;
    if (missing()) {
      askNow("");
      return;
    }
    var say = function (t) {
        return [
          t,
          function (x) {
            mine(x);
            if (/[？?]/.test(x)) lookUp(x);
            else {
              act("nod");
              take({ intent: "wish", facts: {}, wish: x, reply: "", mood: "calm" });
            }
          },
        ];
      },
      l = [
        [
          "我到底能不能去？",
          function (t) {
            mine(t);
            judge(t);
          },
        ],
      ];
    if (!/貸|欠/.test(app.wish)) l.push(say("我不想貸款"), say("貸款最多 50 萬"));
    else
      l.push([
        "清除條件",
        function (t) {
          mine(t);
          app.wish = "";
          app.carry = null;
          app.before = null;
          mix({ loan: 0, award: "", save: 0 });
          chips([]);
          speak("好，條件都拿掉，重新找一次", { quick: true });
          tellPlan({ quiet: true });
        },
      ]);
    l.push(
      [
        "有哪些獎學金可以申請？",
        function (t) {
          mine(t);
          grants();
        },
      ],
      ["換一所學校", openSchools]
    );
    if (!app.saved) l.push(["儲存計畫", keepIt]);
    chips(l);
  }

  function greet() {
    toChat();
    showPet("shiba");
    act("wave");
    app.asking = "background";
    $("agree").hidden = false;
    $("agree-text").textContent = "傳送即表示同意";
    speak("嗨，我是小柴。想去英國念碩士，錢要從哪裡來，我陪你一步一步算清楚", { quick: true });
    askNow("");
    if (remembered()) {
      var old = remembered();
      app.speaking.then(function () {
        if (app.result || !$("chips").firstChild) return;
        $("chips").insertBefore(
          button("chip on", "繼續上次的規劃", function () {
            resume(old);
          }),
          $("chips").firstChild
        );
      });
    }
  }
  return { ASK, askNow, greet, hear, judge, nextChips, sendBackground, sendFunds };
}
