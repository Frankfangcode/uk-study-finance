/**
 * A｜統籌 Agent（原稿 A 第三節的狀態機）。
 * INTAKE → CONSENT → PROFILE → RUN_B → RUN_C → RUN_D → AGGREGATE → REVIEW → PRESENT，另有 REVISION 與 HUMAN。
 * 外層狀態轉移由程式控制；模型只在狀態內部判斷：抽取欄位、措辭追問、彙整串場、聽懂改條件與回答「如果…」。
 * 計畫物件（plan）就是 A 的短期記憶：本次對話、畫像草稿、狀態、各 agent 結果、E 的 issues、退件次數。
 */
"use strict";

const Doc = require("./document.js");
const Extract = require("./extract.js");
const {
  dropLetter,
  loanQuestions,
  readDocument,
  setBackground,
  setFunds,
  useDocuments,
  writeNotes,
} = require("./application.js");
const { advise, answer, listen, propose, whatIf } = require("./dialogue.js");
const { loanExample } = require("./loans.js");
const { continueProfile, runPipeline, toHuman } = require("./pipeline.js");
const {
  choicePatch,
  currentUi,
  fieldAllowed,
  knownForModel,
  onlyConsented,
  wantsHuman,
  withoutMoney,
} = require("./privacy.js");
const {
  LEVEL1_CARD,
  grantLevel,
  intakeMessages,
  knownAbout,
  missingPaths,
  setField,
  summaryOfProfile,
} = require("./profile.js");
const { adjust, classify, insuranceReport, pin, retryUnavailable, revise } = require("./revision.js");
const { fromSaved, refresh, toSaved, whatChanged } = require("./saved.js");
const { addNotes, createPlan, dropNote, level2Granted, modelFor, say, trace } = require("./session.js");
// ---------- 對外：處理一次輸入 ----------

/**
 * input：{ type: "start" } | { type: "consent", level, choice } | { type: "message", text } | { type: "field", path, value } | { type: "human" }
 * deps：{ model, data, today }
 * 回傳這一次新增的訊息。
 */
// ---------- 回上一題 ----------
const MAX_SNAPSHOTS = 40;
const KEPT = [
  "profile",
  "notes",
  "attempts",
  "skipped",
  "asked",
  "level2",
  "state",
  "rounds",
  "revision",
  "insurance",
  "need_loan",
  "next_agents",
  "offers",
  "pins",
  "unavailable",
  "docs",
  "proposals",
  "quick",
  "only_letters",
];
function lastCard(plan) {
  return plan.transcript
    .slice()
    .reverse()
    .find(function (m) {
      return m.role !== "user" && m.ui && (plan.state !== "PRESENT" || m.ui.type === "report");
    });
}
function snapshot(plan) {
  if (
    (plan.profile.consent.consent_level || 0) < 1 ||
    ["PROFILE", "CONSENT", "PRESENT"].indexOf(plan.state) === -1
  )
    return null;
  const last = lastCard(plan);
  if (!last) return null;
  const s = { text: last.text, ui: last.ui, at: plan.transcript.length, kept: {} };
  KEPT.forEach(function (k) {
    s.kept[k] = plan[k] === undefined ? undefined : JSON.parse(JSON.stringify(plan[k]));
  });
  return s;
}
/** 回到上一題：答案、授權等級都退回當時的樣子，再問一次同一題；收回同意的話，那之後打的字也清掉。 */
function goBack(plan) {
  const s = ["PROFILE", "CONSENT"].indexOf(plan.state) !== -1 ? plan.snapshots.pop() : null;
  if (!s) {
    const last = lastCard(plan);
    return last ? say(plan, last.text, { ui: last.ui }) : null;
  }
  const had = plan.profile.consent.consent_level;
  KEPT.forEach(function (k) {
    plan[k] = s.kept[k];
  });
  if (plan.profile.consent.consent_level < had)
    plan.transcript.slice(s.at).forEach(function (m) {
      if (m.role === "user") m.text = "（已收回）";
    });
  trace(plan, "back", plan.asked);
  return say(plan, s.text, { ui: s.ui });
}

/** 目前在問的題目有變（或進入規劃）才算往前一題，才留一個可以退回的點。 */
function questionKey(plan) {
  return plan.state + "|" + plan.asked.join(",") + "|" + plan.level2;
}

