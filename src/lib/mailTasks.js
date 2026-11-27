
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const clip = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);

export const TASK_KINDS = [
  { key: "bank_change", label: "Check bank details", icon: "⚠", verb: "Check new bank details for",
    catches: "They say their bank or payment details changed, or ask you to pay a different account",
    clears: "✓ when you've confirmed the new details by phone on a number you already had (never one from the email)",
    ws: "finance", match: /\bbank|wire|account details/i,
    hue: { light: { bg: "#FDE2E1", fg: "#B42318" }, dark: { bg: "#4A1F1C", fg: "#F7A8A1" } } },
  { key: "pay", label: "Pay", icon: "$", verb: "Pay",
    catches: "They ask you to pay — an invoice, a proforma, a deposit, a prepayment or a wire",
    clears: "Its invoice is marked paid in Finance (Mark paid… opens Finance's own form), or ✓",
    ws: "finance", match: /\bpay|payment|deposit|wire|invoice|proforma/i,
    hue: { light: { bg: "#FBEFCF", fg: "#7A5600" }, dark: { bg: "#3D3115", fg: "#EBC66B" } } },
  { key: "sign", label: "Sign", icon: "✍", verb: "Sign",
    catches: "They ask you to sign or fill in a form, application, agreement, contract, NDA or W-9 — a fillable PDF they sent is filled for you",
    clears: "The vendor card's credit application is submitted, on file or approved (for an account form), or ✓",
    ws: "product", match: /\bsign|application|agreement|contract|\bnda\b|w-?9|\bform\b/i,
    hue: { light: { bg: "#EEE5FB", fg: "#6136AD" }, dark: { bg: "#30254A", fg: "#CDB5F5" } } },
  { key: "send", label: "Send", icon: "📎", verb: "Send",
    catches: "They ask you to send a document or information — a certificate, artwork, COA, spec, address, insurance",
    clears: "✓ (or ticked on the Gantt / Dashboard)",
    ws: "product", match: /\bsend|share|provide|certificate|artwork|\bcoa\b|\bspec/i,
    hue: { light: { bg: "#DFEBFB", fg: "#1B5AA0" }, dark: { bg: "#1B2D45", fg: "#9EC5F2" } } },
  { key: "approve", label: "Approve", icon: "✓", verb: "Approve",
    catches: "They ask you to approve or confirm — a proof, artwork, proforma, quote, quantities, a sample, a spec or dates",
    clears: "✓ (or ticked on the Gantt / Dashboard)",
    ws: "product", match: /\bapprov|confirm|proof|sign.?off/i,
    hue: { light: { bg: "#DCF3E6", fg: "#17703F" }, dark: { bg: "#183A28", fg: "#93DBB3" } } },
  { key: "po", label: "Send PO", icon: "📄", verb: "Send a PO to",
    catches: "They ask you for a purchase order",
    clears: "A PO to that vendor is sent, confirmed or received in Purchasing, or it's marked Ordered / No PO needed, or ✓",
    ws: "product", match: /\bpo\b|purchase order/i,
    hue: { light: { bg: "#D8F1F1", fg: "#086A70" }, dark: { bg: "#163738", fg: "#87D6D8" } } },
  { key: "schedule", label: "Schedule", icon: "📅", verb: "Schedule with",
    catches: "They ask you to book or confirm a call, meeting, visit, pickup or delivery time",
    clears: "✓ (or ticked on the Gantt / Dashboard)",
    ws: "product", match: /\bcall\b|meeting|schedule|\bbook|visit|calendar/i,
    hue: { light: { bg: "#FBE3EE", fg: "#A42A62" }, dark: { bg: "#45202F", fg: "#F3A6C8" } } },
  { key: "ship", label: "Arrange shipping", icon: "🚚", verb: "Arrange shipping with",
    catches: "They ask you to arrange freight, a carrier, a pickup or a delivery window",
    clears: "✓ (or ticked on the Gantt / Dashboard)",
    ws: "product", match: /\bship|freight|pickup|pick-up|carrier|delivery|\bbol\b/i,
    hue: { light: { bg: "#FCE8D8", fg: "#9C4B0C" }, dark: { bg: "#452B17", fg: "#F3B482" } } },
];
export const KIND = Object.fromEntries(TASK_KINDS.map((k) => [k.key, k]));
export const KIND_KEYS = TASK_KINDS.map((k) => k.key);
export const MAX_TASKS = 2;

