
import { splitDue, dueDay } from "./subtaskDue.js";
import { whoseMove, postsNeedYouTitle } from "./contentCards.js";

export const isOpenBill = (r) => !!r && r.status !== "paid" && r.status !== "ignored" && r.status !== "matched" && !r.matched_transaction_id;


export const DAY = 86400000;
export const PAYABLE_HORIZON_DAYS = 14;

export const SOURCES = {
  gantt:   { label: "Gantt",   tone: null },
  email:   { label: "Email",   tone: "rose" },
  content: { label: "Content", tone: "violet" },
  pay:     { label: "Pay",     tone: "gold" },
  supply:  { label: "Supply",  tone: "teal" },
  review:  { label: "Review",  tone: "violet" },
};

export const SOURCE_FILTERS = [
  { key: "all", label: "All" },
  { key: "email", label: "Email" },
  { key: "gantt", label: "Gantt" },
  { key: "pay", label: "Pay" },
  { key: "supply", label: "Supply" },
  { key: "content", label: "Content" },
];

export const GROUPS = [
  { key: "overdue", label: "Overdue" },
  { key: "today", label: "Today" },
  { key: "week", label: "Next 7 days" },
  { key: "later", label: "Later" },
  { key: "nodate", label: "No date" },
];

export const STATUS = {
  todo:        { label: "To do",       tone: null },
  in_progress: { label: "In progress", tone: "teal" },
  waiting:     { label: "Waiting on",  tone: "amber" },
  blocked:     { label: "Blocked",     tone: "rose" },
  done:        { label: "Done",        tone: "teal" },
};
export const STATUS_ORDER = ["todo", "in_progress", "waiting", "blocked", "done"];

const OWNER_TAG = /@(hendra|dylan)\s*$/i;
const CHECK_DONE = /^[☑✓✅]\s/;
const CHECK_TODO = /^□\s/;

export function parseNotes(n) {
  const subtasks = [], notes = [];
  let idx = 0;
  for (const line of String(n || "").split("\n")) {
    const t = line.trim();
    if (CHECK_DONE.test(t) || CHECK_TODO.test(t)) {
      const { text: raw, due } = splitDue(t.replace(/^[□☑✓✅]\s*/, ""));
      const m = raw.match(OWNER_TAG);
      subtasks.push({ idx, text: raw.replace(OWNER_TAG, "").trim(), done: CHECK_DONE.test(t), assignee: m ? m[1].toLowerCase() : null, due });
      idx++;
    } else if (t) notes.push(t);
  }
  return { subtasks, notes };
}

export function addSubtaskLine(n, text, assignee) {
  const line = `□ ${String(text || "").trim()}${assignee ? ` @${assignee}` : ""}`;
  const base = String(n || "").replace(/\s+$/, "");
  return base ? `${base}\n${line}` : line;
}

const PAY_WORDS = /\b(pay|paying|payment|wire|remit|settle|prepay|deposit)\b/i;
const flat = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const words = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
const vendorKey = (v) => { const w = words(v); return !w.length ? "" : w[0].length >= 4 ? w[0] : w.slice(0, 2).join(" "); };
const amountsIn = (s) => (String(s || "").match(/\d[\d,]*(?:\.\d+)?/g) || []).map((x) => Number(x.replace(/,/g, ""))).filter(Number.isFinite);

export function payTaskInvoice(task, invoices) {
  const name = task?.name || "";
  if (!PAY_WORDS.test(name)) return null;
  const nameFlat = flat(name), nameWords = ` ${words(name).join(" ")} `, amounts = amountsIn(name);
  const list = (invoices || []).filter((r) => r && r.status !== "ignored");
  const byNumber = list.find((r) => { const n = flat(r.invoice_number); return n.length >= 4 && nameFlat.includes(n); });
  if (byNumber) return byNumber;
  return list.find((r) => {
    const key = vendorKey(r.vendor), amt = Number(r.amount);
    return key.length >= 4 && nameWords.includes(` ${key} `) && amt > 0 && amounts.some((a) => Math.abs(a - amt) < 0.01);
  }) || null;
}

const startOfDay = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

export function groupOf(due, now = Date.now()) {
  if (due == null || !Number.isFinite(due)) return "nodate";
  const today = startOfDay(now);
  if (due < today) return "overdue";
  if (due < today + DAY) return "today";
  if (due < today + 8 * DAY) return "week";
  return "later";
}

