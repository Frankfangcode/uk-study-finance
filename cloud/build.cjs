const fs = require("node:fs");
fs.mkdirSync("public", { recursive: true });
for (const file of ["assets", "advisor", "shared", "styles.css"])
  fs.cpSync(file, "public/" + file, { recursive: true });
function update(src, dest, pairs) {
  let s = fs.readFileSync(src, "utf8");
  for (const [a, b] of pairs) {
    if (!s.includes(a)) throw Error("文案已變動 " + a);
    s = s.replace(a, b);
  }
  fs.writeFileSync(dest, s);
}
update("advisor.html", "public/index.html", [
  ["<html lang", "<html data-cloud lang"],
  ["<head>", '<head><meta name="robots" content="noindex,nofollow">'],
]);
for (const [name, pairs] of Object.entries({
  conversation: [
    [
      '"嗨，我是小柴。',
      '(app.modelReady?"嗨，我是小柴。你輸入的文字和文件會送到雲端及美國 AI 服務，請用模擬資料。":"嗨，我是小柴。目前使用基本試算，請用課堂專屬連結開啟 AI；額度用完或服務中斷時，仍可試算。請用模擬資料。")+"',
    ],
  ],
  profile: [
    [
      "保存：資料暫存 2 小時後刪除。選擇「儲存規劃」才會保留在這台電腦，最長 180 天",
      "網站會將加密計畫留在瀏覽器。未儲存的計畫閒置 2 小時失效，主動儲存最長 180 天。清除網站資料或更換瀏覽器後無法接回。",
    ],
  ],
  details: [
    ["規劃已儲存在這台電腦，同一台電腦的使用者均可開啟", "規劃已存在此瀏覽器，共用裝置請在離開前刪除"],
    ["尚未儲存，資料將於 2 小時後刪除", "本分頁的未儲存計畫閒置 2 小時失效"],
  ],
  session: [["會留在這台電腦到", "可在這個瀏覽器接回到"]],
}))
  update("advisor/" + name + ".js", "public/advisor/" + name + ".js", pairs);
