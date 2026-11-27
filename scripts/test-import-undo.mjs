import assert from "node:assert/strict";
import { snapshotMonths, receiptRestorePatch, rulesToDelete } from "../src/lib/importUndo.js";
assert.deepEqual(snapshotMonths([9]), [8, 9, 10]);
assert.deepEqual(snapshotMonths([1, 3]), [1, 2, 3, 4]);
assert.deepEqual(snapshotMonths([36]), [35, 36]);
assert.equal(receiptRestorePatch({ status: "booked", currency: "USD" }, { status: "booked", currency: "USD", vendor: "x" }), null);
assert.deepEqual(receiptRestorePatch({ status: "booked", matched_transaction_id: null, currency: "CAD", amount_usd: 7.1 }, { status: "matched", matched_transaction_id: "t1", currency: "USD", amount_usd: 9.9 }),
  { status: "booked", matched_transaction_id: null, currency: "CAD", amount_usd: 7.1 });
assert.deepEqual(rulesToDelete([{ id: "a" }], [{ id: "a" }, { id: "b" }]), ["b"]);
console.log("import-undo: all tests passed");
