// markdown-for-agents.mjs · Renommée. When an AI agent asks for text/markdown, answer with the page's own words as
// markdown (the page it would have been served, converted at the edge). Same words, a fraction of the tokens; noindex
// and a canonical link to the page, so search engines see nothing new. Everyone else is untouched.
function htmlToMarkdown(html, { url = '' } = {}) {
  let h = String(html ?? '');
  const title = (h.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').replace(/\s+/g, ' ').trim();
  const desc = h.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i)?.[1] ?? '';
  // <main> when the page has one; one <article> when it is the page (several are cards); otherwise the body.
  const body = h.match(/<body[\s\S]*?<\/body>/i)?.[0] ?? h;
  const main = h.match(/<main[\s\S]*?<\/main>/i)?.[0] ?? ((h.match(/<article\b/gi) ?? []).length === 1 ? h.match(/<article[\s\S]*?<\/article>/i)?.[0] : null) ?? body;
  const ent = s => s.replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&ldquo;|&rdquo;/g, '"').replace(/&mdash;/g, '—').replace(/&ndash;/g, '–').replace(/&hellip;/g, '…').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
  const inline = s => ent(s
    .replace(/<a\b[^>]*href=["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, t) => { const text = t.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(); if (!text) return ''; let abs = href; try { abs = url ? new URL(href, url).href : href; } catch { /* keep */ } return /^(mailto|tel):/.test(href) || abs ? `[${text}](${abs})` : text; })
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, t, x) => '**' + x + '**').replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, t, x) => '*' + x + '*')
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_, x) => '`' + x + '`').replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
  let b = main
    .replace(/<(script|style|noscript|template|svg|form|nav|header|footer|aside|iframe|button|select)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const out = [];
  if (title) out.push(`# ${ent(title)}`);
  if (desc) out.push(`> ${ent(desc)}`);
  if (url) out.push(`Source: ${url}`);
  // Walk block elements in order.
  const re = /<(h[1-6]|p|li|blockquote|pre|tr|dt|dd|figcaption)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m, seen = new Set();
  while ((m = re.exec(b))) {
    const tag = m[1].toLowerCase(), inner = m[2];
    if (tag === 'li' && /<(ul|ol)\b/i.test(inner)) continue; // nested lists: the inner items come on their own
    let line;
    if (tag[0] === 'h') { const t = inline(inner); if (!t || t === ent(title)) continue; line = `${'#'.repeat(Math.min(6, +tag[1] + (tag === 'h1' ? 1 : 0)))} ${t}`; }
    else if (tag === 'li') { const t = inline(inner); if (!t) continue; line = `- ${t}`; }
    else if (tag === 'blockquote') { const t = inline(inner); if (!t) continue; line = `> ${t}`; }
    else if (tag === 'pre') { line = '```\n' + ent(inner.replace(/<[^>]+>/g, '')).trim() + '\n```'; }
    else if (tag === 'tr') { const cells = [...inner.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map(c => inline(c[1]).replace(/\|/g, '\\|')); if (!cells.length) continue; line = `| ${cells.join(' | ')} |`; }
    else if (tag === 'dt') { const t = inline(inner); if (!t) continue; line = `**${t}**`; }
    else { const t = inline(inner); if (!t || t.length < 2) continue; line = t; }
    if (seen.has(line)) continue; seen.add(line);
    out.push(line);
  }
  // Lists and tables stay on consecutive lines; a table's first row is its header.
  let md = '';
  for (let k = 0; k < out.length; k++) {
    const cur = out[k], prev = out[k - 1] ?? '';
    const kind = x => (x.startsWith('- ') ? 'li' : x.startsWith('| ') ? 'tr' : '');
    md += k === 0 ? cur : (kind(cur) && kind(cur) === kind(prev) ? '\n' : '\n\n') + cur;
    if (kind(cur) === 'tr' && kind(prev) !== 'tr') md += `\n|${' --- |'.repeat(cur.split(' | ').length)}`;
  }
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
