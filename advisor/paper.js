import { button, day, el, facts, month, nt, today, wan } from "./base.js";
import {
  admitted,
  awardOf,
  chosen,
  funds,
  insured,
  money,
  moneyOf,
  need,
  planFor,
  sourcesOf,
  target,
  title,
  withoutAward,
} from "./budget.js";
import { INTAKES } from "./config.js";
import { loanOf, stepList } from "./plan-data.js";
import { closeSheet } from "./sheet.js";
import { scene, showPet } from "./stage.js";
import { app } from "./state.js";
import { mix } from "./storage.js";

export function createPaper({ showResult }) {
  // ---------- 整理成一頁 ----------
  /** 自己的資金計畫：要多少、錢從哪裡來、下一步、什麼時候付。內容跟著目前選的路。 */
  async function openPaper() {
    var c = target();
    if (!c) return;
    var r = app.result.r,
      have = funds(),
      m = mix(),
      x = money(c),
      f = r.funds || {};
    if (admitted(c)) delete m.intake;
    if (m.loan) await loanOf(m.loan);
    closeSheet(true);
    showPet("shiba", "idle");
    var p = planFor(c, have || 0, m),
      src = sourcesOf(c, m, p),
      short = have === null ? 0 : src.short,
      hope = awardOf(c, m);
    var name = c.school_name_zh,
      intake = m.intake || r.intake || INTAKES[0][1],
      lead =
        "一年總共要準備約 " +
        src.total +
        " 萬" +
        (have === null ? "" : "，" + need(c, m, src) + withoutAward(c, m));
    var l = m.loan ? app.loans[m.loan] : null,
      sch = x.school,
      up = sch
        ? ((sch.status === "ok" ? sch.scenarios : (sch.reference || {}).scenarios) || []).find(function (y) {
            return y.id === "fx_up_10";
          })
        : null,
      more = up && moneyOf(c).gap !== null ? up.gap_twd - moneyOf(c).gap : 0; // 兩個都用松鼠算的（都沒算開學前會存的錢），相減才是匯率的影響
    scene(
      function (box) {
        var bar = el("div", "go no-print"),
          share = navigator.share && matchMedia("(pointer: coarse)").matches;
        if (share)
          bar.appendChild(
            button("btn", "分享", function () {
              navigator
                .share({
                  title: "英國碩士資金計畫",
                  text:
                    name +
                    " " +
                    title(c.program_name_zh) +
                    "\n" +
                    lead +
                    (m.loan ? "\n其中貸款 " + m.loan + " 萬" : "") +
                    "\n" +
                    day(today()) +
                    " 估算，由 AI 輔助產生，僅供參考。",
                })
                .catch(function () {});
            })
          );
        bar.appendChild(
          button(share ? "plain" : "btn", "列印或另存 PDF", function () {
            window.print();
          })
        );
        bar.appendChild(button("plain", "返回結果", showResult));
        box.appendChild(bar);
        var a = el("article", "paper");
        box.appendChild(a);
        a.appendChild(el("h1", null, "去" + name + "讀碩士的資金計畫"));
        a.appendChild(
          el(
            "p",
            "tip",
            title(c.program_name_zh) +
              "，" +
              month(intake) +
              "入學，就讀 " +
              c.duration_months +
              " 個月" +
              (admitted(c) ? "，已錄取" : "，尚未申請")
          )
        );
        a.appendChild(el("p", "big-line", lead));
        if (have !== null) {
          a.appendChild(el("h2", null, "錢從哪裡來"));
          table([
            [
              "自己",
              src.self +
                " 萬" +
                (f.saving_twd ? "（含開學前每月存 " + Math.round(f.saving_twd / 1000) / 10 + " 萬）" : ""),
            ],
            src.support ? ["其他支援", src.support + " 萬"] : null,
            src.award
              ? [
                  hope ? (hope.auto ? "自動減免（學校確認後）" : "獎學金（如果申請到）") : "學校獎學金",
                  src.award + " 萬",
                ]
              : null,
            m.loan ? ["留學貸款（試算）", m.loan + " 萬"] : null,
            short ? ["還差", short + " 萬"] : null,
          ]);
        }
        a.appendChild(el("h2", null, "下一步"));
        a.appendChild(stepList(c, false));
        a.appendChild(el("h2", null, "什麼時候要付"));
        var label2 = {
          deposit: "訂金",
          visa: "簽證與英國健保",
          travel: "機票等",
          tuition:
            "學費" +
            (p.pays[0].kind === "deposit" ? "餘額" : "") +
            (src.award ? "（已扣" + (hope && hope.auto ? "減免" : "獎學金") + " " + src.award + " 萬）" : ""),
        };
        table(
          p.pays
            .filter(function (y) {
              return y.kind !== "living";
            })
            .map(function (y) {
              return [day(y.ym) + "　" + label2[y.kind], wan(y.amount)];
            })
            .concat([
              [day(intake) + " 起　生活費，每月", wan(p.monthly)],
              ["隨時　備用金", wan(p.reserve)],
            ])
        );
        if (l) {
          a.appendChild(el("h2", null, "貸款怎麼還"));
          a.appendChild(
            el(
              "p",
              null,
              (l.grace_months
                ? "前 3 年" +
                  (l.student_grace_monthly ? "每月付利息 " + nt(l.student_grace_monthly) : "不用還") +
                  "，之後"
                : "") +
                "每月還 " +
                nt(l.monthly) +
                "，分 " +
                l.amortize_months / 12 +
                " 年。依教育部留學貸款試算，能否核貸由銀行決定"
            )
          );
        }
        a.appendChild(el("h2", null, "申請前先確認"));
        a.append(window.Departure.planner(intake, c.visa_funds || {}, null, m, true), window.Departure.bank());
        a.appendChild(
          facts([
            m.loan || short
              ? "教育部留學貸款的條件：家庭年收入 200 萬以下（本人與兄弟姊妹共兩人以上同時出國留學可免此限制），並有一位保證人（不能是配偶）"
              : null,
            more > 0 ? "英鎊漲 10% 會多 " + wan(more) + "，要另外準備" : null,
            c.visa_funds
              ? "簽證規定帳戶要有一年學費加最多 9 個月生活費，約 " +
                wan(c.visa_funds.total_gbp * c.budget.fx_rate) +
                "（還沒扣減免和已付的訂金），連續放 " +
                c.visa_funds.hold_days +
                " 天，結算日須在送件前 31 天內"
              : null,
          ])
        );
        var others = chosen()
          .filter(function (y) {
            return y !== c && money(y).total && !y.language_class;
          })
          .slice(0, 2);
        if (others.length && !admitted(c))
          a.appendChild(
            el(
              "p",
              "tip",
              "其他考慮中的學校：" +
                others
                  .map(function (y) {
                    return y.school_name_zh + "約 " + wan(money(y).total);
                  })
                  .join("、")
            )
          );
        a.appendChild(
          el(
            "p",
            "tip",
            "生活費採英國簽證最低標準，實際可能更高" +
              (insured(c) || x.told ? "" : "；學校可能要求的保險未計入") +
              (intake !== "2027-09" ? "；以 2027 年學費估算" : "") +
              "。匯款前請核對學校官網公布的帳戶，留意假學校與假房東"
          )
        );
        a.appendChild(
          el(
            "p",
            "tip",
            "學費依 " +
              (c.offer && c.offer.tuition_gbp !== undefined
                ? "學校來信"
                : c.school_name + " 官網（" + day(c.cost.items.tuition.updated_at) + "）") +
              "，生活費與簽證依 gov.uk（" +
              day(c.cost.items.living.updated_at) +
              "），1 英鎊＝" +
              c.budget.fx_rate +
              " 元。" +
              day(today()) +
              " 由留學柴務長試算，AI 輔助產生，僅供參考，決定前請向學校與銀行確認"
          )
        );
        function table(list) {
          var t = el("table", "sum"),
            bd = el("tbody");
          list.filter(Boolean).forEach(function (y) {
            var tr = el("tr"),
              th = el("th", null, y[0]);
            th.scope = "row";
            tr.appendChild(th);
            tr.appendChild(el("td", null, y[1]));
            bd.appendChild(tr);
          });
          t.appendChild(bd);
          a.appendChild(t);
        }
      },
      { wide: true }
    );
  }
  return { openPaper };
}
