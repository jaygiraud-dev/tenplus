import assert from "node:assert/strict";
import { parseNotes, addSubtaskLine, groupOf, dueLabel, buildTaskList, filterTasks, groupTasks, counts, isMine, setSubtaskAssignee, nextAssignee, newGanttTask, payTaskInvoice, isOpenBill, DAY } from "../src/lib/taskList.js";
import { toggleCheck } from "../src/lib/ganttPatch.js";

const now = new Date(2026, 9, 14, 10, 0).getTime();
const day = (n) => now + n * DAY;
const iso = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

const n = "From Mail · “Invoice”\n□ wire it @hendra\n☑ confirm bank\n\n□ tell Blake @dylan";
const p = parseNotes(n);
assert.deepEqual(p.notes, ["From Mail · “Invoice”"]);
assert.deepEqual(p.subtasks, [
  { idx: 0, text: "wire it", done: false, assignee: "hendra", due: null },
  { idx: 1, text: "confirm bank", done: true, assignee: null, due: null },
  { idx: 2, text: "tell Blake", done: false, assignee: "dylan", due: null },
]);
assert.equal(parseNotes(toggleCheck(n, 2)).subtasks[2].done, true, "toggleCheck and parseNotes count the same lines");
assert.deepEqual(parseNotes("").subtasks, []);
assert.equal(addSubtaskLine("", "first"), "□ first");
assert.equal(addSubtaskLine("note\n", "next", "hendra"), "note\n□ next @hendra");

assert.equal(groupOf(null, now), "nodate");
assert.equal(groupOf(day(-1), now), "overdue");
assert.equal(groupOf(now - 9 * 3600000, now), "today", "earlier today is today, not overdue");
assert.equal(groupOf(day(3), now), "week");
assert.equal(groupOf(day(7), now), "week");
assert.equal(groupOf(day(9), now), "later");
assert.equal(dueLabel(day(-3), now), "3d overdue");
assert.equal(dueLabel(now + 3600000, now), "Today");
assert.equal(dueLabel(day(1), now), "Tomorrow");
assert.equal(dueLabel(null, now), "");

const gantt = [
  { id: "g1", name: "Wire Kalani INV-0061", ws: "finance", s: "todo", o: "hendra", start: day(-10), end: day(-5), crit: true, n: "□ confirm amount\n☑ get invoice" },
  { id: "g2", name: "Book Metro Logistics intake", ws: "product", s: "in_progress", o: "dylan", start: day(-1), end: day(2), n: "□ send SKU list @hendra\n□ pallet count" },
  { id: "g3", name: "Done thing", s: "done", o: "hendra", start: day(-3), end: day(-2) },
  { id: "g4", name: "Pay Victoria Dale — proforma 840328", ws: "finance", s: "todo", o: "hendra", backlog: true, start: null, end: null, n: "From Mail · “Proforma”", src: "mail", mail: { thread_id: "t7", task_id: "k9" }, vendor: "Victoria Dale" },
  { id: "g5", name: "Dylan's own thing", s: "blocked", o: "dylan", start: day(1), end: day(20) },
];
const board = [
  { thread_id: "t7", last_message_at: new Date(day(-1)).toISOString(), vendor_name: "Victoria Dale", tasks: [
    { id: "k9", kind: "pay", what: "Pay proforma 840328", gantt_id: "g4", at: new Date(day(-1)).toISOString() },
    { id: "k8", kind: "sign", what: "Old", gantt_id: "g4", done_at: "x" },
  ] },
  { thread_id: "t8", counterpart_name: "Tulsi", last_said: "Tulsi: please confirm the ACH", tasks: [
    { id: "n1", kind: "send", what: "Confirm the ACH to Tulsi", gantt_id: null, due: iso(day(1)) },
    { id: "n2", kind: "send", what: "Dismissed", gantt_id: null, dismissed_at: "x" },
  ] },
];
const content = [
  { id: "c1", title: "Cut waiting", owner: "dylan", versions: [{ label: "v1" }], updated_at: iso(day(0)) },
  { id: "c2", title: "Posted already", owner: "dylan", schedule: { tiktok: { status: "posted", url: "u" } }, publish_date: iso(day(-1)) },
  { id: "c3", title: "Undated idea", owner: "dylan" },
  { id: "c4", title: "Plan to approve", owner: "dylan", plan: { shots: [{ text: "x" }] } },
];
const invoices = [
  { id: "i1", vendor: "NV Nutra", amount: 844.01, currency: "USD", due_date: iso(day(-1)), status: "pending", invoice_number: "73029" },
  { id: "i2", vendor: "Far future", amount: 10, due_date: iso(day(40)), status: "pending" },
  { id: "i3", vendor: "Paid", amount: 10, due_date: iso(day(1)), status: "paid" },
];
const supply = { plan: day(0), dueNow: [{ supplierId: "cansupply", supplier: "CanSupply", latestOrderBy: day(0) }, { supplierId: "greenfield", supplier: "Greenfield", latestOrderBy: day(1) }] };
const reviews = [{ id: 5, title: "Review the can reveal", target_user: "hendra", read_at: null }];

