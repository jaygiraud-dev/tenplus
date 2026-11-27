
import { STAGES, stagePatch } from "./financing.js";

const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const strList = (v) => (Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean) : []);
const DAY = 86400000;

export const DEFAULT_CONFIG = {
  issuer: "TenPlus",
  issuer_confirmed: true,
  round_event_id: null,
  outreach: {
    enabled: false,
    gmail_account: "hendra",
    weekly_first_touch_cap: null,
    cap_window_days: 7,
    follow_up_days: [7, 21],
    nurture_after_days: 21,
    update_gap_days: 25,
    max_words: 120,
    style_query: "",
    timezone: "America/Vancouver",
  },
  approved_facts: [],
  eligibility: {
    approvers: ["dylan@mytenplus.com", "hendra@mytenplus.com"],
  },
  blocked_terms: ["valuation", "guaranteed", "10x", "cures", "treats"],
  scoring: { warm_path_bonus: 15, warm_path_min_strength: 3, min_score_for_outreach: 60 },
};
export const SENDERS = {
  hendra: { account: "hendra", name: "Hendra", full_name: "Hendra", title: "Co-founder & COO, TenPlus" },
  dylan: { account: "dylan", name: "Dylan", full_name: "Dylan", title: "Founder, TenPlus" },
};
export const senderFor = (account) => SENDERS[account === "dylan" ? "dylan" : "hendra"];

export const RETIRED_CONFIG_KEYS = [["eligibility", "allowed_bases"], ["eligibility", "allowed_jurisdictions"], ["counsel"]];

export function normConfig(raw) {
  const c = isObj(raw) ? raw : {};
  const D = DEFAULT_CONFIG;
  const o = isObj(c.outreach) ? c.outreach : {};
  const el = isObj(c.eligibility) ? c.eligibility : {};
  const sc = isObj(c.scoring) ? c.scoring : {};
  const gaps = Array.isArray(o.follow_up_days) && o.follow_up_days.length >= 2 ? o.follow_up_days.map((d) => Math.max(1, num(d, 7))) : D.outreach.follow_up_days;
  return {
    issuer: String(c.issuer ?? D.issuer),
    issuer_confirmed: c.issuer_confirmed == null ? D.issuer_confirmed : c.issuer_confirmed === true,
    round_event_id: c.round_event_id || null,
    outreach: {
      enabled: o.enabled === true,
      gmail_account: o.gmail_account === "dylan" ? "dylan" : "hendra",
      weekly_first_touch_cap: o.weekly_first_touch_cap == null || o.weekly_first_touch_cap === "" || !Number.isFinite(Number(o.weekly_first_touch_cap))
        ? null : Math.max(0, Math.round(Number(o.weekly_first_touch_cap))),
      cap_window_days: Math.max(1, Math.round(num(o.cap_window_days, D.outreach.cap_window_days))),
      follow_up_days: gaps,
      nurture_after_days: Math.max(1, num(o.nurture_after_days, D.outreach.nurture_after_days)),
      update_gap_days: Math.max(1, num(o.update_gap_days, D.outreach.update_gap_days)),
      max_words: Math.max(40, Math.round(num(o.max_words, D.outreach.max_words))),
      style_query: String(o.style_query || "").trim().slice(0, 500),
      timezone: String(o.timezone || D.outreach.timezone),
    },
    approved_facts: strList(c.approved_facts).map((f) => f.slice(0, 280)).slice(0, 40),
    eligibility: {
      approvers: Array.isArray(el.approvers) ? strList(el.approvers).map((e) => e.toLowerCase()) : D.eligibility.approvers,
    },
    blocked_terms: Array.isArray(c.blocked_terms) ? strList(c.blocked_terms) : D.blocked_terms,
    scoring: {
      warm_path_bonus: num(sc.warm_path_bonus, D.scoring.warm_path_bonus),
      warm_path_min_strength: num(sc.warm_path_min_strength, D.scoring.warm_path_min_strength),
      min_score_for_outreach: num(sc.min_score_for_outreach, D.scoring.min_score_for_outreach),
    },
  };
}

export const RUBRIC = {
  category_fit:    { label: "Category fit",    weight: 30, full: "Prior deal in non-alc / alt-alcohol, functional, or adaptogen beverage", zero: "Only non-beverage CPG" },
  stage_fit:       { label: "Stage fit",       weight: 20, full: "Writes pre-revenue or early-revenue seed checks", zero: "Series A+ only" },
  check_size:      { label: "Check size",      weight: 15, full: "$250K–$1M typical check", zero: "Under $25K or over $2M" },
  kava_comfort:    { label: "Kava comfort",    weight: 15, full: "Backed a kava or other novel-botanical beverage brand", zero: "Public stance against novel botanicals" },
  strategic_value: { label: "Strategic value", weight: 10, full: "Brings US retail or distributor access (grocery, convenience, bars)", zero: "Capital only" },
  recency:         { label: "Recency",         weight: 10, full: "Beverage deal in the last 12 months", zero: "Last beverage deal over 3 years ago" },
};
export const RUBRIC_KEYS = Object.keys(RUBRIC);

export function normBreakdown(raw) {
  const b = isObj(raw) ? raw : {};
  const out = {};
  for (const k of RUBRIC_KEYS) {
    const c = isObj(b[k]) ? b[k] : (b[k] != null ? { pts: b[k] } : null);
    if (!c) continue;
    out[k] = { pts: Math.max(0, Math.min(RUBRIC[k].weight, Math.round(num(c.pts)))), why: String(c.why || "").trim().slice(0, 240) };
  }
  return out;
}

