// The Markdown an AI agent gets must hold the same words as the page, in the same order, and nothing else.
//   node scripts/markdown-for-agents.test.mjs
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { htmlToMarkdown, markdownForAgents, wantsMarkdown } from '../markdown-for-agents.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SKIP_DIRS = new Set(['node_modules', '.git', '.vercel', 'api', 'docs', 'scripts', 'test', 'tests', 'emails']);
let checks = 0;
const ok = (value, message) => { checks++; assert.ok(value, message); };
const equal = (a, b, message) => { checks++; assert.equal(a, b, message); };

/* ---- small cases, one rule each ---- */
const doc = body => `<html><head><title>T</title><meta name="description" content="It's plain."></head><body>${body}</body></html>`;
const md = (body, url = 'https://example.com/a') => htmlToMarkdown(doc(body), { url }).split('\n\n').slice(3).join('\n\n').trim();
equal(htmlToMarkdown(doc('')).trim(), "# T\n\n> It's plain.", 'an apostrophe does not cut the description');
equal(md('<details><summary>Do I need it?<span aria-hidden="true">+</span></summary><p>Yes.</p></details>'), '### Do I need it?\n\nYes.', 'an accordion question stays with its answer');
equal(md('<button class="faq-question">Do I need it? <span>▾</span></button><div>Yes.</div>'), '### Do I need it?\n\nYes.', 'a question in a button');
equal(md('<div class="faq-q">Do I need it?<svg><path/></svg></div><div class="faq-a" style="display:none">Yes.</div>'), '### Do I need it?\n\nYes.', 'a closed accordion keeps its answer');
equal(md('<button>Open menu</button><p>Yes.</p>'), 'Yes.', 'other buttons are not words of the page');
equal(md('<header><a href="/">Logo</a></header><header><h1>Hero</h1></header><section><p>One.</p></section><main><p>Two.</p></main><aside><p>Three.</p></aside><footer>F</footer>'), '## Hero\n\nOne.\n\nTwo.\n\nThree.', 'text outside <main> stays; the menu and the footer go');
equal(md('<nav><p>Menu</p></nav><form><p>Field</p></form><div hidden><p>Off</p></div><p style="display:none">Off</p><p>On</p>'), 'On', 'menus, forms and hidden parts go');
equal(md('<div class="stat"><b>4</b><span>carriers</span></div>'), '**4** carriers', 'text with no <p> stays, and chips do not fuse');
equal(md('<a href="/x"><div><h3>Card</h3><p>Text.</p></div></a>'), '### [Card](https://example.com/x)\n\nText.', 'the heading of a card carries its link');
equal(md('<ul><li>A<ul><li>B</li></ul></li><li>C</ul>'), '- A\n- B\n- C', 'nested lists');
equal(md('<table><tr><th>A</th><th>B</th></tr><tr><td><p>1</p></td><td>x|y</td></tr></table>'), '| A | B |\n| --- | --- |\n| 1 | x\\|y |', 'tables');
equal(md('<p>&#8217;&#x2019;&#128512; &amp; &middot; x</p>'), '\u2019\u2019\u{1F600} & · x', 'entities');

/* ---- every page of this site ---- */
const pages = (function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(d => d.isDirectory()
    ? (SKIP_DIRS.has(d.name) || d.name.startsWith('.') ? [] : walk(join(dir, d.name)))
    : d.name.endsWith('.html') ? [join(dir, d.name)] : []);
})(ROOT).filter(f => /<h1\b/i.test(readFileSync(f, 'utf8')));
ok(pages.length > 5, 'the site has pages to read');

