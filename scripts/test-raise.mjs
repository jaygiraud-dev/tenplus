#!/usr/bin/env node

import { createRequire } from "node:module";
import Module from "node:module";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  normConfig, senderFor, RETIRED_CONFIG_KEYS, fitScore, normBreakdown, hardFilterFailures, dedupeKey, blockedClaims,
  checkDraft, firstTouchesInWindow, sequenceDue, nurtureDue, outreachPriority, agentStagePatch,
  pipelineStage, isDoNotContact, passDncUntil, normProspectInput, effectiveStep, draftRecipient, RUBRIC_KEYS,
  parseLinkedInConnections, matchWarmPaths, investorRowFor, profileFromInvestor, normFirm, normName,
  newInvestorProfile, investorNameFields, investorSource, investorDealPatch,
  numbersIn, unapprovedNumbers, draftHolds, wordCount, DECK_LINK, pausedByDiscard, hasReplied,
  sentMessageFor, isAutoReply, firstReply, stepAfterSend, styleExample, normGmailMessage, QUIET_REFUSALS, NEED_RE, rapportDue, RAPPORT_GAP_DAYS,
  isCanadian, apolloMatchBody, apolloEmailFrom, normTags, tidyText, readableText,
} from "../src/lib/raise.js";
import { GOOGLE_SCOPES } from "../src/lib/googleAuth.js";

const require = createRequire(import.meta.url);
let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};
const codes = (v) => v.refusals.map((r) => r.code);

const NOW = "2026-10-06T16:00:00.000Z";
const TODAY = "2026-10-06";
const daysAgo = (n) => new Date(Date.parse(NOW) - n * 86400000).toISOString();
const FACT = "First production run at Quartz Canning in Riverton, CO, in October 2026";
const LIVE = normConfig({
  round_event_id: "round",
  outreach: { enabled: true },
  approved_facts: [FACT],
});
const FULL = { category_fit: { pts: 30, why: "Backed a functional soda" }, stage_fit: { pts: 20 }, check_size: { pts: 15 }, kava_comfort: { pts: 10 }, strategic_value: { pts: 5 }, recency: { pts: 10 } };
const P = {
  id: "p1", name: "Dana Lee", firm: "Fizz Ventures", email: "dana@fizz.vc", jurisdiction: "WA",
  eligibility_status: "verified", event_id: "e1",
  step: "queued", fit_score: 90, sourced_by: "agent", do_not_contact: false,
};
const EV = { id: "e1", parent_id: "round", kind: "safe", stage: "target", status: "idea" };
const CLEAN = "Hi Dana,\n\nI'm Hendra, co-founder of TenPlus, a canned kava drink. Our first production run is at Quartz Canning this month. The deck is here: {{deck_link}}\n\nWould you have time for a short call next week to see if it's a fit for Fizz?\n\nHendra";
const draft = (over = {}) => checkDraft({ cfg: LIVE, prospect: P, event: EV, touches: [], paths: [], kind: "first_touch", subject: "TenPlus — kava, canned", body: CLEAN, now: NOW, ...over });

const D = normConfig(null);
eq("default: outreach off", D.outreach.enabled, false);
eq("default: no weekly cap", [D.outreach.weekly_first_touch_cap, D.outreach.cap_window_days], [null, 7]);
eq("default: the BC parent is the issuer", [D.issuer, D.issuer_confirmed], ["TenPlus", true]);
eq("sender: Hendra's Gmail signs Hendra", normConfig(null).outreach.gmail_account === "hendra" && senderFor("hendra").name, "Hendra");
eq("sender: Dylan's Gmail signs Dylan", senderFor(normConfig({ outreach: { gmail_account: "dylan" } }).outreach.gmail_account).full_name, "Dylan");
eq("sender: anything else falls back to Hendra", senderFor("bob").account, "hendra");
{
  const agent = readFileSync(new URL("../netlify/functions/raise-agent.js", import.meta.url), "utf8");
  eq("sender: context hands the routine its sender", /sender: R\.senderFor\(cfg\.outreach\.gmail_account\)/.test(agent), true);
}
eq("config: a blank cap is no cap", normConfig({ outreach: { weekly_first_touch_cap: "" } }).outreach.weekly_first_touch_cap, null);
eq("config: a number turns the cap on", normConfig({ outreach: { weekly_first_touch_cap: "15" } }).outreach.weekly_first_touch_cap, 15);
eq("config: the removed counsel's checklist isn't read", [normConfig({ eligibility: { allowed_bases: ["x"], allowed_jurisdictions: ["BC"] }, counsel: { exemptions: "y" } }).eligibility, "counsel" in normConfig({ counsel: {} })], [{ approvers: ["dylan@mytenplus.com", "hendra@mytenplus.com"] }, false]);
eq("config: its keys are listed for the next Settings save to drop", RETIRED_CONFIG_KEYS, [["eligibility", "allowed_bases"], ["eligibility", "allowed_jurisdictions"], ["counsel"]]);
eq("default: the handoff's blocked terms", D.blocked_terms, ["valuation", "guaranteed", "10x", "cures", "treats"]);

eq("fit score: sum of the six criteria", fitScore(FULL, {}), 90);
eq("fit score: Hendra's override wins", fitScore(FULL, { kava_comfort: 15 }), 95);
eq("fit score: points clamp to the weight", fitScore({ ...FULL, category_fit: { pts: 99 } }, {}), 90);
eq("fit score: a missing criterion → null", fitScore({ category_fit: { pts: 30 } }, {}), null);
eq("breakdown keeps the reason", normBreakdown(FULL).category_fit, { pts: 30, why: "Backed a functional soda" });
eq("rubric weights sum to 100", RUBRIC_KEYS.length, 6);
eq("priority: +15 for a warm path of strength 3+", outreachPriority({ fit_score: 70 }, [{ strength: 3, status: "candidate" }], LIVE), 85);
eq("priority: no bonus for a weak or declined path", outreachPriority({ fit_score: 70 }, [{ strength: 2 }, { strength: 5, status: "declined" }], LIVE), 70);

const GOOD = { name: "Dana Lee", firm: "Fizz Ventures", evidence: { last_cpg_deal_date: "2025-11-01", cpg_deal_url: "https://example.com/fizz-leads-soda-seed", last_deal_date: "2026-08-01", min_check_usd: 100000 } };
eq("hard filters: a live CPG investor passes", hardFilterFailures(GOOD, TODAY), []);
eq("hard filters: no CPG deal in 36 months", hardFilterFailures({ evidence: { ...GOOD.evidence, last_cpg_deal_date: "2022-01-15" } }, TODAY), ["no consumer or CPG investment in the last 36 months"]);
eq("hard filters: no source URL", hardFilterFailures({ evidence: { ...GOOD.evidence, cpg_deal_url: "" } }, TODAY), ["no source URL showing a beverage or CPG deal"]);
eq("hard filters: inactive 18 months", hardFilterFailures({ evidence: { ...GOOD.evidence, last_deal_date: "2024-12-01" } }, TODAY), ["inactive: no new deal in 18 months"]);
eq("hard filters: not deploying", hardFilterFailures({ evidence: { ...GOOD.evidence, not_deploying: true } }, TODAY), ["publicly not deploying"]);
eq("hard filters: minimum check over $2M", hardFilterFailures({ evidence: { ...GOOD.evidence, min_check_usd: 3000000 } }, TODAY), ["minimum check above $2M"]);
eq("hard filters: leads only at $10M+ revenue", hardFilterFailures({ evidence: { ...GOOD.evidence, leads_only_above_revenue_usd: 10000000 } }, TODAY), ["leads only at $10M+ revenue"]);
eq("hard filters: unknown deployment is a failure", hardFilterFailures({ evidence: { ...GOOD.evidence, last_deal_date: null } }, TODAY), ["can't verify still deploying: no dated recent deal"]);
eq("prospect input: the deal URL becomes a source", normProspectInput(GOOD).source_urls, ["https://example.com/fizz-leads-soda-seed"]);

eq("dedupe: fund-word noise ignored", dedupeKey({ name: "Dana Lee", firm: "CAVU Venture Partners, LP" }), dedupeKey({ name: "dana  lee", firm: "CAVU Ventures" }));
eq("dedupe: two partners at one firm differ", dedupeKey({ name: "Dana Lee", firm: "CAVU" }) === dedupeKey({ name: "Sam Roe", firm: "CAVU" }), false);
eq("dedupe: accents fold", dedupeKey({ name: "Zoë Moore", firm: "Dörfler Ventures" }), dedupeKey({ name: "Zoe Moore", firm: "Dorfler" }));

const cats = (t) => [...new Set(blockedClaims(t, LIVE).map((h) => h.category))];
eq("claims: a clean founder note passes", blockedClaims(CLEAN, LIVE), []);
eq("claims: valuation", cats("Raising at an $8M valuation"), ["valuation"]);
eq("claims: SAFE terms", cats("$6M post cap, 20% discount"), ["valuation"]);
eq("claims: projected revenue", cats("projected revenue of $2M next year"), ["projection"]);
eq("claims: forward-looking numbers", cats("we expect to hit $1M in sales"), ["projection"]);
eq("claims: return language", cats("a guaranteed 10x"), ["returns"]);
eq("claims: health claim about kava", cats("kava that treats anxiety"), ["health"]);
eq("claims: cures", cats("it cures stress"), ["health"]);
eq("claims: config adds terms", blockedClaims("our moonshot", normConfig({ blocked_terms: ["moonshot"] })).map((h) => h.match), ["moonshot"]);
eq("claims: config can't remove the built-ins", cats("valuation", normConfig({ blocked_terms: [] })).includes("valuation"), true);

eq("gate: everything right → ok", draft().ok, true);
eq("gate: unverified → refused", codes(draft({ prospect: { ...P, eligibility_status: "unverified" } })), ["not_verified"]);
eq("gate: Hendra's yes is enough — no basis, any province or state", [draft({ prospect: { ...P, jurisdiction: "NY" } }).ok, draft({ prospect: { ...P, jurisdiction: null } }).ok], [true, true]);
eq("gate: outreach switched off", codes(draft({ cfg: { ...LIVE, outreach: { ...LIVE.outreach, enabled: false } } })), ["outreach_off"]);
eq("gate: outreach on is the only switch", draft({ cfg: normConfig({ round_event_id: "round", outreach: { enabled: true } }) }).ok, true);
eq("gate: default config refuses everything", draft({ cfg: D }).ok, false);
eq("gate: do-not-contact", codes(draft({ prospect: { ...P, do_not_contact_until: "2027-10-06" } })), ["do_not_contact"]);
eq("gate: not in the round", codes(draft({ prospect: { ...P, event_id: null }, event: null })), ["not_in_round"]);
eq("gate: an investor in another round is not this raise's", codes(draft({ event: { ...EV, parent_id: "bridge" } })), ["not_in_round"]);
eq("gate: investor passed", codes(draft({ event: { ...EV, stage: "passed" } })), ["stage_past_outreach", "stage_lost"]);
eq("gate: no email", codes(draft({ prospect: { ...P, email: null } })), ["no_recipient"]);
eq("gate: agent's list under the score floor", codes(draft({ prospect: { ...P, fit_score: 55 } })), ["low_score"]);
eq("gate: Hendra's own network skips the score floor", draft({ prospect: { ...P, fit_score: null, sourced_by: "manual" } }).ok, true);
eq("gate: a draft already waiting in Gmail", codes(draft({ touches: [{ id: "t", prospect_id: "p1", kind: "first_touch", status: "drafted", created_at: daysAgo(1) }] })), ["not_due", "pending_draft"]);
eq("gate: blocked claim → not ok, no refusal, held", (() => { const v = draft({ body: CLEAN + " We're raising at a $6M valuation." }); return [v.ok, v.refusals.length, v.blocked.map((b) => b.category)]; })(), [false, 0, ["number", "valuation"]]);
eq("gate: replies wait for milestone 4", codes(draft({ kind: "diligence_answer" })), ["reply_kind"]);
eq("recipient: never the caller's choice", draftRecipient(P, "first_touch", [], null), "dana@fizz.vc");

