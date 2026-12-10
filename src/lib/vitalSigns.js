
import { TENTATIVE, TENTATIVE_ALARM_DAYS, tentativeNote } from "./productionDate.js";
import { STOCKED } from "./scoreboard.js";

export const LTV_CAC_TARGET = 3;
export function doorsNow(accounts = [], growth = null) {
  const now = (accounts || []).filter((a) => STOCKED.includes(a.stage)).length;
  const plan = growth && Number.isFinite(Number(growth.wholesale_doors)) ? Math.round(Number(growth.wholesale_doors)) : null;
  return { now, plan, by: "Dec 2027" };
}
export function ltvCac(ue = null) {
  const ratio = Number(ue?.ltv_cac_base), cac = Number(ue?.cac);
  if (!ue || !Number.isFinite(ratio) || !(cac > 0)) return null;
  const cans = Number(ue.aov_cans), perCan = Number(ue.blended_per_can);
  return {
    ratio, ltv: Number(ue.ltv) || null, cac,
    aov: cans > 0 && perCan > 0 ? Math.round(cans * perCan * 100) / 100 : null,
    ok: ratio >= LTV_CAC_TARGET,
  };
}

export const DAY = 86400000;

export const RANGES_SETTING = "dashboard_ranges";
export const DEFAULT_RANGES = {
  cash_floor: 25000,
  runway_off: 3,
  runway_watch: 6,
  run1_spare_days: 3,
  content_late_off: 5,
  pr_reply_days: 7,
  creator_quiet_days: 14,
  soon_days: 14,
};
export const ranges = (saved) => ({ ...DEFAULT_RANGES, ...(saved && typeof saved === "object" ? saved : {}) });

export const seenKey = (account) => `dashboard_seen_${account}`;
export const pinsKey = (account) => `dashboard_pins_${account}`;

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthLabel = (m) => `${MON[(m - 1) % 12]} ${2026 + Math.floor((m - 1) / 12)}`;
const r0 = (n) => (n == null || Number.isNaN(Number(n)) ? null : Math.round(Number(n)));
const startOfDay = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
const dayMs = (iso) => { if (!iso) return null; const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number); return y ? new Date(y, m - 1, d).getTime() : null; };
export const money = (n) => (n == null ? "—" : `${n < 0 ? "−" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`);
export const moneyK = (n) => (n == null ? "—" : Math.abs(n) >= 1000 ? `${n < 0 ? "−" : ""}$${Math.round(Math.abs(n) / 1000).toLocaleString("en-US")}K` : money(n));

export function cashPulsePayload({ nowMonth, cashNow, runway, actualEnd = {}, planEnd = {}, forecastSource = "budget" } = {}) {
  if (!nowMonth) return null;
  const months = [];
  for (let m = Math.max(1, nowMonth - 3); m <= Math.min(36, nowMonth + 6); m++) {
    months.push({ m, label: monthLabel(m), actual: m < nowMonth ? r0(actualEnd[m]) : null, plan: m >= nowMonth ? r0(planEnd[m]) : null });
  }
  let low = null;
  for (const x of months) if (x.plan != null && (low == null || x.plan < low.cash)) low = { cash: x.plan, m: x.m, label: x.label };
  const rw = runway && runway.runwayMonths != null ? Math.round(runway.runwayMonths * 10) / 10 : null;
  return {
    now_month: nowMonth, cash_now: r0(cashNow), runway_months: rw, monthly_burn: r0(runway?.monthlyBurn),
    has_burn: !!runway?.hasBurnData, months, low, forecast: forecastSource,
  };
}

export const STATE_ORDER = { off: 0, watch: 1, ok: 2, na: 3 };
const worst = (...xs) => xs.filter(Boolean).sort((a, b) => STATE_ORDER[a] - STATE_ORDER[b])[0] || "ok";

