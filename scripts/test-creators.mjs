import assert from "node:assert/strict";
import {
  STAGES, PIPELINE, stagePatch, pickPatch, latestPitches, stageFromPitch, moneyBand, stageCounts, yourMove, claudeNext,
  inviteDm, inviteTemplate, toRosterEntry, viewsText, shortNum, handleOf, cleanHandle, profileLink, dmOnly, emailOf, nameOf,
} from "../src/lib/creators.js";
import { creatorAskChecks, creatorAudience, creatorBlock } from "../src/lib/outreach.js";

let n = 0; const ok = (name, fn) => { fn(); n++; console.log("ok  ", name); };

ok("the stages are the plan's, in order, plus Dropped and the Applied door", () => {
  assert.deepEqual(PIPELINE, ["applied", "shortlist", "contacted", "said_yes", "kit_sent", "posted", "selling", "regular", "dropped"]);
  assert.equal(STAGES.length, 9);
});

ok("handles and numbers read cleanly", () => {
  assert.deepEqual([cleanHandle("@@thisjenngirl"), cleanHandle("https://www.instagram.com/thisjenngirl/"), handleOf({ handle: "x" }), handleOf({})], ["thisjenngirl", "thisjenngirl", "@x", ""]);
  assert.deepEqual([shortNum(56965), shortNum(189674), shortNum(1175), shortNum(0), shortNum(1200000)], ["57k", "190k", "1.2k", "", "1.2M"]);
  assert.deepEqual([viewsText({ views_low: 7000, views_high: 58000 }), viewsText({ views_note: "mostly photos" }), viewsText({})], ["7k–58k", "mostly photos", ""]);
  assert.equal(profileLink({ handle: "a", platform: "tiktok" }), "https://www.tiktok.com/@a");
  assert.equal(nameOf({ handle: "x" }), "@x");
});

ok("a stage move: the patch, no-op on the same stage, Dropped needs a why", () => {
  assert.deepEqual(stagePatch({ stage: "shortlist" }, "contacted", { why: "DM sent", by: "dylan@x" }), { stage: "contacted", stage_why: "DM sent", updated_by: "dylan@x" });
  assert.equal(stagePatch({ stage: "posted" }, "posted"), null);
  assert.throws(() => stagePatch({ stage: "shortlist" }, "dropped"), /why/);
  assert.throws(() => stagePatch({ stage: "shortlist" }, "nope"), /Unknown/);
  assert.equal(pickPatch(false).picked_at, null);
  assert.ok(pickPatch(true, "dylan").picked_at);
});

const P = (pr_id, status, at) => ({ audience: "creator", pr_id, status, drafted_at: at, sent_at: status !== "drafted" ? at : null, reply_at: status === "replied" ? at : null });
ok("pitches: the newest live one per creator; a sent invite moves Shortlist → Contacted, a reply never moves a card", () => {
  const by = latestPitches([P("a", "drafted", "2026-11-26"), P("a", "sent", "2026-11-27"), P("b", "discarded", "2026-11-27"), { ...P("c", "sent", "x"), audience: "press" }]);
  assert.deepEqual(Object.keys(by), ["a"]);
  assert.equal(by.a.status, "sent");
  assert.equal(stageFromPitch({ stage: "shortlist" }, { status: "sent" }), "contacted");
  assert.equal(stageFromPitch({ stage: "contacted" }, { status: "replied" }), null);
  assert.equal(stageFromPitch({ stage: "shortlist" }, { status: "drafted" }), null);
});

ok("the money band: sales, 15% commission, kit cost, cost per sale (— with no orders)", () => {
  assert.deepEqual(moneyBand([]), { sales: 0, orders: 0, commission: 0, kitCost: 0, kits: 0, costPerSale: null });
  const m = moneyBand([{ sales_usd: 100, orders: 2 }, { sales_usd: 50.5, orders: 1 }], [{ cost_usd: 12 }, { cost_usd: 12 }]);
  assert.equal(m.sales, 150.5); assert.equal(m.commission, 22.58); assert.equal(m.kitCost, 24); assert.equal(m.costPerSale, 15.53);
});

