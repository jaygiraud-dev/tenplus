import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { pickFormRecords, pickDriveForms, accountOpen, withinCaps, formsNote, mimeFor, MAX_FILE_BYTES } = require("../netlify/functions/_lib/vendor-forms.js");

let fails = 0;
const ok = (cond, msg) => { if (cond) console.log("  ✓", msg); else { fails++; console.log("  ✗", msg); } };

const docs = [
  { id: "vd", supplier_id: "victoria_dale", type: "credit_application", status: "ready_to_sign", title: "Victoria Dale Credit Application", file: "VD Credit Application - TenPlus.pdf", storage_path: "victoria_dale/vd.pdf", drive_file_id: "OLD_SIGNED" },
  { id: "vdspec", supplier_id: "victoria_dale", type: "product_spec", status: "on_file", title: "Lime spec", storage_path: "victoria_dale/spec.pdf" },
  { id: "nwn", supplier_id: "northwind_naturals", type: "credit_application", status: "not_started", title: "NWN Credit Application", file: "New Customer Credit Application 5.2025.pdf" },
  { id: "fin", supplier_id: "fintons", type: "credit_application", status: "in_progress", title: "Fintons credit app", storage_path: "fintons/x.pdf" },
  { id: "doh", supplier_id: "dorfler", type: "credit_application", status: "ready_to_sign", title: "Dörfler Customer Account Set-up Form", file: "Doerfler New Customer Set-Up - TenPlus.pdf", storage_path: "dorfler/f.pdf" },
  { id: "gw", supplier_id: "greenfield", type: "other", status: "submitted", title: "Greenfield Customer/Supplier Registration", file: "GAI registration - TenPlus.pdf", drive_file_id: "GWREG" },
  { id: "open", supplier_id: "saffron", type: "credit_application", status: "approved", title: "Saffron credit app", storage_path: "s/x.pdf" },
  { id: "nofile", supplier_id: "cansupply", type: "credit_application", status: "ready_to_sign", title: "CanSupply credit app" },
];

console.log("card records");
ok(pickFormRecords(docs, "victoria_dale").map((r) => r.id).join() === "vd", "a ready-to-sign credit app is attached; a spec sheet is not");
ok(pickFormRecords(docs, "northwind_naturals").length === 0, "a not-started (blank) form is not attached");
ok(pickFormRecords(docs, "fintons").length === 0, "an in-progress form is not attached");
ok(pickFormRecords(docs, "dorfler")[0]?.storage_path === "dorfler/f.pdf", "Dörfler's set-up form is attached from the bucket");
ok(pickFormRecords(docs, "greenfield")[0]?.drive_file_id === "GWREG", "a registration form typed 'other' is recognised by its title, from Drive");
ok(pickFormRecords(docs, "cansupply").length === 0, "a form record with no file is skipped");
ok(accountOpen(docs, "saffron") && !accountOpen(docs, "victoria_dale"), "an approved form means the account is open");

console.log("Drive folder");
const files = [
  { id: "OLD_SIGNED", name: "Credit Application_TenPlus.pdf", mimeType: "application/pdf" },
  { id: "BLANK", name: "New Customer Credit Application 5.2025.pdf", mimeType: "application/pdf" },
  { id: "FILLED", name: "NWN New Customer Credit Application - TenPlus - 2026-10-01.pdf", mimeType: "application/pdf" },
  { id: "SPEC", name: "213601 Customer Specification - TenPlus.pdf", mimeType: "application/pdf" },
  { id: "FOLDER", name: "Credit Application TenPlus", mimeType: "application/vnd.google-apps.folder" },
  { id: "GDOC", name: "Credit application TenPlus notes", mimeType: "application/vnd.google-apps.document" },
];
const vdRecs = pickFormRecords(docs, "victoria_dale");
ok(pickDriveForms(files, vdRecs, docs.filter((d) => d.supplier_id === "victoria_dale")).every((f) => f.drive_file_id !== "OLD_SIGNED"), "the earlier Drive copy a card record supersedes is not attached twice");
const picked = pickDriveForms(files, [], []).map((f) => f.drive_file_id);
ok(picked.includes("FILLED"), "a filled form with our name on it, only in Drive, is attached");
ok(!picked.includes("BLANK"), "the vendor's blank form is never sent back");
ok(!picked.includes("SPEC") && !picked.includes("FOLDER") && !picked.includes("GDOC"), "specs, folders and Google-native docs are not attached");
ok(pickDriveForms([{ id: "X", name: "VD Credit Application - TenPlus.pdf", mimeType: "application/pdf" }], vdRecs).length === 0, "same file name as a card record → not attached twice");

console.log("size caps and wording");
const big = { title: "big", bytes: Buffer.alloc(MAX_FILE_BYTES + 1) };
const a = { title: "a", bytes: Buffer.alloc(6 * 1048576) }, b = { title: "b", bytes: Buffer.alloc(6 * 1048576) }, c = { title: "c", bytes: Buffer.alloc(6 * 1048576) };
const caps = withinCaps([big, a, b, c]);
ok(caps.keep.map((x) => x.title).join() === "a,b" && caps.skipped.length === 2, "an oversize file and the one that would pass the email limit are skipped, with reasons");
ok(/Also attached .*Dörfler Customer Account Set-up Form\. Please use it/.test(formsNote([{ title: "Dörfler Customer Account Set-up Form" }])), "the email says what is attached");
ok(formsNote([]) === "", "no forms, no sentence");
ok(mimeFor("x.xlsx").includes("spreadsheetml") && mimeFor("x.PDF") === "application/pdf", "mime from the extension");

console.log(fails ? `\n${fails} failing` : "\nall passing");
process.exit(fails ? 1 : 0);
