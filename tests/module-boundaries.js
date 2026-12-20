"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const files = new Map();

// 顧問頁、A 與本機伺服器採用靜態相對路徑，檢查拆檔後的引用及循環。
for (const dir of ["advisor", "system/a", "server"]) {
  for (const name of fs.readdirSync(path.join(root, dir))) {
    if (!name.endsWith(".js")) continue;
    const file = path.join(root, dir, name);
    const source = fs.readFileSync(file, "utf8");
    const refs = /(?:\bfrom\s+|\bimport\s+|\brequire\(\s*)["'](\.\.?\/[^"']+)["']/g;
    files.set(
      file,
      Array.from(source.matchAll(refs), ([, spec]) => {
        const dependency = path.resolve(path.dirname(file), spec);
        assert.ok(fs.existsSync(dependency), name + " 找不到 " + spec);
        return dependency;
      })
    );
  }
}

const visited = new Set();
function checkImports(file, stack = []) {
  if (!files.has(file) || visited.has(file)) return;
  if (stack.includes(file)) {
    const route = [...stack, file].map((f) => path.relative(root, f));
    assert.fail("循環引用 " + route.join(" → "));
  }
  for (const next of files.get(file)) checkImports(next, [...stack, file]);
  visited.add(file);
}
for (const file of files.keys()) checkImports(file);
console.log("PASS  顧問頁、統籌與伺服器的 " + visited.size + " 個檔案沒有遺失引用或循環引用");

const agent = require("../system/a/agent.js");
for (const name of [
  "propose",
  "advise",
  "listen",
  "refresh",
  "whatChanged",
  "addNotes",
  "dropNote",
  "createPlan",
  "writeNotes",
  "handle",
  "runPipeline",
  "withoutMoney",
  "whatIf",
  "level2Granted",
  "readDocument",
  "DocumentError",
  "loanExample",
  "lastCard",
  "knownAbout",
  "discardDocument",
  "toSaved",
  "fromSaved",
  "summaryOfProfile",
])
  assert.equal(typeof agent[name], "function", "遺漏原有入口 " + name);
console.log("PASS  A 的 23 個既有入口仍可用");
