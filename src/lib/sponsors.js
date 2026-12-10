import { CAN_COST, rank } from "./gifts.js";

export const STAGES = [
  { key: "talking", label: "Talking", tone: "amber" },
  { key: "agreed",  label: "Agreed",  tone: "gold" },
  { key: "active",  label: "Active",  tone: "teal" },
  { key: "paused",  label: "Paused",  tone: "grey" },
  { key: "ended",   label: "Ended",   tone: "grey" },
];
export const stageLabel = (k) => STAGES.find((s) => s.key === k)?.label || k;
export const stageTone = (k) => STAGES.find((s) => s.key === k)?.tone || "grey";
export const CASE_CANS = 24;
export const SPONSOR_OPEN_KEY = "tenplus_sponsors_open";
export const CAMPAIGN_NAME = "Sponsorships 2027";
export const isSponsorCampaign = (c) => /^sponsorships?\b/i.test(String(c?.name || ""));
export const SOON_DAYS = 30;
export const CHECKIN_DAYS = 21;

const day = (d) => String(d || "").slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(`${day(b)}T12:00:00Z`) - Date.parse(`${day(a)}T12:00:00Z`)) / 86400000);
const uid = () => Math.random().toString(36).slice(2, 10);

export function addLine(list = [], text, id = uid()) {
  const t = String(text || "").trim();
  return t ? [...(list || []), { id, text: t, done: false, done_at: null }] : list || [];
}
export function editLine(list = [], id, text) {
  const t = String(text || "").trim();
  return t ? (list || []).map((l) => (l.id === id ? { ...l, text: t } : l)) : removeLine(list, id);
}
export function toggleLine(list = [], id, at = new Date().toISOString()) {
  return (list || []).map((l) => (l.id === id ? { ...l, done: !l.done, done_at: l.done ? null : at } : l));
}
export const removeLine = (list = [], id) => (list || []).filter((l) => l.id !== id);
export const doneCount = (list = []) => ({ done: (list || []).filter((l) => l.done).length, of: (list || []).length });

export function addEvent(list = [], ev, id = uid()) {
  const name = String(ev?.name || "").trim();
  if (!name) return list || [];
  return sortEvents([...(list || []), { id, name, place: ev.place || "", start: day(ev.start) || "", end: day(ev.end) || "", note: ev.note || "", checked_in: false }]);
}
export const editEvent = (list = [], id, patch) => sortEvents((list || []).map((e) => (e.id === id ? { ...e, ...patch } : e)));
export const removeEvent = (list = [], id) => (list || []).filter((e) => e.id !== id);
export function sortEvents(list = []) {
  return [...(list || [])].sort((a, b) => (a.start || "9999").localeCompare(b.start || "9999") || a.name.localeCompare(b.name));
}
const evEnd = (e) => e.end || e.start;
export function nextEvent(events = [], today) {
  return sortEvents(events).find((e) => e.start && evEnd(e) >= day(today)) || null;
}
export const datedEvents = (events = []) => (events || []).filter((e) => e.start);

export function codeOrders(orders = [], code) {
  const c = String(code || "").trim().toUpperCase();
  if (!c) return [];
  return (orders || []).filter((o) => !o.cancelled_at && !o.test
    && (o.discount_codes || []).some((x) => String(x || "").trim().toUpperCase() === c));
}
export function codeResults(orders = [], code) {
  const xs = codeOrders(orders, code);
  return { orders: xs.length, sales: round2(xs.reduce((s, o) => s + (Number(o.subtotal_price) || 0), 0)) };
}
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export const dropsOf = (gifts = [], sponsorId) => (gifts || []).filter((g) => g.sponsor_id === sponsorId);
export const dropCans = (g) => Math.round((Number(g.cost_product) || 0) / CAN_COST);
export function dropCost(g) {
  return round2((Number(g.cost_product) || 0) + (Number(g.cost_shipping) || 0));
}
export function dropRow(s, { cases = 2, eventId = "", campaignId = null, shipping = null, by = "" } = {}) {
  const n = Math.max(0, Math.round(Number(cases) || 0));
  if (!n) throw new Error("How many cases?");
  const ev = (s.events || []).find((e) => e.id === eventId);
  const cans = n * CASE_CANS;
  return {
    name: s.name,
    recipient_type: "partner",
    sponsor_id: s.id,
    sponsor_event: ev ? ev.id : null,
    how_we_know_them: `Sponsor${s.what_they_do ? ` · ${s.what_they_do}` : ""}`,
    email: s.email || null, phone: s.phone || null,
    address1: s.address1 || null, address2: s.address2 || null, city: s.city || null, state: s.state || null, zip: s.zip || null,
    country: s.country || "US",
    campaign_id: campaignId,
    pack: "other",
    cost_product: cans * CAN_COST,
    cost_shipping: shipping === "" || shipping == null ? 0 : Number(shipping),
    gift_note: `Sponsor drop · ${n} case${n === 1 ? "" : "s"} (${cans} cans)${ev ? ` · for ${ev.name}` : ""}`,
    review_ask_ok: false,
    status: "idea",
    status_why: "Sponsor drop added",
    added_by: by || null, updated_by: by || null,
  };
}