export function fitScore(breakdown, overrides) {
  const b = normBreakdown(breakdown);
  const o = isObj(overrides) ? overrides : {};
  let total = 0;
  for (const k of RUBRIC_KEYS) {
    const v = o[k] != null && o[k] !== "" ? num(o[k], NaN) : b[k]?.pts;
    if (!Number.isFinite(v)) return null;
    total += Math.max(0, Math.min(RUBRIC[k].weight, v));
  }
  return Math.round(total);
}

export const bestWarmPath = (paths) =>
  (paths || []).filter((p) => p && p.status !== "declined").sort((a, b) => num(b.strength) - num(a.strength))[0] || null;

export function outreachPriority(p, paths, cfg) {
  const best = bestWarmPath(paths);
  const bonus = best && num(best.strength) >= cfg.scoring.warm_path_min_strength ? cfg.scoring.warm_path_bonus : 0;
  return num(p?.fit_score) + bonus;
}

const monthsBetween = (a, b) => (new Date(b) - new Date(a)) / (DAY * 30.44);
const validDate = (s) => /^\d{4}-\d{2}(-\d{2})?$/.test(String(s || "")) && !isNaN(new Date(String(s).length === 7 ? s + "-01" : s));
const asDate = (s) => (String(s).length === 7 ? s + "-01" : String(s));
export const isUrl = (s) => /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(String(s || "").trim());

export function hardFilterFailures(c, today) {
  const ev = isObj(c?.evidence) ? c.evidence : {};
  const out = [];
  if (!validDate(ev.last_cpg_deal_date)) out.push("no dated consumer / CPG deal given");
  else if (monthsBetween(asDate(ev.last_cpg_deal_date), today) > 36) out.push("no consumer or CPG investment in the last 36 months");
  if (!isUrl(ev.cpg_deal_url)) out.push("no source URL showing a beverage or CPG deal");
  if (ev.not_deploying === true) out.push("publicly not deploying");
  if (!validDate(ev.last_deal_date)) out.push("can't verify still deploying: no dated recent deal");
  else if (monthsBetween(asDate(ev.last_deal_date), today) > 18) out.push("inactive: no new deal in 18 months");
  if (num(ev.min_check_usd) > 2_000_000) out.push("minimum check above $2M");
  if (num(ev.leads_only_above_revenue_usd) >= 10_000_000) out.push("leads only at $10M+ revenue");
  return out;
}

const FIRM_NOISE = new Set(["the", "llc", "lp", "llp", "inc", "ltd", "co", "corp", "company", "capital", "ventures", "venture", "partners", "partner", "management", "group", "fund", "funds", "holdings", "investments", "vc", "and"]);
const words = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
export const normName = (s) => words(s).join(" ");
export const normFirm = (s) => words(s).filter((w) => !FIRM_NOISE.has(w)).join(" ");
export const dedupeKey = ({ name, firm }) => `${normFirm(firm)}|${normName(name)}`;
export const normEmail = (s) => String(s || "").trim().toLowerCase();

export const ARCHETYPES = ["cpg_fund", "strategic", "operator_angel", "angel", "family_office", "other"];

export function normProspectInput(c) {
  const src = isObj(c) ? c : {};
  const urls = [...new Set([...strList(src.source_urls), ...(isUrl(src.evidence?.cpg_deal_url) ? [String(src.evidence.cpg_deal_url).trim()] : [])].filter(isUrl))];
  const breakdown = normBreakdown(src.fit_breakdown);
  const email = normEmail(src.email);
  const intOrNull = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)));
  return {
    name: String(src.name || "").trim().slice(0, 200),
    firm: String(src.firm || "").trim().slice(0, 200) || null,
    archetype: ARCHETYPES.includes(src.archetype) ? src.archetype : "other",
    email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null,
    linkedin_url: isUrl(src.linkedin_url) ? String(src.linkedin_url).trim() : null,
    jurisdiction: String(src.jurisdiction || "").trim().slice(0, 40) || null,
    check_size_min_usd: intOrNull(src.check_size_min_usd),
    check_size_max_usd: intOrNull(src.check_size_max_usd),
    thesis_notes: readableText(String(src.thesis_notes || "").trim().slice(0, 2000)) || null,
    fit_breakdown: breakdown,
    fit_score: fitScore(breakdown, {}),
    why_tenplus: String(src.why_tenplus || "").trim().split("\n")[0].slice(0, 280) || null,
    evidence: isObj(src.evidence) ? src.evidence : {},
    source_urls: urls,
    tags: normTags(src.tags),
  };
}

export function normTags(v) {
  const list = Array.isArray(v) ? v : String(v || "").split(",");
  const seen = new Set(), out = [];
  for (const t of list) {
    const tag = String(t || "").replace(/\s+/g, " ").trim().slice(0, 40);
    if (tag && !seen.has(tag.toLowerCase())) { seen.add(tag.toLowerCase()); out.push(tag); }
  }
  return out.slice(0, 12);
}
export function tidyText(s) {
  let t = String(s ?? "").replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").replace(/\t/g, "  ");
  t = t.replace(/[ \t]+\n/g, "\n");
  t = t.replace(/\s+[•▪●◦]\s+/g, "\n• ").replace(/^[•▪●◦]\s*/gm, "• ");
  t = t.replace(/ · (?=[A-Z0-9$])/g, "\n• ");
  t = t.replace(/ (\d{1,2}[.)]) (?=[A-Za-z])/g, "\n$1 ");
  t = t.replace(/\n{3,}/g, "\n\n").replace(/ {2,}/g, " ");
  return t.trim();
}

