import assert from "node:assert/strict";
import { sameVendor, lastCardFor, searchWord, historyNote, standingCardFor, vendorsMove, cardForVendor } from "../src/lib/vendorCard.js";
import { cardNumbers, cardHasNumber, cardForNumber, renumbered } from "../src/lib/cardNumbers.js";

assert.ok(sameVendor("Anthropic, PBC", "ANTHROPIC PBC"));
assert.ok(sameVendor("Anthropic, PBC", "Anthropic"));
assert.ok(sameVendor("Apollo.io", "ZenLeads Inc. (dba Apollo.io)"));
assert.ok(sameVendor("Supabase Pte. Ltd.", "Supabase"));
assert.ok(!sameVendor("Lyft", "Netlify, Inc."));
assert.ok(!sameVendor("Apple", "Applebee's"));
assert.ok(!sameVendor("", "Anthropic"));
assert.equal(searchWord("Native Development, Inc."), "development");

const valid = new Set(["default-1", "default-2", "default-3", "us-bank", "wire", "business_checking"]);
const rows = [
  { id: "a", vendor: "Anthropic, PBC", date: "2026-10-27", paid_from: "default-1" },
  { id: "b", vendor: "Anthropic, PBC", date: "2026-11-11", paid_from: "default-2" },
  { id: "c", vendor: "Anthropic, PBC", date: "2026-11-20", paid_from: null },
  { id: "d", vendor: "Anthropic, PBC", date: "2026-09-30", paid_from: null, bank_account: "default-1" },
  { id: "e", vendor: "Netlify, Inc.", date: "2026-11-24", paid_from: "default-3" },
];
assert.deepEqual(lastCardFor("Anthropic", rows, { validIds: valid }), { paidFrom: "default-2", date: "2026-11-11", vendor: "Anthropic, PBC", uses: 1, from: "history" });
assert.equal(lastCardFor("Netlify", [{ id: "n", vendor: "Netlify, Inc.", date: "2026-11-11", paid_from: "default-3", bank_account: "default-1" }], { validIds: valid }).paidFrom, "default-1");
const viaBank = lastCardFor("Anthropic", [...rows, { id: "f", vendor: "Anthropic", date: "2026-11-22", paid_from: null, bank_account: "default-1" }], { validIds: valid });
assert.equal(viaBank.paidFrom, "default-1");
assert.equal(viaBank.uses, 3);
assert.equal(lastCardFor("Lyft", [{ id: "x", vendor: "Lyft", date: "2026-11-01", paid_from: "hendra_personal" }, { id: "y", vendor: "Lyft", date: "2026-11-02", paid_from: "other" }], { validIds: valid }), null);
assert.equal(lastCardFor("Lyft", [{ id: "x", vendor: "Lyft", date: "2026-11-01", paid_from: "hendra_personal" }, { id: "z", vendor: "Lyft", date: "2026-10-01", paid_from: "default-3" }], { validIds: valid }).paidFrom, "default-3");
assert.equal(lastCardFor("Good Spring", [{ id: "w", vendor: "Good Spring Bev Co", date: "2026-10-21", paid_from: "wire" }], { validIds: valid }).paidFrom, "wire");
assert.equal(lastCardFor("Higgsfield", rows, { validIds: valid }), null);
assert.equal(lastCardFor("", rows, { validIds: valid }), null);
assert.equal(lastCardFor("Netlify", rows, { validIds: valid, excludeId: "e" }), null);
assert.equal(lastCardFor("Tello", [
  { id: "1", vendor: "Tello", date: "2026-11-14", created_at: "2026-11-14T10:00:00Z", paid_from: "default-1" },
  { id: "2", vendor: "Tello", date: "2026-11-14", created_at: "2026-11-14T12:00:00Z", paid_from: "default-3" },
], { validIds: valid }).paidFrom, "default-3");
assert.equal(historyNote({ vendor: "Anthropic, PBC", date: "2026-11-11" }, "Credit Union Visa"), "Credit Union Visa — same as the last Anthropic payment (Nov 11)");

const reg = [
  { id: "default-1", vendors: ["Anthropic", "Netlify"] },
  { id: "default-2", vendors: [] },
  { id: "default-3", vendors: ["Lyft"] },
];
assert.deepEqual(standingCardFor("Anthropic, PBC", reg), { paidFrom: "default-1", vendor: "Anthropic", from: "rule" });
assert.equal(standingCardFor("NETLIFY INC", reg).paidFrom, "default-1");
assert.equal(standingCardFor("Canva", reg), null);
assert.equal(historyNote({ from: "rule", vendor: "Anthropic" }, "Company Visa"), "Company Visa — Anthropic is always paid with this card");
const fakeDb = { from: () => { throw new Error("history must not be read when a rule answers"); } };
assert.equal((await cardForVendor(fakeDb, "Anthropic, PBC", { cards: reg, validIds: valid })).paidFrom, "default-1");
assert.equal(await cardForVendor({ from: () => ({ select: () => ({ ilike: () => ({ order: () => ({ limit: async () => ({ data: [] }) }) }) }) }) }, "Lyft", { cards: reg, validIds: new Set(["default-1"]) }), null);
assert.deepEqual(vendorsMove(reg, "default-2", "Anthropic, PBC"), [
  { id: "default-1", vendors: ["Netlify"] },
  { id: "default-2", vendors: ["Anthropic, PBC"] },
]);
assert.deepEqual(vendorsMove(reg, "default-1", "Anthropic"), []);
assert.deepEqual(vendorsMove(reg, "default-1", ""), []);

const hendra = { id: "default-3", last4: "4444", former_last4: ["3333"] };
const cards = [{ id: "default-1", last4: "1111" }, hendra, { id: "us-bank", last4: "" }];
assert.deepEqual(cardNumbers(hendra), ["4444", "3333"]);
assert.ok(cardHasNumber(hendra, "3333") && cardHasNumber(hendra, "4444") && cardHasNumber(hendra, " ****3333"));
assert.ok(!cardHasNumber(hendra, "1111") && !cardHasNumber(hendra, ""));
assert.equal(cardForNumber(cards, "3333").id, "default-3");
assert.equal(cardForNumber(cards, "4444").id, "default-3");
assert.equal(cardForNumber(cards, "1234"), null);
assert.equal(cardForNumber(cards, ""), null);
assert.equal(cardForNumber([{ id: "old", last4: "1111", former_last4: ["2222"] }, { id: "new", last4: "2222" }], "2222").id, "new");
assert.deepEqual(renumbered({ last4: "3333", former_last4: [] }, "4444"), { last4: "4444", former_last4: ["3333"] });
assert.deepEqual(renumbered({ last4: "3594", former_last4: ["0836"] }, "3594"), { last4: "3594", former_last4: ["0836"] });
assert.deepEqual(renumbered({ last4: "3594", former_last4: ["0836"] }, "0836"), { last4: "0836", former_last4: ["3594"] });
assert.deepEqual(renumbered({ last4: "", former_last4: [] }, "4759"), { last4: "4759", former_last4: [] });

console.log("test:vendor-card ok");
