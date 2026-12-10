import assert from "node:assert/strict";
import {
  channelsFor, ruleFor, byState, isStale, complianceFor, accountCompliance, shipBlocked,
  noShipList, footerText, outreachBlock, dueForReview, stateLine,
} from "../src/lib/stateRules.js";
import { retailBlock } from "../src/lib/outreach.js";

const row = (state, o) => ({ state, kratom_age_min: null, kratom_onprem: "caution", kratom_retail: "ok", kratom_d2c: "ok", beverage_format_ban: false, extract_ban: false, limits: null, seller_duties: null, local_bans: [], watch: null, kava_note: null, verified_at: "2026-10-26", next_review: "2026-12-01", ...o });
const FL = row("FL", { kratom_status: "regulated", kratom_age_min: 21, limits: "Emergency rule 2ER26-2: liquids with 7-OH above 1 mg/mL, or mitragynine:7-OH below 100:1, are Schedule I.", seller_duties: "Food establishment permit; under-21 signage.", local_bans: ["Samesota County"], watch: "HB 1205 / SB 994 died; expect it back in 2027.", next_review: "2027-01-15" });
const TN = row("TN", { kratom_status: "banned", kratom_onprem: "blocked", kratom_retail: "blocked", kratom_d2c: "blocked", limits: "Banned since 2026-07-01." });
const CA = row("CA", { kratom_status: "closed", kratom_onprem: "blocked", kratom_retail: "blocked", kratom_d2c: "blocked" });
const OR = row("OR", { kratom_status: "regulated", kratom_age_min: 21, local_bans: ["Ontario"] });
const NY = row("NY", { kratom_status: "regulated", kratom_age_min: 21, watch: "S.8686 / A.9114 would ban kratom foods and drinks from 2027-01-01.", kava_note: "New York reportedly bars food establishments from selling kava drinks." });
const NM = row("NM", { kratom_status: "closed", kratom_onprem: "blocked", kratom_retail: "caution", kratom_d2c: "caution", local_bans: ["Albuquerque"] });
const IA = row("IA", { kratom_status: "unregulated" });
const WA = row("WA", { kratom_status: "unregulated", local_bans: ["Spokane", "Othello"] });
const MS = row("MS", { kratom_status: "regulated", local_bans: ["Union County", "Columbus", "Tupelo / Lee County"] });
const US = row("US", { kratom_status: "watch" });
const RULES = [FL, TN, CA, OR, NY, NM, IA, WA, MS, US];
const T = new Date("2026-10-27T12:00:00Z");

assert.deepEqual([channelsFor("kava_bar"), channelsFor("bar"), channelsFor("na_bottle_shop"), channelsFor(null)], [["onprem", "retail"], ["onprem"], ["retail"], ["onprem", "retail"]]);
assert.deepEqual(["grocery", "liquor_store", "wellness"].map(channelsFor), [["retail"], ["retail"], ["retail"]]);
assert.equal(ruleFor(RULES, "fl"), FL);
assert.equal(ruleFor(byState(RULES), " ny "), NY);
assert.equal(ruleFor(RULES, "US"), null, "the federal row is never a state");
assert.equal(ruleFor(RULES, ""), null);
assert.equal(isStale(FL, T), false);
assert.equal(isStale(OR, "2026-12-02"), true);

const flBar = complianceFor(FL, { line: "INSPIRE", channel: "onprem", today: T });
assert.equal(flBar.tone, "amber");
assert.match(flBar.headline, /INSPIRE on-premise in FL: caution/);
assert.ok(flBar.bullets.some((b) => /Samesota County/.test(b)));
assert.ok(flBar.bullets.some((b) => /1 mg\/mL/.test(b)));
assert.ok(flBar.bullets.includes("21+ only."));
assert.equal(flBar.verifiedAt, "2026-10-26");
assert.equal(complianceFor(FL, { line: "INSPIRE", channel: "retail", today: T }).tone, "amber");
assert.equal(complianceFor(IA, { line: "INSPIRE", channel: "retail", today: T }).tone, "teal");

