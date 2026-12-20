import { button, day, el, face, month, nt, slider, tens, today, toggles, wan } from "./base.js";
import {
  admitted,
  allDates,
  awardOf,
  funds,
  insured,
  money,
  need,
  planFor,
  reach,
  shortOf,
  sourcesOf,
  target,
  title,
  withoutAward,
} from "./budget.js";
import { CREW, INTAKES } from "./config.js";
import { atEnd, mine, speak, touched } from "./messages.js";
import { crewRun, loanOf, stepList } from "./plan-data.js";
import { closeSheet, openSheet } from "./sheet.js";
import { act, team } from "./stage.js";
import { app } from "./state.js";
import { mix } from "./storage.js";

export function createPlan({ turn, drop, nextChips, openFunds, openHelp, openPaper, tellPlan }) {
  function stepsView(box, c) {
    box.appendChild(el("p", "plan-name", c.school_name_zh + "　" + title(c.program_name_zh)));
    var m = mix(),
      src = sourcesOf(c, m, planFor(c, funds(), m)),
      state = el("p", "plan-sum");
    state.appendChild(el("b", null, "一共 " + src.total + " 萬"));
    state.appendChild(
      document.createTextNode(
        m.pick ? "，" + need(c, m, src) : src.short ? "，還差 " + src.short + " 萬" : "，目前的資金足夠"
      )
    );
    box.appendChild(state);
    box.appendChild(el("h2", "plan-head", "下一步"));
    box.appendChild(stepList(c, true));
    var acts = el("div", "plan-acts");
    acts.appendChild(button("pick", "自己調整", openPlan));
    acts.appendChild(button("pick", "整理成一頁", openPaper));
    box.appendChild(acts);
  }

  function loanPrompt(inSheet) {
    const box = el("div", "note");
    box.append(
      el(
        "p",
        null,
        "教育部留學貸款通常限家庭年收入 200 萬以下，本人與兄弟姊妹共兩人以上同時出國留學有例外。還要由銀行審核。"
      )
    );
    if (!app.result.r.income_known) {
      box.append(
        el("p", null, "尚未確認收入，先按沒有利息補助估算。"),
        button("pick", "確認家庭年收入與利息補助", () => {
          if (app.busy) return;
          if (inSheet) closeSheet(true);
          turn({ type: "loan_questions" });
        })
      );
    } else
      box.append(
        el(
          "p",
          null,
          "寬限期利息依家庭年收入試算，114 萬以下全額補助，超過 114 萬至 120 萬補助一半，超過 120 萬自行負擔。"
        )
      );
    return box;
  }
  /** 自己調整：試算資金來源與付款日期。 */
  function planView(box, c) {
    var have = funds(),
      m = mix(),
      x = money(c),
      last = null;
    if (admitted(c)) delete m.intake;
    var awards = !m.intake || m.intake === "2027-09" ? window.ShibaTools.openAwards(c, today()) : [];
    if (!awardOf(c, m)) m.award = "";
    var head = el("h2", "plan-head"),
      lead = el("p", "lead"),
      road = el("div", "road"),
      walker = el("span", "walker"),
      fillBar = el("i"),
      stats = el("div", "sources"),
      list = el("div", "spend pays"),
      back = el("p", "tip"),
      start = planFor(c, have, { loan: 0, award: "", intake: m.intake }),
      pre = start.saving_months || 1,
      at0 = pre / (pre + c.cost.items.living.months);
    walker.appendChild(face("shiba"));
    road.appendChild(fillBar);
    road.appendChild(walker);
    road.setAttribute("aria-hidden", "true");
    [head, lead, road, stats].forEach(function (n) {
      box.appendChild(n);
    });
    [
      ["現在", 0],
      ["開學 " + day(app.result.r.intake && !m.intake ? app.result.r.intake : m.intake || INTAKES[0][1]), at0],
      ["畢業", 1],
    ].forEach(function (t) {
      var n = el("span", "mile" + (t[1] === 1 ? " end" : t[1] ? "" : " start"), t[0]);
      n.style.left = t[1] * 100 + "%";
      road.appendChild(n);
      if (t[1] && t[1] < 1) {
        var tick = el("b");
        tick.style.left = t[1] * 100 + "%";
        road.appendChild(tick);
      }
    });
    var tune = el("section", "tune");
    if (awards.length)
      tune.appendChild(
        toggles(
          "獎學金",
          [["先不算", ""]].concat(
            awards.slice(0, 2).map(function (a) {
              return [
                (a.auto ? "自動減免 " : "如果申請到 ") +
                  window.ShibaTools.gbp(a.gbp) +
                  (a.parts.length > 1 ? "（" + a.parts.length + " 筆合計）" : ""),
                a.id,
              ];
            })
          ),
          m.award,
          function (v) {
            m.award = v;
            m.pick = "own";
            paint(true);
          }
        )
      );
    tune.appendChild(
      slider("如果貸款", 0, 120, 10, m.loan, tens, function (n) {
        m.loan = n;
        m.pick = "own";
        paint(true);
      }).node
    );
    const reminder = loanPrompt(true);
    tune.append(back, reminder);
    tune.appendChild(button("plain", "貸款條件", openHelp));
    box.appendChild(tune);
    box.appendChild(el("h3", null, "什麼時候要付"));
    box.appendChild(list);
    const departure = window.Departure.planner(
      m.intake || app.result.r.intake || INTAKES[0][1],
      c.visa_funds || {},
      (w) => {
        m.visaDate = w?.submit;
        m.proofDate = w?.end;
        if (list.isConnected) {
          mix(m);
          paint(false);
        }
      },
      m
    );
    box.append(departure, window.Departure.bank());
    var warn = admitted(c)
      ? allDates([c]).filter(function (t) {
          return !t.date && t.text.indexOf(c.school_name_zh) === 0;
        })[0]
      : null;
    if (warn) box.appendChild(el("p", "note", warn.text));
    var ins = (c.pay_rules || {}).instalments;
    box.appendChild(
      el(
        "p",
        "fine left",
        "估算值" +
          (insured(c) || x.told ? "" : "，不含學校可能要求的保險") +
          "。" +
          (start.pays.filter(function (y) {
            return y.kind === "tuition";
          }).length > 1
            ? "學費照學校公布的分期排"
            : "假設學費在開學時一次付清" +
              (ins && ins.allowed === "yes" ? "，學校往年可以分期，今年的規定要再確認" : "")) +
          "。"
      )
    );
    function place(to) {
      walker.style.left = to * 100 + "%";
      fillBar.style.transform = "scaleX(" + to + ")";
    }
    function paint(moved) {
      reminder.hidden = !m.loan;
      if (moved) {
        mix(m);
        if (app.cardNode && app.cardNode.isConnected) drop(c, true);
        var ways = document.querySelector(".crew:not(.old)");
        if (ways && ways.repaint) ways.repaint();
      }
      var p = planFor(c, have, m),
        short = shortOf(p),
        got = awardOf(c, m),
        hope = got ? (got.auto ? "如果學校確認減免，" : "如果申請到獎學金，") : "";
      head.textContent =
        p.state === "before"
          ? "還不夠付學費"
          : p.state === "study"
            ? p.until
              ? "錢可以撐到 " + month(p.until)
              : "只夠付學費"
            : p.state === "thin" && short
              ? "可以讀到畢業"
              : hope || m.loan
                ? "這樣可以讀到畢業"
                : "資金準備好了";
      lead.textContent =
        hope +
        (p.state === "before"
          ? "開學前還差 " + wan(p.start_gap)
          : p.state === "study"
            ? (p.paid ? "夠付 " + p.paid + " 個月生活費，" : "開學後沒有生活費，") + "畢業前還差 " + tens(short)
            : p.state === "thin" && short
              ? "但備用金還少 " + tens(short)
              : "也留了 " + wan(p.reserve) + "備用金");
      place(
        p.state === "before"
          ? Math.min(0.94, p.inflow / (p.inflow + p.start_gap)) * at0
          : p.state === "study"
            ? at0 + ((1 - at0) * p.paid) / c.cost.items.living.months
            : 1
      );
      road.className = "road " + p.state;
      fillSources(stats, sourcesOf(c, m, p), openFunds);
      if (p.state === "done" && last && last !== "done") {
        walker.classList.remove("cheer");
        void walker.offsetWidth;
        walker.classList.add("cheer");
      }
      last = p.state;
      repay();
      list.textContent = "";
      var name = {
          deposit: "訂金",
          visa: "簽證與英國健保（預計）",
          travel: "機票等",
          tuition: "學費" + (p.pays[0].kind === "deposit" ? "餘額" : ""),
        },
        months = p.pays.filter(function (y) {
          return y.kind === "living";
        }),
        part = 0,
        parts = p.pays.filter(function (y) {
          return y.kind === "tuition";
        }).length;
      p.pays
        .filter(function (y) {
          return y.kind !== "living";
        })
        .forEach(function (y) {
          line(
            day(y.ym),
            y.kind === "tuition" && parts > 1 ? "學費第 " + ++part + " 期" : name[y.kind],
            wan(y.amount),
            y.ok ? "" : "不夠"
          );
        });
      line(
        day(months[0].ym) + " 起",
        "生活費，每月",
        wan(p.monthly),
        p.paid === months.length ? "" : p.paid ? "夠付 " + p.paid + " 個月" : "不夠"
      );
      line("隨時", "備用金", wan(p.reserve), p.state === "done" ? "" : "不夠");
    }
    function line(when, what, amount, bad) {
      var d = el("div", "line"),
        a = el("span", null, what);
      a.insertBefore(el("small", null, when), a.firstChild);
      d.appendChild(a);
      var v = el("b", null, amount);
      if (bad) v.appendChild(el("small", "bad", bad));
      d.appendChild(v);
      list.appendChild(d);
    }
    /** 貸款的每月還款：伺服器用松鼠同一個公式算，算過的記起來。 */
    async function repay() {
      var n = m.loan;
      if (!n) {
        back.textContent = "拉動看看，小柴走到終點就代表錢夠讀到畢業";
        return;
      }
      if (!app.loans[n]) {
        back.textContent = " ";
        if (!(await loanOf(n))) {
          if (m.loan === n) back.textContent = "暫時無法計算還款金額";
          return;
        }
      }
      if (m.loan !== n) return;
      var l = app.loans[n];
      back.textContent =
        (l.grace_months
          ? "前 3 年" +
            (l.student_grace_monthly ? "每月付利息 " + nt(l.student_grace_monthly) : "不用還") +
            "，之後"
          : "") +
        "每月還 " +
        nt(l.monthly) +
        "，分 " +
        l.amortize_months / 12 +
        " 年。能否核貸由銀行決定";
    }
    place(0);
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        paint();
      });
    });
  }
  function openPlan() {
    var c = target();
    if (c && funds() !== null)
      openSheet("squirrel", "自己調整", function (box) {
        planView(box, c);
      });
  }
  /** 錢從哪裡來：一條比例圖＋幾格，沒有的就不列。go：點「自己」「其他支援」可以改。 */
  function fillSources(box, s, go) {
    var bar = el("div", "share"),
      grid = el("div", "from"),
      rows = [
        ["自己", s.self, "self"],
        ["其他支援", s.support, "support"],
        ["獎學金", s.award, "award" + (s.hoped ? " hoped" : "")],
        ["貸款", s.loan, "loan"],
        ["還差", s.short, "short"],
      ];
    box.textContent = "";
    bar.setAttribute("aria-hidden", "true");
    if (go) box.appendChild(el("p", "from-total", "一共要準備 " + s.total + " 萬"));
    rows.forEach(function (x) {
      if (x[1] > 0) {
        var i = el("i", "m-" + x[2]);
        i.style.flexGrow = x[1];
        bar.appendChild(i);
      }
    });
    box.appendChild(bar);
    rows.forEach(function (x, n) {
      if (!x[1] && !(go && !n)) return;
      var d = el(go && n < 2 ? "button" : "div", "src m-" + x[2]),
        name = el("span");
      if (go && n < 2) {
        d.type = "button";
        d.addEventListener("click", go);
      }
      name.appendChild(el("i", "sw"));
      name.appendChild(document.createTextNode(x[0]));
      d.appendChild(name);
      d.appendChild(el("b", null, Math.round(x[1]) + " 萬"));
      grid.appendChild(d);
    });
    box.appendChild(grid);
  }
  function crewBox(c) {
    var sec = el("section", "crew"),
      title = el("h3"),
      log = el("div", "log"),
      done = el("div", "plans"),
      stamp = app.result.revision + "|" + app.wish + "|" + app.memo.join(";"),
      all = false;
    if (
      app.carry &&
      (app.carry.stamp !== stamp || (c.program_id !== app.carry.program_id && c.program_id !== app.carry.of))
    ) {
      app.carry = null;
      app.before = null;
    }
    var run = app.carry ? app.carry.run : crewRun(c); // 套用「換一所」的做法後，仍看得到原本那幾個
    sec.run = run;
    sec.appendChild(title);
    sec.appendChild(log);
    sec.appendChild(done);
    function row(s, live) {
      var d = el("div", "step" + (live ? " live" : "")),
        t = el("p");
      d.appendChild(face(CREW[s.agent].kind));
      t.appendChild(el("b", null, CREW[s.agent].name));
      t.appendChild(document.createTextNode(s.text));
      d.appendChild(t);
      return d;
    }
    run.paint = function () {
      var seen = run.steps.slice(0, run.shown);
      if (!run.over && run.weighing) seen = seen.concat({ agent: "A", text: "正在比較剛才試過的做法" });
      var now = seen[seen.length - 1];
      title.textContent = !run.over
        ? app.wish
          ? "照你的條件重新找"
          : "大家正在找怎麼少付一點"
        : run.failed
          ? "這次沒有完成規劃"
          : run.out.finding || "目前最接近的做法";
      log.textContent = "";
      (run.over ? (all ? seen : []) : seen.slice(-3)).forEach(function (s, i, a) {
        log.appendChild(row(s, !run.over && i === a.length - 1));
      });
      if (!run.over) {
        if (!now) log.appendChild(row({ agent: "A", text: "先看看有沒有不用還的錢" }, true));
        team(now && now.agent !== "A" ? now.agent : null);
        if (now) act(now.agent === "A" ? "think" : "count");
        atEnd();
        return;
      }
      done.textContent = "";
      if (run.failed)
        done.appendChild(
          button("pick", "重新規劃", function () {
            tellPlan({ quiet: true });
          })
        );
      else {
        var o = run.out;
        if (o.wish_missed) done.appendChild(el("p", "note", "這次沒能依你的條件重新規劃，以下是一般做法"));
        else if (o.fell_back && o.proposals.length)
          done.appendChild(el("p", "note", "AI 這次沒有完成，以下是用固定算法找到的做法"));
        o.proposals.forEach(function (p) {
          done.appendChild(way(p, o));
        });
        if (o.proposals.some((p) => p.loan_wan > 0)) done.appendChild(loanPrompt(false));
        if (o.risk) done.appendChild(row({ agent: "E", text: o.risk }, false));
        if (
          o.proposals.some(function (p) {
            return !p.insurance_known;
          })
        )
          done.appendChild(el("p", "fine left", "金額是試算，還沒算進學校可能要求的保險"));
        done.appendChild(
          button("plain", all ? "收起過程" : "看看怎麼找出來的，共 " + run.steps.length + " 步", function () {
            all = !all;
            run.paint();
          })
        );
      }
      sec.ready = true;
      if (sec.over) {
        var go = sec.over;
        sec.over = null;
        go();
      }
    };
    function way(p) {
      var want = p.award ? p.award.id : "",
        now = mix(),
        cur = target(),
        intake = app.result.r.intake || INTAKES[0][1],
        on = cur && p.program_id === cur.program_id && now.pick === p.key && (now.intake || intake) === p.intake;
      var b = el("button", "way" + (on ? " on" : "")),
        head = el("span", "way-head");
      b.type = "button";
      b.setAttribute("aria-pressed", String(!!on));
      head.appendChild(face(CREW[p.lead].kind));
      head.appendChild(el("b", null, p.title));
      b.appendChild(head);
      b.appendChild(
        el("span", "way-end " + p.state, p.result + (p.intake !== intake ? "，" + month(p.intake) + "入學" : ""))
      );
      var from = el("span", "sources mini");
      fillSources(from, Object.assign({ hoped: !!p.award }, p.sources));
      b.appendChild(from);
      b.appendChild(el("span", "way-why", p.why));
      if (p.repay)
        b.appendChild(
          el(
            "span",
            "way-why",
            "貸款" +
              (p.repay.grace_years
                ? "前 " +
                  p.repay.grace_years +
                  " 年" +
                  (p.repay.grace_monthly ? "每月付利息 " + nt(p.repay.grace_monthly) : "不用還") +
                  "，之後"
                : "") +
              "每月還 " +
              nt(p.repay.monthly) +
              "，分 " +
              p.repay.years +
              " 年"
          )
        );
      b.appendChild(el("span", "way-go", on ? "已選這個，再按一次取消" : "選這個"));
      b.addEventListener("click", function () {
        if (app.busy) return;
        touched();
        app.holdUntil = 0;
        if (on) {
          var old = app.before || { program_id: c.program_id, mix: { loan: 0, award: "", save: 0 } };
          app.before = null;
          mix(old.mix);
          app.focus = old.program_id;
          mine("先不要選這個");
          speak("好，先放回來，慢慢比較", { quick: true, move: "nod" });
        } else {
          if (!app.before)
            app.before = {
              program_id: cur.program_id,
              mix: { loan: now.loan, award: now.award, save: now.save, pick: now.pick, intake: now.intake },
            };
          mix({ loan: p.loan_wan, award: want, save: p.save_wan || 0, pick: p.key, intake: p.intake });
          app.focus = p.program_id;
          app.carry = {
            program_id: p.program_id,
            run: run,
            of: app.carry ? app.carry.of : c.program_id,
            stamp: stamp,
          };
          var ok = reach(p);
          mine("選「" + p.title + "」");
          var src = p.sources,
            rest = need(target(), mix(), src);
          speak("好，走這條。" + rest + withoutAward(target(), mix()) + "。下一步我照這條路改好了", {
            quick: true,
            move: ok ? "hop" : "nod",
            mood: ok ? "happy" : "idle",
          });
        }
        app.told.key = [app.result.revision, app.focus, app.wish].join("|");
        run.paint();
        app.speaking = app.speaking.then(function () {
          drop(target());
        });
        app.speaking.then(nextChips);
      });
      return b;
    }
    run.paint();
    sec.repaint = function () {
      if (run.over) run.paint();
    };
    return sec;
  }
  return { crewBox, stepsView };
}
