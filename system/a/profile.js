"use strict";

const Contract = require("../contract.js");
const { CONSENT_DAYS, addDays, level2Granted, say, trace } = require("./session.js");
// ---------- INTAKE 與 CONSENT ----------

const LEVEL1_CARD = {
  type: "consent",
  level: 1,
  options: [
    {
      id: "grant_ai",
      label: "好，開始",
      note: "你打的字會交給 Anthropic 在美國的 AI 模型幫忙聽懂、寫說明；所有數字都由程式算，不是 AI 猜的",
    },
    { id: "refuse", label: "先不要", note: "只能看公開的學校和費用資料，不幫你個人化規劃" },
  ],
};

function intakeMessages(plan) {
  return [
    say(
      plan,
      "嗨，我是小柴。我會先問你幾個問題，再請貓頭鷹幫你挑學校、松鼠算錢、信鴿比付款方式，最後烏龜檢查一遍才給你看。目前只做英國的資料科學、資訊、商業分析碩士。"
    ),
    say(
      plan,
      "開始前先跟你說資料怎麼用：你的學校、成績和想讀什麼，只用來幫你挑學校、看獎學金。之後要算錢的時候，會再問你一次能不能用你的財務資料。資料只用在這次規劃、不拿去行銷，180 天後自動失效，隨時可以撤回。",
      { ui: LEVEL1_CARD }
    ),
  ];
}

function grantLevel(plan, level, ai) {
  const c = plan.profile.consent;
  c.consent_level = Math.max(c.consent_level || 0, level);
  c.consent_expires_at = addDays(CONSENT_DAYS);
  if (ai !== undefined) {
    c.uses_offshore_model = !!ai;
    plan.use_model = !!ai;
  }
}

// ---------- PROFILE：追問 ----------

function questionText(qs) {
  return qs
    .map(function (q) {
      return q.ask;
    })
    .join("\n");
}

async function askNext(plan, deps) {
  // 非必要的題目問兩次還沒有答案，就當學生跳過（C 會把缺的列入 assumptions），不卡住整個流程。
  Contract.missing(plan.profile, { skipped: plan.skipped }).forEach(function (q) {
    if (q.tier !== "required" && (plan.attempts[q.path] || 0) >= 2 && plan.skipped.indexOf(q.path) === -1)
      plan.skipped.push(q.path);
  });
  const opts = { skipped: plan.skipped, loan: plan.need_loan };
  let qs = plan.only_letters
    ? Contract.missing(plan.profile, opts).filter(function (q) {
        return q.when === "loan";
      })
    : Contract.nextQuestions(plan.profile, opts);
  // 必要欄位齊了：試算需要的欄位要先有 Level 2 授權才問。
  if (
    qs.length &&
    qs[0].tier !== "required" &&
    qs[0].tier !== "helpful" &&
    plan.profile.consent.consent_level < 2
  ) {
    if (plan.level2 === "not_asked" || plan.level2 === "asked") return askLevel2(plan); // 還沒選就再出一次同意卡，不先問財務問題
    if (plan.level2 === "refused")
      qs = qs.filter(function (q) {
        return !/^finance\.(own_funds|family_support|family_income|expected_monthly)/.test(q.path);
      });
  }
  if (qs.length && qs[0].tier === "optional") qs = []; // 選填的不主動追問，結果出來後再看要不要補
  qs = qs.slice(0, 1); // 一個畫面只問一題；學生一句話答了好幾題時，AI 會一起聽進去，後面就不再問
  if (!qs.length) return null;
  plan.rounds += 1;
  plan.asked = qs.map(function (q) {
    return q.path;
  });
  qs.forEach(function (q) {
    plan.attempts[q.path] = (plan.attempts[q.path] || 0) + 1;
  });
  trace(plan, "ask", plan.asked);
  return say(
    plan,
    questionText(qs), // 題目是固定的短句，不請 AI 改寫：每題省下幾秒等待
    {
      ui: {
        type: "questions",
        fields: qs.map(function (q) {
          return { path: q.path, label: q.label, ask: q.ask };
        }),
      },
    }
  );
}

