#!/usr/bin/env node
import { readFileSync } from "node:fs";
import * as P from "../src/lib/pulse.js";
import { siteOf, atSite, shortPlace } from "../src/lib/inbound.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log(`✗ ${name}\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); }
  else console.log(`✓ ${name}`);
};

const NOW = new Date("2026-10-13T12:00:00").getTime();
const ago = (d) => new Date(NOW - d * 86400000).toISOString();
const th = (o) => ({ thread_id: o.id || "t", status: "open", whose_turn: "them", last_message_at: ago(0), open_asks: [], counterpart_name: "Blake Lee", ...o });

eq("ball: any thread on us → you", P.ballOf([th({ whose_turn: "them" }), th({ id: "u", whose_turn: "us", last_message_at: ago(2) })], NOW).kind, "you");
eq("ball: their turn, 3 days → still moving", P.ballOf([th({ last_message_at: ago(3) })], NOW).kind, "them");
eq("ball: their turn, 4 days → quiet (stalled)", P.ballOf([th({ last_message_at: ago(4) })], NOW).kind, "quiet");
const promisedBall = P.ballOf([th({ promised: [{ who: "hendra", what: "Confirm the ginger pails", by_date: "2026-10-16" }], last_message_at: ago(5) })], NOW);
eq("ball: our own dated promise → you, with what and when", [promisedBall.kind, promisedBall.promise], ["you", { what: "Confirm the ginger pails", by_date: "2026-10-16" }]);
eq("ball: their dated promise → them until that day", P.ballOf([th({ promised: [{ who: "Matt", what: "ship date", by_date: "2026-10-20" }], last_message_at: ago(5) })], NOW).kind, "them");
eq("ball: our undated promise doesn't take the ball", P.ballOf([th({ promised: [{ who: "us", what: "pay once invoiced", by_date: "" }] })], NOW).kind, "them");
eq("ball: nothing open → none", P.ballOf([th({ whose_turn: "none" }), th({ status: "done" })], NOW).kind, "none");

eq("invoice: a short first word takes the second ('NV Nutra / …')", P.invoiceOf({ id: "nv_nutra", name: "NV Nutra / Monterey Bay Herb Co." }, { vendor: "NV Nutra" }), true);
eq("invoice: by first word", P.invoiceOf({ id: "kalani", name: "Kalani" }, { vendor: "Kalani Global Limited" }), true);
eq("invoice: someone else's", P.invoiceOf({ id: "kalani", name: "Kalani" }, { vendor: "Native Development, Inc." }), false);

const base = { card: { id: "v", name: "Vendor Co", payment_terms: "Net 30", documents: [] }, codes: ["A"], prices: [{ product_code: "A", note: "REAL quote" }], po: null, mark: null, invoices: [], shipments: [], threads: [], timeline: null, isCopacker: false, now: NOW };
const row = (o) => P.supplierRow({ ...base, ...o, card: { ...base.card, ...(o.card || {}) } });
const ks = (r) => r.steps.map((s) => s.k).join("");

const noPo = row({ timeline: { daysToOrderBy: 1, orderBy: NOW + 86400000, lead: 30 } });
eq("no PO, order-by tomorrow → late, Send the PO, needs you", [ks(noPo)[2], noPo.next.text, noPo.next.tone, noPo.group], ["l", "Send the PO", "rose", "you"]);
const later = row({ timeline: { daysToOrderBy: 20, orderBy: NOW + 20 * 86400000, lead: 7 } });
eq("no PO, order-by in 20 days → not yet, nothing urgent", [ks(later)[2], later.group], ["t", "moving"]);

