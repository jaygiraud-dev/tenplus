const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v) => (typeof v === "string" ? v.trim() : "");

export const PILLARS = [
  { key: "building", label: "Building TenPlus", tone: "violet" },
  { key: "dry_truths", label: "Dry truths", tone: "gold" },
  { key: "the_drink", label: "The drink", tone: "teal" },
  { key: "my_week", label: "My week", tone: "rose" },
  { key: "extra", label: "Extra", tone: null },
];
export const PLANNED = PILLARS.filter((p) => p.key !== "extra");
const BY_KEY = Object.fromEntries(PILLARS.map((p) => [p.key, p]));
export const pillarInfo = (key) => BY_KEY[key] || null;
export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
export const DAY_LABEL = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };

const IG_COLLAB = "IG collab @founder + @brand";
export const DEFAULT_WEEK = [
  { day: "mon", pillar: "building", accounts: [IG_COLLAB, "TikTok"] },
  { day: "tue", pillar: "dry_truths", accounts: [IG_COLLAB, "TikTok"] },
  { day: "wed", pillar: "building", accounts: [IG_COLLAB, "TikTok"] },
  { day: "thu", pillar: "the_drink", accounts: ["@brand", "TikTok"] },
  { day: "sat", pillar: "my_week", accounts: ["@founder"] },
];

const validSlot = (s) => isObj(s) && DAYS.includes(s.day) && !!BY_KEY[s.pillar] && s.pillar !== "extra"
  && (s.accounts === undefined || (Array.isArray(s.accounts) && s.accounts.every((a) => typeof a === "string")));

export function readWeek(cadenceRow) {
  const w = isObj(cadenceRow) && isObj(cadenceRow.targets) ? cadenceRow.targets.week : null;
  if (Array.isArray(w) && w.length && w.every(validSlot)) return w.map((s) => ({ day: s.day, pillar: s.pillar, accounts: (s.accounts || []).map(str).filter(Boolean) }));
  return DEFAULT_WEEK.map((s) => ({ ...s, accounts: [...s.accounts] }));
}

export const addDays = (day, n) => new Date(Date.parse(day + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
export function weekStartOf(day) {
  const d = new Date(day + "T12:00:00Z");
  return addDays(day, -((d.getUTCDay() + 6) % 7));
}
export function openingWeek(day) {
  const start = weekStartOf(day);
  return ["sat", "sun"].includes(dayKeyOf(day)) ? addDays(start, 7) : start;
}
export const openingWeekView = (day) => (openingWeek(day) === weekStartOf(day) ? "week" : "next");
export function vancouverDay(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Vancouver", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now instanceof Date ? now : new Date(now)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export const dateOfSlot = (weekStart, dayKey) => addDays(weekStart, Math.max(0, DAYS.indexOf(dayKey)));
export const dayKeyOf = (day) => DAYS[(new Date(day + "T12:00:00Z").getUTCDay() + 6) % 7];

export const pillarOf = (card) => { const p = isObj(card) && isObj(card.plan) ? card.plan.pillar : ""; return BY_KEY[p] ? p : ""; };
export function pillarPatch(plan, value) {
  const out = { ...(isObj(plan) ? plan : {}) };
  if (BY_KEY[value]) out.pillar = value; else delete out.pillar;
  return out;
}
const GUESS = [
  ["my_week", /\b(carousel|my week|week in photos|photo dump)\b/i],
  ["dry_truths", /\b(one[- ]?liner|dry truths?|dry humou?r)\b/i],
  ["building", /\b(days? until|days? to launch|episode|ep\.? ?\d+|day \d+)\b/i],
  ["the_drink", /\b(can|cans|pour|label|flavou?r|cost|ingredients?|taste|hydration|upbeat|inspire|pear|lime)\b/i],
];
export function guessPillar(card) {
  const c = isObj(card) ? card : {};
  const text = [c.title, c.format, c.format_label, isObj(c.plan) ? c.plan.format : ""].filter((t) => typeof t === "string").join(" ");
  for (const [key, re] of GUESS) if (re.test(text)) return key;
  return "";
}

export function weekFit(cards, weekStart, week, dayOf = () => null) {
  const slots = (Array.isArray(week) ? week : []).map((s) => ({ day: s.day, date: dateOfSlot(weekStart, s.day), pillar: s.pillar, accounts: s.accounts || [], cards: [], status: "empty" }));
  const end = addDays(weekStart, 6);
  const offPlan = [], extras = [], none = [];
  const loose = [];
  for (const card of cards || []) {
    if (!card || card.archived) continue;
    const day = dayOf(card);
    if (!day || day < weekStart || day > end) continue;
    const p = pillarOf(card);
    if (!p) { none.push(card); loose.push({ card, date: day, kind: "none" }); continue; }
    if (p === "extra") { extras.push(card); loose.push({ card, date: day, kind: "extra" }); continue; }
    const slot = slots.find((s) => s.pillar === p && s.date === day);
    if (slot) slot.cards.push(card); else { offPlan.push(card); loose.push({ card, date: day, kind: "off" }); }
  }
  for (const s of slots) s.status = s.cards.length ? "filled" : "empty";
  const filled = slots.filter((s) => s.status === "filled").length;
  return { slots, offPlan, extras, none, loose, filled, total: slots.length };
}

export const accountsText = (s) => (s.accounts || []).join(" + ");
export function weekLines(week) {
  const list = Array.isArray(week) ? week : [];
  const rows = DAYS.filter((d) => d !== "sun").map((d) => {
    const here = list.filter((s) => s.day === d);
    if (!here.length) return d === "fri" ? `- ${DAY_LABEL[d]}: off` : null;
    return here.map((s) => `- ${DAY_LABEL[d]}: ${BY_KEY[s.pillar].label} (${accountsText(s) || "no account set"})`).join("\n");
  }).filter(Boolean);
  return rows;
}
export const weekText = (week) => ["## The week (pillars; Friday off; Extra = anything added on top, never counts against the plan)", ...weekLines(week)].join("\n");