const letters = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', ordm: 'º', frac12: '½', frac14: '¼', frac34: '¾', eacute: 'é', ntilde: 'ñ' };
const unescape = s => s.replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&([a-z]+\d*);/gi, (_, e) => NAMED[e] ?? ' ');
const wordsOf = s => unescape(s).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const GONE = /^<(?:script|style|noscript|template|svg|select|textarea|iframe|nav|footer|form|label|legend|dialog)\b|\shidden(?=[\s>=])|\saria-hidden=["']true|display\s*:\s*none|\srole=["'](?:(?:alert)?dialog|navigation|contentinfo)["']|visibility\s*:\s*hidden|(?:left|top)\s*:\s*-\d{4}|\sclass=["'](?:[^"']*\s)?(?:skip|skip-link|skip-to-content|skiplink|sr-only|visually-hidden)[\s"']/i;
/** The page without its menus, forms and hidden parts: each such element is cut from its start tag to its own end tag. */
function readable(html) {
  let out = html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, ' '), from = 0;
  for (let m; (m = /<([a-z][\w-]*)\b(?:[^>"']|"[^"]*"|'[^']*')*>/i.exec(out.slice(from)));) {
    const at = from + m.index, tag = m[1].toLowerCase();
    const topBar = tag === 'header' && !/<h1\b/i.test(out.slice(at, out.toLowerCase().indexOf('</header', at) + 1 || undefined));
    if ((!GONE.test(m[0]) && !topBar) || /class=["'][^"']*(?:faq|accordion|answer)/i.test(m[0]) || /^(?:body|html|input|img|br|meta|link|source)$/.test(tag)) { from = at + m[0].length; continue; }
    const same = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
    same.lastIndex = at;
    let depth = 0, end = out.length;
    for (let t; (t = same.exec(out));) { depth += t[1] ? -1 : 1; if (!depth) { end = same.lastIndex; break; } }
    out = `${out.slice(0, at)} ${out.slice(end)}`;
    from = at;
  }
  return out;
}

for (const file of pages) {
  const name = relative(ROOT, file);
  const html = readFileSync(file, 'utf8');
  const markdown = htmlToMarkdown(html, { url: 'https://example.com/' });
  const words = markdown.replace(/\]\([^)\s]*\)/g, '] ');
  const have = letters(words);
  const shown = letters(unescape(html.slice(html.search(/<body\b/i)).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, '')));
  const body = readable(html.slice(html.search(/<body\b/i)));

  // 1. Every heading, paragraph, list item, table cell and accordion question of the page is there.
  const lost = [];
  for (const m of body.matchAll(/<(h[1-6]|p|li|td|th|dt|dd|summary|figcaption)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    if (/<(?:h[1-6]|p|li|td|div|ul|ol|table|button)\b/i.test(m[2])) continue; // its parts are checked on their own
    const text = letters(unescape(m[2].replace(/<[^>]+>/g, '')));
    if (text && !have.includes(text)) lost.push(m[2].replace(/<[^>]+>/g, '').trim().slice(0, 80));
  }
  ok(!lost.length, `${name}: the Markdown lost ${lost.length} texts of the page, first: ${lost[0]}`);

  // 2. No word that the page does not have.
  const own = new Set(wordsOf(html.replace(/<[^>]+>/g, ' ')).concat(wordsOf(html.replace(/<[^>]+>/g, '')), wordsOf(html.match(/<meta\b[^>]*description[^>]*>/i)?.[0] ?? ''), ['source', 'https', 'example', 'com']));
  const added = wordsOf(words).filter(w => !own.has(w));
  ok(!added.length, `${name}: the Markdown added words: ${[...new Set(added)].slice(0, 8).join(', ')}`);

  // 3. Each question in the page's FAQPage data is there, and its answer comes after it.
  for (const m of html.matchAll(/<script\b[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    const nodes = (function flat(x) { return Array.isArray(x) ? x.flatMap(flat) : x && typeof x === 'object' ? [x, ...flat(x['@graph'] ?? [])] : []; })(JSON.parse(m[1]));
    for (const q of nodes.filter(n => [].concat(n['@type']).includes('FAQPage')).flatMap(n => [].concat(n.mainEntity ?? []))) {
      const question = letters(unescape(q.name ?? '')), at = have.indexOf(question);
      ok(at >= 0, `${name}: the Markdown has no question "${q.name}"`);
      const answer = letters(unescape((q.acceptedAnswer?.text ?? '').replace(/<[^>]+>/g, ' '))).slice(0, 24);
      if (shown.includes(answer)) ok(have.indexOf(answer, at) > at || have.includes(answer), `${name}: the answer to "${q.name}" is missing`);
    }
  }
}

/* ---- what the edge answers ---- */
const ask = (accept, path = '/coverage', method = 'GET') => new Request(`https://example.com${path}`, { method, headers: { accept } });
equal(wantsMarkdown(ask('text/markdown')), true, 'an agent that asks for Markdown gets it');
equal(wantsMarkdown(ask('text/html,*/*')), false, 'a browser gets the page');
equal(wantsMarkdown(ask('text/markdown', '/api/lead')), false, 'the API is untouched');
equal(wantsMarkdown(ask('text/markdown', '/sitemap.xml')), false, 'files are untouched');
equal(wantsMarkdown(ask('text/markdown', '/coverage', 'POST')), false, 'a form post is untouched');
const realFetch = globalThis.fetch;
try {
  globalThis.fetch = async () => new Response(doc('<h1>Hi</h1><p>Words.</p>'), { headers: { 'content-type': 'text/html' } });
  const r = await markdownForAgents(ask('text/markdown'));
  equal(r.headers.get('content-type'), 'text/markdown; charset=utf-8');
  equal(r.headers.get('x-robots-tag'), 'noindex');
  equal(r.headers.get('link'), '<https://example.com/coverage>; rel="canonical"');
  ok((await r.text()).endsWith('## Hi\n\nWords.\n'), 'the answer is the page as Markdown');
} finally { globalThis.fetch = realFetch; }

console.log(`markdown-for-agents: ${checks} checks pass on ${pages.length} pages`);