export function dueLabel(due, now = Date.now()) {
  if (due == null || !Number.isFinite(due)) return "";
  const today = startOfDay(now);
  const days = Math.floor((startOfDay(due) - today) / DAY);
  if (days < 0) return `${-days}d overdue`;
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  const d = new Date(due);
  return days < 7
    ? d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
    : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const dateMs = (s) => {
  if (s == null || s === "") return null;
  if (typeof s === "number") return s;
  const t = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + "T12:00:00" : s).getTime();
  return Number.isFinite(t) ? t : null;
};

const money = (amount, currency = "USD") => {
  const n = Number(amount);
  return n ? `${currency || "USD"} ${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}` : "";
};

function mailTagsByGantt(board) {
  const m = new Map();
  for (const row of board || []) {
    for (const t of row?.tasks || []) {
      if (!t || t.done_at || t.dismissed_at || !t.gantt_id) continue;
      const at = new Date(t.at || row.last_message_at || 0).getTime();
      const cur = m.get(t.gantt_id);
      if (!cur || at > cur.at) m.set(t.gantt_id, { at, tag: { ...t, thread_id: row.thread_id }, row });
    }
  }
  return m;
}

export function buildTaskList({ gantt = [], board = [], content = [], invoices = [], supply = null, reviews = [], now = Date.now() } = {}) {
  const out = [];
  const tags = mailTagsByGantt(board);
  const listedInvoices = (invoices || []).filter((r) => r && r.status !== "paid" && r.status !== "ignored"
    && dateMs(r.due_date) != null && dateMs(r.due_date) <= now + PAYABLE_HORIZON_DAYS * DAY);

  for (const t of gantt || []) {
    if (!t || !t.id || (t.s || "todo") === "done") continue;
    if (payTaskInvoice(t, listedInvoices)) continue;
    const { subtasks, notes } = parseNotes(t.n);
    const fromMail = t.src === "mail";
    const link = tags.get(t.id);
    const taskDue = t.backlog ? null : dateMs(t.end);
    const open = subtasks.filter((s) => !s.done);
    const subDays = open.map((s) => dueDay(s.due)).filter((d) => d != null);
    const nextSub = subDays.length ? Math.min(...subDays) : null;
    const due = nextSub == null ? taskDue
      : subDays.length === open.length || taskDue == null ? nextSub : Math.min(taskDue, nextSub);
    out.push({
      key: "gantt:" + t.id, source: fromMail ? "email" : "gantt", title: t.name || "Untitled task",
      due, group: groupOf(due, now), owner: (t.o || "").toLowerCase() || null, status: t.s || "todo",
      crit: !!t.crit, vendor: t.vendor || "", ws: t.ws || null, subtasks, notes,
      threadId: link?.tag.thread_id || t.mail?.thread_id || null, tag: link?.tag || null,
      ref: { kind: "gantt", id: t.id },
      page: t.page && t.page.kind ? t.page : null,
    });
  }

  for (const row of board || []) {
    for (const t of row?.tasks || []) {
      if (!t || t.done_at || t.dismissed_at || t.gantt_id) continue;
      if (t.invoice_id) continue;
      const due = dateMs(t.due);
      out.push({
        key: `mail:${row.thread_id}:${t.id}`, source: "email", title: t.what || "Email task",
        due, group: groupOf(due, now), owner: null, status: "todo", crit: false,
        vendor: row.vendor_name || row.counterpart_name || "", subtasks: [], notes: row.last_said ? [row.last_said] : [],
        threadId: row.thread_id, tag: { ...t, thread_id: row.thread_id },
        ref: { kind: "mail", threadId: row.thread_id, taskId: t.id },
      });
    }
  }

  const needs = (content || []).filter((c) => c && c.id && whoseMove(c, c.versions || [], now).who === "you").length;
  if (needs > 0) {
    out.push({
      key: "content:needs-you", source: "content", title: postsNeedYouTitle(needs),
      due: startOfDay(now), group: "today", owner: "dylan", status: "todo", crit: false,
      vendor: "", subtasks: [], notes: [], ref: { kind: "content" },
    });
  }

  for (const r of invoices || []) {
    if (!isOpenBill(r)) continue;
    const due = dateMs(r.due_date);
    if (due == null || due > now + PAYABLE_HORIZON_DAYS * DAY) continue;
    const amt = money(r.amount, r.currency);
    out.push({
      key: "pay:" + (r.id ?? r.invoice_number ?? r.vendor), source: "pay",
      title: `Pay ${r.vendor || "vendor"}${amt ? ` — ${amt}` : ""}`,
      due, group: groupOf(due, now), owner: "both", status: "todo", crit: false, vendor: r.vendor || "",
      subtasks: [], notes: [r.invoice_number && `Invoice ${r.invoice_number}`, r.category].filter(Boolean),
      invoice: r, ref: { kind: "invoice", id: r.id },
    });
  }

  if (supply?.dueNow?.length) {
    const when = supply.plan ?? supply.dueNow[0].latestOrderBy;
    out.push({
      key: "supply:due", source: "supply",
      title: `Place the materials orders — ${supply.dueNow.length} vendor${supply.dueNow.length > 1 ? "s" : ""}`,
      due: when, group: groupOf(when, now), owner: "both", status: "todo", crit: true, vendor: "",
      subtasks: supply.dueNow.map((r) => ({ id: r.poVendorId || r.supplierId, text: r.supplier, done: false, assignee: null, vendor: true })),
      notes: [supply.plan ? "The materials order date pinned on Purchasing" : "Order by the latest lead time"],
      ref: { kind: "supply" },
    });
  }

  for (const n of reviews || []) {
    if (!n || n.read_at) continue;
    out.push({
      key: "review:" + n.id, source: "review", title: n.title || (n.type === "task_work" ? "Work attached to a task" : "Review requested on a content card"),
      due: null, group: "today", owner: n.target_user || null, status: "todo", crit: false, vendor: "",
      subtasks: [], notes: n.body ? [n.body] : [], ref: { kind: "review", id: n.id },
    });
  }

  return out;
}

