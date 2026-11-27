
import { poTimeline } from "./poTimeline.js";
import { LEAD_FALLBACK } from "./vendorLeads.js";
import { invoiceOf, hiddenDupes, shownTasks, KIND, chipDetail, isOverdue, invoiceState, invoiceAskText } from "./mailTasks.js";
import { CARD_ID } from "./poBuild.js";
import { PO_ORDERED_STATUSES } from "./supplyOrders.js";
import { vendorInbound } from "./inbound.js";
import { stepChoices } from "./statusSet.js";

export { invoiceOf };

export const DAY = 86400000;
export const QUIET_DAYS = 3;
export const ORDER_LATE_DAYS = 1;
export const SOON_DAYS = 7;
export const ESTIMATE_WORDS = ["estimate", "assumed", "not quoted", "pending", "needs quote", "bom-derived"];
export const PREPAY_WORDS = ["prepay", "pre-pay", "prepayment", "credit card", "by card", "card /", "checkout", "100%"];
export const OPEN_ACCOUNT_WORDS = ["net 15", "net 30", "net 45", "net 60", "invoiced", "open account", "approved for"];
const PENDING_ACCOUNT = /on credit approval|once approved|until approved|prepay otherwise|otherwise prepay/i;
const currentNote = (note) => String(note || "").split(/\b(?:previous(?:ly)?|prior|was|old)\b\s*[:(]/i)[0];

export const RUN1_STEPS = [
  { key: "quote", label: "Quote" },
  { key: "account", label: "Account" },
  { key: "po", label: "PO sent" },
  { key: "confirmed", label: "Confirmed" },
  { key: "paid", label: "Paid" },
  { key: "shipped", label: "Shipped" },
  { key: "landed", label: "Landed" },
];

export const GROUPS = [
  { key: "you", label: "Needs you", tone: "rose" },
  { key: "stalled", label: "Stalled — nudge them", tone: "amber" },
  { key: "moving", label: "Moving — their turn", tone: "teal" },
  { key: "landed", label: "Landed", tone: null },
];

const esc = (w) => w.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const ESTIMATE = new RegExp(`\\b(${ESTIMATE_WORDS.map(esc).join("|")})\\b`, "i");
const PREPAY = new RegExp(PREPAY_WORDS.map(esc).join("|"), "i");
const OPEN_ACCOUNT = new RegExp(`\\b(${OPEN_ACCOUNT_WORDS.map(esc).join("|")})\\b`, "i");
const openAccount = (terms) => OPEN_ACCOUNT.test(terms) && !PENDING_ACCOUNT.test(terms);
const OURS = /^\s*(us|we|hendra|dylan|tenplus)\b/i;
const day0 = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const dayOf = (s) => (s ? day0(new Date(String(s).slice(0, 10) + "T00:00:00")) : null);
const money = (n, c = "USD") => `${c || "USD"} ${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const fmtDay = (t) => new Date(t).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const agoDays = (iso, now) => (iso ? Math.floor((now - new Date(iso).getTime()) / DAY) : null);
export const agoText = (d) => (d == null ? "" : d <= 0 ? "today" : `${d} d`);
const firstName = (s) => { const w = String(s || "").trim().split(/\s+/); return /,$/.test(w[0] || "") && w[1] ? w[1] : w[0] || ""; };
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function ballOf(threads, now = Date.now()) {
  const open = (threads || []).filter((t) => t && t.status === "open" && t.whose_turn !== "none")
    .sort((a, b) => new Date(b.last_message_at) - new Date(a.last_message_at));
  const us = open.filter((t) => t.whose_turn === "us");
  const them = open.filter((t) => t.whose_turn === "them");
  const dated = (p) => p && p.by_date && !Number.isNaN(Date.parse(p.by_date + "T00:00:00Z"));
  const ours = them.flatMap((t) => (t.promised || []).filter((p) => dated(p) && OURS.test(p.who || "")).map((p) => ({ t, p })))
    .sort((a, b) => a.p.by_date.localeCompare(b.p.by_date))[0] || null;
  const lead = us[0] || ours?.t || them[0] || null;
  if (!lead) return { kind: "none", thread: null, days: null, more: 0 };
  const days = agoDays(lead.last_message_at, now);
  const today = new Date(new Date(now).toISOString().slice(0, 10) + "T00:00:00Z").getTime();
  const waitingTill = them.flatMap((t) => (t.promised || []).filter((p) => !OURS.test(p?.who || ""))).map((p) => p?.by_date && Date.parse(p.by_date + "T00:00:00Z")).filter((d) => d >= today).sort((a, b) => a - b)[0] || null;
  const kind = us.length || ours ? "you" : days > QUIET_DAYS && !waitingTill ? "quiet" : "them";
  return { kind, thread: lead, days, more: open.length - 1, ...(!us.length && ours ? { promise: { what: ours.p.what, by_date: ours.p.by_date } } : {}), ...(waitingTill && kind === "them" ? { till: waitingTill } : {}) };
}

const step = (k, tip) => ({ k, tip });

const pay = (r) => `Pay ${money(r.amount, r.currency)}`;
const inv = (r) => (r?.id ? { invoice_id: r.id } : {});
const taskBy = (t, now) => (t.due ? `${isOverdue(t, now) ? "Was due" : "Due"} ${fmtDay(dayOf(t.due))}` : `Asked ${agoText(agoDays(t.at, now))}`);
export const NEXT_RULES = [
  { key: "on_hold", rule: "A Purchasing flag starting “On hold” → On hold, nothing to chase until its ✕ lifts it", yours: false,
    when: (c) => !!c.hold,
    make: (c) => ({ text: "On hold", by: String(c.hold.message).replace(/^\s*on hold\s*[—:–-]?\s*/i, "").slice(0, 90) || "Until the flag is lifted", tone: null, action: null }) },
  { key: "off_recipe", rule: "A PO is out to a vendor the run's recipe no longer uses (its item moved to another supplier) → Keep it or cancel it on Purchasing", yours: true,
    when: (c) => !!c.offRecipe && !!c.po && ["sent", "confirmed"].includes(c.po.status),
    make: (c) => ({ text: `Keep or cancel ${c.po.po_number}`, by: "Not in Run 1's recipe any more", tone: "amber", action: null, mine: true }) },
  { key: "bank_check", rule: "An email says their bank details changed → Check them by phone (on a number you already had) before paying anything", yours: true, mail: true,
    when: (c) => !!c.bankTask,
    make: () => ({ text: "Check their new bank details by phone", by: "Before any payment", tone: "rose", action: "task", mine: true }) },
  { key: "po_late", rule: `No PO, and its order-by date is ${ORDER_LATE_DAYS === 1 ? "tomorrow" : `${ORDER_LATE_DAYS} days away`} or past → Send the PO`, yours: true,
    when: (c) => c.poStep.k === "l",
    make: (c) => ({ text: "Send the PO", by: `Order by ${fmtDay(c.tl.orderBy)}${c.tl.daysToOrderBy < 0 ? ` — ${-c.tl.daysToOrderBy} d late` : c.tl.daysToOrderBy === 0 ? " — today" : c.tl.daysToOrderBy === 1 ? " — tomorrow" : ""}`, tone: "rose", action: "order", mine: true }) },
  { key: "pay_overdue", rule: "An invoice is past its due date → Pay it", yours: true,
    when: (c) => !!c.overdue,
    make: (c) => ({ text: pay(c.overdue), by: `Overdue since ${fmtDay(dayOf(c.overdue.due_date))}`, tone: "rose", action: "pay", mine: true, ...inv(c.overdue) }) },
  { key: "pay_today", rule: "An invoice is due today → Pay it", yours: true,
    when: (c) => !!c.dueToday,
    make: (c) => ({ text: pay(c.dueToday), by: "Due today", tone: "rose", action: "pay", mine: true, ...inv(c.dueToday) }) },
  { key: "pay_no_invoice", rule: "An email asks you to pay and there is no invoice at all (not a card payment) → Ask for the invoice first: no payment without one (a reply in the thread, like Nudge)", yours: true, mail: true,
    when: (c) => !!c.payTask && invoiceState(c.payTask) === "missing",
    make: (c) => ({ text: `Ask ${firstName(c.who) || "them"} for the invoice${c.payTask.amount ? ` (${money(c.payTask.amount, c.payTask.currency)})` : ""}`, by: "Before paying", tone: "amber", action: "invoice", mine: true, thread_id: c.payTask.thread_id || null, lead: invoiceAskText(c.payTask, c.who) }) },
  { key: "pay_asked", rule: "An email asks you to pay and Finance has no invoice for it → Pay it (the tag says if the wire details are in the email)", yours: true, mail: true,
    when: (c) => !!c.payTask,
    make: (c) => ({ text: `Pay${c.payTask.amount ? ` ${money(c.payTask.amount, c.payTask.currency)}` : ""} — ${c.payTask.what}`, by: taskBy(c.payTask, c.now), tone: isOverdue(c.payTask, c.now) ? "rose" : "amber", action: "task", mine: true }) },
  { key: "task", rule: "An email asked you to sign, send, approve, send a PO, schedule or arrange shipping → Do it (✓ ticks its Gantt task)", yours: true, mail: true,
    when: (c) => !!c.task,
    make: (c) => ({ text: `${KIND[c.task.kind].label}: ${c.task.what}`, by: taskBy(c.task, c.now), tone: isOverdue(c.task, c.now) ? "rose" : "amber", action: "task", mine: true }) },
  { key: "reply", rule: "A conversation is your turn, or you promised them something by a date → Reply (what you owe them, or what you promised and by when)", yours: true, mail: true,
    when: (c) => c.ball.kind === "you",
    make: (c) => (c.ball.promise
      ? { text: c.ball.promise.what, by: `You said by ${fmtDay(dayOf(c.ball.promise.by_date))}`, tone: dayOf(c.ball.promise.by_date) <= c.today ? "rose" : "amber", action: "reply", mine: true }
      : { text: c.askUs ? c.askUs.what : `Reply to ${firstName(c.who)}`, by: `Waiting ${agoText(c.ball.days)}`, tone: c.ball.days > 1 ? "rose" : "amber", action: "reply", mine: true }) },
  { key: "move", rule: "Its goods were delivered somewhere other than the production site (the Company profile's ship-to) and no transfer to the site covers them yet → Move them there: book the pickup, then add it on Inventory & Freight as a shipment from that place to the site, naming the supplier in its notes", yours: true,
    when: (c) => c.ib.stage === "elsewhere",
    make: (c) => ({ text: `Move it to ${c.site || "the production site"}`, by: `At ${c.ib.at}${c.ib.awayOn != null ? ` since ${fmtDay(c.ib.awayOn)}` : ""}`, tone: "amber", action: null, mine: true }) },
  { key: "pay_soon", rule: `An invoice is due within ${SOON_DAYS} days → Pay it`, yours: true,
    when: (c) => !!(c.pending.length && c.pending[0].due_date && dayOf(c.pending[0].due_date) - c.today <= SOON_DAYS * DAY),
    make: (c) => ({ text: pay(c.pending[0]), by: `Due ${fmtDay(dayOf(c.pending[0].due_date))}`, tone: "amber", action: "pay", mine: true, ...inv(c.pending[0]) }) },
  { key: "po_soon", rule: `No PO, order-by date within ${SOON_DAYS} days → Send the PO`, yours: true,
    when: (c) => c.poStep.k === "t" && c.tl?.daysToOrderBy != null && c.tl.daysToOrderBy <= SOON_DAYS,
    make: (c) => ({ text: "Send the PO", by: `Order by ${fmtDay(c.tl.orderBy)}`, tone: "amber", action: "order", mine: true }) },
  { key: "po_draft", rule: "The PO is drafted but not sent → Send it", yours: true,
    when: (c) => c.poStep.k === "p",
    make: (c) => ({ text: `Send ${c.po.po_number}`, by: "Drafted, not sent", tone: "amber", action: "order", mine: true }) },
  { key: "nudge", rule: `Their turn and quiet more than ${QUIET_DAYS} days → Nudge them (a follow-up written from what they owe you)`, yours: false, mail: true,
    when: (c) => c.ball.kind === "quiet",
    make: (c) => ({ text: `Nudge ${firstName(c.who)}${c.askThem ? ` — ${c.askThem.what}` : ""}`, by: `Quiet ${agoText(c.ball.days)}`, tone: "amber", action: "nudge" }) },
  { key: "sign_form", rule: "Their account form is ready to sign, nothing has landed and nothing is paid yet → Sign and send it (or prepay, when their terms say prepay until the account is approved)", yours: true,
    when: (c) => c.account.k === "p" && c.landed.k !== "d" && c.paid.k !== "d" && /ready to sign|not started/.test(c.account.tip),
    make: (c) => (PREPAY.test(c.terms)
      ? { text: "Prepay the order, or sign and send the account form", by: "Before they ship", tone: "amber", action: null, mine: true }
      : { text: "Sign and send the account form", by: "Before their first invoice", tone: "amber", action: null, mine: true }) },
  { key: "wait_them", rule: `Their turn, heard from in the last ${QUIET_DAYS} days → Wait (what they owe you, if anything)`, yours: false, mail: true,
    when: (c) => c.ball.kind === "them",
    make: (c) => ({ text: c.askThem ? `Waiting: ${c.askThem.what}` : `Waiting on ${firstName(c.who)}`, by: `Their turn · ${agoText(c.ball.days)}`, tone: null, action: "nudge" }) },
  { key: "wait_confirm", rule: "The PO is sent, not confirmed → Wait for their confirmation", yours: false,
    when: (c) => c.confirmed.k === "p",
    make: (c) => ({ text: "Their order confirmation", by: c.confirmed.tip.replace(/^.*?sent /, "Sent "), tone: null, action: null }) },
  { key: "pay_later", rule: `An invoice is open, due later than ${SOON_DAYS} days → Pay it by its date`, yours: false,
    when: (c) => c.pending.length > 0,
    make: (c) => ({ text: pay(c.pending[0]), by: c.pending[0].due_date ? `Due ${fmtDay(dayOf(c.pending[0].due_date))}` : "No due date", tone: null, action: "pay", ...inv(c.pending[0]) }) },
  { key: "in_transit", rule: "On its way to the production site (or a transfer from where it landed is booked) → Nothing to do until it lands", yours: false,
    when: (c) => c.landed.k === "p",
    make: (c) => ({
      text: c.ib.at && c.ib.stage === "waiting" ? `Pickup from ${c.ib.at} booked` : `In transit${c.site ? ` to ${c.site}` : ""}`,
      by: c.ib.eta != null ? `ETA ${fmtDay(c.ib.eta)}${c.ib.etaFirm ? "" : " (est.)"}` : "No ETA yet", tone: null, action: null }) },
  { key: "landed", rule: "Landed → Nothing to do", yours: false,
    when: (c) => c.landed.k === "d",
    make: () => ({ text: "Landed", by: "Nothing to do", tone: null, action: null }) },
  { key: "nothing", rule: "None of the above → Nothing open", yours: false, mail: true,
    when: () => true,
    make: () => ({ text: "Nothing open", by: "—", tone: null, action: null }) },
];

export const STEP_RULES = {
  quote: `Done when every Run 1 item has a price whose note (leaving out its history — "Previous: …") doesn't say ${ESTIMATE_WORDS.map((w) => `"${w}"`).join(", ")}. In progress when one is still an estimate; not yet when an item has no price. For a vendor outside the recipe (CanSupply, the co-packer), a quote or price sheet on its card, or prices on file that aren't estimates (Good Spring's tolling, batch fee and packaging).`,
  account: `Done when the credit application is on file or approved, the terms say ${OPEN_ACCOUNT_WORDS.slice(1, 5).map((w) => `"${w}"`).join(", ")}… (an open account — a card named only as a way to pay doesn't make it prepay), or the card has terms. In progress while the application is ready to sign, submitted or in progress. Not needed when the terms say ${PREPAY_WORDS.slice(0, 5).map((w) => `"${w}"`).join(", ")}… Not yet when the terms are TBD.`,
  po: `Done once the PO is sent, confirmed or received, or marked "Ordered" (bought another way). In progress while it is only a draft. Late from ${ORDER_LATE_DAYS} day before its order-by date (production date − lead time − 7 days, the PO timing chart's rule). "No PO needed" marks every later step not needed.`,
  confirmed: "Done when the PO is confirmed or received (or marked Ordered). In progress while it is sent and unconfirmed.",
  paid: "Late when an open invoice is past its due date; in progress while one is open; done when an invoice is paid, the order was marked Ordered, or the goods were received.",
  shipped: "Done once a shipment is moving, delivered or received (Inventory & Freight), or the PO is received; a shipment not yet moving reads Waiting to ship. The same state Purchasing's Run 1 inbound chart draws. Not needed for the co-packer of record (Finance setting copacker_vendor_id) — the cans are made there.",
  landed: "Done when the shipment is delivered or received at the production site, or the PO is received. The site is the Company profile's ship-to: a shipment's ship-to counts when it carries the site's street number and ZIP, or its name; a blank ship-to counts. Delivered anywhere else (Quartz) is in progress — “At Quartz · to move” — until a transfer covers it: a shipment to the site from that place (the vendor whose id its ship-to names, e.g. Quartz) whose items carry the supplier's codes or whose notes name the supplier. The transfer booked = pickup booked, moving = in transit, delivered = landed. In progress while in transit (with the ETA).",
};

export const BALL_RULES = [
  { kind: "you", rule: "You — any open conversation with them is your turn (Mail › Board decides whose turn it is from each new email), or you promised them something by a date (“I'll confirm by Friday”) even if your last email also asked them a question." },
  { kind: "them", rule: `Them — it's their turn and they wrote within the last ${QUIET_DAYS} days.` },
  { kind: "quiet", rule: `Only their newest conversation counts. Quiet — their turn, and nothing for more than ${QUIET_DAYS} days, unless they named a later date (a promise "by" a day still ahead): then it's Them until that day.` },
  { kind: "none", rule: "Nothing open — no conversation with them waiting on anyone (their newest one closed the loop), or none on the Board yet; put one on with “+ Run 1” if it belongs to them." },
];

export const SCOPE_RULES = {
  all: "Hendra's Status: every Run 1 supplier, every rule.",
  inbox: "Anyone else's Status: only the Run 1 suppliers your own mailbox has a conversation with. The next move comes only from your email (the rules marked “from your email”); a late step, a PO to send or an invoice to pay is Hendra's and never puts a row under Needs you.",
};

export const GROUP_RULES = {
  you: "the next move is yours (send a PO, pay, reply, sign) or any step is late",
  stalled: `their turn and quiet more than ${QUIET_DAYS} days`,
  moving: "their turn, heard from recently — or nothing to do yet",
  landed: "the goods are at the production site (the Company profile's ship-to) and nothing of yours is open",
};

export const WRITES = [
  { action: "status_set", what: "A step set by hand — click its circle and pick: PO sent and Confirmed write the PO's status (as Purchasing's does) or the Ordered / No PO needed mark; Shipped and Landed write the vendor's shipment on Inventory & Freight (made from its PO if there is none), and Landed at the production site receives it into stock — so the Gantt's Run 1 inbound, Inventory & Freight, Purchasing, /brief and an email's Arrange shipping tag all follow. Paid opens Finance's Mark paid form" },
  { action: "status_mark", what: "“Ordered” / “No PO needed” on a supplier (with Undo) — the same record the Dashboard and Purchasing read" },
  { action: "flag_delete", what: "Deleting a Purchasing flag (its ✕)" },
  { action: "link", what: "Putting a conversation on Run 1 (“+ Run 1”) or taking it off" },
  { action: "task_done", what: "✓ on an email task — ticks its Gantt task too (the Dashboard and the vendor card show it done)" },
  { action: "task_dismiss", what: "✕ on an email task (not a task) — deletes the Gantt task Mail made for it" },
  { action: "ask_dismiss", what: "✕ on a “You: …” / “Them: …” open ask — removes that line from the conversation (a newer email can raise it again)" },
];
export const NEVER = [
  "Send email — Reply and Nudge open a Gmail draft; only your Send button sends, and the build fails if anything else can",
  "Change a PO, a shipment, a price, an invoice, a payment or any money record on its own — a PO's or shipment's status moves only when you pick it on a step, and “Mark paid…” opens Finance's own payment form, where you confirm it",
  "Keep a bank, routing, IBAN or card number from an email — the tag says “wire details in the email”",
  "Show anyone a mailbox but their own",
  "Decide for you — it reads the records; Gmail and the OS stay the source of truth",
];

export function supplierRow({ card, codes, prices, po, mark, invoices, shipments, threads, timeline, isCopacker, now, inboxOnly = false, site = null, others = [] }) {
  const today = day0(now);
  const terms = String(card.payment_terms || "").trim();
  const docs = (card.documents || []);

  let quote;
  if (codes.length) {
    const priced = codes.map((c) => {
      const rows = prices.filter((p) => p.product_code === c);
      if (!rows.length) return "none";
      return rows.some((p) => !ESTIMATE.test(currentNote(p.note))) ? "real" : "estimate";
    });
    quote = priced.every((x) => x === "real") ? step("d", "Every Run 1 item priced from a quote")
      : priced.some((x) => x === "none") ? step("t", "No price on file for an item") : step("p", "A price is still an ESTIMATE");
  } else {
    const sheet = docs.find((x) => /quote|pricing/i.test(x.type || "") && x.status !== "expired") || (card.price_tiers && card.price_tiers.length);
    const real = prices.filter((p) => !ESTIMATE.test(currentNote(p.note)));
    quote = sheet ? step("d", (sheet.title || "Price tiers on the card"))
      : real.length ? step("d", `${real.length} price${real.length === 1 ? "" : "s"} on file`)
      : step("t", "No quote on file");
  }

  const app = docs.find((x) => x.type === "credit_application");
  let account;
  if (app) account = ["approved", "on_file"].includes(app.status) ? step("d", `Credit application ${app.status.replace("_", " ")}`)
    : step("p", `Credit application ${String(app.status || "").replace(/_/g, " ")}`);
  else if (openAccount(terms)) account = step("d", terms.slice(0, 90));
  else if (PREPAY.test(terms)) account = step("n", terms.slice(0, 90) || "Prepay — no account");
  else if (!terms || /^tbd$/i.test(terms)) account = step("t", "Terms TBD");
  else account = step("d", terms.slice(0, 90));

  const notNeeded = mark?.kind === "not_needed";
  const ordered = mark?.kind === "ordered";
  const tl = timeline || null;
  const poSent = po && ["sent", "confirmed", "received"].includes(po.status);

  let poStep;
  if (notNeeded) poStep = step("n", "No PO needed");
  else if (poSent || ordered) poStep = step("d", po ? `${po.po_number} · ${po.status}` : "Ordered without a PO");
  else if (po?.status === "draft") poStep = step("p", `${po.po_number} drafted, not sent`);
  else if (tl && tl.daysToOrderBy != null && tl.daysToOrderBy <= ORDER_LATE_DAYS) poStep = step("l", `No PO — order by ${fmtDay(tl.orderBy)}`);
  else poStep = step("t", tl?.orderBy ? `Order by ${fmtDay(tl.orderBy)}` : "No PO yet");

  let confirmed;
  if (notNeeded) confirmed = step("n", "No PO needed");
  else if (ordered || (po && ["confirmed", "received"].includes(po.status))) confirmed = step("d", po ? `${po.po_number} confirmed` : "Ordered");
  else if (po?.status === "sent") confirmed = step("p", `${po.po_number} sent ${fmtDay(dayOf(po.order_date) ?? today)}, not confirmed`);
  else confirmed = step("t", "Not confirmed");

  const pending = invoices.filter((r) => r.status === "pending").sort((a, b) => String(a.due_date || "9").localeCompare(String(b.due_date || "9")));
  const overdue = pending.find((r) => r.due_date && dayOf(r.due_date) < today);
  const dueToday = pending.find((r) => r.due_date && dayOf(r.due_date) === today);
  let paid;
  if (notNeeded) paid = step("n", "Nothing to pay");
  else if (overdue) paid = step("l", `Invoice ${overdue.invoice_number || ""} ${money(overdue.amount, overdue.currency)} was due ${fmtDay(dayOf(overdue.due_date))}`.replace(/\s+/g, " "));
  else if (pending.length) paid = step("p", `Invoice ${money(pending[0].amount, pending[0].currency)}${pending[0].due_date ? ` due ${fmtDay(dayOf(pending[0].due_date))}` : ""}`);
  else if (invoices.some((r) => r.status === "paid") || ordered || po?.status === "received") paid = step("d", "Paid");
  else paid = step("t", PREPAY.test(terms) && account.k !== "d" ? "Prepay — no invoice yet" : "Not invoiced yet");

  const ib = vendorInbound({ po, ordered, shipments, site, supplier: { id: card.id, name: card.name, codes }, others });
  const ship = ib.ship;
  let shipped, landed;
  if (isCopacker || notNeeded) { shipped = step("n", "Not shipped — made there"); landed = step("n", "Not shipped — made there"); }
  else {
    const etaTxt = ib.eta != null ? ` · ETA ${fmtDay(ib.eta)}${ib.etaFirm ? "" : " (est.)"}` : "";
    const awayTxt = ib.at ? `Delivered to ${ib.at}${ib.awayOn != null ? ` ${fmtDay(ib.awayOn)}` : ""}` : null;
    shipped = awayTxt ? step("d", awayTxt)
      : ib.stage === "moving" || ib.stage === "landed" ? step("d", ship ? `${ship.carrier || "Shipped"} ${ship.tracking_number || ""}`.trim() : "Shipped")
        : ship ? step("p", `Waiting to ship${etaTxt}`) : step("t", "Not shipped");
    landed = ib.stage === "landed" ? step("d", `${ib.landedOn != null ? `Landed ${fmtDay(ib.landedOn)}` : "Landed"}${ib.at ? ` — moved from ${ib.at}` : ""}`)
      : ib.stage === "elsewhere" ? step("p", `At ${ib.at} · to move to ${site?.short || "the production site"}`)
        : ib.at && ib.stage === "waiting" ? step("p", `Pickup from ${ib.at} booked${etaTxt}`)
          : ib.stage === "moving" ? step("p", `In transit${ib.at ? ` from ${ib.at}` : ""}${etaTxt}`) : step("t", "Not landed");
  }

  const choices = stepChoices({ po, mark, ib, isCopacker, site, pending });
  const steps = [quote, account, poStep, confirmed, paid, shipped, landed].map((s, i) => ({ ...s, key: RUN1_STEPS[i].key, set: choices[RUN1_STEPS[i].key] }));
  const convos = (threads || []).filter((t) => t.status === "open" || t.status === "done")
    .sort((a, b) => new Date(b.last_message_at) - new Date(a.last_message_at));
  const liveOnly = convos[0]?.status === "open" ? [convos[0]] : [];
  const ball = ballOf(liveOnly, now);

  const askUs = (ball.thread?.open_asks || []).find((a) => a.by === "us");
  const askThem = (ball.thread?.open_asks || []).find((a) => a.by === "them");
  const person = ball.thread?.counterpart_name;
  const who = person && !/@|\.(com|net|org|io|co|ca|example)\b/i.test(person) ? person : card.name;
  const open = liveOnly;
  const hide = hiddenDupes(open);
  const tasks = open.flatMap((t) => shownTasks(t, hide).map((x) => ({ ...x, thread_id: t.thread_id })));
  const bankTask = tasks.find((t) => t.kind === "bank_change") || null;
  const payTask = tasks.find((t) => t.kind === "pay" && !t.invoice_id) || null;
  const task = tasks.find((t) => t.kind !== "pay" && t.kind !== "bank_change") || null;
  const hold = (card.flags || []).find((f) => /^\s*on hold\b/i.test(f.message || "")) || null;
  const offRecipe = !!card.offRecipe;
  const ibc = isCopacker || notNeeded ? { ...ib, stage: "n/a", at: null } : ib;
  const c = { terms, poStep, tl, po, paid, overdue, dueToday, pending, today, now, ball, askUs, askThem, who, account, confirmed, landed, bankTask, payTask, task, hold, offRecipe, ib: ibc, site: site?.short || null };
  const fired = (inboxOnly ? NEXT_RULES.filter((r) => r.mail) : NEXT_RULES).find((r) => r.when(c));
  const next = { ...fired.make(c), rule: fired.key, mine: !!fired.yours };

  const late = !inboxOnly && steps.some((s) => s.k === "l");
  const group = hold && !next.mine ? "moving"
    : landed.k === "d" && !late && !next.mine ? "landed"
    : late || next.mine ? "you"
      : ball.kind === "quiet" ? "stalled" : "moving";

  return {
    id: card.id, name: card.name || card.id, what: card.what || "", offRecipe,
    steps, ball: { kind: ball.kind, days: ball.days, more: ball.more, thread: ball.thread },
    threads: convos.map((t) => ({ ...t, live: liveOnly[0] === t })),
    tasks,
    next, group,
    facts: {
      po: po ? { number: po.po_number, status: po.status, total: po.subtotal != null ? money(po.subtotal, po.currency) : null, order_date: po.order_date, delivery_by: po.delivery_by, link: po.drive_link || null } : null,
      mark: mark?.kind || null,
      invoices: pending.map((r) => ({ id: r.id || null, number: r.invoice_number, amount: money(r.amount, r.currency), value: Number(r.amount) || 0, currency: r.currency || "USD", due: r.due_date, overdue: !!(r.due_date && dayOf(r.due_date) < today) })),
      shipment: ship ? { id: ship.id || null, carrier: ib.carrier, status: ship.carrier_status || ship.status, eta: ship.eta, eta_source: ib.etaSource, tracking: ship.tracking_number, url: ib.url } : null,
      inbound: ib.stage, at: ib.at, transfer: ib.transfer,
      terms, account: account.tip,
      lead: tl ? tl.lead : null, orderBy: tl?.orderBy ?? null,
      prices: prices.slice(0, 3).map((p) => String(p.note || "").slice(0, 120)),
      flags: card.flags || [],
    },
  };
}

const urgency = (r) => (r.steps.some((s) => s.k === "l") ? 0 : r.next.tone === "rose" ? 1 : r.next.tone === "amber" ? 2 : 3);
export function sortRows(rows) {
  const g = Object.fromEntries(GROUPS.map((x, i) => [x.key, i]));
  return [...rows].sort((a, b) => g[a.group] - g[b.group] || urgency(a) - urgency(b) || (b.ball.days ?? -1) - (a.ball.days ?? -1) || a.name.localeCompare(b.name));
}

export const cardIdOf = (v) => CARD_ID[v] || v;

export function offRecipeVendors(pos = [], runCodes = {}) {
  const out = new Set();
  for (const p of pos || []) {
    const id = cardIdOf(p.vendor_id);
    if (id && ["sent", "confirmed"].includes(p.status) && !runCodes[id]) out.add(id);
  }
  return [...out];
}

export { COPACKER_SETTING } from "./runCost.js";
export function run1Suppliers({ bom = [], mix = {}, pos = [], retired = new Set(), copackerId = null }) {
  const runCodes = {}, ingredients = {};
  for (const b of bom || []) {
    if (!(Number(mix[b.sku_id]) > 0) || !b.vendor_id) continue;
    (runCodes[b.vendor_id] ||= new Set()).add(b.cost_code);
    (ingredients[b.vendor_id] ||= new Set()).add(String(b.ingredient || "").replace(/\s*\(.*?\)\s*/g, " ").trim());
  }
  runCodes.cansupply ||= new Set();
  if (copackerId) runCodes[copackerId] ||= new Set();
  for (const k of Object.keys(runCodes)) runCodes[k] = [...runCodes[k]].filter(Boolean);
  const offRecipe = new Set(offRecipeVendors(pos, runCodes));
  for (const id of offRecipe) runCodes[id] = [];
  for (const id of retired) delete runCodes[id];
  return { runCodes, ingredients, offRecipe };
}

export function run1Pulse({ cards, runCodes, prices, pos: rawPos, marks: rawMarks, invoices, shipments: rawShips, threads, leads, target, now = Date.now(), copackerId = null, site = null, inboxOnly = false }) {
  const pos = (rawPos || []).map((p) => ({ ...p, vendor_id: cardIdOf(p.vendor_id) }));
  const marks = (rawMarks || []).map((m) => ({ ...m, vendor_id: cardIdOf(m.vendor_id) }));
  const shipments = (rawShips || []).map((x) => ({ ...x, vendor_id: cardIdOf(x.vendor_id) }));
  const mailed = new Set((threads || []).map((t) => t.vendor_id).filter(Boolean));
  const vendorIds = Object.keys(runCodes).filter((id) => !inboxOnly || mailed.has(id));
  const leadOf = Object.fromEntries((leads || []).map((l) => [l.vendor_id, l]));
  const tl = poTimeline({
    vendors: vendorIds.filter((v) => v !== copackerId).map((id) => ({ id, name: cards[id]?.name || id, lead: leadOf[id]?.lead_days ?? LEAD_FALLBACK[id] ?? 30, codes: runCodes[id] || [] })),
    copacker: copackerId ? { id: copackerId, name: cards[copackerId]?.name || copackerId, lead: leadOf[copackerId]?.lead_days ?? LEAD_FALLBACK[copackerId] ?? 14 } : null,
    pos, marks, shipments, target, today: now, site,
  });
  const tlOf = Object.fromEntries((tl.rows || []).map((r) => [r.id, r]));
  const latestPo = (id) => (pos || []).filter((p) => p.vendor_id === id && p.status !== "cancelled")
    .sort((a, b) => (PO_ORDERED_STATUSES.includes(b.status) - PO_ORDERED_STATUSES.includes(a.status)) || String(b.created_at || "").localeCompare(String(a.created_at || "")))[0] || null;
  const rows = vendorIds.map((id) => {
    const card = { id, name: id, ...(cards[id] || {}) };
    return supplierRow({
      card, codes: runCodes[id] || [],
      prices: (prices || []).filter((p) => p.vendor_id === id),
      po: latestPo(id),
      mark: (marks || []).find((m) => m.vendor_id === id) || null,
      invoices: (invoices || []).filter((r) => invoiceOf(card, r)),
      shipments: (shipments || []).filter((s) => s.vendor_id === id),
      threads: (threads || []).filter((t) => t.vendor_id === id),
      timeline: tlOf[id] || null,
      isCopacker: !!copackerId && id === copackerId,
      now, inboxOnly, site, others: shipments,
    });
  });
  const linked = (threads || []).filter((t) => t.pipeline === "run1" && (!t.vendor_id || !runCodes[t.vendor_id]) && t.status === "open")
    .map((t) => ({ ...ballOf([t], now), thread: t, tasks: shownTasks(t).map((x) => ({ ...x, thread_id: t.thread_id })) }));
  return { ...summarize(sortRows(rows), linked, { target, now, inboxOnly }), copacker: copackerId, site: site?.short || null };
}

export function summarize(rows, linked, { target, now, inboxOnly = false }) {
  const count = (g) => rows.filter((r) => r.group === g).length;
  const toPay = inboxOnly ? [] : rows.flatMap((r) => r.facts.invoices.filter((i) => i.overdue || (i.due && dayOf(i.due) - day0(now) <= SOON_DAYS * DAY)).map((i) => ({ who: r.name, ...i })));
  const tgt = dayOf(target);
  return {
    rows, linked, scope: inboxOnly ? "inbox" : "all",
    counts: { you: count("you"), stalled: count("stalled"), moving: count("moving"), landed: count("landed"), total: rows.length },
    toPay,
    target, daysLeft: tgt != null ? Math.round((tgt - day0(now)) / DAY) : null,
  };
}

export function nudgeText(row) {
  const t = row?.ball?.thread;
  const ask = (t?.open_asks || []).find((a) => a.by === "them");
  const name = firstName(t?.counterpart_name) || "there";
  return `Hi ${name},\n\nJust checking in${ask ? ` on ${ask.what.replace(/\.$/, "")}` : ""} — could you let us know where this stands?\n\nThanks,\nHendra`;
}

export function briefLines(p, max = 12) {
  const out = [`RUN 1 PULSE: ${p.counts.you} need you · ${p.counts.stalled} stalled · ${p.counts.moving} moving · ${p.counts.landed} landed`];
  for (const r of p.rows.filter((x) => x.group === "you" || x.group === "stalled").slice(0, max)) {
    out.push(`  - ${r.group === "you" ? "YOU" : "NUDGE"} · ${r.name} · ${r.next.text} · ${r.next.by}`);
    for (const t of (r.tasks || []).filter((x) => r.next.text.indexOf(x.what) < 0).slice(0, 3)) out.push(`      tag: ${KIND[t.kind].label} — ${t.what}${chipDetail(t) ? ` (${chipDetail(t)})` : ""}`);
  }
  for (const l of p.linked.filter((x) => x.kind === "you" || x.kind === "quiet")) out.push(`  - ${l.kind === "you" ? "YOU" : "NUDGE"} · ${l.thread.counterpart_name || l.thread.subject} · ${l.thread.last_said || l.thread.subject}`);
  return out;
}
