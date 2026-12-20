const CREW = {
  A: { kind: "shiba", name: "小柴", open: "問小柴" },
  B: { kind: "owl", name: "貓頭鷹", open: "選校清單", work: "比對入學門檻" },
  C: { kind: "squirrel", name: "松鼠", open: "費用明細", work: "試算總費用" },
  D: { kind: "pigeon", name: "信鴿", open: "付款方式", work: "比較付款方式" },
  E: { kind: "turtle", name: "烏龜", open: "注意事項", work: "核對內容" },
};
const TIER = { safety: "保底", match: "適中", reach: "夢幻", pending: "待確認" };
const TIER_HINT = {
  safety: "高於門檻 8 分以上",
  match: "高於門檻 3 到 8 分",
  reach: "剛達門檻",
  pending: "門檻未公布",
};
const FIELDS = [
  ["資料科學", "data science"],
  ["資訊科學", "computer science"],
  ["商業分析", "business analytics"],
  ["人工智慧", "artificial intelligence"],
];
const SCALES = [
  ["百分制", "100", "例如 82"],
  ["GPA 4.3", "4.3", "例如 3.6"],
  ["GPA 4.0", "4.0", "例如 3.4"],
];
const INTAKES = [
  ["2027 年 9 月", "2027-09"],
  ["2028 年 9 月", "2028-09"],
];

// 只有想看貸款補助時才會問的兩題
const Q = {
  "finance.family_income_band": {
    why: "用於判斷教育部留學貸款的申請資格與利息補助",
    picks: [
      ["114 萬以下", "<=114萬"],
      ["超過 114 萬至 120 萬", "114-120萬"],
      ["超過 120 萬至 200 萬", "120-200萬"],
      ["超過 200 萬", ">200萬"],
    ],
  },
  "finance.expected_monthly_income_twd": {
    why: "用於評估畢業後的還款負擔",
    money: true,
    picks: [
      ["4 萬", 40000],
      ["5 萬", 50000],
      ["6 萬", 60000],
      ["8 萬", 80000],
    ],
  },
};

export { CREW, FIELDS, INTAKES, Q, SCALES, TIER, TIER_HINT };
