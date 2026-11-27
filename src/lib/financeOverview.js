import { ageOf, STALE_AFTER_DAYS } from "./financeStatements.js";

const money = (n, dp = 0) => `${n < 0 ? "-" : ""}$${(dp ? Math.abs(Number(n) || 0) : Math.round(Math.abs(Number(n) || 0))).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
const DAY = 86400000;
const dayOf = (iso) => (iso ? new Date(String(iso).slice(0, 10) + "T00:00:00") : null);

export function financeAlerts({
  today = new Date(),
  signals = [],
  reading = null,
  invoices = [],
  coverage = null,
  bsGap = null,
  toExplain = null,
  needsBankLine = 0,
  bankNoReceipt = 0,
  deckChanged = [],
  lateFunding = [],
  bankGap = null,
} = {}) {
  const out = [];
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  for (const s of signals) {
    if (s.severity !== "critical" && s.severity !== "warning") continue;
    const [first, ...rest] = String(s.msg).split(/\.\s+/);
    out.push({ key: `signal|${s.msg}`, tone: s.severity === "critical" ? "rose" : "amber",
      title: first.replace(/\.$/, ""), sub: rest.join(". ").replace(/\.$/, ""), where: "Plan › Budget", target: "budget" });
  }

  const overdue = invoices.filter((r) => r.due_date && dayOf(r.due_date) < t0);
  const soon = invoices.filter((r) => r.due_date && dayOf(r.due_date) >= t0 && (dayOf(r.due_date) - t0) / DAY <= 7);
  const amt = (r) => Number(r.amount_usd ?? r.amount ?? 0);
  if (overdue.length) {
    const worst = overdue.reduce((a, b) => (dayOf(a.due_date) < dayOf(b.due_date) ? a : b));
    const days = Math.round((t0 - dayOf(worst.due_date)) / DAY);
    out.push({ key: `overdue|${overdue.map((r) => r.id).sort().join(",")}`, tone: "rose",
      title: overdue.length === 1 ? `Pay ${worst.vendor || "vendor"} — ${money(amt(worst))}` : `${overdue.length} invoices overdue — ${money(overdue.reduce((s, r) => s + amt(r), 0))}`,
      sub: overdue.length === 1 ? `${worst.invoice_number ? `#${worst.invoice_number} · ` : ""}${days} days overdue` : `Oldest: ${worst.vendor || "vendor"}, ${days} days`,
      where: "Books › Expenses", target: "receipts" });
  }
  if (soon.length) {
    out.push({ key: `due7|${soon.map((r) => r.id).sort().join(",")}`, tone: "amber",
      title: `${soon.length} invoice${soon.length > 1 ? "s" : ""} due this week — ${money(soon.reduce((s, r) => s + amt(r), 0))}`,
      sub: soon.map((r) => r.vendor || "vendor").join(", "), where: "Books › Expenses", target: "receipts" });
  }

  const lateSum = lateFunding.reduce((s, e) => s + (Number(e.expected_amount) || 0), 0);
  if (lateFunding.length) {
    out.push({ key: `latefund|${lateFunding.map((e) => e.id).sort().join(",")}`, tone: "amber",
      title: lateFunding.length === 1 ? `${lateFunding[0].label || lateFunding[0].counterparty || "Funding"} — expected ${String(lateFunding[0].expected_date).slice(0, 10)}, not marked received` : `${lateFunding.length} committed funding events past their date`,
      sub: `${money(lateSum)} is counted as coming. Mark it received, or move its date`, where: "Cash › Financing", target: "financing" });
  }

  if (bankGap && bankGap.difference != null && Math.abs(bankGap.difference) >= 0.01) {
    const more = bankGap.difference > 0;
    out.push({ key: `bankrec|${bankGap.from}|${bankGap.to}|${Math.round(bankGap.difference * 100)}`, tone: "amber",
      title: `The bank doesn't reconcile — ${money(Math.abs(bankGap.difference), 2)} ${more ? "more in the bank" : "less in the bank"} than its lines`,
      sub: `${bankGap.from} → ${bankGap.to}: ${more ? "a credit (money in) the OS hasn't imported" : "a debit the OS hasn't imported"}`,
      where: "Cash › Bank", target: "cash" });
  }

  const age = ageOf(reading?.as_of, today);
  if (!reading) {
    out.push({ key: "nobank", tone: "amber", title: "No bank balance recorded", sub: "Every cash figure needs one", where: "Cash › Bank", target: "cash" });
  } else if (age?.stale) {
    out.push({ key: `stalebank|${reading.as_of}`, tone: "amber",
      title: "Record a current bank balance",
      sub: `Every cash figure rests on the ${String(reading.as_of).slice(0, 10)} reading — ${age.days} days old (amber after ${STALE_AFTER_DAYS})`,
      where: "Cash › Bank", target: "cash" });
  }

  if (coverage && coverage.orphanTotal >= 1) {
    out.push({ key: `orphan|${Math.round(coverage.orphanTotal)}`, tone: "amber",
      title: `${money(coverage.orphanTotal)} of spend misses the Budget`,
      sub: `${coverage.orphans.length} categor${coverage.orphans.length === 1 ? "y has" : "ies have"} no budget line: ${coverage.orphans.map((o) => o.bucket).join(", ")}`,
      where: "Plan › How it works", target: "costmap" });
  }

  if (toExplain != null && Math.abs(toExplain) >= 0.01) {
    out.push({ key: `ledger|${Math.round(toExplain * 100)}`, tone: "amber",
      title: `${money(Math.abs(toExplain), 2)} in the books still to explain`,
      sub: "Bank money not on record, or lines in suspense", where: "Statements › Balance sheet", target: "balance" });
  }

  if (bsGap != null && Math.abs(bsGap) >= 1) {
    out.push({ key: `bsgap|${Math.round(bsGap)}`, tone: "amber",
      title: `Balance sheet is out by ${money(Math.abs(bsGap))}`,
      sub: "Record what funded the burn, and a current bank reading", where: "Statements › Balance sheet", target: "balance" });
  }

  if (needsBankLine || bankNoReceipt) {
    out.push({ key: `recon|${needsBankLine}|${bankNoReceipt}`, tone: null,
      title: `${needsBankLine} receipt${needsBankLine === 1 ? "" : "s"} have no bank line`,
      sub: `${bankNoReceipt} bank line${bankNoReceipt === 1 ? "" : "s"} have no receipt · upload the latest bank CSV`,
      where: "Books › Expenses", target: "receipts" });
  }

  if (deckChanged.length) {
    out.push({ key: `deck|${deckChanged.join(",")}`, tone: null,
      title: `Deck: ${deckChanged.length} change${deckChanged.length > 1 ? "s" : ""} not published`,
      sub: `${deckChanged.join(" and ")} moved since the last publish — investors still see the older numbers`,
      where: "Raise › Investor deck", target: "deck" });
  }

  const rank = { rose: 0, amber: 1 };
  return out.sort((a, b) => (rank[a.tone] ?? 2) - (rank[b.tone] ?? 2));
}

export function lateFundingEvents(events = [], today = new Date()) {
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return events.filter((e) => !e.isRound && e.status === "committed" && e.expected_date && dayOf(e.expected_date) < t0);
}
