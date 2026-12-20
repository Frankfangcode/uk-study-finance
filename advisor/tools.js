/* 留學柴務長的小工具：寫信問學校、加進行事曆、每個月要存多少。都是固定規則，不經過 AI；瀏覽器和測試（Node）共用。 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ShibaTools = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /** 這一所還有哪些事沒查到，值得寫信問。insuranceKnown：學生已經填過保險。 */
  function asks(c, insuranceKnown) {
    var list = [],
      it = (c.cost && c.cost.items) || {};
    if (!insuranceKnown)
      list.push({
        id: "insurance",
        zh: "是否有指定保險與金額",
        en: "Are international students required to pay for any compulsory insurance (for example medical or travel insurance) in addition to the Immigration Health Surcharge? If so, how much is it for the whole course?",
      });
    if (!it.tuition || it.tuition.amount == null)
      list.push({
        id: "tuition",
        zh: "國際學生學費",
        en: "What is the tuition fee for international students on this course?",
      });
    if (!c.grade || c.grade.status !== "ok" || c.grade.in_range)
      list.push({
        id: "grade",
        zh: "你的學校適用的成績門檻",
        en: "What minimum average does a graduate of my university in Taiwan need for this course?",
      });
    if (
      !(c.timeline || []).some(function (t) {
        return t.date && /申請截止/.test(t.task) && !/獎學金/.test(t.task);
      })
    )
      list.push({
        id: "deadline",
        zh: "申請截止日",
        en: "What is the application deadline for international students?",
      });
    if (c.english && c.english.status === "pending" && /學程的語言要求待確認/.test(c.english.note || ""))
      list.push({
        id: "english",
        zh: "雅思總分與單科門檻",
        en: "What IELTS score (overall and in each component) is required?",
      });
    return list;
  }

  /** 英文信：只放查不到的問題。姓名留空格給學生自己填，不放任何財務資料。 */
  function letter(c, opts) {
    opts = opts || {};
    var list = asks(c, opts.insuranceKnown),
      year = String(opts.intake || c.intake || "").slice(0, 4);
    return {
      questions: list.map(function (q) {
        return q.zh;
      }),
      subject: "Enquiry about " + c.program_name + (year ? " (September " + year + " entry)" : ""),
      body: [
        "Dear Admissions Team,",
        "",
        "I am a student from Taiwan and I am interested in applying for the " +
          c.program_name +
          " at the " +
          c.school_name.replace(/^The /, "") +
          (year ? ", starting in September " + year : "") +
          ".",
        "",
        list.length === 1
          ? "Could you please help me with the following question?"
          : "Could you please help me with the following questions?",
        "",
      ]
        .concat(
          list.map(function (q, i) {
            return i + 1 + ". " + q.en;
          }),
          ["", "Thank you very much for your help.", "", "Kind regards,", "[Your name in English]"]
        )
        .join("\n"),
    };
  }

  /** 從今天到開學還有幾個完整的月（至少 1）。開學以入學月 1 日算。 */
  function monthsUntil(intake, today) {
    var m = String(intake || "").match(/^(\d{4})-(\d{2})/),
      t = String(today).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m || !t) return null;
    var n = (m[1] - t[1]) * 12 + (m[2] - t[2]) - (Number(t[3]) > 1 ? 1 : 0);
    return n >= 1 ? n : null;
  }
  /** 缺口平均到每個月要存多少；無條件進位到百元，存滿一定夠。 */
  function monthlySaving(gap, intake, today) {
    var n = monthsUntil(intake, today);
    if (!n || !(gap > 0)) return null;
    return { months: n, amount: Math.ceil(gap / n / 100) * 100 };
  }

  function esc(t) {
    return String(t)
      .replace(/\\/g, "\\\\")
      .replace(/([,;])/g, "\\$1")
      .replace(/\r?\n/g, "\\n");
  }
  /** 行事曆規定一行最多 75 個位元組，中文要折行，折在字和字中間。 */
  function fold(line) {
    var out = "",
      size = 0;
    Array.from(line).forEach(function (ch) {
      var code = ch.codePointAt(0),
        n = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
      if (size + n > 73) {
        out += "\r\n ";
        size = 1;
      }
      out += ch;
      size += n;
    });
    return out;
  }
  /** 日期 → .ics 檔（Apple、Google、Outlook 行事曆都能開）。只放有完整日期的；兩週前和三天前各提醒一次。 */
  function calendar(events, stamp) {
    var lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//uk-study-finance//advisor//ZH",
        "CALSCALE:GREGORIAN",
      ],
      seen = {};
    events.forEach(function (e) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date || "") || seen[e.date + e.text]) return;
      seen[e.date + e.text] = 1;
      var d = new Date(e.date + "T00:00:00Z"),
        next = new Date(d.getTime() + 86400000),
        key = 0;
      Array.from(e.date + e.text).forEach(function (ch) {
        key = (key * 31 + ch.codePointAt(0)) >>> 0;
      });
      lines.push(
        "BEGIN:VEVENT",
        "UID:" + e.date + "-" + key.toString(16) + "@uk-study-finance.local",
        "DTSTAMP:" + stamp,
        "DTSTART;VALUE=DATE:" + e.date.replace(/-/g, ""),
        "DTEND;VALUE=DATE:" + next.toISOString().slice(0, 10).replace(/-/g, ""),
        "SUMMARY:" + esc(e.text)
      );
      if (e.url) lines.push("DESCRIPTION:" + esc("日期以學校公告為準 " + e.url));
      ["-P14D", "-P3D"].forEach(function (t) {
        lines.push("BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + esc(e.text), "TRIGGER:" + t, "END:VALARM");
      });
      lines.push("END:VEVENT");
    });
    lines.push("END:VCALENDAR");
    return lines.map(fold).join("\r\n") + "\r\n";
  }

  /** 這台電腦記住過的編號（新的在最後）。舊版只存一個編號，一樣讀得懂；add 有值就加進去。 */
  function savedIds(raw, add) {
    var list = String(raw || "")
      .split(",")
      .filter(function (x) {
        return /^p-[0-9a-f]{32}$/.test(x);
      });
    if (add)
      list = list
        .filter(function (x) {
          return x !== add;
        })
        .concat([add]);
    return list;
  }

  /** 改條件前後，哪幾所的「還差多少」變了（差 5 千以上才算）。before、after：{ 編號: 缺口 } */
  function changed(before, after) {
    return Object.keys(after).filter(function (id) {
      return before[id] !== undefined && Math.abs(after[id] - before[id]) >= 5000;
    });
  }

  function w(n) {
    return Math.round(n / 10000);
  }
  /** 獎學金的萬元數：總費用取整減掉「扣完獎學金」取整。全站都用這個，同一筆不會有的寫 21 萬、有的寫 22 萬。 */
  function awardWan(total, award) {
    return award > 0 ? w(total) - w(total - award) : 0;
  }
  /** 總費用 − 獎學金 − 可動用資金 ＝ 缺口，單位萬，按計算機一定對。 */
  function inWan(total, gap, award, have) {
    if (!(award > 0)) return { total: w(total), award: 0, have: w(total) - w(gap), gap: w(gap) };
    return { total: w(total), award: awardWan(total, award), have: w(have), gap: w(total - award) - w(have) };
  }

  function addMonths(ym, n) {
    var y = Number(ym.slice(0, 4)),
      m = Number(ym.slice(5, 7)) - 1 + n;
    return y + Math.floor(m / 12) + "-" + String((((m % 12) + 12) % 12) + 1).padStart(2, "0");
  }
  /**
   * 錢能撐到什麼時候。把一年總費用排進月份，從手上的錢一筆一筆扣，看扣到哪裡不夠。
   * c：{ total, tuition, award, deposit, deposit_ym, visa, living, months, intake }，金額是台幣；have、loan、save 也是台幣（save＝開學前每個月存的）。
   * tuition_parts：[{ ym, pct }]，學校公布今年的分期才有；沒有就當作開學當月一次付清（最保守）。
   * 時間是假設：簽證在開學前 2 個月、機票前 1 個月、貸款在開學當月入帳。
   * 預備金是總費用裡多留的 5%，排在最後，不算進每月支出；各筆相加一定等於 總費用 − 獎學金。
   */
  function runway(c, have, loan, save, now) {
    var net = c.total - (c.award || 0),
      reserve = Math.round(c.total - c.total / 1.05),
      deposit = c.deposit && c.deposit_ym && c.deposit_ym >= now && c.deposit_ym < c.intake ? c.deposit : 0;
    var visaAt = c.visa_ym || addMonths(c.intake, -2),
      flyAt = addMonths(c.intake, -1),
      monthly = Math.round(c.living / c.months),
      fly = net - reserve - (c.tuition - (c.award || 0)) - c.visa - monthly * c.months,
      pays = [];
    if (deposit) pays.push({ ym: c.deposit_ym, kind: "deposit", amount: deposit });
    pays.push(
      { ym: visaAt < now ? now : visaAt, kind: "visa", amount: c.visa },
      { ym: flyAt < now ? now : flyAt, kind: "travel", amount: fly }
    );
    var owe = c.tuition - (c.award || 0) - deposit,
      left = owe,
      parts = c.tuition_parts && c.tuition_parts.length ? c.tuition_parts : [{ ym: c.intake, pct: 100 }];
    parts.forEach(function (x, i) {
      var a = i === parts.length - 1 ? left : Math.round((owe * x.pct) / 100);
      left -= a;
      pays.push({ ym: x.ym < c.intake ? c.intake : x.ym, kind: "tuition", amount: a });
    }); // 最後一期拿剩下的，加起來一定等於學費
    for (var n = 0; n < c.months; n++) pays.push({ ym: addMonths(c.intake, n), kind: "living", amount: monthly });
    pays.sort(function (a, b) {
      return a.ym.localeCompare(b.ym) || (a.kind === "living" ? 1 : 0) - (b.kind === "living" ? 1 : 0);
    }); // 同一個月先付學費再付生活費：排序是穩定的，學費先放進去
    var saving = Math.max(0, monthsUntil(c.intake, now + "-01") || 0),
      inflow = have + loan + save * saving,
      spent = 0,
      stop = null,
      paid = 0;
    pays.forEach(function (p) {
      spent += p.amount;
      p.ok = !stop && spent <= inflow;
      if (p.ok) {
        if (p.kind === "living") paid += 1;
      } else if (!stop) stop = p;
    });
    var need = pays
      .filter(function (p) {
        return p.kind !== "living" && p.ym <= c.intake;
      })
      .reduce(function (s, p) {
        return s + p.amount;
      }, 0);
    return {
      pays: pays,
      before: need,
      reserve: reserve,
      monthly: monthly,
      saving_months: saving,
      inflow: inflow,
      net: net,
      gap: net - inflow,
      start_gap: Math.max(0, need - inflow),
      state: !stop ? (inflow + 5000 >= net ? "done" : "thin") : stop.kind === "living" ? "study" : "before", // before＝開學前就不夠；study＝讀到一半；thin＝到畢業但沒有備用金
      paid: paid,
      until: paid ? addMonths(c.intake, paid - 1) : null,
      end: addMonths(c.intake, c.months - 1),
    };
  }

  // ---------- 少付、不白付：獎學金、訂金、分期 ----------
  function md(t) {
    return Number(t.slice(5, 7)) + "/" + Number(t.slice(8, 10));
  }
  function ymd(t) {
    return t.slice(0, 4) + "/" + md(t);
  }
  function gbp(n) {
    return Number(n).toLocaleString("en-GB") + " 英鎊";
  }
  /**
   * 現在還拿得到的學費減免：今年度的規定、台灣學生沒有被排除、還沒截止、金額明確。
   * 學校寫明可以一起拿的合成一組（例如自動減免＋要申請的），不能一起拿的分開，只會選一組。分級的獎學金（3 千到 1 萬 6 千）用最低的算。
   * 回傳 [{ id（用 + 串起來）, gbp, max, auto, parts, closes, result_by, later… }]，金額大的在前。學校已在錄取信寫明獎學金時回空的：那筆已經算進總額。
   */
  function openAwards(c, today) {
    if (c.offer && c.offer.scholarship_gbp) return [];
    var list = (c.scholarships || [])
      .filter(function (s) {
        return (
          s.verdict !== "not_eligible" &&
          !s.last_year &&
          s.school &&
          s.amount &&
          s.amount.currency === "GBP" &&
          s.amount.amount > 0 &&
          !(s.trigger && s.trigger.by < today) &&
          !(s.auto && s.unsure)
        );
      })
      .map(function (s) {
        var rounds = (s.rounds || []).filter(function (x) {
            return x.closes && x.closes >= today;
          }),
          next = rounds[0] || (s.deadline && s.deadline >= today ? { closes: s.deadline } : {});
        return {
          id: s.id,
          name: s.name,
          gbp: s.amount.amount,
          max: s.amount.max || s.amount.amount,
          auto: !!s.auto,
          places: s.places || null,
          needs_offer: s.needs_offer !== false,
          closes: next.closes || null,
          result_by: next.result_by || null,
          later: rounds.slice(1).map(function (x) {
            return x.closes;
          }),
          rounds: rounds,
          trigger: s.trigger || null,
          mates: s.stack_with || [],
          need: s.need_zh || "",
          source_url: s.source_url,
          open: !!s.auto || !!next.closes || !(s.rounds || []).length,
        };
      })
      .filter(function (a) {
        return a.open;
      })
      .sort(function (a, b) {
        return b.max - a.max;
      });
    var both = function (set, a) {
        return set.every(function (b) {
          return a.mates.indexOf(b.id) !== -1 || b.mates.indexOf(a.id) !== -1;
        });
      },
      cap = (c.cost && c.cost.items && c.cost.items.tuition.amount) || Infinity;
    function group(first) {
      var parts = first.slice();
      list.forEach(function (a) {
        if (a.auto && parts.indexOf(a) === -1 && both(parts, a)) parts.push(a);
      });
      var main = parts[0],
        sum = function (k) {
          return Math.min(
            cap,
            parts.reduce(function (n, a) {
              return n + a[k];
            }, 0)
          );
        };
      return {
        id: parts
          .map(function (a) {
            return a.id;
          })
          .join("+"),
        name: main.name,
        gbp: sum("gbp"),
        max: sum("max"),
        auto: main.auto,
        main: { gbp: main.gbp, max: main.max },
        parts: parts,
        need: main.need,
        places: main.places,
        needs_offer: main.needs_offer,
        closes: main.auto ? null : main.closes,
        result_by: main.auto ? null : main.result_by,
        later: main.later,
        rounds: main.rounds,
        source_url: main.source_url,
      };
    }
    var auto = list.some(function (a) {
        return a.auto;
      })
        ? group([
            list.filter(function (a) {
              return a.auto;
            })[0],
          ])
        : null,
      out = list
        .filter(function (a) {
          return !a.auto;
        })
        .map(function (a) {
          return group([a]);
        })
        .filter(function (g) {
          return !auto || g.gbp > auto.gbp;
        });
    if (auto) out.push(auto);
    return out.sort(function (a, b) {
      return b.gbp - a.gbp;
    });
  }
  /** 可能有、但看不出這位學生符不符合的自動減免（例如要 2:1，學校沒公布台灣的換算）：不算進錢裡，但一定要說出來讓他去問。 */
  function maybeAwards(c, today) {
    if (c.offer && c.offer.scholarship_gbp) return [];
    return (c.scholarships || [])
      .filter(function (s) {
        return (
          s.auto &&
          s.unsure &&
          s.school &&
          !s.last_year &&
          s.verdict !== "not_eligible" &&
          s.amount &&
          s.amount.currency === "GBP" &&
          s.amount.amount > 0 &&
          !(s.trigger && s.trigger.by < today)
        );
      })
      .map(function (s) {
        return {
          id: s.id,
          gbp: s.amount.amount,
          max: s.amount.max || s.amount.amount,
          need:
            (s.need_zh || "成績要達 " + (s.min_class || "2:1") + " 等級") +
            "，" +
            (typeof s.unsure === "string" ? s.unsure : "還看不出你符不符合"),
          alone: !(s.stack_with || []).length,
          source_url: s.source_url,
        };
      })
      .sort(function (a, b) {
        return b.gbp - a.gbp;
      });
  }
  /** 這筆減免讓總額少幾萬。用總額相減，和比例圖的數字一樣。 */
  function savesWan(c, amount) {
    var all = c.budget.estimate_twd,
      off = amount * c.budget.fx_rate;
    return all ? w(all) - w(all - off) : w(off);
  }
  /** 給人看的選擇：已經包含在別組裡的不另外列（里茲的自動減免可以和要申請的一起拿，就不說成二選一）。 */
  function awardChoices(c, today) {
    var all = openAwards(c, today);
    return all.filter(function (a) {
      return !all.some(function (b) {
        return (
          b !== a &&
          b.parts.length > a.parts.length &&
          a.parts.every(function (x) {
            return b.parts.some(function (y) {
              return y.id === x.id;
            });
          })
        );
      });
    });
  }
  function range(a) {
    return a.max > a.gbp ? Number(a.gbp).toLocaleString("en-GB") + "～" + gbp(a.max) : gbp(a.gbp);
  }
  /** 訂金：學校來信寫的優先；不然用官網今年度的規定，照「現在拿到錄取」算到期日。due 是 null 代表期限寫在錄取信。 */
  function depositOf(c, today) {
    var o = c.offer || {},
      d = (c.pay_rules || {}).deposit,
      page = c.cost && c.cost.items && c.cost.items.deposit;
    if (o.deposit_gbp)
      return {
        gbp: o.deposit_gbp,
        due: o.deposit_deadline || null,
        late: !!(o.deposit_deadline && o.deposit_deadline < today),
        refund: d ? d.refund : null,
        refund_zh: d ? d.refund_zh : "",
        days: d ? d.cooling_off_days : null,
        own: true,
      };
    var amount = (page && page.amount) || (d && !d.last_year && d.required !== "no" && d.amount_gbp);
    if (!amount) return null;
    var rules = ((d && !d.last_year && d.due_rules) || []).filter(function (x) {
        return x.due >= today;
      }),
      hit =
        rules.filter(function (x) {
          return (!x.offer_from || x.offer_from <= today) && (!x.offer_to || x.offer_to >= today);
        })[0] || rules[0];
    return {
      gbp: amount,
      due: hit ? hit.due : null,
      refund: d ? d.refund : null,
      refund_zh: d ? d.refund_zh : "",
      days: d ? d.cooling_off_days : null,
      source_url: d ? d.source_url : page.source_url,
    };
  }
  /** 排付款時間表要的數字（台幣）。伺服器和畫面都從這裡拿，兩邊才會一樣。o：{ total, award_gbp, fx, intake, today } */
  function planInput(c, o) {
    var it = c.cost.items,
      fx = o.fx || c.budget.fx_rate,
      year = (c.offer && c.offer.intake) || "2027-09",
      dep = o.intake === year ? depositOf(c, o.today) : null,
      ins = (c.pay_rules || {}).instalments,
      parts = null;
    if (
      ins &&
      ins.allowed === "yes" &&
      !ins.last_year &&
      (ins.plan || []).every(function (x) {
        return x.date && x.pct;
      }) &&
      o.intake === "2027-09"
    )
      parts = ins.plan.map(function (x) {
        return { ym: x.date.slice(0, 7), pct: x.pct };
      });
    return {
      visa_ym: o.visaDate ? o.visaDate.slice(0, 7) : null,
      total: o.total,
      award: Math.round(Math.min(o.award_gbp || 0, it.tuition.amount) * c.budget.fx_rate),
      tuition: Math.round(it.tuition.amount * fx),
      visa: Math.round(((it.visa_fee.amount || 0) + (it.health_surcharge.amount || 0)) * fx),
      living: Math.round(it.living.amount * fx),
      months: it.living.months,
      intake: o.intake,
      deposit: dep && dep.due ? Math.round(dep.gbp * fx) : 0,
      deposit_ym: dep && dep.due ? dep.due.slice(0, 7) : "",
      tuition_parts: parts && parts.length ? parts : null,
    };
  }
  /**
   * 下一步，最多三件，照時間排。只放會影響錢的事，並說清楚為什麼是這個順序。
   * o：{ today, admitted, intake, short（還差幾萬）, route（選了哪條路：{ award: 編號或 "", loan: 萬, save: 假設每月存幾萬 }，還沒選就不給）, also（原本看的那所：{ name, closes }） }
   * 回傳 [{ key, date, after, label, title, why, url }]；date 是 null 而 after 是 true 代表錄取後才做，兩個都沒有代表現在就做。
   */
  function nextSteps(c, o) {
    var today = o.today,
      out = [],
      all = openAwards(c, today),
      route = o.route || null,
      mine =
        route && route.award
          ? all.filter(function (a) {
              return a.id === route.award;
            })[0] || null
          : null,
      auto = mine && mine.auto ? mine : null;
    var award = auto
        ? null
        : mine ||
          all.filter(function (a) {
            return !a.auto;
          })[0] ||
          null,
      dep = depositOf(c, today),
      ins = (c.pay_rules || {}).instalments,
      fx = c.budget.fx_rate,
      name = c.school_name_zh;
    var vague =
      award || auto
        ? null
        : (c.scholarships || []).filter(function (s) {
            return (
              s.school &&
              !s.last_year &&
              !s.auto &&
              (s.max_pct || s.max_gbp) &&
              !s.amount &&
              s.verdict !== "not_eligible" &&
              s.deadline &&
              s.deadline >= today
            );
          })[0];
    var ask = auto || (mine && !mine.auto) ? null : maybeAwards(c, today)[0] || null;
    if (ask && all[0] && all[0].gbp >= ask.gbp) ask = null;
    if (ask && award && ask.alone && ask.gbp >= award.main.gbp) award = null; // 不能一起拿時，先問金額高又不用搶的那筆
    var extra = (mine || award || all[0] || { parts: [] }).parts.filter(function (a) {
      return a.trigger;
    })[0];
    if (o.intake && o.intake > "2027-09" && !o.admitted)
      return [
        {
          key: "save",
          date: null,
          title: route && route.save ? "先工作，每個月存 " + route.save + " 萬" : "先照計畫準備錢",
          why: "2028 年入學的學費、獎學金和期限都還沒公布，金額先用 2027 年的估",
        },
        {
          key: "apply",
          date: null,
          after: true,
          label: "開放申請後",
          title: "申請" + name + " 2028 年入學",
          why: "獎學金多半要先有錄取，早點送件比較有機會",
          url: c.deadline && c.deadline.source_url,
        },
      ];
    if (!o.admitted) {
      var due = c.deadline && c.deadline.date && c.deadline.date >= today ? c.deadline.date : null;
      out.push({
        key: "apply",
        date: null,
        title: "送出" + name + "的課程申請",
        why:
          (award && award.needs_offer
            ? "有錄取才能申請獎學金" +
              (award.closes ? "，這一輪 " + ymd(award.closes) + " 截止" : "，名額滿了就停")
            : due
              ? "申請到 " + ymd(due) + "，名額滿了可能提早關"
              : "學校沒公布截止日，多數課程額滿就關") +
          (o.also
            ? "。" +
              o.also.name +
              "也照原計畫申請" +
              (o.also.closes ? "，那邊的獎學金 " + ymd(o.also.closes) + " 截止" : "")
            : ""),
        url: c.deadline && c.deadline.source_url,
      });
    }
    var rules = dep && dep.due,
      late = award && award.later.length ? award.later[0] : null,
      lateResult = late
        ? (award.rounds || []).filter(function (r) {
            return r.closes === late;
          })[0]
        : null;
    if (award)
      out.push({
        key: "award",
        date: award.closes,
        after: !award.closes,
        title: "申請 " + range(award.main) + "獎學金",
        why:
          "申請到" +
          (award.main.max > award.main.gbp ? "至少" : "") +
          "可以少付 " +
          savesWan(c, award.main.gbp) +
          " 萬" +
          (award.places ? "，共 " + award.places + " 名" : "") +
          "，要競爭" +
          (award.need ? "，" + award.need : "") +
          (late
            ? "。趕不上還有 " +
              ymd(late) +
              " 那一輪" +
              (rules && lateResult && lateResult.result_by && lateResult.result_by > dep.due
                ? "，但結果比訂金晚，要先問學校能不能延"
                : "")
            : ""),
        url: award.source_url,
      });
    if (ask)
      out.push({
        key: "ask",
        date: null,
        after: true,
        label: "申請時",
        title: "問學校能不能拿 " + gbp(ask.gbp) + "自動減免",
        why:
          "台灣學生有這筆，不用另外申請，" +
          ask.need +
          "，所以先沒算進來" +
          (ask.alone ? "。不能和這所的其他獎學金一起拿" : ""),
        url: ask.source_url,
      });
    if (vague)
      out.push({
        key: "award",
        date: vague.deadline,
        title: vague.max_pct
          ? "申請最高減 " + vague.max_pct + "% 學費的獎學金"
          : "申請最高 " + gbp(vague.max_gbp) + "獎學金",
        why: "實際減多少學校沒寫，申請到才知道，所以沒有算進計畫",
        url: vague.source_url,
      });
    if (auto)
      out.push({
        key: "confirm",
        date: null,
        after: true,
        title: "請學校確認 " + gbp(auto.gbp) + "自動減免",
        why: "這條路靠這筆錢" + (auto.need ? "，條件是" + auto.need : "") + "。拿到書面確認再往下付",
        url: auto.source_url,
      });
    if (extra && extra.trigger.do === "accept")
      out.push({
        key: "accept",
        date: extra.trigger.by,
        title: "接受錄取",
        why:
          "這天以前接受，" +
          (extra.trigger.must ? "才有 " + gbp(extra.gbp) + "的自動減免" : "學費再少 " + gbp(extra.gbp)),
        url: extra.source_url,
      });
    // 付訂金之前要先等到什麼：這條路靠的每一筆錢都要有著落，才不會白付
    var early = extra && extra.trigger.do === "deposit" ? extra : null,
      when = early && (!dep || !dep.due || early.trigger.by < dep.due) ? early.trigger.by : dep ? dep.due : null,
      wait = [],
      clash = !!(award && when && award.result_by && award.result_by > when);
    if (award && award.result_by && !clash) wait.push("獎學金結果（" + ymd(award.result_by) + " 前公布）");
    if (auto) wait.push("減免的書面確認");
    if (route && route.loan) wait.push("銀行確認能貸 " + route.loan + " 萬");
    if (o.short > 0) wait.push(route ? "還差的 " + o.short + " 萬有著落" : "還差的錢有著落");
    if (dep || early) {
      var lost = !dep
        ? "金額和能不能退看錄取信"
        : dep.refund === "conditional"
          ? "有條件錄取時可以退，變成無條件後多半不能退"
          : dep.refund === "no"
            ? dep.days
              ? "付款超過 " + dep.days + " 天多半不能退"
              : "付了多半不能退"
            : "付之前先確認能不能退";
      var why =
        dep && dep.late
          ? "信上的期限已經過了。還沒付的話，先問學校能不能補"
          : (clash ? "會比獎學金結果早到期，先問學校能不能延。" : "") +
            (early && when === early.trigger.by
              ? "這天以前付，" +
                (early.trigger.must
                  ? "才有 " + gbp(early.gbp) + "的自動減免。"
                  : "學費再少 " + gbp(early.gbp) + "。")
              : "") +
            (wait.length ? "先等" + wait.join("、") + "再付，" : "確定要去再付，") +
            lost;
      out.push({
        key: "deposit",
        date: when,
        after: !when,
        title: dep && dep.late ? "確認訂金還能不能付" : "付 " + (dep ? gbp(dep.gbp) : "") + "訂金",
        why: why + (dep && dep.own ? "" : when ? "。日期以錄取信為準" : "。期限看錄取信"),
        url: dep ? dep.source_url : early.source_url,
      });
    } else if (route && route.loan)
      out.push({
        key: "loan",
        date: null,
        after: true,
        title: "問銀行能不能貸 " + route.loan + " 萬",
        why: "教育部留學貸款要家庭年收入 200 萬以下（本人與兄弟姊妹共兩人以上同時出國留學可免此限制），也要有一位保證人，由銀行決定",
      });
    if (out.length < 3 && ins && ins.allowed === "yes" && (ins.max_parts || (ins.plan || []).length > 1)) {
      var first = (ins.plan || [])[0],
        n = ins.max_parts || ins.plan.length;
      out.push({
        key: "parts",
        after: true,
        date: null,
        title: "問學校學費能不能分 " + n + " 期",
        why:
          (ins.last_year ? ins.entry_year + " 年入學的可以" : "官網寫可以") +
          "，" +
          (first
            ? "開學前能少準備約 " + w(c.cost.items.tuition.amount * fx * (1 - first.pct / 100)) + " 萬"
            : "開學前不用一次準備全部學費"),
        url: ins.source_url,
      });
    }
    var at = function (x) {
      return x.key === "apply"
        ? "0"
        : x.date ||
            (x.key === "award"
              ? "1"
              : x.key === "parts"
                ? "99"
                : x.key === "confirm"
                  ? "1"
                  : x.key === "ask"
                    ? "01"
                    : "9");
    };
    return out
      .sort(function (a, b) {
        return at(a).localeCompare(at(b));
      })
      .slice(0, 3);
  }

  // 輸入是台幣元，貸款和輸出是萬元。折抵用兩個顯示總額相減，避免四捨五入後對不起來。
  function shortOf(run) {
    return Math.max(0, Math.ceil((run.gap - 5000) / 10000));
  }
  function fundingSummary(run, funds) {
    var total = w(funds.total);
    return {
      self: w(funds.own + funds.saving * run.saving_months),
      support: w(funds.support),
      award: total - w(run.net),
      loan: funds.loanWan,
      short: shortOf(run),
      total: total,
    };
  }

  // 競爭獎學金落選時，僅保留原先組合中可單獨成立的自動減免。
  function retainedDiscount(choices, award) {
    var ids = award.parts.filter((x) => x.auto).map((x) => x.id);
    if (!ids.length) return null;
    return (
      choices.find((a) => a.auto && a.parts.length === ids.length && a.parts.every((x) => ids.includes(x.id))) ||
      null
    );
  }

  return {
    retainedDiscount: retainedDiscount,
    shortOf: shortOf,
    fundingSummary: fundingSummary,
    openAwards: openAwards,
    maybeAwards: maybeAwards,
    awardChoices: awardChoices,
    savesWan: savesWan,
    depositOf: depositOf,
    planInput: planInput,
    nextSteps: nextSteps,
    gbp: gbp,
    range: range,
    ymd: ymd,
    runway: runway,
    addMonths: addMonths,
    savedIds: savedIds,
    changed: changed,
    inWan: inWan,
    awardWan: awardWan,
    asks: asks,
    letter: letter,
    monthsUntil: monthsUntil,
    monthlySaving: monthlySaving,
    calendar: calendar,
  };
});
