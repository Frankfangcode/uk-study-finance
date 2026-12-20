"use strict";

const BAgent = require("../b/agent.js");
const BEngine = require("../b/engine.js");
const { writerFor, writeNarrative } = require("./narrative.js");
const CAgent = require("../c/agent.js");
const Contract = require("../contract.js");
const DAgent = require("../d/agent.js");
const EAgent = require("../e/agent.js");
const Extract = require("./extract.js");
const { STUCK_EXAMPLES, askNext, summaryOfProfile } = require("./profile.js");
const { level2Granted, say, today, trace } = require("./session.js");
/** 學校寄來的信比官網新、而且是寫給這位學生的：學費和訂金以信為準，標明是學生上傳、本站沒有查證。 */
function withOffers(data, offers) {
  if (!offers || !Object.keys(offers).length) return data;
  const base = data || BEngine.loadData();
  return Object.assign({}, base, {
    programs: base.programs.map(function (p) {
      const o = offers[p.program_id];
      if (!o) return p;
      const copy = Object.assign({}, p);
      if (o.tuition_gbp !== undefined)
        copy.tuition = Object.assign({}, p.tuition, {
          amount: o.tuition_gbp,
          currency: "GBP",
          status: "self_reported",
          updated_at: o.at,
          academic_year: "照你上傳的信",
        });
      if (o.scholarship_gbp) copy.award_gbp = o.scholarship_gbp;
      if (o.deposit_gbp !== undefined)
        copy.deposit = {
          amount: o.deposit_gbp,
          counts_toward_tuition: true,
          source_url: (p.tuition || {}).source_url || null,
          updated_at: o.at,
        };
      return copy;
    }),
  });
}
/** 信上的期限放進這個學程的日期裡。 */
function addOfferDates(list, offers) {
  (list || []).forEach(function (c) {
    const o = offers[c.program_id];
    if (!o) return;
    c.offer = o;
    c.timeline = (
      o.accept_deadline ? [{ date: o.accept_deadline, task: c.school_name_zh + " 錄取回覆期限", own: true }] : []
    )
      .concat(
        o.deposit_deadline
          ? [
              {
                date: o.deposit_deadline,
                task:
                  c.school_name_zh +
                  " 訂金" +
                  (o.deposit_gbp ? " £" + o.deposit_gbp.toLocaleString("en-GB") : "") +
                  " 繳納期限",
                own: true,
              },
            ]
          : [],
        c.timeline
      )
      .sort(function (a, b) {
        return String(a.date || "9999").localeCompare(String(b.date || "9999"));
      });
  });
}

async function runB(plan, deps, background) {
  plan.state = "RUN_B";
  trace(plan, "dispatch", "B");
  const env = await BAgent.run(Contract.projectFor(plan.profile, "B"), {
    plan_id: plan.plan_id,
    revision: plan.revision,
    data: withOffers(deps.data, plan.offers),
    keep: Object.keys(plan.offers),
    only: plan.only_letters ? Object.keys(plan.offers) : null,
    model: writerFor(plan, deps),
    today: deps.today || today(),
    fx_snapshot_id: plan.fx_snapshot_id || null,
    background: background,
  });
  addOfferDates(env.payload.candidates.concat(env.payload.presessional), plan.offers);
  plan.results.B = env;
  // 同一份規劃固定用第一次的匯率快照（原稿：同一次規劃沿用同一份匯率），改條件重跑也不換。
  if (!plan.fx_snapshot_id) plan.fx_snapshot_id = env.payload.fx.snapshot_id;
  return env;
}

const MAX_COSTED = 60; // 列出來的學校都算錢（C、D 是本機程式計算，不花 AI）；上限只防資料異常暴增
function selectedCost(plan) {
  return ((plan.results.B && plan.results.B.payload && plan.results.B.payload.cost_json) || [])
    .slice(0, MAX_COSTED)
    .map(function (c) {
      const o = plan.offers[c.program_id];
      if (!o || !o.scholarship_gbp) return c;
      // 學校已經寫明給這位學生的獎學金才扣；還在申請的一律不扣（原稿 B 和 C 的約定 2）
      return Object.assign({}, c, {
        scholarships: (c.scholarships || []).concat([
          { id: "offer-award", eligibility: "eligible", amount_total_est: o.scholarship_gbp, currency: "GBP" },
        ]),
      });
    });
}

