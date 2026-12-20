import { INTAKES } from "./config.js";
import { app } from "./state.js";

// 記住：只在這台電腦的瀏覽器留一組編號，資料在本機伺服器的檔案裡
function rememberedAll(add) {
  try {
    if (add === null) localStorage.removeItem("shiba-plan");
    else if (add)
      localStorage.setItem(
        "shiba-plan",
        window.ShibaTools.savedIds(localStorage.getItem("shiba-plan"), add).join(",")
      );
    return window.ShibaTools.savedIds(localStorage.getItem("shiba-plan"));
  } catch (e) {
    return [];
  }
}
function remembered(id) {
  return rememberedAll(id).pop() || null;
} // 最近記住的那一份
function forgetId(id) {
  var rest = rememberedAll().filter(function (x) {
    return x !== id;
  });
  rememberedAll(null);
  rest.forEach(rememberedAll);
}
/** 這個分頁正在看的那一份：重新整理會自動接回；關掉分頁就沒有了。 */
function here(id) {
  try {
    if (id === null) sessionStorage.removeItem("shiba-now");
    else if (id) sessionStorage.setItem("shiba-now", id);
    return sessionStorage.getItem("shiba-now");
  } catch (e) {
    return null;
  }
}
function mix(next) {
  // 選了哪條路：這個分頁記得；按了「儲存計畫」才跟著留在這台電腦
  try {
    if (next === null) {
      sessionStorage.removeItem("shiba-mix");
      localStorage.removeItem("shiba-mix");
      return { loan: 0, award: "", save: 0 };
    }
    if (next) {
      sessionStorage.setItem("shiba-mix", JSON.stringify(next));
      if (app.saved) localStorage.setItem("shiba-mix", JSON.stringify(next));
      return next;
    }
    var m = JSON.parse(
      sessionStorage.getItem("shiba-mix") || (app.saved && localStorage.getItem("shiba-mix")) || "{}"
    );
    return {
      visaDate: /^\d{4}-\d{2}-\d{2}$/.test(m.visaDate) ? m.visaDate : undefined,
      proofDate: /^\d{4}-\d{2}-\d{2}$/.test(m.proofDate) ? m.proofDate : undefined,
      loan: Math.min(120, Math.max(0, Number(m.loan) || 0)),
      award: typeof m.award === "string" ? m.award : "",
      save: Math.min(3, Math.max(0, Math.round(Number(m.save) || 0))),
      pick: typeof m.pick === "string" ? m.pick : "",
      intake: INTAKES.some(function (t) {
        return t[1] === m.intake;
      })
        ? m.intake
        : undefined,
    };
  } catch (err) {
    return next || { loan: 0, award: "", save: 0 };
  }
}

export { forgetId, here, mix, remembered, rememberedAll };

// 只離開這個分頁的規劃，不刪除學生已經儲存的方案。
export function leavePlan() {
  try {
    sessionStorage.removeItem("shiba-mix");
  } catch (e) {
    /* 無法儲存時仍可使用 */
  }
  here(null);
}