const overdue = row({ po: { po_number: "PO-1", status: "confirmed" }, invoices: [{ status: "pending", amount: 8080, currency: "USD", due_date: "2026-10-09", invoice_number: "INV-61" }] });
eq("overdue invoice → paid late, Pay it, needs you", [ks(overdue)[4], overdue.next.text, overdue.next.by, overdue.group], ["l", "Pay USD 8,080", "Overdue since Fri, Oct 9", "you"]);
const coRow = row({ codes: [], prices: [{ product_code: "CIP-BATCH", note: "Production time for batching (GS-1042)" }, { product_code: "TRAY-24", note: "ESTIMATE" }] });
eq("a vendor outside the recipe with real prices on file is quoted (Good Spring)", [ks(coRow)[0], coRow.steps[0].tip], ["d", "1 price on file"]);
eq("…an estimate alone is not", ks(row({ codes: [], prices: [{ product_code: "X", note: "ESTIMATE" }] }))[0], "t");
const overdueId = row({ po: { po_number: "PO-1", status: "confirmed" }, invoices: [{ id: "inv-61", status: "pending", amount: 8080, currency: "USD", due_date: "2026-10-09" }] });
eq("a pay move names its Finance invoice (Status's Mark paid…)", [overdueId.next.action, overdueId.next.invoice_id, overdue.next.invoice_id], ["pay", "inv-61", undefined]);
const dueToday = row({ po: { po_number: "PO-1", status: "confirmed" }, invoices: [{ status: "pending", amount: 844.01, currency: "USD", due_date: "2026-10-13" }] });
eq("invoice due today → Pay it today", [dueToday.next.text, dueToday.next.by, dueToday.group], ["Pay USD 844.01", "Due today", "you"]);

eq("an ESTIMATE price → quote in progress", ks(row({ prices: [{ product_code: "A", note: "ESTIMATE — awaiting quote" }] }))[0], "p");
eq("a code with a real price and an estimate tier → quoted", ks(row({ prices: [{ product_code: "A", note: "ESTIMATE at 100 kg" }, { product_code: "A", note: ": 4 kg" }] }))[0], "d");
eq("prepay terms → no account needed", ks(row({ card: { payment_terms: "Prepay — 100% before shipping" } }))[1], "n");
const gw = row({ card: { payment_terms: "Invoiced when shipped, due upon receipt; approved for up to $5,000. ACH/wire or credit card (+3% fee)" } });
eq("open account naming a card → account done, not prepay", [ks(gw)[1], gw.steps[4].tip], ["d", "Not invoiced yet"]);
const nwn = row({ po: { po_number: "PO-6", status: "confirmed" }, card: { payment_terms: "Net 30 on credit approval; prepay otherwise", documents: [{ type: "credit_application", status: "ready_to_sign" }] } });
eq("net 30 pending approval → prepay or sign the form", [ks(nwn)[1], nwn.steps[4].tip, nwn.next.text, nwn.group], ["p", "Prepay — no invoice yet", "Prepay the order, or sign and send the account form", "you"]);
eq("a price note's history isn't its status", ks(row({ prices: [{ product_code: "A", note: "Wendy quote: $36.60/gal. Previous: $7.13/kg drum-rate estimate." }] }))[0], "d");
const gwPromise = row({ po: { po_number: "PO-7", status: "confirmed" }, threads: [th({ promised: [{ who: "hendra", what: "Confirm the ginger pails", by_date: "2026-10-16" }] })] });
eq("our promise → next move is it, by its date, needs you", [gwPromise.next.text, gwPromise.next.by, gwPromise.next.rule, gwPromise.group], ["Confirm the ginger pails", "You said by Fri, Oct 16", "reply", "you"]);
eq("credit application ready to sign → in progress", ks(row({ card: { documents: [{ type: "credit_application", status: "ready_to_sign" }] } }))[1], "p");
const nwnForm = { card: { payment_terms: "Net 30 on credit approval; prepay otherwise.", documents: [{ type: "credit_application", status: "ready_to_sign" }] }, po: { po_number: "PO-1028", status: "confirmed" } };
eq("form to sign, prepay terms, unpaid → prepay or sign", row(nwnForm).next.rule, "sign_form");
eq("…paid already → the prepay is done, no 'prepay' move (NWN, 2026-10-21)", row({ ...nwnForm, invoices: [{ status: "paid", amount: 1294 }] }).next.rule !== "sign_form", true);
eq("terms TBD → account not yet", ks(row({ card: { payment_terms: "TBD" } }))[1], "t");