/** 原稿的失敗處理：自動重試 2 次；還是不行，這一塊標「暫時無法提供」，其他部分照常送審。 */
const MAX_TRIES = 3;
async function withRetry(plan, agent, fn) {
  for (let n = 1; ; n++) {
    try {
      return await fn();
    } catch (err) {
      trace(plan, n < MAX_TRIES ? "retry" : "gave_up", agent);
      console.error("agent " + agent + " 第 " + n + " 次失敗：" + (err && err.message));
      if (n >= MAX_TRIES) throw err;
    }
  }
}

/**
 * 松鼠和信鴿同時寫說明：兩邊的數字都由程式先算好，不用互相等，學生少等一半時間。
 * 先讓松鼠把數字算完、開始寫，再叫信鴿；plan.active 記錄誰還在忙，給即時進度用。
 */
async function runTogether(plan, deps, jobs, afterStarted) {
  const running = [];
  for (const job of jobs) {
    let started;
    const writing = new Promise(function (resolve) {
      started = function (env) {
        if (env) plan.results[job.agent] = env;
        resolve();
      };
    });
    delete plan.results[job.agent]; // 重跑時舊版結果先拿掉：跑不成就是沒有，不能拿上一版的數字混進來
    delete plan.unavailable[job.agent];
    const p = withRetry(plan, job.agent, function () {
      return job.run(plan, deps, job.issues, started);
    });
    plan.active[job.agent] = true;
    const done = p.then(
      function () {
        delete plan.active[job.agent];
        return null;
      },
      function () {
        delete plan.active[job.agent];
        delete plan.results[job.agent];
        plan.unavailable[job.agent] = true;
      }
    );
    running.push(done);
    await Promise.race([writing, done]);
  }
  if (afterStarted) afterStarted();
  await Promise.all(running);
}

async function runC(plan, deps, issues, onWriting) {
  plan.state = "RUN_C";
  trace(plan, "dispatch", "C");
  const b = plan.results.B.payload;
  const env = await CAgent.run(Contract.projectFor(plan.profile, "C"), {
    plan_id: plan.plan_id,
    revision: plan.revision,
    consent_level: plan.profile.consent.consent_level,
    cost_json: selectedCost(plan),
    insurance: plan.insurance,
    fx_snapshot_id: b.fx.snapshot_id,
    model: writerFor(plan, deps),
    issues: issues,
    onWriting: onWriting,
  });
  plan.results.C = env;
  return env;
}

async function runD(plan, deps, issues, onWriting) {
  plan.state = "RUN_D";
  trace(plan, "dispatch", "D");
  const env = await DAgent.run(Contract.projectFor(plan.profile, "D"), {
    plan_id: plan.plan_id,
    revision: plan.revision,
    cost_json: selectedCost(plan),
    fx_rate: plan.results.B.payload.fx.rate,
    model: writerFor(plan, deps),
    issues: issues,
    onWriting: onWriting,
  });
  plan.results.D = env;
  return env;
}

/** 先看的學校：學生自己放的排前面，不足三所再用系統挑的補。 */
function shownPins(plan) {
  const b = plan.results.B;
  return plan.pins.filter(function (id) {
    return (
      b &&
      b.payload.candidates.some(function (c) {
        return c.program_id === id;
      })
    );
  });
}
function picksOf(plan) {
  const b = plan.results.B.payload,
    mine = shownPins(plan);
  return mine
    .concat(
      (b.picks || []).filter(function (id) {
        return mine.indexOf(id) === -1;
      })
    )
    .slice(0, Math.max(3, mine.length));
}
function cardsOf(status) {
  if (!status || status.full_time_student === undefined) return null;
  return status.full_time_student ? (typeof status.cards_held === "number" ? status.cards_held : 0) : "graduated";
}