const tn = complianceFor(TN, { line: "INSPIRE", channel: "retail", today: T });
assert.equal(tn.tone, "rose");
assert.match(tn.headline, /banned in TN — never ship, sample or pitch/);

assert.equal(complianceFor(CA, { line: "INSPIRE", channel: "onprem", today: T }).tone, "rose");
const caU = complianceFor(CA, { line: "HYDRATION", today: T });
assert.equal(caU.tone, "teal");
assert.deepEqual(caU.bullets, []);

const or = complianceFor(OR, { line: "INSPIRE", channel: "onprem", today: T });
assert.equal(or.tone, "amber");
assert.ok(or.bullets.some((b) => /food code applies/.test(b)));
assert.ok(complianceFor(IA, { line: "INSPIRE", channel: "onprem", today: T }).bullets.some((b) => /No state kratom law, but the food code/.test(b)));

const [nyU, nyK] = accountCompliance(NY, "kava_bar", T);
assert.equal(nyU.tone, "amber");
assert.match(nyU.bullets[0], /kava drinks/);
assert.ok(nyK.bullets.some((b) => /2027-01-01/.test(b)));
assert.match(nyK.headline, /on-premise caution · retail shelf ok/);

const [, nmK] = accountCompliance(NM, "kava_bar", T);
assert.equal(nmK.tone, "rose");
assert.deepEqual(accountCompliance(null, "bar", T).map((x) => x.tone), ["grey", "grey"]);
const staleIA = complianceFor({ ...IA, next_review: "2026-10-01" }, { line: "INSPIRE", channel: "retail", today: T });
assert.deepEqual([staleIA.tone, staleIA.stale], ["amber", true]);

assert.equal(shipBlocked(TN).blocked, true);
assert.equal(shipBlocked(FL, { county: "Samesota County" }).blocked, true);
assert.equal(shipBlocked(FL, { county: "Samesota" }).blocked, true);
assert.equal(shipBlocked(MS, { city: "Tupelo" }).blocked, true);
assert.equal(shipBlocked(FL, { city: "Tampa" }).blocked, false);
assert.equal(shipBlocked(null).unknown, true);
const ns = noShipList(RULES);
assert.deepEqual(ns.states, ["CA", "TN"]);
assert.ok(ns.locals.includes("Spokane, WA") && ns.locals.includes("Samesota County, FL") && ns.locals.includes("Albuquerque, NM"));
assert.match(footerText(RULES), /^Must be 21\+ to purchase\. Not available for shipment to: CA; TN; .*Samesota County, FL/);
assert.match(footerText(RULES), /not been evaluated by the FDA/);

assert.deepEqual(outreachBlock(TN, { line: "INSPIRE", accountType: "retail", today: T }), { code: "inspire_blocked", label: "INSPIRE not sold in TN", tone: "rose" });
assert.equal(outreachBlock(NM, { line: "INSPIRE", accountType: "retail", today: T })?.code, "inspire_check");
assert.equal(outreachBlock(NM, { line: "INSPIRE", accountType: "kava_bar", today: T })?.code, "inspire_blocked");
assert.equal(outreachBlock(IA, { line: "INSPIRE", accountType: "retail", today: T }), null);
assert.equal(outreachBlock(NY, { line: "HYDRATION" })?.code, "kava_check");
assert.equal(outreachBlock(TN, { line: "HYDRATION" }), null, "kratom rules never hold an HYDRATION email");
const rules = byState(RULES);
assert.equal(retailBlock({ email: "a@b.co", state: "NY" }, { rules })?.soft, true);
assert.equal(retailBlock({ email: "a@b.co", state: "TN", account_type: "retail" }, { rules, line: "inspire" })?.code, "inspire_blocked");
assert.equal(retailBlock({ email: "a@b.co", state: "TN" }, { rules }), null);
assert.equal(retailBlock({ email: "", state: "TN" }, { rules, line: "inspire" })?.code, "no_email", "the email checks still come first");