eq("PO sent, not confirmed", ks(row({ po: { po_number: "PO-2", status: "sent", order_date: "2026-10-07" } })).slice(2, 4), "dp");
eq("ordered without a PO (web checkout) → ordered and paid", ks(row({ mark: { kind: "ordered" } })).slice(2, 5), "ddd");
const nn = row({ mark: { kind: "not_needed" } });
eq("no PO needed → every later step not needed", ks(nn).slice(2), "nnnnn");
eq("the co-packer never ships or lands", ks(row({ isCopacker: true, po: { po_number: "PO-Q", status: "confirmed" } })).slice(5), "nn");
const SITE = siteOf({ shipto_name: "Good Spring Bev Co", shipto_address: "200 Industrial Way, Unit 100", shipto_city: "Lakeside", shipto_state: "FL", shipto_zip: "33000" });
const QUARTZ_TO = "Quartz Canning C/O TenPlus, 1 Example Way Drive, Riverton, CO 80000";
const GL_TO = "Good Spring Bev Co, Attn: TenPlus, 200 Industrial Way, Unit 100, Lakeside, FL 33000";
const transit = row({ site: SITE, po: { po_number: "PO-3", status: "confirmed" }, shipments: [{ status: "in_transit", carrier: "FedEx", eta: "2026-10-16", ship_to: GL_TO }] });
eq("in transit → shipped, landing in progress, to the site", [ks(transit).slice(5), transit.next.text, transit.next.by], ["dp", "In transit to Good Spring", "ETA Fri, Oct 16 (est.)"]);
const landed = row({ po: { po_number: "PO-4", status: "received" }, card: { documents: [{ type: "credit_application", status: "ready_to_sign" }] } });
eq("landed (with a form still to sign) → Landed", [ks(landed).slice(5), landed.group], ["dd", "landed"]);

eq("site: the Company profile's ship-to, short name", [SITE.short, SITE.zip], ["Good Spring", "33000"]);
eq("site: Quartz's dock is not the site", atSite(QUARTZ_TO, SITE), false);
eq("site: Good Spring's address is, however it's written", [atSite(GL_TO, SITE), atSite("200 Industrial Way #100 Lakeside FL 33000-1234", SITE), atSite("Good Spring, Lakeside", SITE)], [true, true, true]);
eq("site: the street number alone (another ZIP) is not", atSite("2011 Main St, Denver, CO 80202", SITE), false);
eq("site: a blank ship-to counts as the site (old rows)", [atSite("", SITE), atSite(null, SITE)], [true, true]);
eq("site: no site in the profile → every ship-to counts", atSite(QUARTZ_TO, null), true);
eq("place: Quartz's ship-to reads 'Quartz'", shortPlace(QUARTZ_TO), "Quartz");
const npNutra = { card: { id: "nv_nutra", name: "NV Nutra / Monterey Bay Herb Co.", payment_terms: "Prepay" }, codes: ["STEVIA-95"], site: SITE,
  po: { po_number: "PO-2026-1039", status: "confirmed" }, invoices: [{ status: "paid", amount: 1090 }],
  shipments: [{ id: "np1", vendor_id: "nv_nutra", status: "delivered", delivered_on: "2026-10-30", ship_to: QUARTZ_TO, created_at: "2026-10-19" }] };
const npAway = row(npNutra);
eq("delivered to Quartz ≠ landed: At Quartz · to move, Needs you", [ks(npAway).slice(5), npAway.steps[6].tip, npAway.next.rule, npAway.next.text, npAway.next.by, npAway.next.tone, npAway.group, npAway.facts.inbound],
  ["dp", "At Quartz · to move to Good Spring", "move", "Move it to Good Spring", "At Quartz since Fri, Oct 30", "amber", "you", "elsewhere"]);