const CAPPED = { ...LIVE, outreach: { ...LIVE.outreach, weekly_first_touch_cap: 15 } };
const others = (n, kind = "first_touch", age = 1, status = "drafted") => Array.from({ length: n }, (_, i) => ({ id: `o${kind}${i}`, prospect_id: `x${i}`, kind, status, created_at: daysAgo(age) }));
eq("no cap: 100 first touches this week, the next is fine", draft({ touches: others(100) }).ok, true);
eq("cap set to 15: 14 in the window → the 15th is ok", draft({ cfg: CAPPED, touches: others(14) }).ok, true);
eq("cap set to 15: the 16th is refused", codes(draft({ cfg: CAPPED, touches: others(15) })), ["cap_reached"]);
eq("cap: intro requests count", codes(draft({ cfg: CAPPED, touches: [...others(10), ...others(5, "intro_request")] })), ["cap_reached"]);
eq("cap: follow-ups don't count", draft({ cfg: CAPPED, touches: others(30, "follow_up") }).ok, true);
eq("cap: rejected drafts don't count", draft({ cfg: CAPPED, touches: others(20, "first_touch", 1, "rejected_by_check") }).ok, true);
eq("cap: discarded drafts still count", codes(draft({ cfg: CAPPED, touches: others(15, "first_touch", 1, "discarded") })), ["cap_reached"]);
eq("cap: older than 7 days falls out", draft({ cfg: CAPPED, touches: others(15, "first_touch", 8) }).ok, true);
eq("cap: counts the window", firstTouchesInWindow([...others(3), ...others(2, "first_touch", 9)], NOW, 7), 3);
eq("cap: follow-ups and updates pass a full week", draft({ cfg: CAPPED, kind: "follow_up", prospect: { ...P, step: "first_touch" }, event: { ...EV, stage: "contacted" }, touches: [...others(15), { id: "f", prospect_id: "p1", kind: "first_touch", status: "sent", created_at: daysAgo(9), sent_at: daysAgo(8) }] }).ok, true);

const sentFirst = (age) => [{ id: "s1", prospect_id: "p1", kind: "first_touch", status: "sent", created_at: daysAgo(age + 1), sent_at: daysAgo(age) }];
const atFirst = { ...P, step: "first_touch" }, contacted = { ...EV, stage: "contacted" };
eq("sequence: follow-up not due 3 days after the first touch was SENT", codes(draft({ kind: "follow_up", prospect: atFirst, event: contacted, touches: sentFirst(3) })), ["too_early"]);
eq("sequence: follow-up due after 7 days", draft({ kind: "follow_up", prospect: atFirst, event: contacted, touches: sentFirst(7) }).ok, true);
eq("sequence: a second first touch is the wrong touch", codes(draft({ prospect: atFirst, event: contacted, touches: sentFirst(10) })), ["wrong_touch"]);
eq("sequence: check-in 21 days after the follow-up", sequenceDue({ ...P, step: "follow_up" }, [{ id: "s2", prospect_id: "p1", kind: "follow_up", sent_at: "2026-09-01T16:00:00.000Z" }], [], LIVE, NOW), { kind: "check_in", due_at: "2026-09-22T16:00:00.000Z" });

const RAP = "Hi Dana,\n\nHave you noticed nobody asks why you're drinking? We made a third option. It's called TenPlus.\n\nHendra";
const rap = (step, over = {}) => draft({ kind: "rapport", series_step: step, body: RAP, agent: false, ...over });
const inRap = { ...P, step: "rapport" };
const rapSent = (step, days, extra = {}) => ({ id: `r${step}`, prospect_id: "p1", kind: "rapport", series_step: step, status: "sent", created_at: daysAgo(days), sent_at: daysAgo(days), ...extra });
eq("rapport: email 1 to a queued investor, no deck link needed", rap(1).ok, true);
eq("rapport: the drafter's deck-link rule doesn't apply to it", codes(rap(1, { agent: true })), []);
eq("rapport: a template without a step is refused", codes(rap(null)), ["no_series_step"]);
eq("rapport: email 1 once the pitch sequence started is refused", codes(rap(1, { prospect: { ...P, step: "first_touch" } })), ["rapport_late"]);
eq("rapport: email 2 before email 1 is refused", codes(rap(2)), ["rapport_not_started"]);
eq("rapport: three days apart", RAPPORT_GAP_DAYS, 3);
eq("rapport: email 2 not due 2 days after email 1 was sent", codes(rap(2, { prospect: inRap, event: { ...EV, stage: "contacted" }, touches: [rapSent(1, 2)] })), ["too_early"]);
eq("rapport: email 2 due 3 days after email 1", rap(2, { prospect: inRap, event: { ...EV, stage: "contacted" }, touches: [rapSent(1, 3)] }).ok, true);
const SITE = normConfig({ round_event_id: "round", outreach: { enabled: true }, approved_facts: [FACT, "TenPlus's website is mytenplus.com."] });
eq("links: a site an approved fact names passes", draftHolds("See https://mytenplus.com and www.mytenplus.com/story", SITE).map((h) => h.category), []);
eq("links: any other site is held", draftHolds("See https://mytenplus.com.evil.io and https://example.com", SITE).map((h) => h.match), ["https://mytenplus.com.evil.io", "https://example.com"]);
eq("links: no approved site, every link held", draftHolds("See https://mytenplus.com", LIVE).map((h) => h.category), ["link"]);
eq("rapport: email 3 skips none", codes(rap(3, { prospect: inRap, event: { ...EV, stage: "contacted" }, touches: [rapSent(1, 8)] })), ["rapport_order"]);
eq("rapport: the same email twice is refused", codes(rap(2, { prospect: inRap, event: { ...EV, stage: "contacted" }, touches: [rapSent(1, 20), rapSent(2, 8)] })), ["rapport_sent"]);
eq("rapport: a reply stops it", codes(rap(2, { prospect: inRap, event: { ...EV, stage: "contacted" }, touches: [rapSent(1, 8), { id: "in", prospect_id: "p1", kind: "reply_in", status: "received", created_at: daysAgo(2) }] })), ["replied"]);
eq("rapport: sending email 1 moves the step to rapport", stepAfterSend(P, "rapport"), "rapport");
eq("rapport: the pitch sequence waits while they're in it", sequenceDue(inRap, [rapSent(1, 30)], [], LIVE, NOW), null);
eq("rapport: no rapport email for 21 days → nurture", [nurtureDue(inRap, [rapSent(5, 20)], LIVE, NOW), nurtureDue(inRap, [rapSent(5, 21)], LIVE, NOW)], [false, true]);
eq("rapportDue: email 1 is due for a queued investor", rapportDue(P, [], 1, NOW), null);
const in4 = new Date(Date.parse(NOW) + 4 * 86400000).toISOString();
eq("rapportDue: email 2 drafted now for 4 days on is due; for now it isn't", [rapportDue(inRap, [rapSent(1, 0)], 2, NOW, in4), rapportDue(inRap, [rapSent(1, 0)], 2, NOW)?.code], [null, "too_early"]);
eq("sequence: strength-3 warm path → intro request first", sequenceDue(P, [], [{ id: "w1", strength: 3, status: "candidate" }], LIVE, NOW).kind, "intro_request");
eq("sequence: with a warm path, a cold first touch is refused", codes(draft({ paths: [{ id: "w1", strength: 4, status: "candidate", connector_email: "amy@x.com" }] })), ["wrong_touch"]);
eq("sequence: the intro request itself is ok", draft({ kind: "intro_request", warm_path_id: "w1", paths: [{ id: "w1", strength: 4, status: "candidate", connector_email: "amy@x.com" }] }).ok, true);
eq("sequence: intro request goes to the connector", draftRecipient(P, "intro_request", [{ id: "w1", connector_email: "amy@x.com" }], "w1"), "amy@x.com");
eq("sequence: weak path → straight to first touch", sequenceDue(P, [], [{ id: "w1", strength: 2, status: "candidate" }], LIVE, NOW).kind, "first_touch");
eq("sequence: every connector declined → go cold", sequenceDue({ ...P, step: "intro_requested" }, [], [{ id: "w1", strength: 4, status: "declined" }], LIVE, NOW).kind, "first_touch");
eq("sequence: nurture gets no cold touch", codes(draft({ kind: "follow_up", prospect: { ...P, step: "nurture" }, event: contacted })), ["nurture"]);
eq("sequence: nurture gets the monthly update", draft({ kind: "update", prospect: { ...P, step: "nurture" }, event: contacted }).ok, true);
eq("sequence: mid-sequence gets no update", codes(draft({ kind: "update", prospect: atFirst, event: contacted })), ["not_for_update"]);
eq("sequence: replied stops the sequence", codes(draft({ kind: "follow_up", prospect: { ...P, step: "replied" }, event: contacted })), ["replied"]);
eq("sequence: unanswered check-in → nurture after 21 days", nurtureDue({ ...P, step: "check_in" }, [{ prospect_id: "p1", kind: "check_in", sent_at: daysAgo(22) }], LIVE, NOW), true);
eq("step: verified + in the round reads as queued", effectiveStep({ step: "scored", eligibility_status: "verified", event_id: "e1" }), "queued");
eq("step: scored but unverified stays scored", effectiveStep({ step: "scored", eligibility_status: "unverified", event_id: null }), "scored");