assert.deepEqual(dueForReview([FL, { ...OR, next_review: "2026-10-01" }, { ...IA, next_review: "2026-09-01" }], T).map((r) => r.state), ["IA", "OR"]);
assert.match(stateLine(FL, "kava_bar"), /^ {2}State rules \(FL, verified 2026-10-26\): INSPIRE in FL: on-premise caution · retail shelf ok; HYDRATION: no state kava restriction on file$/);

console.log("state rules: all ok");

{
  const { riskMap, RISK_GROUPS } = await import("../src/lib/stateRules.js");
  const m = riskMap(RULES, T);
  assert.equal(m.states.US, undefined, "the federal row is never on the map");
  assert.deepEqual([m.states.TN.group, m.states.TN.tone], ["banned", "rose"]);
  assert.deepEqual([m.states.CA.group, m.states.CA.tone], ["closed", "amber"]);
  assert.deepEqual([m.states.FL.group, m.states.FL.tone], ["regulated", "grey"]);
  assert.equal(m.states.IA.group, "unregulated");
  assert.deepEqual(m.counts, { banned: 1, closed: 2, watch: 0, regulated: 4, unregulated: 2 });
  assert.equal(RISK_GROUPS.length, 5);
  const late = riskMap([row("TX", { kratom_status: "watch", next_review: "2026-10-01" })], T);
  assert.deepEqual([late.states.TX.faint, late.states.TX.stale, late.stale], [true, true, ["TX"]]);
  assert.deepEqual(riskMap([], T), { states: {}, counts: { banned: 0, closed: 0, watch: 0, regulated: 0, unregulated: 0 }, stale: [] });
  const { STATE_PATHS } = await import("../src/lib/usStatePaths.js");
  assert.equal(Object.keys(STATE_PATHS).length, 49, "lower 48 + DC");
  console.log("ok risk map");
}

{
  const { distributorStates } = await import("../src/lib/stateRules.js");
  const ids = (g) => g.map((e) => e.state);
  const ind = distributorStates("inspire", RULES, T);
  assert.equal(ind.line, "INSPIRE");
  assert.equal(ind.total, 9, "the federal row is never a state");
  assert.deepEqual(ids(ind.groups.ok), ["IA", "NY"], "NY's watch is a note, its status regulated (as complianceFor reads it)");
  assert.deepEqual(ids(ind.groups.caution), ["FL", "MS", "NM", "OR", "WA"], "a caution column, a local ban or a watched state");
  assert.deepEqual(ids(ind.groups.blocked), ["CA", "TN"]);
  assert.equal(ind.counts.reverify, 0);
  assert.equal(ind.summary, "INSPIRE: 2 states ok · 5 caution · 2 blocked");
  const unw = distributorStates("HYDRATION", byState(RULES), T);
  assert.deepEqual(ids(unw.groups.caution), ["NY"], "kava note → caution");
  assert.equal(unw.counts.ok, 8);
  assert.equal(unw.counts.blocked, 0);
  const late = distributorStates("INSPIRE", RULES, "2026-12-02");
  assert.deepEqual(ids(late.groups.ok), [], "a stale row is never shown as ok");
  assert.deepEqual(ids(late.groups.caution), ["FL"], "FL is reviewed to 2027-01-15");
  assert.deepEqual(ids(late.groups.blocked), ["CA", "TN"]);
  assert.ok(late.groups.blocked.every((e) => e.stale), "stale blocked rows say so");
  assert.deepEqual(late.groups.reverify.map((e) => `${e.state}:${e.was}`), ["IA:ok", "MS:caution", "NM:caution", "NY:ok", "OR:caution", "WA:caution"]);
  assert.equal(late.summary, "INSPIRE: 0 states ok · 1 caution · 2 blocked · 6 re-verify");
  assert.deepEqual(distributorStates("HYDRATION", [], T).counts, { ok: 0, caution: 0, blocked: 0, reverify: 0 });
  console.log("ok distributor states");
}
