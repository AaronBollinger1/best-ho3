/* Bollinsure estate — lead conversion events.
   ============================================================================
   The GTM container (GTM-5QM55LTJ) already has GA4 tags configured for
   generate_lead, phone_click, form_start and email_click, bound to G-2C0V0NWB3Z
   with the Ads conversion AW-18196791997 present. Until 2026-08-01 exactly one
   of the ten properties ever pushed the event those tags listen for. The other
   nine sent nothing, so GA4 recorded no conversions for them and Google Ads had
   nothing to optimise against — the tags were not broken, they were never fired.

   This file is IDENTICAL on every property. Do not fork it. Site identity comes
   from the brand_key already pushed into dataLayer by the GTM bootstrap, so
   there is nothing per-site to configure and nothing per-site to get wrong.

   Public API:
     bollinsure.lead(detail)   — call once on a confirmed submission
     bollinsure.track(evt, d)  — anything else worth measuring

   Click tracking for tel:, mailto: and quote links wires itself on load.

   AI assistants (2026-12-04). GA4 files a visit sent by ChatGPT, Perplexity,
   Gemini, Claude or Copilot under "Referral", so an assistant-sent lead looked
   like any other link. The referrer (or utm_source) is now matched against the
   same list bollinsure.com/lead-events.js uses, kept for 90 days in a
   first-party cookie that holds only the assistant's name, and added as
   ai_source to every event this file pushes. Register ai_source as an
   event-scoped custom dimension in GA4 to report on it.
   ========================================================================== */