export const TASK_RULES = [
  { key: "read", rule: "Each new email is read once (the same read that writes the Board's status line). A task is something the other side asked you or Dylan to DO — not a question a reply answers, not what they will do, not your own promise." },
  { key: "one", rule: `Only what you must do yourself, the most important first — at most ${MAX_TASKS} open per conversation, usually none or one. One tag per kind of work (two invoices with different numbers are two).` },
  { key: "theirs", rule: "A tag that says the same thing as something THEY owe (\u201cdispatch both loads\u201d when they're dispatching them) is theirs, not yours: it's never shown, and the Gantt task Mail made for it comes off. Money tags (pay, bank details) are never dropped this way." },
  { key: "invoice_first", rule: "No payment without an invoice: a pay tag with no invoice in Finance reads “no invoice yet” and offers Ask for invoice (a reply in the thread asking for it, like Nudge) instead of ✓; one whose invoice / proforma number is named but not entered reads “invoice not in Finance yet”. A card payment (over the phone, a card link) needs no invoice." },
  { key: "bill", rule: "A pay task whose invoice is in Finance is that invoice's to-do: no Gantt task is made for it (one Mail made earlier is taken off), and the Dashboard and the phone's Tasks show the invoice, not a task to pay it too. Marking the invoice paid clears the tag and ticks any Gantt task that pays it." },
  { key: "gantt", rule: "Every open task is a Gantt task: Mail links it to the open Gantt task that already does that work for that vendor (its name says the same kind of thing — pay, sign, PO…), else adds one to the backlog (it shows on the Dashboard and the vendor card). The same task in two conversations links to the same Gantt task and shows once, on the newest conversation." },
  { key: "two_way", rule: "Ticked done on the Gantt, the Dashboard or a vendor card → done here. ✓ here → ticked there. Deleted there → gone here. Unticked there → open here again." },
  { key: "os", rule: "The OS's own records close a task too: its invoice marked paid, a PO sent, the credit application submitted, their goods delivered (Arrange shipping) — and the Gantt task is ticked with it." },
  { key: "email", rule: "A later email that settles it (\"payment received\", \"got the form, thanks\") closes it. A task you closed is only raised again when a newer email from them asks again." },
  { key: "dismiss", rule: "✕ = not a task: it never comes back for that email, and the Gantt task Mail made for it is deleted (a Gantt task that was already there stays)." },
  { key: "forms", rule: "A Sign tag whose email carries a fillable PDF form is filled from the Company profile (hamburger menu): every box the profile can answer, never a signature or date, never over what's already written. The filled form goes to the vendor's Drive folder and onto its vendor card (ready to sign), and a reply with it attached waits in Drafts. You sign it and send — nothing is sent or signed for you. The tag says what's left for you; a scanned PDF with no fillable boxes is left for you to fill." },
  { key: "bank", rule: "Bank, routing, IBAN, SWIFT and card numbers from an email are never stored — a pay tag says “wire details in the email” and the numbers stay in Gmail. Our own bank details live only in the Company profile, masked, and are never sent to a model." },
];

