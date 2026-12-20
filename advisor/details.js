import { post } from "./api.js";
import { button, day, el, facts, link, more, nt, slider, tens, wan } from "./base.js";
import { admitted, allDates, broken, chosen, fits, insured, money, plainly } from "./budget.js";
import { backTo, closeSheet, openSheet } from "./sheet.js";
import { app } from "./state.js";
import { openDates } from "./timeline.js";

export function createDetails({ again, forget, grantLine, openLetter, openPrivacy, schoolButton, turn }) {
  /** 缺口的下一步，三條路各講一句。借款金額由學生自己選，不從缺口帶入（組內規則）。 */
  function openHelp() {
    var r = app.result.r;
    openSheet("squirrel", "補足資金缺口", function (box) {
      var out = el("div"),
        no = 0,
        timer = null,
        amount = 50;
      out.setAttribute("aria-live", "polite");
      box.appendChild(el("h3", null, "留學貸款"));
      box.appendChild(
        slider("借款金額", 10, 120, 10, amount, tens, function (n) {
          amount = n;
          clearTimeout(timer);
          timer = setTimeout(load, 90);
        }).node
      );
      box.appendChild(out);
      load();
      async function load() {
        var mine = ++no,
          x = null;
        try {
          x = await post("/api/loan", { plan_id: app.planId, amount: amount * 10000 });
        } catch (err) {
          /* 下面會顯示 */
        }
        if (mine !== no) return;
        out.textContent = "";
        var gov =
            x &&
            x.options.find(function (o) {
              return o.id === "MOE-STUDY-ABROAD";
            }),
          bank =
            x &&
            x.options.find(function (o) {
              return o.id !== "MOE-STUDY-ABROAD";
            }),
          l = gov || bank;
        if (!l) {
          out.appendChild(el("p", "tip", "暫時無法試算，請再調整一次"));
          return;
        }
        out.appendChild(el("p", "big-gap", "每月還 " + nt(l.monthly)));
        out.appendChild(
          el(
            "p",
            "tip",
            gov
              ? "教育部留學貸款，分 9 年還。前 3 年" +
                  (gov.student_grace_monthly ? "只付利息，每月 " + nt(gov.student_grace_monthly) : "不用還")
              : "一般信用貸款，需有穩定收入或保證人，實際利率通常更高"
          )
        );
      }
      box.appendChild(
        el(
          "p",
          "tip",
          "家庭年收入 200 萬以下（本人與兄弟姊妹共兩人以上同時出國留學可免此限制）可申請，要有一位保證人（不能是配偶），能否核貸由銀行決定"
        )
      );
      if (!r.income_known)
        box.appendChild(
          button("plain", "看看利息補助", function () {
            closeSheet(true);
            app.reopen = openHelp;
            turn({ type: "loan_questions" });
          })
        );
      var can = {};
      (r.candidates || []).forEach(function (c) {
        (c.scholarships || []).forEach(function (x) {
          if (x.verdict !== "not_eligible") can[x.id] = x;
        });
      });
      var ids = Object.keys(can)
        .map(function (k) {
          return can[k];
        })
        .sort(function (a, b) {
          return (b.auto ? 1 : 0) - (a.auto ? 1 : 0);
        });
      if (ids.length) {
        box.appendChild(el("h3", null, "獎學金"));
        box.appendChild(facts(ids.slice(0, 3).map(grantLine)));
      }
      var cheap = fits(r)
        .filter(function (c) {
          return money(c).total && !c.language_class && !admitted(c);
        })
        .sort(function (a, b) {
          return money(a).total - money(b).total;
        })[0];
      if (cheap) {
        box.appendChild(el("h3", null, "費用最低的學校"));
        box.appendChild(schoolButton(cheap, true));
      }
    });
  }

  /** 第一層只講怎麼付；銀行、換匯、保險的比較錄取後才用得到，放在下一頁。 */
  function openPay() {
    var r = app.result.r,
      p = r.products,
      who = chosen()[0],
      o = (who && who.offer) || {},
      rate = who && who.budget && who.budget.fx_rate,
      living = who && who.cost.items.living.monthly;
    openSheet("pigeon", "付款方式", function (box) {
      if (o.deposit_gbp) {
        box.appendChild(el("h3", null, "訂金"));
        box.appendChild(
          el(
            "p",
            null,
            "£" +
              o.deposit_gbp.toLocaleString("en-GB") +
              (o.deposit_deadline ? "，" + day(o.deposit_deadline) + " 前付給學校" : "") +
              "，之後會從學費扣掉。"
          )
        );
      }
      box.appendChild(el("h3", null, "學費"));
      box.appendChild(
        el(
          "p",
          null,
          "錄取後，依學校寄來的繳費通知匯款。一次匯超過 50 萬元，銀行會請你填一張申報書，照實填寫即可，不要為了避開而拆開匯。"
        )
      );
      box.appendChild(el("h3", null, "生活費"));
      box.appendChild(
        el(
          "p",
          null,
          (living && rate ? "每月約 " + wan(living * rate) + "。" : "") +
            "刷台灣信用卡，多數會加收 1.5% 手續費；學生卡每家額度最多 2 萬元，通常不夠用。"
        )
      );
      box.appendChild(el("p", "note", "匯款前，先確認帳戶是學校官網公布的"));
      if (broken("D")) again(box, "銀行比較");
      else if (p) box.appendChild(button("pick", "比較銀行、換匯與保險", openCompare, "錄取後再看也來得及"));
    });
  }
  function openCompare() {
    var r = app.result.r,
      p = r.products,
      who = chosen()[0],
      s =
        (p.schools || []).find(function (x) {
          return who && x.school_id === who.program_id;
        }) || p.schools[0];
    openSheet("pigeon", "銀行、換匯與保險", function (box) {
      backTo(box, "付款方式", openPay);
      var bank = (s.remittance.bank_side_fees || [])
          .filter(function (f) {
            return f.fee_twd != null;
          })
          .sort(function (a, b) {
            return a.fee_twd - b.fee_twd;
          }),
        line = function (list, name, value) {
          var d = el("div", "line");
          d.appendChild(el("span", null, name));
          d.appendChild(el("b", null, value));
          list.appendChild(d);
        };
      if (bank.length) {
        box.appendChild(el("h3", null, "匯款手續費"));
        var a = el("div", "spend");
        bank.forEach(function (f) {
          line(a, f.label.split("｜")[0], nt(f.fee_twd));
        });
        box.appendChild(a);
        box.appendChild(el("p", "tip", "不含各家匯率的差異"));
      }
      var fee = s.cards
        ? s.cards.cards
            .filter(function (c) {
              return c.year_fee_twd != null;
            })
            .sort(function (a, b) {
              return a.year_fee_twd - b.year_fee_twd;
            })
        : [];
      if (
        fee.length &&
        fee.every(function (f) {
          return f.year_fee_twd === fee[0].year_fee_twd;
        })
      ) {
        box.appendChild(el("h3", null, "刷卡手續費"));
        box.appendChild(
          el(
            "p",
            null,
            "我們查了 " +
              fee.length +
              " 張常見的卡，費率都一樣。生活費全部刷卡的話，一年約多付 " +
              nt(fee[0].year_fee_twd) +
              "。"
          )
        );
      } else if (fee.length) {
        box.appendChild(el("h3", null, "生活費全部刷卡，一年的手續費"));
        var b = el("div", "spend");
        fee.forEach(function (f) {
          line(b, f.label.split("｜").pop().replace(/（.*/, ""), nt(f.year_fee_twd));
        });
        box.appendChild(b);
      }
      if (s.fx_plan) {
        var f = s.fx_plan,
          more1 = f.split_three_twd.rising - f.lump_sum_twd;
        box.appendChild(el("h3", null, "英鎊要一次換，還是分次換"));
        box.appendChild(
          el(
            "p",
            null,
            "分三次換可以分散匯率風險，但不一定比較省。以一年生活費來說，期間英鎊漲或跌 10%，大約差 " +
              nt(more1) +
              "。"
          )
        );
      }
      box.appendChild(el("h3", null, "保險"));
      box.appendChild(
        facts([
          "英國健保：一定要付，已算在費用裡",
          "學校要求的保險：" +
            (insured(who)
              ? who.offer.insurance_gbp
                ? "已依來信算進費用"
                : "來信說明不用買"
              : "不一定有，錄取後問學校"),
          "自己加買的保險：可以不買，常見的是緊急送醫和財物遺失",
        ])
      );
      box.appendChild(el("p", "tip", "以上只列條件，不推薦任何一家，我們也沒有和銀行或保險公司合作"));
    });
  }

  // ---------- 注意事項、資料管理 ----------
  function openCare() {
    openSheet("turtle", "注意事項", function (box) {
      var seen = {},
        list = (app.result.review.disclosures || [])
          .concat(
            (app.result.r.reminders || []).filter(function (t) {
              return /付款工具/.test(t);
            })
          )
          .filter(function (t) {
            var k = t.replace(/[。；，、\s]/g, "").slice(0, 10);
            if (seen[k]) return false;
            seen[k] = 1;
            return true;
          });
      var top = [/假學校/, /AI 輔助/, /官方公告/],
        isTop = function (t) {
          return top.some(function (x) {
            return x.test(t);
          });
        },
        clean = function (t) {
          return plainly(t.replace(/。$/, ""));
        };
      box.appendChild(facts(list.filter(isTop).map(clean)));
      var rest = list
        .filter(function (t) {
          return !isTop(t);
        })
        .map(clean);
      if (rest.length) box.appendChild(more("其他說明", rest));
      var dates = allDates(chosen());
      if (dates.length)
        box.appendChild(
          button(
            "pick",
            "申請時程",
            function () {
              openDates(dates);
            },
            "截止日與期限，可加入行事曆"
          )
        );
      if (app.memo.length) {
        box.appendChild(el("h3", null, "小柴記得的事"));
        app.memo.forEach(function (t) {
          var d = el("div", "memo");
          d.appendChild(el("span", null, t));
          d.appendChild(
            button("plain", "刪掉", async function () {
              try {
                app.memo = (await post("/api/note", { plan_id: app.planId, drop: t })).notes;
                openCare();
              } catch (e) {
                /* 留著，下次再刪 */
              }
            })
          );
          box.appendChild(d);
        });
      }
      box.appendChild(el("h3", null, "資料管理"));
      box.appendChild(
        el(
          "p",
          "tip",
          app.saved ? "規劃已儲存在這台電腦，同一台電腦的使用者均可開啟" : "尚未儲存，資料將於 2 小時後刪除"
        )
      );
      var gone = el("div", "tools"),
        first = button("pick quiet-pick", "刪除我的資料", function () {
          first.remove();
          gone.appendChild(button("pick", "確認刪除", forget, "含先前儲存的規劃，並撤回同意"));
          gone.appendChild(button("pick quiet-pick", "取消", openCare));
        });
      gone.appendChild(first);
      box.appendChild(gone);
      box.appendChild(button("plain", "資料使用說明", openPrivacy));
    });
  }
  function openPeople() {
    openSheet("shiba", "官方諮詢管道", function (box) {
      var row = function (t, name, url) {
        var f = document.createDocumentFragment();
        f.appendChild(document.createTextNode(t + "："));
        f.appendChild(link(name, url));
        return f;
      };
      box.appendChild(
        facts([
          row("公費獎學金", "教育部留學獎學金網站", "https://www.scholarship.moe.gov.tw/scholarship/index/index"),
          row("學生簽證", "英國政府網站", "https://www.gov.uk/student-visa"),
          "留學貸款：承辦留學貸款的銀行",
          "學費、保險與申請條件：學校招生單位",
        ])
      );
      box.appendChild(window.Departure.bank());
      var c = chosen()[0];
      if (c)
        box.appendChild(
          button(
            "pick",
            "詢問" + c.school_name_zh,
            function () {
              openLetter(c);
            },
            "英文信範本"
          )
        );
    });
  }
  return { openCare, openHelp, openPay, openPeople };
}