export function sponsorBand(s, gifts = [], orders = []) {
  const drops = dropsOf(gifts, s.id);
  const sent = drops.filter((g) => g.status !== "idea");
  const code = codeResults(orders, s.discount_code);
  const they = doneCount(s.they_give);
  return {
    drops: drops.length,
    sent: sent.length,
    cans: sent.reduce((n, g) => n + dropCans(g), 0),
    cost: round2(sent.reduce((n, g) => n + dropCost(g), 0)),
    planned: round2(drops.reduce((n, g) => n + dropCost(g), 0)),
    codeOrders: code.orders,
    codeSales: code.sales,
    theyDone: they.done, theyOf: they.of,
  };
}
export function screenBand(sponsors = [], gifts = [], orders = [], today) {
  const live = sponsors.filter((s) => ["agreed", "active"].includes(s.stage));
  const bands = sponsors.map((s) => sponsorBand(s, gifts, orders));
  const next = sponsors.flatMap((s) => (["agreed", "active"].includes(s.stage) ? datedEvents(s.events).map((e) => ({ ...e, sponsor: s.name })) : []))
    .filter((e) => evEnd(e) >= day(today)).sort((a, b) => a.start.localeCompare(b.start))[0] || null;
  return {
    live: live.length, total: sponsors.length,
    cost: round2(bands.reduce((n, b) => n + b.cost, 0)),
    codeOrders: bands.reduce((n, b) => n + b.codeOrders, 0),
    codeSales: round2(bands.reduce((n, b) => n + b.codeSales, 0)),
    next,
  };
}

export function yourMove(sponsors = [], gifts = [], today) {
  const t = day(today);
  const out = [];
  for (const s of sponsors) {
    if (["paused", "ended"].includes(s.stage)) continue;
    const drops = dropsOf(gifts, s.id);
    if (s.stage === "talking" && (s.they_give || []).length) {
      out.push({ key: `terms:${s.id}`, id: s.id, tone: "amber", title: `Send ${s.name} the deal terms`, sub: "When you're ready to ship, then move them to Agreed" });
    }
    for (const e of datedEvents(s.events)) {
      const until = daysBetween(t, e.start);
      if (s.stage !== "talking" && until >= 0 && until <= SOON_DAYS && !drops.some((g) => g.sponsor_event === e.id)) {
        out.push({ key: `send:${s.id}:${e.id}`, id: s.id, tone: until <= 14 ? "rose" : "amber", title: `Send ${s.name} product for ${e.name}`, sub: `${until === 0 ? "Starts today" : `Starts in ${until} day${until === 1 ? "" : "s"}`}${e.place ? ` · ${e.place}` : ""}` });
      }
      const since = daysBetween(evEnd(e), t);
      if (s.stage !== "talking" && since >= 1 && since <= CHECKIN_DAYS && !e.checked_in && drops.some((g) => g.sponsor_event === e.id && rank(g.status) >= rank("order_created"))) {
        out.push({ key: `check:${s.id}:${e.id}`, id: s.id, tone: "amber", title: `Check in with ${s.name} after ${e.name}`, sub: "How many cans went out, what people said, any photos" });
      }
    }
  }
  return out;
}

export function stagePatch(s, to, { why = "", by = "" } = {}) {
  if (!STAGES.some((x) => x.key === to)) throw new Error(`No stage "${to}"`);
  if (s.stage === to) return null;
  if (to === "ended" && !String(why).trim()) throw new Error("Say why the sponsorship ended");
  return { stage: to, stage_why: String(why).trim() || null, ...(by ? { updated_by: by } : {}) };
}
