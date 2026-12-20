/**
 * 記住結果（原稿 A 的長期記憶）：只有學生自己按「記住這次結果」才存，存在這台電腦的 .plans/ 資料夾（不進 git、網頁讀不到）。
 * 授權 180 天到期就刪；學生按「刪掉我的資料」立刻刪。一份規劃一個檔，檔名是 128 位元隨機編號。
 */
"use strict";

const fs = require("fs");
const path = require("path");
const A = require("../system/a/agent.js");

const DIR = process.env.PLAN_DIR || path.join(__dirname, "..", ".plans");
const ID = /^p-[0-9a-f]{32}$/; // 編號只能長這樣：擋掉 ../ 這類想讀別的檔案的路徑

function fileOf(id) {
  return ID.test(String(id)) ? path.join(DIR, id + ".json") : null;
}

/** 存檔：先寫暫存檔再換名，寫到一半當掉也不會留下壞檔。權限只給這台電腦目前的使用者。 */
function save(plan) {
  const file = fileOf(plan.plan_id),
    out = A.toSaved(plan);
  if (!file || !out) return false;
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(file + ".tmp", JSON.stringify(out), { mode: 0o600 });
  fs.renameSync(file + ".tmp", file);
  return true;
}

function load(id, today) {
  const file = fileOf(id);
  if (!file) return null;
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    return null;
  }
  if (!raw || raw.plan_id !== id) return null;
  let plan = null;
  try {
    plan = A.fromSaved(raw, today);
  } catch (err) {
    /* 檔案被改壞：當成沒有 */
  }
  if (!plan) remove(id); // 過期或格式不對：留著也沒用，直接刪
  return plan;
}

function remove(id) {
  const file = fileOf(id);
  if (!file) return;
  [file, file + ".tmp"].forEach(function (f) {
    fs.rmSync(f, { force: true });
  });
}

/** 到期的刪掉，不用等學生回來。 */
function sweep(today) {
  let names = [];
  try {
    names = fs.readdirSync(DIR);
  } catch (err) {
    return;
  }
  const now = today || new Date().toISOString().slice(0, 10);
  names
    .filter(function (n) {
      return ID.test(n.replace(/\.json(\.tmp)?$/, ""));
    })
    .forEach(function (n) {
      try {
        if (/\.tmp$/.test(n) || !(JSON.parse(fs.readFileSync(path.join(DIR, n), "utf8")).expires_at >= now))
          fs.rmSync(path.join(DIR, n), { force: true });
      } catch (err) {
        fs.rmSync(path.join(DIR, n), { force: true });
      }
    });
}

module.exports = { save: save, load: load, remove: remove, sweep: sweep, DIR: DIR };
