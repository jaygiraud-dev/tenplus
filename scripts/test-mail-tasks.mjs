#!/usr/bin/env node
import { readFileSync } from "node:fs";
import * as T from "../src/lib/mailTasks.js";
import { applyTaskOps } from "../src/lib/ganttPatch.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log(`✗ ${name}\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); }
  else console.log(`✓ ${name}`);
};

const NOW = new Date("2026-10-13T20:30:00Z").getTime();
const iso = (d) => new Date(NOW + d * 86400000).toISOString();
const ids = () => { let n = 0; return () => `t${n++}`; };

const melissa = "Please remit payment by wire.\nBank: US Bank\nAccount Number: 1111 2222 3333\nRouting (ABA): 999000999\nSWIFT: USBKUS44IMT\nProforma 840328 attached.";
const banned = T.bankNumbers(melissa);
eq("bank numbers: the account and routing numbers after their words", banned, ["111122223333", "999000999"]);
eq("bank numbers: an invoice number after 'account … invoice' is not one", T.bankNumbers("Our account manager will send invoice 77712345 tomorrow"), []);
eq("redact: the found numbers, spaced or not", T.redact("Wire to 1111 2222 3333, ABA 999000999, ref 840328", banned), "Wire to •••, ABA •••, ref 840328");
eq("redact: any IBAN and any 9+ digit run, even unseen", T.redact("IBAN GB29 NWBK 6016 1331 9268 19 or acct 004412345678"), "IBAN ••• or acct •••");
eq("redact: dates, PO and invoice numbers stay", T.redact("PO-2026-1030 · invoice 840328 · due 2026-10-20"), "PO-2026-1030 · invoice 840328 · due 2026-10-20");

const parsed = T.parseTasks([
  { kind: "pay", what: "Pay proforma 840328 before shipping — acct 1111 2222 3333", due: "2026-10-20", amount: 7800, currency: "usd", ref: "840328", wire_in_email: true },
  { kind: "pay", what: "Pay the proforma", due: "", amount: 0, currency: "", ref: "840328", wire_in_email: false },
  { kind: "sign", what: "Sign the credit application", due: "", amount: 0, currency: "", ref: "", wire_in_email: false },
  { kind: "dance", what: "nope" },
  { kind: "send", what: "", due: "", amount: 0, currency: "", ref: "", wire_in_email: false },
], banned);
eq("parse: known kinds only, one per kind+ref, no bank numbers, clean fields", parsed, [
  { kind: "pay", what: "Pay proforma 840328 before shipping — acct •••", due: "2026-10-20", amount: 7800, currency: "USD", ref: "840328", wire: true },
  { kind: "sign", what: "Sign the credit application", due: null, amount: null, currency: null, ref: null, wire: false },
]);
eq("parse: at most MAX_TASKS (2)", T.parseTasks(T.KIND_KEYS.map((k) => ({ kind: k, what: `do ${k}` }))).length, T.MAX_TASKS);