/** compose_report：合併成學生版報告；串場說明只能引用 JSON 裡的數字，核對不過就用純表格版。 */
function buildReport(plan) {
  const r = plan.results;
  return {
    profile_summary: summaryOfProfile(plan.profile),
    candidates: r.B ? r.B.payload.candidates : [],
    picks: r.B ? picksOf(plan) : [],
    pins: shownPins(plan),
    unavailable: Object.keys(plan.unavailable),
    // 學生自己說的錢：自己的、其他支援、每月能存的；沒同意算錢就是 null
    funds: level2Granted(plan)
      ? {
          own_twd: (plan.profile.finance || {}).own_funds_twd,
          support_twd: (plan.profile.finance || {}).family_support_twd,
          saving_twd: (plan.profile.finance || {}).monthly_saving_twd,
        }
      : null,
    budget_twd: (plan.profile.finance || {}).budget_cap_twd || null,
    only_letters: !!plan.only_letters,
    has_percentage: (plan.profile.academic || {}).percentage_avg != null,
    language_unlock: r.B ? r.B.payload.language_unlock || [] : [],
    income_known: !!(plan.profile.finance || {}).family_income_band,
    asked_for: {
      language: (plan.profile.academic || {}).language_test || null,
      city: (plan.profile.goal || {}).city_preference || null,
      city_names: Object.keys(Extract.CITIES).filter(function (c) {
        return (((plan.profile.goal || {}).city_preference || {}).include || []).indexOf(Extract.CITIES[c]) !== -1;
      }),
      fields: (plan.profile.goal || {}).field_tags || [],
      cards: cardsOf(plan.profile.status),
    },
    intake: (plan.profile.goal || {}).intake || null,
    presessional: r.B ? r.B.payload.presessional : [],
    excluded: r.B ? r.B.payload.excluded : [],
    relax_log: r.B ? r.B.payload.relax_log : [],
    reminders: (r.B ? r.B.payload.reminders : []).concat(r.D ? r.D.payload.reminders : []),
    finance: r.C
      ? {
          schools: r.C.payload.schools,
          explanation: r.C.payload.explanation,
          state: r.C.payload.state || "completed",
          missing_fields: r.C.payload.missing_fields || [],
        }
      : null,
    products: r.D
      ? { schools: r.D.payload.schools, insurance: r.D.payload.insurance, explanation: r.D.payload.explanation }
      : null,
    public_only: !r.C && !level2Granted(plan),
    narrative: null,
    narrative_by: null,
  };
}

async function aggregate(plan, deps) {
  // 第一輪的總結在松鼠和信鴿寫說明時就同時開始寫了；被退件重寫時才重新來一次
  const early = plan.early_narrative;
  plan.early_narrative = null;
  const written = early ? await early : null;
  plan.state = "AGGREGATE";
  const report = buildReport(plan);
  const n = written || (await writeNarrative(plan, deps, report));
  report.narrative = n.text;
  report.narrative_by = n.by;
  plan.report = report;
  return report;
}

