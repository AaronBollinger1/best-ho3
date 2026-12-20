// Refreshes scripts/data/page-dates.json: for each HTML page, the date (YYYY-MM-DD, committer date) of the
// newest git commit that changed the page's VISIBLE text. Head, JSON-LD, scripts and styles do not count,
// so a baked structured-data change never moves the date.
//
// The bakers read this committed file, not git, so a build from a shallow clone gives the same JSON-LD.
// Run after a commit that changes page wording:  node scripts/refresh-page-dates.mjs
// A visible "Updated" stamp on the page still wins over this date (the baker reads the stamp first).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { htmlPages, gitVisibleDates } from "./lib/page-understanding.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const SKIP_DIRS = ["node_modules", ".git", "assets", "scripts", "api", "docs", "dist", "wizard-engine"];
const OUT = path.join(ROOT, "scripts/data/page-dates.json");

const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {};
const pages = gitVisibleDates(ROOT, htmlPages(ROOT, SKIP_DIRS));
const data = {
  _about: "Last commit that changed each page's visible text. Written by scripts/refresh-page-dates.mjs; read by the JSON-LD baker for dateModified.",
  ...(prev.handSet ? { handSet: prev.handSet } : {}),
  pages: Object.fromEntries(Object.entries(pages).sort(([a], [b]) => a.localeCompare(b))),
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(data, null, 2) + "\n");
console.log(`refresh-page-dates: ${Object.keys(data.pages).length} pages`);