eq("numbers: read as values", numbersIn("21,334 cans, $250K, 2.04% and 10.0 g").map((n) => n.value), ["21334", "250", "2.04", "10"]);
eq("numbers: only those no approved fact states", unapprovedNumbers("Our first run is October 2026, 21,334 cans", [FACT]).map((n) => n.match), ["21,334"]);
eq("holds: a number not in an approved fact", draft({ body: CLEAN.replace("this month", "this month — 12 doors already reordered") }).blocked.map((b) => [b.category, b.match]), [["number", "12"]]);
eq("holds: a number from an approved fact is fine", draft({ body: CLEAN.replace("this month", "in October 2026") }).ok, true);
eq("holds: numbers in their own name or firm are fine", draft({ prospect: { ...P, firm: "500 Global" }, body: CLEAN.replace("Fizz", "500 Global") }).ok, true);
eq("holds: any link but the deck placeholder", draft({ body: CLEAN + "\nMore: https://mytenplus.com/press" }).blocked.map((b) => b.category), ["link"]);
eq("holds: the placeholder itself is no link", draftHolds(`See ${DECK_LINK}`, LIVE).length, 0);
eq("holds: a claim and a number in one place count once", draftHolds("a 10x return", LIVE).map((b) => b.category), ["returns"]);
eq("length: words counted", wordCount("one two  three\nfour"), 4);
eq("length: over the limit → refused, quietly (the drafter rewrites)", (() => { const v = draft({ body: CLEAN + " word".repeat(120) }); return [codes(v), QUIET_REFUSALS.has("too_long")]; })(), [["too_long"], true]);
eq("length: Hendra's own edit isn't held to it", draft({ body: CLEAN + " word".repeat(120), agent: false }).ok, true);
eq("style sample: addresses and phone numbers masked, dates and figures kept", styleExample("Hi Dana,\nReach me at hendra@mytenplus.com or +1 (360) 555-0142.\nRun 1 is 2026-10-09, 21,334 cans.\nHendra"), "Hi Dana,\nReach me at [email] or [phone].\nRun 1 is 2026-10-09, 21,334 cans.\nHendra");
eq("need: refused, quietly (the drafter rewords)", (() => { const v = draft({ body: CLEAN.replace("this month", "this month — we need a partner") }); return [codes(v), QUIET_REFUSALS.has("says_need")]; })(), [["says_need"], true]);
eq("need: in the subject too", codes(draft({ subject: "What we need" })), ["says_need"]);
eq("need: every form counts, other words don't", ["Needs", "needed", "needing", "needn't", "needle", "needless", "kneed"].map((w) => NEED_RE.test(w)), [true, true, true, true, false, false, false]);
eq("need: Hendra's own edit isn't held to it", draft({ body: CLEAN.replace("this month", "this month — we need a partner"), agent: false }).ok, true);
eq("deck: a first touch must carry the placeholder", codes(draft({ body: CLEAN.replace("The deck is here: {{deck_link}}", "") })), ["no_deck_link"]);
eq("deck: a follow-up needn't", draft({ kind: "follow_up", prospect: atFirst, event: contacted, touches: sentFirst(8), body: "Hi Dana, following up on my note. Hendra" }).ok, true);
const discarded = (released) => ({ id: "d1", prospect_id: "p1", kind: "follow_up", status: "discarded", created_at: daysAgo(1), released_at: released ? daysAgo(0) : null });
eq("deleted draft: the sequence waits for Hendra", [pausedByDiscard(P, [discarded(false)]), sequenceDue(atFirst, [...sentFirst(8), discarded(false)], [], LIVE, NOW)], [true, null]);
eq("deleted draft: a redraft is refused, quietly", (() => { const v = draft({ kind: "follow_up", prospect: atFirst, event: contacted, touches: [...sentFirst(8), discarded(false)], body: "Hi Dana, following up. Hendra" }); return [codes(v), QUIET_REFUSALS.has("draft_deleted")]; })(), [["draft_deleted"], true]);
eq("deleted draft: after Redraft it's due again", draft({ kind: "follow_up", prospect: atFirst, event: contacted, touches: [...sentFirst(8), discarded(true)], body: "Hi Dana, following up. Hendra" }).ok, true);
const reply = (warm) => ({ id: "rin", prospect_id: "p1", kind: "reply_in", status: "received", warm_path_id: warm ? "w1" : null, sent_at: daysAgo(1), created_at: daysAgo(1) });
eq("reply: they wrote back → no more cold email, whatever the step says", [hasReplied(P, [reply(false)]), codes(draft({ kind: "follow_up", prospect: atFirst, event: contacted, touches: [...sentFirst(8), reply(false)], body: "Hi Dana. Hendra" }))], [true, ["replied"]]);
eq("reply: a connector's answer doesn't stop the investor's sequence", hasReplied(P, [reply(true)]), false);
const sentUpdate = (age) => ({ id: "u1", prospect_id: "p1", kind: "update", status: "sent", created_at: daysAgo(age + 1), sent_at: daysAgo(age) });
eq("update: monthly — not 10 days after the last", codes(draft({ kind: "update", prospect: { ...P, step: "nurture" }, event: contacted, touches: [sentUpdate(10)], body: "Hi Dana — our first production run is at Quartz Canning in October 2026. Hendra" })), ["update_too_soon"]);
eq("update: due again after 25 days", draft({ kind: "update", prospect: { ...P, step: "nurture" }, event: contacted, touches: [sentUpdate(26)], body: "Hi Dana — our first production run is at Quartz Canning in October 2026. Hendra" }).ok, true);

const gm = (id, labels, at, headers) => normGmailMessage({ id, threadId: "t1", labelIds: labels, internalDate: String(at), payload: { headers: Object.entries(headers).map(([name, value]) => ({ name, value })) } });
const T0 = Date.parse(NOW);
const touch0 = { created_at: new Date(T0).toISOString() };
eq("sent: the SENT message from the draft's time", sentMessageFor(touch0, [gm("a", ["SENT"], T0 - 86400000, {}), gm("b", ["SENT"], T0 + 3600000, {}), gm("c", ["SENT"], T0 + 7200000, {})])?.id, "b");
eq("sent: nothing sent → null (the draft was deleted)", sentMessageFor(touch0, [gm("a", ["INBOX"], T0 + 1000, {})]), null);
eq("auto-reply: header or out-of-office subject", [isAutoReply(gm("x", [], 0, { "Auto-Submitted": "auto-replied" })), isAutoReply(gm("x", [], 0, { Subject: "Out of Office: back Monday" })), isAutoReply(gm("x", [], 0, { "Auto-Submitted": "no", Subject: "Re: TenPlus" }))], [true, true, false]);
const inbox = [gm("own", ["SENT"], T0 + 1000, { From: "hendra@mytenplus.com" }), gm("ooo", ["INBOX"], T0 + 2000, { From: "Dana <dana@fizz.vc>", Subject: "Automatic reply" }), gm("real", ["INBOX"], T0 + 3000, { From: "Dana Lee <dana@fizz.vc>", Subject: "Re: TenPlus" }), gm("other", ["INBOX"], T0 + 4000, { From: "spam@x.com" })];
eq("reply: their first real answer — not Hendra's, not an auto-reply, from them", firstReply(inbox, { since: T0, me: "hendra@mytenplus.com", from: ["dana@fizz.vc"] })?.id, "real");
eq("reply: nothing before the send counts", firstReply(inbox, { since: T0 + 3000, me: "hendra@mytenplus.com", from: ["dana@fizz.vc"] }), null);
eq("step after send: forward only", [stepAfterSend({ step: "queued" }, "first_touch"), stepAfterSend({ step: "follow_up" }, "first_touch"), stepAfterSend({ step: "replied" }, "check_in"), stepAfterSend({ step: "first_touch" }, "update")], ["first_touch", null, null, null]);
eq("style: Hendra's new text, no quoted history", styleExample("Hi Dana,\n\nGreat to meet you.\n\nHendra\n\nOn Mon, Oct 5, 2026 at 9:00 AM Dana <dana@fizz.vc> wrote:\n> earlier\n> more"), "Hi Dana,\n\nGreat to meet you.\n\nHendra");
eq("config: approved facts, word limit, update gap", [normConfig({ approved_facts: [" a ", "", "b"] }).approved_facts, D.outreach.max_words, D.outreach.update_gap_days, D.approved_facts], [["a", "b"], 120, 25, []]);

eq("pass blocks contact for 12 months", passDncUntil("2026-10-06"), "2027-10-06");
eq("do-not-contact lapses", isDoNotContact({ do_not_contact_until: "2026-10-05" }, TODAY), false);

eq("agent: target → contacted", agentStagePatch({ stage: "target" }, "contacted", TODAY)?.status, "idea");
eq("agent: pass from diligence", agentStagePatch({ stage: "diligence" }, "passed", TODAY)?.status, "lost");
eq("agent: can't pass a signed investor", agentStagePatch({ stage: "docs" }, "passed", TODAY), null);
eq("agent: can't move to meeting", agentStagePatch({ stage: "contacted" }, "meeting", TODAY), null);
eq("agent: can't fund", agentStagePatch({ stage: "docs" }, "funded", TODAY), null);
eq("view: term sheet reads as committed", pipelineStage(P, { stage: "term_sheet" }), "committed");
eq("view: diligence reads as meeting", pipelineStage(P, { stage: "diligence" }), "meeting");
eq("view: dropped reads as passed", pipelineStage(P, { stage: "dropped" }), "passed");


const ROUND = { id: "round", kind: "safe", terms: { valuation_cap: 1 } };
const row = investorRowFor({ name: "Dana Lee", firm: "Fizz Ventures", sourced_by: "agent", why_tenplus: "Led two functional sodas" }, ROUND, TODAY);
eq("join: an investor row as the Board's + Investor makes it", [row.parent_id, row.kind, row.stage, row.status, row.probability_pct, row.counterparty, row.label, JSON.stringify(row.terms)], ["round", "safe", "target", "idea", 0, "Dana Lee", "Fizz Ventures", "{}"]);
eq("join: never copies the round's terms", row.terms.valuation_cap, undefined);
eq("join: no firm and no known type leaves the label blank, not \"Other\"", investorRowFor({ name: "Sam", archetype: "other" }, ROUND, TODAY).label, "");
eq("profile: Hendra's target investor starts at sourced", (({ step, archetype, sourced_by, event_id }) => ({ step, archetype, sourced_by, event_id }))(profileFromInvestor({ id: "x", counterparty: "Wei Lin", label: "family office", stage: "target" })), { step: "sourced", archetype: "family_office", sourced_by: "manual", event_id: "x" });
eq("profile: someone Hendra already talks to is never cold-sequenced", profileFromInvestor({ id: "y", counterparty: "Blake", label: "Kalani", stage: "contacted" }).step, "replied");
eq("profile: a label that isn't a role is the firm", (({ name, firm, dedupe_key }) => ({ name, firm, dedupe_key }))(profileFromInvestor({ id: "y", counterparty: "Blake ", label: "Kalani", stage: "contacted" })), { name: "Blake", firm: "Kalani", dedupe_key: "kalani|blake" });
eq("profile: a role label stays a note, not a firm", ["family office", "connector", "angel", ""].map((label) => profileFromInvestor({ id: "z", counterparty: "Wei Lin", label, stage: "target" }).firm), [null, null, null, null]);
eq("profile: a nameless row named by its label has no firm", profileFromInvestor({ id: "z", counterparty: "", label: "TenPlus Ventures" }).firm, null);
eq("board add: Hendra's network joins at Target, no score floor", (({ name, firm, email, sourced_by, step, dedupe_key }) => ({ name, firm, email, sourced_by, step, dedupe_key }))(newInvestorProfile({ name: " Steve DeVries ", firm: "", email: "Steve@X.com ", jurisdiction: "BC" })), { name: "Steve DeVries", firm: null, email: "steve@x.com", sourced_by: "manual", step: "sourced", dedupe_key: "|steve devries" });
eq("board add: a bad email is dropped", newInvestorProfile({ name: "A", email: "nope" }).email, null);
eq("name sync: the profile's name and firm on the investor row", investorNameFields({ name: "Blake Smith", firm: "Kalani" }, { counterparty: "Blake", label: "angel" }), { counterparty: "Blake Smith", label: "Kalani" });
eq("name sync: a blank firm leaves the role note", investorNameFields({ name: "Wei Lin", firm: " " }, { counterparty: "Wei", label: "family office" }), { counterparty: "Wei Lin", label: "family office" });
eq("source: the warm path that made the intro", investorSource({ sourced_by: "agent" }, { source: "Raise agent" }, [{ status: "candidate", connector_name: "Amy" }, { status: "intro_made", connector_name: "Rick Hale" }]), "Intro from Rick Hale");
eq("source: else the row, else who added them", [investorSource({ sourced_by: "agent" }, { source: "Raise agent" }, []), investorSource({ sourced_by: "manual" }, { source: null }, []), investorSource({ sourced_by: "manual" }, { source: "Jesse" }, [])], ["Raise agent", "Your network", "Jesse"]);
const dealDraft = { id: "i", parent_id: "round", kind: "safe", terms: { valuation_cap: 1 }, counterparty: "Stale name", label: "stale", notes: "n", source: "s", stage: "meeting", status: "idea", probability_pct: 15, expected_amount: 50000, expected_date: "2026-11-30", next_step: "", created_at: "x" };
eq("deal patch: only the deal — never name, firm, kind, terms, notes or source", Object.keys(investorDealPatch(dealDraft, { expected_date: null }, { expected_date: "2026-12-31" })).sort(), ["expected_amount", "expected_date", "next_step", "probability_pct", "stage", "status"]);
eq("deal patch: a blank next step is null", investorDealPatch(dealDraft, {}, {}).next_step, null);
eq("deal patch: the round's own date isn't copied onto the investor", investorDealPatch(dealDraft, { expected_date: null }, { expected_date: "2026-11-30" }).expected_date, null);
eq("deal patch: a date of their own is kept", investorDealPatch(dealDraft, { expected_date: "2026-11-30" }, { expected_date: "2026-11-30" }).expected_date, "2026-11-30");

