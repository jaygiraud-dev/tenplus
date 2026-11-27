import assert from "node:assert/strict";
import { buildAlarms, forPerson, visible, snoozeUntil, pruneState, PAYABLE_DAYS } from "../src/lib/alarms.js";

const NOW = new Date(2026, 10, 9, 12).getTime();
const day = (m, d) => new Date(2026, m - 1, d).getTime();
let n = 0; const ok = (name, fn) => { fn(); n++; console.log("ok  ", name); };
const keys = (xs) => xs.map((a) => a.key);

ok("no production date is one alarm for today; a passed date asks for a new one", () => {
  assert.deepEqual(keys(buildAlarms({ prodStart: null, now: NOW })).filter((k) => k.startsWith("prod")), ["prod_unset"]);
  const passed = buildAlarms({ prodStart: day(11, 1), now: NOW }).find((a) => a.key.startsWith("prod_stale"));
  assert.ok(passed && passed.priority === "today" && passed.owner === "hendra");
});

ok("a tentative production date within 10 days asks Hendra to get it confirmed; confirmed, far off or passed doesn't", () => {
  const t = (prodStart, prodTentative = true) => buildAlarms({ prodStart, prodTentative, copackerName: "Good Spring Bev Co", now: NOW }).find((a) => a.key.startsWith("prod_tentative"));
  const a = t(day(11, 17));
  assert.ok(a, "8 days out, tentative");
  assert.equal(a.title, "Get the production date confirmed by Good Spring");
  assert.equal(a.owner, "hendra"); assert.equal(a.priority, "week"); assert.equal(a.area, "Production");
  assert.match(a.why, /Nov 17 \(in 8d\) is tentative/);
  assert.equal(t(day(11, 11)).priority, "today", "2 days out");
  assert.equal(t(day(11, 19)).priority, "week", "10 days out is still in");
  assert.equal(t(day(11, 20)), undefined, "11 days out waits");
  assert.equal(t(day(11, 17), false), undefined, "confirmed");
  assert.equal(t(day(11, 1)), undefined, "a passed date is prod_stale's");
  assert.notEqual(t(day(11, 17)).key, t(day(11, 18)).key, "a new date is a new alarm");
  assert.match(buildAlarms({ prodStart: day(11, 17), prodTentative: true, now: NOW }).find((x) => x.key.startsWith("prod_tentative")).title, /by the co-packer$/);
  assert.equal(forPerson([a], "dylan").length, 0);
});

ok("supply: every vendor due is ONE alarm with its vendors; a plan that can't work is its own", () => {
  const supply = { plan: day(11, 10), dueNow: [{ id: "a", supplier: "Kalani" }, { id: "b", supplier: "CanSupply" }], infeasible: [{ supplier: "Greenfield", shortDays: 4, leadDays: 21 }] };
  const out = buildAlarms({ supply, prodStart: day(11, 30), now: NOW });
  const due = out.find((a) => a.key.startsWith("order_due"));
  assert.equal(due.vendors.length, 2); assert.equal(due.priority, "today", "planned for tomorrow");
  assert.match(due.title, /2 vendors/);
  assert.ok(out.some((a) => a.key.startsWith("order_infeasible")));
  const later = buildAlarms({ supply: { ...supply, plan: day(11, 14), infeasible: [] }, prodStart: day(11, 30), now: NOW }).find((a) => a.key.startsWith("order_due"));
  assert.equal(later.priority, "week");
  assert.notEqual(due.key, buildAlarms({ supply: { ...supply, dueNow: supply.dueNow.slice(0, 1) }, prodStart: day(11, 30), now: NOW }).find((a) => a.key.startsWith("order_due")).key, "a different set of vendors is a new alarm");
});

