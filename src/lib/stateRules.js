
export const LINES = ["HYDRATION", "INSPIRE"];
export const CHANNELS = {
  onprem: "on-premise",
  retail: "retail shelf",
  d2c: "shipping to customers",
};
const CHANNEL_COLUMN = { onprem: "kratom_onprem", retail: "kratom_retail", d2c: "kratom_d2c", event: "kratom_onprem", creator: "kratom_d2c" };
const LEVEL_RANK = { ok: 0, caution: 1, blocked: 2 };
const TONE_RANK = { grey: 0, teal: 1, amber: 2, rose: 3 };
export const STATUS_LABEL = {
  banned: "Banned", closed: "Closed — legal on paper, a kratom drink can't be sold",
  regulated: "Regulated", unregulated: "No state kratom law", watch: "Unclear — being watched",
};

const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d || "").slice(0, 10));
const up = (s) => String(s || "").trim().toUpperCase();

export function channelsFor(accountType) {
  const t = String(accountType || "");
  const ch = [];
  if (!["retail", "na_bottle_shop", "grocery", "liquor_store", "wellness"].includes(t)) ch.push("onprem");
  if (!["lifestyle_club", "bar", "hotel_bar"].includes(t)) ch.push("retail");
  return ch;
}

export function ruleFor(rules, state) {
  const st = up(state);
  if (!st || st === "US" || !rules) return null;
  if (Array.isArray(rules)) return rules.find((r) => up(r.state) === st) || null;
  return rules[st] || null;
}
export const byState = (rows = []) => Object.fromEntries(rows.map((r) => [up(r.state), r]));

export const isStale = (rule, today = new Date()) => !!rule?.next_review && iso(rule.next_review) < iso(today);

function inspireBullets(rule, channel) {
  const b = [];
  if (rule.kratom_age_min) b.push(`${rule.kratom_age_min}+ only.`);
  if (rule.beverage_format_ban) b.push("No kratom in a conventional food or beverage — blends included.");
  if (rule.extract_ban) b.push("Pure leaf only — no extracts.");
  if (rule.limits) b.push(rule.limits);
  if (rule.seller_duties) b.push(`Seller: ${rule.seller_duties}`);
  if ((channel === "onprem" || channel === "event") && rule[CHANNEL_COLUMN[channel]] === "caution")
    b.push(`${rule.kratom_status === "unregulated" ? "No state kratom law, but the" : "The"} food code applies — FDA calls kratom an unsafe additive in conventional food; ask the health department before pouring.`);
  if ((rule.local_bans || []).length) b.push(`Not in ${rule.local_bans.join(", ")} (local bans).`);
  if (rule.watch) b.push(`Watch: ${rule.watch}`);
  return b;
}

export function complianceFor(rule, { line = "INSPIRE", channel = "retail", today = new Date() } = {}) {
  const L = up(line);
  if (!rule) return { tone: "grey", headline: `No state rules on file`, bullets: [], stale: false, verifiedAt: null, level: null };
  const stale = isStale(rule, today);
  const base = { stale, verifiedAt: iso(rule.verified_at) || null, state: up(rule.state) };
  if (L === "HYDRATION") {
    const r = rule.kava_note
      ? { tone: "amber", headline: `HYDRATION in ${base.state}: check the kava rules`, bullets: [rule.kava_note], level: "caution" }
      : { tone: "teal", headline: `HYDRATION in ${base.state}: no state kava restriction on file`, bullets: [], level: "ok" };
    return { ...base, ...r, tone: stale && r.tone === "teal" ? "amber" : r.tone };
  }
  const level = rule[CHANNEL_COLUMN[channel] || "kratom_retail"] || "caution";
  const where = CHANNELS[channel] || (channel === "event" ? "at events" : channel === "creator" ? "creator kits" : channel);
  const headline = rule.kratom_status === "banned"
    ? `INSPIRE banned in ${base.state} — never ship, sample or pitch it`
    : level === "blocked" ? `INSPIRE not sold in ${base.state} (${where})`
    : `INSPIRE ${where} in ${base.state}: ${level === "ok" ? "ok" : "caution"}`;
  const flagged = level === "caution" || rule.kratom_status === "watch" || (rule.local_bans || []).length > 0 || stale;
  const tone = level === "blocked" ? "rose" : flagged ? "amber" : "teal";
  return { ...base, tone, headline, bullets: rule.kratom_status === "banned" ? [rule.limits].filter(Boolean) : inspireBullets(rule, channel), level };
}

