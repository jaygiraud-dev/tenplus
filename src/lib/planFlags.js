
import { costPerFirstOrder, weeksOfStock, CPO_CEILING, money } from "./scoreboard.js";
import { conversionLabel } from "./digital.js";
import { CHANNEL_LABEL } from "./shopifyOrders.js";
import { sourceStatus } from "./dataSources.js";

const DAY = 86400000;
const ms = (d) => Date.parse(d);

export function isoWeek(d) {
  const t = new Date(typeof d === "number" ? d : ms(d));
  const day = (t.getUTCDay() + 6) % 7;
  const thu = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() - day + 3));
  const jan4 = new Date(Date.UTC(thu.getUTCFullYear(), 0, 4));
  const w = 1 + Math.round(((thu - jan4) / DAY - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return `${thu.getUTCFullYear()}-W${String(w).padStart(2, "0")}`;
}

const DRIVERS = [["paid", "ad spend"], ["cans", "cans"], ["travel", "travel"], ["other", "kits and postage"]];
export function overFlags(cpoRows, today) {
  return cpoRows.filter((r) => r.over).map((r) => {
    const [, driver] = DRIVERS.reduce((best, d) => (r[d[0]] > r[best[0]] ? d : best), DRIVERS[0]);
    return {
      key: `over20:${r.channel}:${isoWeek(today)}`, kind: "over20", tone: "rose",
      title: `${r.label}: ${r.cpo == null ? `${money(r.total)} spent, no first orders yet` : `${money(r.cpo)} per first order`} — over the ${money(CPO_CEILING)} line`,
      detail: `${money(r.total)} spent for ${r.firstOrders} first order${r.firstOrders === 1 ? "" : "s"}; most of it is ${driver}.`,
      open: { marketingSub: "scoreboard" },
    };
  });
}

export const FUNNEL_STEPS = [
  { key: "first", label: "First orders", test: (o) => o.is_first_order },
  { key: "repeat", label: "Second orders", test: (o) => o.charged && !o.free_sample && !o.is_first_order && !!o.customer_key },
  { key: "subscription", label: "Subscription orders", test: (o) => o.charged && o.subscription },
];
export const DAILY_STEPS = [
  { key: "visits", label: "Store visits" },
  { key: "signups", label: "Email signups" },
];
const pc = (r) => `${(Math.round(r * 1000) / 10).toLocaleString("en-US")}%`;
export const BROKE = { ratio: 0.5, minAvg: 3, weeks: 4 };
const dayMs = (d) => Date.parse(String(d).slice(0, 10) + "T00:00:00Z");
export function dailyInputs(data = {}, today = new Date().toISOString()) {
  const from = dayMs(today) - 2 * DAY;
  const fresh = (rows) => (rows || []).some((r) => dayMs(r.day) >= from);
  const out = {};
  if (fresh(data.sessions)) out.visits = data.sessions.filter((r) => (r.landing_path || "") === "").map((r) => ({ day: r.day, n: Number(r.sessions) || 0 }));
  const withFunnel = (data.sessions || []).filter((r) => (r.landing_path || "") === "" && r.cart_sessions != null && r.completed_sessions != null);
  if (fresh(withFunnel)) out.conversion = withFunnel.map((r) => ({ day: r.day, n: Number(r.completed_sessions) || 0, v: Number(r.sessions) || 0 }));
  if (fresh(data.klaviyo)) out.signups = data.klaviyo.map((r) => ({ day: r.day, n: Number(r.new_subscribers) || 0 }));
  return out;
}
export function funnelSeries(orders, today, daily = {}) {
  const end = ms(today);
  const series = FUNNEL_STEPS.map((s) => {
    const hits = orders.filter(s.test).map((o) => ms(o.created_at));
    const inWin = (a, b) => hits.filter((t) => t > a && t <= b).length;
    const now = inWin(end - 7 * DAY, end);
    const prior = Array.from({ length: BROKE.weeks }, (_, i) => inWin(end - (i + 2) * 7 * DAY, end - (i + 1) * 7 * DAY));
    return { ...s, now, prior };
  });
  const last = dayMs(today) - DAY;
  for (const s of DAILY_STEPS) {
    if (!daily[s.key]) continue;
    const rows = daily[s.key].map((r) => [dayMs(r.day), Number(r.n) || 0]);
    const inWin = (a, b) => rows.filter(([t]) => t > a && t <= b).reduce((x, [, n]) => x + n, 0);
    series.push({ ...s, now: inWin(last - 7 * DAY, last), prior: Array.from({ length: BROKE.weeks }, (_, i) => inWin(last - (i + 2) * 7 * DAY, last - (i + 1) * 7 * DAY)) });
  }
  if (daily.conversion) {
    const rows = daily.conversion.map((r) => [dayMs(r.day), Number(r.n) || 0, Number(r.v) || 0]);
    const win = (a, b) => rows.filter(([t]) => t > a && t <= b).reduce(([n, v], [, x, y]) => [n + x, v + y], [0, 0]);
    const [n0, v0] = win(last - 7 * DAY, last);
    const prior = Array.from({ length: BROKE.weeks }, (_, i) => win(last - (i + 2) * 7 * DAY, last - (i + 1) * 7 * DAY));
    const rated = prior.filter(([, v]) => v > 0).map(([n, v]) => n / v);
    const avg = rated.length ? rated.reduce((a, b) => a + b, 0) / rated.length : 0;
    const now = v0 > 0 ? n0 / v0 : null;
    series.push({ key: "conversion", label: conversionLabel(today), rate: true, now, avg, broke: now != null && prior.reduce((a, [n]) => a + n, 0) >= BROKE.minAvg && now < avg * BROKE.ratio });
  }
  return series.map(({ prior, ...s }) => {
    if (s.rate) return s;
    const avg = prior.reduce((a, b) => a + b, 0) / BROKE.weeks;
    return { ...s, avg, broke: avg >= BROKE.minAvg && s.now < avg * BROKE.ratio };
  });
}
export function brokeFlags(orders, today, daily = {}) {
  return funnelSeries(orders, today, daily).filter((s) => s.broke).map((s) => ({
    key: `broke:${s.key}:${isoWeek(today)}`, kind: "broke", tone: "rose",
    title: s.rate ? `Something broke: ${s.label.toLowerCase()} fell to ${pc(s.now)} this week` : `Something broke: ${s.label.toLowerCase()} fell to ${s.now} this week`,
    detail: s.rate ? `Against ${pc(s.avg)} on average over the four weeks before.` : `Against ${Math.round(s.avg * 10) / 10} a week over the four weeks before.`,
    open: { marketingSub: DAILY_STEPS.some((d) => d.key === s.key) || s.rate ? "digital" : "scoreboard" },
  }));
}

export function stockFlags(stock) {
  if (!stock || !stock.flag) return [];
  const w = Math.max(0, Math.floor(stock.weeks));
  return [{
    key: `stock:${w}`, kind: "stock", tone: "amber",
    title: `Order the next run: about ${w} week${w === 1 ? "" : "s"} of stock left`,
    detail: `${Math.round(stock.onHand).toLocaleString()} cans in stock, going out at ${Math.round(stock.perWeek).toLocaleString()} a week. Run 1 took about 7.5 weeks from order to arrival.`,
    open: { supplySub: "purchasing" },
  }];
}

export const MORE = { min: 3, times: 2 };
export function moreFlags(orders, today) {
  const out = [];
  for (const channel of ["creators", "events"]) {
    const by = {};
    for (const o of orders) if (o.is_first_order && o.channel === channel && o.attributed_ref) by[o.attributed_ref] = (by[o.attributed_ref] || 0) + 1;
    const ranked = Object.entries(by).sort((a, b) => b[1] - a[1]);
    if (!ranked.length) continue;
    const [who, n] = ranked[0], next = ranked[1] ? ranked[1][1] : 0;
    if (n >= MORE.min && n >= MORE.times * Math.max(next, 1)) {
      out.push({
        key: `more:${channel}:${who}:${isoWeek(today)}`, kind: "more", tone: "teal",
        title: `Give them more: ${who} brought ${n} first orders`,
        detail: `${next ? `The next best ${channel === "creators" ? "creator" : "event"} brought ${next}.` : `No other ${channel === "creators" ? "creator" : "event"} has brought one yet.`} (${CHANNEL_LABEL[channel]})`,
        open: { marketingSub: channel === "creators" ? "influencer" : "events" },
      });
    }
  }
  return out;
}

export function sourceFlags(rows, today) {
  return rows.filter((r) => r.state === "missing" && r.headline).map((r) => ({
    key: `source:${r.key}:${isoWeek(today)}`, kind: "source", tone: "amber",
    title: `${r.label} isn't connected: ${r.blocks} can't be counted`,
    detail: "It shows as a dash on the Scoreboard until it's connected.",
    open: { marketingSub: "scoreboard" },
  }));
}

export function planFlags(data, today = new Date().toISOString(), dismissed = new Set()) {
  const all = [
    ...stockFlags(weeksOfStock({ ...data, today })),
    ...overFlags(costPerFirstOrder({ ...data, today }), today),
    ...brokeFlags(data.orders || [], today, dailyInputs(data, today)),
    ...moreFlags(data.orders || [], today),
    ...sourceFlags(sourceStatus(data, today), today),
  ];
  return all.filter((f) => !dismissed.has(f.key));
}
