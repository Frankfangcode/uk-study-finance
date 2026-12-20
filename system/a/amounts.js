"use strict";

const DIGITS = { 零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
/** 「一百五十」「八十二」「六點五」這類國字數字。 */
function chineseNumbers(text) {
  const out = [],
    list = String(text).match(/[零〇一二兩三四五六七八九十百千]+(?:點[零〇一二三四五六七八九]+|半)?/g) || [];
  list.forEach(function (w) {
    const m = w.split("點"),
      half = /半$/.test(m[0]);
    let total = 0,
      n = 0,
      used = false;
    m[0]
      .replace("半", "")
      .split("")
      .forEach(function (c) {
        if (c === "千") {
          total += (n || 1) * 1000;
          n = 0;
          used = true;
        } else if (c === "百") {
          total += (n || 1) * 100;
          n = 0;
          used = true;
        } else if (c === "十") {
          total += (n || 1) * 10;
          n = 0;
          used = true;
        } else n = used || !n ? DIGITS[c] : n * 10 + DIGITS[c];
      });
    if (/百[一二三四五六七八九]$/.test(m[0])) n *= 10; // 一百五＝150
    let v = total + n;
    if (half) v += /百$/.test(m[0].replace("半", "")) ? 50 : 0.5;
    if (m[1])
      v += Number(
        "0." +
          m[1]
            .split("")
            .map(function (c) {
              return DIGITS[c];
            })
            .join("")
      );
    out.push(v);
  });
  return out;
}
/** 「1 萬 5」「一萬五」都是 1.5 萬。 */
function half(text) {
  return String(text)
    .replace(/(\d+)\s*萬\s*(\d)(?!\d)/g, "$1.$2 萬")
    .replace(/([一二兩三四五六七八九])萬([一二三四五六七八九])(?![十百千])/g, function (x, a, b) {
      return DIGITS[a] + "." + DIGITS[b] + " 萬";
    });
}
/** 「一下」「一定」「一共」不是數字。 */
function noIdioms(text) {
  return String(text).replace(
    /(?<![零〇一二兩三四五六七八九十百千\d])(?:一(?:下|些|直|起|定|樣|般|陣|切|共|次|點(?![零〇一二三四五六七八九\d]))|第一|萬一|唯一|統一|十分|千萬(?=別|不|要))/g,
    "＿"
  );
}
function saidNumbers(text) {
  text = half(noIdioms(text)).replace(/(\d+(?:\.\d+)?)\s*千/g, function (x, n) {
    return String(Math.round(Number(n) * 1000));
  });
  return (text.replace(/[,，](?=\d{3})/g, "").match(/\d+(?:\.\d+)?/g) || [])
    .map(Number)
    .concat(chineseNumbers(text));
}
// ---------- 聽懂金額：先認出每一筆，再排除不該算的 ----------
const CN = "零〇一二兩三四五六七八九十百千",
  NUM = "(?:\\d+(?:\\.\\d+)?|[" + CN + "]+(?:點[零〇一二三四五六七八九]+)?)";
const TOKEN = new RegExp(
  "(£\\s*)?(" +
    NUM +
    ")\\s*(億|千萬|百萬|萬|千)?(?:\\s*(" +
    NUM +
    ")(?:\\s*(千|百))?(?=[^\\d" +
    CN +
    "萬年月%]|$))?\\s*(英鎊|鎊|磅|GBP|美金|美元|歐元|日圓|人民幣)?",
  "gi"
);
/** 口語先整理：去逗號、「三四十萬」「3 到 5 千」這種約數和範圍都取小的。 */
function plainMoney(text) {
  let t = noIdioms(text)
    .replace(/[０-９]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 65248);
    })
    .replace(/(\d)[,，](?=\d{3}(?!\d))/g, "$1");
  t = t.replace(/([一二兩三四五六七八])、?([二兩三四五六七八九])(?=[十百千萬])/g, function (x, a, b) {
    return DIGITS[b] === DIGITS[a] + 1 ? a : x;
  });
  return t.replace(
    new RegExp("(" + NUM + ")\\s*(萬|千|百)?\\s*(?:到|至|~|～|-|—)\\s*(" + NUM + ")\\s*(千萬|百萬|萬|千)?", "g"),
    function (x, a, ua, b, ub) {
      return /^20[2-4]\d$/.test(a) || /^20[2-4]\d$/.test(b) ? x : a + (ua || ub || "");
    }
  );
}
function numberOf(w) {
  return /^\d/.test(w) ? Number(w) : chineseNumbers(w)[0];
}
/**
 * 一句話裡的每一筆錢，單位都是萬：[{ wan, month（每月的）, skip（為什麼不算）}]。
 * 不算的：年份月份和「一個、一筆」、外幣、「沒有 30 萬」「不是 30 萬」、「100 萬不給了」、欠別人的、一年存多少。
 */