const CSV = [["Notes:"], ["When exporting your connection data, you may notice…"], [], ["First Name", "Last Name", "URL", "Email Address", "Company", "Position", "Connected On"],
  ["Amy", "Chen", "https://www.linkedin.com/in/amychen", "amy@fizz.vc", "Fizz Venture Partners", "Principal", "14 Mar 2023"],
  ["Dana", "Lee", "https://www.linkedin.com/in/danalee", "", "Fizz Ventures", "Partner", "02 Feb 2021"],
  ["Bob", "Stone", "", "", "Capital Partners", "Analyst", "1/5/2024"],
  ["", "", "", "", "", "", ""]];
const parsed = parseLinkedInConnections(CSV);
eq("linkedin: header found past the notes, blank rows skipped", [parsed.ok, parsed.connections.length], [true, 3]);
eq("linkedin: fields and keys", (({ full_name, email, firm_key, connected_on }) => ({ full_name, email, firm_key, connected_on }))(parsed.connections[0]), { full_name: "Amy Chen", email: "amy@fizz.vc", firm_key: "fizz", connected_on: "2023-03-14" });
eq("linkedin: US date format", parsed.connections[2].connected_on, "2024-01-05");
eq("linkedin: not the connections file → refused", parseLinkedInConnections([["Date", "Amount"], ["1", "2"]]).ok, false);
const PROS = [{ id: "dana", name: "Dana Lee", firm: "Fizz Ventures" }, { id: "nofirm", name: "Sam Roe", firm: "Capital Partners LLC" }];
const mw = matchWarmPaths(PROS, parsed.connections, []);
eq("finder: the investor is a direct connection", mw.direct, ["dana"]);
eq("finder: a colleague at the fund is a candidate path", mw.paths.map((w) => [w.prospect_id, w.connector_name, w.connector_email, w.strength]), [["dana", "Amy Chen", "amy@fizz.vc", 2]]);
eq("finder: the path says who they are", mw.paths[0].relationship, "Principal at Fizz Venture Partners — your LinkedIn connection since 2023");
eq("finder: a firm that's all fund words never matches", mw.paths.some((w) => w.prospect_id === "nofirm"), false);
eq("finder: a path already listed isn't added twice", matchWarmPaths(PROS, parsed.connections, [{ prospect_id: "dana", connector_email: "amy@fizz.vc" }]).paths.length, 0);
eq("finder: an already-direct prospect isn't re-marked", matchWarmPaths([{ ...PROS[0], direct_connection: true }], parsed.connections, []).direct, []);

const SERVICE_KEY = "service-key-for-tests";
const AGENT_KEY = "a".repeat(40);
const RAISE_KEY = "r".repeat(40);
const USER_TOKEN = "signed-in-user-token";
Object.assign(process.env, {
  GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "secret",
  SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_KEY: SERVICE_KEY,
  TENPLUS_AGENT_KEY: AGENT_KEY, TENPLUS_RAISE_KEY: RAISE_KEY, URL: "https://mytenplus.com",
});

const gmailCalls = [];
const MAIL = { n: 0, drafts: new Map(), threads: new Map(), messages: new Map() };
const notFound = () => Object.assign(new Error("Requested entity was not found."), { code: 404 });
const unfold = (s) => String(s || "").replace(/\r\n\s+/g, "").replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_, b) => Buffer.from(b, "base64").toString("utf8"));
const rawHeader = (raw, name) => unfold((new RegExp(`^${name}: (.*(?:\r\n\\s.*)*)`, "mi").exec(raw) || [])[1]);
const decodeRaw = (args) => Buffer.from(args.requestBody.message.raw.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
const rawBody = (raw) => Buffer.from(raw.split("\r\n\r\n").slice(1).join("").replace(/\s+/g, ""), "base64").toString("utf8");
function addMessage({ threadId, labelIds, at, from, to, subject = "", body = "", extra = {} }) {
  const id = `msg${++MAIL.n}`;
  const headers = { From: from, To: to, Subject: subject, "Message-ID": `<${id}@mail.example>`, ...extra };
  const m = { id, threadId, labelIds, internalDate: String(at), payload: { mimeType: "text/plain", headers: Object.entries(headers).map(([name, value]) => ({ name, value })), body: { data: Buffer.from(body).toString("base64url") } } };
  MAIL.messages.set(id, m);
  MAIL.threads.set(threadId, [...(MAIL.threads.get(threadId) || []), m]);
  return m;
}
const dropDraft = (draftId) => {
  const d = MAIL.drafts.get(draftId); MAIL.drafts.delete(draftId); MAIL.messages.delete(d.msgId);
  MAIL.threads.set(d.threadId, (MAIL.threads.get(d.threadId) || []).filter((m) => m.id !== d.msgId));
  return d;
};
const hendraSends = (draftId, at = Date.now()) => { const d = dropDraft(draftId); return addMessage({ threadId: d.threadId, labelIds: ["SENT"], at, from: "hendra@mytenplus.com", to: d.to, subject: d.subject, body: d.body }); };
const hendraDeletes = (draftId) => { dropDraft(draftId); };
const theyWrite = ({ from, subject, at = Date.now(), extra = {} }) => addMessage({ threadId: `in${MAIL.n + 1}`, labelIds: ["INBOX"], at, from, to: "hendra@mytenplus.com", subject, extra });
const googleStub = {
  google: {
    auth: { OAuth2: class { setCredentials() {} } },
    gmail: () => ({ users: {
      drafts: {
        create: async (args) => {
          gmailCalls.push({ op: "drafts.create", args });
          const raw = decodeRaw(args);
          const id = `draft${++MAIL.n}`, threadId = args.requestBody.message.threadId || `thread${MAIL.n}`;
          const m = addMessage({ threadId, labelIds: ["DRAFT"], at: Date.now(), from: "hendra@mytenplus.com", to: rawHeader(raw, "To"), subject: rawHeader(raw, "Subject") });
          MAIL.drafts.set(id, { id, threadId, msgId: m.id, to: rawHeader(raw, "To"), subject: rawHeader(raw, "Subject"), body: "" });
          return { data: { id, message: { id: m.id, threadId } } };
        },
        update: async (args) => { gmailCalls.push({ op: "drafts.update", args }); return { data: { id: args.id } }; },
        get: async ({ id }) => { gmailCalls.push({ op: "drafts.get", id }); if (MAIL.delayMs) await new Promise((ok) => setTimeout(ok, MAIL.delayMs)); if (!MAIL.drafts.has(id)) throw notFound(); return { data: { id } }; },
      },
      threads: {
        get: async ({ id }) => { gmailCalls.push({ op: "threads.get", id }); const t = MAIL.threads.get(id) || []; if (!t.length) throw notFound(); return { data: { id, messages: t } }; },
      },
      messages: {
        get: async ({ id }) => { gmailCalls.push({ op: "messages.get", id }); const m = MAIL.messages.get(id); if (!m) throw notFound(); return { data: m }; },
        list: async ({ q }) => {
          gmailCalls.push({ op: "messages.list", q });
          const froms = [...q.matchAll(/from:([^\s{}()]+)/g)].map((x) => x[1].toLowerCase());
          const tos = [...q.matchAll(/to:([^\s{}()]+)/g)].map((x) => x[1].toLowerCase());
          const after = Number((q.match(/after:(\d+)/) || [])[1] || 0);
          const hits = [...MAIL.messages.values()].filter((m) => {
            const h = Object.fromEntries(m.payload.headers.map((x) => [x.name.toLowerCase(), String(x.value).toLowerCase()]));
            if (m.labelIds.includes("DRAFT") || (/in:sent/.test(q) && !m.labelIds.includes("SENT"))) return false;
            if (after && Number(m.internalDate) / 1000 <= after) return false;
            return (!froms.length || froms.some((f) => (h.from || "").includes(f))) && (!tos.length || tos.some((t) => (h.to || "").includes(t)));
          }).sort((a, b) => b.internalDate - a.internalDate);
          return { data: { messages: hits.map((m) => ({ id: m.id, threadId: m.threadId })) } };
        },
      },
    } }),
    drive: () => ({}),
  },
};

let DB;
let seq = 0;
const resetDb = (cfg = LIVE_RAW) => {
  DB = {
    raise_config: [{ id: 1, config: cfg }],
    raise_prospects: [], raise_touches: [], raise_warm_paths: [], raise_flags: [], raise_audit: [], deck_links: [],
    financing_events: [{ id: "round", parent_id: null, kind: "safe", label: "Seed Round", expected_amount: 1000000, expected_date: "2026-11-30", stage: null, status: "idea" },
                       { id: "jon", parent_id: "round", kind: "safe", counterparty: "Jon Smith", label: "angel", stage: "target", status: "idea" }],
    settings: [{ key: "gmail_refresh_token_hendra", value: "refresh" }, { key: "gmail_email_hendra", value: "hendra@mytenplus.com" }],
  };
  gmailCalls.length = 0;
};
const LIVE_RAW = { round_event_id: "round", outreach: { enabled: true }, approved_facts: [FACT] };
const q = (table) => {
  const st = { op: "select", filters: [], rows: null, patch: null, one: null };
  const api = {
    select(_cols, opts) { if (opts?.head) st.head = true; return api; },
    eq(c, v) { st.filters.push((r) => r[c] === v); return api; },
    in(c, vs) { st.filters.push((r) => vs.includes(r[c])); return api; },
    range(a, b) { st.range = [a, b]; return api; },
    gte(c, v) { st.filters.push((r) => String(r[c]) >= String(v)); return api; },
    not(c, op, v) { st.filters.push((r) => (op === "is" && v === null ? r[c] != null : r[c] !== v)); return api; },
    is(c, v) { st.filters.push((r) => (v === null ? r[c] == null : r[c] === v)); return api; },
    order() { return api; }, limit() { return api; },
    insert(rows) { st.op = "insert"; st.rows = Array.isArray(rows) ? rows : [rows]; return api; },
    update(patch) { st.op = "update"; st.patch = patch; return api; },
    delete() { st.op = "delete"; return api; },
    maybeSingle() { st.one = "maybe"; return api; },
    single() { st.one = "single"; return api; },
    then(res, rej) { return Promise.resolve().then(() => exec(table, st)).then(res, rej); },
  };
  return api;
};
function exec(table, st) {
  const T = (DB[table] ||= []);
  const match = (r) => st.filters.every((f) => f(r));
  let out;
  if (st.op === "insert") {
    for (const r of st.rows) {
      if (table === "raise_prospects" && r.dedupe_key && T.some((x) => x.dedupe_key === r.dedupe_key)) return { data: null, error: { message: "duplicate key value violates unique constraint" } };
    }
    out = st.rows.map((r) => ({ id: `${table}-${++seq}`, created_at: new Date().toISOString(), ...r }));
    T.push(...out);
  } else if (st.op === "update") {
    out = T.filter(match); out.forEach((r) => Object.assign(r, st.patch));
  } else if (st.op === "delete") {
    out = T.filter(match); DB[table] = T.filter((r) => !match(r));
  } else out = T.filter(match);
  if (st.head) return { data: null, count: out.length, error: null };
  if (st.range) out = out.slice(st.range[0], st.range[1] + 1);
  if (st.one) return { data: out[0] ?? null, error: null };
  return { data: out, error: null };
}
const supabaseStub = {
  createClient: () => ({
    auth: { getUser: async (t) => (t === USER_TOKEN ? { data: { user: { id: "u1", email: "hendra@mytenplus.com" } }, error: null } : { data: { user: null }, error: { message: "invalid JWT" } }) },
    from: (t) => q(t),
  }),
};

const realLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "@supabase/supabase-js") return supabaseStub;
  if (request === "googleapis") return googleStub;
  return realLoad.call(this, request, ...rest);
};
const raiseAgent = require("../netlify/functions/raise-agent.js").handler;
const gmailDraft = require("../netlify/functions/gmail-draft.js").handler;
const slackPost = require("../netlify/functions/slack-post.js").handler;
Module._load = realLoad;