export function cashSign(pulse, R = DEFAULT_RANGES, now = Date.now()) {
  if (!pulse || pulse.cash_now == null) return { key: "cash", label: "Cash", state: "na", weight: 5, days: null, say: "Cash isn't loaded — open Finance once", why: "Finance hasn't saved its cash figures yet" };
  const low = pulse.low;
  const lowState = low && low.cash < R.cash_floor ? "off" : low && low.cash < R.cash_floor * 2 ? "watch" : "ok";
  const rw = pulse.runway_months;
  const rwState = rw == null ? "ok" : rw < R.runway_off ? "off" : rw < R.runway_watch ? "watch" : "ok";
  const state = worst(lowState, rwState);
  const monthsAway = low ? Math.max(0, low.m - pulse.now_month) : null;
  const holds = rw == null ? "Cash holds past the forecast at planned spend" : `Cash holds about ${rw} months at planned spend`;
  const lowTxt = low ? `the low point is ${money(low.cash)} at the end of ${low.label}` : null;
  return {
    key: "cash", label: "Cash", state, weight: 5, days: monthsAway == null ? null : monthsAway * 30,
    say: lowTxt ? `${holds}; ${lowTxt}` : holds,
    why: lowState === "off" ? `Falls under the ${money(R.cash_floor)} floor in ${low.label}` : rwState !== "ok" ? `Runway ${rw} months` : null,
  };
}

export function raiseSign(raise, now = Date.now()) {
  if (!raise || !raise.round) return { key: "raise", label: "Seed round", state: "na", weight: 4, days: null, say: null, why: "No round set in Raise › Settings" };
  const tier = raise.openTier;
  const raised = raise.raised;
  if (!tier) return { key: "raise", label: "Seed round", state: "ok", weight: 4, days: null, say: `The round has ${moneyK(raised)} in`, why: null };
  const close = dayMs(tier.close_by);
  const start = raise.startedAt ? startOfDay(Date.parse(raise.startedAt)) : null;
  let expected = null, state = "ok", days = close != null ? Math.round((close - startOfDay(now)) / DAY) : null;
  if (close != null && start != null && close > start) {
    const share = Math.min(1, Math.max(0, (startOfDay(now) - start) / (close - start)));
    expected = Math.round(tier.size * share);
    state = tier.committed >= expected ? "ok" : tier.committed < expected * 0.5 && days <= 30 ? "off" : "watch";
  } else if (tier.committed < tier.size * 0.25) state = "watch";
  const behind = state !== "ok";
  return {
    key: "raise", label: "Seed round", state, weight: 4, days, expected,
    say: behind ? "The seed round is behind its pace" : `The seed round is on pace (${moneyK(tier.committed)} of ${moneyK(tier.size)} in ${tier.name || "this tier"})`,
    why: behind && expected != null ? `${moneyK(tier.committed)} of ${moneyK(tier.size)} — should be about ${moneyK(expected)} by now` : null,
  };
}

export function run1Sign(tl, R = DEFAULT_RANGES, now = Date.now(), { tentative = false, copacker = null } = {}) {
  if (!tl || tl.target == null) return { key: "run1", label: "Run 1", state: "na", weight: 5, days: null, say: null, why: "No production date set" };
  const spare = tl.slipDays == null ? null : -tl.slipDays;
  const days = Math.round((tl.target - startOfDay(now)) / DAY);
  const noEta = (tl.rows || []).filter((r) => r.inbound && ["not_ordered", "waiting"].includes(r.inbound.stage) && !r.inbound.eta).length;
  const unconfirmedSoon = tentative && days >= 0 && days <= TENTATIVE_ALARM_DAYS;
  const state = spare != null && spare < 0 ? "off" : tl.late > 0 ? "off" : (spare != null && spare <= R.run1_spare_days) || noEta > 0 || unconfirmedSoon ? "watch" : "ok";
  const when = new Date(tl.target).toLocaleDateString("en-US", { month: "short", day: "numeric" }) + (tentative ? ` (${TENTATIVE})` : "");
  return {
    key: "run1", label: "Run 1", state, weight: 5, days, tentative: !!tentative,
    say: spare != null && spare < 0 ? `Run 1 is ${-spare} days behind ${when}` : `Run 1 is on course for ${when}${spare != null ? ` with ${spare} day${spare === 1 ? "" : "s"} to spare` : ""}`,
    why: state === "off" ? (tl.late ? `${tl.late} order${tl.late === 1 ? "" : "s"} past the order-by date` : `${-spare} days behind`)
      : noEta ? `${noEta} supplier${noEta === 1 ? " has" : "s have"} no arrival date`
      : tentative ? `The date is ${tentativeNote(copacker)}` : null,
  };
}

