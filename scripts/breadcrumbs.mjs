// Bakes one BreadcrumbList into each page that shows a breadcrumb, with the same names and links as the page.
// A search or answer engine then knows where the page sits. It adds nothing that a visitor does not see:
//   - the source is the page's own breadcrumb (class "breadcrumb", or aria-label "Breadcrumb");
//   - a page with a BreadcrumbList of its own, a noindex page and a page whose canonical is another page are left out;
//   - two crumbs in a row with the same address count as one.
//
//   node scripts/breadcrumbs.mjs           write the pages
//   node scripts/breadcrumbs.mjs --check   exit 1 if any page is not up to date (npm test runs this)
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SKIP = new Set(['node_modules', 'assets', 'scripts', 'api', 'docs', 'dist', 'data']);
const OWN = /\n?<script type="application\/ld\+json" data-breadcrumbs="1">[\s\S]*?<\/script>/g;
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '\u2019', lsquo: '\u2018', ldquo: '\u201c', rdquo: '\u201d', mdash: '\u2014', ndash: '\u2013', middot: '\u00b7', rsaquo: '\u203a', raquo: '\u00bb', rarr: '\u2192', reg: '\u00ae' };
const decode = s => s.replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&([a-z]+);/gi, (m, e) => NAMED[e] ?? m);
const textOf = s => decode(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const SEPARATOR = /^[\s/|>\u203a\u00bb\u2192\u00b7\u2022-]*$/;

export function crumbsOf(html, canonical) {
  const m = /<(nav|div|ol|ul|p)\b(?=[^>]*(?:class=["'][^"']*\bbreadcrumbs?\b|aria-label=["']breadcrumbs?["']))[^>]*>([\s\S]*?)<\/\1>/i.exec(html.slice(html.search(/<body\b/i)));
  if (!m) return [];
  const crumbs = [];
  let last = 0;
  const loose = s => { for (const t of s.split(/<[^>]+>/)) { const name = textOf(t).replace(/^[\s/|>\u203a\u00bb\u2192]+|[\s/|>\u203a\u00bb\u2192]+$/g, ''); if (name && !SEPARATOR.test(name)) crumbs.push({ name, item: null }); } };
  for (const a of m[2].matchAll(/<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    loose(m[2].slice(last, a.index));
    crumbs.push({ name: textOf(a[2]), item: new URL(decode(a[1]), canonical).href });
    last = a.index + a[0].length;
  }
  loose(m[2].slice(last));
  const trail = crumbs.filter((c, i) => c.item !== null || i === crumbs.length - 1); // only the page itself has no link
  if (trail.length !== crumbs.length) return [];
  if (trail.length && !trail.at(-1).item) trail.at(-1).item = canonical;
  return trail.filter((c, i) => i === 0 || c.item !== trail[i - 1].item);
}

export function bake(html, file) {
  const clean = html.replace(OWN, '');
  const canonical = /<link\b(?=[^>]*rel=["']canonical["'])[^>]*href=["']([^"']+)["']/i.exec(clean)?.[1];
  if (!canonical || !/<\/head>/i.test(clean) || /<meta\b(?=[^>]*name=["']robots["'])[^>]*noindex/i.test(clean) || /"BreadcrumbList"/.test(clean)) return clean;
  const slug = p => p.replace(/(?:^|\/)index\.html$/, '').replace(/\.html$/, '').replace(/\/+$/, '').split('/').pop();
  if (slug(new URL(canonical).pathname) !== slug(file)) return clean;
  const trail = crumbsOf(clean, canonical);
  if (trail.length < 2) return clean;
  const json = JSON.stringify({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', '@id': `${canonical}#breadcrumb`, itemListElement: trail.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.item })) }).replace(/<\//g, '<\\/');
  const at = clean.search(/\s*<\/head>/i);
  return `${clean.slice(0, at)}\n<script type="application/ld+json" data-breadcrumbs="1">${json}</script>${clean.slice(at)}`;
}

const pages = (function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(d => d.isDirectory() ? (SKIP.has(d.name) || d.name.startsWith('.') ? [] : walk(join(dir, d.name))) : d.name.endsWith('.html') ? [join(dir, d.name)] : []);
})(ROOT);
const check = process.argv.includes('--check');
let baked = 0;
const stale = [];
for (const path of pages) {
  const file = relative(ROOT, path).split('\\').join('/');
  const html = readFileSync(path, 'utf8');
  const next = bake(html, file);
  if (next.includes('data-breadcrumbs="1"')) baked++;
  if (next !== html) { stale.push(file); if (!check) writeFileSync(path, next); }
}
if (check && stale.length) { console.error(`breadcrumbs: ${stale.length} pages are not up to date, run node scripts/breadcrumbs.mjs. First: ${stale[0]}`); process.exit(1); }
if (check && !baked) { console.error('breadcrumbs: no page has a BreadcrumbList from this script'); process.exit(1); }
console.log(`breadcrumbs: ${baked} of ${pages.length} pages carry the trail they show${check ? '' : `, ${stale.length} written`}`);
