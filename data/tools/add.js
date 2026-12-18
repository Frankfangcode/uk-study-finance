#!/usr/bin/env node
/**
 * 把一所學校查到的資料加進 data/（同 program_id／school_id 會覆蓋）。
 *   node data/tools/add.js <school.json>
 * school.json：{ "grade_tiers": {...} 可省略, "programs": [...], "scholarships": [...] 可省略 }
 * 檢查：每個數字都要有 source_url 與 updated_at；學費、門檻不可是字串；查不到的必須是 null。
 */
"use strict";
const fs = require("fs");
const path = require("path");
const DIR = path.join(__dirname, "..");
function load(f) { return JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")); }
function save(f, v) { fs.writeFileSync(path.join(DIR, f), JSON.stringify(v, null, 1) + "\n"); }
const input = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const problems = [];
function need(obj, where) {
  if (!obj) return;
  if (obj.amount !== null && obj.amount !== undefined) {
    if (typeof obj.amount !== "number") problems.push(where + ".amount 不是數字");
    if (!obj.source_url) problems.push(where + " 有數字但沒有 source_url");
    if (!obj.updated_at) problems.push(where + " 有數字但沒有 updated_at");
  }
}
(input.programs || []).forEach(function (p) {
  ["program_id", "school_id", "school_name", "school_name_zh", "program_name", "program_name_zh", "city"].forEach(function (k) { if (!p[k]) problems.push(p.program_id + " 缺 " + k); });
  need(p.tuition, p.program_id + ".tuition");
  need(p.deposit, p.program_id + ".deposit");
  if (p.english && p.english.ielts_overall != null && !p.english.source_url) problems.push(p.program_id + ".english 沒有來源");
  if (p.degree_class_required && ["2:1", "2:2"].indexOf(p.degree_class_required) === -1) problems.push(p.program_id + " 學位等第要是 2:1 或 2:2");
  if (!Array.isArray(p.field_tags) || !p.field_tags.length) problems.push(p.program_id + " 缺 field_tags");
});
if (input.grade_tiers) {
  const g = input.grade_tiers;
  if (!g.source_url || !g.updated_at) problems.push("grade_tiers 缺來源或查閱日");
  (g.entries || []).forEach(function (e) { if (typeof e.pct_21 !== "number" && e.pct_21 !== null) problems.push("門檻不是數字：" + e.institution_en); });
}
if (problems.length) { console.error("沒有寫入，請修正：\n- " + problems.join("\n- ")); process.exit(1); }
const programs = load("programs.json");
(input.programs || []).forEach(function (p) {
  const i = programs.findIndex(function (x) { return x.program_id === p.program_id; });
  if (i === -1) programs.push(p); else programs[i] = p;
});
save("programs.json", programs);
if (input.grade_tiers) {
  const tiers = load("grade_tiers.json");
  const i = tiers.findIndex(function (x) { return x.school_id === input.grade_tiers.school_id; });
  if (i === -1) tiers.push(input.grade_tiers); else tiers[i] = input.grade_tiers;
  save("grade_tiers.json", tiers);
}
if (input.scholarships) {
  const file = path.join(DIR, "scholarships.json");
  const list = fs.existsSync(file) ? load("scholarships.json") : [];
  input.scholarships.forEach(function (s) {
    const i = list.findIndex(function (x) { return x.id === s.id; });
    if (i === -1) list.push(s); else list[i] = s;
  });
  save("scholarships.json", list);
}
console.log("寫入：學程 " + (input.programs || []).length + "、門檻表 " + (input.grade_tiers ? 1 : 0) + "、獎學金 " + (input.scholarships || []).length + "；目前共 " + programs.length + " 個學程");
