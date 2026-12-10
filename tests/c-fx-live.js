/**
 * 網站版即時匯率（modules/c/fx-live.js）：用假的 fetch 測，不連網。
 * 從 tests/acceptance.js 載入；也可以單獨跑 node tests/c-fx-live.js。
 */
var assert = require("assert");
var C = require("../modules/c/engine.js");
var L = require("../modules/c/fx-live.js");
var T = require("../modules/c/tools.js");
var V = require("../modules/c/view.js");

var ER = { result: "success", time_last_update_unix: 1797033752, rates: { TWD: 43.075061, USD: 1.33 } };
var FAWAZ = { date: "2026-12-09", gbp: { twd: 43.02635888 } };

function res(body, status) {
  return Promise.resolve({ ok: (status || 200) < 400, status: status || 200, json: function () { return Promise.resolve(body); } });
}
function fakeFetch(map, calls) {
  return function (url, opts) {
    calls && calls.push({ url: url, opts: opts });
    var h = map[url.indexOf("er-api") >= 0 ? "er" : "fawaz"];
    if (h instanceof Error) return Promise.reject(h);
    if (typeof h === "function") return h();
    return h;
  };
}
function cleanup() {
  Object.keys(C.FX_SNAPSHOTS).forEach(function (k) { if (k.indexOf("live_") === 0) delete C.FX_SNAPSHOTS[k]; });
}

var passed = 0;
var queue = [];
function check(name, fn) { queue.push({ name: name, fn: fn }); }

check("第一個來源成功：登記成今天的快照，標市場中間價、不是銀行賣出價", function () {
  var calls = [];
  return L.fetchLatest(fakeFetch({ er: res(ER), fawaz: res(FAWAZ) }, calls)).then(function (r) {
    assert.strictEqual(r.ok, true);
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(r.id, "live_" + new Date(ER.time_last_update_unix * 1000).toISOString().slice(0, 10).replace(/-/g, ""));
    assert.strictEqual(r.snapshot.rate, 43.075);
    assert.strictEqual(r.snapshot.live, true);
    assert.strictEqual(r.snapshot.provider, "ExchangeRate-API");
    assert.ok(/^https:\/\//.test(r.snapshot.sourceUrl));
    assert.ok(r.snapshot.note.indexOf("市場中間價") >= 0 && r.snapshot.note.indexOf("不是銀行賣出價") >= 0);
    assert.strictEqual(C.fxSnapshot(r.id, "GBP").rate, 43.075);
  });
});

check("只讀公開匯率：網址不帶任何查詢參數或使用者資料", function () {
  var calls = [];
  return L.fetchLatest(fakeFetch({ er: res({ result: "error" }), fawaz: res(FAWAZ) }, calls)).then(function () {
    calls.forEach(function (c) { assert.ok(c.url.indexOf("?") < 0, c.url); assert.ok(!c.opts || !c.opts.body); });
  });
});

check("第一個來源失敗就換備援來源", function () {
  return L.fetchLatest(fakeFetch({ er: res({}, 503), fawaz: res(FAWAZ) })).then(function (r) {
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.id, "live_20261209");
    assert.strictEqual(r.snapshot.rate, 43.026);
    assert.strictEqual(r.snapshot.provider, "fawazahmed0 currency-api");
  });
});

check("兩個都失敗：回 ok:false 和原因，不登記任何快照", function () {
  cleanup();
  var before = Object.keys(C.FX_SNAPSHOTS).length;
  return L.fetchLatest(fakeFetch({ er: new Error("network down"), fawaz: res({ date: "2026-12-09", gbp: { twd: -1 } }) })).then(function (r) {
    assert.strictEqual(r.ok, false);
    assert.ok(r.error.indexOf("network down") >= 0 && r.error.indexOf("回傳格式不對") >= 0);
    assert.ok(r.error.indexOf("先用試算假設") >= 0);
    assert.strictEqual(Object.keys(C.FX_SNAPSHOTS).length, before);
  });
});

check("逾時也算失敗、換下一個", function () {
  var never = function () { return new Promise(function () {}); };
  return L.fetchLatest(fakeFetch({ er: never, fawaz: res(FAWAZ) }), { timeoutMs: 20 }).then(function (r) {
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.snapshot.provider, "fawazahmed0 currency-api");
  });
});

check("沒有 fetch 的環境：不出錯，直接說先用試算假設", function () {
  return L.fetchLatest(undefined).then(function (r) {
    assert.strictEqual(r.ok, false);
    assert.ok(r.error.indexOf("試算假設") >= 0);
  });
});

check("registerFxSnapshot 拒收不合理的值", function () {
  assert.strictEqual(C.registerFxSnapshot("live_x", { asOf: "2026-12-10", rates: { GBP: 0 } }), false);
  assert.strictEqual(C.registerFxSnapshot("live_x", { asOf: "2026-12-10", rates: { GBP: "abc" } }), false);
  assert.strictEqual(C.registerFxSnapshot("live_x", { rates: { GBP: 43 } }), false);
  assert.strictEqual(C.registerFxSnapshot("bad id", { asOf: "2026-12-10", rates: { GBP: 43 } }), false);
  assert.strictEqual(C.FX_SNAPSHOTS.live_x, undefined);
  assert.strictEqual(C.fxSnapshot("fx_demo_hw2", "GBP").live, false);
});

check("工具層 fx_rate 看得到今天的快照，結果帶來源網址", function () {
  return L.fetchLatest(fakeFetch({ er: res(ER) })).then(function (r) {
    var out = T.fx_rate({ currency: "GBP", snapshot_id: r.id });
    assert.strictEqual(out.rate, 43.075);
    assert.ok(out.source_url);
  });
});

check("C 頁匯率說明：今天的快照寫市場參考價與來源，不寫成牌價", function () {
  return L.fetchLatest(fakeFetch({ er: res(ER) })).then(function (r) {
    var html = V.create({
      $: function () { return { value: "" }; },
      esc: function (s) { return String(s); },
      link: function (u, l) { return '<a href="' + u + '">' + l + "</a>"; },
      money: String, numOrNull: Number,
    }).fxLine({ fxRate: r.snapshot.rate, fxSnapshot: r.snapshot });
    assert.ok(html.indexOf("今天的市場參考價") >= 0);
    assert.ok(html.indexOf("ExchangeRate-API") >= 0);
    assert.ok(html.indexOf("不是銀行賣出價") >= 0);
  });
});

(function run(i) {
  if (i >= queue.length) {
    cleanup();
    if (process.exitCode) console.error("\nC live FX tests failed.");
    else console.log("\nAll " + passed + " C live FX tests passed.");
    return;
  }
  var t = queue[i];
  Promise.resolve().then(t.fn).then(function () {
    passed += 1;
    console.log("PASS  " + t.name);
  }, function (err) {
    console.error("FAIL  " + t.name);
    console.error("      " + (err && err.stack ? err.stack : err));
    process.exitCode = 1;
  }).then(function () { run(i + 1); });
})(0);