const BANK_WORDS = /\b(account|acct|a\/c|routing|aba|iban|swift|bic|transit|sort code|bsb|institution|beneficiary|ach)\b/gi;
export function bankNumbers(text) {
  const out = new Set();
  const s = String(text || "");
  let m;
  BANK_WORDS.lastIndex = 0;
  while ((m = BANK_WORDS.exec(s))) {
    const after = s.slice(m.index + m[0].length, m.index + m[0].length + 45);
    const n = after.match(/^([^0-9\n]{0,25}?)([A-Z]{2}\d{2}[A-Z0-9 ]{8,30}|\d[\d\s-]{3,24}\d)/i);
    if (!n || /invoice|proforma|\bpo\b|order|ref/i.test(n[1])) continue;
    const digits = n[2].replace(/[\s-]/g, "");
    if (/\d{5,}/.test(digits)) out.add(digits);
  }
  return [...out];
}
export function redact(s, banned = []) {
  let t = String(s || "");
  for (const b of banned) {
    if (!b) continue;
    const pat = b.split("").map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s-]?");
    t = t.replace(new RegExp(pat, "gi"), "•••");
  }
  return t.replace(/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g, "•••").replace(/\b\d(?:[\s-]?\d){8,}\b/g, "•••");
}

export function parseTasks(list, banned = []) {
  const out = [];
  const seen = new Set();
  for (const t of Array.isArray(list) ? list : []) {
    if (!t || !KIND[t.kind]) continue;
    const what = redact(clip(t.what, 140), banned);
    if (!what) continue;
    const task = {
      kind: t.kind,
      what,
      due: /^\d{4}-\d{2}-\d{2}$/.test(t.due || "") ? t.due : null,
      amount: Number(t.amount) > 0 && Number.isFinite(Number(t.amount)) ? Math.round(Number(t.amount) * 100) / 100 : null,
      currency: /^[A-Z]{3}$/.test(String(t.currency || "").toUpperCase()) ? String(t.currency).toUpperCase() : null,
      ref: redact(clip(t.ref, 40), banned).replace(/•••/g, "").trim() || null,
      wire: !!t.wire_in_email,
    };
    const k = taskKey(task);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(task);
    if (out.length >= MAX_TASKS) break;
  }
  return out;
}

export function taskKey(t) {
  const ref = norm(t?.ref).replace(/\s+/g, "");
  return `${t?.kind}:${ref || (t?.amount ? Math.round(t.amount) : "")}`;
}
export const isOpen = (t) => !!t && !t.done_at && !t.dismissed_at;
export const openTasks = (row) => (Array.isArray(row?.tasks) ? row.tasks : []).filter(isOpen);
export function theirs(task, asks) {
  if (!task || task.kind === "pay" || task.kind === "bank_change") return false;
  const tw = [...WORDS(task.what)].filter((w) => !STOP.has(w));
  if (tw.length < 3) return false;
  return (asks || []).some((a) => {
    if (a?.by !== "them") return false;
    const aw = WORDS(a.what);
    return tw.filter((w) => aw.has(w)).length / tw.length >= 0.7;
  });
}
export const yourTasks = (row) => openTasks(row).filter((t) => !theirs(t, row?.open_asks));
export const partyKey = (row) => row?.vendor_id || String(row?.counterpart_email || "").toLowerCase() || row?.thread_id || "";

export function sameTask(a, b) {
  if (!a || !b || a.kind !== b.kind) return false;
  const ra = norm(a.ref).replace(/\s+/g, ""), rb = norm(b.ref).replace(/\s+/g, "");
  if (ra && rb) return ra === rb;
  return !a.amount || !b.amount || Math.abs(a.amount - b.amount) < 0.01;
}

