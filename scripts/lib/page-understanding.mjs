// Shared helpers for the structured-data "understanding pass":
//   - a small HTML tree parser (no dependencies),
//   - the visible text of a page (what a reader sees: no head, script, style,
//     noscript, template or comments),
//   - visible question/answer pairs for FAQPage,
//   - the git-derived "last visible change" date for dateModified.
// The bakers, the date refresher and the test all use these, so the JSON-LD
// and its check read the page the same way.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const RAW = new Set(["script", "style", "textarea", "title"]);
const BLOCK = new Set([
  "address", "article", "aside", "blockquote", "br", "dd", "details", "dialog", "div", "dl", "dt", "fieldset",
  "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "li", "main",
  "nav", "ol", "p", "pre", "section", "summary", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "ul",
]);
// Opening one of these closes an open <p> (HTML's implied end tag).
const CLOSES_P = new Set([
  "address", "article", "aside", "blockquote", "details", "div", "dl", "fieldset", "figcaption", "figure", "footer",
  "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "main", "nav", "ol", "p", "pre", "section", "table", "ul",
]);
const HIDDEN = new Set(["head", "script", "style", "noscript", "template", "title"]);

export function parseHtml(html) {
  const root = { tag: "#root", attrs: {}, children: [], parent: null };
  let cur = root;
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  let last = 0;
  let m;
  const text = (s) => { if (s) cur.children.push({ text: s, parent: cur }); };
  const closeTo = (tag) => {
    for (let n = cur; n && n !== root; n = n.parent) {
      if (n.tag === tag) { cur = n.parent; return true; }
    }
    return false;
  };
  while ((m = re.exec(html))) {
    text(html.slice(last, m.index));
    last = re.lastIndex;
    if (m[0].startsWith("<!--")) { cur.children.push({ comment: true, parent: cur }); continue; }
    if (m[1]) { closeTo(m[1].toLowerCase()); continue; }
    if (!m[2]) continue; // doctype, CDATA
    const tag = m[2].toLowerCase();
    const attrs = parseAttrs(m[3] || "");
    if (CLOSES_P.has(tag) && hasOpen(cur, "p", root)) closeTo("p");
    if (tag === "li") closeImplied(cur, "li", ["ul", "ol"], root, closeTo);
    if (tag === "dt" || tag === "dd") { closeImplied(cur, "dt", ["dl"], root, closeTo); closeImplied(cur, "dd", ["dl"], root, closeTo); }
    if (tag === "tr") closeImplied(cur, "tr", ["table", "tbody", "thead", "tfoot"], root, closeTo);
    if (tag === "td" || tag === "th") { closeImplied(cur, "td", ["tr"], root, closeTo); closeImplied(cur, "th", ["tr"], root, closeTo); }
    if (tag === "option") closeImplied(cur, "option", ["select", "datalist"], root, closeTo);
    const el = { tag, attrs, children: [], parent: cur };
    cur.children.push(el);
    if (VOID.has(tag) || /\/\s*$/.test(m[3] || "")) continue;
    if (RAW.has(tag)) {
      const end = html.toLowerCase().indexOf(`</${tag}`, last);
      const stop = end < 0 ? html.length : end;
      el.children.push({ text: html.slice(last, stop), parent: el, raw: true });
      const close = html.indexOf(">", stop);
      last = re.lastIndex = close < 0 ? html.length : close + 1;
      continue;
    }
    cur = el;
  }
  text(html.slice(last));
  return root;
}

function hasOpen(cur, tag, root) {
  // An open <p> only counts when no block container sits between it and cur.
  for (let n = cur; n && n !== root; n = n.parent) {
    if (n.tag === tag) return true;
    if (n.tag !== "a" && n.tag !== "span" && n.tag !== "em" && n.tag !== "strong" && n.tag !== "b" && n.tag !== "i") return false;
  }
  return false;
}
function closeImplied(cur, tag, scopes, root, closeTo) {
  for (let n = cur; n && n !== root; n = n.parent) {
    if (n.tag === tag) { closeTo(tag); return; }
    if (scopes.includes(n.tag)) return;
  }
}

