// assets/seo.js builds the JSON-LD graph in the browser and appends it at runtime.
// That works for Google, which renders. It does not work for the crawlers that
// increasingly decide whether this business gets named in an answer: GPTBot,
// ClaudeBot, OAI-SearchBot and PerplexityBot fetch raw HTML and do not execute
// JavaScript. Measured on 2026-08-01, www.bestho3.com served ZERO
// application/ld+json blocks in its response body across all 67 URLs.
//
// This runs the same graph in Node at build time and writes it into each page, so
// the markup exists at rest. seo.js already no-ops when it finds a
// [data-seo-graph] script (see its inject()), so the runtime path stays as a
// fallback for anything this misses rather than double-writing.
//
// Deliberately not a second copy of the graph: the values live in seo.js and are
// read out of it, so the two cannot drift. A duplicated literal here is exactly
// how "+1-562-268-9355" survived a fix that touched 200 other files.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { qaPairs, isNoindex } from "./lib/page-understanding.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://www.bestho3.com";

// Pull OPERATOR straight out of seo.js rather than restating it.
const seoSrc = fs.readFileSync(path.join(ROOT, "assets/seo.js"), "utf8");
const opMatch = seoSrc.match(/var OPERATOR = (\{[\s\S]*?\n {2}\});/);
if (!opMatch) { console.error("bake-seo: could not read OPERATOR from assets/seo.js"); process.exit(1); }
// The literal uses unquoted keys and // comments, so evaluate it rather than JSON.parse.
const OPERATOR = new Function(`return ${opMatch[1]}`)();

for (const [k, v] of Object.entries({ telephone: /^\+\d{7,15}$/, license: /^[0-9][A-Z0-9]{5,7}$/ })) {
  if (!v.test(OPERATOR[k])) { console.error(`bake-seo: OPERATOR.${k} = ${OPERATOR[k]} fails ${v}`); process.exit(1); }
}

// This site's own brand, from brand.js (the per-line config seo.js also reads), so the
// organisation node is BestHO3 rather than a second copy of the agency under this
// address. The agency itself is Bollinsure's one node, referenced by @id below.
const brandSrc = fs.readFileSync(path.join(ROOT, "assets/brand.js"), "utf8");
const BRAND_NAME = (brandSrc.match(/window\.BEST_BRAND = \{[\s\S]*?\bname:\s*'([^']+)'/) || [])[1];
if (!BRAND_NAME) { console.error("bake-seo: could not read BEST_BRAND.name from assets/brand.js"); process.exit(1); }

const agency = {
  "@type": "InsuranceAgency",
  "@id": `${SITE}/#organization`,
  name: BRAND_NAME,
  legalName: OPERATOR.legalName,
  url: `${SITE}/`,
  telephone: OPERATOR.telephone,
  email: OPERATOR.email,
  areaServed: OPERATOR.areaServed,
  hasCredential: {
    "@type": "EducationalOccupationalCredential",
    name: "California Department of Insurance Agency License",
    credentialCategory: "License",
    recognizedBy: { "@type": "Organization", name: "California Department of Insurance" },
    identifier: OPERATOR.license,
  },
  parentOrganization: { "@id": OPERATOR.parentId },
  // No sameAs. It means "the same entity", so listing the sister sites there read as one
  // business wearing several sites. The tie to the agency is parentOrganization by @id;
  // sameAs is only for this brand's own profiles, and it has none yet.
  address: {
    "@type": "PostalAddress",
    streetAddress: OPERATOR.street,
    addressLocality: OPERATOR.locality,
    addressRegion: OPERATOR.region,
    postalCode: OPERATOR.postalCode,
    addressCountry: "US",
  },
};

const walk = (d, a = []) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if ([ "node_modules", ".git", "assets", "scripts", "api", "docs" ].includes(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, a);
    else if (e.name.endsWith(".html")) a.push(p);
  }
  return a;
};

