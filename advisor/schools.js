import { button, day, el, facts, link, tens, today, wan } from "./base.js";
import {
  admitted,
  award,
  awardText,
  broken,
  chosen,
  cityOf,
  datesKnown,
  doubt,
  funds,
  insured,
  label,
  money,
  over,
  plainly,
  schoolGap,
  shortOf,
  target,
  title,
} from "./budget.js";
import { TIER, TIER_HINT } from "./config.js";
import { put } from "./messages.js";
import { action, backTo, closeSheet, openSheet } from "./sheet.js";
import { app } from "./state.js";
import { mix } from "./storage.js";

export function createSchools({ again, openFunds, quickbar, showResult, turn }) {
  function schoolButton(c, row) {
    var m = money(c),
      b = button(row ? "row" : "", "", function () {
        openSchool(c, !!row);
      });
    if (!row) b.appendChild(el("span", "tier " + label(c)[0], label(c)[1]));
    var s = el("span", "who-school", c.school_name_zh);
    s.appendChild(el("small", null, title(c.program_name_zh)));
    if (c.outside) s.appendChild(el("small", "ask", "不在所選地區"));
    else if (c.language_unknown && !admitted(c)) s.appendChild(el("small", "ask", "雅思門檻待確認"));
    b.appendChild(s);
    var grant = m.total && !award(m) ? window.ShibaTools.openAwards(c, today())[0] : null,
      k = el("span", "cost", m.total ? wan(m.total) : "學費待公布");
    if (grant) k.appendChild(el("small", "save", "可能少付 " + wan(grant.gbp * c.budget.fx_rate)));
    if (award(m) && !row) k.appendChild(el("small", null, "獎學金 −" + awardText(m)));
    if (!row)
      if (m.gap !== null || c.language_class)
        k.appendChild(
          el("small", m.gap !== null && m.gap <= 0 && !c.language_class ? "ok" : null, schoolGap(c, m))
        );
    if (over(c)) k.appendChild(el("small", "over", "超出預算 " + wan(over(c))));
    b.appendChild(k);
    return b;
  }

  function openSchools() {
    var r = app.result.r;
    openSheet("owl", "選校清單，" + r.candidates.length + " 個課程", function (box) {
      var relaxed = (r.relax_log || []).map(function (x) {
          return x.relaxed;
        }),
        city = cityOf((r.asked_for || {}).city),
        london = r.candidates.filter(function (c) {
          return c.in_london;
        }).length;
      box.appendChild(quickbar());
      if (relaxed.indexOf("city") !== -1)
        box.appendChild(
          el(
            "p",
            "note",
            city === "london"
              ? london
                ? "倫敦僅 " + london + " 個課程符合條件，另列其他城市供參考"
                : "倫敦目前沒有符合條件的課程，另列其他城市供參考"
              : "符合條件的課程較少，另列其他城市供參考"
          )
        );
      if (relaxed.indexOf("budget") !== -1)
        box.appendChild(el("p", "note", "預算內的課程較少，另列超出預算 10% 以內的課程"));
      var groupOf = function (c) {
          return admitted(c)
            ? "offer"
            : c.tier === "pending" && c.grade && c.grade.status === "need_percentage"
              ? "ungraded"
              : c.tier;
        },
        NAME = Object.assign({ offer: "已錄取", ungraded: "尚未分級" }, TIER),
        HINT = Object.assign({ offer: "", ungraded: "補上百分制平均即可分級" }, TIER_HINT);
      ["offer", "safety", "match", "reach", "ungraded", "pending"].forEach(function (t) {
        var list = r.candidates
          .filter(function (c) {
            return groupOf(c) === t;
          })
          .sort(function (a, b) {
            return (
              (doubt(r, a) ? 1 : 0) - (doubt(r, b) ? 1 : 0) || (money(a).total || 1e12) - (money(b).total || 1e12)
            );
          });
        if (!list.length) return;
        var g = el("section", "group"),
          h = el("h3");
        h.appendChild(el("span", "tier " + (t === "ungraded" ? "pending" : t), NAME[t]));
        if (HINT[t]) h.appendChild(el("small", null, HINT[t]));
        g.appendChild(h);
        list.slice(0, 3).forEach(function (c) {
          g.appendChild(schoolButton(c, true));
        });
        if (list.length > 3) {
          var all1 = button("plain", "再看 " + (list.length - 3) + " 個", function () {
            all1.remove();
            list.slice(3).forEach(function (c) {
              g.appendChild(schoolButton(c, true));
            });
          });
          g.appendChild(all1);
        }
        box.appendChild(g);
      });
      if ((r.presessional || []).length) {
        var g = el("section", "group");
        g.appendChild(el("h3", null, "需先修語言課程，" + r.presessional.length + " 個"));
        r.presessional.forEach(function (c) {
          g.appendChild(schoolButton(c, true));
        });
        box.appendChild(g);
      }
      if ((r.excluded || []).length)
        box.appendChild(button("plain", "未列入的 " + r.excluded.length + " 個課程", openExcluded));
    });
  }
  /** 沒列入的，依原因歸類，一種原因一行。 */
  function openExcluded() {
    openSheet("owl", "未列入的課程", function (box) {
      backTo(box, "選校清單", openSchools);
      var kinds = [
          [/雅思/, "雅思未達門檻"],
          [/超出預算/, "超出預算"],
          [/成績|GPA/, "成績未達門檻"],
          [/地區條件/, "不在所選地區"],
          [/主修|轉換型/, "科系不符"],
          [/./, "學校不受理"],
        ],
        by = {};
      app.result.r.excluded.forEach(function (e) {
        var k = kinds.find(function (x) {
          return x[0].test(e.reasons.join());
        })[1];
        (by[k] = by[k] || []).push(e.school_name_zh + title(e.program_name_zh));
      });
      kinds.forEach(function (x) {
        if (by[x[1]]) {
          box.appendChild(el("h3", null, x[1]));
          box.appendChild(el("p", "plainlist", by[x[1]].join("、")));
        }
      });
    });
  }
  function openSchool(c, fromList) {
    var m = money(c);
    openSheet("owl", c.school_name_zh, function (box) {
      if (fromList) backTo(box, "選校清單", openSchools);
      var p = el("p", null);
      p.appendChild(el("span", "tier " + label(c)[0], label(c)[1]));
      box.appendChild(p);
      if (c.language_class) box.appendChild(el("p", "note", "主課程費用未含必要的語言班，請在下方加算"));
      box.appendChild(el("p", "who-school", title(c.program_name_zh)));
      box.lastChild.appendChild(el("small", null, c.school_name + "，" + c.program_name));
      if (c.reason && !admitted(c)) box.appendChild(el("p", null, plainly(c.reason)));
      if (c.language_unknown && !admitted(c))
        box.appendChild(el("p", "note", "學校未公布雅思門檻，申請前需向學校確認"));
      if (c.conversion)
        box.appendChild(el("p", "tip", "轉換課程以非相關科系為主要對象，本科系建議優先申請進階課程"));
      if (c.offer) {
        box.appendChild(
          el(
            "p",
            "tip",
            (c.offer.offer === "conditional" ? "有條件錄取。" : "") +
              [
                c.offer.tuition_gbp !== undefined ? "學費" : null,
                c.offer.deposit_deadline || c.offer.accept_deadline ? "期限" : null,
                c.offer.scholarship_gbp ? "獎學金" : null,
                insured(c) ? "保險" : null,
              ]
                .filter(Boolean)
                .join("、") +
              "依 " +
              day(c.offer.at) +
              " 上傳的來信" +
              (c.offer.conditions ? "。待補條件：" + c.offer.conditions : "")
          )
        );
        box.appendChild(
          button("plain", "移除這封來信", function () {
            closeSheet(true);
            turn({ type: "drop_letter", program_id: c.program_id });
          })
        );
      }
      // 只留比較學校時真的會看的四件事
      var last = (c.timeline || []).filter(function (t) {
          return t.date && /申請截止/.test(t.task) && !t.scholarship;
        })[0],
        can = (c.scholarships || []).filter(function (x) {
          return x.verdict !== "not_eligible" && !(admitted(c) && c.offer.scholarship_gbp && x.auto);
        }),
        key = el("div", "keys");
      function fact(name, value, go) {
        var n = go ? button("key", "", go) : el("div", "key");
        n.appendChild(el("span", "name", name));
        n.appendChild(el("span", "value", value));
        key.appendChild(n);
      }
      fact(
        "一年費用",
        (m.total ? wan(m.total) : "學費待公布") +
          (m.gap !== null || c.language_class ? "，" + schoolGap(c, m) : ""),
        function () {
          openMoney(c);
        }
      );
      fact(
        "雅思",
        c.offer && c.offer.offer_ielts
          ? c.offer.offer_ielts.toFixed(1)
          : c.ielts_required
            ? c.ielts_required.toFixed(1)
            : "未公布，需向學校確認"
      );
      if (!admitted(c)) fact("申請截止", last && datesKnown() ? day(last.date) : "未公布，需向學校確認");
      else if (c.offer.accept_deadline) fact("回覆期限", day(c.offer.accept_deadline));
      var maybe1 = window.ShibaTools.maybeAwards(c, today()),
        sets = window.ShibaTools.awardChoices(c, today()),
        old1 = can.filter(function (x) {
          return x.last_year;
        })[0];
      if (c.offer && c.offer.scholarship_gbp)
        fact("已獲獎學金", "£" + c.offer.scholarship_gbp.toLocaleString("en-GB"));
      else if (sets.length)
        fact(
          "獎學金",
          sets
            .map(function (g) {
              return (
                window.ShibaTools.range(g) +
                (g.auto ? "，自動減免" : g.closes ? "，" + day(g.closes) + " 截止" : "，要申請") +
                (g.need ? "，" + g.need : "")
              );
            })
            .slice(0, 2)
            .join("；或 ") + (sets.length > 1 ? "（只能拿其中一筆）" : "")
        );
      else if (can.length && !maybe1.length)
        fact("獎學金", old1 ? "往年有，今年還沒公布" : "有，金額或條件要看學校官網");
      if (maybe1.length)
        fact(
          "先問學校",
          maybe1
            .map(function (g) {
              return (
                window.ShibaTools.gbp(g.gbp) + "自動減免，" + g.need + (g.alone ? "；不能和上面的一起拿" : "")
              );
            })
            .join("；")
        );
      var dep = window.ShibaTools.depositOf(c, today()),
        soon = sets
          .reduce(function (n, g) {
            return n.concat(g.parts);
          }, [])
          .filter(function (a) {
            return a.trigger && a.trigger.do === "deposit";
          })[0];
      if (dep)
        fact(
          "訂金",
          "£" +
            dep.gbp.toLocaleString("en-GB") +
            (dep.due ? "，" + day(dep.due) + " 前" : "") +
            (soon ? "；" + day(soon.trigger.by) + " 前付，學費少 " + window.ShibaTools.gbp(soon.gbp) : "") +
            (dep.refund === "no" ? "，多半不能退" : "")
        );
      box.appendChild(key);
      if (c.major && c.major.status === "pending" && !admitted(c))
        box.appendChild(el("p", "tip", "科系是否符合，學校會看你修過的課程"));
      box.appendChild(
        window.Presession.panel({
          school: c.school_id,
          intake: app.result.r.intake || c.intake || "2027-09",
          required: c.language_class,
          monthly: c.cost?.items?.living?.monthly,
          fx: c.budget?.fx_rate,
          total: m.total,
          gap: m.gap,
        })
      );
      var acts = el("div", "tools");
      if (m.total && !c.language_class && app.result.r.candidates.indexOf(c) !== -1)
        action(box, [
          "看這所的資金計畫",
          function () {
            app.focus = c.program_id;
            closeSheet(true);
            showResult();
          },
        ]);
      if (window.ShibaTools.asks(c, m.sure || m.told).length)
        acts.appendChild(
          button(
            "pick",
            "詢問學校",
            function () {
              openLetter(c, fromList);
            },
            "英文信範本"
          )
        );
      box.appendChild(acts);
      if (/^https:\/\//.test(c.url || "")) {
        var u = el("p");
        u.appendChild(link("課程官方網頁", c.url));
        box.appendChild(u);
      }
    });
  }
  function grantLine(s) {
    var f = document.createDocumentFragment();
    f.appendChild(
      /^https:\/\//.test(s.source_url || "") ? link(s.name, s.source_url) : document.createTextNode(s.name)
    );
    f.appendChild(
      document.createTextNode(
        (s.amount && s.amount.amount && s.amount.currency === "GBP"
          ? "，£" + s.amount.amount.toLocaleString("en-GB")
          : "") +
          (s.last_year
            ? "，往年規定，今年還沒公布"
            : s.auto
              ? "，無須另外申請"
              : s.deadline
                ? "，" + day(s.deadline) + " 截止"
                : s.reasons && s.reasons[0]
                  ? "，" + s.reasons[0].text
                  : "")
      )
    );
    return f;
  }

  // ---------- 費用 ----------
  /** 費用明細，單位是萬的整數；最後一項吸收四捨五入的差，各項相加一定等於總費用。 */
  function costRows(c, m, it, rate) {
    var k = function (gbp) {
        return Math.round((gbp * rate) / 10000);
      },
      rows = [
        { name: "學費", n: k(it.tuition.amount) },
        { name: "生活費", n: k(it.living.amount) },
      ];
    rows.push({ name: "簽證、健保、機票與備用金", n: Math.round(m.total / 10000) - rows[0].n - rows[1].n });
    return rows;
  }
  /** 只回答兩件事：錢花在哪、還差多少。 */
  function openMoney(c) {
    var now1 = target(),
      picks = (now1 ? [now1] : []).concat(
        chosen().filter(function (x) {
          return x !== now1;
        })
      ),
      who = c && c.program_id ? c : picks[0];
    openSheet("squirrel", "費用明細", function (box) {
      if (!who) {
        box.appendChild(el("p", null, "目前沒有可試算的課程"));
        return;
      }
      var m = money(who),
        it = who.cost.items,
        rate = who.budget && who.budget.fx_rate,
        set = picks.indexOf(who) === -1 ? [who].concat(picks) : picks;
      if (set.length > 1) {
        var tabs = el("div", "chips");
        set.forEach(function (x) {
          var b = button("pick", x.school_name_zh, function () {
            openMoney(x);
          });
          b.setAttribute("aria-pressed", String(x === who));
          tabs.appendChild(b);
        });
        box.appendChild(tabs);
      }
      if (!m.total) {
        box.appendChild(el("p", null, "學校尚未公布學費，公布後即可試算"));
        return;
      }
      var rows = costRows(who, m, it, rate),
        bar = el("div", "share"),
        list = el("div", "spend"),
        all = Math.round(m.total / 10000);
      bar.setAttribute("aria-hidden", "true");
      rows.forEach(function (x, n) {
        var seg = el("i", "c" + n);
        seg.style.flexGrow = x.n;
        bar.appendChild(seg);
      });
      function line(name, value, cls, n) {
        var d = el("div", "line" + (cls ? " " + cls : "")),
          a = el("span", null, name);
        if (n !== undefined) a.classList.add("dot", "c" + n);
        d.appendChild(a);
        d.appendChild(el("b", null, value));
        list.appendChild(d);
      }
      rows.forEach(function (x, n) {
        line(x.name, tens(x.n), "", n);
      });
      line("一年合計", tens(all), "total");
      if (m.gap !== null) {
        var w = window.ShibaTools.inWan(m.total, m.gap + (m.saved || 0), award(m), funds()),
          gap1 = shortOf({ gap: m.gap });
        if (award(m)) line("學校獎學金", "−" + tens(w.award));
        var later1 = Math.round((m.saved || 0) / 10000);
        line("你的資金", "−" + tens(w.have));
        if (later1) line("開學前會存", "−" + tens(later1));
        if (!who.language_class)
          line(
            gap1 ? "還差" : "剩下",
            tens(gap1 || Math.abs(Math.round(m.gap / 10000))),
            gap1 ? "total need" : "total ok"
          );
      }
      box.appendChild(bar);
      box.appendChild(list);
      if (broken("C")) again(box, "資金試算");
      else action(box, funds() === null ? ["試算資金缺口", openFunds] : null);
      if (who.language_class) box.appendChild(el("p", "note", "主課程費用未含必要的語言班，請在學程詳情加算"));
      if (who === target() && (mix().award || mix().loan))
        box.appendChild(el("p", "tip", "這裡是還沒算獎學金、減免和貸款的缺口。你選的那條路，看「下一步」卡片"));
      if (admitted(who) && who.visa_funds) {
        var v = who.visa_funds,
          p = el(
            "p",
            "tip",
            "申請簽證前，帳戶要有約 " +
              wan(v.total_gbp * rate) +
              "，並連續存放 " +
              v.hold_days +
              " 天。這是存款，不是額外花費；台灣學生通常不用附證明。"
          );
        p.appendChild(link("官方說明", v.source_url));
        box.appendChild(p);
      }
      var foot = el(
        "p",
        "fine left",
        "估算值，以 1 英鎊 " + rate + " 元計算" + (insured(who) || m.told ? "" : "，不含學校可能要求的保險") + "。"
      );
      if (!(who.offer && who.offer.tuition_gbp !== undefined) && /^https?:/.test(it.tuition.source_url || ""))
        foot.appendChild(link("學費官網", it.tuition.source_url));
      box.appendChild(foot);
    });
  }
  function openLetter(c, fromList) {
    var m = money(c),
      t = window.ShibaTools.letter(c, { intake: app.result.r.intake, insuranceKnown: m.sure || m.told });
    openSheet("pigeon", "詢問" + c.school_name_zh, function (box) {
      backTo(box, c.school_name_zh, function () {
        openSchool(c, fromList);
      });
      box.appendChild(facts(t.questions));
      var a = el("textarea", "letter");
      a.readOnly = true;
      a.rows = 12;
      a.lang = "en";
      a.value = "Subject: " + t.subject + "\n\n" + t.body;
      a.setAttribute("aria-label", "英文信範本");
      box.appendChild(a);
      var g = el("div", "go"),
        b = button("btn", "複製信件", async function () {
          try {
            await navigator.clipboard.writeText(a.value);
          } catch (e) {
            a.select();
            document.execCommand("copy");
          }
          b.textContent = "已複製";
          setTimeout(function () {
            b.textContent = "複製信件";
          }, 2000);
        });
      g.appendChild(b);
      box.appendChild(g);
      var p = el("p", "tip", "寄出前請補上英文姓名。收到回覆後可直接上傳，費用會自動更新。");
      if (/^https:\/\//.test(c.url || "")) p.appendChild(link("課程官方網頁", c.url));
      box.appendChild(p);
    });
  }
  function schoolRow(list) {
    var row = el("div", "msg wide schools step-in");
    list.forEach(function (y) {
      row.appendChild(schoolButton(y));
    });
    if (list.length) put(row);
  }
  return { grantLine, openLetter, openMoney, openSchool, openSchools, schoolButton, schoolRow };
}
