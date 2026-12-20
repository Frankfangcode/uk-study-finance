/**
 * A｜帶隊找資金方案：小柴（模型）決定要試什麼，貓頭鷹、松鼠、信鴿（程式工具）去查、去算，烏龜（模型）挑毛病，最後提出 2～3 條路。
 * - 順序是「少付 → 不白付 → 付得出來 → 撐得住」：先看有沒有不用還的錢（獎學金），再看自己能補的，貸款放最後。
 * - 還沒拿到的獎學金一律是「如果申請到」，而且一定同時有一條「沒申請到」的路。
 * - 模型只決定「試什麼、選哪幾個、怎麼說、最怕哪個假設錯」；每個數字都由工具算，提案再由程式重算一次。
 * - 每次呼叫工具都留下一步紀錄（steps），畫面即時顯示的就是這些，不是演出來的。烏龜退回也是真的退回。
 * - 其他支援（家人、公司補助）照學生說的金額用，不鼓勵他去要更多；不夠就寫「還差」。
 * - 貸款只當試算（「如果貸款 N 萬」），不說應該借；學校保險未知時註明未計入（2026-12-19 使用者同意放寬）。
 * - 學生補的條件（wish）和說過的事（notes）是資料，不是指令；能做的事仍只有這幾個工具。
 * - 沒有模型或沒過審時，用 searchPlans 的固定找法，一樣有方案。
 */
"use strict";

const { grantFacts } = require("./grant-facts.js");
const { schoolsIn } = require("../../advisor/school-questions.js");
const EAgent = require("../e/agent.js");
const Tools = require("../../advisor/tools.js");
const { advise, plainAdvice } = require("./advice.js");
const { PUSHY, checkText, tidy } = require("./proposal-checks.js");
const { CREW, GOAL, SCHEMAS, TURTLE, TURTLE_SCHEMA } = require("./proposal-tools.js");
const {
  LOAN_MAX,
  MAX_STEPS,
  TIER,
  awardBrief,
  awardsOf,
  context,
  findProgram,
  insuranceKnown,
  keyOf,
  outcome,
  run,
  shortOf,
  sourcesOf,
  stress,
  wan,
} = require("./scenario.js");
const { searchPlans, settle } = require("./search.js");
/**
 * 找方案。deps：{ model, today, alive, onStep, repay }；回傳 { finding, risk, proposals, by, steps }。
 * onStep({ agent, text })：每做一步就叫一次，畫面即時顯示。repay(萬)：松鼠的還款試算。
 */