const titleOf = (h) => (h.match(/<title>([^<]*)<\/title>/i) || [, ""])[1].trim();
const descOf = (h) => (h.match(/<meta\s+name=["']description["']\s+content=["']([^"']*)["']/i) || [, ""])[1].trim();
const canonOf = (h, rel) => (h.match(/<link\s+rel=["']canonical["']\s+href=["']([^"']*)["']/i) || [, ""])[1].trim()
  || `${SITE}/${rel.replace(/index\.html$/, "").replace(/\.html$/, "")}`.replace(/\/+$/, "/");

// textContent, as seo.js's text() reads it: inline tags dropped (block ends
// become a space), entities decoded, whitespace collapsed. Used so the baked FAQPage is the visible Q&A verbatim.
const textOf = (frag) => frag
  .replace(/<br\s*\/?>|<\/(p|li|div|h[1-6])>/gi, " ")
  .replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ")
  .replace(/&quot;/g, '"')
  .replace(/&#0*39;|&apos;/g, "'")
  .replace(/&lt;/g, "<")
  .replace(/&gt;/g, ">")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&amp;/g, "&")
  .replace(/\s+/g, " ")
  .trim();

// Same rule as seo.js scrapeFaqs(): every .faq-item with a question (.faq-q or
// <summary>) and an answer (.faq-a); the "+" arrow is not part of the question.
// The runtime path never ran on these pages (inject() no-ops once the baked
// graph exists), so without this the on-page FAQ had no FAQPage at all.
const faqsOf = (h) => {
  const out = [];
  for (const [, item] of h.matchAll(/<details class="faq-item"[^>]*>([\s\S]*?)<\/details>/g)) {
    const q = item.match(/<summary[^>]*>([\s\S]*?)<\/summary>/);
    const a = item.match(/<div class="faq-a"[^>]*>([\s\S]*?)<\/div>/);
    if (!q || !a) continue;
    const question = textOf(q[1]).replace(/\s*\+\s*$/, "").trim();
    const answer = textOf(a[1]);
    if (question && answer) out.push({ q: question, a: answer });
  }
  if (out.length) return out.slice(0, 20);
  // No FAQ component: most guides end with a "Frequently asked" h2 and one h3 question per answer.
  // Read those visible pairs (headings ending in "?", call-to-action headings left out). Three or more,
  // or no FAQPage; never on a noindex page.
  if (isNoindex(h)) return [];
  const pairs = qaPairs(h);
  return pairs.length >= 3 ? pairs.map(({ q, a }) => ({ q, a })) : [];
};

// dateModified comes from the page's own visible stamp,
// <time datetime="YYYY-MM-DD" data-updated>, so the two cannot disagree.
// With no stamp: the last commit that changed the page's visible text, from the committed
// scripts/data/page-dates.json (node scripts/refresh-page-dates.mjs rewrites it from git).
const PAGE_DATES = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/data/page-dates.json"), "utf8")).pages;
const updatedOf = (h, rel) => (h.match(/<time datetime="(\d{4}-\d{2}-\d{2})"[^>]*\bdata-updated\b/) || [, ""])[1]
  || PAGE_DATES[rel] || "";

let written = 0, skipped = 0;
for (const f of walk(ROOT)) {
  let html = fs.readFileSync(f, "utf8");
  const rel = path.relative(ROOT, f).split(path.sep).join("/");
  if (!/<\/head>/i.test(html)) { skipped++; continue; }

  const canonical = canonOf(html, rel);
  const graph = [
    agency,
    { "@type": "WebSite", "@id": `${SITE}/#website`, url: `${SITE}/`, name: "BestHO3", publisher: { "@id": agency["@id"] } },
    {
      "@type": "WebPage",
      "@id": `${canonical}#webpage`,
      url: canonical,
      name: titleOf(html),
      ...(descOf(html) ? { description: descOf(html) } : {}),
      isPartOf: { "@id": `${SITE}/#website` },
      about: { "@id": agency["@id"] },
      ...(updatedOf(html, rel) ? { dateModified: updatedOf(html, rel) } : {}),
    },
  ];
  const faqs = faqsOf(html);
  if (faqs.length) {
    graph.push({
      "@type": "FAQPage",
      "@id": `${canonical}#faq`,
      mainEntity: faqs.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    });
  }
  const block = `<script type="application/ld+json" data-seo-graph="1">${
    JSON.stringify({ "@context": "https://schema.org", "@graph": graph })}</script>`;

  html = /data-seo-graph/.test(html)
    ? html.replace(/<script type="application\/ld\+json" data-seo-graph="1">[\s\S]*?<\/script>/, () => block)
    : html.replace(/<\/head>/i, () => `${block}\n</head>`);

  fs.writeFileSync(f, html);
  written++;
}

console.log(`bake-seo: wrote JSON-LD into ${written} pages (${skipped} skipped, no <head>)`);
