"use strict";

const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const MAX_BODY = 32 * 1024;
const MAX_UPLOAD = 11.5 * 1024 * 1024; // 8 MB 的檔案轉成文字傳輸約 10.7 MB；只有 /api/document 能收這麼大
const PUBLIC_DIRS = ["assets", "modules", "agents", "shared", "advisor"];
const PUBLIC_FILES = ["index.html", "advisor.html", "styles.css", "app.js", "engine.js", "favicon.ico"];
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

// 不讓別的網站用 iframe 嵌入（避免誘騙點同意卡）；不送來源網址
const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
  "Referrer-Policy": "no-referrer",
};

function send(res, status, body, type) {
  res.writeHead(
    status,
    Object.assign(
      { "Content-Type": type || "application/json; charset=utf-8", "Cache-Control": "no-store" },
      SECURITY_HEADERS
    )
  );
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req, max) {
  return new Promise(function (resolve, reject) {
    let size = 0;
    const chunks = [];
    req.on("data", function (c) {
      size += c.length;
      if (size > max) {
        reject(new Error("內容太大"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", function () {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {});
      } catch (e) {
        reject(new Error("JSON 格式錯誤"));
      }
    });
    req.on("error", reject);
  });
}

/** 只接受本機頁面打來的請求：Host 要是本機（擋 DNS rebinding），有 Origin 時要是同一個本機位址（擋別的網站）。 */
function sameLocalOrigin(req) {
  const port = req.socket.localPort;
  const hosts = ["127.0.0.1:" + port, "localhost:" + port];
  if (hosts.indexOf(String(req.headers.host || "")) === -1) return false;
  const origin = req.headers.origin;
  if (
    origin &&
    hosts
      .map(function (h) {
        return "http://" + h;
      })
      .indexOf(origin) === -1
  )
    return false;
  return true;
}

function serveStatic(req, res, url) {
  let rel;
  try {
    rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
  } catch (err) {
    return send(res, 404, "Not found", "text/plain; charset=utf-8");
  }
  if (!rel) rel = "advisor.html";
  const parts = rel.split("/");
  const allowed =
    (parts.length === 1 && PUBLIC_FILES.indexOf(rel) !== -1) ||
    (parts.length > 1 && PUBLIC_DIRS.indexOf(parts[0]) !== -1);
  if (
    !allowed ||
    parts.some(function (p) {
      return p.startsWith(".") || p === "..";
    })
  )
    return send(res, 404, "Not found", "text/plain; charset=utf-8");
  const full = path.join(ROOT, rel);
  if (!full.startsWith(ROOT + path.sep)) return send(res, 404, "Not found", "text/plain; charset=utf-8");
  fs.readFile(full, function (err, buf) {
    if (err) return send(res, 404, "Not found", "text/plain; charset=utf-8");
    send(res, 200, buf, TYPES[path.extname(full)] || "application/octet-stream");
  });
}

module.exports = { MAX_BODY, MAX_UPLOAD, SECURITY_HEADERS, readBody, sameLocalOrigin, send, serveStatic };