export function mergeTasks(prev, incoming, { now = Date.now(), theyWroteAt = null, makeId } = {}) {
  const at = new Date(now).toISOString();
  const list = (Array.isArray(prev) ? prev : []).map((t) => ({ ...t }));
  const kept = new Set();
  let n = 0;
  for (const inc of incoming || []) {
    const old = list.find((t) => isOpen(t) && !kept.has(t) && sameTask(t, inc));
    if (old) {
      Object.assign(old, { what: inc.what, due: inc.due || old.due || null, amount: inc.amount ?? old.amount ?? null, currency: inc.currency || old.currency || null, ref: inc.ref || old.ref || null, wire: inc.wire || !!old.wire });
      kept.add(old);
      continue;
    }
    const closed = list.filter((t) => !isOpen(t) && sameTask(t, inc)).pop();
    if (closed) {
      const closedAt = new Date(closed.dismissed_at || closed.done_at).getTime();
      const asked = theyWroteAt ? new Date(theyWroteAt).getTime() : 0;
      if (closed.dismissed_at || !(asked > closedAt)) continue;
    }
    const t = { id: makeId ? makeId(n++) : `t${Date.now().toString(36)}${n++}`, ...inc, at, gantt_id: null, invoice_id: null, done_at: null, done_by: null, done_via: null, dismissed_at: null };
    list.push(t);
    kept.add(t);
  }
  for (const t of list) {
    if (isOpen(t) && !kept.has(t)) Object.assign(t, { done_at: at, done_by: "the email", done_via: "email" });
  }
  const open = list.filter(isOpen), closed = list.filter((t) => !isOpen(t)).slice(-20);
  return [...open, ...closed];
}

export function invoiceOf(card, r) {
  if (!r || !card) return false;
  if (r.vendor_id && r.vendor_id === card.id) return true;
  const words = norm(card.name).split(" ");
  const key = words[0].length >= 4 ? words[0] : words.slice(0, 2).join(" ");
  return key.length >= 4 && norm(r.vendor).startsWith(key);
}

export function invoiceFor(task, card, invoices) {
  if (task?.kind !== "pay" || !card) return null;
  const mine = (invoices || []).filter((r) => invoiceOf(card, r) && (r.type === "invoice" || r.type === "quote" || !r.type));
  const ref = norm(task.ref).replace(/\s+/g, "");
  if (ref) {
    const hit = mine.find((r) => { const n = norm(r.invoice_number).replace(/\s+/g, ""); return n && (n === ref || n.endsWith(ref) || ref.endsWith(n)); });
    if (hit) return hit;
  }
  const pending = mine.filter((r) => r.status === "pending");
  const poRef = /^po\d/.test(ref);
  if (poRef) {
    const hit = pending.find((r) => norm(r.notes).replace(/\s+/g, "").includes(ref));
    if (hit) return hit;
  }
  if (task.amount) {
    const hit = pending.find((r) => Math.abs(Number(r.amount) - task.amount) < 0.01);
    if (hit) return hit;
  }
  return pending.length === 1 && (!ref || poRef) ? pending[0] : null;
}

const partyName = (row, card) => card?.name || row?.vendor_name || row?.counterpart_name || row?.counterpart_email || "";

export function ganttMatch(task, row, gantt, card) {
  const key = `${partyKey(row)}|${taskKey(task)}`;
  const open = (gantt || []).filter((g) => g && g.s !== "done");
  const exact = open.find((g) => g.mail?.key === key);
  if (exact) return exact;
  const K = KIND[task.kind];
  const party = norm(partyName(row, card));
  if (!K || party.length < 4) return null;
  if (!card && (!row?.counterpart_name || /@/.test(row.counterpart_name))) return null;
  const first = party.split(" ")[0];
  return open.find((g) => {
    if (g.mail?.key) return false;
    const words = norm(g.name).split(" ");
    const sameVendor = (card && g.vendor && norm(g.vendor) === norm(card.name)) || norm(g.name).includes(party) || (card && first.length >= 5 && words.includes(first));
    return sameVendor && K.match.test(g.name || "");
  }) || null;
}

export const whatAfterVerb = (t) => String(t?.what || "").replace(new RegExp(`^${((KIND[t?.kind] || KIND.send).label.split(" ")[0])}\\s+`, "i"), "");