export function accountCompliance(rule, accountType, today = new Date()) {
  const hydration = { line: "HYDRATION", ...complianceFor(rule, { line: "HYDRATION", today }) };
  const parts = channelsFor(accountType).map((ch) => ({ ch, ...complianceFor(rule, { line: "INSPIRE", channel: ch, today }) }));
  if (!rule || !parts.length) return [hydration, { line: "INSPIRE", ...complianceFor(rule, { line: "INSPIRE", today }) }];
  const worst = parts.reduce((a, b) => (TONE_RANK[b.tone] > TONE_RANK[a.tone] || LEVEL_RANK[b.level] > LEVEL_RANK[a.level] ? b : a));
  const headline = rule.kratom_status === "banned" || parts.length === 1
    ? worst.headline
    : `INSPIRE in ${up(rule.state)}: ${parts.map((p) => `${CHANNELS[p.ch]} ${p.level}`).join(" · ")}`;
  const bullets = [...new Set(parts.flatMap((p) => p.bullets))];
  return [hydration, { line: "INSPIRE", ...worst, headline, bullets }];
}

export function shipBlocked(rule, place = {}) {
  if (!rule) return { blocked: false, reason: "No state rules on file — check before shipping", unknown: true };
  if (rule.kratom_d2c === "blocked") return { blocked: true, reason: `INSPIRE can't be shipped to ${up(rule.state)}` };
  const names = [place.city, place.county].filter(Boolean).map((s) => String(s).toLowerCase());
  const hit = (rule.local_bans || []).find((b) => names.some((n) => String(b).toLowerCase().split(/\s*\/\s*/).some((part) => part === n || part.replace(/ county$/, "") === n.replace(/ county$/, ""))));
  if (hit) return { blocked: true, reason: `INSPIRE is banned in ${hit}, ${up(rule.state)}` };
  return { blocked: false, reason: null };
}

export function noShipList(rules = []) {
  const rows = (Array.isArray(rules) ? rules : Object.values(rules)).filter((r) => up(r.state) !== "US");
  const states = rows.filter((r) => r.kratom_d2c === "blocked").map((r) => up(r.state)).sort();
  const locals = rows.filter((r) => r.kratom_d2c !== "blocked").flatMap((r) => (r.local_bans || []).map((b) => `${b}, ${up(r.state)}`)).sort();
  return { states, locals };
}
export function footerText(rules = []) {
  const { states, locals } = noShipList(rules);
  return `Must be 21+ to purchase. Not available for shipment to: ${[...states, ...locals].join("; ")}. `
    + "These statements have not been evaluated by the FDA. This product is not intended to diagnose, treat, cure or prevent any disease.";
}

export function outreachBlock(rule, { line = "HYDRATION", accountType = null, today = new Date() } = {}) {
  if (!rule) return null;
  const st = up(rule.state);
  if (up(line) === "INSPIRE") {
    const parts = channelsFor(accountType).map((ch) => complianceFor(rule, { line: "INSPIRE", channel: ch, today }));
    if (parts.some((p) => p.level === "blocked")) return { code: "inspire_blocked", label: `INSPIRE not sold in ${st}`, tone: "rose" };
    if (parts.some((p) => p.tone === "amber")) return { code: "inspire_check", label: `${st}: check INSPIRE rules`, tone: "amber", soft: true };
    return null;
  }
  if (rule.kava_note) return { code: "kava_check", label: `${st}: check kava rules`, tone: "amber", soft: true };
  return null;
}