const pay = { kind: "pay", what: "Pay proforma 840328", due: null, amount: 7800, currency: "USD", ref: "840328", wire: true };
const first = T.mergeTasks([], [pay], { now: NOW, makeId: ids() });
eq("merge: a new task gets an id and no links yet", [first.length, first[0].id, first[0].gantt_id, T.isOpen(first[0])], [1, "t0", null, true]);
const linked = first.map((t) => ({ ...t, gantt_id: "g1" }));
const again = T.mergeTasks(linked, [{ ...pay, ref: null, what: "Pay the proforma (wire details in email)" }], { now: NOW + 1000, makeId: ids() });
eq("merge: the next read without the number is the same task — same id, same Gantt task", [again.length, again[0].id, again[0].gantt_id, again[0].ref, again[0].what], [1, "t0", "g1", "840328", "Pay the proforma (wire details in email)"]);
const settled = T.mergeTasks(linked, [], { now: NOW + 2000 });
eq("merge: left out by the next read → settled by the email", [T.isOpen(settled[0]), settled[0].done_via], [false, "email"]);
const doneT = [{ ...linked[0], done_at: iso(0), done_via: "mail" }];
eq("merge: a done task isn't raised again by carry-over", T.mergeTasks(doneT, [pay], { now: NOW + 3000, theyWroteAt: iso(-1) }).filter(T.isOpen).length, 0);
eq("merge: …but a newer email from them asking again raises it", T.mergeTasks(doneT, [pay], { now: NOW + 3000, theyWroteAt: iso(1), makeId: () => "t9" }).filter(T.isOpen).map((t) => t.id), ["t9"]);
const dismissed = [{ ...linked[0], dismissed_at: iso(0) }];
eq("merge: ✕ (not a task) is final, even when asked again", T.mergeTasks(dismissed, [pay], { now: NOW + 3000, theyWroteAt: iso(1) }).filter(T.isOpen).length, 0);
eq("merge: two invoices with different numbers are two tasks", T.mergeTasks(first, [pay, { ...pay, ref: "840329", amount: 1200 }], { now: NOW, makeId: () => "t5" }).filter(T.isOpen).length, 2);

const card = { id: "victoria_dale", name: "Victoria Dale", documents: [{ type: "credit_application", status: "ready_to_sign" }] };
const row = { thread_id: "th1", subject: "RE: PO-2026-1030 — Victoria Dale 840328 proforma", counterpart_name: "Melissa Fields", counterpart_email: "mfields@victoriadale.example", vendor_id: "victoria_dale", vendor_name: "Victoria Dale", last_message_at: iso(0) };
const open1 = [{ ...first[0], at: iso(0) }];
const newId = (r, t) => `mail_hendra_${r.thread_id}_${t.id}`;

const existing = { id: "g-old", name: "Pay Victoria Dale deposit", vendor: "Victoria Dale", s: "todo" };
const w1 = { gantt: [existing, { id: "g-x", name: "Pay Kalani", s: "todo" }], invoices: [], pos: [], marks: [], card };
const r1 = T.reconcileRow({ ...row, tasks: open1 }, w1, { account: "hendra", now: NOW, newId });
eq("reconcile: an open Gantt task already paying this vendor is linked, nothing added", [r1.tasks[0].gantt_id, r1.ops.add.length], ["g-old", 0]);

const w2 = { gantt: [{ id: "g-x", name: "Pay Kalani", s: "todo" }], invoices: [], pos: [], marks: [], card };
const r2 = T.reconcileRow({ ...row, tasks: open1 }, w2, { account: "hendra", now: NOW, newId });
const added = r2.ops.add[0];
eq("reconcile: none there → one backlog Gantt task, linked by its id", [r2.ops.add.length, r2.tasks[0].gantt_id, added.id, added.backlog, added.ws, added.vendor, added.o, added.src], [1, "mail_hendra_th1_t0", "mail_hendra_th1_t0", true, "finance", "Victoria Dale", "hendra", "mail"]);
eq("reconcile: the Gantt task says where the wire details are, never the numbers", [/Wire details are in the email/.test(added.n), /\d{9}/.test(added.n + added.name)], [true, false]);
const twin = T.reconcileRow({ ...row, thread_id: "th2", tasks: [{ ...open1[0], id: "u0" }] }, { ...w2, gantt: [...w2.gantt, added] }, { account: "hendra", now: NOW, newId });
eq("reconcile: the same task in a second conversation links to the same Gantt task", [twin.tasks[0].gantt_id, twin.ops.add.length], ["mail_hendra_th1_t0", 0]);
eq("show: …and shows once, on the newest conversation", [...T.hiddenDupes([{ ...row, tasks: r2.tasks }, { ...row, thread_id: "th2", last_message_at: iso(-2), tasks: twin.tasks }])], ["th2:u0"]);

