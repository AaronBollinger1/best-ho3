// assets/lead-events.js names visits sent by AI assistants (ai_source). Runs the real file in a sandbox.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = ["assets/lead-events.js", "lead-events.js"].map(f => path.join(ROOT, f)).find(f => fs.existsSync(f));
const src = fs.readFileSync(file, "utf8");

function load({ referrer = "", search = "", cookie = "" } = {}) {
  const doc = { referrer, cookie, addEventListener() {} };
  const sandbox = { dataLayer: [{ brand_key: "test" }], location: { hostname: "www.example.com", pathname: "/", search, protocol: "https:" }, document: doc };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return { win: sandbox, doc };
}
const events = win => win.dataLayer.filter(x => x && x.event).map(x => x.event);

{ // A ChatGPT referral is named, remembered, and rides on the lead.
  const { win, doc } = load({ referrer: "https://chatgpt.com/" });
  assert.equal(win.bollinsure.aiSource, "chatgpt");
  assert.match(doc.cookie, /^bn_ai=chatgpt; Max-Age=7776000; Path=\/; SameSite=Lax; Secure$/);
  assert.ok(events(win).includes("ai_referral"));
  win.bollinsure.lead({});
  assert.equal(win.dataLayer.find(x => x.event === "generate_lead").ai_source, "chatgpt");
}
{ // utm_source works when the assistant strips the referrer; subdomains match.
  assert.equal(load({ search: "?utm_source=perplexity" }).win.bollinsure.aiSource, "perplexity");
  assert.equal(load({ referrer: "https://www.perplexity.ai/search?q=x" }).win.bollinsure.aiSource, "perplexity");
  assert.equal(load({ search: "?utm_source=chatgpt.com&x=1" }).win.bollinsure.aiSource, "chatgpt");
}
{ // A returning visitor keeps the first assistant; no new landing event without a new referral.
  const { win } = load({ referrer: "https://www.google.com/", cookie: "bn_ai=claude" });
  assert.equal(win.bollinsure.aiSource, "claude");
  assert.ok(!events(win).includes("ai_referral"));
  win.bollinsure.lead({});
  assert.equal(win.dataLayer.find(x => x.event === "generate_lead").ai_source, "claude");
}
{ // Search and ordinary links are not assistants; nothing is added or stored.
  for (const referrer of ["https://www.google.com/", "https://notchatgpt.com/", ""]) {
    const { win, doc } = load({ referrer });
    assert.equal(win.bollinsure.aiSource, "");
    assert.equal(doc.cookie, "");
    win.bollinsure.lead({});
    assert.equal("ai_source" in win.dataLayer.find(x => x.event === "generate_lead"), false);
  }
}
{ // A sandbox with no document fields still loads (the older test's shape).
  const sandbox = { dataLayer: [], location: { hostname: "x", pathname: "/" }, document: { addEventListener() {} } };
  sandbox.window = sandbox; vm.createContext(sandbox); vm.runInContext(src, sandbox);
  assert.equal(typeof sandbox.bollinsure.lead, "function");
}
console.log("lead-events ai_source: ok");