export function isMine(item, me) {
  if (!me) return true;
  const o = item.owner;
  if (!o || o === me || o === "both") return true;
  return item.subtasks.some((s) => !s.done && s.assignee === me);
}

export function filterTasks(items, { me = null, who = "me", source = "all" } = {}) {
  return (items || []).filter((i) =>
    (who === "all" || isMine(i, me)) &&
    (source === "all" || (source === "pay" ? i.source === "pay" || i.tag?.kind === "pay" : i.source === source)));
}

const rank = (i) => (i.status === "blocked" ? 0 : i.crit ? 1 : 2);

export function groupTasks(items) {
  return GROUPS.map((g) => ({
    ...g,
    items: items.filter((i) => i.group === g.key).sort((a, b) =>
      (a.due ?? Infinity) - (b.due ?? Infinity) || rank(a) - rank(b) || a.title.localeCompare(b.title)),
  })).filter((g) => g.items.length);
}

export function counts(items) {
  return {
    overdue: items.filter((i) => i.group === "overdue").length,
    today: items.filter((i) => i.group === "today").length,
    week: items.filter((i) => i.group === "week").length,
    email: items.filter((i) => i.source === "email").length,
    all: items.length,
  };
}

export const openSubtasks = (item) => item.subtasks.filter((s) => !s.done);

export function setSubtaskAssignee(n, idx, who) {
  let ci = 0;
  return String(n || "").split("\n").map((line) => {
    const t = line.trim();
    if (!CHECK_DONE.test(t) && !CHECK_TODO.test(t)) return line;
    if (ci++ !== idx) return line;
    const bare = line.replace(OWNER_TAG, "").trimEnd();
    return who ? `${bare} @${who}` : bare;
  }).join("\n");
}

export const nextAssignee = (who) => (who === "hendra" ? "dylan" : who === "dylan" ? null : "hendra");

export const WORKSTREAMS = [
  { key: "product", label: "Product & Supply" },
  { key: "finance", label: "Finance & Ops" },
  { key: "brand", label: "Brand & Content" },
  { key: "events", label: "Events & Activation" },
  { key: "tech", label: "Tech & Store" },
  { key: "affiliates", label: "Affiliates & Influence" },
  { key: "growth", label: "Paid & Growth" },
];

export function newGanttTask({ id, name, due = null, owner = "hendra", ws = "product", subtasks = [], note = "", now = Date.now() }) {
  const due0 = due == null || due === "" ? null : dateMs(due);
  const end = due0 == null ? null : startOfDay(due0);
  const lines = [note && String(note).trim(), ...subtasks.filter(Boolean).map((s) => `□ ${String(s).trim()}`)].filter(Boolean);
  const start = end == null ? null : Math.min(startOfDay(now), end - DAY);
  return {
    id, ws: WORKSTREAMS.some((w) => w.key === ws) ? ws : "product", name: String(name || "").trim(),
    start, end, backlog: end == null,
    deps: [], crit: false, s: "todo", o: owner || "hendra", n: lines.join("\n"), src: "phone",
  };
}