const inv = { id: "inv1", vendor: "Victoria Dale", type: "invoice", status: "pending", amount: 7800, currency: "USD", invoice_number: "840328" };
const r3 = T.reconcileRow({ ...row, tasks: r2.tasks }, { ...w2, gantt: [...w2.gantt, added], invoices: [inv] }, { account: "hendra", now: NOW, newId });
eq("reconcile: a pay task finds its invoice in Finance by number", r3.tasks[0].invoice_id, "inv1");
eq("one bill, one to-do: the backlog task Mail made is taken off once its invoice is in Finance", [r3.ops.remove, r3.tasks[0].gantt_id, r3.ops.add.length], [["mail_hendra_th1_t0"], null, 0]);
const r3b = T.reconcileRow({ ...row, tasks: r3.tasks }, { ...w2, invoices: [inv] }, { account: "hendra", now: NOW, newId });
eq("…and none is made again on the next pass", [r3b.ops.add.length, r3b.tasks[0].gantt_id, T.isOpen(r3b.tasks[0])], [0, null, true]);
const fresh = T.reconcileRow({ ...row, tasks: open1 }, { ...w2, invoices: [inv] }, { account: "hendra", now: NOW, newId });
eq("…a new pay tag for a bill already in Finance gets no Gantt task", [fresh.ops.add.length, fresh.tasks[0].invoice_id, fresh.tasks[0].gantt_id], [0, "inv1", null]);
const r4 = T.reconcileRow({ ...row, tasks: r3.tasks }, { ...w2, invoices: [{ ...inv, status: "paid", paid_date: "2026-10-14" }] }, { account: "hendra", now: NOW, newId });
const sapCard = { id: "saffron", name: "Saffron Flavors & Fragrances", documents: [] };
const sapInv = { id: "sap1", vendor: "Saffron Flavors & Fragrances", type: "invoice", status: "pending", amount: 4284.97, invoice_number: "SO0010938", notes: "PO-2026-1031 · 7 flavors + LTL freight" };
const sapTask = { kind: "pay", ref: "PO-2026-1031", what: "Pay PO-2026-1031 so it reaches Saffron by Oct 23", amount: 0 };
eq("pay tag naming our PO → the invoice whose notes name that PO", T.invoiceFor(sapTask, sapCard, [sapInv, { ...sapInv, id: "sap0", notes: "PO-2026-1020", invoice_number: "SO0010000" }])?.id, "sap1");
eq("…else the vendor's only pending invoice", T.invoiceFor(sapTask, sapCard, [{ ...sapInv, notes: null }])?.id, "sap1");
eq("…but a ref that is the vendor's own number still has to match it", T.invoiceFor({ ...sapTask, ref: "SO0099999" }, sapCard, [sapInv]), null);
eq("cleared elsewhere: the invoice marked paid in Finance → done here", [T.isOpen(r4.tasks[0]), r4.tasks[0].done_via, r4.ops.done], [false, "invoice", []]);
const hand = [{ ...first[0], at: iso(0), gantt_id: "g-old" }];
const r4h = T.reconcileRow({ ...row, tasks: hand }, { ...w1, invoices: [inv] }, { account: "hendra", now: NOW, newId });
eq("…a Gantt task someone made by hand is never taken off", [r4h.ops.remove, r4h.tasks[0].gantt_id], [[], "g-old"]);
const r4p = T.reconcileRow({ ...row, tasks: r4h.tasks }, { ...w1, invoices: [{ ...inv, status: "paid" }] }, { account: "hendra", now: NOW, newId });
eq("…and is ticked when the invoice is marked paid", r4p.ops.done, ["g-old"]);
const r5 = T.reconcileRow({ ...row, tasks: r2.tasks }, { ...w2, gantt: [...w2.gantt, { ...added, s: "done" }] }, { account: "hendra", now: NOW, newId });
eq("cleared elsewhere: ticked on the Gantt / This Week → done here", [T.isOpen(r5.tasks[0]), r5.tasks[0].done_via, r5.ops.done.length], [false, "gantt", 0]);
const r6 = T.reconcileRow({ ...row, tasks: r5.tasks }, { ...w2, gantt: [...w2.gantt, added] }, { account: "hendra", now: NOW, newId });
eq("…unticked there → open here again", T.isOpen(r6.tasks[0]), true);
const r7 = T.reconcileRow({ ...row, tasks: r2.tasks }, w2, { account: "hendra", now: NOW, newId });
eq("cleared elsewhere: its Gantt task deleted → gone here", [T.isOpen(r7.tasks[0]), !!r7.tasks[0].dismissed_at, r7.ops.add.length], [false, true, 0]);
const viaMail = [{ ...r2.tasks[0], done_at: iso(0), done_via: "mail" }];
eq("cleared here (✓): stays done while the Gantt task is ticked", T.isOpen(T.reconcileRow({ ...row, tasks: viaMail }, { ...w2, gantt: [{ ...added, s: "done" }] }, { account: "hendra", now: NOW, newId }).tasks[0]), false);