async function handle(plan, input, deps) {
  deps = deps || {};
  const before = input.type === "back" ? null : snapshot(plan);
  const key = questionKey(plan);
  // 中途出錯（AI 斷線、某個 agent 壞掉）就整份退回出錯前，學生按「再試一次」能繼續，不會卡在半路
  const safe = {};
  KEPT.concat(["snapshots"]).forEach(function (k) {
    safe[k] = plan[k] === undefined ? undefined : JSON.parse(JSON.stringify(plan[k]));
  });
  const results = Object.assign({}, plan.results),
    report = plan.report,
    review = plan.review,
    said = plan.transcript.length;
  let out;
  try {
    out = await handleInput(plan, input, deps);
  } catch (err) {
    Object.assign(plan, safe);
    plan.results = results;
    plan.report = report;
    plan.review = review;
    plan.transcript.length = said;
    plan.active = {};
    plan.early_narrative = null;
    trace(plan, "failed", null);
    throw err;
  }
  // 「國家」由畫面自動回答（開場就說是去英國），學生沒看過這一題，所以不留退回點
  const unseen = before && before.kept.state === "PROFILE" && before.kept.asked[0] === "goal.countries";
  if (before && !unseen && questionKey(plan) !== key && ["PROFILE", "CONSENT"].indexOf(plan.state) !== -1) {
    plan.snapshots.push(before);
    if (plan.snapshots.length > MAX_SNAPSHOTS) plan.snapshots.shift();
  }
  return out;
}

async function handleInput(plan, input, deps) {
  const start = plan.transcript.length;
  if (input.type === "start") {
    plan.state = "CONSENT";
    intakeMessages(plan);
  } else if (input.type === "human") {
    toHuman(plan, "你要求轉真人專員");
  } else if (input.type === "consent") {
    await onConsent(plan, input, deps);
  } else if (input.type === "insurance") {
    // 畫面上的保險表單：哪一所、多少英鎊、誰說的；不經過 AI
    const list =
      plan.state === "PRESENT" && plan.report ? plan.report.candidates.concat(plan.report.presessional) : [];
    const program = list.find(function (c) {
      return c.program_id === input.program_id;
    });
    const okAmount = typeof input.amount === "number" && input.amount >= 0 && input.amount <= 10000;
    if (!program || !level2Granted(plan)) say(plan, "這一所現在還不能填保險，請先回到結果再試一次。");
    else if (!okAmount || typeof input.source !== "string" || input.source.trim().length < 5)
      say(plan, "請填學校回覆的英鎊金額，還有誰、哪一天說的（或網址）。");
    else
      await insuranceReport(
        plan,
        {
          program: program,
          has_amount: true,
          amount_gbp: input.amount,
          no_fee: input.amount === 0,
          source: input.source.slice(0, 300),
        },
        deps
      );
  } else if (input.type === "document") {
    await useDocuments(plan, input.docs || [input], deps);
  } else if (input.type === "background") {
    await setBackground(plan, input, deps);
  } else if (input.type === "funds") {
    await setFunds(plan, input, deps);
  } else if (input.type === "adjust") {
    await adjust(plan, input, deps);
  } else if (input.type === "pin") {
    pin(plan, input);
  } else if (input.type === "drop_letter") {
    await dropLetter(plan, input, deps);
  } else if (input.type === "loan_questions") {
    await loanQuestions(plan, deps);
  } else if (input.type === "retry") {
    await retryUnavailable(plan, deps);
  } else if (input.type === "back") {
    goBack(plan);
  } else if (input.type === "message" || input.type === "field" || input.type === "choice") {
    if (input.type === "message" && (plan.profile.consent.consent_level || 0) >= 1)
      plan.transcript.push({ role: "user", text: String(input.text || "").slice(0, 2000) }); // 同意前打的字不留
    await onMessage(plan, input, deps);
  }
  return plan.transcript.slice(start);
}

// 畫面上只給 grant_ai（一律用 AI，2026-12-19 定案）；grant_form 留給測試與不靠模型的流程，grant 是審查要求補授權時用。
const LEVEL1_GRANTS = ["grant_ai", "grant_form", "grant"];

async function onConsent(plan, input, deps) {
  if (input.level === 1) {
    if (input.choice !== "refuse" && LEVEL1_GRANTS.indexOf(input.choice) === -1) {
      return say(plan, "沒有收到你的選擇，請在上面的選項按一個。");
    }
    if (input.choice === "refuse") {
      plan.state = "PRESENT";
      say(plan, "了解，不做個人化規劃。你可以在「詳細資料」看公開的學程與成本資料。");
      return;
    }
    grantLevel(plan, 1, input.choice === "grant" ? undefined : input.choice === "grant_ai");
    plan.state = "PROFILE";
    trace(plan, "consent", { level: 1, ai: plan.use_model });
    await continueProfile(plan, deps);
    return;
  }
  if (input.level === 2) {
    if ((plan.profile.consent.consent_level || 0) < 1)
      return say(plan, "要先同意我們用你的學校和成績資料，才能往下談錢的部分。");
    if (input.choice !== "refuse" && input.choice !== "grant")
      return say(plan, "沒有收到你的選擇，請在上面的選項按一個。");
    if (input.choice === "refuse") {
      plan.level2 = "refused";
      say(plan, "好，那只幫你挑學校、列公開費用，不算還差多少和貸款。");
    } else {
      plan.level2 = "granted";
      grantLevel(plan, 2);
      trace(plan, "consent", { level: 2 });
    }
    plan.state = "PROFILE";
    await continueProfile(plan, deps);
  }
}

