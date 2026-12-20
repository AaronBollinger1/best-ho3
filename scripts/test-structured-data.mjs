// Structured data says only what the page shows.
// For every HTML page:
//   - every application/ld+json block parses;
//   - every FAQPage Question name and Answer text occurs in the page's visible text;
//   - every dateModified is a real YYYY-MM-DD date and not in the future;
//   - a page with a visible "Updated" stamp has that same date as its WebPage dateModified.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { htmlPages, visibleText, visibleStamp, jsonLdBlocks, nodesOf, typesOf } from "./lib/page-understanding.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKIP_DIRS = ["node_modules", ".git", "assets", "scripts", "api", "docs", "dist", "wizard-engine"];
const norm = (s) => String(s ?? "").replace(/[\s\u00a0]+/g, " ").trim();
const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
const validDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;

const problems = [];
let pages = 0, faqPages = 0, questions = 0, dated = 0;
for (const rel of htmlPages(ROOT, SKIP_DIRS)) {
  const html = fs.readFileSync(path.join(ROOT, rel), "utf8");
  const blocks = jsonLdBlocks(html);
  if (!blocks.length) continue;
  pages++;
  const text = visibleText(html);
  const nodes = [];
  for (const b of blocks) {
    if (!b.data) { problems.push(`${rel}: a JSON-LD block does not parse`); continue; }
    nodes.push(...nodesOf(b.data));
  }
  for (const n of nodes) {
    if (typesOf(n).includes("FAQPage")) {
      faqPages++;
      for (const q of [].concat(n.mainEntity || [])) {
        questions++;
        const name = norm(q.name), answer = norm(q.acceptedAnswer?.text);
        if (!name || !text.includes(name)) problems.push(`${rel}: FAQ question not visible: ${name.slice(0, 80)}`);
        if (!answer || !text.includes(answer)) problems.push(`${rel}: FAQ answer not visible: ${answer.slice(0, 80)}`);
      }
    }
    if ("dateModified" in n) {
      dated++;
      const d = String(n.dateModified);
      if (!validDay(d.slice(0, 10)) || (d.length > 10 && Number.isNaN(Date.parse(d)))) problems.push(`${rel}: dateModified is not a date: ${d}`);
      else if (d.slice(0, 10) > tomorrow) problems.push(`${rel}: dateModified is in the future: ${d}`);
    }
  }
  const stamp = visibleStamp(html);
  const page = nodes.find((n) => typesOf(n).includes("WebPage") && n.dateModified);
  if (stamp && page && String(page.dateModified).slice(0, 10) !== stamp) {
    problems.push(`${rel}: WebPage dateModified ${page.dateModified} differs from the visible stamp ${stamp}`);
  }
}

assert.deepEqual(problems, [], problems.join("\n"));
assert.ok(pages > 0, "no pages with JSON-LD found");
console.log(`structured data: ${pages} pages, ${faqPages} FAQPage (${questions} questions visible), ${dated} dateModified valid`);
