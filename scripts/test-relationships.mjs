#!/usr/bin/env node
import { createRequire } from "node:module";
import * as R from "../src/lib/relationships.js";
import { applyTaskOps } from "../src/lib/ganttPatch.js";
const require = createRequire(import.meta.url);
const { vendorAddressBook, retiredAddressBook, matchSupplier } = require("../netlify/functions/_lib/vendor-mail.js");

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log(`✗ ${name}\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); }
  else console.log(`✓ ${name}`);
};

const westway = { id: "jungwald", name: "WestWay", website: "westway.example", contact: { email: "NDavis@westway.example", order_email: "jlowe@westway.example" } };
const quartz = { id: "quartz", name: "Quartz Canning", contact: { email: "scott@quartzcanning.example" } };
const skus = [
  { id: "pear-green-tea", name: "Pear HYDRATION", stage: "production" },
  { id: "rnd-1", name: "Mango UPBEAT", stage: "rnd" },
];

const world = {
  card: westway, skus,
  bom: [{ sku_id: "rnd-1", vendor_id: "jungwald", ingredient: "Citric acid", cost_code: "201-069-1" }],
  pos: [
    { id: "a", po_number: "PO-2026-1037", status: "sent", vendor_id: "jungwald" },
    { id: "b", po_number: "PO-2026-1001", status: "received", vendor_id: "jungwald" },
    { id: "c", po_number: "PO-2026-1002", status: "cancelled", vendor_id: "jungwald" },
    { id: "d", po_number: "PO-2026-1040", status: "sent", vendor_id: "quartz" },
  ],
  threads: [
    { account: "hendra", thread_id: "t1", subject: "PO-2026-1037", vendor_id: null, counterpart_email: "jlowe@westway.example", counterpart_domain: "westway.example", status: "open",
      tasks: [{ id: "k1", kind: "pay", what: "Pay WestWay proforma", gantt_id: "mail_hendra_t1_k1" }, { id: "k2", kind: "send", what: "old", done_at: "2026-10-01" }] },
    { account: "hendra", thread_id: "t2", subject: "old order", vendor_id: "jungwald", status: "done", tasks: [] },
    { account: "hendra", thread_id: "t3", subject: "Quartz", vendor_id: "quartz", status: "open", tasks: [] },
    { account: "hendra", thread_id: "t4", subject: "someone at gmail", vendor_id: null, counterpart_email: "x@gmail.com", counterpart_domain: "gmail.com", status: "open", tasks: [] },
  ],
  gantt: [
    { id: "mail_hendra_t1_k1", name: "Pay WestWay — proforma", s: "todo", src: "mail", mail: { account: "hendra", thread_id: "t1", task_id: "k1" } },
    { id: "g2", name: "Decide WestWay vs Quartz citric", s: "todo" },
    { id: "g3", name: "Confirm cans", s: "todo", vendor: "CanSupply" },
    { id: "g4", name: "WestWay sample", s: "done" },
    { id: "g5", name: "Call Nico", s: "todo", vendor: "WestWay" },
  ],
};
const plan = R.planVendorRetire(world);
eq("no production BOM line → not blocked; R&D line noted", [plan.blockers, plan.rnd.map((b) => b.sku)], [[], ["Mango UPBEAT"]]);
eq("only open POs are cancelled (draft/sent/confirmed), only theirs", plan.pos.map((p) => p.po_number), ["PO-2026-1037"]);
eq("open conversations found by tag OR by their address when untagged", plan.threads.map((t) => t.thread_id), ["t1"]);
eq("only open task tags are dismissed", plan.tasks.map((t) => t.task_id), ["k1"]);
eq("Mail's Gantt task removed; hand-made ones naming the vendor closed", [plan.gantt.remove.map((g) => g.id), plan.gantt.close.map((g) => g.id)], [["mail_hendra_t1_k1"], ["g2", "g5"]]);

const blocked = R.planVendorRetire({ ...world, bom: [...world.bom, { sku_id: "pear-green-tea", vendor_id: "jungwald", ingredient: "Citric acid", cost_code: "201-069-1" }] });
eq("a production SKU still buying from it blocks", blocked.blockers.map((b) => `${b.ingredient} in ${b.sku}`), ["Citric acid in Pear HYDRATION"]);
eq("blocked lines say what to move", R.planLines(blocked)[0], "Can't retire WestWay yet — the recipe still buys from it:");
eq("plan lines in plain words", R.planLines(plan).slice(0, 2), ["WestWay: will be marked Ruled out on its vendor card.", "POs to cancel: PO-2026-1037 (sent)"]);
eq("done lines in the past tense", R.planLines(plan, { done: true })[1], "POs cancelled: PO-2026-1037 (sent)");

eq("packaging POs belong to the CanSupply card", R.poVendorIds("cansupply"), ["cansupply", "packaging"]);
eq("isRetired: inactive, the string 'true', or ruled out", [R.isRetired({ inactive: true }), R.isRetired({ inactive: "true" }), R.isRetired({ sourcing: "ruled_out" }), R.isRetired({ sourcing: "primary" })], [true, true, true, false]);
eq("card addresses: emails + company domains, never gmail", R.cardAddresses({ ...westway, contact: { ...westway.contact, alt: "nico@gmail.com" } }).domains, ["westway.example"]);

const cards = [westway, quartz, { id: "greenfield", name: "Greenfield Associates (Nate)" }];
eq("find by name, id, email or domain", [R.findCards(cards, "westway"), R.findCards(cards, "jungwald"), R.findCards(cards, "jlowe@westway.example"), R.findCards(cards, "westway.example"), R.findCards(cards, "greenfield associates")].map((h) => h.map((c) => c.id)), [["jungwald"], ["jungwald"], ["jungwald"], ["jungwald"], ["greenfield"]]);

const notes = "Product: citric\nStatus: PO out\n\n2026-10-09 · Judith: one bag";
eq("a lifecycle line goes first", R.withCardNote(notes, "Retired 2026-10-16 — x (Hendra)").split("\n")[0], "Retired 2026-10-16 — x (Hendra)");
eq("a settled note goes first in the history", R.withCardNote(notes, "2026-10-16 · Hendra: citric from Quartz", { atTop: false }).split("\n\n")[1].split("\n")[0], "2026-10-16 · Hendra: citric from Quartz");

const doc = JSON.stringify({ v: 2, tasks: [{ id: "g2", name: "Decide WestWay", s: "todo", n: "old note" }, { id: "g9", name: "x", s: "todo" }] });
const after = JSON.parse(applyTaskOps(doc, { close: [{ id: "g2", line: "Closed 2026-10-16 — WestWay retired" }] })).tasks;
eq("close = done + a note saying why; others untouched", [after[0].s, after[0].n, after[1].s], ["done", "old note\nClosed 2026-10-16 — WestWay retired", "todo"]);

const sup = [{ ...westway, inactive: true, sourcing: "ruled_out" }, quartz, { id: "jbl2", name: "Shared", website: "quartzcanning.example", inactive: true }];
const retired = retiredAddressBook(sup), active = vendorAddressBook(sup);
eq("a retired vendor's mail matches the retired book, not the active one", [matchSupplier("Judith <jlowe@westway.example>", retired)?.id, matchSupplier("jlowe@westway.example", active)], ["jungwald", null]);
eq("a domain an active card uses stays the active card's", [matchSupplier("a@quartzcanning.example", retired), matchSupplier("a@quartzcanning.example", active)?.id], [null, "quartz"]);

const ib = R.relationshipBook({
  investors: {
    prospects: [{ id: "p1", event_id: "e1", email: "Blake@contact.example" }, { id: "p2", event_id: "e2", email: "wen@fund.example" }, { id: "p3", event_id: null, email: "cold@x.com" }],
    events: [{ id: "e1", stage: "contacted", counterparty: "Blake Tanner", parent_id: "r" }, { id: "e2", stage: "passed", counterparty: "Wei Lin", parent_id: "r" }],
    touches: [{ prospect_id: "p2", gmail_thread_id: "th-wei" }],
  },
  retailers: {
    accounts: [{ id: "a1", name: "Guard Market", email: "buyer@guardmarket.test", stage: "passed" }, { id: "a2", name: "Both Co", email: "wen@fund.example", stage: "lead" }],
    sends: [{ account_id: "a1", gmail_thread_id: "th-gm" }],
  },
});
const pick = (w) => w && `${w.kind}:${w.name}`;
eq("investor by email, any case; by the agent's thread", [pick(R.relationshipFor(ib, "x", "blake@contact.example")), pick(R.relationshipFor(ib, "th-wei", null))], ["investor:Blake Tanner", "investor:Wei Lin"]);
eq("retailer by outreach thread or email", [pick(R.relationshipFor(ib, "th-gm", null)), pick(R.relationshipFor(ib, "x", "BUYER@guardmarket.test"))], ["retailer:Guard Market", "retailer:Guard Market"]);
eq("one person both investor and retailer → the investor", pick(R.relationshipFor(ib, "x", "wen@fund.example")), "investor:Wei Lin");
eq("a prospect not in a round is no one", R.relationshipFor(ib, "x", "cold@x.com"), null);
eq("lost: Passed / Dropped investors, Passed retailers", [R.investorLost({ stage: "dropped" }), R.investorLost({ stage: "docs" }), R.retailerLost({ stage: "passed" }), [...ib.lost].sort()], [true, false, true, ["investor:e2", "retailer:a1"]]);
eq("a closed-out conversation is known by its tag", [R.isLostThread(ib, { relationship_kind: "retailer", relationship_id: "a1" }), R.isLostThread(ib, { relationship_kind: "retailer", relationship_id: "a2" }), R.isLostThread(ib, {})], [true, false, false]);

const cb = R.relationshipBook({
  creators: [{ id: 11, name: "Mia", email: "mia@creator.test", status: "Dropped" }, { id: 12, name: "Leo", email: "", status: "Active" }],
  press: [{ id: 21, contact: "Sam", outlet: "Bev Daily", email: "Sam <sam@bevdaily.test>", status: "Pitched" }],
  events: [{ id: "ev1", name: "Lux NYE", contact_email: "org@lux.test", status: "cancelled" }],
});
eq("creator / press / event by email; press named with the outlet", [pick(R.relationshipFor(cb, "x", "mia@creator.test")), pick(R.relationshipFor(cb, "x", "sam@bevdaily.test")), pick(R.relationshipFor(cb, "x", "org@lux.test"))], ["creator:Mia", "press:Sam (Bev Daily)", "event:Lux NYE"]);
eq("Dropped / Declined / cancelled are lost; others aren't", [...cb.lost].sort(), ["creator:11", "event:ev1"]);
eq("no email → never matched", R.relationshipFor(cb, "x", ""), null);

const { reconcileRow } = await import("../src/lib/mailTasks.js");
const rr = reconcileRow(
  { thread_id: "t9", tasks: [{ id: "k9", kind: "send", what: "Send deck", gantt_id: "mail_hendra_t9_k9", dismissed_at: "2026-10-16", done_via: "relationship" }] },
  { gantt: [{ id: "mail_hendra_t9_k9", s: "todo", src: "mail", mail: { account: "hendra", thread_id: "t9", task_id: "k9" } }], invoices: [], pos: [], marks: [], card: null },
  { account: "hendra", newId: () => "x" });
eq("relationship-closed tag → its Mail Gantt task is removed", rr.ops.remove, ["mail_hendra_t9_k9"]);

if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
console.log("\nall passed");