const poTask = [{ id: "p0", kind: "po", what: "Send the PO", at: iso(-2), gantt_id: "gp", done_at: null, dismissed_at: null }];
const rp = T.reconcileRow({ ...row, tasks: poTask }, { gantt: [{ id: "gp", name: "Send PO", s: "todo" }], invoices: [], pos: [{ vendor_id: "victoria_dale", po_number: "PO-2026-1031", status: "sent", order_date: iso(0).slice(0, 10) }], marks: [], card }, { account: "hendra", now: NOW, newId });
eq("cleared elsewhere: a PO sent in Purchasing closes a PO task and ticks its Gantt task", [rp.tasks[0].done_by, rp.ops.done], ["PO-2026-1031 sent", ["gp"]]);
const signTask = [{ id: "s0", kind: "sign", what: "Sign the credit application", at: iso(-2), gantt_id: "gs", done_at: null, dismissed_at: null }];
const rs = T.reconcileRow({ ...row, tasks: signTask }, { gantt: [{ id: "gs", name: "Sign", s: "todo" }], invoices: [], pos: [], marks: [], card: { ...card, documents: [{ type: "credit_application", status: "submitted" }] } }, { account: "hendra", now: NOW, newId });
eq("cleared elsewhere: the credit application submitted on the vendor card closes a sign task", rs.tasks[0].done_via, "doc");
const emailed = [{ ...r2.tasks[0], done_at: iso(0), done_via: "email" }];
eq("an email that settled a task ticks its Gantt task", T.reconcileRow({ ...row, tasks: emailed }, { ...w2, gantt: [...w2.gantt, added] }, { account: "hendra", now: NOW, newId }).ops.done, ["mail_hendra_th1_t0"]);
const reworded = [{ ...r2.tasks[0], what: "Pay proforma 840328 — full bag, $250 minimum" }];
const rr = T.reconcileRow({ ...row, tasks: reworded }, { ...w2, gantt: [...w2.gantt, added] }, { account: "hendra", now: NOW, newId });
eq("reworded by a newer email → the Gantt task Mail made is renamed", [rr.ops.rename.length, /250 minimum/.test(rr.ops.rename[0]?.name || ""), rr.ops.rename[0]?.mail.name === rr.ops.rename[0]?.name], [1, true, true]);
eq("…not when its name was edited by hand", T.reconcileRow({ ...row, tasks: reworded }, { ...w2, gantt: [...w2.gantt, { ...added, name: "Hendra's own words" }] }, { account: "hendra", now: NOW, newId }).ops.rename.length, 0);
eq("…and an unchanged task is left alone", T.reconcileRow({ ...row, tasks: r2.tasks }, { ...w2, gantt: [...w2.gantt, added] }, { account: "hendra", now: NOW, newId }).ops.rename.length, 0);
eq("applyTaskOps renames by id", JSON.parse(applyTaskOps(JSON.stringify({ tasks: [{ id: "a", name: "old", s: "todo" }] }), { rename: [{ id: "a", name: "new", n: "note" }] })).tasks[0], { id: "a", name: "new", s: "todo", n: "note" });
const vdTask = { id: "v", kind: "pay", what: "Victoria Dale proforma 840328 (PO-2026-1030) to release production", ref: "840328", done_at: null, dismissed_at: null };
const vdRow = { tasks: [vdTask], open_asks: [{ by: "us", what: "Pay Victoria Dale proforma 840328 so PO-2026-1030 releases to production" }, { by: "us", what: "Confirm the ship-to address" }, { by: "them", what: "Send the payment confirmation" }] };
eq("a 'You owe' ask the task tag already says is not shown twice; others stay", T.shownAsks(vdRow).map((a) => a.what), ["Confirm the ship-to address", "Send the payment confirmation"]);
eq("…and shows again once the task is closed", T.shownAsks({ ...vdRow, tasks: [{ ...vdTask, done_at: "x" }] }).length, 3);
const echoAsks = [
  { by: "them", what: "Confirm latest acceptable pickup day next week for both reefer loads" },
  { by: "them", what: "Start line of credit application (1-2 business days)" },
  { by: "them", what: "Dispatch both reefer loads to Good Spring, Lakeside, and call the carrier" },
];
const echoTasks = [
  { id: "e1", kind: "send", what: "Choose card payment method for Echo reefer loads (email Rebekah)" },
  { id: "e2", kind: "schedule", what: "Give latest acceptable pickup day next week for both reefer loads" },
  { id: "e3", kind: "ship", what: "Call carrier and dispatch both reefer loads to Good Spring", gantt_id: "gx" },
  { id: "e4", kind: "sign", what: "Start line of credit application (1-2 business days)" },
];
const echoRow = { thread_id: "echo", open_asks: echoAsks, tasks: echoTasks };
eq("theirs, not yours: only the task that's really Hendra's is shown", T.shownTasks(echoRow).map((t) => t.id), ["e1"]);
eq("…a money task is never dropped as theirs", T.theirs({ kind: "pay", what: "Pay invoice 4411 for both reefer loads" }, [{ by: "them", what: "Send invoice 4411 for both reefer loads" }]), false);
eq("…a thin task (under three words) is never judged", T.theirs({ kind: "sign", what: "Sign application" }, [{ by: "them", what: "Sign application" }]), false);
eq("…an ask WE owe never makes a task theirs", T.theirs(echoTasks[1], [{ by: "us", what: echoAsks[0].what }]), false);
const echoGantt = { id: "gx", src: "mail", s: "todo", name: "x", mail: { task_id: "e3" } };
const er = T.reconcileRow(echoRow, { gantt: [echoGantt], invoices: [], pos: [], marks: [], card: null }, { account: "hendra", now: NOW, newId: (r, t) => `g_${t.id}` });
eq("…reconcile closes theirs and takes Mail's Gantt task for it off", [er.tasks.filter((t) => t.done_via === "theirs").map((t) => t.id), er.ops.remove], [["e2", "e3", "e4"], ["gx"]]);
eq("a stranger's email address never loose-matches a Gantt task", T.ganttMatch({ kind: "send", what: "x" }, { counterpart_email: "samples@greenfield.example" }, [{ id: "g", name: "Send samples to greenfield com", s: "todo" }], null), null);