export function ganttTaskFor(task, row, { id, account, card }) {
  const K = KIND[task.kind];
  const party = partyName(row, card);
  const money = task.amount ? ` ${task.currency || "USD"} ${Number(task.amount).toLocaleString("en-US", { maximumFractionDigits: 2 })}` : "";
  const name = clip(`${K.verb} ${party} — ${whatAfterVerb(task)}${money && !task.what.includes(String(Math.round(task.amount))) ? `,${money}` : ""}`, 110);
  const n = [
    `From Mail · “${clip(row.subject, 90)}” · ${row.counterpart_name || row.counterpart_email || ""}`.trim(),
    task.due ? `Due ${task.due}` : "",
    task.wire ? "Wire details are in the email (not copied here) — confirm them by phone before a first wire." : "",
  ].filter(Boolean).join("\n");
  return {
    id, ws: K.ws, name, start: null, end: null, backlog: true, vendor: card?.name || "",
    deps: [], crit: false, s: "todo", o: account === "dylan" ? "dylan" : "hendra", n,
    src: "mail", mail: { account, thread_id: row.thread_id, task_id: task.id, key: `${partyKey(row)}|${taskKey(task)}`, name },
  };
}

export function osDone(task, row, w) {
  const g = task.gantt_id ? (w.gantt || []).find((x) => x && x.id === task.gantt_id) : null;
  if (task.invoice_id) {
    const inv = (w.invoices || []).find((r) => r.id === task.invoice_id);
    if (inv && inv.status === "paid") return { via: "invoice", by: `Invoice ${inv.invoice_number || ""} marked paid${inv.paid_date ? ` ${inv.paid_date}` : ""}`.replace(/\s+/g, " ") };
  }
  if (task.kind === "po" && row.vendor_id) {
    const since = new Date(task.at || 0).getTime() - 86400000;
    const po = (w.pos || []).find((p) => p.vendor_id === row.vendor_id && ["sent", "confirmed", "received"].includes(p.status) && new Date(p.order_date || p.created_at || 0).getTime() >= since);
    if (po) return { via: "po", by: `${po.po_number || "PO"} ${po.status}` };
    const mark = (w.marks || []).find((m) => m.vendor_id === row.vendor_id);
    if (mark) return { via: "po", by: mark.kind === "not_needed" ? "Marked No PO needed" : "Marked Ordered" };
  }
  if (task.kind === "ship" && row.vendor_id) {
    const since = String(task.at || "").slice(0, 10);
    const hit = (w.shipments || []).filter((s) => s.vendor_id === row.vendor_id && ["delivered", "received"].includes(s.status))
      .map((s) => String(s.delivered_on || s.received_at || "").slice(0, 10)).filter((d) => d && d >= since).sort().pop();
    if (hit) return { via: "shipment", by: `Delivered ${hit}` };
  }
  if (task.kind === "sign" && w.card && /credit|application|account|set.?up|onboard/i.test(task.what)) {
    const app = (w.card.documents || []).find((d) => d.type === "credit_application");
    if (app && ["submitted", "on_file", "approved"].includes(app.status)) return { via: "doc", by: `Credit application ${app.status.replace("_", " ")}` };
  }
  if (g && g.s === "done") return { via: "gantt", by: "Ticked done on the Gantt" };
  return null;
}