const NOT_AN_END = /(?:\b(?:e\.g|i\.e|etc|vs|approx|incl|est|Inc|Ltd|Co|Corp|LLC|St|Ave|Rd|Mr|Mrs|Ms|Dr|Jr|Sr|No|Mt|Ft|U\.S|U\.K|[A-Z]))$/;
export function splitSentences(line) {
  const out = [];
  let start = 0;
  const re = /([.!?])["”’)]?\s+(?=[A-Z0-9$(“"‘'])/g;
  let m;
  while ((m = re.exec(line))) {
    const before = line.slice(start, m.index);
    if (m[1] === "." && NOT_AN_END.test(before)) continue;
    out.push(line.slice(start, m.index + m[0].trimEnd().length).trim());
    start = m.index + m[0].length;
  }
  out.push(line.slice(start).trim());
  return out.filter(Boolean);
}
export function readableText(s) {
  const t = tidyText(s);
  if (!t) return t;
  return t.split("\n").map((line) => {
    const bullet = /^• /.test(line);
    const body = bullet ? line.slice(2) : line;
    const parts = splitSentences(body);
    if (parts.length < 2) return line;
    return parts.map((x) => "• " + x).join("\n");
  }).join("\n");
}

export const CA_REGIONS = ["BC", "AB", "SK", "MB", "ON", "QC", "NB", "NS", "PE", "NL", "YT", "NT", "NU", "CANADA", "CA-BC", "CA-ON"];
export const isCanadian = (jurisdiction) => {
  const j = String(jurisdiction || "").trim().toUpperCase();
  return !!j && (CA_REGIONS.includes(j) || /\bCANADA\b/.test(j) || /^CA-/.test(j));
};
const PLACEHOLDER = /partner to identify|\btbd\b|unknown|\(/i;
export function apolloMatchBody(p) {
  const name = String(p?.name || "").trim();
  const parts = name.split(/\s+/).filter(Boolean);
  if (!name || parts.length < 2 || PLACEHOLDER.test(name)) return { error: "Add the person's full name first — Apollo looks up a person, not a firm" };
  const body = { first_name: parts[0], last_name: parts.slice(1).join(" "), reveal_personal_emails: false, reveal_phone_number: false };
  if (p.firm) body.organization_name = String(p.firm).trim();
  if (isUrl(p.linkedin_url)) body.linkedin_url = String(p.linkedin_url).trim();
  return { body };
}
export function apolloEmailFrom(res) {
  const person = isObj(res) && isObj(res.person) ? res.person : null;
  if (!person) return { email: null, status: "not_found" };
  const raw = normEmail(person.email);
  const real = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(raw) && !/^email_not_unlocked@/.test(raw);
  const status = String(person.email_status || (real ? "unknown" : "unavailable")).toLowerCase();
  return {
    email: real && status === "verified" ? raw : null,
    status: real ? status : "unavailable",
    title: person.title || null,
    linkedin_url: isUrl(person.linkedin_url) ? person.linkedin_url : null,
  };
}

export const STEPS = {
  sourced:         { label: "Sourced",         help: "Found by the list builder; not scored yet." },
  scored:          { label: "Scored",          help: "Scored. Waiting for Hendra to confirm eligibility." },
  queued:          { label: "Queued",          help: "Eligible and in the round. The drafter writes its first touch (or an intro request) next." },
  rapport:         { label: "Rapport series",  help: "Getting the rapport series — no pitch, no deck link. The pitch sequence waits; a reply stops it." },
  intro_requested: { label: "Intro requested", help: "A connector was asked for an intro. Waiting on them." },
  first_touch:     { label: "First touch",     help: "First email sent." },
  follow_up:       { label: "Follow-up",       help: "Follow-up sent." },
  check_in:        { label: "Check-in",        help: "Check-in sent. No reply means nurture next." },
  nurture:         { label: "Nurture",         help: "Monthly update only — never another cold touch." },
  replied:         { label: "Replied",         help: "They answered. The sequence stops; Hendra has the thread." },
};
export const STEP_ORDER = Object.keys(STEPS);

export const TOUCH_KINDS = {
  intro_request:    { label: "Intro request",    first: true, cold: true, to: "connector" },
  first_touch:      { label: "First touch",      first: true, cold: true },
  follow_up:        { label: "Follow-up",        cold: true },
  check_in:         { label: "Check-in",         cold: true },
  rapport:          { label: "Rapport email",    cold: true, rapport: true },
  update:           { label: "Investor update" },
  diligence_answer: { label: "Diligence answer", reply: true },
  meeting_reply:    { label: "Meeting reply",    reply: true },
  reply_in:         { label: "Reply received",   inbound: true },
};
export const effectiveStep = (p) =>
  (!p?.step || p.step === "sourced" || p.step === "scored") && p?.eligibility_status === "verified" && p?.event_id ? "queued" : (p?.step || "sourced");

export const STEP_AFTER_SEND = { intro_request: "intro_requested", rapport: "rapport", first_touch: "first_touch", follow_up: "follow_up", check_in: "check_in" };

export const LIVE_TOUCH = new Set(["drafting", "drafted", "sent", "replied", "discarded"]);
const ts = (v) => (v ? new Date(v).getTime() : NaN);

export function firstTouchesInWindow(touches, now, days) {
  const from = ts(now) - days * DAY;
  return (touches || []).filter((t) => TOUCH_KINDS[t.kind]?.first && LIVE_TOUCH.has(t.status) && ts(t.created_at) > from && ts(t.created_at) <= ts(now)).length;
}

export const pausedByDiscard = (p, touches) =>
  (touches || []).some((t) => t.prospect_id === p?.id && TOUCH_KINDS[t.kind]?.cold && t.status === "discarded" && !t.released_at);
export const hasReplied = (p, touches) =>
  (touches || []).some((t) => t.prospect_id === p?.id && t.status === "received" && !t.warm_path_id);

export function sequenceDue(p, touches, paths, cfg, now) {
  const mine = (touches || []).filter((t) => t.prospect_id === p.id);
  if (mine.some((t) => t.status === "drafted" || t.status === "drafting")) return null;
  if (pausedByDiscard(p, mine) || hasReplied(p, mine)) return null;
  const lastSent = (kind) => mine.filter((t) => t.kind === kind && t.sent_at).sort((a, b) => ts(b.sent_at) - ts(a.sent_at))[0] || null;
  const at = (t, days) => new Date(ts(t.sent_at) + days * DAY).toISOString();
  const [gap1, gap2] = cfg.outreach.follow_up_days;
  switch (effectiveStep(p)) {
    case "queued": {
      const best = bestWarmPath(paths);
      if (best && num(best.strength) >= cfg.scoring.warm_path_min_strength && best.status === "candidate") return { kind: "intro_request", due_at: new Date(ts(now)).toISOString(), warm_path_id: best.id };
      return { kind: "first_touch", due_at: new Date(ts(now)).toISOString() };
    }
    case "intro_requested": {
      const asked = (paths || []).filter((w) => ["asked", "intro_made", "declined"].includes(w.status));
      return asked.length && asked.every((w) => w.status === "declined") ? { kind: "first_touch", due_at: new Date(ts(now)).toISOString() } : null;
    }
    case "first_touch": { const t = lastSent("first_touch"); return t ? { kind: "follow_up", due_at: at(t, gap1) } : null; }
    case "follow_up":   { const t = lastSent("follow_up");   return t ? { kind: "check_in", due_at: at(t, gap2) } : null; }
    default: return null;
  }
}

export const RAPPORT_GAP_DAYS = 3;
export function rapportDue(p, touches, step, now, at = null) {
  const n = Math.round(Number(step));
  if (!Number.isFinite(n) || n < 1) return { code: "no_series_step", message: "A rapport email comes from a rapport series template (Rapport step 1, 2, 3 …)" };
  const mine = (touches || []).filter((t) => t.prospect_id === p.id && t.kind === "rapport" && LIVE_TOUCH.has(t.status));
  if (mine.some((t) => Number(t.series_step) === n)) return { code: "rapport_sent", message: `${p.name} already has rapport email ${n}` };
  const cur = effectiveStep(p);
  if (n === 1) return cur === "queued" ? null : { code: "rapport_late", message: `${p.name} is at ${STEPS[cur]?.label || cur} — the rapport series starts before the first touch` };
  if (cur !== "rapport") return { code: "rapport_not_started", message: `${p.name} isn't in the rapport series — start with email 1` };
  const prev = mine.filter((t) => Number(t.series_step) === n - 1 && t.sent_at).sort((a, b) => ts(b.sent_at) - ts(a.sent_at))[0];
  if (!prev) return { code: "rapport_order", message: `${p.name} hasn't been sent rapport email ${n - 1} yet` };
  const due = ts(prev.sent_at) + RAPPORT_GAP_DAYS * DAY;
  if (due > ts(at || now)) return { code: "too_early", message: `${p.name}'s rapport email ${n} isn't due until ${new Date(due).toISOString().slice(0, 10)}` };
  return null;
}

export function nurtureDue(p, touches, cfg, now) {
  const kind = p.step === "check_in" ? "check_in" : p.step === "rapport" ? "rapport" : null;
  if (!kind) return false;
  const t = (touches || []).filter((x) => x.prospect_id === p.id && x.kind === kind && x.sent_at).sort((a, b) => ts(b.sent_at) - ts(a.sent_at))[0];
  return !!t && ts(now) >= ts(t.sent_at) + cfg.outreach.nurture_after_days * DAY;
}

export const isDoNotContact = (p, today) => !!p?.do_not_contact || (!!p?.do_not_contact_until && String(p.do_not_contact_until) > String(today).slice(0, 10));
export function passDncUntil(today) {
  const d = new Date(String(today).slice(0, 10) + "T00:00:00Z");
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

export const CLAIM_RULES = [
  ["valuation", /\bvaluations?\b/i],
  ["valuation", /\b(pre|post)[- ]?money\b/i],
  ["valuation", /\b(valuation\s+)?cap\s+(of|at)\b/i],
  ["valuation", /\$\s?\d[\d,.]*\s*(k|m|mm|mn|million|b|bn|billion)?\s*(pre|post|cap)\b/i],
  ["valuation", /\bprice\s+per\s+share\b/i],
  ["valuation", /\b\d{1,2}\s?%\s*discount\b/i],
  ["projection", /\bproject(ed|ing|ions?)\b/i],
  ["projection", /\bforecast(s|ed|ing)?\b/i],
  ["projection", /\bpro[- ]forma\b/i],
  ["projection", /\brun[- ]?rate\b/i],
  ["projection", /\bon\s+track\s+to\b/i],
  ["projection", /\b(will|going\s+to|expect(s|ed)?\s+to|plan(s|ning)?\s+to|aim(s|ing)?\s+to)\s+(hit|reach|generate|do|make|exceed|cross|top|surpass)\s+\$?\d/i],
  ["projection", /\b(revenue|sales)\s+(target|goal|plan)s?\b/i],
  ["returns", /\bguarantee(d|s)?\b/i],
  ["returns", /\b\d{1,3}(\.\d+)?\s?x\b/i],
  ["returns", /\b(roi|irr)\b/i],
  ["returns", /\b(return|returns)\s+(of|on)\b/i],
  ["returns", /\bupside\b/i],
  ["returns", /\brisk[- ]free\b/i],
  ["returns", /\bcan'?t\s+lose\b/i],
  ["returns", /\bsure\s+(thing|bet)\b/i],
  ["health", /\bcur(e|es|ed|ing)\b/i],
  ["health", /\btreat(s|ed|ing|ment|ments)?\b/i],
  ["health", /\bheal(s|ed|ing)?\b/i],
  ["health", /\bprevent(s|ed|ing|ion)?\b/i],
  ["health", /\bdiagnos/i],
  ["health", /\b(anxiety|depression|insomnia|disease|disorders?|ptsd|adhd|addiction|withdrawal|pain\s+relief)\b/i],
  ["health", /\bclinical(ly)?\b/i],
  ["health", /\bfda[- ]?(approved|cleared)\b/i],
  ["health", /\bmedic(al|ine|inal|ation)\b/i],
  ["health", /\btherapeutic\b/i],
  ["health", /\bdetox/i],
];
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function blockedClaims(text, cfg) {
  const s = String(text || "");
  const hits = [];
  const seen = new Set();
  const push = (category, m) => {
    const key = `${category}|${m[0].toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    hits.push({ category, match: m[0], at: m.index });
  };
  for (const [category, re] of CLAIM_RULES) {
    const m = new RegExp(re.source, "gi");
    let x; while ((x = m.exec(s))) push(category, x);
  }
  const caught = new Set(hits.map((h) => h.at));
  for (const term of cfg?.blocked_terms || DEFAULT_CONFIG.blocked_terms) {
    const re = new RegExp(`(^|[^a-z0-9])(${escapeRe(term)})(?=$|[^a-z0-9])`, "gi");
    let x; while ((x = re.exec(s))) { const at = x.index + x[1].length; if (!caught.has(at)) push("term", { 0: x[2], index: at }); }
  }
  return hits.sort((a, b) => a.at - b.at);
}

export const SYSTEM_REFUSALS = new Set(["outreach_off", "unknown_kind", "reply_kind"]);
export const QUIET_REFUSALS = new Set([...SYSTEM_REFUSALS, "too_long", "no_deck_link", "says_need", "draft_deleted", "replied",
  "pending_draft", "not_due", "too_early", "wrong_touch", "update_too_soon"]);

export const NEED_RE = /\bneed(?:s|ed|ing|n['’]t)?\b/i;

export const DECK_LINK = "{{deck_link}}";
const NUM_RE = /\d[\d,]*(?:\.\d+)?/g;
const canonNum = (s) => { let t = s.replace(/,/g, ""); if (t.includes(".")) t = t.replace(/\.?0+$/, ""); return t.replace(/^0+(?=\d)/, "") || "0"; };
export const numbersIn = (text) => [...String(text || "").matchAll(NUM_RE)].map((m) => ({ match: m[0].replace(/,+$/, ""), value: canonNum(m[0]), at: m.index }));
export function unapprovedNumbers(text, allowed) {
  const ok = new Set((allowed || []).flatMap((s) => numbersIn(s).map((n) => n.value)));
  return numbersIn(text).filter((n) => !ok.has(n.value));
}
const LINK_RE = /\bhttps?:\/\/\S+|\bwww\.\S+/gi;
export const linksIn = (text) => [...String(text || "").matchAll(LINK_RE)].map((m) => ({ match: m[0], at: m.index }));
const linkHost = (url) => (String(url || "").replace(/^https?:\/\//i, "").replace(/^www\./i, "").match(/^[a-z0-9.-]+/i)?.[0] || "").replace(/\.+$/, "").toLowerCase();
export function approvedHosts(facts) {
  return new Set((facts || []).flatMap((f) => String(f).match(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi) || []).map(linkHost).filter((h) => h.includes(".")));
}
export function draftHolds(text, cfg, allow = []) {
  const hits = blockedClaims(text, cfg);
  const taken = new Set(hits.map((h) => h.at));
  for (const n of unapprovedNumbers(text, [...(cfg?.approved_facts || []), ...allow])) if (!taken.has(n.at)) hits.push({ category: "number", match: n.match, at: n.at });
  const sites = approvedHosts(cfg?.approved_facts);
  for (const l of linksIn(text)) if (!sites.has(linkHost(l.match))) hits.push({ category: "link", match: l.match, at: l.at });
  return hits.sort((a, b) => a.at - b.at);
}
export const wordCount = (text) => (String(text || "").trim().match(/\S+/g) || []).length;

export function draftRecipient(p, kind, paths, warm_path_id) {
  if (kind === "intro_request") return (paths || []).find((w) => w.id === warm_path_id)?.connector_email || null;
  return p?.email || null;
}

export function checkDraft({ cfg, prospect: p, event, touches = [], paths = [], kind, subject = "", body = "", now, warm_path_id = null, agent = true, series_step = null, send_at = null }) {
  const refusals = [];
  const refuse = (code, message) => refusals.push({ code, message });
  const today = new Date(ts(now)).toISOString().slice(0, 10);
  const k = TOUCH_KINDS[kind];

  if (!k || k.inbound) refuse("unknown_kind", `"${kind}" isn't a draft the agent can write`);
  else if (k.reply) refuse("reply_kind", "Reply drafts arrive with the diligence responder (milestone 4)");
  if (!cfg.outreach.enabled) refuse("outreach_off", "Outreach is switched off (Raise › Settings)");
  if (!p) { refuse("no_prospect", "No such prospect"); return { ok: false, refusals, blocked: [] }; }

  if (p.eligibility_status !== "verified") refuse("not_verified", `${p.name} hasn't been confirmed eligible`);
  if (isDoNotContact(p, today)) refuse("do_not_contact", `${p.name} is do-not-contact${p.do_not_contact_until ? ` until ${p.do_not_contact_until}` : ""}`);

  if (!p.event_id || !event) refuse("not_in_round", `${p.name} isn't an investor in the round yet`);
  else if (cfg.round_event_id && event.parent_id !== cfg.round_event_id) refuse("not_in_round", `${p.name} is in another round, not the one this raise fills`);
  else {
    const st = event.stage;
    if (k?.cold && !["target", "contacted"].includes(st)) refuse("stage_past_outreach", `${p.name} is at ${STAGES[st]?.label || st} — cold outreach is over`);
    if (STAGES[st]?.lost) refuse("stage_lost", `${p.name} ${st === "passed" ? "passed" : "was dropped"}`);
  }

  if (kind === "intro_request") {
    const wp = (paths || []).find((w) => w.id === warm_path_id) || null;
    if (!wp) refuse("no_warm_path", "An intro request needs its warm path");
    else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(wp.connector_email || ""))) refuse("no_recipient", `No email for connector ${wp.connector_name || ""}`.trim());
  } else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(p.email || ""))) refuse("no_recipient", `No email for ${p.name}`);

  if (k?.cold) {
    if (p.sourced_by === "agent" && num(p.fit_score, -1) < cfg.scoring.min_score_for_outreach) refuse("low_score", `Fit ${p.fit_score ?? "unscored"} is under ${cfg.scoring.min_score_for_outreach}`);
    if (effectiveStep(p) === "nurture") refuse("nurture", `${p.name} is in nurture: monthly update only`);
    else if (effectiveStep(p) === "replied" || hasReplied(p, touches)) refuse("replied", `${p.name} replied — Hendra has the thread`);
    else if (pausedByDiscard(p, touches)) refuse("draft_deleted", `Hendra deleted the last draft to ${p.name} — it waits for Redraft or Skip`);
    else if (k.rapport) {
      const r = rapportDue(p, touches, series_step, now, send_at);
      if (r) refuse(r.code, r.message);
    } else {
      const due = sequenceDue(p, touches, paths, cfg, now);
      if (!due) refuse("not_due", `No ${TOUCH_KINDS[kind]?.label.toLowerCase() || kind} is due for ${p.name}`);
      else if (due.kind !== kind) refuse("wrong_touch", `${p.name} is due a ${TOUCH_KINDS[due.kind].label.toLowerCase()}, not a ${k.label.toLowerCase()}`);
      else if (ts(due.due_at) > ts(now)) refuse("too_early", `${p.name}'s ${k.label.toLowerCase()} isn't due until ${due.due_at.slice(0, 10)}`);
    }
  }
  if (kind === "update" && !["nurture", "replied", "meeting", "committed"].includes(pipelineStage(p, event))) refuse("not_for_update", `${p.name} is mid-sequence or not contacted — the update goes to nurture and later`);
  if (kind === "update") {
    const last = (touches || []).filter((t) => t.prospect_id === p.id && t.kind === "update" && ["drafting", "drafted", "sent", "replied"].includes(t.status))
      .map((t) => ts(t.sent_at || t.created_at)).sort((a, b) => b - a)[0];
    if (last && ts(now) - last < cfg.outreach.update_gap_days * DAY) refuse("update_too_soon", `${p.name} had an update ${Math.floor((ts(now) - last) / DAY)} days ago — it's monthly`);
  }
  if ((touches || []).some((t) => t.prospect_id === p.id && (t.status === "drafted" || t.status === "drafting"))) refuse("pending_draft", `${p.name} already has a draft waiting in Gmail`);

  if (k?.first && cfg.outreach.weekly_first_touch_cap != null) {
    const used = firstTouchesInWindow(touches, now, cfg.outreach.cap_window_days);
    if (used >= cfg.outreach.weekly_first_touch_cap) refuse("cap_reached", `Weekly cap reached: ${used} of ${cfg.outreach.weekly_first_touch_cap} first touches in the last ${cfg.outreach.cap_window_days} days`);
  }

  if (agent && (k?.cold || kind === "update") && wordCount(body) > cfg.outreach.max_words) refuse("too_long", `${wordCount(body)} words — keep it under ${cfg.outreach.max_words}`);
  if (agent && NEED_RE.test(`${subject}\n${body}`)) refuse("says_need", `Don't write "need" — "we're looking for", "we'd like" or "could you" instead`);
  if (agent && kind === "first_touch" && !String(body || "").includes(DECK_LINK)) refuse("no_deck_link", `A first touch carries the deck: put ${DECK_LINK} where the link goes`);

  const connector = kind === "intro_request" ? (paths || []).find((w) => w.id === warm_path_id)?.connector_name : null;
  const blocked = draftHolds(`${subject}\n${body}`, cfg, [p.name, p.firm, connector].filter(Boolean));
  if (!String(body || "").trim()) refuse("empty", "Empty draft");
  return { ok: refusals.length === 0 && blocked.length === 0, refusals, blocked };
}

export function normGmailMessage(m) {
  const headers = {};
  for (const h of m?.payload?.headers || []) headers[String(h.name || "").toLowerCase()] = String(h.value || "");
  return { id: m?.id || null, threadId: m?.threadId || null, labelIds: m?.labelIds || [], internalDate: Number(m?.internalDate) || 0, headers };
}
const addressIn = (s) => (String(s || "").match(/[^\s<>"',;]+@[^\s<>"',;]+/g) || []).map((a) => a.toLowerCase());
export function sentMessageFor(touch, messages) {
  const from = ts(touch?.created_at) - 5 * 60000;
  return (messages || []).filter((m) => m.labelIds.includes("SENT") && m.internalDate >= from).sort((a, b) => a.internalDate - b.internalDate)[0] || null;
}
export function isAutoReply(m) {
  const h = m?.headers || {};
  if (h["auto-submitted"] && h["auto-submitted"].toLowerCase() !== "no") return true;
  if (h["x-autoreply"] || h["x-autorespond"] || /auto[_-]?reply/i.test(h["precedence"] || "")) return true;
  return /^\s*(auto(matic)?[ -]?reply|out of (the )?office|autoreply|away from|on vacation)\b/i.test(h.subject || "");
}
export function firstReply(messages, { since, me, from = null }) {
  const mine = String(me || "").toLowerCase();
  const allowed = from ? new Set(from.map((a) => String(a).toLowerCase())) : null;
  return (messages || []).filter((m) => {
    if (m.labelIds.includes("SENT") || m.labelIds.includes("DRAFT") || m.internalDate <= since || isAutoReply(m)) return false;
    const senders = addressIn(m.headers.from);
    if (mine && senders.includes(mine)) return false;
    return !allowed || senders.some((a) => allowed.has(a));
  }).sort((a, b) => a.internalDate - b.internalDate)[0] || null;
}
const SEQUENCE = ["sourced", "scored", "queued", "rapport", "intro_requested", "first_touch", "follow_up", "check_in"];
export function stepAfterSend(p, kind) {
  const to = STEP_AFTER_SEND[kind];
  const cur = effectiveStep(p);
  if (!to || cur === "replied" || cur === "nurture") return null;
  return SEQUENCE.indexOf(to) > SEQUENCE.indexOf(cur) ? to : null;
}
export function styleExample(text) {
  const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  for (const line of lines) {
    if (/^\s*On .+wrote:\s*$/.test(line) || /^-{2,}\s*(Original|Forwarded) Message/i.test(line) || /^_{5,}/.test(line) || /^From: .+/.test(line)) break;
    if (/^\s*>/.test(line)) continue;
    out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 1200)
    .replace(/[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}/gi, "[email]")
    .replace(/\+?\d[\d\s().-]{7,}\d/g, (m) => (m.replace(/\D/g, "").length >= 10 ? "[phone]" : m));
}

export const AGENT_STAGE_MOVES = {
  contacted: ["target"],
  passed:    ["target", "contacted", "meeting", "diligence"],
};
export function agentStagePatch(event, to, today) {
  const from = AGENT_STAGE_MOVES[to];
  if (!event || !from || !from.includes(event.stage)) return null;
  return stagePatch(event, to, today);
}

export const PIPELINE_STAGES = ["sourced", "scored", "queued", "rapport", "intro_requested", "first_touch", "follow_up", "check_in", "nurture", "replied", "meeting", "committed", "passed"];
export function pipelineStage(p, event) {
  const st = event?.stage;
  if (st && STAGES[st]?.lost) return "passed";
  if (["term_sheet", "docs", "funded"].includes(st)) return "committed";
  if (["meeting", "diligence"].includes(st)) return "meeting";
  return STEPS[effectiveStep(p)] ? effectiveStep(p) : "sourced";
}

export function investorRowFor(p, round, today) {
  return {
    parent_id: round.id, kind: round.kind, terms: {},
    counterparty: p.name, label: p.firm || (p.archetype && p.archetype !== "other" ? ARCHETYPE_LABEL[p.archetype] : "") || "",
    source: p.sourced_by === "agent" ? "Raise agent" : null,
    expected_amount: null, notes: p.why_tenplus || "",
    ...stagePatch({}, "target", today),
  };
}
export const ARCHETYPE_LABEL = { cpg_fund: "CPG fund", strategic: "Strategic", operator_angel: "Operator angel", angel: "Angel", family_office: "Family office", other: "Other" };

const ROLE_LABEL = /^(angel|operator|operator angel|family|family office|strategic|corporate|cvc|connector|advisor|adviser|friend|friends and family|vc|fund|cpg fund|investor|other)?$/;
export function profileFromInvestor(e) {
  const raw = String(e.label || "").trim();
  const label = raw.toLowerCase();
  const archetype = /family/.test(label) ? "family_office" : /operator/.test(label) ? "operator_angel" : /angel/.test(label) ? "angel"
    : /strategic|corporate|cvc/.test(label) ? "strategic" : /fund|vc|venture|capital/.test(label) ? "cpg_fund" : "other";
  const name = String(e.counterparty || e.label || "").trim();
  const firm = e.counterparty && !ROLE_LABEL.test(normName(raw)) ? raw : null;
  return {
    name, firm, archetype, event_id: e.id, sourced_by: "manual",
    step: !e.stage || e.stage === "target" ? "sourced" : "replied",
    dedupe_key: dedupeKey({ name, firm }),
    notes: e.notes || null,
  };
}

export function newInvestorProfile(d) {
  const name = String(d?.name || "").trim().slice(0, 200);
  const firm = String(d?.firm || "").trim().slice(0, 200) || null;
  const email = normEmail(d?.email);
  return {
    name, firm, archetype: ARCHETYPES.includes(d?.archetype) ? d.archetype : "other", sourced_by: "manual", step: "sourced",
    email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null,
    jurisdiction: String(d?.jurisdiction || "").trim().slice(0, 40) || null,
    ...(isUrl(d?.linkedin_url) ? { linkedin_url: String(d.linkedin_url).trim() } : {}),
    ...(normTags(d?.tags).length ? { tags: normTags(d.tags) } : {}),
    ...(String(d?.notes || "").trim() ? { notes: readableText(d.notes).slice(0, 4000) } : {}),
    dedupe_key: dedupeKey({ name, firm }),
  };
}

export function investorNameFields(p, ev) {
  const firm = String(p?.firm || "").trim();
  return { counterparty: p?.name ?? ev?.counterparty ?? "", label: firm || ev?.label || "" };
}

export function investorSource(p, ev, paths) {
  const intro = (paths || []).find((w) => w.status === "intro_made");
  if (intro) return `Intro from ${intro.connector_name}`;
  if (String(ev?.source || "").trim()) return String(ev.source).trim();
  return p?.sourced_by === "agent" ? "Raise agent" : "Your network";
}

export const BOARD_ROUND_KEY = "tenplus_raise_board_round";

export const DEAL_FIELDS = ["stage", "status", "probability_pct", "stage_changed_at", "expected_amount", "actual_amount",
  "expected_date", "closed_date", "last_contact", "next_step", "next_step_date", "pass_reason", "tier"];
export function investorDealPatch(v, raw, parentRaw) {
  const out = {};
  for (const k of DEAL_FIELDS) if (v && k in v) out[k] = v[k] === "" ? null : v[k] ?? null;
  if ("expected_date" in out && out.expected_date && out.expected_date === parentRaw?.expected_date && !raw?.expected_date) out.expected_date = null;
  return out;
}

const MONTHS3 = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function isoFromLinkedIn(s) {
  const t = String(s || "").trim();
  let m = /^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})$/.exec(t);
  if (m && MONTHS3[m[2].toLowerCase()]) return `${m[3]}-${String(MONTHS3[m[2].toLowerCase()]).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(t);
  if (m) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null;
}
export function parseLinkedInConnections(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const at = list.findIndex((r) => Array.isArray(r) && r.some((c) => /^first name$/i.test(String(c).trim())) && r.some((c) => /^last name$/i.test(String(c).trim())));
  if (at < 0) return { ok: false, error: "This isn't LinkedIn's Connections.csv — no First Name / Last Name header", connections: [] };
  const head = list[at].map((c) => String(c).trim().toLowerCase());
  const col = (name) => head.indexOf(name);
  const ix = { first: col("first name"), last: col("last name"), url: col("url"), email: col("email address"), company: col("company"), position: col("position"), on: col("connected on") };
  const out = [];
  for (const r of list.slice(at + 1)) {
    if (!Array.isArray(r)) continue;
    const get = (i) => (i >= 0 ? String(r[i] ?? "").trim() : "");
    const first = get(ix.first), last = get(ix.last);
    const full_name = `${first} ${last}`.trim();
    if (!full_name) continue;
    const email = normEmail(get(ix.email));
    const company = get(ix.company) || null;
    out.push({
      full_name, first_name: first || null, last_name: last || null,
      email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null,
      company, position: get(ix.position) || null, url: isUrl(get(ix.url)) ? get(ix.url) : null,
      connected_on: isoFromLinkedIn(get(ix.on)),
      name_key: normName(full_name), firm_key: company ? normFirm(company) : null, source: "linkedin",
    });
  }
  return { ok: true, connections: out };
}

export const LINKEDIN_PATH_STRENGTH = 2;
export function matchWarmPaths(prospects, connections, existingPaths = []) {
  const byFirm = new Map(), byName = new Map();
  for (const c of connections || []) {
    if (c.firm_key && c.firm_key.length >= 3) { if (!byFirm.has(c.firm_key)) byFirm.set(c.firm_key, []); byFirm.get(c.firm_key).push(c); }
    if (c.name_key) { if (!byName.has(c.name_key)) byName.set(c.name_key, []); byName.get(c.name_key).push(c); }
  }
  const have = new Set((existingPaths || []).map((w) => `${w.prospect_id}|${(w.connector_email || w.connector_name || "").toLowerCase()}`));
  const paths = [], direct = [];
  for (const p of prospects || []) {
    const nk = normName(p.name), fk = p.firm ? normFirm(p.firm) : "";
    const same = (byName.get(nk) || []).filter((c) => !fk || !c.firm_key || c.firm_key === fk || c.firm_key.includes(fk) || fk.includes(c.firm_key));
    if (same.length && !p.direct_connection) direct.push(p.id);
    if (fk.length < 3) continue;
    for (const c of byFirm.get(fk) || []) {
      if (c.name_key === nk) continue;
      const key = `${p.id}|${(c.email || c.full_name).toLowerCase()}`;
      if (have.has(key)) continue;
      have.add(key);
      paths.push({
        prospect_id: p.id, connector_name: c.full_name, connector_email: c.email || null,
        relationship: `${c.position ? c.position + " at " : "At "}${c.company} — your LinkedIn connection${c.connected_on ? " since " + c.connected_on.slice(0, 4) : ""}`,
        strength: LINKEDIN_PATH_STRENGTH, source: "linkedin_export",
      });
    }
  }
  return { paths, direct };
}
