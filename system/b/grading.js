// 引導版和對話版共用的成績換算與分層，無需伺服器或 AI。
(function (root) {
  "use strict";
  const TIER_REACH = "reach"; // 夢幻
  const TIER_MATCH = "match"; // 適中
  const TIER_SAFETY = "safety"; // 保底
  // 給學生看的說法：「保底」像保證錄取、「夢幻」看不懂，改成白話（原稿的夢幻／適中／保底）
  const TIER_LABEL = { reach: "夢幻", match: "適中", safety: "保底", pending: "待確認" };
  // 原稿 B「三層分級怎麼分」：差距 0 到未滿 3 分夢幻、3 到未滿 8 分適中、8 分以上保底（界線是初始假設）。
  const TIER_BOUNDS = { match: 3, safety: 8 };
  function clean(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/[\s（）()．.,、\-_'’&]/g, "")
      .replace(/臺/g, "台")
      .replace(/^(國立|私立)/, "");
  }

  /** 把學生寫的學校名稱（政大、國立政治大學、NCCU）對到名單上的正式名稱；對不到回 null，不猜。 */
  function normalizeUniversity(name, universities) {
    if (!name) return null;
    const key = clean(name);
    for (const u of universities || []) {
      const names = [u.name_zh, u.name_en].concat(u.aliases || []);
      if (
        names.some(function (n) {
          return clean(n) === key;
        })
      )
        return u;
    }
    return null;
  }

  function sameInstitution(entry, uni, rawName) {
    const target = uni ? [uni.name_zh, uni.name_en].concat(uni.aliases || []) : [rawName];
    const names = [entry.institution_zh, entry.institution_en].concat(entry.aliases || []).filter(Boolean);
    return names.some(function (n) {
      return target.some(function (t) {
        return t && clean(t) === clean(n);
      });
    });
  }

  /**
   * convert_grade：查「目標學校 × 就讀學校」分級表，算出是否達門檻、差幾分。
   * 只用百分制比較；學生只有 GPA 而學校沒公布 GPA 對照時，回 need_percentage（原稿：4.3 制要另給百分制平均，沒有就標待確認）。
   */
  function convertGrade(academic, schoolId, requiredClass, data) {
    const list = (data.gradeTiers || []).find(function (row) {
      return row.school_id === schoolId;
    });
    if (!list) return { status: "no_list", note: "查不到這所學校對台灣學生的成績門檻，需向學校確認" };
    const source = { source_url: list.source_url, updated_at: list.updated_at, list_year: list.list_year };
    // 只有最低 GPA 的學校（例如「GPA 3.0／4.0 才會被考慮」）：同制度才比較，不自行換算；也沒有分層門檻。
    if (list.type === "gpa_min") {
      const scale = String(academic.grade_scale || "");
      if (academic.gpa === null || academic.gpa === undefined || scale !== list.gpa_scale) {
        return Object.assign(
          {
            status: "need_same_scale",
            note:
              "該校最低門檻為 GPA " +
              Number(list.min_gpa).toFixed(1) +
              "／" +
              list.gpa_scale +
              "，與你的計分方式不同，需向學校確認",
          },
          source
        );
      }
      if (academic.gpa < list.min_gpa)
        return Object.assign(
          {
            status: "ok",
            meets: false,
            gpa_rule: true,
            threshold: list.min_gpa,
            student_pct: academic.gpa,
            degree_class: "GPA",
            gap: Math.round((academic.gpa - list.min_gpa) * 100) / 100,
          },
          source
        );
      return Object.assign(
        {
          status: "gpa_min_met",
          note:
            "已達該校最低門檻 GPA " +
            Number(list.min_gpa).toFixed(1) +
            "／" +
            list.gpa_scale +
            "，但無法區分保底、適中或夢幻" +
            (list.note ? "（" + list.note + "）" : ""),
        },
        source
      );
    }
    // 只用 GPA 門檻、分國立與私立（例如 2:1 要 4.3 制 3.1／3.2）：同制度才比較，不換算；沒有分層門檻，三層待確認。
    if (list.type === "gpa_table") {
      const cls = requiredClass === "2:2" ? "2:2" : "2:1";
      const scale = String(academic.grade_scale || "");
      const byScale = (list.gpa && list.gpa[cls] && list.gpa[cls][scale]) || null;
      if (!byScale || academic.gpa === null || academic.gpa === undefined) {
        return Object.assign(
          { status: "need_same_scale", note: "該校僅公布 GPA 門檻，補上 GPA 後即可比對" },
          source
        );
      }
      const uniRow = normalizeUniversity(academic.university, data.universities);
      const kind = uniRow ? (/^國立/.test(uniRow.name_zh) ? "national" : "private") : null;
      if (!kind)
        return Object.assign(
          { status: "need_same_scale", note: "對不到你的學校是國立或私立，GPA 門檻待確認" },
          source
        );
      const need = byScale[kind];
      if (academic.gpa < need)
        return Object.assign(
          {
            status: "ok",
            meets: false,
            gpa_rule: true,
            threshold: need,
            student_pct: academic.gpa,
            degree_class: cls,
            gap: Math.round((academic.gpa - need) * 100) / 100,
          },
          source
        );
      return Object.assign(
        {
          status: "gpa_min_met",
          note:
            "已達該校對" +
            (kind === "national" ? "國立" : "私立") +
            "大學的 GPA 門檻 " +
            need +
            "，但無法區分保底、適中或夢幻",
        },
        source
      );
    }
    // 只公布一個範圍、依畢業學校而定（例如 2:1 要 75%–80%）：達上限照差距分層；落在範圍內可申請但標依學校而定；低於下限不符。
    if (list.type === "range") {
      const cls = requiredClass === "2:2" ? "2:2" : "2:1";
      const r = list.ranges && list.ranges[cls];
      if (!r) return Object.assign({ status: "no_threshold", note: "學校沒有公布 " + cls + " 的範圍" }, source);
      const pct = academic.percentage_avg;
      if (pct === null || pct === undefined)
        return Object.assign(
          { status: "need_percentage", note: "需要百分制平均才能比較，本站不自行把 GPA 換算成百分制" },
          source
        );
      if (pct < r.min)
        return Object.assign(
          {
            status: "ok",
            meets: false,
            threshold: r.min,
            student_pct: pct,
            degree_class: cls,
            gap: Math.round((pct - r.min) * 10) / 10,
          },
          source
        );
      const gap = Math.round((pct - r.max) * 10) / 10;
      return Object.assign(
        {
          status: "ok",
          meets: true,
          threshold: r.max,
          threshold_min: r.min,
          student_pct: pct,
          degree_class: cls,
          gap: gap,
          in_range: pct < r.max,
          range_note:
            pct < r.max ? "落在學校公布的 " + r.min + "%–" + r.max + "% 範圍內，實際門檻依你的畢業學校而定" : null,
        },
        source
      );
    }
    const uni = normalizeUniversity(academic.university, data.universities);
    const entry = (list.entries || []).find(function (e) {
      return sameInstitution(e, uni, academic.university);
    });
    if (!entry) {
      if (list.unlisted === "not_accepted")
        return Object.assign(
          { status: "not_listed", note: "該校的台灣認可名單未列入你的學校，不受理申請" },
          source
        );
      return Object.assign(
        { status: "not_listed_unknown", note: "就讀學校不在名單上，名單沒寫怎麼處理，需向學校確認" },
        source
      );
    }
    const cls = requiredClass === "2:2" ? "2:2" : "2:1";
    const threshold = cls === "2:2" ? entry.pct_22 : entry.pct_21;
    if (threshold === null || threshold === undefined)
      return Object.assign({ status: "no_threshold", note: "名單上沒有 " + cls + " 的門檻" }, source);
    const pct = academic.percentage_avg;
    if (pct === null || pct === undefined)
      return Object.assign(
        {
          status: "need_percentage",
          threshold: threshold,
          degree_class: cls,
          note: "需要百分制平均才能比較，本站不自行把 GPA 換算成百分制",
        },
        source
      );
    const gap = Math.round((pct - threshold) * 10) / 10;
    return Object.assign(
      { status: "ok", threshold: threshold, degree_class: cls, student_pct: pct, gap: gap, meets: gap >= 0 },
      source
    );
  }

  /** 分三層。差距＝學生平均減門檻；核心科目平均低於整體平均時降一層。 */
  function tierOf(grade, academic) {
    if (!grade || grade.status !== "ok") return "pending";
    if (!grade.meets) return null;
    let tier =
      grade.gap >= TIER_BOUNDS.safety ? TIER_SAFETY : grade.gap >= TIER_BOUNDS.match ? TIER_MATCH : TIER_REACH;
    const core = academic.core_course_avg;
    if (
      typeof core === "number" &&
      typeof academic.percentage_avg === "number" &&
      core < academic.percentage_avg
    ) {
      tier = tier === TIER_SAFETY ? TIER_MATCH : TIER_REACH;
    }
    return tier;
  }

  const grading = { TIER_LABEL, TIER_BOUNDS, normalizeUniversity, convertGrade, tierOf };
  if (typeof module === "object" && module.exports) module.exports = grading;
  else root.ShibaGrading = grading;
})(globalThis);