function askLevel2(plan) {
  plan.level2 = "asked";
  plan.state = "CONSENT";
  return say(
    plan,
    "學校問完了，要順便算錢夠不夠嗎？會問你有多少存款、有沒有其他支援；之後要看貸款，才會再問家庭年收入和希望月薪。這些和算出來的金額會交給 AI 寫說明，只用在這次試算，不會拿去審核貸款或行銷。",
    {
      ui: {
        type: "consent",
        level: 2,
        options: [
          { id: "grant", label: "可以，幫我算錢" },
          { id: "refuse", label: "先不要，只看學校和公開費用" },
        ],
      },
    }
  );
}

const FIELD_NAMES = {
  "data science": "資料科學",
  "computer science": "資訊科學",
  "business analytics": "商業分析",
  "artificial intelligence": "人工智慧",
  statistics: "統計",
};
function intakeText(intake) {
  const m = String(intake).match(/^(\d{4})-(\d{2})$/);
  return m ? m[1] + " 年 " + Number(m[2]) + " 月" : String(intake);
}

/** 「我的文件」與各頁預填用：目前已知的背景，和哪些是從文件來的。 */
function knownAbout(plan) {
  const a = plan.profile.academic || {},
    g = plan.profile.goal || {},
    t = a.language_test,
    f = level2Granted(plan) ? plan.profile.finance || {} : {};
  return {
    university: a.university || null,
    department: a.department || null,
    scale: a.grade_scale || null,
    number: a.grade_scale === "100" ? a.percentage_avg : a.gpa != null ? a.gpa : null,
    percentage: a.grade_scale !== "100" && a.percentage_avg != null ? a.percentage_avg : null,
    school: [a.university, a.department].filter(Boolean).join(" ") || null,
    grade:
      [
        a.gpa != null ? "GPA " + a.gpa + "／" + a.grade_scale : null,
        a.percentage_avg != null ? "平均 " + a.percentage_avg : null,
      ]
        .filter(Boolean)
        .join("，") || null,
    language: t
      ? (t.type === "TOEFL" ? "托福" : "雅思") + " " + (t.type === "IELTS" ? Number(t.score).toFixed(1) : t.score)
      : null,
    field_tags: g.field_tags || null,
    intake: g.intake || null,
    own_twd: f.own_funds_twd === undefined ? null : f.own_funds_twd,
    support_twd: f.family_support_twd === undefined ? null : f.family_support_twd,
    budget_twd: f.budget_cap_twd === undefined ? null : f.budget_cap_twd,
    docs: {
      transcript: plan.docs.transcript || null,
      language: plan.docs.language || null,
      letters: Object.keys(plan.offers).map(function (id) {
        return { program_id: id, school: plan.offers[id].school_name_zh || null, at: plan.offers[id].at };
      }),
    },
  };
}

function summaryOfProfile(p) {
  const a = p.academic || {},
    g = p.goal || {},
    f = p.finance || {};
  return [
    a.university && a.department ? a.university + " " + a.department : null,
    a.percentage_avg != null
      ? "平均 " + a.percentage_avg + " 分"
      : a.gpa != null
        ? "GPA " + a.gpa + "／" + a.grade_scale
        : null,
    g.field_tags
      ? "想讀 " +
        g.field_tags
          .map(function (t) {
            return FIELD_NAMES[t] || t;
          })
          .join("、")
      : null,
    g.intake ? intakeText(g.intake) + "入學" : null,
    f.budget_cap_twd != null
      ? "預算上限 NT$" + f.budget_cap_twd.toLocaleString("en-US")
      : f.budget_open
        ? "預算還沒決定"
        : null,
  ]
    .filter(Boolean)
    .join("，");
}

function missingPaths(plan) {
  return Contract.missing(plan.profile, { loan: true }).map(function (q) {
    return q.path;
  });
}

// 規則模式能在卡住時用「說的」補上的項目，給學生的回答範例。
const STUCK_EXAMPLES = {
  "goal.countries": "英國",
  "goal.field_tags": "資料科學",
  "goal.intake": "2027 年 9 月入學",
  "finance.budget_cap_twd": "預算 260 萬",
};

function setField(path, value) {
  const patch = {};
  const parts = path.split(".");
  let t = patch;
  parts.slice(0, -1).forEach(function (k) {
    t[k] = {};
    t = t[k];
  });
  t[parts[parts.length - 1]] = value;
  return patch;
}

module.exports = {
  LEVEL1_CARD,
  STUCK_EXAMPLES,
  askNext,
  grantLevel,
  intakeMessages,
  knownAbout,
  missingPaths,
  setField,
  summaryOfProfile,
};
