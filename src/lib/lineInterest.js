import { ruleFor, channelsFor, complianceFor, isStale, shipBlocked, CHANNELS } from "./stateRules.js";

export const INTEREST_LINES = [
  { key: "inspire", label: "INSPIRE", what: "kratom" },
  { key: "upbeat", label: "UPBEAT", what: "kanna" },
  { key: "hydration", label: "HYDRATION", what: "kava" },
  { key: "blue_lotus", label: "Blue lotus", what: "blue lotus" },
];
export const LINE = Object.fromEntries(INTEREST_LINES.map((l) => [l.key, l]));
export const SAMPLE_LINES = ["inspire", "upbeat"];

export const LEVELS = [
  { key: "interested", label: "Interested", tone: "teal" },
  { key: "would_preorder", label: "Would pre-order", tone: "teal" },
  { key: "not_interested", label: "Not interested", tone: null },
];
export const LEVEL = Object.fromEntries(LEVELS.map((l) => [l.key, l]));
export const CASE_CANS = 24;

const clean = (s) => String(s ?? "").trim().toLowerCase().replace(/[\s_-]+/g, " ");
const LINE_ALIAS = { inspire: "inspire", kratom: "inspire", upbeat: "upbeat", kanna: "upbeat", hydration: "hydration", kava: "hydration", "blue lotus": "blue_lotus", lotus: "blue_lotus" };
const LEVEL_ALIAS = {
  interested: "interested", yes: "interested", maybe: "interested",
  "would preorder": "would_preorder", "would pre order": "would_preorder", preorder: "would_preorder", "pre order": "would_preorder",
  "not interested": "not_interested", no: "not_interested", pass: "not_interested",
  clear: null, none: null,
};
export const normLine = (s) => LINE_ALIAS[clean(s)] || null;
export const normLevel = (s) => (clean(s) in LEVEL_ALIAS ? LEVEL_ALIAS[clean(s)] : undefined);

const num = (v) => (v === "" || v == null || !isFinite(Number(v)) ? null : Number(v));
export function interestRow(input = {}, by = null) {
  const line = normLine(input.line);
  if (!input.account_id) throw new Error("No account");
  if (!line) throw new Error(`Unknown line "${input.line}" — inspire, upbeat, hydration or blue_lotus`);
  const level = input.level === null ? null : normLevel(input.level);
  if (level === undefined) throw new Error(`Unknown level "${input.level}" — interested, would_preorder, not_interested or clear`);
  const cases = num(input.cases);
  if (cases != null && cases < 0) throw new Error("Cases can't be negative");
  return {
    account_id: input.account_id, line, level,
    cases, note: String(input.note ?? "").trim() || null, via: String(input.via ?? "").trim() || null,
    ...(by ? { created_by: by } : {}),
  };
}
export const isEmptyRow = (r) => !r?.level && num(r?.cases) == null && !String(r?.note || "").trim();

export function stateFlag(line, account = {}, rules = [], today = new Date()) {
  const st = String(account?.state || "").trim().toUpperCase();
  if (line === "inspire") {
    if (!st) return { flag: "check", label: "No state on the account" };
    const rule = ruleFor(rules, st);
    if (!rule) return { flag: "check", label: `No state rules on file for ${st}` };
    const chans = channelsFor(account.account_type);
    const parts = chans.map((ch) => ({ ch, ...complianceFor(rule, { line: "INSPIRE", channel: ch, today }) }));
    if (rule.kratom_status === "banned" || parts.every((p) => p.level === "blocked")) return { flag: "blocked", label: `INSPIRE can't be sold in ${st}` };
    const local = shipBlocked({ ...rule, kratom_d2c: "ok" }, { city: account.city, county: account.county });
    if (local.blocked) return { flag: "blocked", label: local.reason };
    const off = parts.filter((p) => p.level === "blocked").map((p) => CHANNELS[p.ch]);
    if (off.length) return { flag: "check", label: `INSPIRE not ${off.join(" or ")} in ${st}` };
    if (parts.some((p) => p.tone === "amber")) return { flag: "check", label: isStale(rule, today) ? `${st} rules due for re-verifying` : `${st}: check INSPIRE rules` };
    return { flag: null, label: null };
  }
  if (line === "hydration" && st) {
    const rule = ruleFor(rules, st);
    if (rule?.kava_note) return { flag: "check", label: `${st}: check kava rules` };
  }
  return { flag: null, label: null };
}

