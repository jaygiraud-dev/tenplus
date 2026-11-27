#!/usr/bin/env node
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import * as CP from "../src/lib/companyProfile.js";

const require = createRequire(import.meta.url);
const FF = require("../netlify/functions/_lib/form-fill.js");

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log(`✗ ${name}\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); }
  else console.log(`✓ ${name}`);
};

const rows = [
  { key: "legal_name", value: "Evergreen Elixirs US Ltd." }, { key: "dba", value: "ACME" },
  { key: "address", value: "100 Main St Ste 101" }, { key: "city", value: "Springfield" }, { key: "state", value: "WA" }, { key: "zip", value: "98000-0000" },
  { key: "ein", value: "00-0000000" }, { key: "bank_account_number", value: "000111222333" }, { key: "_import", value: "{}" }, { key: "nonsense", value: "x" },
];
const V = CP.profileValues(rows);
eq("profile: known keys only, plus the one-line combinations", [V.legal_name_dba, V.city_state_zip, V.full_address, "nonsense" in V, "_import" in V],
  ["Evergreen Elixirs US Ltd., DBA ACME", "Springfield, WA 98000-0000", "100 Main St Ste 101, Springfield, WA 98000-0000", false, false]);
eq("profile: account and routing numbers are the secrets", [...CP.SECRET_KEYS].sort(), ["bank_account_number", "bank_routing_number"]);
eq("profile: a secret shows masked", CP.maskValue("000111222333"), "•••• 2333");
eq("import: fills blanks only — never a value someone typed", CP.importPatch({ legal_name: "Typed by Joe", bank_name: "" }, { legal_name: "Evergreen Elixirs", bank_name: "U.S. Bank", bank_account_number: " 1234 5678 ", vendor_thing: "x" }),
  { bank_name: "U.S. Bank", bank_account_number: "1234 5678" });

const pdf = await PDFDocument.create();
const page = pdf.addPage([612, 792]);
const form = pdf.getForm();
let y = 740;
const box = (name, opts = {}) => { const f = form.createTextField(name); if (opts.max) f.setMaxLength(opts.max); if (opts.text) f.setText(opts.text); f.addToPage(page, { x: 200, y: (y -= 40), width: 300, height: 20 }); return f; };
box("Company Legal Name"); box("Federal Tax ID"); box("Bank Account Number"); box("Customer Signature"); box("Date Signed");
box("Prefilled Name", { text: "Written by hand" }); box("State", { max: 1 }); box("Office Use Only"); box("Trade Ref 1 Name");
const bytes = await pdf.save();

const loaded = await FF.loadForm(bytes);
eq("listFields: every box, its kind, page and whether it's filled", loaded.fields.map((f) => [f.name, f.kind, f.page, f.filled]).slice(0, 6),
  [["Company Legal Name", "text", 1, false], ["Federal Tax ID", "text", 1, false], ["Bank Account Number", "text", 1, false], ["Customer Signature", "text", 1, false], ["Date Signed", "text", 1, false], ["Prefilled Name", "text", 1, true]]);
eq("isForm: three or more text boxes", [FF.isForm(loaded.fields), FF.isForm(loaded.fields.slice(0, 2))], [true, false]);

const mapping = {
  "Company Legal Name": "legal_name_dba",
  "Federal Tax ID": "bank_account_number",
  "Bank Account Number": "bank_account_number",
  "Customer Signature": "signature",
  "Date Signed": "date",
  "Prefilled Name": "legal_name",
  "State": "state",
  "Office Use Only": "leave",
  "Trade Ref 1 Name": "ref1_name",
};
const plan = FF.planFill(loaded.fields, mapping, V);
eq("plan: only the profile's own values, into empty boxes", plan.fill, [
  { name: "Company Legal Name", key: "legal_name_dba", value: "Evergreen Elixirs US Ltd., DBA ACME" },
  { name: "Bank Account Number", key: "bank_account_number", value: "000111222333" },
]);
eq("plan: never an account number in a tax-ID box; signature and date left for Joe; office-use boxes left silently", plan.left.map((l) => [l.label, l.why]), [
  ["Federal Tax ID", "check this box"], ["Customer Signature", "signature"], ["Date Signed", "date"],
  ["State", "too long for the box"], ["Trade Ref 1 Name", "profile has no ref1_name"],
]);
eq("plan: a key the model invents is refused", FF.planFill(loaded.fields, { "Company Legal Name": "favourite_colour" }, V).fill, []);

const { bytes: out, written } = await FF.writeFill(loaded.pdf, plan.fill);
const back = (await PDFDocument.load(out)).getForm();
eq("write: the filled PDF reads back, the hand-written box untouched, still editable", [written, back.getTextField("Company Legal Name").getText(), back.getTextField("Prefilled Name").getText(), back.getTextField("Customer Signature").getText() || ""], [2, "Evergreen Elixirs US Ltd., DBA ACME", "Written by hand", ""]);

const src = readFileSync(new URL("../netlify/functions/_lib/form-fill.js", import.meta.url), "utf8");
const mapCall = src.slice(src.indexOf("async function mapFields"), src.indexOf("const EXTRACT_SYSTEM"));
eq("mapFields sends profile KEYS and labels — never the profile's values", [/profile_keys: CP\.FORM_KEYS\.map\(\(k\) => \(\{ key: k\.key, label: k\.label \}\)\)/.test(mapCall), /values|profile\[/.test(mapCall)], [true, false]);
const bg = readFileSync(new URL("../netlify/functions/forms-background.js", import.meta.url), "utf8");
eq("forms-background never sends mail or logs a bank number", [/drafts\.send|messages\.send/.test(bg), /console\.(log|error)\([^)]*(bank|profile|found)/.test(bg)], [false, false]);
eq("…and the import returns field names only", /return out;/.test(bg), true);

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