eq("…the shipped step says where it went", npAway.steps[5].tip, "Delivered to Quartz Fri, Oct 30");
const xfer = (o) => ({ id: "x1", vendor_id: "quartz", status: "ordered", ship_to: GL_TO, notes: "Frozen pallet: Dörfler hibiscus, BulkNutrients L-theanine, NWN juice, Orchid monk fruit, NV Nutra stevia", items: [], created_at: "2026-11-03", ...o });
const npBooked = row({ ...npNutra, others: [xfer({ eta: "2026-11-12", eta_source: "vendor" })] });
eq("a booked transfer that names them → pickup booked, nothing for you", [npBooked.steps[6].tip, npBooked.next.text, npBooked.next.by, npBooked.group], ["Pickup from Quartz booked · ETA Thu, Nov 12", "Pickup from Quartz booked", "ETA Thu, Nov 12", "moving"]);
const npMoving = row({ ...npNutra, others: [xfer({ status: "in_transit", eta: "2026-11-12", eta_source: "carrier" })] });
eq("…moving → in transit from Quartz to the site", [npMoving.steps[6].tip, npMoving.next.text], ["In transit from Quartz · ETA Thu, Nov 12", "In transit to Good Spring"]);
const npHome = row({ ...npNutra, others: [xfer({ status: "delivered", delivered_on: "2026-11-12" })] });
eq("a delivered transfer makes it landed", [ks(npHome).slice(5), npHome.steps[6].tip, npHome.next.rule, npHome.group], ["dd", "Landed Thu, Nov 12 — moved from Quartz", "landed", "landed"]);
eq("…by a code on the transfer's items too", row({ ...npNutra, others: [xfer({ status: "delivered", notes: "Pallet", items: [{ code: "stevia-95", description: "Stevia" }] })] }).facts.inbound, "landed");
eq("…not a transfer that doesn't name them", row({ ...npNutra, others: [xfer({ status: "delivered", notes: "Dörfler hibiscus only" })] }).facts.inbound, "elsewhere");
eq("…not one from somewhere else than where it landed", row({ ...npNutra, others: [xfer({ vendor_id: "greenfield", status: "delivered" })] }).facts.inbound, "elsewhere");
eq("…not one that goes to the wrong place again", row({ ...npNutra, others: [xfer({ status: "delivered", ship_to: "Quartz Canning, 1 Example Way Drive, Riverton, CO 80000" })] }).facts.inbound, "elsewhere");
eq("a delivery with a blank ship-to is landed (no regression)", row({ ...npNutra, shipments: [{ ...npNutra.shipments[0], ship_to: null }] }).facts.inbound, "landed");
eq("a delivery to the site is landed", row({ ...npNutra, shipments: [{ ...npNutra.shipments[0], ship_to: GL_TO }] }).next.rule, "landed");
eq("received at Quartz (PO received) is still not landed", row({ ...npNutra, po: { po_number: "PO-D", status: "received" }, shipments: [{ ...npNutra.shipments[0], status: "received" }] }).facts.inbound, "elsewhere");
eq("the move rule and the panel name the site rule", [P.STEP_RULES.landed.includes("street number and ZIP"), P.GROUP_RULES.landed.includes("production site"), P.NEXT_RULES.findIndex((r) => r.key === "move") < P.NEXT_RULES.findIndex((r) => r.key === "in_transit")], [true, true, true]);