export function buyersSign(ftb, p) {
  const total = ftb ? ftb.total : 0;
  if (!p || !p.started) return { key: "buyers", label: "First-time buyers", state: "ok", weight: 4, days: null, say: null, why: "Pace starts Dec 1" };
  const state = p.onPace ? "ok" : total < p.expected * 0.5 ? "off" : "watch";
  return {
    key: "buyers", label: "First-time buyers", state, weight: 4, days: p.daysLeft,
    say: state === "ok" ? `First-time buyers are on pace (${total} of 100)` : `First-time buyers are behind pace (${total}, should be ${Math.round(p.expected)})`,
    why: state !== "ok" ? `${total} of 100 · should be about ${Math.round(p.expected)} today` : null,
  };
}

export function contentSign({ late = 0, posted = 0, target = null, verdicts = 0 } = {}, R = DEFAULT_RANGES, now = Date.now()) {
  const dow = (new Date(now).getDay() + 6) % 7;
  const due = target ? Math.floor((target * (dow + 1)) / 7) : 0;
  const behindWeek = target ? posted < due : false;
  const state = late >= R.content_late_off ? "off" : late > 0 || behindWeek || verdicts > 0 ? "watch" : "ok";
  return {
    key: "content", label: "Content", state, weight: 3, days: 0,
    say: late ? `${late} content post${late === 1 ? " has" : "s have"} missed ${late === 1 ? "its" : "their"} date` : behindWeek ? "Content is behind this week's plan" : null,
    why: late ? null : behindWeek ? `${posted} of ${target} posts this week` : verdicts ? `${verdicts} experiment${verdicts === 1 ? " needs" : "s need"} a verdict` : null,
  };
}

const WORKING = new Set(["kit_sent", "posted", "selling", "regular"]);
const lastPost = (c) => { const ps = Array.isArray(c.posts) ? c.posts.map((p) => p?.at).filter(Boolean).sort() : []; return ps.length ? ps[ps.length - 1] : (c.stage === "kit_sent" ? c.stage_at : null); };
export function rosterCounts(blob, R = DEFAULT_RANGES, now = Date.now()) {
  const table = Array.isArray(blob?.creators) ? blob.creators : null;
  const inf = table ? table.filter((c) => WORKING.has(c.stage)).map((c) => ({ status: "Active", postDate: String(lastPost(c) || "").slice(0, 10), salesAttributed: Number(c.orders) || 0 }))
    : Array.isArray(blob?.influencers) ? blob.influencers : [];
  const pr = Array.isArray(blob?.prLog) ? blob.prLog : [];
  const today = startOfDay(now);
  const active = inf.filter((c) => (c.status || "Active") === "Active");
  const quiet = active.filter((c) => { const d = dayMs(c.postDate); return d == null || today - d > R.creator_quiet_days * DAY; });
  const count = (st) => pr.filter((p) => p.status === st).length;
  const stale = pr.filter((p) => p.status === "Pitched" && dayMs(p.dateFollowed || p.datePitched) != null && today - dayMs(p.dateFollowed || p.datePitched) > R.pr_reply_days * DAY);
  return {
    active: active.length, quiet: quiet.length, sales: active.reduce((n, c) => n + (Number(c.salesAttributed) || 0), 0),
    toPitch: count("To pitch"), pitched: count("Pitched"), responded: count("Responded"), coverage: count("Coverage ran"), stale: stale.length,
  };
}
export function creatorsSign(rc) {
  const state = rc.stale > 0 || rc.quiet > 0 ? "watch" : "ok";
  return {
    key: "creators", label: "Creators & PR", state, weight: 2, days: null,
    say: null,
    why: rc.stale ? `${rc.stale} pitch${rc.stale === 1 ? "" : "es"} with no reply` : rc.quiet ? `${rc.quiet} creator${rc.quiet === 1 ? "" : "s"} quiet` : null,
  };
}