async function onMessage(plan, input, deps) {
  const model = modelFor(plan, deps);
  // 還沒同意 Level 1（或已拒絕）：不收任何資料、不開始規劃
  if ((plan.profile.consent.consent_level || 0) < 1) {
    if (plan.state === "CONSENT")
      return say(plan, "開始之前要先請你選擇資料怎麼使用，請在下面按一個選項。", { ui: LEVEL1_CARD });
    return say(plan, "你選了不同意，所以不做個人化規劃。想重新開始的話，按右上角「重新開始」。");
  }
  if (plan.state === "PROFILE" || plan.state === "CONSENT") {
    if (input.type === "message" && wantsHuman(String(input.text || ""))) return toHuman(plan, "你要求轉真人專員");
    if (input.type === "choice") {
      const picked = choicePatch(plan, input.path, input.value);
      if (!picked) return say(plan, "這個答案我看不懂，請再選一次。", { ui: currentUi(plan) });
      Extract.deepMerge(plan.profile, onlyConsented(plan, picked.patch));
      if (picked.skip && plan.skipped.indexOf(input.path) === -1) plan.skipped.push(input.path);
    } else if (input.type === "field") {
      if (!fieldAllowed(plan, input.path, input.value))
        return say(plan, "這個欄位不能這樣填，請用數字（台幣），或直接用說的告訴我。");
      Extract.deepMerge(
        plan.profile,
        onlyConsented(plan, Extract.sanitizePatch(setField(input.path, input.value)))
      );
    } else {
      let ex;
      try {
        ex = await Extract.extract(withoutMoney(plan, input.text), {
          model: model,
          known: knownForModel(plan),
          asked: plan.asked.join("、"),
          askingPath: plan.asked[0],
          alsoPaths: missingPaths(plan),
        });
      } catch (err) {
        trace(plan, "extract_failed", err.message);
        ex = Extract.ruleExtract(input.text, plan.asked[0], missingPaths(plan));
      }
      Extract.deepMerge(plan.profile, onlyConsented(plan, ex.patch));
      plan.skipped = Array.from(new Set(plan.skipped.concat(ex.skipped)));
      plan.unclear = ex.unclear;
    }
    plan.state = "PROFILE";
    await continueProfile(plan, deps);
    return;
  }
  if (["PRESENT", "HUMAN"].indexOf(plan.state) !== -1) {
    let intent;
    try {
      intent = await classify(plan, withoutMoney(plan, input.text || ""), model);
    } catch (err) {
      intent = { intent: "other" };
    }
    if (intent.intent === "human") return toHuman(plan, "你要求轉真人專員");
    if (intent.intent === "insurance_report") return insuranceReport(plan, intent.insurance, deps);
    if (intent.intent === "question") {
      try {
        return await answer(plan, withoutMoney(plan, intent.question || input.text), deps);
      } catch (err) {
        trace(plan, "answer_failed", err.message);
        return say(plan, "暫時無法回覆，請換個方式再問一次。");
      }
    }
    if (intent.intent === "revise") return revise(plan, input.text, deps);
    return say(plan, "這句我沒有聽懂，換個說法再跟我說一次", { shrug: true });
  }
}

module.exports = {
  propose: propose,
  advise: advise,
  listen: listen,
  refresh: refresh,
  whatChanged: whatChanged,
  addNotes: addNotes,
  dropNote: dropNote,
  createPlan: createPlan,
  writeNotes: writeNotes,
  handle: handle,
  runPipeline: runPipeline,
  withoutMoney: withoutMoney,
  whatIf: whatIf,
  level2Granted: level2Granted,
  readDocument: readDocument,
  DocumentError: Doc.DocumentError,
  loanExample: loanExample,
  lastCard: lastCard,
  knownAbout: knownAbout,
  discardDocument: function (plan, id) {
    if (Object.prototype.hasOwnProperty.call(plan.proposals, id)) delete plan.proposals[id];
  },
  toSaved: toSaved,
  fromSaved: fromSaved,
  summaryOfProfile: summaryOfProfile,
};