const doc = JSON.stringify({ v: 2, tasks: [{ id: "a", name: "A", s: "todo" }, { id: "b", name: "B", s: "todo" }], notes: "kept" });
const after = JSON.parse(applyTaskOps(doc, { add: [{ id: "c", name: "C", s: "todo" }, { id: "a", name: "dup" }], done: ["b", "zz"], remove: ["a"] }));
eq("gantt ops: add (never a twin id), tick, remove — the rest of the document kept", [after.tasks.map((t) => `${t.id}:${t.s}`), after.notes], [["b:done", "c:todo"], "kept"]);
eq("gantt ops: nothing to change → no write", applyTaskOps(doc, { done: ["zz"] }), null);

eq("form note: filled with what's left, or why not", [
  T.formNote({ form: { status: "filled", left: ["Signature", "Date"] } }).text, T.formNote({ form: { status: "filled", left: [] } }).text,
  T.formNote({ form: { status: "flat" } }).tone, T.formNote({ form: { status: "no_pdf" } }), T.formNote({ form: { status: "error", error: "boom" } }).tone, T.formNote({}),
], ["Form filled · 2 left for you", "Form filled · ready to sign", "amber", null, "rose", null]);
eq("the rules say what the form filler does and never does", T.TASK_RULES.find((r) => r.key === "forms")?.rule.includes("never a signature or date"), true);