export const scoreOf = (s) => (s.weight || 1) / (1 + Math.max(0, s.days ?? 30) / 7);
export function rank(signs = [], pins = []) {
  const pinned = signs.filter((s) => pins.includes(s.key));
  const rest = signs.filter((s) => !pins.includes(s.key));
  const by = (st) => rest.filter((s) => s.state === st).sort((a, b) => scoreOf(b) - scoreOf(a));
  return { pinned, off: by("off"), watch: by("watch"), ok: [...by("ok"), ...by("na")] };
}

export function statusSentence(signs = []) {
  const say = (k) => signs.find((s) => s.key === k);
  const out = [];
  const push = (s) => { if (s && s.say) out.push({ text: s.say + ".", tone: s.state === "off" ? "rose" : s.state === "watch" ? "amber" : null }); };
  push(say("cash"));
  for (const s of signs) if (s.key !== "cash" && s.key !== "run1" && s.state === "off") push(s);
  push(say("run1"));
  for (const s of signs) if (!["cash", "run1"].includes(s.key) && s.state !== "off") push(s);
  return out;
}

export function seenNow({ cash = null, raised = null, landed = null, buyers = null, posted = null, deckViews = null } = {}, now = Date.now()) {
  return { at: new Date(now).toISOString(), cash, raised, landed, buyers, posted, deckViews };
}
export function sinceLastLook(prev, cur) {
  if (!prev || !prev.at || !cur) return null;
  const out = [];
  const d = (k) => (prev[k] == null || cur[k] == null ? 0 : cur[k] - prev[k]);
  if (d("cash")) out.push(`cash ${d("cash") > 0 ? "+" : ""}${money(d("cash"))}`.replace("+−", "−"));
  if (d("raised") > 0) out.push(`${moneyK(d("raised"))} more committed`);
  if (d("landed") > 0) out.push(`${d("landed")} more supplier${d("landed") === 1 ? "" : "s"} landed`);
  if (d("buyers") > 0) out.push(`${d("buyers")} new first-time buyer${d("buyers") === 1 ? "" : "s"}`);
  if (d("posted") > 0) out.push(`${d("posted")} post${d("posted") === 1 ? "" : "s"} went out`);
  if (d("deckViews") > 0) out.push(`${d("deckViews")} deck view${d("deckViews") === 1 ? "" : "s"}`);
  return { at: prev.at, changes: out };
}
export const shouldSaveSeen = (prev, now = Date.now()) => !prev || !prev.at || now - Date.parse(prev.at) > 3600000;

export function deckActivity(links = [], investors = [], now = Date.now()) {
  const by = new Map();
  for (const l of links) {
    if (!l || l.revoked || !l.event_id) continue;
    const a = by.get(l.event_id) || { views: 0, last: null };
    a.views += Number(l.view_count) || 0;
    if (l.last_viewed_at && (!a.last || l.last_viewed_at > a.last)) a.last = l.last_viewed_at;
    by.set(l.event_id, a);
  }
  const week = now - 7 * DAY;
  const warming = investors
    .filter((i) => ["contacted", "meeting"].includes(i.stage) && by.get(i.id)?.last && Date.parse(by.get(i.id).last) >= week)
    .map((i) => ({ id: i.id, name: i.counterparty || i.label || "Investor", views: by.get(i.id).views, last: by.get(i.id).last }))
    .sort((a, b) => String(b.last).localeCompare(String(a.last)));
  const views = [...by.values()].reduce((n, a) => n + a.views, 0);
  const opened = [...by.values()].filter((a) => a.views > 0).length;
  return { warming, views, opened, links: by.size };
}

export function next30({ milestones = [], invoices = [] } = {}, now = Date.now()) {
  const today = startOfDay(now), end = today + 30 * DAY;
  const items = milestones.filter((x) => x.date >= today && x.date <= end && x.status !== "done")
    .map((x) => ({ key: x.key, date: x.date, name: x.name, kind: x.kind }));
  for (const r of invoices) {
    const d = dayMs(r.due_date);
    if (d == null || d > end) continue;
    items.push({ key: "inv:" + r.id, date: Math.max(d, today), name: `${r.vendor || "Invoice"} ${money(Number(r.amount_usd ?? r.amount))} due${d < today ? " (overdue)" : ""}`, kind: "money", late: d < today });
  }
  return items.sort((a, b) => a.date - b.date);
}
