import assert from "node:assert/strict";
import { isUsBankFile, US_BANK_ID } from "../src/lib/bankAccounts.js";

const rows = [
  { Date: "11/03/2026", Name: "DEBIT PURCHASE -VISA NETLIFY", Memo: "Download from usbank.com.1111", Amount: "-19.00" },
  { Date: "11/04/2026", Name: "DEBIT PURCHASE -VISA METRICOOL", Memo: "Download from usbank.com.2222", Amount: "-22.00" },
  { Date: "11/05/2026", Name: "ELECTRONIC WITHDRAWAL GUSTO", Memo: "Download from usbank.com.", Amount: "-900.00" },
];
assert.equal(isUsBankFile(rows, "export.csv"), true, "memo names usbank.com");
assert.equal(isUsBankFile([], "US Bank Checking Nov.csv"), true, "filename names US Bank");
assert.equal(isUsBankFile([{ Date: "1/1/2026", Description: "TERMINAL BREWING CO", Amount: "12" }], "credit union.csv"), false, "other banks still ask");
assert.equal(isUsBankFile(undefined, undefined), false);
assert.equal(US_BANK_ID, "us-bank");
console.log("bank-accounts: all ok");