function parseAttrs(s) {
  const out = {};
  for (const m of s.matchAll(/([^\s=/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    out[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return out;
}

const NAMED = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "\u2014", ndash: "\u2013", rsquo: "\u2019",
  lsquo: "\u2018", rdquo: "\u201d", ldquo: "\u201c", hellip: "\u2026", reg: "\u00ae", trade: "\u2122", copy: "\u00a9",
  middot: "\u00b7", times: "\u00d7", rarr: "\u2192", larr: "\u2190", uarr: "\u2191", darr: "\u2193", bull: "\u2022",
  deg: "\u00b0", frac12: "\u00bd", frac14: "\u00bc", frac34: "\u00be", sect: "\u00a7", para: "\u00b6", eacute: "\u00e9",
  egrave: "\u00e8", aacute: "\u00e1", oacute: "\u00f3", uacute: "\u00fa", iacute: "\u00ed", ntilde: "\u00f1",
  ccedil: "\u00e7", uuml: "\u00fc", ouml: "\u00f6", auml: "\u00e4", plusmn: "\u00b1", le: "\u2264", ge: "\u2265",
  ne: "\u2260", minus: "\u2212", thinsp: "\u2009", ensp: "\u2002", emsp: "\u2003", zwj: "\u200d", zwnj: "\u200c",
  check: "\u2713", cross: "\u2717", dollar: "$", percnt: "%", colon: ":", comma: ",", period: ".", excl: "!",
  quest: "?", num: "#", lpar: "(", rpar: ")", sol: "/", ast: "*", star: "\u2606", starf: "\u2605", larrow: "\u2190",
};
export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (all, e) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 ? String.fromCodePoint(n) : all;
    }
    const v = NAMED[e] ?? NAMED[e.toLowerCase()];
    return v ?? all;
  });
}

const collapse = (s) => s.replace(/[\s\u00a0]+/g, " ").trim();

// textContent with block boundaries as a space, hidden subtrees dropped, entities decoded, whitespace collapsed.
export function textOf(node) {
  const parts = [];
  const go = (n) => {
    if (n.comment) return;
    if (n.text !== undefined) { parts.push(n.raw ? "" : decodeEntities(n.text)); return; }
    if (HIDDEN.has(n.tag)) return;
    const block = BLOCK.has(n.tag);
    if (block) parts.push(" ");
    for (const c of n.children) go(c);
    if (block) parts.push(" ");
  };
  go(node);
  return collapse(parts.join(""));
}

export const find = (node, pred, out = []) => {
  for (const c of node.children || []) {
    if (c.tag) { if (pred(c)) out.push(c); find(c, pred, out); }
  }
  return out;
};
const hasClass = (el, name) => (el.attrs.class || "").split(/\s+/).includes(name);
const first = (node, pred) => find(node, pred)[0];

// Visible text of the page body: what a reader sees.
export function visibleText(html) {
  const doc = typeof html === "string" ? parseHtml(html) : html;
  const body = first(doc, (e) => e.tag === "body") || doc;
  return textOf(body);
}

export const isNoindex = (html) => /<meta\s[^>]*name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(html)
  || /<meta\s[^>]*content=["'][^"']*noindex[^"']*["'][^>]*name=["']robots["']/i.test(html);

// Call-to-action containers: a class or id word part cta/quote/apply/form/contact ("cta-section", "quote-box",
// "contact"), but not words that only contain the letters ("information", "platform").
// A promotional callout box ("Shopping the comprehensive form?" + a sales line) is not an FAQ either.
const CTA_PART = /^(cta|quote|quotes|apply|form|forms|contact|info-box|callout|promo)$/i;
const isCtaName = (s) => (s || "").split(/\s+/).some((tok) => CTA_PART.test(tok) || tok.split(/[-_]/).some((p) => CTA_PART.test(p)));
const inCta = (el) => {
  for (let n = el; n && n.tag && n.tag !== "#root"; n = n.parent) {
    if (isCtaName(n.attrs?.class) || isCtaName(n.attrs?.id)) return true;
  }
  return false;
};
const HEADING = /^h([1-6])$/;
const levelOf = (el) => { const m = HEADING.exec(el.tag || ""); return m ? Number(m[1]) : 0; };
const isFormish = (el) => ["form", "button", "input", "select", "textarea"].includes(el.tag)
  || (el.tag === "a" && /\bbtn\b|button/i.test(el.attrs.class || ""))
  || find(el, (e) => ["form", "button", "input", "select", "textarea"].includes(e.tag)).length > 0;

function answerBlocks(h) {
  const level = levelOf(h);
  const sibs = h.parent.children;
  const out = [];
  for (let i = sibs.indexOf(h) + 1; i < sibs.length; i++) {
    const s = sibs[i];
    if (!s.tag) continue; // text between tags, comments
    const l = levelOf(s);
    if (l && l <= level) break;
    if (l) continue; // a lower sub-heading: not answer text, keep going
    if (["p", "ul", "ol", "blockquote", "dl", "table"].includes(s.tag)) {
      if (isFormish(s) && textOf(s).length < 40) break;
      out.push(s);
      continue;
    }
    if (s.tag === "div") {
      if (isFormish(s) || inCta(s)) break;
      const all = textOf(s);
      const linkText = find(s, (e) => e.tag === "a").map(textOf).join(" ");
      if (!all || linkText.length >= all.length * 0.5) break; // a link list ("Keep reading"), not an answer
      out.push(s);
      continue;
    }
    break; // section, aside, nav, form, details, figure...: the answer has ended
  }
  return out;
}