ok("bills: due within two weeks or overdue, today when it's due by tomorrow; later ones wait", () => {
  const inv = [
    { id: 1, vendor: "Good Spring Bev Co", amount_usd: 6730.82, due_date: "2026-11-10", invoice_number: "GS-1042" },
    { id: 2, vendor: "Old", amount: 50, due_date: "2026-11-01" },
    { id: 3, vendor: "Soon", amount: 50, due_date: "2026-11-20" },
    { id: 4, vendor: "Far", amount: 50, due_date: "2026-12-20" },
  ];
  const out = buildAlarms({ prodStart: day(11, 30), invoices: inv, now: NOW }).filter((a) => a.invoice);
  assert.deepEqual(out.map((a) => [a.invoice.id, a.priority]), [[1, "today"], [2, "today"], [3, "week"]]);
  assert.equal(out[0].title, "Pay Good Spring Bev Co — $6,731 (GS-1042)");
  assert.equal(out[1].why, "8d overdue");
  assert.equal(PAYABLE_DAYS, 14);
});

ok("month-end reconciliation in the first 12 days, keyed by the month; can be ticked done", () => {
  const r = buildAlarms({ prodStart: day(11, 30), now: NOW }).find((a) => a.key.startsWith("recon_"));
  assert.ok(r && r.done && r.title.includes("October"));
  assert.equal(buildAlarms({ prodStart: day(11, 30), now: day(11, 20) }).some((a) => a.key.startsWith("recon_")), false);
});

ok("content, reviews and the Launch Plan's flags carry their owner and priority", () => {
  const flags = [
    { key: "stock:9", kind: "stock", title: "Order the next run", detail: "9 weeks", open: { supplySub: "purchasing" } },
    { key: "over20:meta:2026-W46", kind: "over20", title: "Over $20", detail: "Meta", open: { marketingSub: "scoreboard" } },
    { key: "source:klaviyo:2026-W46", kind: "source", title: "Klaviyo stopped", detail: "", open: { marketingSub: "scoreboard" } },
  ];
  const out = buildAlarms({ prodStart: day(11, 30), contentYours: 2, reviews: [{ id: "n1", target_user: "hendra", title: "Review this cut" }], flags, now: NOW });
  const by = Object.fromEntries(out.map((a) => [a.key, a]));
  assert.equal(by.content_yours_2.owner, "dylan");
  assert.equal(by.note_n1.owner, "hendra"); assert.equal(by.note_n1.priority, "today");
  assert.deepEqual([by["plan_stock:9"].owner, by["plan_stock:9"].priority], ["hendra", "today"]);
  assert.deepEqual([by["plan_over20:meta:2026-W46"].owner, by["plan_over20:meta:2026-W46"].priority], ["dylan", "today"]);
  assert.equal(by["plan_source:klaviyo:2026-W46"].owner, "both");
  assert.deepEqual(by["plan_stock:9"].open, { tab: "powerman", target: { layer: "supply", supplySub: "purchasing" } });
  assert.equal(out[0].priority, "today", "today first");
});

ok("notes from the last two weeks only; event applications closing; receipts to check as one alarm", () => {
  const notes = [
    { id: "old", type: "review_request", target_user: "dylan", created_at: "2026-06-26T10:00:00Z", title: "Old review" },
    { id: "new", type: "review_request", target_user: "dylan", created_at: "2026-11-08T10:00:00Z", title: "Fresh review" },
    { id: "rem", type: "reminder", target_user: "hendra", created_at: "2026-11-08T10:00:00Z", title: "Call Blake" },
  ];
  const deadlines = [{ id: "e1", name: "BevNET Live", application_deadline: "2026-11-11", link: "https://x" }, { id: "e2", name: "Far", application_deadline: "2026-12-30" }, { id: "e3", name: "Gone", application_deadline: "2026-11-01" }];
  const low = [{ id: "r1", vendor: "Staples", amount: 22.1 }, { id: "r2", vendor: "Uber", amount: 31 }];
  const out = buildAlarms({ prodStart: day(11, 30), notes, deadlines, lowConfidence: low, now: NOW });
  const ks = keys(out);
  assert.ok(!ks.includes("note_old"), "a May review is history");
  assert.deepEqual([out.find((a) => a.key === "note_new").priority, out.find((a) => a.key === "note_rem").priority, out.find((a) => a.key === "note_rem").owner], ["today", "week", "hendra"]);
  const ap = out.find((a) => a.key.startsWith("apply_"));
  assert.deepEqual([ap.title, ap.priority, ap.link, out.filter((a) => a.key.startsWith("apply_")).length], ["Apply for BevNET Live", "today", "https://x", 1]);
  const v = out.find((a) => a.key.startsWith("verify_"));
  assert.match(v.title, /Check 2 receipts/); assert.equal(v.owner, "hendra");
});

