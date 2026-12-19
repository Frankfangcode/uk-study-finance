#!/usr/bin/env node
/**
 * 官網資料檢查（原稿 B 第四節：爬取 → 比對 → 有變動才送審 → 人工核可）。
 *   node data/tools/check-official.js                 查英國政府費用＋前 3 所學校的學費
 *   node data/tools/check-official.js glasgow exeter  只查指定的學校；加 all 查全部
 * 做法：把資料表裡的數字拿去官網頁面上找。找得到＝沒變；找不到（可能變了，或頁面沒直接寫金額）＝寫進待審清單 .review/queue.json，
 *   由人打開網址確認後再改資料。這支程式不會自己改資料表，也不會自動定時跑。
 * 規矩：只連資料表裡已有的官方網址、遵守 robots.txt、每次間隔 2 秒、不登入、不存整頁內容。
 */
"use strict";

const fs = require("fs");
const path = require("path");

const DIR = path.join(__dirname, "..");
const AGENT = "uk-study-finance-checker";
const GAP_MS = 2000;

/** robots.txt：看對所有人（*）或對我們的規則，路徑最長的那一條算數；一樣長時以允許為準。 */
function allowedBy(robots, pathname) {
  let group = [], mine = null, star = null, last = "";
  String(robots || "").split(/\r?\n/).forEach(function (line) {
    const m = line.replace(/#.*/, "").match(/^\s*([A-Za-z-]+)\s*:\s*(.*?)\s*$/);
    if (!m) return;
    const key = m[1].toLowerCase(), value = m[2];
    if (key === "user-agent") {
      if (last !== "user-agent") group = [];
      if (value === "*") star = star ? (group = star) : group;
      else if (AGENT.indexOf(value.toLowerCase()) === 0 && value) mine = mine ? (group = mine) : group;
    } else if (key === "allow" || key === "disallow") group.push({ ok: key === "allow", path: value });
    last = key;
  });
  let best = null;
  (mine || star || []).forEach(function (r) {
    if (!r.path) return;
    const re = new RegExp("^" + r.path.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\$$/, "\u0000").replace(/\$/g, "\\$").replace("\u0000", "$"));
    if (re.test(pathname) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.ok))) best = r;
  });
  return !best || best.ok;
}

function textOf(html) {
  return String(html).replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&pound;|&#163;|&#xa3;/gi, "£").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ");
}

/** 頁面上有沒有這個英鎊金額：「£34,815」「£34815」「34,815.00」都算；「134,815」不算。 */
function hasAmount(text, amount) {
  const plain = String(amount), comma = amount.toLocaleString("en-GB");
  const before = amount < 1000 ? "£\\s?" : "(^|[^\\d.,])"; // 三位數太容易剛好出現在別的地方，要有 £ 才算
  return [plain, comma].some(function (n) { return new RegExp(before + n.replace(/[.]/g, "\\.") + "(?:\\.00)?(?![\\d]|,\\d)").test(text); });
}
/** 找不到時，把頁面上同一個量級的英鎊金額列出來，方便人工確認；不替人決定哪個才對。 */
function nearby(text, amount) {
  const out = [];
  (text.match(/£\s?\d[\d,]*(?:\.\d+)?/g) || []).forEach(function (t) { const n = Number(t.replace(/[£,\s]/g, "")); if (n >= amount * 0.7 && n <= amount * 1.5 && out.indexOf(n) === -1) out.push(n); });
  return out.slice(0, 6);
}

function targets(args) {
  const programs = JSON.parse(fs.readFileSync(path.join(DIR, "programs.json"), "utf8")), params = JSON.parse(fs.readFileSync(path.join(DIR, "cost_params.json"), "utf8"));
  const gov = [["倫敦每月生活費", params.living_monthly_gbp.london], ["倫敦以外每月生活費", params.living_monthly_gbp.outside_london], ["學生簽證費", params.visa_fee_gbp], ["英國健保每年", params.ihs_per_year_gbp]].map(function (x) { return { what: x[0], amount: x[1].amount, url: x[1].source_url, updated_at: x[1].updated_at }; });
  const ids = args.filter(function (a) { return a !== "all"; });
  const order = Array.from(new Set(programs.map(function (p) { return p.school_id; })));
  const schools = args.indexOf("all") !== -1 ? order : ids.length ? ids : order.slice(0, 3);
  const unknown = ids.filter(function (id) { return order.indexOf(id) === -1; });
  if (unknown.length) throw new Error("沒有這些學校：" + unknown.join("、") + "。可以用：" + order.join("、"));
  return gov.concat(programs.filter(function (p) { return schools.indexOf(p.school_id) !== -1 && p.tuition && p.tuition.amount != null; }).map(function (p) { return { what: p.school_name_zh + " " + p.program_name_zh + " 學費", program_id: p.program_id, amount: p.tuition.amount, url: p.tuition.source_url, updated_at: p.tuition.updated_at }; }));
}

async function main(args) {
  const list = targets(args), robots = {}, pages = {}, results = [];
  let last = 0;
  async function get(url) {
    await new Promise(function (r) { setTimeout(r, Math.max(0, last + GAP_MS - Date.now())); });
    last = Date.now();
    return fetch(url, { headers: { "User-Agent": AGENT }, redirect: "follow", signal: AbortSignal.timeout(20000) });
  }
  for (const t of list) {
    const u = new URL(t.url);
    let status, found = [];
    try {
      if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("網址不對");
      if (!(u.origin in robots)) { const r = await get(u.origin + "/robots.txt"); robots[u.origin] = r.ok ? await r.text() : r.status >= 500 ? "User-agent: *\nDisallow: /" : ""; }
      if (!allowedBy(robots[u.origin], u.pathname + u.search)) status = "不給程式讀";
      else {
        if (!(t.url in pages)) { /* 被轉到別的網站時，也照那邊的規定 */ const r = await get(t.url), end = new URL(r.url || t.url);
          if (!(end.origin in robots)) { const b = await get(end.origin + "/robots.txt"); robots[end.origin] = b.ok ? await b.text() : b.status >= 500 ? "User-agent: *\nDisallow: /" : ""; }
          pages[t.url] = r.ok && allowedBy(robots[end.origin], end.pathname + end.search) ? textOf(await r.text()) : null; }
        if (pages[t.url] === null) status = "打不開";
        else if (hasAmount(pages[t.url], t.amount)) status = "沒變";
        else { found = nearby(pages[t.url], t.amount); status = found.length ? "可能變了" : "頁面沒寫金額"; }
      }
    } catch (err) { status = "打不開"; }
    results.push(Object.assign({}, t, { status: status, page_amounts: found }));
    console.log(status + "　" + t.what + " £" + t.amount.toLocaleString("en-GB") + (found.length ? "（頁面上有 " + found.map(function (n) { return "£" + n.toLocaleString("en-GB"); }).join("、") + "）" : ""));
  }
  const todo = results.filter(function (r) { return r.status !== "沒變"; });
  fs.mkdirSync(path.join(DIR, "..", ".review"), { recursive: true });
  fs.writeFileSync(path.join(DIR, "..", ".review", "queue.json"), JSON.stringify({ checked_at: new Date().toISOString(), checked: results.length, need_review: todo }, null, 1) + "\n");
  console.log("查了 " + results.length + " 個數字，" + (results.length - todo.length) + " 個沒變，" + todo.length + " 個要人看，清單在 .review/queue.json");
}

if (require.main === module) main(process.argv.slice(2)).catch(function (err) { console.error(err.message); process.exit(1); });
module.exports = { allowedBy: allowedBy, hasAmount: hasAmount, nearby: nearby, textOf: textOf };
