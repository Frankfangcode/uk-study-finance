/**
 * 即時匯率（網站版）：打開網頁時抓一次英鎊兌台幣的「市場參考價」，存成一份今天的匯率快照。
 *
 * - 臺灣銀行牌告網頁擋程式讀取，所以用允許網頁直接讀、不需要金鑰的公開來源；
 *   第一個失敗就換下一個。兩個都失敗時不改任何數字，頁面維持原本的試算假設。
 * - 這是市場中間價，不是銀行賣出價；畫面一律標「市場中間價」，提醒實際換匯通常較貴。
 * - 請求只讀公開匯率，不帶任何使用者填的資料。
 * - fetchFn 由呼叫端傳入（瀏覽器傳 window.fetch；測試傳假的），這個模組本身不碰網路。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./engine.js"));
  else root.CFxLive = factory(root.CModule);
})(typeof globalThis !== "undefined" ? globalThis : this, function (C) {
  "use strict";

  var TIMEOUT_MS = 8000;

  var PROVIDERS = [
    {
      id: "exchangerate-api",
      label: "ExchangeRate-API",
      url: "https://open.er-api.com/v6/latest/GBP",
      home: "https://www.exchangerate-api.com",
      parse: function (d) {
        if (!d || d.result !== "success" || !d.rates || !(d.rates.TWD > 0) || !d.time_last_update_unix) return null;
        return { rate: d.rates.TWD, asOf: new Date(d.time_last_update_unix * 1000).toISOString() };
      },
    },
    {
      id: "fawazahmed0",
      label: "fawazahmed0 currency-api",
      url: "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/gbp.json",
      home: "https://github.com/fawazahmed0/exchange-api",
      parse: function (d) {
        var r = d && d.gbp && d.gbp.twd;
        if (!(r > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(String(d.date || ""))) return null;
        return { rate: r, asOf: d.date + "T00:00:00.000Z" };
      },
    },
  ];

  function round3(n) { return Math.round(n * 1000) / 1000; }

  function snapshotId(asOf) {
    return "live_" + String(asOf).slice(0, 10).replace(/-/g, "");
  }

  function withTimeout(promise, ms) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { reject(new Error("逾時")); }, ms);
      promise.then(function (v) { clearTimeout(timer); resolve(v); }, function (e) { clearTimeout(timer); reject(e); });
    });
  }

  /**
   * 依序試每個來源，成功就登記成快照。回傳 Promise：
   *   { ok: true, id, snapshot }  或  { ok: false, error, tried: [...] }
   */
  function fetchLatest(fetchFn, opts) {
    opts = opts || {};
    var timeout = opts.timeoutMs || TIMEOUT_MS;
    var tried = [];
    if (typeof fetchFn !== "function") return Promise.resolve({ ok: false, error: "這個環境不能連網，先用試算假設。", tried: tried });

    function attempt(i) {
      if (i >= PROVIDERS.length) {
        return { ok: false, error: "抓不到即時匯率（" + tried.map(function (t) { return t.provider + "：" + t.error; }).join("；") + "），先用試算假設。", tried: tried };
      }
      var p = PROVIDERS[i];
      return withTimeout(Promise.resolve().then(function () { return fetchFn(p.url, { cache: "no-store" }); }), timeout)
        .then(function (res) {
          if (!res || !res.ok) throw new Error("HTTP " + (res && res.status));
          return res.json();
        })
        .then(function (data) {
          var got = p.parse(data);
          if (!got) throw new Error("回傳格式不對");
          var id = snapshotId(got.asOf);
          var snap = {
            asOf: got.asOf,
            rates: { GBP: round3(got.rate) },
            isEstimate: true,
            sourceUrl: p.home,
            provider: p.label,
            live: true,
            note: "市場中間價（" + p.label + "），不是銀行賣出價；實際結匯以銀行牌告為準",
          };
          if (!C.registerFxSnapshot(id, snap)) throw new Error("數值不合理");
          return { ok: true, id: id, snapshot: C.fxSnapshot(id, "GBP") };
        })
        .catch(function (err) {
          tried.push({ provider: p.label, error: String((err && err.message) || err) });
          return attempt(i + 1);
        });
    }
    return attempt(0);
  }

  return { PROVIDERS: PROVIDERS, fetchLatest: fetchLatest, snapshotId: snapshotId };
});