async function reviewLoop(plan, deps) {
  plan.retries = 0;
  plan.fixed_text = false;
  for (;;) {
    await aggregate(plan, deps);
    plan.state = "REVIEW";
    const r = plan.results;
    const review = await EAgent.review(
      {
        consent: plan.profile.consent,
        status: plan.profile.status,
        expected_income: (plan.profile.finance || {}).expected_monthly_income_twd,
        envelopes: { B: r.B, C: r.C, D: r.D },
        texts: { A: plan.report.narrative, C: r.C && r.C.payload.explanation, D: r.D && r.D.payload.explanation },
        used_model: plan.use_model,
        today: deps.today || today(),
      },
      {
        plan_id: plan.plan_id,
        revision: plan.revision,
        retry_count: plan.retries,
        model: plan.fixed_text ? null : writerFor(plan, deps),
        consent_refused: false,
      }
    ); // 固定寫法只需要規則比對
    plan.review = review;
    trace(
      plan,
      "review",
      review.review_status +
        " " +
        review.issues
          .map(function (i) {
            return i.rule_id;
          })
          .join(",")
    );
    if (review.review_status !== "REVISE") {
      if (review.review_status !== "BLOCK") break;
      console.error(
        "烏龜沒放行：" +
          review.issues
            .map(function (i) {
              return i.rule_id + " " + i.description;
            })
            .join("；")
      );
      // 學校和金額都是程式算的；只是 AI 寫的字一直不合格的話，改用固定寫法再審一次，不讓學生白答一場
      if (
        plan.fixed_text ||
        review.issues.some(function (i) {
          return i.severity === "高" && !i.in_text;
        })
      )
        break;
      plan.fixed_text = true;
      trace(plan, "fixed_text", null);
      plan.retries = 0;
      const income = (plan.profile.finance || {}).expected_monthly_income_twd;
      if (r.C)
        Object.assign(r.C.payload, {
          explanation: CAgent.withRequired(CAgent.templateExplanation(r.C.payload), r.C.payload, income),
          explanation_by: "規則模板（AI 說明沒通過審查）",
        });
      if (r.D)
        Object.assign(r.D.payload, {
          explanation: DAgent.templateExplanation(r.D.payload),
          explanation_by: "規則模板（AI 說明沒通過審查）",
        });
      continue;
    }
    plan.retries += 1;
    const byAgent = {};
    review.issues
      .filter(function (i) {
        return i.severity === "中";
      })
      .forEach(function (i) {
        (byAgent[i.source_agent] = byAgent[i.source_agent] || []).push(i);
      });
    await runTogether(
      plan,
      deps,
      [
        byAgent.C && { agent: "C", run: runC, issues: byAgent.C },
        byAgent.D && { agent: "D", run: runD, issues: byAgent.D },
      ].filter(Boolean)
    );
    if (byAgent.A) plan.results.A_issues = byAgent.A;
  }
  return plan.review;
}

async function runPipeline(plan, deps, agents) {
  const list = agents || ["B", "C", "D", "E"];
  const background = [];
  plan.active = {};
  if (list.indexOf("B") !== -1)
    await withRetry(plan, "B", function () {
      background.length = 0;
      return runB(plan, deps, background);
    });
  const level2 = plan.profile.consent.consent_level >= 2;
  const needC = list.indexOf("C") !== -1 || list.indexOf("B") !== -1;
  const jobs = [];
  if (level2 && needC) jobs.push({ agent: "C", run: runC });
  if (level2 && (needC || list.indexOf("D") !== -1)) jobs.push({ agent: "D", run: runD });
  if (!level2) {
    delete plan.results.C;
    delete plan.results.D;
  }
  // 每個人的數字都到齊了，小柴的總結就同時開始寫
  await runTogether(plan, deps, jobs, function () {
    plan.early_narrative = writeNarrative(plan, deps, buildReport(plan));
    plan.early_narrative.catch(function () {});
  });
  if (background.length) {
    await Promise.all(background);
    plan.results.B.ai_generated = plan.results.B.payload.candidates.some(function (c) {
      return c.reason_by === "model";
    });
  }
  const review = await reviewLoop(plan, deps);
  return present(plan, review);
}