const quiet = row({ po: { po_number: "PO-5", status: "confirmed" }, threads: [th({ last_message_at: ago(6), counterpart_name: "Hall, Rita", open_asks: [{ by: "them", what: "ship date" }] })] });
eq("their turn, quiet 6 days → stalled, nudge by first name with the ask", [quiet.group, quiet.next.text, quiet.next.action], ["stalled", "Nudge Rita — ship date", "nudge"]);
const promised = row({ po: { po_number: "PO-9", status: "sent" }, threads: [th({ last_message_at: ago(6), open_asks: [{ by: "them", what: "open our account" }], promised: [{ who: "Bridgett", what: "confirm once the account is open", by_date: new Date(NOW + 10 * 86400000).toISOString().slice(0, 10) }] })] });
eq("their turn, quiet 6 days but they named a later date → waiting, not a nudge", [promised.ball.kind, promised.next.action === "nudge" && promised.group === "stalled"], ["them", false]);
const lapsed = row({ po: { po_number: "PO-9", status: "sent" }, threads: [th({ last_message_at: ago(12), promised: [{ who: "Bridgett", what: "confirm", by_date: new Date(NOW - 2 * 86400000).toISOString().slice(0, 10) }] })] });
eq("…and once that date has passed, it's quiet again", lapsed.ball.kind, "quiet");
const hist = row({ po: { po_number: "PO-8", status: "confirmed" }, threads: [th({ id: "old", status: "done", whose_turn: "us", last_message_at: ago(3) }), th({ id: "new", last_message_at: ago(1) }), th({ id: "junk", status: "noise" })] });
eq("a done conversation stays in the history (after the newer one) but never holds the ball", [hist.threads.map((t) => t.thread_id), hist.threads.map((t) => t.live), hist.ball.kind], [["new", "old"], [true, false], "them"]);
const superseded = row({ po: { po_number: "PO-8", status: "confirmed" }, threads: [th({ id: "older", whose_turn: "us", last_message_at: ago(8), open_asks: [{ by: "us", what: "quote 10 pails" }] }), th({ id: "newest", whose_turn: "them", last_message_at: ago(0), open_asks: [{ by: "them", what: "order confirmation" }] })] });
eq("only the newest conversation is live: an older one's asks don't make it your turn", [superseded.ball.kind, superseded.next.action, superseded.threads.map((t) => t.live)], ["them", "nudge", [true, false]]);
const held = row({ card: { flags: [{ id: 1, message: "On hold — pending the ginger juice decision" }] }, threads: [th({ last_message_at: ago(9) })] });
eq("an 'On hold' flag parks the vendor: no chasing, not needs-you", [held.next.text, held.next.by, held.group], ["On hold", "pending the ginger juice decision", "moving"]);
const yours = row({ po: { po_number: "PO-6", status: "confirmed" }, threads: [th({ whose_turn: "us", last_message_at: ago(2), open_asks: [{ by: "us", what: "send the resale certificate" }] })] });
eq("your turn → the ask that's yours, needs you", [yours.group, yours.next.text, yours.next.action], ["you", "send the resale certificate", "reply"]);
const noName = row({ po: { po_number: "PO-7", status: "confirmed" }, threads: [th({ counterpart_name: "samples greenfieldassociates.example" })] });
eq("a sender with no real name reads as the vendor", noName.next.text, "Waiting on Vendor");