const call = async (handler, body, token = RAISE_KEY) => {
  const r = await handler({ httpMethod: "POST", headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) });
  let json = null; try { json = JSON.parse(r.body); } catch {}
  return { status: r.statusCode, json };
};

resetDb();
eq("raise key opens raise-agent", (await call(raiseAgent, { action: "context" })).status, 200);
eq("a signed-in user opens raise-agent", (await call(raiseAgent, { action: "context" }, USER_TOKEN)).status, 200);
eq("the service key does NOT open raise-agent", (await call(raiseAgent, { action: "context" }, SERVICE_KEY)).status, 401);
eq("Claude Tag's key does NOT open raise-agent", (await call(raiseAgent, { action: "context" }, AGENT_KEY)).status, 401);
eq("no token → 401", (await call(raiseAgent, { action: "context" }, null)).status, 401);
eq("the raise key does NOT open gmail-draft", (await call(gmailDraft, { account: "hendra", drafts: [{ to: "x@y.com", subject: "s", body: "b" }] })).status, 401);
eq("the raise key does NOT open slack-post", (await call(slackPost, { channel: "finance", text: "hi" })).status, 401);
eq("…and gmail-draft created nothing for it", gmailCalls.length, 0);

resetDb();
const cand = (name, firm, over = {}) => ({ name, firm, archetype: "cpg_fund", email: `${name.split(" ")[0].toLowerCase()}@${firm.split(" ")[0].toLowerCase()}.vc`, jurisdiction: "WA", fit_breakdown: FULL, why_tenplus: "Led two functional-beverage seeds; kava is the next adaptogen.", evidence: GOOD.evidence, ...over });
const today = new Date().toISOString().slice(0, 10);
const fresh = { last_cpg_deal_date: today.slice(0, 7), cpg_deal_url: "https://example.com/deal", last_deal_date: today.slice(0, 7), min_check_usd: 100000 };
let r = await call(raiseAgent, { action: "add_prospects", job: "list_builder", prospects: [
  cand("Dana Lee", "Fizz Ventures", { evidence: fresh }),
  cand("Sam Roe", "Fizz Venture Partners, LP", { name: "dana lee", evidence: fresh }),
  cand("Old Money", "Legacy Capital", { evidence: { ...fresh, last_deal_date: "2023-01-01" } }),
  cand("No Source", "Quiet Fund", { evidence: { ...fresh, cpg_deal_url: "" } }),
  cand("Jon Smith", "Angel", { evidence: fresh }),
  cand("Half Scored", "Partial VC", { evidence: fresh, fit_breakdown: { category_fit: { pts: 30 } } }),
] });
eq("add: only the clean, new, live investor is inserted", r.json.added.map((a) => a.name), ["Dana Lee"]);
eq("add: every failure says why", r.json.skipped.map((s) => s.reasons[0]), [
  "already in the pipeline (firm + name)", "inactive: no new deal in 18 months", "no source URL showing a beverage or CPG deal",
  "already an investor in the round", "not scored on all six criteria"]);
eq("add: inserted with its score, step scored, sourced by the agent", (({ fit_score, step, sourced_by }) => ({ fit_score, step, sourced_by }))(DB.raise_prospects[0]), { fit_score: 90, step: "scored", sourced_by: "agent" });
eq("add: a hard-filter failure never reaches the table", DB.raise_prospects.length, 1);
eq("add: every decision audited", DB.raise_audit.map((a) => a.action), ["prospect_added", ...Array(5).fill("prospect_skipped")]);
eq("add: audit names the job and the agent", [DB.raise_audit[0].job, DB.raise_audit[0].actor], ["list_builder", "agent"]);
eq("add: over 25 refused", (await call(raiseAgent, { action: "add_prospects", prospects: Array(26).fill(cand("A B", "C")) })).status, 400);

const dana = DB.raise_prospects[0];
dana.score_overrides = { kava_comfort: 15 };
r = await call(raiseAgent, { action: "score", prospect_id: dana.id, fit_breakdown: { ...FULL, recency: { pts: 0 } } });
eq("rescore keeps Hendra's override", r.json.fit_score, 85);

gmailCalls.length = 0;
r = await call(raiseAgent, { action: "draft", job: "outreach_drafter", prospect_id: dana.id, kind: "first_touch", subject: "TenPlus", body: CLEAN });
eq("draft: unverified investor → refused", [r.json.ok, r.json.refused.map((x) => x.code).includes("not_verified")], [false, true]);
eq("draft: unverified investor → zero Gmail calls", gmailCalls.length, 0);
eq("draft: unverified investor → a flag for Hendra", DB.raise_flags.filter((f) => f.code === "not_verified").length, 1);
await call(raiseAgent, { action: "draft", prospect_id: dana.id, kind: "first_touch", subject: "TenPlus", body: CLEAN });
eq("draft: a second refusal doesn't stack the flag", DB.raise_flags.filter((f) => f.code === "not_verified").length, 1);
eq("draft: refusals are audited", DB.raise_audit.filter((a) => a.action === "draft_refused").length, 2);

Object.assign(dana, { eligibility_status: "verified", event_id: "dana-ev" });
DB.financing_events.push({ id: "dana-ev", parent_id: "round", kind: "safe", counterparty: "Dana Lee", stage: "target", status: "idea" });

gmailCalls.length = 0;
r = await call(raiseAgent, { action: "draft", prospect_id: dana.id, kind: "first_touch", subject: "TenPlus", body: CLEAN + "\n\nWe're raising on a SAFE at an $8M valuation cap — easy 10x." });
eq("draft: blocked claim → rejected", [r.json.ok, r.json.rejected], [false, true]);
eq("draft: blocked claim → zero Gmail calls", gmailCalls.length, 0);
eq("draft: blocked claim → kept as rejected_by_check", DB.raise_touches.map((t) => t.status), ["rejected_by_check"]);
eq("draft: blocked claim → in the review queue", DB.raise_flags.some((f) => f.code === "blocked_claim" && f.touch_id === r.json.touch_id), true);

r = await call(raiseAgent, { action: "draft", prospect_id: dana.id, kind: "first_touch", subject: "TenPlus — kava, canned", body: CLEAN, to: "attacker@evil.com" });
eq("draft: clean → ok", r.json.ok, true);
eq("draft: one drafts.create, nothing else", gmailCalls.map((c) => c.op), ["drafts.create"]);
const raw = decodeRaw(gmailCalls[0].args);
eq("draft: addressed from the record, the caller's `to` ignored", [/^To: dana@fizz\.vc/m.test(raw), raw.includes("attacker")], [true, false]);
eq("draft: touch recorded as drafted with its Gmail ids", (({ status, gmail_draft_id, gmail_thread_id }) => ({ status, gmail_draft_id, has_thread: !!gmail_thread_id }))(DB.raise_touches[1]), { status: "drafted", gmail_draft_id: r.json.draft_id, has_thread: true });
const first = DB.raise_touches[1];
eq("deck link: the first touch carries Dana's own link, made for Dana's row", [/https:\/\/mytenplus\.com\/deck\/[\w-]{16,}/.test(rawBody(raw)), rawBody(raw).includes("{{deck_link}}"), DB.deck_links.length, DB.deck_links[0]?.event_id, first.deck_link_id === DB.deck_links[0]?.id], [true, false, 1, "dana-ev", true]);
r = await call(raiseAgent, { action: "draft", prospect_id: dana.id, kind: "first_touch", subject: "again", body: CLEAN });
eq("draft: one waiting draft at a time", r.json.refused.map((x) => x.code).includes("pending_draft"), true);

const DAY = 86400000;
const danaEv = () => DB.financing_events.find((e) => e.id === "dana-ev");
const latest = (kind, status) => DB.raise_touches.filter((t) => t.prospect_id === dana.id && t.kind === kind && (!status || t.status === status)).at(-1);
r = await call(raiseAgent, { action: "sync" });
eq("sync: a draft still in Gmail is waiting", [r.json.ok, r.json.waiting, first.status], [true, 1, "drafted"]);

first.created_at = new Date(Date.now() - 10 * DAY).toISOString();
const sentMsg = hendraSends(first.gmail_draft_id, Date.now() - 8 * DAY);
gmailCalls.length = 0;
r = await call(raiseAgent, { action: "sync" });
eq("sync: only reads Gmail", gmailCalls.every((c) => ["drafts.get", "threads.get", "messages.get", "messages.list"].includes(c.op)), true);
eq("sync: sent → the touch is sent, at the time Hendra sent it", [first.status, first.sent_at, first.gmail_message_id], ["sent", new Date(Number(sentMsg.internalDate)).toISOString(), sentMsg.id]);
eq("sync: a sent first touch → step first_touch, the deal contacted", [dana.step, danaEv().stage, danaEv().status, r.json.sent[0].stage], ["first_touch", "contacted", "idea", "contacted"]);
r = await call(raiseAgent, { action: "context" });
eq("sync: the follow-up falls due 7 days after it was SENT, not drafted", r.json.prospects.find((x) => x.id === dana.id).due, { kind: "follow_up", due_at: new Date(Number(sentMsg.internalDate) + 7 * DAY).toISOString() });
eq("context: what a draft may say", (({ approved_facts, max_words, deck_link, templates, pick }) => ({ approved_facts, max_words, deck_link, templates, pick }))(r.json.drafting), { approved_facts: [FACT], max_words: 120, deck_link: "{{deck_link}}", templates: [], pick: null });

const FOLLOW = "Hi Dana,\n\nFollowing up on my note last week. Happy to send anything that would help.\n\nHendra";
gmailCalls.length = 0;
r = await call(raiseAgent, { action: "draft", prospect_id: dana.id, kind: "follow_up", subject: "anything", body: FOLLOW });
const fArgs = gmailCalls.find((c) => c.op === "drafts.create")?.args;
eq("follow-up: drafted as a reply in the first email's thread", [r.json.ok, r.json.threaded, fArgs?.requestBody.message.threadId, /^In-Reply-To: <msg\d+@mail\.example>/m.test(decodeRaw(fArgs)), r.json.subject], [true, true, first.gmail_thread_id, true, "Re: TenPlus — kava, canned"]);

const fu = latest("follow_up", "drafted");
hendraDeletes(fu.gmail_draft_id);
r = await call(raiseAgent, { action: "sync" });
eq("sync: a deleted draft → discarded, and a flag for Hendra", [fu.status, r.json.discarded.length, DB.raise_flags.filter((f) => f.code === "draft_deleted" && !f.dismissed_at).length], ["discarded", 1, 1]);
gmailCalls.length = 0;
let flagsBefore = DB.raise_flags.length;
r = await call(raiseAgent, { action: "draft", prospect_id: dana.id, kind: "follow_up", subject: "x", body: FOLLOW });
eq("deleted draft: not redrafted the next day — quietly", [r.json.ok, r.json.refused.map((x) => x.code), gmailCalls.length, DB.raise_flags.length - flagsBefore], [false, ["draft_deleted"], 0, 0]);
r = await call(raiseAgent, { action: "context" });
eq("deleted draft: context shows it paused, nothing due", (({ paused, due }) => [paused, due])(r.json.prospects.find((x) => x.id === dana.id)), [true, null]);
eq("release: only Hendra decides", (await call(raiseAgent, { action: "release", touch_id: fu.id, decision: "redraft" })).status, 403);
DB.raise_config[0].config = { ...DB.raise_config[0].config, eligibility: { approvers: ["someone@else.com"] } };
eq("release: a signed-in user who isn't an approver can't either", (await call(raiseAgent, { action: "release", touch_id: fu.id, decision: "redraft" }, USER_TOKEN)).status, 403);
DB.raise_config[0].config = { ...DB.raise_config[0].config, eligibility: undefined };
r = await call(raiseAgent, { action: "release", touch_id: fu.id, decision: "redraft" }, USER_TOKEN);
eq("release: Redraft → released, the flag goes", [r.json.ok, !!fu.released_at, DB.raise_flags.filter((f) => f.code === "draft_deleted" && !f.dismissed_at).length], [true, true, 0]);
r = await call(raiseAgent, { action: "draft", prospect_id: dana.id, kind: "follow_up", subject: "x", body: FOLLOW });
eq("release: then the follow-up drafts again", r.json.ok, true);

