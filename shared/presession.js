// 主課程與語言班分開列帳，避免把已含在學費內的訂金加兩次。
(function (root) {
  const catalog =
    typeof module === "object" && module.exports ? require("./presession-data.js") : root.PresessionData;
  function courses(school, intake) {
    return intake === "2027-09" ? catalog[school]?.courses || [] : [];
  }
  function weeklyCost(course, monthly) {
    return course?.online ? 0 : monthly != null ? Math.round((monthly * 1200) / 52) / 100 : null;
  }
  function estimate({ weeks, fee, weekly, application = 0, fx, total, gap }) {
    if (
      !Number.isInteger(weeks) ||
      weeks < 1 ||
      weeks > 52 ||
      ![fee, weekly, application].every((n) => Number.isFinite(n) && n >= 0)
    )
      return null;
    const living = Math.round(weeks * weekly * 100) / 100,
      gbp = living + fee + application;
    const extra = Number.isFinite(fx) && fx > 0 ? Math.round(gbp * fx) : null;
    return {
      living,
      gbp,
      extra,
      total: extra != null && Number.isFinite(total) ? total + extra : null,
      gap: extra != null && Number.isFinite(gap) ? Math.max(0, gap + extra) : null,
    };
  }
  function node(tag, text) {
    const n = document.createElement(tag);
    n.textContent = text || "";
    return n;
  }
  function panel(options) {
    const { school, intake, required, monthly } = options,
      info = catalog[school],
      list = courses(school, intake);
    const box = node("details");
    box.className = "departure";
    box.open = !!required;
    box.append(
      node("summary", "如果要先讀語言班，還要準備多少？"),
      node(
        "p",
        (list.length
          ? "2027 年部分班別，資格與日期請核對錄取信。" + (info.note || "")
          : "這個入學年度的班別與費用待確認，可依學校報價試算。") + "以下獨立加算，不會改動主課程或貸款方案。"
      )
    );
    const pick = node("select");
    pick.setAttribute("aria-label", "語言班班別");
    pick.add(new Option("請選班別或自行填寫", ""));
    list.forEach((c, i) =>
      pick.add(
        new Option(c.weeks + " 週" + (c.online ? "線上" : "實體") + " · £" + c.fee.toLocaleString("en-US"), i)
      )
    );
    if (list.length) box.append(pick);
    function field(name, step = "0.01") {
      const l = node("label", name),
        input = node("input");
      input.type = "number";
      input.min = 0;
      input.step = step;
      l.append(input);
      box.append(l);
      return input;
    }
    const weeks = field("週數", "1"),
      fee = field("學費（英鎊）"),
      weekly = field("每週額外住宿與生活費合計（英鎊）");
    const note = node("p"),
      out = node("output"),
      link = node("a", "查看學校語言班公告");
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    box.append(
      node(
        "p",
        "實體班先按每月生活費 × 12 ÷ 52 估算，線上班預設不增加英國生活費。請改成實際支出，只填主課程以外的部分。"
      ),
      note,
      out
    );
    if (info) box.append(link);
    const money = (n) => n.toLocaleString("zh-TW", { maximumFractionDigits: 2 });
    function update() {
      const c = list[pick.value],
        application = c?.application || 0;
      link.href = c?.url || info?.url || "";
      note.textContent =
        (c && (c.fee !== fee.valueAsNumber || c.weeks !== weeks.valueAsNumber)
          ? "自訂試算，申請費沿用所選班別。訂金請重新確認。"
          : c?.deposit
            ? "訂金 £" + money(c.deposit) + "，先從學費預留，請向校方確認抵扣方式。"
            : "訂金待確認，未另外加計。") +
        (application ? "另計申請費 £" + application + "。" : "其他可能收費待確認。");
      const x = estimate({
        ...options,
        weeks: weeks.valueAsNumber,
        fee: fee.valueAsNumber,
        weekly: weekly.valueAsNumber,
        application,
      });
      out.textContent = !x
        ? "請填 1 到 52 週的整數週數、學費和每週費用。"
        : "住宿生活費 £" +
          money(x.living) +
          "，語言班合計多 £" +
          money(x.gbp) +
          (x.extra == null ? "，匯率待確認" : "（約新台幣 " + money(x.extra) + " 元）") +
          (x.total == null
            ? "，主課程總額待確認"
            : "，含主課程估計共新台幣 " +
              money(x.total) +
              " 元" +
              (x.gap == null ? "" : "，尚缺 " + money(x.gap) + " 元")) +
          "。";
    }
    pick.onchange = () => {
      const c = list[pick.value];
      weeks.value = c?.weeks ?? "";
      fee.value = c?.fee ?? "";
      weekly.value = weeklyCost(c, monthly) ?? "";
      update();
    };
    for (const n of [weeks, fee, weekly])
      n.oninput = () => {
        update();
      };
    pick.onchange();
    return box;
  }
  const api = { courses, estimate, weeklyCost, panel };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Presession = api;
})(globalThis);
