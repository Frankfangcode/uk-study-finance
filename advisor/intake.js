import { $, pickFile, today } from "./base.js";
import { FIELDS } from "./config.js";
import { chips, lastSaid, mine, speak } from "./messages.js";
import { act } from "./stage.js";
import { app } from "./state.js";

// 初次填答、補資料及確認金額都使用同一份問題定義。
export function createIntake({ take, grants }) {
  const ASK = {
    background: {
      text: "先認識你一下：念哪間學校、什麼系？平均成績大概多少？一次說完就好",
      chips: function () {
        return [
          ["上傳成績單", pickFile],
          [
            "我已經錄取了",
            function (t) {
              mine(t);
              speak("恭喜你。把錄取通知傳上來，我直接照上面的學費和期限算", { move: "celebrate", mood: "happy" });
              chips([
                ["上傳錄取通知", pickFile],
                [
                  "手邊沒有檔案",
                  function (x) {
                    mine(x);
                    speak("沒關係，用你的成績也能算。" + ASK.background.text);
                    chips(ASK.background.chips().slice(0, 1));
                  },
                ],
              ]);
            },
          ],
          [
            "看例子",
            function () {
              $("say").value = "政大資管，平均 82，想讀資料科學";
              $("say").focus();
              act("listen");
            },
          ],
        ];
      },
    },
    school: {
      text: "你念哪間學校？",
      chips: function () {
        return [["上傳成績單", pickFile]];
      },
    },
    department: {
      text: "是什麼系呢？",
      chips: function () {
        return [["上傳成績單", pickFile]];
      },
    },
    grade: {
      text: "平均成績大概多少？百分制或 GPA 都可以",
      chips: function () {
        return [["上傳成績單", pickFile]].concat(
          [75, 80, 85].map(function (n) {
            return [
              "大約 " + n + " 分",
              function (t) {
                answer(t, { grade_percent: n });
              },
            ];
          })
        );
      },
    },
    scale: {
      text: "你們學校的 GPA 滿分是 4.3 還是 4.0？",
      chips: function () {
        return ["4.3", "4.0"].map(function (s) {
          return [
            s,
            function (t) {
              answer(t, { gpa_scale: s });
            },
          ];
        });
      },
    },
    fields: {
      text: "想往哪個方向念？",
      chips: function () {
        return FIELDS.map(function (f) {
          return [
            f[0],
            function (t) {
              answer(t, { fields: [f[1]] });
            },
          ];
        });
      },
    },
    self: {
      text: "接著看錢。你自己現在有多少存款？開學前每個月能存多少？大概的數字就好",
      money: true,
      chips: function () {
        return [
          ["還是學生，沒什麼存款", { own_wan: 0, saving_wan: 0 }],
          ["學生，存款 10 萬", { own_wan: 10, saving_wan: 0 }],
          ["在工作，存款 30 萬，每月存 1 萬", { own_wan: 30, saving_wan: 1 }],
          ["在工作，存款 60 萬，每月存 2 萬", { own_wan: 60, saving_wan: 2 }],
        ].map(function (x) {
          return [
            x[0],
            function (t) {
              answer(t, x[1]);
            },
          ];
        });
      },
    },
    support: {
      text: "有沒有其他支援，例如家人或公司補助？沒有就跳過",
      money: true,
      chips: function () {
        return [
          ["沒有，跳過", 0],
          ["50 萬", 50],
          ["100 萬", 100],
          ["150 萬", 150],
        ].map(function (x) {
          return [
            x[0],
            function (t) {
              answer(t, { support_wan: x[1] });
            },
          ];
        });
      },
    },
    own: {
      text: "現在自己手上大概有多少存款？",
      money: true,
      chips: function () {
        return [0, 10, 30, 60].map(function (n) {
          return [
            n ? n + " 萬" : "還沒有存款",
            function (t) {
              answer(t, { own_wan: n });
            },
          ];
        });
      },
    },
    saving: {
      text: "開學前，每個月大概能存多少？",
      money: true,
      chips: function () {
        return [
          ["還沒有收入", 0],
          ["1 萬", 1],
          ["2 萬", 2],
          ["3 萬以上", 3],
        ].map(function (x) {
          return [
            x[0],
            function (t) {
              answer(t, { saving_wan: x[1] });
            },
          ];
        });
      },
    },
  };
  /** 還缺什麼就問什麼；回傳要問的題目，都齊了回傳 null。 */
  function missing() {
    var d = app.draft;
    if (!app.result) {
      if (
        app.docs.some(function (x) {
          return x.kind === "school";
        }) &&
        !d.university &&
        !d.department
      )
        return null; // 只有錄取通知：先算那一所
      var grade = d.grade_percent !== undefined || d.gpa !== undefined;
      if (!d.university && !d.department && !grade) return "background";
      if (!d.university) return "school";
      if (!d.department) return "department";
      if (!grade) return "grade";
      if (d.grade_percent === undefined && !d.gpa_scale) return "scale";
      if (!(d.fields || []).length) {
        var guess = window.Departments.fieldsFor(window.Departments.tagsOf(d.department));
        if (guess.length) {
          d.fields = guess;
          d.guessed = true;
        } else return "fields";
      }
      return null;
    }
    if (d.own_wan === undefined && d.saving_wan === undefined) return "self";
    if (d.own_wan === undefined) return "own";
    if (d.saving_wan === undefined) return "saving";
    if (d.support_wan === undefined) return "support";
    return null;
  }
  function askNow(lead, opts) {
    app.asking = missing();
    var q = ASK[app.asking];
    if (!q) return false;
    if (app.early && q.money) {
      // 前面已經說過的錢：念一次，他點頭才用（點頭就是同意拿來試算）
      var e = app.early,
        said = [
          e.own_wan !== undefined ? (e.own_wan ? "存款 " + e.own_wan + " 萬" : "沒有存款") : null,
          e.saving_wan !== undefined ? (e.saving_wan ? "每月存 " + e.saving_wan + " 萬" : "還沒有收入") : null,
          e.support_wan !== undefined
            ? e.support_wan
              ? "其他支援 " + e.support_wan + " 萬"
              : "沒有其他支援"
            : null,
        ]
          .filter(Boolean)
          .join("、");
      $("agree").hidden = false;
      $("agree-text").textContent = "按「對」或回覆「對」即同意用來試算";
      speak((lead ? lead + "。" : "") + "你剛剛說" + said + "，用這些算對嗎？", { quick: true });
      chips([
        [
          "對，用這些算",
          function (t) {
            app.early = null;
            answer(t, e);
          },
        ],
        [
          "我重新說",
          function (t) {
            app.early = null;
            mine(t);
            askNow("");
          },
        ],
      ]);
      return true;
    }
    $("agree").hidden = false;
    $("agree-text").textContent = q.money ? "回答金額即表示同意用來試算" : "傳送即表示同意";
    speak(
      (lead ? lead + "。" : "") + q.text,
      Object.assign(
        {
          quick: true,
          after: function () {
            if ($("say") && matchMedia("(pointer: fine)").matches) $("say").focus({ preventScroll: true });
          },
        },
        opts
      )
    );
    chips(q.chips());
    return true;
  }
  /** 點快速回答：內容已經確定，不用經過 AI。 */
  function answer(text, facts) {
    app.holdUntil = 0;
    mine(text);
    chips([]);
    act("nod");
    take({ intent: "facts", facts: facts, reply: "", mood: "calm" });
  }

  // 等學生確認時可以先問問題。未確認的金額留在本頁，不拿來試算。
  function awaitingFunds() {
    return !!(app.early && app.result && ASK[app.asking] && ASK[app.asking].money);
  }
  function whileConfirming(text) {
    if (!awaitingFunds()) return false;
    if (/^(?:對|沒錯|正確|對的)(?:[，, ]*用這些算)?[。！!]*$/.test(text)) {
      var confirmed = app.early;
      app.early = null;
      answer(text, confirmed);
      return true;
    }
    if (/更正|改成|改為|改一下|其實是|說錯/.test(text)) return false;
    if (!/[?？]|嗎|呢$|多少|怎麼|幾筆|能不能|可不可以|什麼|哪[些個間所]|如果|假設|假如|要是/.test(text))
      return false;
    var reply = window.SchoolQuestions.publicQuestion(text, app.result.r.candidates, lastSaid(text), today());
    if (!reply && /如果|假設|假如|要是/.test(text) && /英鎊|匯率|生活費|房租/.test(text)) {
      if (!app.later.includes(text)) app.later.push(text);
    }
    mine(text);
    chips([]);
    if (reply && reply.grants) grants(reply.grants, true);
    else
      askNow(
        reply
          ? reply.answer
          : app.later.includes(text)
            ? "確認金額後，我會再算你問的假設情況"
            : "先核對金額，我才能算出你還差多少"
      );
    return true;
  }

  return { ASK, askNow, missing, awaitingFunds, whileConfirming };
}
