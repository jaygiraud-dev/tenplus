
export const CATEGORIES = [
  ["swag", "Swag"],
  ["print", "Print"],
  ["pos", "POS / display"],
  ["sampling", "Sampling"],
  ["packaging", "Packaging"],
  ["other", "Other"],
];
export const CATEGORY_LABEL = Object.fromEntries(CATEGORIES);

export const ORDER_STATUSES = [
  ["planned", "Planned"],
  ["ordered", "Ordered"],
  ["received", "Received"],
  ["cancelled", "Cancelled"],
];
export const ORDER_STATUS_LABEL = Object.fromEntries(ORDER_STATUSES);
export const OPEN_STATUSES = new Set(["planned", "ordered"]);

const N = (v) => Number(v) || 0;

export const monthOf = (ds) => {
  if (!ds) return null;
  const [y, mo] = String(ds).split("-").map(Number);
  if (!y || !mo) return null;
  return (y - 2026) * 12 + mo;
};

export const orderCost = (o) => N(o.qty) * N(o.unit_cost);

export const receivedQty = (itemId, orders) =>
  (orders || []).filter((o) => o.item_id === itemId && o.status === "received").reduce((a, o) => a + N(o.qty), 0);

export const onOrderQty = (itemId, orders) =>
  (orders || []).filter((o) => o.item_id === itemId && OPEN_STATUSES.has(o.status)).reduce((a, o) => a + N(o.qty), 0);

export const usedQty = (itemId, usage) =>
  (usage || []).filter((u) => u.item_id === itemId).reduce((a, u) => a + N(u.qty), 0);

export const onHand = (itemId, orders, usage) => receivedQty(itemId, orders) - usedQty(itemId, usage);

export const isLow = (item, qty) => {
  const rp = N(item?.reorder_point);
  if (rp <= 0 && qty > 0) return false;
  if (qty > rp) return false;
  if (item?.low_ack_qty != null && qty >= N(item.low_ack_qty)) return false;
  return true;
};

export const usedInWindow = (itemId, usage, today, days = 30) => {
  const end = new Date(today + "T00:00:00Z").getTime();
  const start = end - days * 86400000;
  return (usage || []).filter((u) => {
    if (u.item_id !== itemId || N(u.qty) <= 0) return false;
    const t = new Date(String(u.used_at) + "T00:00:00Z").getTime();
    return t > start && t <= end;
  }).reduce((a, u) => a + N(u.qty), 0);
};

export const onHandValue = (items, orders, usage) =>
  (items || []).reduce((a, it) => a + Math.max(0, onHand(it.id, orders, usage)) * N(it.unit_cost), 0);

export const promoForecastByMonth = (orders) => {
  const out = {};
  (orders || []).forEach((o) => {
    if (!OPEN_STATUSES.has(o.status)) return;
    const m = monthOf(o.expected_at) ?? monthOf(o.ordered_at) ?? monthOf(String(o.created_at || "").slice(0, 10));
    const c = orderCost(o);
    if (!m || m < 1 || m > 36 || !c) return;
    out[m] = (out[m] || 0) + c;
  });
  return out;
};

export const rollup = (item, orders, usage, today) => {
  const qty = onHand(item.id, orders, usage);
  return {
    onHand: qty,
    onOrder: onOrderQty(item.id, orders),
    used30: today ? usedInWindow(item.id, usage, today, 30) : 0,
    low: isLow(item, qty),
    value: Math.max(0, qty) * N(item.unit_cost),
  };
};
