
const T = require("../../../src/lib/mailTasks.js");
const { applyGanttOps } = require("../../../src/lib/ganttPatch.js");
const { payTaskInvoice } = require("../../../src/lib/taskList.js");
const { CARD_ID } = require("../../../src/lib/poBuild.js");

const DAY = 86400000;
async function q(p) { const { data, error } = await p; if (error) throw new Error(error.message); return data || []; }

function ganttTasks(raw) {
  try { const d = typeof raw === "string" ? JSON.parse(raw) : raw; return Array.isArray(d) ? d : (d?.tasks || []); } catch { return []; }
}

const INVOICE_COLS = "id,vendor,vendor_id,type,status,amount,currency,due_date,invoice_number,paid_date,category,paid_from,date,notes";

async function loadWorld(sb, now = Date.now()) {
  const since = new Date(now - 180 * DAY).toISOString().slice(0, 10);
  const [gantt, cardsRow, pending, paid, pos, marks, ships] = await Promise.all([
    q(sb.from("tenplus").select("tasks").eq("id", 2)),
    q(sb.from("tenplus").select("tasks").eq("id", 3)),
    q(sb.from("receipts").select(INVOICE_COLS).in("type", ["invoice", "quote"]).eq("status", "pending")),
    q(sb.from("receipts").select(INVOICE_COLS).in("type", ["invoice", "quote"]).eq("status", "paid").gte("date", since)),
    q(sb.from("purchase_orders").select("vendor_id,po_number,status,order_date,created_at").neq("status", "cancelled")),
    q(sb.from("supply_order_marks").select("vendor_id,kind")),
    q(sb.from("shipments").select("vendor_id,status,delivered_on,received_at").in("status", ["delivered", "received"]).gte("updated_at", since)),
  ]);
  let doc = {};
  try { doc = JSON.parse(cardsRow[0]?.tasks || "{}"); } catch {  }
  const cards = {};
  for (const s of doc.suppliers || []) cards[s.id] = { id: s.id, name: s.name || s.id, documents: (doc.documents || []).filter((d) => d.supplier_id === s.id) };
  const shipments = ships.map((x) => ({ ...x, vendor_id: CARD_ID[x.vendor_id] || x.vendor_id }));
  return { gantt: ganttTasks(gantt[0]?.tasks), cards, invoices: [...pending, ...paid], pos, marks, shipments };
}

const newGanttId = (account) => (row, t) => `mail_${account}_${row.thread_id}_${t.id}`;

function paidBillTicks(w) {
  const pending = (w.invoices || []).filter((r) => r.status === "pending");
  const done = [];
  for (const g of w.gantt || []) {
    if (!g || !g.id || (g.s || "todo") === "done") continue;
    const inv = payTaskInvoice(g, w.invoices);
    if (inv && inv.status === "paid" && !payTaskInvoice(g, pending)) done.push(g.id);
  }
  return { done };
}

async function reconcileTasks(sb, { account, now = Date.now() } = {}) {
  const rows = (await q(sb.from("mail_threads").select("thread_id,subject,counterpart_name,counterpart_email,vendor_id,vendor_name,last_message_at,status,summarized_at,tasks,open_asks")
    .eq("account", account).neq("status", "noise"))).filter((r) => Array.isArray(r.tasks) && r.tasks.length);
  const w = await loadWorld(sb, now);
  const ops = { add: [], done: [], remove: [], rename: [], ...paidBillTicks(w) };
  if (!rows.length) {
    if (ops.done.length) await applyGanttOps(sb, ops);
    return { linked: 0, closed: ops.done.length, added: 0 };
  }
  const patches = [];
  for (const row of rows) {
    const r = T.reconcileRow(row, { ...w, card: row.vendor_id ? w.cards[row.vendor_id] || null : null }, { account, now, newId: newGanttId(account) });
    w.gantt = r.ops.add.length ? [...w.gantt, ...r.ops.add] : w.gantt;
    ops.add.push(...r.ops.add); ops.done.push(...r.ops.done); ops.remove.push(...r.ops.remove); ops.rename.push(...r.ops.rename);
    if (r.changed) patches.push({ thread_id: row.thread_id, tasks: r.tasks, summarized_at: row.summarized_at });
  }
  if (ops.add.length || ops.done.length || ops.remove.length || ops.rename.length) await applyGanttOps(sb, ops);
  for (const p of patches) {
    let u = sb.from("mail_threads").update({ tasks: p.tasks }).eq("account", account).eq("thread_id", p.thread_id);
    u = p.summarized_at ? u.eq("summarized_at", p.summarized_at) : u.is("summarized_at", null);
    await u;
  }
  return { linked: patches.length, added: ops.add.length, closed: ops.done.length, renamed: ops.rename.length };
}

async function closeTask(sb, { account, threadId, taskId, how, by, now = Date.now() }) {
  const at = new Date(now).toISOString();
  const { data: row, error } = await sb.from("mail_threads").select("thread_id,tasks").eq("account", account).eq("thread_id", threadId).maybeSingle();
  if (error) throw new Error(error.message);
  const task = (row?.tasks || []).find((t) => t.id === taskId);
  if (!task) { const e = new Error("That task isn't on this conversation any more."); e.status = 404; throw e; }
  const gantt = task.gantt_id ? ganttTasks((await q(sb.from("tenplus").select("tasks").eq("id", 2)))[0]?.tasks).find((g) => g.id === task.gantt_id) : null;
  if (gantt) {
    const madeHere = gantt.src === "mail" && gantt.mail?.account === account;
    if (how === "done") await applyGanttOps(sb, { done: [gantt.id] });
    else if (madeHere && gantt.s !== "done") await applyGanttOps(sb, { remove: [gantt.id] });
  }
  const patch = how === "done"
    ? { done_at: at, done_by: by || "Mail", done_via: "mail", gantt_ticked: true }
    : { dismissed_at: at, done_by: by || "Mail", done_via: "mail" };
  const same = task.gantt_id
    ? await q(sb.from("mail_threads").select("thread_id,tasks").eq("account", account).contains("tasks", JSON.stringify([{ gantt_id: task.gantt_id }])))
    : [row];
  for (const r of same) {
    const tasks = (r.tasks || []).map((t) => ((t.id === taskId && r.thread_id === threadId) || (task.gantt_id && t.gantt_id === task.gantt_id && T.isOpen(t)) ? { ...t, ...patch } : t));
    await sb.from("mail_threads").update({ tasks }).eq("account", account).eq("thread_id", r.thread_id);
  }
  return { ok: true, gantt: gantt ? (how === "done" ? "ticked" : gantt.src === "mail" ? "deleted" : "kept") : null };
}

async function withInvoices(sb, rows) {
  const ids = [...new Set((rows || []).flatMap((r) => T.openTasks(r).map((t) => t.invoice_id)).filter(Boolean))];
  if (!ids.length) return rows;
  const inv = await q(sb.from("receipts").select(INVOICE_COLS).in("id", ids));
  const byId = Object.fromEntries(inv.map((r) => [r.id, r]));
  return rows.map((r) => ({ ...r, tasks: (r.tasks || []).map((t) => (t.invoice_id && byId[t.invoice_id] ? { ...t, invoice: byId[t.invoice_id] } : t)) }));
}

module.exports = { reconcileTasks, closeTask, withInvoices, loadWorld };
