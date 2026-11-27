import { apolloMatchBody } from "./raise.js";

export const PRESS_LOOKUP_DAYS = 30;
const DAY = 86400000;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const NOT_PERSON = /\b(desk|team|producers?|booking|newsroom|editors|staff|tips?|sponsor|inquir)/i;
const CREDENTIAL = /^(rd|rdn|md|phd|ms|mph|cn|jr|sr|ii|iii)$/i;

export function pressName(contact) {
  let s = String(contact || "").replace(/\([^)]*\)/g, " ").split(/[;\n]/)[0];
  s = s.replace(/\(.*$/, " ").replace(/\s+/g, " ").trim();
  if (!s || NOT_PERSON.test(s)) return "";
  const parts = s.split(",").map((x) => x.trim()).filter(Boolean);
  const name = parts.filter((p, i) => i === 0 || !CREDENTIAL.test(p.replace(/\./g, ""))).slice(0, 1).join("");
  const words = name.split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 4) return "";
  return name;
}

const NOT_OUTLET = /(^|\.)(youtube|youtu|apple|spotify|podbean|buzzsprout|libsyn|muckrack|linkedin|x|twitter|instagram|facebook|tiktok|google|bing|substack|medium|archive)\.(com|be|org|net|fm)$/;

export function pressDomain(entry) {
  const raw = String(entry?.evidence || entry?.coverageLink || "").trim().toLowerCase();
  const m = raw.match(/^https?:\/\/(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})(?:[/?#:]|$)/);
  if (!m || NOT_OUTLET.test(m[1])) return null;
  return m[1];
}

export function pressOrg(outlet) {
  return String(outlet || "").split(/\s+[/–-]\s+|\s*\(/)[0].trim();
}

export function pressNeedsLookup(entry, now = new Date()) {
  if (!entry || EMAIL_RE.test(String(entry.email || "").trim())) return false;
  if (entry.status === "Declined") return false;
  if (!pressName(entry.contact)) return false;
  const at = Date.parse(entry.emailLookup?.at || "");
  const t = now instanceof Date ? now.getTime() : Number(now);
  return !(Number.isFinite(at) && t - at < PRESS_LOOKUP_DAYS * DAY);
}

export function pressMatchBody(entry) {
  const name = pressName(entry?.contact);
  if (!name) return { error: "Add the person's full name first — Apollo looks up a person, not a desk" };
  const r = apolloMatchBody({ name, firm: pressOrg(entry.outlet) || undefined });
  if (r.error) return r;
  const domain = pressDomain(entry);
  if (domain) r.body.domain = domain;
  return r;
}

export function applyPressLookup(entry, answer, now = new Date()) {
  const lookup = {
    source: "apollo",
    at: (now instanceof Date ? now : new Date(now)).toISOString(),
    status: answer?.status || "not_found",
    domain: answer?.domain || null,
    title: answer?.title || null,
  };
  const has = EMAIL_RE.test(String(entry?.email || "").trim());
  const email = !has && answer?.email && EMAIL_RE.test(answer.email) ? String(answer.email).toLowerCase() : null;
  return { ...entry, ...(email ? { email, emailSource: "apollo (verified)" } : {}), emailLookup: lookup };
}

export function lookupNote(entry) {
  const l = entry?.emailLookup;
  if (!l?.at) return "";
  const d = l.at.slice(5, 10).replace("-", "/");
  const why = { not_found: "no match", unavailable: "no email on file", guessed: "only a guess", extrapolated: "only a guess", unverified: "not verified", likely_to_engage: "not verified" }[l.status] || l.status;
  return `Apollo ${d}: ${why}`;
}