export function reconcileRow(row, w, { account, now = Date.now(), newId }) {
  const at = new Date(now).toISOString();
  const ops = { add: [], done: [], remove: [], rename: [] };
  let changed = false;
  const tasks = (Array.isArray(row.tasks) ? row.tasks : []).map((t) => ({ ...t }));
  let gantt = w.gantt || [];
  for (const t of tasks) {
    const g = t.gantt_id ? gantt.find((x) => x && x.id === t.gantt_id) : null;
    if (t.dismissed_at && t.done_via === "relationship" && g && g.src === "mail" && g.mail?.task_id === t.id && g.s !== "done") {
      ops.remove.push(g.id); gantt = gantt.filter((x) => x && x.id !== g.id);
      continue;
    }
    if (t.dismissed_at) continue;
    if (isOpen(t) && theirs(t, row.open_asks)) {
      Object.assign(t, { dismissed_at: at, done_by: "Theirs to do, not yours", done_via: "theirs" }); changed = true;
      if (g && g.src === "mail" && g.mail?.task_id === t.id && g.s !== "done") { ops.remove.push(g.id); gantt = gantt.filter((x) => x && x.id !== g.id); }
      continue;
    }
    if (!isOpen(t)) {
      if ((t.done_via === "gantt" || t.done_via === "mail") && g && g.s !== "done") {
        Object.assign(t, { done_at: null, done_by: null, done_via: null }); changed = true;
      } else continue;
    }
    if (t.gantt_id && !g) {
      Object.assign(t, { dismissed_at: at, done_by: "Deleted on the Gantt", done_via: "gantt" }); changed = true; continue;
    }
    if (t.kind === "pay" && !t.invoice_id) {
      const inv = invoiceFor(t, w.card, w.invoices);
      if (inv) { t.invoice_id = inv.id; changed = true; }
    }
    if (t.kind === "pay" && t.invoice_id && t.gantt_id && g && g.src === "mail" && g.mail?.task_id === t.id && g.s !== "done") {
      ops.remove.push(g.id); gantt = gantt.filter((x) => x && x.id !== g.id);
      t.gantt_id = null; changed = true;
    }
    const done = osDone(t, row, { ...w, gantt });
    if (done) {
      Object.assign(t, { done_at: at, done_by: done.by, done_via: done.via }); changed = true;
      if (g && g.s !== "done" && done.via !== "gantt") ops.done.push(g.id);
      continue;
    }
    if (g && g.src === "mail" && g.mail?.task_id === t.id && g.s !== "done") {
      const fresh = ganttTaskFor(t, row, { id: g.id, account, card: w.card });
      const handEdited = g.mail.name != null && g.name !== g.mail.name;
      if (!handEdited && (fresh.name !== g.name || fresh.n !== g.n)) ops.rename.push({ id: g.id, name: fresh.name, n: fresh.n, mail: { ...g.mail, name: fresh.name } });
    }
    if (!t.gantt_id && !(t.kind === "pay" && t.invoice_id)) {
      const hit = ganttMatch(t, row, gantt, w.card);
      if (hit) t.gantt_id = hit.id;
      else {
        const gt = ganttTaskFor(t, row, { id: newId(row, t), account, card: w.card });
        ops.add.push(gt);
        gantt = [...gantt, gt];
        t.gantt_id = gt.id;
      }
      changed = true;
    }
  }
  for (const t of tasks) {
    if (t.done_via === "email" && t.gantt_id && !t.gantt_ticked) {
      const g = gantt.find((x) => x && x.id === t.gantt_id);
      if (g && g.s !== "done") ops.done.push(g.id);
      t.gantt_ticked = true; changed = true;
    }
  }
  return { tasks, ops, changed };
}

const WORDS = (x) => new Set(String(x || "").toLowerCase().match(/[a-z0-9-]{3,}/g) || []);
const STOP = new Set(["the", "and", "for", "with", "this", "that", "our", "your", "from", "pay", "send", "sign", "before", "after", "once", "will"]);
export function askCovered(ask, tasks) {
  const aw = [...WORDS(ask?.what)].filter((w) => !STOP.has(w));
  if (!aw.length) return false;
  return (tasks || []).some((t) => {
    const tw = WORDS(`${t.what} ${t.ref || ""}`);
    if (aw.some((w) => /\d{4,}/.test(w) && tw.has(w))) return true;
    return aw.filter((w) => tw.has(w)).length / aw.length >= 0.6;
  });
}
export const shownAsks = (row) => {
  const tasks = yourTasks(row);
  return (row?.open_asks || []).filter((a) => a.by !== "us" || !askCovered(a, tasks));
};