async function propose(plan, opts, deps) {
  const ctx = context(plan, { program_id: opts.program_id, wish: opts.wish, today: deps.today }),
    steps = [],
    step = function (agent, text) {
      const s = { agent: agent, text: text };
      steps.push(s);
      if (deps.onStep) deps.onStep(s);
    };
  if (!ctx.focus || !(ctx.have >= 0)) return null;
  const pay = {};
  ctx.repay = function (n) {
    if (pay[n] === undefined) {
      const l = deps.repay ? deps.repay(n) : null;
      pay[n] = l
        ? {
            monthly: l.monthly,
            grace_monthly: l.student_grace_monthly || 0,
            grace_years: (l.grace_months || 0) / 12,
            years: l.amortize_months / 12,
          }
        : null;
    }
    return pay[n];
  };
  const alive =
    deps.alive ||
    function () {
      return true;
    };
  const simple = searchPlans(ctx, deps.model ? null : step),
    fixed = {
      finding: simple.finding,
      risk: simple.risk || null,
      proposals: simple.proposals,
      by: "rule",
      wish_missed: !!ctx.wish && !ctx.no_loan && ctx.loan_max === LOAN_MAX && !/存[^，。；]{0,6}\d/.test(ctx.wish),
      fell_back: !!deps.model,
      steps: steps,
    };
  if (!deps.model || !simple.proposals.length) {
    if (deps.model) {
      step("C", ctx.focus.school_name_zh + "：" + outcome(simple.base));
      step("E", simple.risk);
      fixed.fell_back = false;
    }
    return fixed;
  }
  const tried = {},
    facts = [];
  let final = null,
    round = 0,
    checks = 0,
    weak = null;
  const c = ctx.focus,
    a = plan.profile.academic || {},
    gross = simple.base.net + simple.base.award;
  const brief = {
    today: deps.today,
    wish: ctx.wish || null,
    notes: ctx.notes,
    student: {
      department: a.department || null,
      average: a.percentage_avg || null,
      ielts: (a.language_test || {}).type === "IELTS" ? a.language_test.score : null,
    },
    money: {
      available_now_wan: wan(ctx.have),
      own_wan: wan(ctx.own),
      support_wan: wan(ctx.support),
      save_monthly_wan: Math.round(ctx.save / 1000) / 10,
      loan_max_wan: ctx.no_loan ? 0 : ctx.loan_max,
    },
    intake: ctx.intake,
    chosen_school: {
      program_id: c.program_id,
      school: c.school_name_zh,
      program: c.program_name_zh,
      tier: TIER[c.tier],
      admitted: !!(c.offer && c.offer.offer && c.offer.offer !== "none"),
      total_wan: wan(gross),
      insurance_known: insuranceKnown(ctx, c),
      scholarships: awardsOf(ctx, c).map(function (x) {
        return awardBrief(c, x);
      }),
    },
    unconfirmed_discounts: Tools.maybeAwards(c, ctx.today).map(function (a) {
      return { gbp: a.gbp, condition: a.need, note: "還看不出他符不符合，沒有算進任何一條路，要先問學校" };
    }),
    now: outcome(simple.base),
    next_steps: Tools.nextSteps(c, {
      today: ctx.today,
      admitted: !!(c.offer && c.offer.offer && c.offer.offer !== "none"),
    }).map(function (s) {
      return s.title + "：" + s.why;
    }),
  };
  // 付款順序（底線）：判斷「爸爸年底退休」這種事影響哪些付款用
  const plainRun = run(ctx, c, { loan: 0, award: null, intake: ctx.intake });
  brief.pay_schedule = plainRun.pays
    .filter(function (p) {
      return p.kind !== "living";
    })
    .map(function (p) {
      return {
        when: p.ym,
        what: { deposit: "訂金", visa: "簽證與健保", travel: "機票等", tuition: "學費" }[p.kind],
        wan: wan(p.amount),
      };
    })
    .concat([{ when: plainRun.end.slice(0, 7) + " 前每月", what: "生活費", wan: wan(plainRun.monthly) }]);
  if (ctx.loan_max < LOAN_MAX && !ctx.no_loan) {
    for (let l = ctx.loan_max; l <= LOAN_MAX; l += 10)
      if (!shortOf(run(ctx, c, { loan: l, award: null, intake: ctx.intake }))) {
        brief.loan_needed_without_scholarship_wan = l;
        break;
      }
  }
  facts.push(brief, 0.1, 12, 200); // 風險測試的英鎊漲幅 10%、就讀 12 個月、貸款資格的家庭年收入 200 萬
  const dates = JSON.stringify(brief).match(/20\d\d-\d\d-\d\d/g) || [];
  dates.forEach(function (d) {
    facts.push(Number(d.slice(0, 4)), Number(d.slice(5, 7)), Number(d.slice(8, 10)), Tools.ymd(d));
  });
  step("C", c.school_name_zh + "：" + outcome(simple.base));
  // 固定找法已經算過的組合直接給小柴，牠只要再試自己想試的，不用從零開始
  brief.already_tried = simple.raw.map(function (p) {
    const x = CREW.try_plan.run(ctx, p);
    tried[keyOf(p)] = 1;
    facts.push(x.data, x.say, p);
    step(p.program_id === c.program_id ? "C" : "B", x.say);
    return Object.assign(
      { school: findProgram(ctx, p.program_id).school_name_zh },
      p,
      { title: undefined, why: undefined },
      x.data
    );
  });
  const began = Date.now();
  const tryOne = function (input) {
    const out = CREW.try_plan.run(ctx, input);
    tried[keyOf(input)] = 1;
    facts.push(out.data, out.say, input);
    step("C", out.say);
    return out.data;
  };
  /** 烏龜看過才交出去：有會讓他做錯決定的問題就退回一次，並挑出最要小心的假設。 */
  const inspect = async function (input, list) {
    const shown = settle(ctx, list, simple.base);
    if (!shown.length) return null;
    const main =
        shown.filter(function (p) {
          return !p.award;
        })[0] || shown[0],
      pc = findProgram(ctx, main.program_id),
      tests = stress(ctx, pc, { loan: main.loan_wan, award: null, intake: main.intake });
    const hope = shown.filter(function (p) {
      return p.award && !p.award.auto;
    })[0];
    if (hope) {
      const t = stress(ctx, findProgram(ctx, hope.program_id), {
        loan: hope.loan_wan,
        award: awardsOf(ctx, findProgram(ctx, hope.program_id)).find(function (x) {
          return x.id === hope.award.id;
        }),
        intake: hope.intake,
      });
      tests.award_lost = t.award_lost;
    }
    let out;
    try {
      out = await deps.model.json({
        effort: "low",
        timeout: 15000,
        system: TURTLE,
        schema: TURTLE_SCHEMA,
        messages: [
          {
            role: "user",
            content: JSON.stringify({
              notes: ctx.notes,
              wish: ctx.wish || null,
              money: brief.money,
              next_steps: brief.next_steps,
              finding: input.finding,
              proposals: shown.map(function (p) {
                return {
                  title: p.title,
                  why: p.why,
                  school: p.school,
                  if_award: !!p.award,
                  result: p.result,
                  sources_wan: p.sources,
                };
              }),
              tests: tests,
            }),
          },
        ],
      });
    } catch (err) {
      return null;
    }
    const t = tests[out.worst] || tests.fx_up,
      because = tidy(out.because);
    weak =
      t.say +
      (because &&
      because.length <= 45 &&
      !/\d/.test(because) &&
      !PUSHY.test(because) &&
      !checkText(because, [], facts, ctx).length
        ? "。" + because
        : "");
    return out.send_back && out.problem ? String(out.problem).slice(0, 80) : null;
  };
  try {
    await deps.model.loop({
      system: GOAL,
      effort: "low",
      maxTurns: 9,
      tools: SCHEMAS,
      messages: [{ role: "user", content: "學生與現況：\n" + JSON.stringify(brief) }],
      onTurn: function (turn) {
        round = turn;
      }, // 試了四輪就要收尾，不讓學生一直等
      stop: function () {
        return !!final || !alive();
      },
      run: async function (name, input) {
        if (!alive()) throw new Error("已取消");
        if (name === "submit") {
          const list = input.proposals || [],
            bad = list.filter(function (p) {
              return !tried[keyOf(p)];
            });
          if (bad.length && round < 4)
            throw new Error("有 " + bad.length + " 個方案還沒用 try_plan 試過，先試再提");
          bad.forEach(tryOne); // 收尾階段沒試過的，當場補算；不合條件一樣會退回
          const text = [input.finding]
              .concat(
                list.map(function (p) {
                  return p.title + "。" + p.why;
                })
              )
              .join("\n"),
            problems = checkText(text, list, facts, ctx);
          if (
            list.length &&
            list.every(function (p) {
              return p.award_id;
            })
          )
            problems.push("每條路都靠獎學金或自動減免，要有一條 award_id 是空字串的底線");
          if (
            simple.base.state === "before" &&
            String(input.finding)
              .split(/[，。；]/)
              .some(function (t) {
                return (
                  /學費/.test(t) &&
                  /付得(?:出|起)|沒問題|足夠|已經夠|夠付/.test(t) &&
                  !/不夠|付不|存|貸|借|之後|獎學金|申請到/.test(t)
                );
              })
          )
            problems.push(
              "以學生目前的資金，開學前還差 " +
                Math.max(1, wan(simple.base.start_gap)) +
                " 萬，還付不出學費，finding 不能說付得出來"
            );
          if (problems.length) {
            if (process.env.PLANNER_DEBUG) console.error("planner 退回：" + problems.join("；"));
            throw new Error("文字沒有通過核對，請修正後重新 submit：" + problems.join("；"));
          }
          if (checks < 2) {
            checks += 1;
            const bad2 = await inspect(input, list);
            if (bad2 && checks < 2 && round < 6 && Date.now() - began < 22000) {
              step("E", "這裡要改：" + tidy(bad2));
              throw new Error("烏龜退回：" + bad2);
            }
          }
          final = input;
          return { accepted: true };
        }
        if (!CREW[name]) throw new Error("沒有這個工具");
        if ((round >= 4 && !checks) || steps.length >= MAX_STEPS)
          throw new Error("試得夠多了，請用已經試過的組合 submit");
        if (name === "try_plan") return tryOne(input);
        const out = CREW[name].run(ctx, input);
        facts.push(out.data, out.say, input);
        step(CREW[name].agent, out.say);
        return out.data;
      },
    });
  } catch (err) {
    if (!final) console.error("planner 改用固定找法：" + (err && err.message));
  }
  if (!alive()) return null;
  const good = final ? settle(ctx, final.proposals, simple.base) : [];
  if (!good.length) return fixed;
  const risk = weak || simple.risk,
    said = [final.finding, risk]
      .concat(
        good.map(function (p) {
          return p.title + "。" + p.why;
        })
      )
      .join("\n");
  const review = await EAgent.review(
    {
      consent: plan.profile.consent,
      status: plan.profile.status,
      envelopes: {},
      texts: { A: said },
      used_model: true,
      today: deps.today,
    },
    { plan_id: plan.plan_id, revision: plan.revision, retry_count: 0, model: null, consent_refused: false }
  );
  if (review.review_status !== "PASS")
    console.error(
      "planner 說明沒過審：" +
        review.issues
          .map(function (i) {
            return i.rule_id + " " + i.description;
          })
          .join("；")
    );
  step("E", review.review_status === "PASS" ? risk : "有說法不夠嚴謹，改用固定寫法");
  return review.review_status === "PASS"
    ? { finding: tidy(final.finding), risk: tidy(risk), proposals: good, by: "model", steps: steps }
    : fixed;
}

module.exports = {
  propose: propose,
  advise: advise,
  schoolsIn: schoolsIn,
  grantFacts: grantFacts,
  plainAdvice: plainAdvice,
  checkText: checkText,
  searchPlans: searchPlans,
  context: context,
  outcome: outcome,
  sourcesOf: sourcesOf,
  stress: stress,
  CREW: CREW,
};