eq("every kind has words, a colour for both themes and a Gantt match", T.TASK_KINDS.every((k) => k.label && k.icon && k.catches && k.clears && k.ws && k.match instanceof RegExp && k.hue.light.bg && k.hue.dark.fg), true);
eq("the summariser's schema lists exactly these kinds", /enum: T\.KIND_KEYS/.test(readFileSync(new URL("../netlify/functions/_lib/mail-crm.js", import.meta.url), "utf8")), true);
eq("the rules say tasks are Gantt tasks, both ways, and keep no bank numbers", ["gantt", "bill", "two_way", "bank", "dismiss"].every((k) => T.TASK_RULES.some((r) => r.key === k)), true);
eq("brief lines", T.taskLines([{ ...row, tasks: r2.tasks }]), ["MAIL TASKS: 1 open (Mail › Board tags; each is a Gantt task)", "  - PAY · Victoria Dale · Pay proforma 840328 · USD 7,800 · wire details in email · invoice not in Finance yet"]);

const pt = (x) => ({ id: "x", kind: "pay", at: iso(0), done_at: null, dismissed_at: null, ...x });
eq("invoice first: in Finance", T.invoiceState(pt({ what: "Wire USD 8,080 for INV-0061", ref: "INV-0061", invoice_id: "i1" })), "in_finance");
eq("invoice first: a card payment by phone needs none (Dexter)", T.invoiceState(pt({ what: "Pay quote 00003176 USD 165 + 3% card fee by credit card (call Finance)", ref: "00003176" })), "card");
eq("invoice first: a proforma named but not entered", T.invoiceState(pt({ what: "Pay proforma 2026TX91014 to hold next-week shipment", ref: "2026TX91014" })), "not_entered");
eq("invoice first: asked to pay, no invoice → missing", T.invoiceState(pt({ what: "Prepay 100% of order by wire (wire details in the email)" })), "missing");
eq("invoice first: a PO number is not an invoice", T.invoiceState(pt({ what: "Pay the invoice for the order", ref: "PO-2026-1031" })), "missing");
eq("invoice first: the tag says so", T.chipDetail(pt({ what: "Prepay 100% of order by wire", wire: true })), "wire details in email · no invoice yet");
eq("invoice first: not a pay tag → nothing", T.invoiceState({ kind: "sign", what: "Sign it" }), null);
eq("invoice first: the request", T.invoiceAskText({ ref: "PO-2026-1031" }, "Dylan Young"), "Hi Dylan,\n\nThanks for sending this over. Could you send us the invoice for PO-2026-1031, so we can make payment?\n\nThanks,\nHendra");
eq("invoice first: never the word need", /\bneed/i.test(T.invoiceAskText({}, "")), false);
eq("the rules list it", T.TASK_RULES.some((r) => r.key === "invoice_first"), true);

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
