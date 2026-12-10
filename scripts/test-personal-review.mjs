import assert from "node:assert/strict";
import { classifyLines, importPlan, reviewTotals, needsReview, rawLast4, lineKey } from "../src/lib/personalReview.js";

const rules = [{ keyword: "netlify", category: "G&A - Software" }, { keyword: "uber", category: "G&A - Transportation & Parking" }];
const ctx = {
  existing: [{ date: "2026-11-03", description: "NETLIFY.COM", amount: 19 }],
  history: [
    { description: "ANTHROPIC.COM", category: "G&A - Software" },
    { description: "SAVE ON FOODS", category: "Ignore" },
  ],
  receipts: [{ id: "r1", vendor: "Good Spring", amount: 250, amount_usd: 250, date: "2026-11-05", category: "COGS - Co-Packing", status: "unmatched" }],
  rules,
};
const rows = [
  { date: "2026-11-03", description: "NETLIFY.COM", amount: 19 },
  { date: "2026-11-06", description: "GOOD SPRING BEV CO", amount: 250 },
  { date: "2026-11-07", description: "ANTHROPIC.COM", amount: 20 },
  { date: "2026-11-08", description: "SAVE ON FOODS #123", amount: 64.1 },
  { date: "2026-11-08", description: "SAVE ON FOODS", amount: 64.1 },
  { date: "2026-11-09", description: "UBER *TRIP", amount: 18 },
  { date: "2026-11-10", description: "NETFLIX", amount: 16 },
  { date: "2026-11-11", description: "FX CHARGE", amount: 27, original_amount: 20 },
];
const out = classifyLines(rows, ctx);
const v = (i) => out[i].verdict;
assert.deepEqual(out.map((r) => r.verdict), ["dupe", "tenplus", "tenplus", "personal", "personal", "maybe", "personal", "personal"]);
assert.equal(out[1].receipt_id, "r1");
assert.equal(out[2].category, "G&A - Software");
assert.equal(out[4].reason, "You set this vendor aside before");
assert.equal(out.filter((r) => r.checked).length, 2, "only tenplus is ticked by default");

const fx = classifyLines([{ date: "2026-11-05", description: "SOME VENDOR", amount: 340, original_amount: 250 }], ctx);
assert.equal(fx[0].verdict, "tenplus");
assert.equal(classifyLines([{ date: "2026-11-25", description: "SOME VENDOR", amount: 250 }], ctx)[0].verdict, "personal");

out[5].checked = true;
const t = reviewTotals(out);
assert.equal(t.tenplus, 3); assert.equal(t.dupe, 1); assert.equal(t.set_aside, 4); assert.equal(t.tenplusTotal, 288);
const plan = importPlan(out);
assert.equal(plan.rows.length, 7, "dupes are not imported");
assert.equal(plan.ignoreKeys.size, 4);
assert.ok(plan.ignoreKeys.has(lineKey("2026-11-10", "NETFLIX", 16)));
assert.ok(!plan.ignoreKeys.has(lineKey("2026-11-09", "UBER *TRIP", 18)), "a ticked line is booked, not ignored");

const cards = [{ id: "us-bank", in_cash_now: true }, { id: "p1", in_cash_now: false }];
assert.equal(needsReview([{ source_account_id: "p1" }, { source_account_id: null }], null, cards), true);
assert.equal(needsReview([{ source_account_id: "p1" }, { source_account_id: "us-bank" }], null, cards), false, "company cash imports as before");
assert.equal(needsReview([{ source_account_id: null }], { id: "p1" }, cards), true);
assert.equal(needsReview([], null, cards), false);

assert.equal(rawLast4({ Date: "2026-11-01", Desc: "X", Debit: "5.00", Card: "4500********0836" }), "0836");
assert.equal(rawLast4({ Date: "2026-11-01", Desc: "X", Debit: "5.00", Card: "4444" }), "4444");
assert.equal(rawLast4({ Date: "2026-11-01", Desc: "X", Debit: "5.00", Card: "" }), "", "date and amount are not card numbers");
const mcs = classifyLines([
  { date: "2026-11-12", description: "TenPlus THING", amount: 12, merchant_category: "Computer Software Stores" },
  { date: "2026-11-12", description: "CORNER CAFE", amount: 9, merchant_category: "Restaurants" },
], ctx);
assert.equal(mcs[0].verdict, "maybe"); assert.ok(/Computer Software/.test(mcs[0].reason)); assert.equal(mcs[0].checked, false);
assert.equal(mcs[1].verdict, "personal"); assert.ok(/card category: Restaurants/.test(mcs[1].reason));
console.log("personal-review: all ok");