ok("forPerson: yours and Both, never the other person's; Everyone sees all", () => {
  const xs = [{ key: "a", owner: "hendra" }, { key: "b", owner: "dylan" }, { key: "c", owner: "both" }];
  assert.deepEqual(keys(forPerson(xs, "hendra")), ["a", "c"]);
  assert.deepEqual(keys(forPerson(xs, "dylan")), ["b", "c"]);
  assert.deepEqual(keys(forPerson(xs, "all")), ["a", "b", "c"]);
});

ok("visible: cleared stays cleared; a snooze comes back when it ends", () => {
  const xs = [{ key: "a", priority: "today" }, { key: "b", priority: "week" }, { key: "c", priority: "week" }];
  const st = { a: { until: null, at: "2026-11-09" }, b: { until: new Date(NOW + 3600000).toISOString() }, c: { until: new Date(NOW - 1).toISOString() } };
  assert.deepEqual(keys(visible(xs, st, NOW)), ["c"]);
  assert.equal(new Date(snoozeUntil({ priority: "today" }, NOW)).getDate(), 10, "today's alarm snoozes to tomorrow 8 am");
  assert.equal(new Date(snoozeUntil({ priority: "week" }, NOW)).getDate(), 16, "this week's snoozes a week");
});

ok("pruneState: keeps live keys and recent ones, drops old dead ones", () => {
  const st = { live: { at: "2026-01-01T00:00:00Z" }, recent: { at: new Date(NOW - 86400000).toISOString() }, old: { at: "2026-01-01T00:00:00Z" } };
  assert.deepEqual(Object.keys(pruneState(st, new Set(["live"]), NOW)).sort(), ["live", "recent"]);
});

ok("work attached to a task: an ask is Today, an FYI is This week, and it opens that project", () => {
  const mk = (id, ask) => ({ id, type: "task_work", target_user: "hendra", source_user: "dylan", title: "Dylan attached work: Tape design", body: "On Tape card. Needs your review.", created_at: new Date(NOW - 3600000).toISOString(), payload: { task_id: "t9", work_id: "w" + id, ask } });
  const out = buildAlarms({ notes: [mk(1, "review"), mk(2, "fyi")], now: NOW });
  const a = out.find((x) => x.key === "note_1"), b = out.find((x) => x.key === "note_2");
  assert.equal(a.priority, "today"); assert.equal(b.priority, "week"); assert.equal(a.area, "Tasks");
  assert.deepEqual(a.open, { tab: "timeline", target: { view: "list", task: "t9" } });
});

console.log(`alarms: all ${n} passed`);

import("../src/lib/alarms.js").then(({ buildAlarms }) => {
  const now = new Date(2026, 10, 13, 9).getTime();
  const tasks = [{ id: "tax", name: "Tax deadlines", o: "hendra", s: "todo",
    n: "□ Register for Florida sales tax ❗ 📅 2026-11-14 @hendra\n□ Normal thing 📅 2026-11-14\n□ Later fine ❗ 📅 2026-12-20\n☑ Done fine ❗ 📅 2026-11-10" }];
  const a = buildAlarms({ prodStart: now + 30 * 86400000, tasks, now }).filter((x) => x.area === "Deadline");
  assert.equal(a.length, 1);
  assert.equal(a[0].title, "Register for Florida sales tax");
  assert.equal(a[0].priority, "today");
  assert.equal(a[0].owner, "hendra");
  assert.deepEqual(a[0].open.target, { view: "list", task: "tax" });
  console.log("ok — hard deadlines this week are alarms");
});
