#!/usr/bin/env node
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { renderPoPdf, winAnsi } = require("../netlify/functions/_lib/po-pdf.js");
const { findSupplier, recipientFor, composeEmail } = require("../netlify/functions/_lib/po-email.js");
const { shipToFrom, loadShipTo } = require("../netlify/functions/_lib/ship-to.js");

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};

eq("≈ becomes ~ (Quartz's MOQ note, PO-2026-1025)",
  winAnsi("rate tiers start at 500 gal/SKU (≈5,334 cans)"), "rate tiers start at 500 gal/SKU (~5,334 cans)");
eq("Latin-1 and the Windows-1252 extras pass through untouched",
  winAnsi("Dörfler — 45 kg · “Bag in Box” … €"), "Dörfler — 45 kg · “Bag in Box” … €");
eq("arrows and comparisons get an ASCII spelling", winAnsi("kg → lb, ≤ 25, ≥ 1, ≠ 0"), "kg -> lb, <= 25, >= 1, != 0");
eq("accented letters outside Latin-1 lose the accent", winAnsi("Ștefan Łukasz"), "Stefan Łukasz".replace("Ł", "?"));
eq("a tab is a space, not a crash", winAnsi("\t Kim.baker@fintons.example"), "  Kim.baker@fintons.example");
eq("what has no spelling is a visible ?", winAnsi("Kava 🌿"), "Kava ?");
eq("null is empty, not \"null\"", winAnsi(null), "");

const quartzPo = { po_number: "PO-TEST-1", vendor_name: "Quartz Canning (co-pack)", vendor_id: "quartz", subtotal: 6000, notes: "≈ two batches" };
const quartzLines = [{
  vendor_id: "quartz", code: "CO-PACK", description: "Canning & fill (tolling, per-SKU gallon tier)", qty: 10000, unit: "can",
  unit_price: 0.55, line_total: 5500, vendor_note: "Vendor MOQ: One batch per SKU; rate tiers start at 500 gal/SKU (≈5,334 cans).",
}];
const pdf = await renderPoPdf(quartzPo, quartzLines).catch((e) => e);
eq("a vendor note with ≈ no longer fails the PDF", pdf instanceof Error ? "threw: " + pdf.message : "rendered", "rendered");
eq("a mixed-vendor PO is still refused", await renderPoPdf({ po_number: "X", vendor_id: "a" }, [{ vendor_id: "a" }, { vendor_id: "b" }]).then(() => "rendered", () => "refused"), "refused");

const suppliers = [
  { id: "cansupply", name: "CanSupply", contact: { name: "Nate Cole", email: "nate.cole@cansupply.example", order_email: "nate.cole@cansupply.example" } },
  { id: "kalani", name: "Kalani", contact: { name: "Blake", email: "blake@contact.example" } },
  { id: "fintons", name: "Fintons", contact: { name: "Kim Baker", email: "\t Kim.baker@fintons.example" } },
  { id: "bulk_nutrients", name: "BulkNutrients", contact: { name: "", email: "" } },
  { id: "northwind_naturals", name: "Northwind Naturals (NWN)", contact: { name: "Grace Walker", email: "customer@northwind.example" } },
];
eq("the packaging PO goes to CanSupply (PO-2026-1024 matched nothing)",
  findSupplier(suppliers, { vendor_id: "packaging", vendor_name: "Can & packaging" })?.id, "cansupply");
eq("a planner key that is a supplier id matches directly", findSupplier(suppliers, { vendor_id: "kalani", vendor_name: "Kalani" })?.id, "kalani");
eq("a name prefix still matches", findSupplier(suppliers, { vendor_id: "nwn", vendor_name: "Northwind Naturals" })?.id, "northwind_naturals");
eq("an unknown vendor is null, not a wrong supplier", findSupplier(suppliers, { vendor_id: "carver", vendor_name: "Carver" }), null);
eq("no order email → the main contact's email", recipientFor(suppliers[1]), "blake@contact.example");
eq("an order email wins over the contact's", recipientFor(suppliers[0]), "nate.cole@cansupply.example");
eq("a pasted tab in front of the address is trimmed", recipientFor(suppliers[2]), "Kim.baker@fintons.example");
eq("no email at all is empty — the screen says so, nothing is invented", recipientFor(suppliers[3]), "");
eq("composeEmail addresses the main contact when there is no order desk",
  composeEmail({ po_number: "PO-T", vendor_name: "Kalani", subtotal: 1 }, [], suppliers[1]).to, "blake@contact.example");
{
  const { body } = composeEmail({ po_number: "PO-T", vendor_name: "Kalani", subtotal: 1 }, [], suppliers[1]);
  eq("the covering note says Evergreen Elixirs US Ltd., never ACME Beverage Co.",
    [body.includes("attached from Evergreen Elixirs US Ltd."), /ACME Beverage/i.test(body)], [true, false]);
}