// Visible question/answer pairs, in page order.
// (a) FAQ components: .faq-item (question .faq-q or <summary>, answer .faq-a), and bare <details><summary>.
// (b) h2/h3/h4 that end in "?" and the p/ul/ol/div blocks after them, up to the next heading of the same or
//     higher level. Call-to-action headings are left out.
export function qaPairs(html) {
  const doc = typeof html === "string" ? parseHtml(html) : html;
  const body = first(doc, (e) => e.tag === "body") || doc;
  const out = [];
  const seen = new Set();
  const add = (q, a, via) => {
    q = q.replace(/\s*\+\s*$/, "").trim();
    if (!q || !a || seen.has(q)) return;
    seen.add(q);
    out.push({ q, a, via });
  };
  const used = new Set();
  for (const item of find(body, (e) => hasClass(e, "faq-item") || e.tag === "details")) {
    if (used.has(item)) continue;
    const qEl = first(item, (e) => hasClass(e, "faq-q") || e.tag === "summary");
    if (!qEl) continue;
    find(item, (e) => e.tag === "details").forEach((d) => used.add(d));
    const aEl = first(item, (e) => hasClass(e, "faq-a"));
    let a = aEl ? textOf(aEl) : "";
    if (!aEl && item.tag === "details") {
      a = collapse(item.children.filter((c) => c !== qEl).map((c) => (c.tag ? textOf(c) : c.text ? decodeEntities(c.text) : "")).join(" "));
    }
    add(textOf(qEl), a, "component");
  }
  for (const q of find(body, (e) => hasClass(e, "faq-q") && !used.has(e))) {
    const sibs = q.parent.children.filter((c) => c.tag);
    const a = sibs[sibs.indexOf(q) + 1];
    if (a && hasClass(a, "faq-a")) add(textOf(q), textOf(a), "component");
  }
  for (const h of find(body, (e) => ["h2", "h3", "h4"].includes(e.tag))) {
    const q = textOf(h);
    if (!/\?["'\u201d\u2019)]*$/.test(q)) continue;
    if (inCta(h)) continue;
    if (find(body, (e) => hasClass(e, "faq-item") || e.tag === "details").some((d) => contains(d, h))) continue;
    const a = collapse(answerBlocks(h).map(textOf).join(" "));
    if (a.length < 40) continue;
    add(q, a, "heading");
  }
  return out;
}
const contains = (outer, inner) => { for (let n = inner; n; n = n.parent) if (n === outer) return true; return false; };

// ---- dates ----------------------------------------------------------------

// A visible "Updated" stamp: <time datetime="YYYY-MM-DD" data-updated>, or a <time datetime> whose text starts "Updated".
export function visibleStamp(html) {
  const m = html.match(/<time\s[^>]*datetime="(\d{4}-\d{2}-\d{2})"[^>]*\bdata-updated\b/)
    || html.match(/<time\s[^>]*\bdata-updated\b[^>]*datetime="(\d{4}-\d{2}-\d{2})"/)
    || html.match(/<time\s[^>]*datetime="(\d{4}-\d{2}-\d{2})"[^>]*>\s*(?:Last\s+)?Updated\b/i);
  return m ? m[1] : "";
}

export function htmlPages(root, skipDirs) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (skipDirs.includes(e.name) || e.name.startsWith(".")) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".html")) out.push(path.relative(root, p).split(path.sep).join("/"));
    }
  };
  walk(root);
  return out.sort();
}

// Site chrome is not page content: nav, footer, a header that holds a nav, ARIA banner/navigation/contentinfo,
// and site-wide bars (call-to-action band, trust bar, top/announcement bar).
const CHROME_PART = /^(cta|trust|topbar|announce|announcement)$/i;
const isChrome = (el) => el.tag === "nav" || el.tag === "footer"
  || ["banner", "navigation", "contentinfo"].includes(el.attrs.role)
  || (el.tag === "header" && find(el, (e) => e.tag === "nav").length > 0)
  || (el.attrs.class || "").split(/\s+/).some((tok) => tok.split(/[-_]/).some((p) => CHROME_PART.test(p)));

// The page's own content as a list of block texts: <main> when the page has one, else the body without
// site chrome. Used for dates only, so a site-wide header/footer/CTA change does not count as a page change.
export function contentBlocks(html) {
  const doc = typeof html === "string" ? parseHtml(html) : html;
  const root = first(doc, (e) => e.tag === "main") || first(doc, (e) => e.tag === "body") || doc;
  const parts = [];
  const go = (n) => {
    if (n.comment) return;
    if (n.text !== undefined) { if (!n.raw) parts.push(decodeEntities(n.text)); return; }
    if (HIDDEN.has(n.tag) || isChrome(n)) return;
    const block = BLOCK.has(n.tag);
    if (block) parts.push("\n");
    for (const c of n.children) go(c);
    if (block) parts.push("\n");
  };
  go(root);
  return parts.join("").split("\n").map(collapse).filter(Boolean);
}