const items = buildTaskList({ gantt, board, content, invoices, supply, reviews, now });
const keys = items.map((i) => i.key);
assert.deepEqual(keys.sort(), ["content:needs-you", "gantt:g1", "gantt:g2", "gantt:g4", "gantt:g5", "mail:t8:n1", "pay:i1", "review:5", "supply:due"].sort());

const g1 = items.find((i) => i.key === "gantt:g1");
assert.equal(g1.group, "overdue");
assert.equal(g1.source, "gantt");
assert.deepEqual(g1.subtasks.map((s) => [s.idx, s.done]), [[0, false], [1, true]]);

const g4 = items.find((i) => i.key === "gantt:g4");
assert.equal(g4.source, "email", "a Gantt task Mail made is an email task");
assert.equal(g4.group, "nodate", "backlog has no date");
assert.equal(g4.threadId, "t7");
assert.equal(g4.tag.kind, "pay", "it carries its open email tag, not the done one");

const n1 = items.find((i) => i.key === "mail:t8:n1");
assert.equal(n1.group, "week");
assert.deepEqual(n1.ref, { kind: "mail", threadId: "t8", taskId: "n1" });

const cn = items.find((i) => i.key === "content:needs-you");
assert.equal(cn.title, "2 posts need you", "one line, not a task per post");
assert.deepEqual([cn.ref, cn.subtasks, cn.group], [{ kind: "content" }, [], "today"]);
assert.equal(items.filter((i) => i.source === "content").length, 1);
assert.equal(buildTaskList({ content: [content[2]], now }).length, 0, "nothing needs her, no line");
assert.equal(items.find((i) => i.key === "pay:i1").title, "Pay NV Nutra — USD 844");
const sup = items.find((i) => i.key === "supply:due");
assert.deepEqual(sup.subtasks.map((s) => [s.id, s.text, s.vendor]), [["cansupply", "CanSupply", true], ["greenfield", "Greenfield", true]]);
assert.equal(sup.group, "today");

assert.equal(isMine(items.find((i) => i.key === "gantt:g2"), "hendra"), true, "Dylan's task with a subtask @hendra is mine too");
assert.equal(isMine(items.find((i) => i.key === "gantt:g5"), "hendra"), false);
assert.equal(isMine(items.find((i) => i.key === "pay:i1"), "hendra"), true, "both");
const mine = filterTasks(items, { me: "hendra", who: "me" });
assert.equal(mine.some((i) => i.key === "gantt:g5"), false);
assert.equal(filterTasks(items, { me: "hendra", who: "all" }).length, items.length);
assert.deepEqual(filterTasks(items, { who: "all", source: "email" }).map((i) => i.key).sort(), ["gantt:g4", "mail:t8:n1"]);
assert.deepEqual(filterTasks(items, { who: "all", source: "pay" }).map((i) => i.key).sort(), ["gantt:g4", "pay:i1"], "Pay includes email pay tags");

const groups = groupTasks(filterTasks(items, { who: "all" }));
assert.deepEqual(groups.map((g) => g.key), ["overdue", "today", "week", "later", "nodate"]);
assert.deepEqual(groups[0].items.map((i) => i.key), ["gantt:g1", "pay:i1"]);
assert.deepEqual(counts(mine), { overdue: 2, today: 2, week: 2, email: 2, all: mine.length });