const positive = (lv) => lv === "interested" || lv === "would_preorder";
const blank = () => ({ accounts: 0, wouldPreorder: 0, cases: 0 });
const add = (b, r) => { b.accounts += 1; if (r.level === "would_preorder") b.wouldPreorder += 1; b.cases += num(r.cases) || 0; };

export function rollup(rows = [], accounts = [], { rules = [], today = new Date(), lines = INTEREST_LINES.map((l) => l.key) } = {}) {
  const acct = new Map((accounts || []).map((a) => [a.id, a]));
  const out = {};
  for (const key of lines) out[key] = { line: key, label: LINE[key]?.label || key, accounts: 0, interested: 0, wouldPreorder: 0, notInterested: 0, cases: 0, cans: 0, byType: {}, byState: {}, blocked: [], check: [] };
  for (const r of rows || []) {
    const L = out[r.line];
    if (!L || !r.level) continue;
    const a = acct.get(r.account_id) || { id: r.account_id, name: "(account gone)" };
    if (r.level === "not_interested") { L.notInterested += 1; continue; }
    if (!positive(r.level)) continue;
    const f = stateFlag(r.line, a, rules, today);
    const who = { account_id: a.id, name: a.name, state: a.state || null, level: r.level, cases: num(r.cases), label: f.label };
    if (f.flag === "blocked") { L.blocked.push(who); continue; }
    if (f.flag === "check") L.check.push(who);
    L.accounts += 1;
    if (r.level === "would_preorder") L.wouldPreorder += 1; else L.interested += 1;
    L.cases += num(r.cases) || 0;
    add((L.byType[a.account_type || "other"] ||= blank()), r);
    add((L.byState[String(a.state || "").toUpperCase() || "—"] ||= blank()), r);
  }
  for (const L of Object.values(out)) L.cans = L.cases * CASE_CANS;
  return out;
}

export const isSecondDrink = (q) => /second drink/i.test(`${q?.topic || ""} ${q?.question || ""}`);

const TYPE_LABEL = { kava_bar: "Kava bar", lifestyle_club: "Premium club", bar: "Bar / restaurant", hotel_bar: "Hotel bar", na_bottle_shop: "NA bottle shop", kava_shop: "Kava shop", kratom_shop: "Kratom shop", smoke_shop: "Smoke shop", vape_shop: "Vape shop", grocery: "Grocery", liquor_store: "Liquor store", wellness: "Wellness store", retail: "Retail", other: "Other" };
export const typeLabel = (t) => TYPE_LABEL[t] || String(t || "Other").replace(/_/g, " ");

export function splitText(split = {}, label = (k) => k) {
  return Object.entries(split).sort((a, b) => b[1].accounts - a[1].accounts || b[1].cases - a[1].cases || a[0].localeCompare(b[0]))
    .map(([k, v]) => `${label(k)} ${v.accounts}${v.wouldPreorder || v.cases ? ` (${[v.wouldPreorder && `${v.wouldPreorder} would pre-order`, v.cases && casesText(v.cases)].filter(Boolean).join(", ")})` : ""}`);
}

const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const casesText = (n) => `${Number.isInteger(n) ? n : n.toFixed(1)} case${n === 1 ? "" : "s"}`;
export function lineText(L) {
  const bits = [`${plural(L.accounts, "account")} interested`, `${L.wouldPreorder} would pre-order`, `${casesText(L.cases)}${L.cases ? ` (${L.cans} cans)` : ""}`];
  if (L.notInterested) bits.push(`${L.notInterested} not interested`);
  if (L.blocked.length) bits.push(`${L.blocked.length} in a state where it can't be sold (not counted)`);
  return `${L.label}: ${bits.join(" · ")}`;
}