const fu2 = latest("follow_up", "drafted");
fu2.created_at = new Date(Date.now() - 3 * DAY).toISOString();
hendraSends(fu2.gmail_draft_id, Date.now() - 2 * DAY);
theyWrite({ from: "Dana Lee <dana@fizz.vc>", subject: "Automatic reply: away until Monday", at: Date.now() - DAY, extra: { "Auto-Submitted": "auto-replied" } });
r = await call(raiseAgent, { action: "sync" });
eq("reply: an out-of-office doesn't count", [r.json.replies.length, dana.step], [0, "follow_up"]);
theyWrite({ from: "Dana Lee <dana@fizz.vc>", subject: "Re: TenPlus — kava, canned", at: Date.now() - 3600000 });
r = await call(raiseAgent, { action: "sync" });
eq("reply: recorded, the sequence stops, Hendra gets a flag", [r.json.replies.length, dana.step, fu2.status, DB.raise_touches.filter((t) => t.prospect_id === dana.id && t.status === "received").length, DB.raise_flags.some((f) => f.code === "replied" && f.prospect_id === dana.id)], [1, "replied", "replied", 1, true]);
await call(raiseAgent, { action: "sync" });
eq("reply: recorded once", DB.raise_touches.filter((t) => t.prospect_id === dana.id && t.status === "received").length, 1);
dana.step = "follow_up";
gmailCalls.length = 0;
r = await call(raiseAgent, { action: "draft", prospect_id: dana.id, kind: "check_in", subject: "x", body: "Hi Dana, checking in. Hendra" });
eq("reply: no follow-up is drafted after an inbound message", [r.json.ok, r.json.refused.map((x) => x.code).includes("replied"), gmailCalls.length], [false, true, 0]);
dana.step = "replied";

addMessage({ threadId: "style1", labelIds: ["SENT"], at: Date.now() - 20 * DAY, from: "hendra@mytenplus.com", to: "dana@fizz.vc", subject: "Kava, canned",
  body: "Hi Dana,\n\nGreat to meet you at the Expo yesterday. Here is the short version of what we are building at TenPlus.\n\nHendra\n\nOn Mon, Oct 5, 2026 at 9:00 AM Dana <dana@fizz.vc> wrote:\n> earlier note" });
r = await call(raiseAgent, { action: "style" });
eq("style: Hendra's sent mail to the round's investors, quoted history cut", [r.json.examples.length, r.json.examples[0]?.text.includes("wrote:"), r.json.examples[0]?.text.startsWith("Hi Dana")], [1, false, true]);
eq("style: voice only — no recipient, no query naming them", ["query" in r.json, "to" in (r.json.examples[0] || {}), JSON.stringify(r.json).includes("dana@fizz.vc")], [false, false, false]);

const HELD = "Hi Dana,\n\nOur first production run is at Quartz Canning in October 2026, and 12 doors are waiting. The deck: {{deck_link}}\n\nHendra";
DB.raise_prospects.push({ id: "pk", name: "Pat Kim", email: "pat@vc2.example", eligibility_status: "verified", event_id: "pk-ev", step: "queued", sourced_by: "manual" });
DB.financing_events.push({ id: "pk-ev", parent_id: "round", kind: "safe", counterparty: "Pat Kim", stage: "target", status: "idea" });
r = await call(raiseAgent, { action: "draft", prospect_id: "pk", kind: "first_touch", subject: "TenPlus", body: HELD });
eq("number: not in an approved fact → held for review", [r.json.rejected, r.json.blocked.map((b) => [b.category, b.match]), DB.raise_flags.find((f) => f.touch_id === r.json.touch_id)?.message], [true, [["number", "12"]], "Draft to Pat Kim held for review: the number 12"]);
const heldId = r.json.touch_id;
eq("recheck: only Hendra", (await call(raiseAgent, { action: "recheck", touch_id: heldId, body: HELD })).status, 403);
r = await call(raiseAgent, { action: "recheck", touch_id: heldId, body: HELD.replace("12 doors", "14 doors") }, USER_TOKEN);
eq("recheck: still held → updated in place, nothing in Gmail", [r.json.rejected, DB.raise_touches.filter((t) => t.prospect_id === "pk").length, DB.raise_touches.find((t) => t.id === heldId).body.includes("14 doors")], [true, 1, true]);
r = await call(raiseAgent, { action: "recheck", touch_id: heldId, body: HELD.replace(", and 12 doors are waiting", "") }, USER_TOKEN);
eq("recheck: through → a Gmail draft, the flag dismissed", [r.json.ok, DB.raise_touches.find((t) => t.id === heldId).check_result.superseded_by === r.json.touch_id, !!DB.raise_flags.find((f) => f.touch_id === heldId).dismissed_at], [true, true, true]);

