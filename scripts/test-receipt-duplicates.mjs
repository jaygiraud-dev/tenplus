import assert from "node:assert/strict";
import { duplicateReason, pickDuplicates, windowOf, likeEscape, normNumber, duplicateLine, findDuplicateReceipts } from "../src/lib/receiptDuplicates.js";

assert.deepEqual(windowOf("2026-10-02"), { lo: "2026-09-25", hi: "2026-10-09" });
assert.equal(windowOf("nope"), null);
assert.equal(normNumber("#GS-1042 "), "gs-1042");
assert.equal(likeEscape("50%_off"), "50\\%\\_off");

const anth = { vendor: "Anthropic, PBC", amount: 524.16, date: "2026-10-02", invoice_number: "APVZEVTK-0001" };
assert.equal(duplicateReason({ id: 1, date: "2026-10-02", amount: 524.16, invoice_number: "APVZEVTK-0001" }, anth), "number");
assert.equal(duplicateReason({ id: 2, date: "2026-10-05", amount: 524.15, invoice_number: null }, anth), "amount");
assert.equal(duplicateReason({ id: 3, date: "2026-10-12", amount: 524.16, invoice_number: null }, anth), null);
assert.equal(duplicateReason({ id: 4, date: "2026-10-02", amount: 218.4, invoice_number: "X" }, anth), null);
const gl = { vendor: "Good Spring Bev Co", amount: 6730.82, date: "2026-11-17", invoice_number: "GS-1042" };
assert.equal(duplicateReason({ id: 5, date: "2026-10-21", amount: 6730.82, invoice_number: "gs-1042" }, gl), "number");
assert.equal(duplicateReason({ id: 6, date: "2026-10-21", amount: 6730.82, invoice_number: "GL-1043" }, gl), null);
assert.equal(duplicateReason({ id: 7, date: "2026-11-15", amount: 6730.82, invoice_number: "GL-9" }, { ...gl, invoice_number: "" }), "amount");

const picked = pickDuplicates([
  { id: 1, date: "2026-10-02", amount: 524.16, invoice_number: "APVZEVTK-0001", vendor: "Anthropic, PBC" },
  { id: 1, date: "2026-10-02", amount: 524.16, invoice_number: "APVZEVTK-0001", vendor: "Anthropic, PBC" },
  { id: 4, date: "2026-10-02", amount: 218.4, invoice_number: "X", vendor: "Anthropic, PBC" },
], anth);
assert.equal(picked.length, 1);
assert.equal(picked[0].reason, "number");
assert.match(duplicateLine(picked[0]), /same number/);
assert.match(duplicateLine({ date: "2026-10-02", vendor: "A", amount: 1, reason: "amount" }), /\$1\.00$/);

const calls = [];
const chain = (rows) => {
  const q = { _f: [], select() { return q; }, ilike(c, v) { q._f.push(["ilike", c, v]); return q; }, gte(c, v) { q._f.push(["gte", c, v]); return q; }, lte(c, v) { q._f.push(["lte", c, v]); return q; }, limit() { calls.push(q._f); return Promise.resolve({ data: rows }); } };
  return q;
};
const fake = { from: () => chain([{ id: 9, date: "2026-10-02", amount: 524.16, invoice_number: "APVZEVTK-0001", vendor: "Anthropic, PBC" }]) };
const found = await findDuplicateReceipts(fake, anth);
assert.equal(found.length, 1);
assert.ok(calls.some((f) => f.some(([op, c]) => op === "gte" && c === "amount")), "amount filtered in the query");
assert.ok(calls.some((f) => f.some(([op, c]) => op === "ilike" && c === "invoice_number")), "number looked up on any date");
assert.deepEqual(await findDuplicateReceipts(fake, { vendor: "", amount: 1, date: "2026-10-02" }), []);
console.log("receipt-duplicates: all tests passed");
