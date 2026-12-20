// 每次重新規劃都建立新的清單、草稿和對話佇列，避免帶入上一份規劃。
function emptyPlan() {
  return {
    planId: null,
    busy: false,
    saved: false,
    opening: null,
    reopen: null,
    result: null,
    known: null,
    trace: [],
    // 等待學生確認的金額只放 early，確認後才合併進 draft。
    draft: {},
    early: null,
    asking: null,
    docs: [],
    later: [],
    memo: [],
    // 目前選取的課程、方案、限制條件及這份計畫的試算快取。
    focus: null,
    loans: {},
    crews: {},
    wish: "",
    before: null,
    carry: null,
    told: {},
    introduced: false,
    cardNode: null,
    speaking: Promise.resolve(),
  };
}

// 分頁層級的能力與動畫狀態保留到重整。turnNo 用來忽略舊請求的回應。
export const app = {
  ...emptyPlan(),
  turnNo: 0,
  modelReady: true,
  schools: [],
  homeError: null,
  petTimer: null,
  fresh: null,
  holdUntil: 0,
};

export function resetPlan() {
  Object.assign(app, emptyPlan());
  app.turnNo++;
}