// For each page: the committer date (YYYY-MM-DD) of the newest commit that changed its content text.
// Walks `git log -- <file>` newest first and compares contentBlocks() at each commit with its parent.
// A commit whose change (blocks removed + blocks added) is identical on more than half of the site's pages
// is a site-wide change (phone number, footer line) and does not count for any page.
export function gitVisibleDates(root, rels) {
  const git = (args, input) => {
    const r = spawnSync("git", args, { cwd: root, input, encoding: "utf8", maxBuffer: 1 << 30 });
    if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout;
  };
  const logs = {};
  const want = new Set();
  for (const rel of rels) {
    logs[rel] = git(["log", "--format=%H %cs", "--", rel]).trim().split("\n").filter(Boolean).map((l) => l.split(" "));
    for (const [h] of logs[rel]) { want.add(`${h}:${rel}`); want.add(`${h}^:${rel}`); }
  }
  // One cat-file pass for every blob.
  const specs = [...want];
  const buf = spawnSync("git", ["cat-file", "--batch"], { cwd: root, input: specs.join("\n") + "\n", maxBuffer: 1 << 30 }).stdout;
  const blobs = new Map();
  let off = 0;
  for (const spec of specs) {
    const nl = buf.indexOf(10, off);
    const header = buf.subarray(off, nl).toString();
    off = nl + 1;
    if (/ missing$/.test(header) || / ambiguous$/.test(header)) { blobs.set(spec, null); continue; }
    const size = Number(header.split(" ")[2]);
    blobs.set(spec, buf.subarray(off, off + size).toString("utf8"));
    off += size + 1;
  }
  const cache = new Map();
  const blocksAt = (spec) => {
    if (!cache.has(spec)) { const b = blobs.get(spec); cache.set(spec, b == null ? null : contentBlocks(b)); }
    return cache.get(spec);
  };
  // The change a commit made to one page, as a signature: blocks removed and blocks added (multisets).
  const signature = (before, after) => {
    const count = new Map();
    for (const b of before || []) count.set(b, (count.get(b) || 0) + 1);
    for (const b of after) count.set(b, (count.get(b) || 0) - 1);
    const removed = [], added = [];
    for (const [b, n] of count) { for (let i = 0; i < n; i++) removed.push(b); for (let i = 0; i < -n; i++) added.push(b); }
    return before == null ? null : JSON.stringify([removed.sort(), added.sort()]);
  };
  const changes = {}; // rel -> [{day, hash, sig}] newest first, only commits that changed content text
  const perCommit = new Map(); // `${hash} ${sig}` -> pages
  for (const rel of rels) {
    changes[rel] = [];
    for (const [h, day] of logs[rel]) {
      const now = blocksAt(`${h}:${rel}`);
      if (now == null) continue; // the commit deleted or renamed the file away
      const before = blocksAt(`${h}^:${rel}`);
      if (before && before.join("\n") === now.join("\n")) continue;
      const sig = signature(before, now); // null: the commit created the page
      changes[rel].push({ day, h, sig });
      if (sig) perCommit.set(`${h} ${sig}`, (perCommit.get(`${h} ${sig}`) || 0) + 1);
    }
  }
  const out = {};
  for (const rel of rels) {
    const real = changes[rel].find((c) => !c.sig || perCommit.get(`${c.h} ${c.sig}`) <= rels.length / 2);
    const any = real || changes[rel][changes[rel].length - 1];
    if (any) out[rel] = any.day;
    else if (logs[rel].length) out[rel] = logs[rel][logs[rel].length - 1][1]; // never a content change: first commit
  }
  return out;
}

// ---- JSON-LD reading ---------------------------------------------------------

export function jsonLdBlocks(html) {
  const out = [];
  for (const m of html.matchAll(/<script\b([^>]*)type=["']application\/ld\+json["']([^>]*)>([\s\S]*?)<\/script>/gi)) {
    let data = null;
    try { data = JSON.parse(m[3]); } catch { /* left as null; the test reports it */ }
    out.push({ attrs: m[1] + m[2], text: m[3], data, index: m.index, length: m[0].length });
  }
  return out;
}
export function nodesOf(data) {
  const out = [];
  const go = (v) => {
    if (Array.isArray(v)) v.forEach(go);
    else if (v && typeof v === "object") {
      if (v["@type"]) out.push(v);
      if (v["@graph"]) go(v["@graph"]);
    }
  };
  go(data);
  return out;
}
export const typesOf = (n) => [].concat(n["@type"] || []);