function amounts(text) {
  const out = [];
  plainMoney(text)
    .split(/[，。；！？,;!?\n]|但是?|可是|不過|而且|然後|以及/)
    .forEach(function (part) {
      let m,
        last = 0;
      TOKEN.lastIndex = 0;
      while ((m = TOKEN.exec(part))) {
        const before = part.slice(last, m.index),
          after = part.slice(m.index + m[0].length),
          v = numberOf(m[2]);
        last = m.index + m[0].length;
        if (!isFinite(v)) continue;
        const unit = m[3],
          cash = unit || /^\s*(?:元|塊)/.test(after);
        let wan =
          unit === "億"
            ? v * 10000
            : unit === "千萬"
              ? v * 1000
              : unit === "百萬"
                ? v * 100
                : unit === "萬"
                  ? v
                  : unit === "千"
                    ? v / 10
                    : v >= 1000 || /千/.test(m[2]) || /^\s*(?:元|塊)/.test(after)
                      ? v / 10000
                      : v;
        if (m[4] !== undefined) {
          const t = numberOf(m[4]) * (m[5] === "千" ? 1000 : m[5] === "百" ? 100 : 1);
          if (unit === "萬") wan += t < 10 && !m[5] ? t / 10 : t / 10000;
          else {
            TOKEN.lastIndex = last =
              m.index + m[0].length - m[4].length - (m[5] || "").length - (m[6] || "").length;
          }
        } // 「一萬五」「1 萬 5 千」
        let skip = null;
        if (m[1] || m[6]) skip = "foreign";
        else if (
          !cash &&
          (/^\s*(?:年|月|日|號|歲|個|位|人|筆|份|間|所|分|%|％|成|次|點|度|週|天|級|學期|倍|\/)/.test(after) ||
            (v >= 2020 && v <= 2049))
        )
          skip = "unit";
        else if (/(?:沒有|沒|不是|不要|不用|別)[^，]{0,4}$/.test(before)) skip = "not";
        else if (/^[^，]{0,6}(?:不給|不出|不行|沒了|不能|反悔)/.test(after)) skip = "not";
        else if (
          /(?:欠|負債|借了|學貸|卡債|還要還)[^，]{0,8}$/.test(before) ||
          /^[^，]{0,4}(?:是欠|負債|要還)/.test(after)
        )
          skip = "debt";
        else if (/(?:賺|年薪|年收入?|月薪|薪水|收入)[^，]{0,6}$/.test(before)) skip = "income";
        else if (/(?:一年|每年|年存)[^，]{0,6}$/.test(before)) skip = "year";
        out.push({
          wan: (Math.round(wan * 1000) / 1000) * (/(?:爸媽|父母|兩個?人|他們)[^，]{0,4}各/.test(before) ? 2 : 1),
          month: /(?:每個?月|一個月|^個月|月存)[^，]{0,8}$/.test(before),
          goal: /(?:可以|會|能|打算|預計)[^，]{0,4}存到[^，]{0,4}$/.test(before),
          skip: skip,
        });
      }
    });
  const real = out.filter(function (x) {
    return !x.skip && !x.month;
  });
  if (real.length > 1)
    real.forEach(function (x) {
      if (x.goal) x.skip = "goal";
    }); // 「現在有 150 萬，可以存到 180 萬」算現在的
  if (/最多|頂多/.test(text) && /最少|至少/.test(text) && real.length === 2)
    (real[0].wan > real[1].wan ? real[0] : real[1]).skip = "range";
  return out;
}
/**
 * n 萬是不是他說過的：直接說過，或把他說的幾筆加起來（「爸爸一百、媽媽五十」＝150）。
 * 回傳 "said"、"sum" 或 null；null 就是 AI 編的，不用。外幣和年份不算說過。
 */
function moneySaid(n, text) {
  const near = function (a) {
      return Math.abs(a - n) < 0.051;
    },
    list = amounts(text)
      .filter(function (x) {
        return x.skip !== "foreign" && x.skip !== "unit" && x.wan > 0;
      })
      .map(function (x) {
        return x.wan;
      })
      .slice(0, 8);
  if (list.some(near)) return "said";
  return list
    .reduce(
      function (sums, v) {
        return sums.concat(
          sums.map(function (t) {
            return t + v;
          })
        );
      },
      [0]
    )
    .some(near)
    ? "sum"
    : null;
}
const NONE = /沒有?(?!\S{0,3}(?:想好|確定|問))|不用|跳過|不靠|靠自己|不出|不會出|不給|不支援/;
/** 一句話裡該算的金額加起來（萬）。month＝true 只看每月的。 */
function addUp(t, month) {
  const list = amounts(t).filter(function (x) {
    return !x.skip && !!x.month === !!month;
  });
  return list.length
    ? Math.round(
        list.reduce(function (a, x) {
          return a + x.wan;
        }, 0) * 1000
      ) / 1000
    : undefined;
}

/** 還沒問到錢就先說了的（「存款 60 萬，每月存 1 萬，沒有其他支援」）：只在這台伺服器上用規則聽，不送 AI，之後請他點頭才用。 */
function earlyMoney(text) {
  const out = {},
    part = function (re) {
      const p = String(text)
        .replace(/(\d)[,，](?=\d{3}(?!\d))/g, "$1")
        .split(/[，,。；;]/)
        .filter(function (x) {
          return re.test(x) && !/貸|借|欠|預算/.test(x);
        });
      return p.length ? p.join("，") : "";
    };
  const own = part(/存款|積蓄|存了|手上|定存|活存/),
    saving = part(/每個?月|一個月/),
    other = part(/支援|補助|贊助|家裡|家人|爸|媽|父母/),
    a = own ? addUp(own) : undefined,
    b = saving ? addUp(saving, true) : undefined,
    c = other ? addUp(other) : undefined;
  if (a !== undefined) out.own_wan = Math.round(a);
  else if (/沒有?(?:什麼|任何)?(?:存款|積蓄|錢)|沒存/.test(text)) out.own_wan = 0;
  if (b !== undefined) out.saving_wan = Math.floor(b * 10) / 10;
  else if (/沒有?收入|沒工作|沒在工作/.test(text)) out.saving_wan = 0;
  if (c !== undefined) out.support_wan = Math.round(c);
  else if (other && NONE.test(other)) out.support_wan = 0;
  return out;
}

module.exports = { NONE, addUp, amounts, earlyMoney, half, moneySaid, saidNumbers };