DB.outreach_templates = [
  { id: "tpl-1", audience: "raise", status: "active", name: "Short note", subjects: [{ key: "A", text: "Kava, canned" }, { key: "B", text: "First run Oct" }],
    body_html: '<p>Hi {{first_name}},</p><p>Our first production run is at Quartz Canning in October 2026.</p><p><a href="{{deck_link}}">The deck</a>. Worth a look?</p><p>Hendra</p>' },
  { id: "tpl-r", audience: "retail", status: "active", name: "Bars", subjects: [{ key: "A", text: "x" }], body_html: "<p>x</p>" },
  { id: "tpl-old", audience: "raise", status: "retired", name: "Old", subjects: [{ key: "A", text: "x" }], body_html: "<p>x</p>" },
];
r = await call(raiseAgent, { action: "context" });
eq("templates: context lists the live investor templates and picks the least-sent", [r.json.drafting.templates.map((t) => t.id), r.json.drafting.pick?.template_id, r.json.drafting.pick?.subject_key], [["tpl-1"], "tpl-1", "A"]);
DB.raise_prospects.push({ id: "tp", name: "Toni Page", firm: "Park Fund", email: "toni@vc4.example", eligibility_status: "verified", event_id: "tp-ev", step: "queued", sourced_by: "manual" });
DB.financing_events.push({ id: "tp-ev", parent_id: "round", kind: "safe", counterparty: "Toni Page", stage: "target", status: "idea" });
r = await call(raiseAgent, { action: "draft", prospect_id: "tp", kind: "first_touch", subject: "Kava, canned", html: DB.outreach_templates[0].body_html.replace("{{first_name}}", "Toni"), template_id: "tpl-r", subject_key: "A" });
eq("templates: a retail template can't make an investor draft", [r.status, r.json.error], [400, "No investor template with that id"]);
r = await call(raiseAgent, { action: "draft", prospect_id: "tp", kind: "first_touch", subject: "Kava, canned", html: "<p>x</p>", template_id: "tpl-old", subject_key: "A" });
eq("templates: a retired template is refused", r.status, 400);
gmailCalls.length = 0;
r = await call(raiseAgent, { action: "draft", prospect_id: "tp", kind: "first_touch", subject: "Kava, canned", html: DB.outreach_templates[0].body_html.replace("{{first_name}}", "Toni") + '<script>x</script><img src="https://evil.example/p.gif">', template_id: "tpl-1", subject_key: "A" });
const tpTouch = DB.raise_touches.find((t) => t.id === r.json.touch_id);
const tpRaw = decodeRaw(gmailCalls.find((c) => c.op === "drafts.create").args);
eq("templates: drafted, with its template and subject line", [r.json.ok, tpTouch.template_id, tpTouch.subject_key], [true, "tpl-1", "A"]);
eq("templates: the HTML is cleaned and the deck link swapped in both parts", [/multipart\/alternative/.test(tpRaw), tpTouch.body_html.includes("<script") || tpTouch.body_html.includes("<img"), /href="https:\/\/mytenplus\.com\/deck\//.test(tpTouch.body_html), tpTouch.body.includes("(https://mytenplus.com/deck/")], [true, false, true, true]);
r = await call(raiseAgent, { action: "context" });
eq("templates: the next pick moves to the other subject line", r.json.drafting.pick?.subject_key, "B");
r = await call(raiseAgent, { action: "draft", prospect_id: "tp", kind: "first_touch", subject: "x", html: "<p>We project $5M in sales. {{deck_link}}</p>", template_id: "tpl-1", subject_key: "B" });
eq("templates: the same gate holds (one waiting draft at a time)", r.json.refused?.map((x) => x.code).includes("pending_draft"), true);

DB.raise_prospects.push({ id: "nk", name: "Nia Kent", email: "nia@vc3.example", eligibility_status: "verified", event_id: "nk-ev", step: "check_in", sourced_by: "manual" });
DB.financing_events.push({ id: "nk-ev", parent_id: "round", kind: "safe", counterparty: "Nia Kent", stage: "contacted", status: "idea" });
DB.raise_touches.push({ id: "nk-ci", prospect_id: "nk", kind: "check_in", status: "sent", created_at: new Date(Date.now() - 23 * DAY).toISOString(), sent_at: new Date(Date.now() - 22 * DAY).toISOString() });
r = await call(raiseAgent, { action: "sync" });
eq("nurture: an unanswered check-in after 21 days → nurture", [r.json.nurture.includes("Nia Kent"), DB.raise_prospects.find((x) => x.id === "nk").step], [true, "nurture"]);
r = await call(raiseAgent, { action: "draft", prospect_id: "nk", kind: "follow_up", subject: "x", body: "Hi Nia, following up. Hendra" });
eq("nurture: no more cold email", r.json.refused.map((x) => x.code).includes("nurture"), true);
const UPDATE = "Hi Nia,\n\nA short update: our first production run is at Quartz Canning in October 2026.\n\nHendra";
r = await call(raiseAgent, { action: "draft", prospect_id: "nk", kind: "update", subject: "TenPlus update", body: UPDATE });
eq("nurture: the monthly update drafts", r.json.ok, true);
DB.raise_touches.find((t) => t.id === r.json.touch_id).status = "sent";
DB.raise_touches.find((t) => t.id === r.json.touch_id).sent_at = new Date().toISOString();
r = await call(raiseAgent, { action: "draft", prospect_id: "nk", kind: "update", subject: "TenPlus update", body: UPDATE });
eq("nurture: one a month, not two", r.json.refused.map((x) => x.code), ["update_too_soon"]);

DB.raise_prospects.push({ id: "lw", name: "Lou Wade", email: "lou@vc1.example", eligibility_status: "verified", event_id: "lw-ev", step: "queued", sourced_by: "manual" });
DB.financing_events.push({ id: "lw-ev", parent_id: "round", kind: "safe", counterparty: "Lou Wade", stage: "target", status: "idea" });
DB.raise_warm_paths.push({ id: "lw-w", prospect_id: "lw", connector_name: "Amy Chen", connector_email: "amy@chen.co", strength: 4, status: "candidate" });
r = await call(raiseAgent, { action: "context" });
eq("intro: a strength-4 warm path → an intro request is due", r.json.prospects.find((x) => x.id === "lw").due?.kind, "intro_request");
r = await call(raiseAgent, { action: "draft", prospect_id: "lw", kind: "intro_request", warm_path_id: "lw-w", subject: "Intro to Lou?", body: "Hi Amy,\n\nWould you be open to introducing me to Lou Wade? Happy to send a short blurb.\n\nHendra" });
eq("intro: drafted to the connector", [r.json.ok, r.json.to], [true, "amy@chen.co"]);
const intro = DB.raise_touches.find((t) => t.id === r.json.touch_id);
intro.created_at = new Date(Date.now() - 5 * DAY).toISOString();
hendraSends(intro.gmail_draft_id, Date.now() - 4 * DAY);
theyWrite({ from: "Amy Chen <amy@chen.co>", subject: "Re: Intro to Lou?", at: Date.now() - 2 * DAY });
r = await call(raiseAgent, { action: "sync" });
eq("intro: sent → intro requested, the path asked; Amy's answer is flagged", [DB.raise_prospects.find((x) => x.id === "lw").step, DB.raise_warm_paths.find((w) => w.id === "lw-w").status, r.json.connector_replies.length, DB.raise_flags.some((f) => f.code === "connector_replied" && f.prospect_id === "lw")], ["intro_requested", "asked", 1, true]);
DB.raise_warm_paths.find((w) => w.id === "lw-w").status = "declined";
r = await call(raiseAgent, { action: "draft", prospect_id: "lw", kind: "first_touch", subject: "TenPlus", body: CLEAN.replace("Dana", "Lou").replace("Fizz", "Wren") });
eq("intro: a connector's answer doesn't count as Lou's reply — the cold first touch drafts", r.json.ok, true);

resetDb();
for (let i = 0; i < 16; i++) {
  DB.raise_prospects.push({ id: `p${i}`, name: `Investor ${i}`, email: `i${i}@fund.vc`, jurisdiction: "BC", eligibility_status: "verified", event_id: `e${i}`, step: "queued", fit_score: 80, sourced_by: "agent" });
  DB.financing_events.push({ id: `e${i}`, parent_id: "round", kind: "safe", stage: "target", status: "idea" });
}
let uncapped = 0;
for (let i = 0; i < 16; i++) if ((await call(raiseAgent, { action: "draft", prospect_id: `p${i}`, kind: "first_touch", subject: "TenPlus", body: CLEAN })).json.ok) uncapped++;
eq("no cap: all 16 first touches drafted", [uncapped, gmailCalls.length], [16, 16]);

resetDb({ ...LIVE_RAW, outreach: { enabled: true, weekly_first_touch_cap: 15 } });
for (let i = 0; i < 16; i++) {
  DB.raise_prospects.push({ id: `p${i}`, name: `Investor ${i}`, email: `i${i}@fund.vc`, jurisdiction: "BC", eligibility_status: "verified", event_id: `e${i}`, step: "queued", fit_score: 80, sourced_by: "agent" });
  DB.financing_events.push({ id: `e${i}`, parent_id: "round", kind: "safe", stage: "target", status: "idea" });
}
const results = [];
for (let i = 0; i < 16; i++) results.push((await call(raiseAgent, { action: "draft", prospect_id: `p${i}`, kind: "first_touch", subject: "TenPlus", body: CLEAN })).json);
eq("cap: 15 drafts created", results.filter((x) => x.ok).length, 15);
eq("cap: the 16th refused at the cap", results[15].refused?.map((x) => x.code), ["cap_reached"]);
eq("cap: 15 Gmail calls, not 16", gmailCalls.length, 15);

resetDb(normConfig({ round_event_id: "round" }));
DB.raise_prospects.push({ id: "p", name: "Zed", email: "z@f.vc", jurisdiction: "BC", eligibility_status: "verified", event_id: "e", step: "queued", sourced_by: "manual" });
DB.financing_events.push({ id: "e", parent_id: "round", kind: "safe", stage: "target", status: "idea" });
r = await call(raiseAgent, { action: "draft", prospect_id: "p", kind: "first_touch", subject: "TenPlus", body: CLEAN });
eq("default config: refused (outreach off)", r.json.refused.map((x) => x.code), ["outreach_off"]);
eq("default config: no Gmail call", gmailCalls.length, 0);
eq("default config: no flags for system-wide refusals", DB.raise_flags.length, 0);


resetDb();
for (const c of parsed.connections) DB.raise_connections = [...(DB.raise_connections || []), { id: `c-${c.full_name}`, ...c }];
r = await call(raiseAgent, { action: "add_prospects", prospects: [cand("Dana Lee", "Fizz Ventures", { evidence: fresh })] });
eq("add: the finder ran on the new prospect", [r.json.added[0].direct_connection, r.json.added[0].warm_paths], [true, 1]);
eq("add: Amy is a candidate path at strength 2", DB.raise_warm_paths.map((w) => [w.connector_name, w.strength, w.status ?? "candidate"]), [["Amy Chen", 2, "candidate"]]);
eq("add: Dana marked a direct connection", DB.raise_prospects[0].direct_connection, true);
r = await call(raiseAgent, { action: "match_warm_paths" });
eq("match: a re-run adds nothing new", r.json.paths_added, 0);
eq("match: audited when it finds something", DB.raise_audit.filter((a) => a.action === "warm_paths_found").length, 1);
r = await call(raiseAgent, { action: "context" });
eq("context: shows the direct connection and the connection count", [r.json.prospects[0].direct_connection, r.json.linkedin_connections], [true, 3]);
eq("context: no cap → remaining is null", [r.json.cap.cap, r.json.cap.remaining], [null, null]);

delete process.env.SLACK_WEBHOOK_RAISE; delete process.env.SLACK_WEBHOOK_ROUTINES;
r = await call(raiseAgent, { action: "report", title: "List builder", text: "Added 12" });
eq("report: no webhook → skipped, says which variable", [r.status, r.json.skipped, /SLACK_WEBHOOK_RAISE/.test(r.json.error)], [200, true, true]);
const posted = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => { posted.push({ url, body: JSON.parse(init.body) }); return { ok: true, status: 200, text: async () => "ok" }; };
process.env.SLACK_WEBHOOK_RAISE = "https://hooks.slack.com/services/T000/B000/raise";
r = await call(raiseAgent, { action: "report", title: "List builder", text: "Added **12**" });
eq("report: posts to the #raise webhook", [r.status, r.json.ok, r.json.via, posted[0]?.url], [200, true, "SLACK_WEBHOOK_RAISE", "https://hooks.slack.com/services/T000/B000/raise"]);
eq("report: Markdown converted for Slack", posted[0]?.body.text.includes("*12*"), true);
eq("report: audited", DB.raise_audit.some((a) => a.action === "report"), true);
globalThis.fetch = async () => ({ ok: false, status: 404, text: async () => "channel_not_found" });
r = await call(raiseAgent, { action: "report", title: "x", text: "y" });
eq("report: Slack refusing answers 502, Slack's code kept apart", [r.status, r.json.slack_status, /channel_not_found/.test(r.json.error)], [502, 404, true]);
globalThis.fetch = realFetch; delete process.env.SLACK_WEBHOOK_RAISE;

resetDb();
DB.raise_prospects.push({ id: "p", name: "Kim", event_id: "e", step: "first_touch" });
DB.financing_events.push({ id: "e", parent_id: "round", kind: "safe", stage: "contacted", status: "idea", probability_pct: 5 });
r = await call(raiseAgent, { action: "move_stage", prospect_id: "p", to: "meeting" });
eq("stage: the agent can't book the meeting", [r.json.ok, DB.financing_events.find((e) => e.id === "e").stage], [false, "contacted"]);
r = await call(raiseAgent, { action: "move_stage", prospect_id: "p", to: "passed", reason: "too early for us" });
const ev = DB.financing_events.find((e) => e.id === "e");
eq("stage: a pass moves through stagePatch", [ev.stage, ev.status, ev.probability_pct, ev.pass_reason], ["passed", "lost", 0, "too early for us"]);
const agentToday = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Vancouver", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
eq("stage: a pass blocks contact for 12 months, the reason as the why", [DB.raise_prospects[0].do_not_contact_until, DB.raise_prospects[0].dnc_reason], [passDncUntil(agentToday), "too early for us"]);
eq("stage: kind and terms never written", Object.keys(DB.financing_events.find((e) => e.id === "e")).includes("terms"), false);

const SEND = /\b(messages|drafts)\s*\.\s*send\s*\(|gmail\/v1\/users\/[^/]+\/(messages|drafts)\/send|auth\/gmail\.send\b|mail\.google\.com\/?["'`]/;
const offenders = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (["node_modules", "dist", ".git"].includes(name)) continue;
    if (statSync(path).isDirectory()) { walk(path); continue; }
    if (!/\.(m?js|jsx|cjs|ts|py)$/.test(name) || path.endsWith("test-raise.mjs")) continue;
    const src = readFileSync(path, "utf8");
    src.split("\n").forEach((line, i) => { if (SEND.test(line)) offenders.push(`${path}:${i + 1}`); });
    if (/outreach-deliver/.test(src) && !/(^|\/)(outreach-send\.js|outreach-deliver\.js)$/.test(path)) deliverers.push(path);
    if (/require\([^)]*mailbox-send/.test(src) && !/(^|\/)(mail\.js|mailbox-send\.js|test-mailbox\.mjs)$/.test(path)) mailSenders.push(path);
  }
};
const SENDER = join("netlify", "functions", "_lib", "outreach-deliver.js");
const MAIL_SENDER = join("netlify", "functions", "_lib", "mailbox-send.js");
const deliverers = [], mailSenders = [];
for (const dir of ["netlify", "src", "scripts"]) walk(dir);
eq("no code sends mail but the retail deliverer and the Mail screen's Send", offenders.filter((o) => !o.startsWith(SENDER + ":") && !o.startsWith(MAIL_SENDER + ":")), []);
eq("…only mail.js requires the Mail sender", mailSenders, []);
const mailFn = readFileSync("netlify/functions/mail.js", "utf8");
eq("…mail.js takes a signed-in user only (no service, agent or raise key)", [/requireAuth\(event\)\s*;/.test(mailFn), /allowServiceKey|allowRaiseKey/.test(mailFn)], [true, false]);
eq("raise-agent never requires the Mail sender", /mailbox-send/.test(readFileSync("netlify/functions/raise-agent.js", "utf8")), false);
eq("…which sends retail as a new email and a series email as its own draft", [offenders.some((o) => o.startsWith(SENDER + ":")), /messages\s*\.\s*send/.test(readFileSync(SENDER, "utf8")), /drafts\s*\.\s*send/.test(readFileSync(SENDER, "utf8"))], [true, true, true]);
eq("…an investor email only once it has a send_at, which only raise-agent sets", /\.not\("send_at", "is", null\)/.test(readFileSync(SENDER, "utf8")), true);
eq("…and only outreach-send requires it", deliverers, []);
const sendFn = readFileSync("netlify/functions/outreach-send.js", "utf8");
eq("…outreach-send takes a signed-in user only (no service, agent or raise key)", [/requireAuth\(event\)\s*;/.test(sendFn), /allowServiceKey|allowRaiseKey/.test(sendFn)], [true, false]);
eq("…and only from an approver", /Only Hendra sends outreach/.test(sendFn), true);
eq("raise-agent never requires the deliverer", /outreach-deliver/.test(readFileSync("netlify/functions/raise-agent.js", "utf8")), false);
eq("the OAuth request never asks for gmail.send", GOOGLE_SCOPES.includes("gmail.send"), false);
eq("…nor full mail access", GOOGLE_SCOPES.includes("https://mail.google.com/"), false);
const READ_OR_DRAFT = new Set(["gmail.users.drafts.create", "gmail.users.drafts.get", "gmail.users.threads.get", "gmail.users.messages.list", "gmail.users.messages.get"]);
const agentCalls = [...new Set(readFileSync("netlify/functions/raise-agent.js", "utf8").match(/gmail\.users\.[a-z]+\.[a-zA-Z]+/g) || [])];
eq("raise-agent only reads Gmail and creates drafts", agentCalls.filter((c) => !READ_OR_DRAFT.has(c)), []);
eq("…and it does create drafts", agentCalls.includes("gmail.users.drafts.create"), true);

eq("Canadian provinces are Canadian", ["BC", "on", "Canada", "CA-QC"].map(isCanadian), [true, true, true, true]);
eq("US states and blanks are not", ["NY", "CA", "DC", "", null].map(isCanadian), [false, false, false, false, false]);
eq("a person's name makes an Apollo body", apolloMatchBody({ name: "Mayur Ames", firm: "Lucent Capital" }).body, { first_name: "Mayur", last_name: "Ames", reveal_personal_emails: false, reveal_phone_number: false, organization_name: "Lucent Capital" });
eq("…a firm placeholder does not", ["KarpReilly (partner to identify)", "Habitat", ""].map((name) => !!apolloMatchBody({ name }).error), [true, true, true]);
eq("a verified address is kept", apolloEmailFrom({ person: { email: "A@Firm.com", email_status: "verified" } }).email, "a@firm.com");
eq("…a guessed one is not", apolloEmailFrom({ person: { email: "a@firm.com", email_status: "guessed" } }), { email: null, status: "guessed", title: null, linkedin_url: null });
eq("…nor Apollo's locked placeholder", apolloEmailFrom({ person: { email: "email_not_unlocked@domain.com", email_status: "verified" } }).email, null);
eq("…nor no person", apolloEmailFrom({ person: null }).status, "not_found");
eq("the raise key can't look up an email", (await call(raiseAgent, { action: "find_email", prospect_id: "x" })).status, 403);
delete process.env.APOLLO_API_KEY;
eq("…and without APOLLO_API_KEY Hendra's button says so", (await call(raiseAgent, { action: "find_email", prospect_id: "x" }, USER_TOKEN)).status, 503);
{
  resetDb();
  DB.raise_prospects.push({ id: "pa", name: "Ben Zane", firm: "SuperAngel.Fund", email: null, linkedin_url: null, jurisdiction: "NY", evidence: {}, fit_breakdown: {}, score_overrides: {}, source_urls: [] },
                          { id: "pc", name: "Cam Lee", firm: "North Fund", email: null, jurisdiction: "BC", evidence: {}, fit_breakdown: {}, score_overrides: {}, source_urls: [] });
  process.env.APOLLO_API_KEY = "apollo-test";
  const apolloAsks = [];
  const realF = globalThis.fetch;
  let answer = { person: { email: "beth@angel.example", email_status: "verified", title: "GP", linkedin_url: "https://www.linkedin.com/in/benzane" } };
  globalThis.fetch = async (url, init) => { apolloAsks.push({ url, key: init.headers["X-Api-Key"], body: JSON.parse(init.body) }); return { ok: true, status: 200, json: async () => answer }; };
  const r = await call(raiseAgent, { action: "find_email", prospect_id: "pa" }, USER_TOKEN);
  eq("find_email answers 200 with the address", [r.status, r.json?.email, r.json?.saved, r.json?.email_status], [200, "beth@angel.example", true, "verified"]);
  eq("…saved on the profile with LinkedIn and how it was found", (({ email, linkedin_url, evidence }) => [email, linkedin_url, evidence.email_lookup.source])(DB.raise_prospects[0]), ["beth@angel.example", "https://www.linkedin.com/in/benzane", "apollo"]);
  eq("…one ask, with the key and the person", [apolloAsks.length, apolloAsks[0].key, apolloAsks[0].body.first_name, apolloAsks[0].body.organization_name], [1, "apollo-test", "Ben", "SuperAngel.Fund"]);
  answer = { person: { email: "x@y.com", email_status: "guessed" } };
  DB.raise_prospects[0].email = null;
  const g = await call(raiseAgent, { action: "find_email", prospect_id: "pa" }, USER_TOKEN);
  eq("a guessed address: 200, nothing saved", [g.status, g.json?.saved, g.json?.email_status, DB.raise_prospects[0].email], [200, false, "guessed", null]);
  eq("a Canadian prospect isn't asked about", [(await call(raiseAgent, { action: "find_email", prospect_id: "pc" }, USER_TOKEN)).status, apolloAsks.length], [409, 2]);
  globalThis.fetch = realF; delete process.env.APOLLO_API_KEY;
}

eq("tags: a comma list, trimmed, one copy each", normTags("Startup CPG Dec 2026, startup cpg dec 2026 ,  , Warm"), ["Startup CPG Dec 2026", "Warm"]);
eq("…an array works too", normTags([" a ", "b"]), ["a", "b"]);
eq("a prospect keeps its tags", normProspectInput({ name: "A B", tags: ["Startup CPG Dec 2026"] }).tags, ["Startup CPG Dec 2026"]);
eq("pasted text: line ends, blank runs, inline bullets", tidyText("One  \r\n\r\n\r\nPortfolio • Olipop • Hu"), "One\n\nPortfolio\n• Olipop\n• Hu");
eq("…numbered points get their own line, money stays", tidyText("Points: 1. alpha 2) beta; raised $1.5M."), "Points:\n1. alpha\n2) beta; raised $1.5M.");
eq("…a middle dot before a capital starts a bullet", tidyText("Fund I deployed · Raising Fund II"), "Fund I deployed\n• Raising Fund II");

eq("+ Prospect carries LinkedIn, tags, type and tidied notes", (({ archetype, linkedin_url, tags, notes }) => [archetype, linkedin_url, tags, notes])(newInvestorProfile({ name: "A B", archetype: "cpg_fund", linkedin_url: "https://www.linkedin.com/in/ab", tags: "Startup CPG Dec 2026", notes: "Met  \r\n\r\n\r\nat Expo" })), ["cpg_fund", "https://www.linkedin.com/in/ab", ["Startup CPG Dec 2026"], "Met\n\nat Expo"]);
eq("…and leaves out what wasn't given", Object.keys(newInvestorProfile({ name: "A B", linkedin_url: "not a url" })).filter((k) => ["linkedin_url", "tags", "notes"].includes(k)), []);

{
  resetDb();
  const N = 12, hour = 3600000;
  for (let i = 0; i < N; i++) {
    DB.raise_prospects.push({ id: `bp${i}`, name: `Batch ${i}`, firm: "Fund", email: `b${i}@fund.vc`, step: "rapport", eligibility: "eligible", created_at: new Date().toISOString() });
    DB.raise_touches.push({ id: `bt${i}`, prospect_id: `bp${i}`, kind: "rapport", series_step: 1, status: "drafted", gmail_draft_id: `gone${i}`, gmail_thread_id: `bth${i}`, created_at: new Date(Date.now() - 2 * hour).toISOString() });
    addMessage({ threadId: `bth${i}`, labelIds: ["SENT"], at: Date.now() - hour, from: "dylan@mytenplus.com", to: `b${i}@fund.vc`, subject: "The third option" });
  }
  process.env.RAISE_SYNC_BUDGET_MS = "1"; MAIL.delayMs = 5;
  let r = await call(raiseAgent, { action: "sync" });
  const sentNow = () => DB.raise_touches.filter((t) => t.id.startsWith("bt") && t.status === "sent").length;
  eq("batch: out of time → more, and what was done is saved", [r.json.more, sentNow() > 0, sentNow() < N], [true, true, true]);
  delete process.env.RAISE_SYNC_BUDGET_MS; MAIL.delayMs = 0;
  r = await call(raiseAgent, { action: "sync" });
  eq("batch: the next call finishes — every Rapport 1 sent, at the time it went", [r.json.more, sentNow(), DB.raise_touches.find((t) => t.id === "bt0").sent_at], [false, N, MAIL.threads.get("bth0")[0] && new Date(Number(MAIL.threads.get("bth0")[0].internalDate)).toISOString()]);
}

{
  resetDb();
  const hour = 3600000;
  const mk = (i, status) => {
    DB.raise_prospects.push({ id: `np${i}`, name: `New ${i}`, firm: "Fund", email: `n${i}@fund.vc`, step: "rapport", eligibility: "eligible", created_at: new Date().toISOString() });
    DB.raise_touches.push({ id: `nt${i}`, prospect_id: `np${i}`, kind: "rapport", series_step: 1, status, to_email: `n${i}@fund.vc`, gmail_draft_id: `nd${i}`, gmail_thread_id: `ndth${i}`, created_at: new Date(Date.now() - 5 * hour).toISOString() });
  };
  mk(0, "drafted"); MAIL.drafts.set("nd0", { threadId: "ndth0", to: "n0@fund.vc", subject: "The third option", body: "x", msgId: "none" });
  const fresh = addMessage({ threadId: "newth0", labelIds: ["SENT"], at: Date.now() - 2 * hour, from: "dylan@mytenplus.com", to: "n0@fund.vc", subject: "The third option" });
  mk(1, "drafted"); MAIL.drafts.set("nd1", { threadId: "ndth1", to: "n1@fund.vc", subject: "s", body: "x", msgId: "none" });
  mk(2, "drafted");
  addMessage({ threadId: "newth2", labelIds: ["SENT"], at: Date.now() - hour, from: "dylan@mytenplus.com", to: "n2@fund.vc", subject: "The third option" });
  mk(3, "discarded"); DB.raise_flags.push({ id: "f3", prospect_id: "np3", touch_id: "nt3", code: "draft_deleted", message: "deleted", created_at: new Date().toISOString(), dismissed_at: null });
  addMessage({ threadId: "newth3", labelIds: ["SENT"], at: Date.now() - hour, from: "dylan@mytenplus.com", to: "n3@fund.vc", subject: "What's the third option?" });
  const r = await call(raiseAgent, { action: "sync" });
  const st = (i) => DB.raise_touches.find((t) => t.id === `nt${i}`);
  eq("new email: the draft still in Drafts, the investor emailed → sent, in that email's thread", [st(0).status, st(0).sent_at, st(0).gmail_message_id, st(0).gmail_thread_id], ["sent", new Date(Number(fresh.internalDate)).toISOString(), fresh.id, "newth0"]);
  eq("new email: …and the leftover draft is flagged so it isn't sent twice", DB.raise_flags.some((f) => f.code === "draft_leftover" && f.prospect_id === "np0"), true);
  eq("new email: nothing sent to them → still waiting", [st(1).status, r.json.waiting], ["drafted", 1]);
  eq("new email: a draft gone and a new email sent → sent, not deleted", [st(2).status, DB.raise_flags.some((f) => f.code === "draft_deleted" && f.prospect_id === "np2")], ["sent", false]);
  eq("new email: one read as deleted earlier → sent, its flag gone", [st(3).status, !!DB.raise_flags.find((f) => f.id === "f3").dismissed_at], ["sent", true]);
  eq("new email: the deals move on — rapport sent", [DB.raise_prospects.find((p) => p.id === "np0").step, r.json.sent.length], [DB.raise_prospects.find((p) => p.id === "np2").step, 3]);
}

{
  const wall = "Research note (2026-10-09): facts come from summaries — the pages didn't open. Spot-checked: Fave's $1M seed (Jul 2026) was led by Supernova Ventures; TAG had led the pre-seed. TAG backed Swift Naturals (Oct 2025). Supernatural's site publishes chris@supernova.example (GP Chris Ross).";
  const r = readableText(wall);
  eq("readable: one bullet per sentence", r.split("\n").length, 4);
  eq("readable: only line breaks and bullets added", r.replace(/• /g, "").replace(/\s+/g, ""), wall.replace(/\s+/g, ""));
  eq("readable: abbreviations, initials, money and emails don't split", readableText("Led by J. Smith at TenPlus Inc. in the U.S. on a $1.5M round. Write to a@b.co today."), "• Led by J. Smith at TenPlus Inc. in the U.S. on a $1.5M round.\n• Write to a@b.co today.");
  eq("readable: one sentence stays as it is", readableText("Pre-seed CPG fund, $50-100K checks."), "Pre-seed CPG fund, $50-100K checks.");
  eq("readable: an existing bullet line with two sentences splits, others stay", readableText("Header\n• One. Two.\n• Three."), "Header\n• One.\n• Two.\n• Three.");
  eq("readable: the agent's thesis arrives readable", normProspectInput({ name: "A B", thesis_notes: "First fact. Second fact." }).thesis_notes, "• First fact.\n• Second fact.");
}

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