const task = (o) => ({ id: "k", kind: "pay", what: "Pay proforma 840328", at: ago(1), due: null, amount: 7800, currency: "USD", ref: "840328", wire: true, gantt_id: "g", invoice_id: null, done_at: null, dismissed_at: null, ...o });
const asked = row({ po: { po_number: "PO-8", status: "confirmed" }, threads: [th({ tasks: [task()] })] });
eq("an email asks for payment, no invoice in Finance → Pay it, needs you", [asked.next.rule, asked.next.text, asked.group, asked.tasks.length], ["pay_asked", "Pay USD 7,800 — Pay proforma 840328", "you", 1]);
const withInv = row({ po: { po_number: "PO-8", status: "confirmed" }, invoices: [{ status: "pending", amount: 7800, currency: "USD", due_date: "2026-11-30" }], threads: [th({ tasks: [task({ invoice_id: "inv1" })] })] });
eq("…with its invoice in Finance, the invoice rules decide (no second Pay)", [withInv.next.rule !== "pay_asked", withInv.facts.invoices.length], [true, 1]);
const bank = row({ po: { po_number: "PO-9", status: "confirmed" }, invoices: [{ status: "pending", amount: 10, currency: "USD", due_date: "2026-10-09" }], threads: [th({ tasks: [task({ id: "b", kind: "bank_change", what: "New bank account for payments" })] })] });
eq("a changed bank account comes before any payment", [bank.next.rule, bank.next.tone, bank.group], ["bank_check", "rose", "you"]);
const sign = row({ po: { po_number: "PO-10", status: "confirmed" }, threads: [th({ tasks: [task({ id: "s", kind: "sign", what: "Sign the NDA", due: "2026-10-12" })] })] });
eq("another task (sign) → do it; past its date → rose", [sign.next.rule, sign.next.text, sign.next.tone], ["task", "Sign: Sign the NDA", "rose"]);
const twice = row({ po: { po_number: "PO-11", status: "confirmed" }, threads: [th({ id: "a1", last_message_at: ago(0), tasks: [task()] }), th({ id: "a2", last_message_at: ago(3), tasks: [task({ id: "k2" })] })] });
eq("the same Gantt task in two conversations is one task on the row", twice.tasks.map((t) => t.thread_id), ["a1"]);
const closedT = row({ po: { po_number: "PO-12", status: "confirmed" }, threads: [th({ tasks: [task({ done_at: ago(0) })] })] });
eq("a done task is not a next move", closedT.next.rule, "wait_them");

const pulse = P.run1Pulse({
  cards: { a: { id: "a", name: "Alpha", payment_terms: "Net 30", documents: [] }, b: { id: "b", name: "Beta", payment_terms: "Net 30", documents: [] }, quartz: { id: "quartz", name: "Quartz", payment_terms: "TBD", documents: [] } },
  runCodes: { a: ["A"], b: ["B"], quartz: [] },
  prices: [{ vendor_id: "a", product_code: "A", note: "quote" }, { vendor_id: "b", product_code: "B", note: "quote" }],
  pos: [{ vendor_id: "b", po_number: "PO-B", status: "confirmed", order_date: "2026-10-07", created_at: "2026-10-07" }],
  marks: [], invoices: [], shipments: [],
  threads: [th({ id: "x", vendor_id: "b", last_message_at: ago(5) }), th({ id: "y", vendor_id: null, pipeline: "run1", whose_turn: "us", subject: "PA letter" })],
  leads: [{ vendor_id: "a", lead_days: 45 }], target: "2026-11-20", now: NOW, copackerId: "quartz",
});
eq("pipeline: Alpha (45-day lead, no PO) needs you; Beta quiet → stalled", pulse.rows.map((r) => [r.id, r.group]), [["a", "you"], ["b", "stalled"], ["quartz", "moving"]]);

