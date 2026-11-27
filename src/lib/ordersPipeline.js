
const DAY = 86400000;
const HOUR = 3600000;

export const STAGES = [
  { key: "preorder", label: "Pre-order, waiting", tone: null },
  { key: "new", label: "New", tone: null },
  { key: "at3pl", label: "At Metro Logistics", tone: null },
  { key: "shipped", label: "Shipped", tone: null },
  { key: "delivered", label: "Delivered", tone: "teal" },
  { key: "closed", label: "Cancelled or test", tone: null },
];
export const STAGE_LABEL = Object.fromEntries(STAGES.map((s) => [s.key, s.label]));

export const STUCK_DAYS = { new: 2, at3pl: 3, shipped: 7 };
export const TROUBLE = ["failure", "attempted_delivery", "not_delivered", "delayed"];
export const FOLLOW_UP_HOURS = 24;

const CHARGED = ["paid", "partially_paid", "partially_refunded"];
const AT_3PL = ["in_progress", "pending_fulfillment"];

export function stageOf(o) {
  if (o.test || o.cancelled_at) return "closed";
  if (o.delivered_at || o.delivery_status === "delivered") return "delivered";
  if (o.shipped_at || ["fulfilled", "partially_fulfilled"].includes(o.fulfillment_status)) return "shipped";
  if (AT_3PL.includes(o.fulfillment_status)) return "at3pl";
  if (!CHARGED.includes(o.financial_status)) return "preorder";
  return "new";
}

export function stageSince(o, stage = stageOf(o)) {
  if (stage === "delivered") return o.delivered_at || o.shipped_at;
  if (stage === "shipped") return o.shipped_at || o.updated_at;
  if (stage === "at3pl") return o.updated_at || o.created_at;
  return o.created_at;
}

export function moneyOf(o) {
  if (o.test || o.cancelled_at) return { key: "none", label: "—", tone: null };
  if (!CHARGED.includes(o.financial_status)) return { key: "not_charged", label: "Not charged yet", tone: null };
  if (o.payout_status === "paid") return { key: "paid_out", label: "In the bank", tone: "teal" };
  if (o.payout_status === "failed" || o.payout_status === "action_required") return { key: "problem", label: o.payout_status === "failed" ? "Payout failed" : "Payout needs action", tone: "rose" };
  if (o.payout_status === "scheduled") return { key: "scheduled", label: "Payout scheduled", tone: "amber" };
  return { key: "charged", label: "Charged", tone: null };
}

export function followUp(o, now = Date.now()) {
  if (stageOf(o) !== "delivered" || !o.delivered_at) return null;
  const due = Date.parse(o.delivered_at) + FOLLOW_UP_HOURS * HOUR;
  return { due: new Date(due).toISOString(), past: now >= due };
}

export function orderLine(o, now = Date.now()) {
  const stage = stageOf(o);
  const since = stageSince(o, stage);
  const days = since ? Math.max(0, Math.floor((now - Date.parse(since)) / DAY)) : null;
  const trouble = stage === "shipped" && TROUBLE.includes(o.delivery_status);
  const stuck = !trouble && STUCK_DAYS[stage] != null && days != null && days > STUCK_DAYS[stage];
  return { ...o, stage, since, days, stuck, trouble, money: moneyOf(o), followUp: followUp(o, now) };
}

export function ordersHeadline(lines, now = Date.now()) {
  const weekAgo = now - 7 * DAY;
  const count = (k) => lines.filter((l) => l.stage === k).length;
  const paidOut = lines.filter((l) => l.money.key === "paid_out" && l.payout_date && Date.parse(l.payout_date) >= weekAgo);
  return {
    preorder: count("preorder"),
    toShip: count("new") + count("at3pl"),
    onTheWay: count("shipped"),
    delivered7: lines.filter((l) => l.stage === "delivered" && l.delivered_at && Date.parse(l.delivered_at) >= weekAgo).length,
    paidOut7: paidOut.reduce((s, l) => s + (Number(l.net) || 0), 0),
    paidOutOrders7: paidOut.length,
    needsYou: lines.filter((l) => l.stuck || l.trouble || l.money.tone === "rose").length,
  };
}

export function sortLines(lines) {
  return lines.slice().sort((a, b) => ((b.trouble || b.stuck || b.money.tone === "rose") - (a.trouble || a.stuck || a.money.tone === "rose")) || (a.created_at < b.created_at ? 1 : -1));
}