export function hiddenDupes(rows) {
  const newest = new Map();
  for (const r of rows || []) for (const t of yourTasks(r)) {
    const k = t.gantt_id || `${partyKey(r)}|${taskKey(t)}`;
    const when = new Date(r.last_message_at || 0).getTime();
    const cur = newest.get(k);
    if (!cur || when > cur.when) newest.set(k, { when, id: t.id, thread: r.thread_id });
  }
  const hide = new Set();
  for (const r of rows || []) for (const t of yourTasks(r)) {
    const k = t.gantt_id || `${partyKey(r)}|${taskKey(t)}`;
    if (newest.get(k).id !== t.id) hide.add(`${r.thread_id}:${t.id}`);
  }
  return hide;
}

export function shownTasks(row, hide = new Set()) {
  return yourTasks(row).filter((t) => !hide.has(`${row.thread_id}:${t.id}`))
    .sort((a, b) => KIND_KEYS.indexOf(a.kind) - KIND_KEYS.indexOf(b.kind));
}

const money = (n, c) => `${c || "USD"} ${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const shortDay = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
export function chipDetail(t) {
  const inv = invoiceState(t);
  return [t.amount ? money(t.amount, t.currency) : "", t.due ? `due ${shortDay(t.due)}` : "", t.wire ? "wire details in email" : "",
    inv === "missing" ? "no invoice yet" : inv === "not_entered" ? "invoice not in Finance yet" : ""].filter(Boolean).join(" · ");
}

const CARD = /\b(credit card|card|cc)\b/i;
const INVOICE_WORD = /\b(invoice|inv|proforma|pro forma|bill)\b/i;
export function invoiceState(t) {
  if (!t || t.kind !== "pay" || !isOpen(t)) return null;
  if (t.invoice_id) return "in_finance";
  if (CARD.test(t.what || "")) return "card";
  if (t.ref && INVOICE_WORD.test(t.what || "") && !/^po[-\s]/i.test(String(t.ref))) return "not_entered";
  return "missing";
}

export function invoiceAskText(t, name) {
  const first = String(name || "").trim().split(/\s+/)[0] || "there";
  const what = t?.ref ? ` for ${t.ref}` : "";
  return `Hi ${first},\n\nThanks for sending this over. Could you send us the invoice${what}, so we can make payment?\n\nThanks,\nHendra`;
}
export function formNote(t) {
  const f = t?.form;
  if (!f) return null;
  if (f.status === "working") return { text: "Filling the form…", tone: "amber" };
  if (f.status === "filled") return { text: f.left?.length ? `Form filled · ${f.left.length} left for you` : "Form filled · ready to sign", tone: "teal" };
  if (f.status === "flat") return { text: "PDF has no fillable boxes — fill it by hand", tone: "amber" };
  if (f.status === "locked") return { text: "PDF is locked — fill it by hand", tone: "amber" };
  if (f.status === "no_pdf") return null;
  if (f.status === "error") return { text: `Couldn't fill: ${String(f.error || "").slice(0, 60)}`, tone: "rose" };
  return null;
}
export const chipHue = (kind, mode) => (KIND[kind] || KIND.send).hue[mode === "light" ? "light" : "dark"];
export const isOverdue = (t, now = Date.now()) => !!(t?.due && new Date(`${t.due}T23:59:59`).getTime() < now);

export function taskLines(rows, max = 12) {
  const hide = hiddenDupes(rows);
  const all = (rows || []).flatMap((r) => shownTasks(r, hide).map((t) => ({ r, t })));
  if (!all.length) return [];
  const out = [`MAIL TASKS: ${all.length} open (Mail › Board tags; each is a Gantt task)`];
  for (const { r, t } of all.slice(0, max)) {
    const who = r.vendor_name || r.counterpart_name || r.counterpart_email || "?";
    out.push(`  - ${KIND[t.kind].label.toUpperCase()} · ${who} · ${t.what}${chipDetail(t) ? ` · ${chipDetail(t)}` : ""}`);
  }
  if (all.length > max) out.push(`  … +${all.length - max} more`);
  return out;
}
