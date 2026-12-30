// markdown-for-agents.mjs · Renommée. When an AI agent asks for text/markdown, answer with the page's own words as
// markdown (the page it would have been served, converted at the edge). Same words, a fraction of the tokens; noindex
// and a canonical link to the page, so search engines see nothing new. Everyone else is untouched.
//
// The converter reads the page from top to bottom and keeps every word a visitor reads, in page order: hero, sections,
// accordion questions with their answers, asides, tables. It leaves out the site menu, the footer, forms with their
// field labels, and anything the page hides. It adds no words. scripts/markdown-for-agents.test.mjs checks this on every page.
const ENTITIES = { nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ', shy: '', zwnj: '', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', mdash: '—', ndash: '–', hellip: '…', middot: '·', bull: '•', rarr: '→', larr: '←', uarr: '↑', darr: '↓', rsaquo: '›', lsaquo: '‹', raquo: '»', laquo: '«', copy: '©', reg: '®', trade: '™', sect: '§', para: '¶', times: '×', divide: '÷', minus: '−', plusmn: '±', asymp: '≈', le: '≤', ge: '≥', ne: '≠', deg: '°', frac12: '½', frac14: '¼', frac34: '¾', check: '✓', cent: '¢', pound: '£', euro: '€', ordm: 'º', ordf: 'ª', eacute: 'é', ntilde: 'ñ', dagger: '†', star: '☆', starf: '★', phone: '☎' };
const decode = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e) => {
  if (e[0] !== '#') return Object.hasOwn(ENTITIES, e) ? ENTITIES[e] : m;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
});
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style', 'textarea', 'title', 'noscript', 'template', 'svg', 'iframe', 'select']); // read past to the closing tag
const SKIP = new Set(['nav', 'footer', 'form', 'dialog', 'label', 'legend', 'canvas', 'video', 'audio', 'object']); // never page words
const BLOCK = new Set(['address', 'article', 'aside', 'blockquote', 'body', 'dd', 'details', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'caption', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul']);
const TAG = /<!--[\s\S]*?-->|<!\w[^>]*>|<\/([a-z][\w-]*)\s*>|<([a-z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
const attr = (src, name) => { const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(src); return m ? decode(m[1] ?? m[2] ?? m[3]) : null; };
const CARD = /<(?:div|h[1-6]|p|ul|li|article|section|figure)\b/i; // a link around a whole card
const plain = s => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
// An accordion is content even while it is closed: its question is a heading and its answer stays.
const QUESTION = /(?:^|\s)(?:fq|faq-q|faq-question|faq__question|accordion-question)(?:\s|$)/i;
const ANSWER = /faq|accordion|answer/i;
const ASKS = /\?\W*$/;

export function htmlToMarkdown(html, { url = '' } = {}) {
  const h = String(html ?? '');
  const title = decode(h.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').replace(/\s+/g, ' ').trim();
  const meta = h.match(/<meta\b(?=[^>]*\bname=["']description["'])(?:[^>"']|"[^"]*"|'[^']*')*>/i)?.[0];
  const desc = (meta && attr(meta.slice(5, -1), 'content') || '').replace(/\s+/g, ' ').trim();
  const start = h.search(/<body\b/i);
  const b = start < 0 ? h : h.slice(start);
  const lower = b.toLowerCase();
  const out = []; // { kind, line }
  const seen = new Set();
  if (title) out.push({ line: `# ${title}` });
  if (desc) out.push({ line: `> ${desc}` });
  if (url) out.push({ line: `Source: ${url}` });

  const stack = []; // open elements: { tag, skip, ... }
  let skip = 0, buf = '', row = null, pre = 0, blocks = 0;
  const within = tag => stack.some(e => e.tag === tag);
  const clean = s => s.replace(/\s+/g, ' ').replace(/\*\*\s*\*\*|(?<!\*)\*\s+\*(?!\*)/g, ' ').replace(/\s+/g, ' ').trim();
  const push = (kind, line) => {
    if (kind === 'p') { if (seen.has(line)) return; seen.add(line); }
    out.push({ kind, line });
  };
  // Close the text read so far as one block, in the shape of the element it sits in.
  const flush = () => {
    let text = pre ? buf.trim() : clean(buf);
    buf = ''; blocks++;
    if (!pre && (text.match(/\*\*/g) ?? []).length % 2) text = clean(text.replace(/\*\*/g, ' ')); // bold that spans blocks
    if (!text || !/[\p{L}\p{N}]/u.test(text)) return;
    if (row) { row[row.length - 1] = `${row[row.length - 1]} ${text}`.trim(); return; }
    for (let i = stack.length - 1; i >= 0; i--) {
      const e = stack[i], t = e.tag;
      if (/^h[1-6]$/.test(t) || t === 'summary' || e.question) {
        const words = text.replace(/\*\*/g, '').replace(/[\s+▾▼⌄›»→−-]+$/u, '');
        if (!words || words === title) return;
        const level = t === 'h1' ? 2 : t[0] === 'h' ? +t[1] : 3;
        return push('h', `${'#'.repeat(Math.min(6, level))} ${words}`);
      }
      if (t === 'pre') return push('pre', '```\n' + text + '\n```');
      if (t === 'li') return push(e.text ? 'li2' : 'li', `${e.text ? '  ' : '- '}${(e.text = true, text)}`);
      if (t === 'blockquote') return push('q', `> ${text}`);
      if (t === 'dt') return push('p', `**${text.replace(/\*\*/g, '')}**`);
    }
    push('p', text);
  };
  const open = (tag, src, at) => {
    const cls = attr(src, 'class') ?? '';
    const hides = SKIP.has(tag) || /(?:^|\s)hidden(?:\s|=|$)/i.test(src.replace(/"[^"]*"|'[^']*'/g, '""')) || /^true$/i.test(attr(src, 'aria-hidden') ?? '')
      || /^(dialog|alertdialog|navigation|contentinfo)$/i.test(attr(src, 'role') ?? '') || /(?:^|\s)(skip|skip-link|skip-to-content|skiplink|sr-only|visually-hidden)(?:\s|$)/i.test(cls)
      || (!ANSWER.test(cls) && /display\s*:\s*none|visibility\s*:\s*hidden|(?:left|top)\s*:\s*-\d{4,}px/i.test(attr(src, 'style') ?? ''))
      // The site's own top bar is a menu. A <header> that opens the page (it holds the h1) or a section is content.
      || (tag === 'header' && !within('main') && !within('article') && !within('section') && !/<h1\b/i.test(b.slice(at, lower.indexOf('</header', at) + 1 || undefined)));
    const e = { tag, skip: hides };
    if (QUESTION.test(cls)) e.question = true;
    if (tag === 'button') { e.question ||= ASKS.test(plain(b.slice(at, lower.indexOf('</button', at)))); e.skip = hides || !(e.question || stack.some(x => /^h[1-6]$|^summary$/.test(x.tag))); }
    if (tag === 'a') { const end = lower.indexOf('</a', at); e.card = CARD.test(b.slice(at, end < 0 ? at : end)); }
    return e;
  };
  const opened = e => {
    if (e.skip) { skip++; return; }
    if (skip) return;
    if (e.question || e.card || BLOCK.has(e.tag)) flush();
    else if (gap) buf += ' '; // chips such as <span>A</span><span>B</span> read as two words
  };
  const begin = (e, src) => {
    if (skip) return;
    if (e.tag === 'tr') row = [];
    else if ((e.tag === 'td' || e.tag === 'th') && row) row.push('');
    else if (e.tag === 'pre') pre++;
    else if (e.tag === 'strong' || e.tag === 'b') buf += '**';
    else if (e.tag === 'em' || e.tag === 'i') buf += '*';
    else if (e.tag === 'code') buf += '`';
    else if (e.tag === 'a') { e.href = attr(src, 'href'); e.from = buf.length; e.blocks = blocks; e.line = out.length; }
  };
  const close = e => {
    if (e.skip) { skip--; return; }
    if (skip) return;
    if (e.tag === 'strong' || e.tag === 'b') buf = buf.endsWith('**') ? buf.slice(0, -2) : buf.replace(/\s*$/, s => '**' + s);
    else if (e.tag === 'em' || e.tag === 'i') buf = buf.endsWith('*') && !buf.endsWith('**') ? buf.slice(0, -1) : buf.replace(/\s*$/, s => '*' + s);
    else if (e.tag === 'code') buf += '`';
    else if (e.tag === 'a' && e.href && !e.href.startsWith('#') && !/^javascript:/i.test(e.href)) {
      let abs = e.href; try { abs = url ? new URL(e.href, url).href : e.href; } catch { /* keep */ }
      if (e.card) flush();
      if (e.blocks === blocks) { const text = clean(buf.slice(e.from)); if (text) buf = `${buf.slice(0, e.from)}[${text}](${abs}) `; }
      else { // the card's heading, or its first line, carries the link
        const lines = out.slice(e.line).filter(l => l.kind !== 'tr' && l.kind !== 'pre' && !l.line.includes(']('));
        const l = lines.find(x => x.kind === 'h') ?? lines[0];
        if (l) l.line = l.line.replace(/^((?:#+|-|>) | {2})?([\s\S]*)$/, (_, mark = '', words) => `${mark}[${words}](${abs})`);
      }
    }
    if (e.question || BLOCK.has(e.tag)) flush();
    if (e.tag === 'pre') pre--;
    if (e.tag === 'tr' && row) { const cells = row.map(c => c.replace(/\|/g, '\\|')); row = null; if (cells.some(Boolean)) push('tr', `| ${cells.join(' | ')} |`); }
  };
  const shut = () => { const e = stack[stack.length - 1]; close(e); stack.pop(); return e.tag; };
  const text = s => { if (skip || !s) return; const t = decode(s).replace(/\u00a0/g, ' '); buf += (/\d\**$/.test(buf) && /^\p{Lu}/u.test(t) ? ' ' : '') + t; }; // <span>01</span>The reads as "01 The"

  let last = 0, m, gap = false;
  TAG.lastIndex = 0;
  while ((m = TAG.exec(b))) {
    gap = !m[1] && last === m.index && /<\/(?:span|b|strong|i|em|small|a|time)>$/i.test(b.slice(Math.max(0, last - 9), last)) && /^(?:span|b|strong|i|em|small|a|time)$/i.test(m[2] ?? '');
    text(b.slice(last, m.index));
    last = TAG.lastIndex;
    if (m[1]) {
      const tag = m[1].toLowerCase();
      if (stack.some(e => e.tag === tag)) while (shut() !== tag);
    } else if (m[2]) {
      const tag = m[2].toLowerCase();
      if (tag === 'br' && !skip) buf += pre ? '\n' : ' ';
      if (RAW.has(tag)) {
        const end = lower.indexOf(`</${tag}`, last);
        if (!/\/\s*$/.test(m[3])) TAG.lastIndex = last = end < 0 ? b.length : lower.indexOf('>', end) + 1;
        continue;
      }
      if (VOID.has(tag) || /\/\s*$/.test(m[3])) { if (tag === 'hr' && !skip) flush(); continue; }
      // End tags the page may leave out.
      const top = stack[stack.length - 1]?.tag;
      if ((top === 'p' && BLOCK.has(tag)) || (top === 'li' && tag === 'li') || ((top === 'td' || top === 'th') && (tag === 'td' || tag === 'th')) || ((top === 'dt' || top === 'dd') && (tag === 'dt' || tag === 'dd'))) shut();
      const e = open(tag, m[3], last);
      opened(e);
      stack.push(e);
      begin(e, m[3]);
    }
  }
  text(b.slice(last));
  while (stack.length) shut();
  flush();

  // Lists and tables stay on consecutive lines; a table's first row is its header.
  let md = '';
  out.forEach(({ kind, line }, k) => {
    const prev = out[k - 1]?.kind;
    const joined = (kind === 'li' && (prev === 'li' || prev === 'li2')) || (kind === 'tr' && prev === 'tr') || (kind === 'li2' && (prev === 'li' || prev === 'li2'));
    md += k === 0 ? line : (joined ? '\n' : '\n\n') + line;
    if (kind === 'tr' && prev !== 'tr') md += `\n|${' --- |'.repeat(line.split(' | ').length)}`;
  });
  return md.trim() + '\n';
}

export function wantsMarkdown(request) {
  const url = new URL(request.url);
  return /text\/markdown/i.test(request.headers.get('accept') || '') && !request.headers.get('x-renommee-md') && (request.method === 'GET' || request.method === 'HEAD') && !/\.[a-z0-9]{1,6}$/i.test(url.pathname) && !url.pathname.startsWith('/api/');
}

export function markdownForAgents(request) {
  if (!wantsMarkdown(request)) return null;
  const url = new URL(request.url);
  return fetch(url.href, { headers: { accept: 'text/html', 'x-renommee-md': '1', 'user-agent': request.headers.get('user-agent') || '' }, redirect: 'manual' }).then(async r => {
    if (!r.ok || !/text\/html/i.test(r.headers.get('content-type') || '')) return undefined; // redirects and errors pass through as usual
    const md = htmlToMarkdown(await r.text(), { url: url.origin + url.pathname });
    return new Response(request.method === 'HEAD' ? null : md, { headers: { 'content-type': 'text/markdown; charset=utf-8', vary: 'Accept', 'x-robots-tag': 'noindex', link: '<' + url.origin + url.pathname + '>; rel="canonical"', 'x-markdown-tokens': String(Math.round(md.length / 4)), 'cache-control': 'public, max-age=0, s-maxage=3600' } });
  }).catch(() => undefined);
}