assert.equal(setSubtaskAssignee("x\n□ a @hendra\n☑ b", 0, "dylan"), "x\n□ a @dylan\n☑ b");
assert.equal(setSubtaskAssignee("x\n□ a @hendra\n☑ b", 1, "hendra"), "x\n□ a @hendra\n☑ b @hendra");
assert.equal(setSubtaskAssignee("□ a @hendra", 0, null), "□ a");
assert.deepEqual([nextAssignee(null), nextAssignee("hendra"), nextAssignee("dylan")], ["hendra", "dylan", null]);
const b = newGanttTask({ id: "n1", name: " Call Sully ", subtasks: ["pallets", ""], now });
assert.deepEqual([b.name, b.backlog, b.start, b.end, b.n, b.s, b.o, b.ws], ["Call Sully", true, null, null, "□ pallets", "todo", "hendra", "product"]);
const d = newGanttTask({ id: "n2", name: "Wire", due: iso(day(2)), owner: "dylan", ws: "finance", now });
assert.equal(d.backlog, false);
assert.equal(d.end, new Date(iso(day(2)) + "T00:00:00").getTime(), "end = local midnight of the day, like the desktop editor");
assert.ok(d.start < d.end && d.start <= now);
const listed = buildTaskList({ gantt: [d], now });
assert.equal(listed[0].group, "week");
assert.equal(newGanttTask({ id: "x", name: "y", ws: "gtm" }).ws, "product", "an unknown workstream falls back");

const kavInv = { id: "i-kav", vendor: "Kalani Global Limited", type: "invoice", status: "pending", amount: 8080, invoice_number: "INV-0061", due_date: iso(day(-7)) };
const npInv = { id: "i-np", vendor: "NV Nutra", type: "invoice", status: "pending", amount: 844.01, invoice_number: "73029", due_date: iso(day(-1)) };
assert.equal(payTaskInvoice({ name: "Wire Kalani INV-0061 — USD 8,080 (kava emulsion)" }, [kavInv])?.id, "i-kav", "by invoice number");
assert.equal(payTaskInvoice({ name: "Pay Kalani $8,080" }, [kavInv])?.id, "i-kav", "by vendor + amount");
assert.equal(payTaskInvoice({ name: "Pay NV Nutra invoice 73029 — USD 844.01 (stevia)" }, [kavInv, npInv])?.id, "i-np");
assert.equal(payTaskInvoice({ name: "Pay Kalani deposit $2,000" }, [kavInv]), null, "same vendor, another amount — another bill");
assert.equal(payTaskInvoice({ name: "Ask Kalani about INV-0061" }, [kavInv]), null, "not a payment");
assert.equal(payTaskInvoice({ name: "Pay Dexter Labs" }, [kavInv, npInv]), null);
const bills = buildTaskList({
  gantt: [
    { id: "g-kav", name: "Wire Kalani INV-0061 — USD 8,080", s: "todo", start: day(-3), end: day(-2) },
    { id: "g-dexter", name: "Pay Dexter Labs", s: "todo", start: day(-1), end: day(0) },
  ],
  board: [{ thread_id: "th-k", tasks: [{ id: "m1", kind: "pay", what: "Pay INV-0061", invoice_id: "i-kav", gantt_id: null }] }],
  invoices: [kavInv], now,
});
assert.deepEqual(bills.map((x) => x.key).sort(), ["gantt:g-dexter", "pay:i-kav"], "the Kalani bill shows once, as its invoice; Dexter (no invoice in Finance) stays a task");

assert.equal(isOpenBill({ status: "pending" }), true, "a pending invoice is a bill to pay");
assert.equal(isOpenBill({ status: "matched", matched_transaction_id: "t1" }), false, "matched to a bank line = paid");
assert.equal(isOpenBill({ status: "pending", matched_transaction_id: "t1" }), false, "linked to a bank line = paid, whatever its status says");
assert.equal(isOpenBill({ status: "paid" }) || isOpenBill({ status: "ignored" }) || isOpenBill(null), false, "paid, ignored and nothing are not bills");

console.log("task list: all passed");