function present(plan, review) {
  if (review.review_status === "PASS") {
    plan.state = "PRESENT";
    plan.snapshots = [];
    plan.history = plan.history.filter(function (h) {
      return h.revision !== plan.revision;
    }); // 同一版重試成功只留最後一筆
    plan.history.push({
      revision: plan.revision,
      at: Contract.nowIso(),
      audit_log_id: review.audit_log_id,
      summary: plan.report.narrative,
    });
    return say(plan, plan.report.narrative, {
      ui: { type: "report", report: plan.report, review: publicReview(review) },
    });
  }
  if (review.review_status === "CONSENT_REQUIRED") {
    plan.state = "CONSENT";
    return say(
      plan,
      "審查發現授權不足，需要先補同意才能呈現：" +
        review.issues
          .map(function (i) {
            return i.description;
          })
          .join("；"),
      {
        ui: {
          type: "consent",
          level: plan.profile.consent.consent_level < 2 ? 2 : 1,
          options: [
            { id: "grant", label: "同意" },
            { id: "refuse", label: "不同意" },
          ],
        },
      }
    );
  }
  toHuman(
    plan,
    "合規審查沒有通過（" +
      review.issues
        .map(function (i) {
          return i.rule_id;
        })
        .join("、") +
      "），這部分不呈現"
  );
  plan.transcript[plan.transcript.length - 1].ui = { type: "blocked" }; // 畫面說「這次沒算成功，答案都還在」，給重試，不說「幫你記下來了」
}

function publicReview(review) {
  return {
    status: review.review_status,
    audit_log_id: review.audit_log_id,
    disclosures: review.required_disclosures,
    issues: review.issues.map(function (i) {
      return {
        rule_id: i.rule_id,
        severity: i.severity,
        source_agent: i.source_agent,
        description: i.description,
      };
    }),
    retry_count: review.retry_count,
  };
}

function toHuman(plan, reason) {
  // 已經有通過審查的結果時，只是記下來，學生還可以繼續看、繼續改
  const keep = plan.state === "PRESENT" && plan.review && plan.review.review_status === "PASS";
  plan.state = keep ? "PRESENT" : "HUMAN";
  plan.ticket = {
    id: "ticket-" + plan.plan_id + "-" + plan.revision,
    reason: reason,
    profile_summary: summaryOfProfile(plan.profile),
    audit_log_id: plan.review ? plan.review.audit_log_id : null,
    created_at: Contract.nowIso(),
  };
  trace(plan, "human", reason);
  return say(plan, reason + "。已經幫你記下來了；目前是課堂示範，還沒有真人會回覆。", {
    ui: { type: "human", ticket: plan.ticket },
  });
}

async function continueProfile(plan, deps) {
  const ready = Contract.readyToDispatch(plan.profile) || !!plan.only_letters;
  const stuck = Contract.missing(plan.profile).some(function (q) {
    return q.tier === "required" && (plan.attempts[q.path] || 0) >= Contract.MAX_FOLLOW_UP_ROUNDS;
  });
  if (!ready && stuck) {
    const req = Contract.missing(plan.profile).filter(function (q) {
      return q.tier === "required";
    });
    // 下一則回答先對到第一個還缺的項目；其他項目在同一句裡有提到也會順帶認出。
    plan.asked = [req[0].path];
    const examples = req
      .map(function (q) {
        return STUCK_EXAMPLES[q.path];
      })
      .filter(Boolean);
    const text =
      "還缺 " +
      req
        .map(function (q) {
          return q.label;
        })
        .join("、") +
      "，沒有它們沒辦法開始選校。" +
      "先回我第一項就好：" +
      req[0].ask +
      (examples.length > 1 ? "\n也可以一句話一起回，例如「" + examples.join("，") + "」。" : "") +
      "\n真的答不出來，可以說「轉真人」。";
    return say(plan, text, {
      ui: {
        type: "questions",
        fields: req.map(function (q) {
          return { path: q.path, label: q.label, ask: q.ask };
        }),
      },
    });
  }
  const asked = await askNext(plan, deps);
  if (asked) return asked;
  if (!ready) return null;
  if (plan.next_agents) {
    const agents = plan.next_agents;
    plan.next_agents = null;
    return runPipeline(plan, deps, agents);
  }
  say(
    plan,
    "資料夠了，開始規劃：" +
      summaryOfProfile(plan.profile) +
      "。接下來貓頭鷹挑學校、松鼠算錢、信鴿比付款方式，最後烏龜檢查有沒有說錯，畫面上看得到大家在做什麼。"
  );
  return runPipeline(plan, deps);
}

module.exports = {
  continueProfile,
  picksOf,
  publicReview,
  runPipeline,
  selectedCost,
  shownPins,
  toHuman,
};
