import assert from "node:assert/strict";
import { guessByHeaders, NOT_A_DESCRIPTION } from "../src/lib/csvGuess.js";
const guessMapping = (h) => guessByHeaders(h);

const headers = ["Date", "Posted Date", "Reference Number", "Activity Type", "Status", "Transaction Amount", "Merchant Name", "Amount", "Card"];
const rows = [{ Date: "2026-06-12", "Posted Date": "2026-06-15", "Reference Number": "24011346164100", "Activity Type": "TRANS", Status: "APPROVED", "Transaction Amount": "20.16", "Merchant Name": "ANTHROPIC.COM", Amount: "$20.16", Card: "****3594" }];
const g = guessMapping(headers, rows);
assert.equal(g.date, "Date", "Date, not Posted Date");
assert.equal(g.description, "Merchant Name", "merchant, not Status");
assert.equal(g.amount, "Amount");
const withCat = guessMapping([...headers, "Merchant Category"]);
assert.equal(withCat.category, "Merchant Category", "the merchant category column is offered");
assert.equal(g.category, undefined, "no category column, no guess");

const h2 = ["Date", "Status", "Description", "Amount"];
assert.equal(guessMapping(h2, [{ Date: "2026-06-12", Status: "APPROVED", Description: "NETLIFY.COM", Amount: "19.00" }]).description, "Description");

assert.equal(guessMapping(["Column 1", "Column 2", "Column 3"]), null);
assert.ok(NOT_A_DESCRIPTION.test("Status") && NOT_A_DESCRIPTION.test("Activity Type") && !NOT_A_DESCRIPTION.test("Merchant Name"));
console.log("csv-guess: all ok");