{
  const gl = shipToFrom(null);
  eq("no profile → Good Spring, Lakeside", [gl.name, gl.lines, gl.cityState],
    ["Good Spring Bev Co", ["Attn: House of Acme", "200 Industrial Way, Unit 100", "Lakeside, FL 33000"], "Lakeside, FL"]);
  eq("Good Spring's dock rules print: BOL, appointments, liftgate",
    [gl.notes.length, gl.notes.some((n) => /bill of lading/.test(n)), gl.notes.some((n) => /Mitch@goodspring\.example/.test(n)), gl.notes.some((n) => /liftgate/i.test(n))], [3, true, true, true]);
  const moved = shipToFrom({ shipto_name: "Elsewhere Canning", shipto_address: "1 Main St", shipto_city: "Austin", shipto_state: "TX", shipto_zip: "78701", shipto_attn: "", shipto_notes: "" });
  eq("a profile ship-to is used as it stands — a cleared Attn or notes stays cleared",
    [moved.name, moved.lines, moved.notes, moved.cityState], ["Elsewhere Canning", ["1 Main St", "Austin, TX 78701"], [], "Austin, TX"]);
  eq("a profile without a name + street falls back to the default", shipToFrom({ shipto_city: "Nowhere" }).name, "Good Spring Bev Co");
  const fake = (rows, error = null) => ({ from: () => ({ select: () => ({ in: async () => ({ data: rows, error }) }) }) });
  eq("loadShipTo reads the profile rows", (await loadShipTo(fake([{ key: "shipto_name", value: "X Co" }, { key: "shipto_address", value: "2 Elm" }]))).name, "X Co");
  eq("loadShipTo falls back when the profile can't be read", (await loadShipTo(fake(null, { message: "rls" }))).name, "Good Spring Bev Co");

  const { body } = composeEmail({ po_number: "PO-T", vendor_name: "Fintons", subtotal: 1 }, [], suppliers[2], gl);
  eq("the covering email ships to Lakeside and asks freight to Lakeside, never Riverton",
    [body.includes("  Good Spring Bev Co\n  Attn: House of Acme\n  200 Industrial Way, Unit 100\n  Lakeside, FL 33000"), body.includes("quote freight to Lakeside, FL"), /Riverton|Skyway|Quartz/.test(body), /liftgate/i.test(body)],
    [true, true, false, true]);
  eq("the covering email never says need", /\bneed/i.test(body), false);
  const glPdf = await renderPoPdf({ po_number: "PO-T2", vendor_id: "fintons", vendor_name: "Fintons", subtotal: 1 }, [{ vendor_id: "fintons", code: "STD-738", description: "Green tea extract", qty: 25, unit: "kg", unit_price: 1, line_total: 25 }], gl).catch((e) => e);
  eq("the PDF renders with Good Spring's ship-to and delivery instructions", glPdf instanceof Error ? "threw: " + glPdf.message : "rendered", "rendered");
  const many = Array.from({ length: 40 }, (_, i) => ({ vendor_id: "fintons", code: "C" + i, description: "Line " + i, qty: 1, unit: "kg", unit_price: 1, line_total: 1 }));
  const long = await renderPoPdf({ po_number: "PO-T3", vendor_id: "fintons", vendor_name: "Fintons", subtotal: 40, notes: "n" }, many, gl).catch((e) => e);
  eq("a long PO still renders its footer", long instanceof Error ? "threw: " + long.message : "rendered", "rendered");
}

console.log(fails ? "\n" + fails + " FAILURES" : "\nall passed");
process.exit(fails ? 1 : 0);
