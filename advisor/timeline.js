import { button, day, download, el } from "./base.js";
import { admitted, chosen } from "./budget.js";
import { openSheet } from "./sheet.js";

function todoLine(t) {
  var d = el("div", "todo");
  d.appendChild(el("b", null, t.date ? day(t.date) + (t.before ? " 前" : " 起") : "優先"));
  d.appendChild(el("span", null, t.text));
  return d;
}
function openDates(dates) {
  openSheet("turtle", "申請時程", function (box) {
    dates.forEach(function (t) {
      box.appendChild(todoLine(t));
    });
    var none = chosen().filter(function (c) {
      return (
        !admitted(c) &&
        !(c.timeline || []).some(function (t) {
          return t.date && !t.own && /申請截止/.test(t.task) && !t.scholarship;
        })
      );
    });
    if (none.length)
      box.appendChild(
        el(
          "p",
          "note",
          none
            .map(function (c) {
              return c.school_name_zh;
            })
            .join("、") + "未公布申請截止日，需向學校確認"
        )
      );
    var full = dates.filter(function (t) {
      return t.date.length === 10;
    });
    if (full.length)
      box.appendChild(
        button("pick", "加入行事曆", function () {
          download(
            "英國碩士申請時程.ics",
            "text/calendar",
            window.ShibaTools.calendar(
              full.map(function (t) {
                return { date: t.date, text: t.text, url: t.url };
              }),
              new Date().toISOString().replace(/[-:]|\.\d+/g, "")
            )
          );
          this.textContent = "已下載，開啟檔案即可加入";
        })
      );
    box.appendChild(el("p", "tip", "多數課程採滾動式審查，建議提早申請並預留簽證時間。日期以學校公告為準"));
  });
}

export { openDates };