(function (w, d) {
  "use strict";

  w.dataLayer = w.dataLayer || [];

  function brandKey() {
    // The GTM bootstrap pushes {brand_key:'…'} before this file loads.
    for (var i = w.dataLayer.length - 1; i >= 0; i--) {
      if (w.dataLayer[i] && w.dataLayer[i].brand_key) return w.dataLayer[i].brand_key;
    }
    return (w.location.hostname || "").replace(/^www\./, "").split(".")[0] || "unknown";
  }

  // ── AI assistants that send visitors ────────────────────────────────────────
  // [id, referrer hosts, utm_source values]. Same list as bollinsure.com.
  var AI_SOURCES = [
    ["chatgpt", ["chatgpt.com", "chat.openai.com"], ["chatgpt.com", "chatgpt"]],
    ["perplexity", ["perplexity.ai"], ["perplexity", "perplexity.ai"]],
    ["gemini", ["gemini.google.com", "bard.google.com"], ["gemini"]],
    ["copilot", ["copilot.microsoft.com", "copilot.cloud.microsoft"], ["copilot"]],
    ["claude", ["claude.ai"], ["claude", "claude.ai"]],
    ["deepseek", ["chat.deepseek.com"], ["deepseek"]],
    ["meta_ai", ["meta.ai"], ["meta.ai"]],
    ["grok", ["grok.com"], ["grok"]],
    ["mistral", ["chat.mistral.ai"], ["mistral"]],
    ["you", ["you.com"], ["you.com"]]
  ];
  var AI_COOKIE = "bn_ai";

  function aiSourceOf(referrer, utmSource) {
    var m = /^[a-z]+:\/\/([^/:?#]+)/i.exec(String(referrer || ""));
    var host = m ? m[1].toLowerCase().replace(/^www\./, "") : "";
    var utm = String(utmSource || "").trim().toLowerCase();
    for (var i = 0; i < AI_SOURCES.length; i++) {
      var hosts = AI_SOURCES[i][1];
      for (var h = 0; h < hosts.length; h++) {
        if (host && (host === hosts[h] || host.slice(-(hosts[h].length + 1)) === "." + hosts[h])) return AI_SOURCES[i][0];
      }
      if (utm && AI_SOURCES[i][2].indexOf(utm) >= 0) return AI_SOURCES[i][0];
    }
    return "";
  }

  function utmSourceOf(search) {
    var m = /[?&]utm_source=([^&#]*)/.exec(String(search || ""));
    if (!m) return "";
    try { return decodeURIComponent(m[1].replace(/\+/g, " ")); } catch (e) { return m[1]; }
  }

  function readAiCookie() {
    try {
      var m = /(?:^|;\s*)bn_ai=([a-z_]{2,20})(?:;|$)/.exec(d.cookie || "");
      return m ? m[1] : "";
    } catch (e) { return ""; }
  }

  // This page view's assistant (if the visitor just came from one) and the one
  // remembered from an earlier visit. First touch wins, as on bollinsure.com.
  var aiNow = "";
  var aiSource = "";
  try {
    aiNow = aiSourceOf(d.referrer, utmSourceOf(w.location && w.location.search));
    aiSource = readAiCookie() || aiNow;
    if (aiNow && !readAiCookie()) {
      d.cookie = AI_COOKIE + "=" + aiNow + "; Max-Age=" + (90 * 86400) + "; Path=/; SameSite=Lax" +
        (w.location && w.location.protocol === "https:" ? "; Secure" : "");
    }
  } catch (e) { /* no document or cookies here: nothing to attribute */ }

  function push(event, detail) {
    var payload = { event: event, brand_key: brandKey(), page_path: w.location.pathname };
    if (aiSource) payload.ai_source = aiSource;
    for (var k in detail) if (Object.prototype.hasOwnProperty.call(detail, k)) payload[k] = detail[k];
    w.dataLayer.push(payload);
    return payload;
  }

  // ── Global Privacy Control ──────────────────────────────────────────────────
  // The privacy policy tells consumers we honour GPC as an opt-out of sale and
  // sharing. Before 2026-08-01 nothing in the estate read the signal, so that was
  // an assertion rather than a behaviour. The ONLY cross-context-advertising
  // vector on these properties is the Google Ads conversion tag, and that tag
  // fires on the lead event pushed below — so honouring GPC has to mean the lead
  // event never fires for that browser, not that we noted the signal politely.
  //
  // Checkable from the console: with GPC on, bollinsure.gpc === true, no
  // quoteFormSubmitted or generate_lead ever reaches window.dataLayer, and a
  // Consent Mode v2 denial for the three advertising signals is pushed instead.
  var GPC = (function () {
    try { return w.navigator && w.navigator.globalPrivacyControl === true; }
    catch (e) { return false; }
  })();

  function gtag() { w.dataLayer.push(arguments); }

  if (GPC) {
    gtag("consent", "update", {
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied"
    });
    push("gpc_opt_out", { gpc: true });
  }

  // A submission can only convert once. Retries, double-clicks and a back-button
  // return to the thank-you state must not each report a lead — that inflates the
  // conversion count Ads bids on, which is worse than reporting nothing.
  var converted = false;

  var api = {
    track: push,

    lead: function (detail) {
      // A GPC browser has opted out of sharing. The conversion never fires.
      if (GPC || converted) return null;
      converted = true;
      detail = detail || {};
      // quoteFormSubmitted is what the container's existing GA4 tag listens for;
      // generate_lead is the GA4 recommended name. Push both so the configured
      // tag keeps working and the standard event is also available.
      var body = {
        value: typeof detail.value === "number" ? detail.value : 1.0,
        currency: detail.currency || "USD"
      };
      for (var k in detail) if (Object.prototype.hasOwnProperty.call(detail, k)) body[k] = detail[k];
      push("quoteFormSubmitted", body);
      push("generate_lead", body);
      return body;
    },

    formStart: (function () {
      var started = false;
      return function (detail) {
        if (started) return;
        started = true;
        push("form_start", detail || {});
      };
    })()
  };

  w.bollinsure = w.bollinsure || {};
  w.bollinsure.lead = api.lead;
  w.bollinsure.track = api.track;
  w.bollinsure.formStart = api.formStart;
  w.bollinsure.gpc = GPC;   // so the privacy page's claim is verifiable, not just stated.
  w.bollinsure.aiSource = aiSource;

  // Make the assistant readable as a dataLayer variable for the Google tag, and
  // record the landing once when this page view itself came from an assistant.
  if (aiSource) w.dataLayer.push({ ai_source: aiSource });
  if (aiNow) push("ai_referral", { ai_landing: true });

  // Delegated click tracking. Attached once, survives re-rendered wizard markup,
  // and costs nothing when nothing matches.
  d.addEventListener("click", function (e) {
    var a = e.target && e.target.closest && e.target.closest("a");
    if (!a) return;
    var href = a.getAttribute("href") || "";
    var zoneEl = a.closest("[data-zone]");
    var zone = zoneEl ? zoneEl.getAttribute("data-zone")
      : a.closest("nav") ? "nav" : a.closest("footer") ? "footer" : "body";
    var label = (a.textContent || "").trim().slice(0, 40);

    var path = href.replace(/^https?:\/\/[^/]+/, "");
    if (href.indexOf("tel:") === 0) push("phone_click", { zone: zone, label: label });
    else if (href.indexOf("mailto:") === 0) push("email_click", { zone: zone, label: label });
    else if (/^\/?(quote|apply)\b/.test(path)) push("quote_click", { zone: zone, label: label });
    // Broker-of-record intent. Previously fired only into Vercel Analytics by an
    // inline shim on one site; it is the highest-intent click a benefits
    // brokerage gets, so it belongs in the shared module and in GA4.
    else if (/^\/?switch-brokers\b/.test(path)) push("bor_click", { zone: zone, label: label });
  }, { passive: true });

  // First interaction with any form field on the page counts as form_start.
  d.addEventListener("focusin", function (e) {
    var t = e.target;
    if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) api.formStart({ field: t.name || t.id || "" });
  }, { passive: true });
})(window, document);