const C = [
  { id: "1", name: "Kira", handle: "thisbabeeats", stage: "shortlist" },
  { id: "2", name: "Jenn", handle: "thisjenngirl", stage: "shortlist", picked_at: "2026-11-26", email: "j@x.co", reach_by: "email" },
  { id: "3", name: "Gab", handle: "gab", stage: "shortlist", picked_at: "2026-11-26", reach_by: "dm" },
  { id: "4", name: "Sarah", handle: "sarah", stage: "contacted", email: "s@x.co" },
  { id: "5", name: "Abbey", handle: "abbey", stage: "said_yes" },
  { id: "6", name: "Host", handle: "host", stage: "shortlist", kind: "community_host" },
  { id: "7", name: "Gone", handle: "gone", stage: "dropped" },
  { id: "8", name: "Kelly", handle: "kelly", stage: "shortlist", picked_at: "2026-11-26", email: "k@x.co" },
];
ok("Your move: kit OK, a reply, drafts to send, picked to email, picked to DM, picks to make — Dylan's moves only", () => {
  const ym = yourMove(C, [P("8", "drafted", "2026-11-26"), P("4", "replied", "2026-11-27")]);
  assert.deepEqual(ym.map((m) => m.key), ["kit:5", "reply:4", "drafts", "emails", "dms", "pick"]);
  assert.deepEqual(ym.find((m) => m.key === "pick").ids, ["1"]);
  assert.deepEqual(ym.find((m) => m.key === "emails").ids, ["2"]);
  assert.deepEqual(ym.find((m) => m.key === "dms").ids, ["3"]);
  assert.match(ym[0].sub, /address/i);
  assert.deepEqual(claudeNext(C), []);
  assert.deepEqual(yourMove([], []), []);
});

ok("the card's email uses the active creator template, else the newest draft, never a retired one", () => {
  const T = (id, status, at) => ({ id, audience: "creator", status, updated_at: at });
  assert.equal(inviteTemplate([T("a", "draft", "2026-11-26"), T("b", "active", "2026-11-01"), T("c", "retired", "2026-11-27")]).id, "b");
  assert.equal(inviteTemplate([T("a", "draft", "2026-11-20"), T("d", "draft", "2026-11-26")]).id, "d");
  assert.equal(inviteTemplate([T("c", "retired", "x"), { id: "p", audience: "press", status: "active" }]), null);
});

ok("reach: DM when they say so or there's no email", () => {
  assert.deepEqual([dmOnly({ reach_by: "dm", email: "a@b.co" }), dmOnly({}), dmOnly({ email: "a@b.co" }), dmOnly({ reach_by: "email" })], [true, true, false, false]);
  assert.equal(emailOf({ email: " A@B.co " }), "a@b.co");
});

ok("the suggested DM only offers the cans (the post ask comes later) and passes the creator copy checks", () => {
  const dm = inviteDm({ name: "Kira Adams" });
  assert.match(dm, /^Hi Kira!/);
  assert.doesNotMatch(dm.split("\n").slice(1).join(" "), /post|#gifted|story/i);
  assert.deepEqual(creatorAskChecks(dm).map((c) => c.level), ["ok"]);
  assert.doesNotMatch(dm, /\b(relax|calm|dose|lands)\b/i);
  assert.match(inviteDm({ handle: "x" }), /^Hi! /);
});

ok("the outreach shape: Dropped is left out, a Shortlist pick is needed before a draft", () => {
  const r = C.map(toRosterEntry);
  assert.deepEqual(creatorAudience(r).map((e) => e.id).sort(), ["1", "2", "3", "4", "5", "6", "8"]);
  assert.equal(creatorBlock(r.find((e) => e.id === "1"))?.code, "not_picked");
  assert.equal(creatorBlock(r.find((e) => e.id === "2")), null);
  assert.equal(r.find((e) => e.id === "7").status, "Dropped");
  assert.deepEqual(stageCounts(C).shortlist, 5);
});

console.log(`\ncreators: ${n} passed`);
