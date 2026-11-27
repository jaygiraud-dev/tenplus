import assert from "node:assert/strict";
import { SEED_RULES, matchRule, categorize, normalizeText, vendorKeyword, bankKeyword } from "../src/lib/categorize.js";
import { CATEGORIES } from "../src/lib/categories.js";

const seen = new Map();
for (const r of SEED_RULES) {
  assert.ok(CATEGORIES.includes(r.category), `seed rule "${r.keyword}" → unknown category "${r.category}"`);
  const k = normalizeText(r.keyword);
  assert.ok(k, `seed rule "${r.keyword}" normalises to nothing`);
  assert.ok(!seen.has(k) || seen.get(k) === r.category, `keyword "${k}" seeded twice with different categories`);
  seen.set(k, r.category);
}

const cat = (s) => matchRule(s, SEED_RULES)?.category ?? null;

assert.equal(cat("Precise Parklink Inc."), "G&A - Transportation & Parking");
assert.equal(cat("Passport Parking"), "G&A - Transportation & Parking");
assert.equal(cat("PayByPhone / City of Vancouver"), "G&A - Transportation & Parking");
assert.equal(cat("hangTag Parking"), "G&A - Transportation & Parking");
assert.equal(cat("LYFT *RIDE TUE 3PM"), "G&A - Transportation & Parking");
assert.equal(cat("Park’N Fly"), "G&A - Transportation & Parking");

assert.equal(cat("Anthropic, PBC"), "G&A - Software");
assert.equal(cat("OpenAI OpCo, LLC"), "G&A - Software");
assert.equal(cat("Canva Pty. Ltd."), "G&A - Software");
assert.equal(cat("Netlify, Inc."), "G&A - Software");
assert.equal(cat("fal - Features & Labels, Inc."), "G&A - Software");
assert.equal(cat("Stan | Studio"), "G&A - Software");

assert.equal(cat("Google LLC"), "G&A - Software");
assert.equal(cat("Google Ads"), "GTM - Digital Ads - Google");
assert.equal(cat("UBER *TRIP"), "G&A - Transportation & Parking");
assert.equal(cat("Uber Eats"), "G&A - Meals & Entertainment");

assert.equal(cat("Shell Canada"), "G&A - Transportation & Parking");
assert.equal(cat("Shellfish Co"), null);
assert.equal(cat("Pineapple Express"), null);

assert.equal(cat("SQ *ANATOLI SOUVLAKI"), "G&A - Meals & Entertainment");
assert.equal(cat("PAYPAL *UPWORK"), "People - Contractors - Marketing");
assert.equal(cat("DEXTER LABORATORIES OF FLORIDA I"), "R&D - Compliance Testing");

assert.equal(cat("RECURRING DEBIT PURCHASE HIGGSFIELD INC. WWW.HIGGSFIECA"), "G&A - Software");
assert.equal(cat("RECURRING DEBIT PURCHASE NETLIFY         NETLIFY.COM CA"), "G&A - Software");
assert.equal(cat("RECURRING DEBIT PURCHASE OPENAI *CHATGPT OPENAI.COM  CA"), "G&A - Software");
assert.equal(cat("RECURRING DEBIT PURCHASE ANTHROPIC* CLAUDANTHROPIC.COCA"), "G&A - Software");
assert.equal(cat("DEBIT PURCHASE -VISA APIFY* INV#20260PRAGUE"), "G&A - Software");
assert.equal(cat("DEBIT PURCHASE -VISA METRICOOL.COM   MADRID"), "G&A - Software");
assert.equal(cat("DEBIT PURCHASE -VISA IN *NATIVE DEVE303-2639266 CO"), "R&D - New Product Trials");
assert.equal(cat("WEB AUTHORIZED PMT ALLY CONSULTING"), "R&D - Compliance Testing");
assert.equal(cat("INTERNATIONAL PROCESSING FEE"), "G&A - Banking & Payment Fees");
assert.equal(cat("IMPARK00011086H 844-309-1028, BC"), "G&A - Transportation & Parking");
assert.equal(cat("DOMINION SELF-PARK SYSTEM VANCOUVER, BC"), "G&A - Transportation & Parking");
assert.equal(cat("ZIPBY MISSISSAUGA, ON"), "G&A - Transportation & Parking");
assert.equal(cat("T2 SYSTEMS"), "G&A - Transportation & Parking");
assert.equal(cat("ELEVENLABS.IO ELEVENLABS.IO, NY 6.72 USD @ 1.446"), "G&A - Software");
assert.equal(cat("DEBIT PURCHASE -VISA UPS*5796598241  888-520-9090NB"), null);
assert.equal(vendorKeyword("RECURRING DEBIT PURCHASE NETLIFY         NETLIFY.COM CA"), "netlify netlify ca");

assert.equal(cat("mail.parklink.com"), "G&A - Transportation & Parking");
assert.equal(categorize([null, "", "billing@supabase.com"], SEED_RULES)?.category, "G&A - Software");

assert.equal(cat("Kalani"), "Inventory Build");
assert.equal(cat("Quartz Canning"), "Inventory Build");

assert.equal(vendorKeyword("Precise Parklink Inc."), "precise parklink");
assert.equal(vendorKeyword("Native Development, Inc."), "native development");
assert.equal(bankKeyword("SQ *ANATOLI SOUVLAKI Vancouver BC"), "anatoli souvlaki vancouver");
assert.equal(bankKeyword("LYFT *RIDE 09-12"), "lyft ride");

const rules = [...SEED_RULES, { keyword: "impark monthly", category: "G&A - Office / Equipment", source: "learned" }];
assert.equal(matchRule("IMPARK MONTHLY LOT 42", rules)?.category, "G&A - Office / Equipment");
assert.equal(matchRule("IMPARK LOT 42", rules)?.category, "G&A - Transportation & Parking");

assert.equal(matchRule("", SEED_RULES), null);
assert.equal(matchRule(null, SEED_RULES), null);
assert.equal(matchRule("Jaeho Lee", SEED_RULES), null);

console.log(`categorize: all assertions passed (${SEED_RULES.length} seed rules)`);