eq("suppliers: the co-packer from the setting is always on Run 1", Object.keys(P.run1Suppliers({ bom: [{ sku_id: "s", vendor_id: "quartz", cost_code: "KT9" }], mix: { s: 1 }, copackerId: "good_spring" }).runCodes).sort(), ["cansupply", "good_spring", "quartz"]);
eq("suppliers: no setting, no co-packer row (never a literal)", Object.keys(P.run1Suppliers({ bom: [], mix: {} }).runCodes), ["cansupply"]);
eq("the setting's key", P.COPACKER_SETTING, "copacker_vendor_id");
const moved = P.run1Pulse({
  cards: { good_spring: { id: "good_spring", name: "Good Spring Bev Co", payment_terms: "Net 30", documents: [] }, quartz: { id: "quartz", name: "Quartz Canning", payment_terms: "TBD", documents: [] } },
  runCodes: { good_spring: [], quartz: ["KT9"] }, prices: [{ vendor_id: "quartz", product_code: "KT9", note: "ESTIMATE" }],
  pos: [{ vendor_id: "quartz", po_number: "PO-2026-1042", status: "confirmed", order_date: "2026-10-07", created_at: "2026-10-07" }],
  marks: [], shipments: [],
  invoices: [{ vendor: "Good Spring Bev Co", status: "pending", amount: 6578.02, currency: "USD", due_date: "2026-11-30", invoice_number: "GS-1042" }],
  threads: [th({ id: "q", vendor_id: "quartz", whose_turn: "us", subject: "TenPlus materials at Quartz — sending them out" })],
  leads: [{ vendor_id: "quartz", lead_days: 14 }], target: "2026-11-20", now: NOW, copackerId: "good_spring", site: SITE,
});
const mv = Object.fromEntries(moved.rows.map((r) => [r.id, r]));
eq("co-packer from the setting: Good Spring's row is made-there, with GS-1042", [ks(mv.good_spring).slice(5), mv.good_spring.facts.invoices.map((i) => i.number), moved.copacker, moved.site], ["nn", ["GS-1042"], "good_spring", "Good Spring"]);
eq("…and Quartz is an ordinary supplier row (its open conversation is yours)", [ks(mv.quartz).slice(5), mv.quartz.next.rule, mv.quartz.group], ["tt", "reply", "you"]);
eq("pipeline: a linked non-supplier conversation is listed", pulse.linked.map((l) => [l.thread.thread_id, l.kind]), [["y", "you"]]);
eq("pipeline: counts and days left", [pulse.counts, pulse.daysLeft], [{ you: 1, stalled: 1, moving: 1, landed: 0, total: 3 }, 38]);
eq("off recipe: a sent PO to a vendor not in the recipe is listed", P.offRecipeVendors([{ vendor_id: "w", status: "sent" }, { vendor_id: "a", status: "sent" }, { vendor_id: "d", status: "draft" }, { vendor_id: "r", status: "received" }], { a: ["A"] }), ["w"]);
eq("off recipe: Purchasing's packaging is CanSupply", P.offRecipeVendors([{ vendor_id: "packaging", status: "sent" }], { cansupply: [] }), []);
const offP = P.run1Pulse({
  cards: { w: { id: "w", name: "WestWay", payment_terms: "Prepay", documents: [], offRecipe: true }, cansupply: { id: "cansupply", name: "CanSupply", documents: [] } },
  runCodes: { w: [], cansupply: [] }, prices: [],
  pos: [{ vendor_id: "w", po_number: "PO-W", status: "sent", order_date: "2026-10-07", created_at: "2026-10-07" },
    { vendor_id: "packaging", po_number: "PO-C", status: "confirmed", order_date: "2026-10-07", created_at: "2026-10-07" },
    { vendor_id: "packaging", po_number: "PO-C2", status: "draft", created_at: "2026-10-12" }],
  marks: [], invoices: [], shipments: [], threads: [], leads: [], target: "2026-11-20", now: NOW,
});
const byId = Object.fromEntries(offP.rows.map((r) => [r.id, r]));
eq("off recipe: next move is keep or cancel, and it's yours", [byId.w.next.rule, byId.w.next.text, byId.w.group], ["off_recipe", "Keep or cancel PO-W", "you"]);
eq("cans: Purchasing's packaging PO counts for CanSupply, the placed one beats a newer draft", byId.cansupply.facts.po.number, "PO-C");
const inbox = (threads, extra = {}) => P.run1Pulse({
  cards: { a: { id: "a", name: "Alpha", payment_terms: "Net 30", documents: [] }, b: { id: "b", name: "Beta", payment_terms: "Net 30", documents: [] } },
  runCodes: { a: ["A"], b: ["B"] }, prices: [], pos: [], marks: [], shipments: [],
  invoices: [{ vendor: "Beta", vendor_id: "b", status: "pending", amount: 900, currency: "USD", due_date: "2026-10-09" }],
  threads, leads: [{ vendor_id: "a", lead_days: 45 }, { vendor_id: "b", lead_days: 45 }], target: "2026-11-20", now: NOW, inboxOnly: true, ...extra,
});
const dylan = inbox([th({ id: "m", vendor_id: "b", whose_turn: "them", last_message_at: ago(1) })]);
eq("someone else's Status: only suppliers in their own mail", dylan.rows.map((r) => r.id), ["b"]);
eq("…next move from their email, not the overdue invoice or the missing PO", [dylan.rows[0].next.rule, dylan.rows[0].group], ["wait_them", "moving"]);
eq("…nothing 'to pay this week', scope says inbox", [dylan.toPay, dylan.scope, pulse.scope], [[], "inbox", "all"]);
eq("…no conversations → no rows", inbox([]).rows.length, 0);
const dylanAsked = inbox([th({ id: "m", vendor_id: "b", whose_turn: "us", tasks: [task()] })]);
eq("…a pay ask in their own email still needs them", [dylanAsked.rows[0].next.rule, dylanAsked.rows[0].group], ["pay_asked", "you"]);
eq("every 'from your email' rule exists, and the catch-all is one", P.NEXT_RULES.filter((r) => r.mail).map((r) => r.key), ["bank_check", "pay_no_invoice", "pay_asked", "task", "reply", "nudge", "wait_them", "nothing"]);
eq("both scopes are explained", [P.SCOPE_RULES.all.length > 10, P.SCOPE_RULES.inbox.length > 10], [true, true]);
eq("brief lines", P.briefLines(pulse)[0], "RUN 1 PULSE: 1 need you · 1 stalled · 1 moving · 0 landed");
eq("nudge text names the ask and signs off as Hendra", P.nudgeText(quiet), "Hi Rita,\n\nJust checking in on ship date — could you let us know where this stands?\n\nThanks,\nHendra");
eq("nudge text never says 'need'", /\bneed/i.test(P.nudgeText(quiet)), false);

