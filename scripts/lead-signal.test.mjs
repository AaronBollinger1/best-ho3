// A lead is counted when the server took it, and only then (29 Dec 2026). When the server cannot be reached, the visitor
// sees an error and keeps the answers: BestEPLI said "thank you" and cleared them. This runs the page's own submit code.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const FILE = 'assets/ho-wizard.js', NAME = 'submitLegacy', TYPE = 'ho3', DONE = /clearDraft/;
const src = readFileSync(new URL('../' + FILE, import.meta.url), 'utf8');
const from = src.search(new RegExp(`(async )?function ${NAME}\\(`)); assert.ok(from >= 0, `${FILE} has ${NAME}()`);
let end = src.indexOf('{', from), depth = 0; do { if (src[end] === '{') depth++; if (src[end] === '}') depth--; end++; } while (depth);
const code = src.slice(from, end);

async function run(fetch) {
  const said = [], leads = [];
  // Every helper of the page is a stand-in that writes down its own name.
  const node = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : k === 'forEach' ? () => {} : node()), set: () => true, apply: () => node() });
  const known = { fetch, Promise, JSON, Error, console, document: node(), state: {}, validateStep: () => ({ ok: true }), validFinal: () => true, window: { bollinsure: { lead: d => leads.push(d.lead_type) }, __ho: { getPayload: () => ({}) } } };
  const scope = new Proxy(known, { has: () => true, get: (t, k) => (k === Symbol.unscopables ? undefined : k in t ? t[k] : k in globalThis ? globalThis[k] : () => { said.push(String(k)); return node(); }) });
  await new Function('scope', `with (scope) { ${code}; return ${NAME}({ querySelector: () => null, querySelectorAll: () => [] }); }`)(scope);
  await new Promise(r => setTimeout(r, 20));
  return { said: said.join(' '), leads };
}
const answer = (status, body) => async () => ({ ok: status < 400, status, json: async () => body, text: async () => '' });
const good = await run(answer(200, { ok: true }));
assert.deepEqual(good.leads, [TYPE], 'one lead when the server took it'); assert.match(good.said, DONE);
for (const [what, f] of [['no connection', async () => { throw new TypeError('Failed to fetch'); }], ['not found', answer(404, { error: 'x' })], ['server error', answer(500, { error: 'x' })]]) {
  const r = await run(f); assert.deepEqual(r.leads, [], `${what}: no lead is counted`); assert.doesNotMatch(r.said, DONE, `${what}: the answers stay and there is no thank-you`);
}
console.log(`lead signal: ${NAME}() counts a lead only when the server took it`);
