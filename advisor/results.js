import { el, link, still, today, wan, wanOr0 } from "./base.js";
import {
  admitted,
  award,
  chosen,
  fits,
  funds,
  money,
  plainly,
  planFor,
  reach,
  shortOf,
  span,
  target,
  title,
} from "./budget.js";
import { INTAKES } from "./config.js";
import { put, speak } from "./messages.js";
import { act, team } from "./stage.js";
import { app } from "./state.js";
import { mix } from "./storage.js";

export function createResults({ askNow, crewBox, judge, nextChips, openSchool, schoolRow, sendFunds, stepsView }) {
  /** 伺服器記得的資料帶回對話（重新整理、從抽屜改過之後）。 */
  function fromServer() {
    var k = app.known || {},
      f = app.result.r.funds;
    if (k.university) app.draft.university = k.university;
    if (k.department) app.draft.department = k.department;
    if (k.field_tags) app.draft.fields = k.field_tags;
    if (k.scale === "100") app.draft.grade_percent = k.number;
    else if (k.number) {
      app.draft.gpa = k.number;
      app.draft.gpa_scale = k.scale;
    }
    if (f && typeof f.own_twd === "number") {
      app.draft.own_wan = Math.round(f.own_twd / 10000);
      app.draft.support_wan = Math.round((f.support_twd || 0) / 10000);
      app.draft.saving_wan = Math.round((f.saving_twd || 0) / 1000) / 10;
    }
  }

  /** 隔一段時間回來：先說跟自己有關的變化，最多三件；沒變也說一聲。 */
  function tellChanges(c) {
    var x = app.fresh;
    app.fresh = null;
    if (!x || !x.since) return;
    var mineIds = [c.program_id].concat(app.result.r.picks || []),
      list = x.list
        .filter(function (y) {
          return !y.program_id || mineIds.indexOf(y.program_id) !== -1;
        })
        .sort(function (a, b) {
          return (
            (a.program_id && a.program_id !== c.program_id ? 1 : 0) -
            (b.program_id && b.program_id !== c.program_id ? 1 : 0)
          );
        })
        .slice(0, 3);
    speak(
      list.length
        ? "你上次看是 " +
            window.ShibaTools.ymd(x.since) +
            "，之後有變的是：" +
            list
              .map(function (y) {
                return y.text;
              })
              .join("。")
        : "從 " + window.ShibaTools.ymd(x.since) + " 到現在，費用和獎學金都沒有變",
      { quick: true, mood: list.length ? "think" : "idle" }
    );
  }
  /** 換條件之後：先說找到幾個，再列出來；地區內太少時講清楚。 */
  function tellMoved(asked) {
    var all = fits(app.result.r),
      near = all.filter(function (c) {
        return !c.outside;
      }),
      names = asked.city_names || [],
      place = names.length ? (names.length > 2 ? "這個地區" : names.join("和")) : "",
      some = app.result.r.candidates.some(function (c) {
        return c.outside;
      });
    var row = chosen().filter(function (y) {
      return money(y).total && !y.language_class && (!place || !some || !y.outside);
    });
    if (place && !near.length) {
      speak(place + "目前沒有符合你條件的課程，我先列其他地方的給你參考", { mood: "worry", quick: true });
      return;
    }
    speak(
      (place || "新條件") +
        "有 " +
        near.length +
        " 個課程符合" +
        (place && some ? "，比較少，其他地區的我放在選校清單後面" : ""),
      { quick: true, mood: "happy" }
    );
    app.speaking = app.speaking.then(function () {
      schoolRow(row);
    });
  }

  /** 第一個成果：學校和一年費用先出來，再問錢。 */
  function introduce(c) {
    var set = chosen().filter(function (y) {
        return money(y).total && !y.language_class;
      }),
      n = fits(app.result.r).length || app.result.r.candidates.length;
    if (!app.introduced) {
      app.introduced = true;
      var offer = app.result.r.candidates.filter(admitted)[0],
        totals = set.map(function (y) {
          return money(y).total;
        });
      if (offer)
        speak(
          "看到了，" +
            offer.school_name_zh +
            "的" +
            title(offer.program_name_zh) +
            "，一年大約 " +
            wan(money(offer).total - award(money(offer))),
          { move: "celebrate", mood: "happy" }
        );
      else
        speak(
          "找到 " +
            n +
            " 個你可以申請的課程。" +
            (set.length > 1 ? "先看這 " + set.length + " 所，" : "") +
            "一年大約要準備 " +
            span(totals),
          { mood: "happy" }
        );
      app.speaking = app.speaking.then(function () {
        schoolRow(offer ? [offer] : set);
      });
    }
    app.speaking.then(function () {
      if (!askNow("") && funds() === null) sendFunds();
    });
  }
  /** 計畫：一張會更新的卡片，加上五個 agent 找到的做法。 */
  function tellPlan(opts) {
    var c = target();
    if (!c) return;
    app.focus = c.program_id;
    var p = planFor(c, funds(), { loan: 0, award: "", save: 0 }),
      more = shortOf(p),
      a = window.ShibaTools.openAwards(c, today()).filter(function (x) {
        return !x.auto;
      })[0];
    var f = app.result.r.funds || {},
      used = [
        f.own_twd ? "存款 " + wanOr0(f.own_twd) : null,
        f.saving_twd ? "每月存 " + Math.round(f.saving_twd / 1000) / 10 + " 萬" : null,
        f.support_twd ? "其他支援 " + wanOr0(f.support_twd) : null,
      ]
        .filter(Boolean)
        .join("、");
    if (!opts.quiet)
      speak(
        (used ? "用你的" + used + "來算。" : "先用沒有存款、也沒有其他支援來算。") +
          (more
            ? "去" + c.school_name_zh + "一共要準備 " + wan(money(c).total) + "，目前還差 " + more + " 萬"
            : "算好了，以你目前的資金，去" + c.school_name_zh + "可以讀到畢業") +
          (a ? "。有一筆要申請的獎學金，我們先看這個" : ""),
        { quick: true, move: more ? null : "celebrate", mood: more ? "idle" : "happy" }
      );
    app.speaking = app.speaking.then(function () {
      var moved = drop(c);
      return opts.ways === false ? null : ways(c, moved);
    });
    app.speaking.then(function () {
      nextChips();
    });
  }
  /** 下一步的卡片只有一張。內容沒變就留在原地，不重貼；換了學校或選了別條路才移到最新的位置。 */
  function drop(c, stay) {
    var next = el("section", "msg wide plan step-in");
    stepsView(next, c);
    if (app.cardNode && app.cardNode.isConnected) {
      if (app.cardNode.textContent === next.textContent) return false;
      if (stay) {
        app.cardNode.replaceWith(next);
        app.cardNode = next;
        return true;
      }
      app.cardNode.remove();
    }
    app.cardNode = next;
    put(app.cardNode);
    return true;
  }
  async function ways(c, fresh1) {
    Array.prototype.forEach.call(document.querySelectorAll(".crew"), function (n) {
      n.classList.add("old");
      n.querySelectorAll("button").forEach(function (b) {
        b.disabled = true;
      });
    });
    act("count");
    var box = put(crewBox(c));
    box.classList.add("msg", "wide");
    await new Promise(function (go) {
      box.over = go;
      if (box.ready) go();
    });
    team(null);
    var good =
      box.run.out &&
      box.run.out.proposals.some(function (p) {
        return reach(p) && p.intake === (app.result.r.intake || INTAKES[0][1]);
      });
    act(box.run.failed ? "worry" : good ? "happy" : "worry", 3600);
    if (!box.run.failed) act(good ? "hop" : "nod");
    app.holdUntil = Date.now() + 2200;
    setTimeout(function () {
      (fresh1 && app.cardNode && app.cardNode.isConnected ? app.cardNode : box).scrollIntoView({
        behavior: still.matches ? "auto" : "smooth",
        block: "start",
      });
    }, 60); // 先看到「下一步」，各條路在下面
    if (app.later.length && funds() !== null) {
      var currentPlan = app.planId;
      while (app.later.length && app.planId === currentPlan && !app.busy) {
        var q = app.later.shift();
        await judge(q, "ask");
      }
    }
  }
  /** 現在可以申請的獎學金，一筆一行：多少、怎麼拿、到什麼時候、能不能一起拿。先列正在看的學校。 */
  /** only：只列這幾所（school_id）；空的就全部。said：前面已經回答過，清單只是附上，不再多說一句。 */
  function grants(only, said) {
    var T = window.ShibaTools,
      now = target(),
      list = [],
      seen = {},
      box = el("section", "msg wide plan grants step-in"),
      cands = (now ? [now] : []).concat(
        fits(app.result.r).filter(function (c) {
          return c !== now && money(c).total;
        })
      );
    if (only && only.length) {
      cands = app.result.r.candidates.filter(function (c) {
        return only.indexOf(c.school_id) !== -1 && money(c).total;
      });
      if (now && only.indexOf(now.school_id) !== -1)
        cands = [now].concat(
          cands.filter(function (c) {
            return c !== now;
          })
        );
      else now = cands[0] || now;
    }
    cands.forEach(function (c) {
      if (seen[c.school_id]) return;
      seen[c.school_id] = 1;
      T.awardChoices(c, today()).forEach(function (g) {
        list.push({ c: c, g: g, top: c === now });
      });
      T.maybeAwards(c, today()).forEach(function (g) {
        list.push({ c: c, g: g, top: c === now, ask: true });
      });
    });
    // 正在看的學校排前面；別的學校先列不用搶的
    list.sort(function (a, b) {
      var worth = function (x) {
        return x.g.gbp * ((x.g.auto || x.ask) && !x.top ? 2 : 1);
      };
      return (b.top ? 1 : 0) - (a.top ? 1 : 0) || worth(b) - worth(a);
    });
    var mineN = list.filter(function (x) {
        return x.top;
      }).length,
      show = only && only.length ? list : list.slice(0, Math.max(mineN, 0) + 3);
    if (said && !show.length) {
      nextChips();
      return;
    }
    box.appendChild(
      el(
        "h2",
        "plan-head",
        only && only.length === 1 && now ? now.school_name_zh + "的獎學金" : "還能申請的獎學金"
      )
    );
    if (now && !mineN)
      box.appendChild(el("p", "note", now.school_name_zh + "目前沒有查到可以算進來的獎學金，先列其他學校的"));
    var ol = el("ol", "next");
    show.forEach(function (x) {
      var g = x.g,
        li = el("li"),
        b = el("div");
      if (x.ask) {
        li.appendChild(el("span", "when", "先問學校"));
        b.appendChild(el("b", null, x.c.school_name_zh + "　" + T.range(g)));
        var w1 = el(
          "span",
          "why",
          "自動減免，" + g.need + "，所以沒有算進計畫" + (g.alone ? "；不能和這所的其他獎學金一起拿" : "") + " "
        );
        if (/^https:\/\//.test(g.source_url || "")) w1.appendChild(link("官網", g.source_url));
        b.appendChild(w1);
        li.appendChild(b);
        ol.appendChild(li);
        return;
      }
      li.appendChild(el("span", "when" + (g.auto ? "" : " now"), g.auto ? "自動減免" : "要申請"));
      b.appendChild(el("b", null, x.c.school_name_zh + "　" + T.range(g)));
      var why = el(
        "span",
        "why",
        [
          g.auto
            ? "不用另外申請，錄取後請學校確認"
            : (g.closes ? T.ymd(g.closes) + " 截止" : "滾動審核，額滿就停") +
              (g.needs_offer ? "，要先有錄取" : "，不用先有錄取"),
          g.places ? "共 " + g.places + " 名" : null,
          g.need || null,
          g.parts.length > 1
            ? "這是 " +
              g.parts
                .map(function (x) {
                  return T.range(x) + (x.auto ? "自動減免" : "獎學金");
                })
                .join("加") +
              "，可以一起拿"
            : null,
        ]
          .filter(Boolean)
          .join("；") + " "
      );
      if (/^https:\/\//.test(g.source_url || "")) why.appendChild(link("官網", g.source_url));
      b.appendChild(why);
      li.appendChild(b);
      ol.appendChild(li);
    });
    box.appendChild(ol);
    var own1 = show.filter(function (x) {
        return x.top && !x.ask;
      }).length,
      solo = show.some(function (x) {
        return x.top && x.ask && x.g.alone;
      });
    if (own1 > 1 || (own1 && solo)) box.appendChild(el("p", "tip", "同一所學校分開列的，只能拿其中一筆"));
    var rules1 = (now && now.pay_rules) || {};
    (only && only.length === 1 ? rules1.tips || [] : []).forEach(function (t) {
      var p1 = el("p", "tip", t.text + " ");
      if (/^https:\/\//.test(t.source_url || "")) p1.appendChild(link("官網", t.source_url));
      box.appendChild(p1);
    });
    if (only && only.length === 1 && rules1.coverage) box.appendChild(el("p", "tip", rules1.coverage.note));
    // 公費的和成績沒到的校內獎學金，都說一聲為什麼不能申請
    var gov = {};
    cands.forEach(function (c) {
      (c.scholarships || []).forEach(function (s) {
        if (!s.school) gov[s.id] = s;
        else if (
          s.verdict === "not_eligible" &&
          s.amount &&
          /成績要達|平均要/.test(((s.reasons || [])[0] || {}).text || "") &&
          Object.keys(gov).length < 6
        )
          gov[s.id] = s;
      });
    });
    var no = Object.keys(gov)
      .map(function (k) {
        return gov[k];
      })
      .filter(function (s) {
        return s.verdict === "not_eligible";
      });
    if (no.length && !(only && only.length))
      box.appendChild(
        el(
          "p",
          "tip",
          "這次不能申請：" +
            no
              .map(function (s) {
                return (
                  s.name.replace(/（.*$/, "") +
                  "（" +
                  plainly(((s.reasons || [])[0] || {}).text || "條件不符")
                    .replace(/（官網.*$/, "")
                    .replace(/（2027.*$/, "") +
                  "）"
                );
              })
              .join("、")
        )
      );
    put(box);
    if (said) {
      app.speaking.then(nextChips);
      return;
    }
    speak(
      show.length ? "這些是現在還來得及的，金額和截止日都照學校官網" : "目前沒有查到還能申請的，換個學校看看",
      { quick: true }
    );
    app.speaking.then(nextChips);
  }
  function pickSchool(c, lead) {
    if (!money(c).total || c.language_class) {
      openSchool(c);
      nextChips();
      return;
    }
    app.focus = c.program_id;
    app.carry = null;
    app.before = null;
    app.told.key = [app.result.revision, app.focus, app.wish].join("|");
    if (funds() === null) {
      openSchool(c);
      askNow("");
      return;
    }
    mix({ loan: 0, award: "", save: 0 });
    speak(lead || "好，改看" + c.school_name_zh, { quick: true });
    tellPlan({});
  }
  return { drop, fromServer, grants, introduce, pickSchool, tellChanges, tellMoved, tellPlan };
}