const keys = P.NEXT_RULES.map((r) => r.key);
eq("next-move rules: unique keys, each with words, a test and a result", [new Set(keys).size === keys.length, P.NEXT_RULES.every((r) => r.rule && typeof r.when === "function" && typeof r.make === "function")], [true, true]);
eq("next-move rules: the last one always applies", P.NEXT_RULES[P.NEXT_RULES.length - 1].when({}), true);
eq("every row says which rule set its next move", [...pulse.rows, noPo, overdue, quiet, yours, landed, asked, bank, sign].every((r) => keys.includes(r.next.rule)), true);
eq("…and 'needs you' follows that rule's owner", [...pulse.rows, noPo, overdue, quiet, yours, later, asked, bank, sign, withInv].every((r) => r.next.mine === P.NEXT_RULES.find((x) => x.key === r.next.rule).yours), true);
eq("every step has its explanation", P.RUN1_STEPS.every((s) => (P.STEP_RULES[s.key] || "").length > 20), true);
eq("the explanations carry the live thresholds", [P.NEXT_RULES.find((r) => r.key === "nudge").rule.includes(`${P.QUIET_DAYS} days`), P.GROUP_RULES.stalled.includes(String(P.QUIET_DAYS)), P.STEP_RULES.quote.includes(P.ESTIMATE_WORDS[0])], [true, true, true]);
eq("every group has its rule", P.GROUPS.every((g) => P.GROUP_RULES[g.key]), true);
const mailFn = readFileSync(new URL("../netlify/functions/mail.js", import.meta.url), "utf8");
const statusActions = [...mailFn.slice(mailFn.indexOf('case "status":'), mailFn.indexOf('case "sync":')).matchAll(/case "([a-z_]+)":/g)].map((m) => m[1]).filter((a) => a !== "status");
eq("Status can change exactly what the panel says (mail.js actions = WRITES)", statusActions.sort(), P.WRITES.map((w) => w.action).sort());

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