export const dueForReview = (rules = [], today = new Date()) =>
  (Array.isArray(rules) ? rules : Object.values(rules)).filter((r) => isStale(r, today)).sort((a, b) => iso(a.next_review).localeCompare(iso(b.next_review)));

export function stateLine(rule, accountType) {
  if (!rule) return null;
  const [u, k] = accountCompliance(rule, accountType);
  return `  State rules (${up(rule.state)}, verified ${iso(rule.verified_at)}${isStale(rule) ? " — RE-VERIFY" : ""}): ${k.headline}; ${u.headline.replace(/^HYDRATION in \w+: /, "HYDRATION: ")}`;
}

export const RISK_GROUPS = [
  { key: "banned", label: "Banned", tone: "rose" },
  { key: "closed", label: "Closed to kratom drinks", tone: "amber" },
  { key: "watch", label: "Unclear — watched", tone: "amber", faint: true },
  { key: "regulated", label: "Regulated", tone: "grey" },
  { key: "unregulated", label: "No state kratom law", tone: "grey" },
];
export function riskMap(rules = [], today = new Date()) {
  const rows = (Array.isArray(rules) ? rules : Object.values(rules)).filter((r) => r && up(r.state) && up(r.state) !== "US");
  const states = {};
  const counts = Object.fromEntries(RISK_GROUPS.map((g) => [g.key, 0]));
  for (const r of rows) {
    const g = RISK_GROUPS.find((x) => x.key === r.kratom_status) || null;
    if (g) counts[g.key] += 1;
    states[up(r.state)] = { state: up(r.state), group: g?.key || null, tone: g?.tone || "grey", faint: !!g?.faint, label: STATUS_LABEL[r.kratom_status] || "No status on file", stale: isStale(r, today) };
  }
  const stale = Object.values(states).filter((s) => s.stale).map((s) => s.state).sort();
  return { states, counts, stale };
}

export const DISTRIBUTOR_GROUPS = [
  { key: "ok", label: "states ok", tone: "teal" },
  { key: "caution", label: "caution", tone: "amber" },
  { key: "blocked", label: "blocked", tone: "rose" },
  { key: "reverify", label: "re-verify", tone: "amber" },
];
export function distributorStates(line, rules = [], today = new Date()) {
  const L = up(line) === "INSPIRE" ? "INSPIRE" : "HYDRATION";
  const rows = (Array.isArray(rules) ? rules : Object.values(rules || {})).filter((r) => r && up(r.state) && up(r.state) !== "US");
  const groups = { ok: [], caution: [], blocked: [], reverify: [] };
  for (const r of rows) {
    const c = complianceFor(r, { line: L, channel: "retail", today });
    const state = up(r.state);
    const note = c.bullets?.[0] || null;
    const flagged = c.level === "caution" || (L === "INSPIRE" && (r.kratom_status === "watch" || (r.local_bans || []).length > 0));
    if (c.level === "blocked") groups.blocked.push({ state, level: "blocked", stale: c.stale, note });
    else if (c.stale) groups.reverify.push({ state, level: "reverify", was: flagged ? "caution" : "ok", note });
    else if (flagged) groups.caution.push({ state, level: "caution", note });
    else groups.ok.push({ state, level: "ok", note: null });
  }
  for (const k of Object.keys(groups)) groups[k].sort((a, b) => a.state.localeCompare(b.state));
  const counts = Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.length]));
  const shown = DISTRIBUTOR_GROUPS.filter((g) => g.key !== "reverify" || counts.reverify);
  const summary = `${L}: ${shown.map((g) => `${counts[g.key]} ${g.label}`).join(" · ")}`;
  return { line: L, groups, counts, total: rows.length, summary };
}
