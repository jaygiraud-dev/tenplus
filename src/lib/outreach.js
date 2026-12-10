
import { outreachBlock, ruleFor } from "./stateRules.js";
import { blockedClaims, draftHolds, unapprovedNumbers, NEED_RE, DECK_LINK, wordCount, isAutoReply } from "./raise.js";
import { pressName, pressOrg } from "./pressLookup.js";

const DAY = 86400000;

export const AUDIENCES = {
  raise:  { key: "raise",  label: "Investor",  company: "TenPlus" },
  retail: { key: "retail", label: "Retail",    company: "TenPlus" },
  vendor: { key: "vendor", label: "Vendor",    company: "TenPlus" },
  press:  { key: "press",  label: "Press",     company: "TenPlus" },
  creator: { key: "creator", label: "Creator", company: "TenPlus" },
};
export const SENT_BY_APP = new Set(["retail", "vendor"]);
export const COMPANY_ADDRESS = "100 Main St Ste 101, Springfield, WA 98000";

export const MERGE_FIELDS = {
  raise: [
    { key: "first_name", label: "First name" },
    { key: "firm", label: "Firm" },
    { key: "deck_link", label: "Deck link" },
  ],
  retail: [
    { key: "first_name", label: "First name (or “<bar> team”)" },
    { key: "bar", label: "Account name" },
    { key: "city", label: "City" },
  ],
  vendor: [
    { key: "first_name", label: "Contact's first name" },
    { key: "company", label: "Vendor name" },
  ],
  creator: [
    { key: "first_name", label: "First name (or “there”)" },
    { key: "handle", label: "Handle (@name)" },
    { key: "platform", label: "Platform (Instagram, TikTok)" },
  ],
  press: [
    { key: "first_name", label: "First name (or “there” for a desk)" },
    { key: "outlet", label: "Outlet" },
    { key: "their_piece", label: "Their piece (what they wrote)" },
  ],
};

export const OUTCOMES = {
  positive:   { label: "Positive",   tone: "teal" },
  not_now:    { label: "Not now",    tone: "amber" },
  negative:   { label: "Negative",   tone: "grey" },
  auto_reply: { label: "Auto-reply", tone: "grey" },
  bounced:    { label: "Bounced",    tone: "rose" },
};
export const OUTCOME_KEYS = Object.keys(OUTCOMES);
export const NO_REPLY_DAYS = 10;

export const OUTREACH_MAILBOX = "dylan";
export const MAILBOXES = { dylan: "Dylan's Gmail", hendra: "Hendra's Gmail" };
export const normMailbox = (m) => (m === "hendra" || m === "dylan" ? m : OUTREACH_MAILBOX);
export const SERIES = { steps: 5, firstDays: 1, gapDays: 4, hour: 6, tz: "America/Vancouver" };
export const VENDOR_SERIES = SERIES;
export const RETAIL_DELAY_DAYS = 2;
export const SEND_RULES = { dailyCap: 25, gapMinutes: 5, tz: SERIES.tz, startHour: SERIES.hour, endHour: 10, maxPerBatch: 500 };

export function seriesSendAt(from, days, { hour = SERIES.hour, tz = SERIES.tz } = {}) {
  const z = zoned(new Date(from), tz);
  const d = new Date(Date.UTC(z.y, z.m - 1, z.d + days));
  const wd = d.getUTCDay();
  if (wd === 6 || wd === 0) d.setUTCDate(d.getUTCDate() + (wd === 6 ? 2 : 1));
  return fromZoned(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), hour, 0, tz).toISOString();
}
export const firstSendAt = (pressed = new Date()) => seriesSendAt(pressed, SERIES.firstDays);
export const nextSendAt = (prev) => seriesSendAt(prev, SERIES.gapDays);
export const retailStartAt = (pressed = new Date()) => seriesSendAt(pressed, RETAIL_DELAY_DAYS);
export function seriesPlan(pressed = new Date(), steps = SERIES.steps) {
  const out = [firstSendAt(pressed)];
  while (out.length < steps) out.push(nextSendAt(out[out.length - 1]));
  return out;
}
const STATE_TZ = {
  "America/Los_Angeles": ["CA", "WA", "OR", "NV"],
  "America/Denver": ["CO", "UT", "NM", "MT", "WY", "ID"],
  "America/Phoenix": ["AZ"],
  "America/Chicago": ["TX", "IL", "MO", "LA", "MN", "WI", "IA", "KS", "OK", "AR", "MS", "AL", "TN", "NE", "SD", "ND"],
};
export const tzOfState = (st) => Object.keys(STATE_TZ).find((z) => STATE_TZ[z].includes(String(st || "").toUpperCase())) || "America/New_York";
export function batchZone(accounts = []) {
  const n = {};
  for (const a of accounts) { const z = tzOfState(a.state); n[z] = (n[z] || 0) + 1; }
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || SEND_RULES.tz;
}

const ALLOWED = new Set(["p", "br", "b", "strong", "i", "em", "u", "a", "ul", "ol", "li"]);
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
export const escapeHtml = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ESC[c]);
const okHref = (h) => /^(https?:\/\/|mailto:)/i.test(h) || h === DECK_LINK;

export function sanitizeHtml(html) {
  let s = String(html || "").replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|head|title)[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  const out = [];
  const re = /<\/?([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g;
  let last = 0, m;
  const stack = [];
  while ((m = re.exec(s))) {
    out.push(s.slice(last, m.index).replace(/</g, "&lt;").replace(/>/g, "&gt;"));
    last = re.lastIndex;
    const tag = m[1].toLowerCase();
    const closing = m[0][1] === "/";
    const t = tag === "div" ? "p" : tag;
    if (!ALLOWED.has(t)) continue;
    if (t === "br") { out.push("<br>"); continue; }
    if (closing) {
      const i = stack.lastIndexOf(t);
      if (i < 0) continue;
      while (stack.length > i) out.push(`</${stack.pop()}>`);
      continue;
    }
    if (t === "a") {
      const href = (m[2].match(/href\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i) || [])[2] ?? (m[2].match(/href\s*=\s*'([^']*)'/i) || [])[1] ?? (m[2].match(/href\s*=\s*([^\s>"']+)/i) || [])[1] ?? "";
      const h = href.trim().replace(/&amp;/g, "&");
      if (!okHref(h)) continue;
      out.push(`<a href="${escapeHtml(h)}">`);
    } else out.push(`<${t}>`);
    stack.push(t);
  }
  out.push(s.slice(last).replace(/</g, "&lt;").replace(/>/g, "&gt;"));
  while (stack.length) out.push(`</${stack.pop()}>`);
  return out.join("").trim();
}

const decode = (s) => String(s).replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

export function htmlToText(html) {
  let s = String(html || "")
    .replace(/<a\s+href="([^"]*)"\s*>([\s\S]*?)<\/a>/gi, (_, h, t) => { const txt = t.replace(/<[^>]+>/g, "").trim(); const url = decode(h); return !txt || decode(txt) === url ? url : `${txt} (${url})`; })
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n- ").replace(/<\/li>/gi, "")
    .replace(/<\/(p|ul|ol)>/gi, "\n\n")
    .replace(/<[^>]+>/g, "");
  s = decode(s).replace(/[ \t]+\n/g, "\n").replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n");
  return s.trim();
}

export function textToHtml(text) {
  return String(text || "").trim().split(/\n\s*\n/).filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("");
}

const MERGE_RE = /\{\{\s*([a-z_]+)\s*\}\}/gi;
export const mergeKeysIn = (s) => [...new Set([...String(s || "").matchAll(MERGE_RE)].map((m) => m[1].toLowerCase()))];

export function fillMerge(str, vars, { html = false, keep = ["deck_link"] } = {}) {
  const missing = new Set();
  const out = String(str || "").replace(MERGE_RE, (tok, k) => {
    const key = k.toLowerCase();
    if (keep.includes(key)) return `{{${key}}}`;
    const v = vars?.[key];
    if (v == null || String(v).trim() === "") { missing.add(key); return ""; }
    return html ? escapeHtml(v) : String(v);
  });
  return { out, missing: [...missing] };
}

const firstWord = (s) => String(s || "").trim().split(/\s+/)[0] || "";
export const accountShortName = (name) => String(name || "").split(/\s+[—–-]\s+/)[0].trim();

export function raiseVars(p) {
  return { first_name: firstWord(p?.name) || "there", firm: String(p?.firm || "").trim() };
}
export function retailVars(a) {
  const bar = accountShortName(a?.name);
  const contact = firstWord(a?.contact_name);
  return { first_name: contact || (bar ? `${bar} team` : "there"), bar, city: String(a?.city || "").trim() };
}

export function vendorVars(card) {
  const name = String(card?.contact?.name || "").replace(/\([^)]*\)/g, " ").trim();
  return { first_name: firstWord(name).replace(/[,;]+$/, "") || "there", company: accountShortName(String(card?.name || "").split(" (")[0]) };
}

export function retailFooter() {
  const company = AUDIENCES.retail.company;
  return {
    html: `<p style="font-size:12px;color:#777">${escapeHtml(company)} · ${escapeHtml(COMPANY_ADDRESS)}<br>Not for you? Reply “no thanks” and we won’t email again.</p>`,
    text: `${company} · ${COMPANY_ADDRESS}\nNot for you? Reply “no thanks” and we won’t email again.`,
  };
}

export function renderEmail(tpl, subjectKey, vars, audience = tpl?.audience) {
  const subj = (tpl?.subjects || []).find((s) => s.key === subjectKey) || (tpl?.subjects || [])[0] || { key: null, text: "" };
  const s = fillMerge(subj.text, vars);
  const b = fillMerge(sanitizeHtml(tpl?.body_html), vars, { html: true });
  let html = b.out, text = htmlToText(b.out);
  if (SENT_BY_APP.has(audience)) { const f = retailFooter(); html += f.html; text += `\n\n${f.text}`; }
  return { subject_key: subj.key, subject: s.out.replace(/\s+/g, " ").trim(), html, text, missing: [...new Set([...s.missing, ...b.missing])] };
}

export function nextSubjectKey(tpl, counts = {}) {
  const keys = (tpl?.subjects || []).filter((s) => String(s.text || "").trim()).map((s) => s.key);
  if (!keys.length) return null;
  return [...keys].sort((a, b) => (counts[a] || 0) - (counts[b] || 0) || a.localeCompare(b))[0];
}
export function assignSubjects(ids, tpl, counts = {}, rand = Math.random) {
  const order = [...ids];
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const c = { ...counts };
  const out = {};
  for (const id of order) { const k = nextSubjectKey(tpl, c); out[id] = k; if (k) c[k] = (c[k] || 0) + 1; }
  return out;
}
export const nextSubjectLetter = (subjects = []) => {
  const used = new Set(subjects.map((s) => s.key));
  for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") if (!used.has(ch)) return ch;
  return `S${subjects.length + 1}`;
};

function zoned(date, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short" })
    .formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, wd: p.weekday, day: `${p.year}-${p.month}-${p.day}` };
}
function fromZoned(y, m, d, h, mi, tz) {
  let t = Date.UTC(y, m - 1, d, h, mi);
  for (let i = 0; i < 3; i++) {
    const z = zoned(new Date(t), tz);
    const diff = Date.UTC(y, m - 1, d, h, mi) - Date.UTC(z.y, z.m - 1, z.d, z.h, z.mi);
    if (!diff) break;
    t += diff;
  }
  return new Date(t);
}
export const localDay = (date, tz = SEND_RULES.tz) => zoned(new Date(date), tz).day;

export function scheduleSlots(count, { now = new Date(), taken = [], rules = SEND_RULES } = {}) {
  const { tz, startHour, endHour, gapMinutes, dailyCap } = rules;
  const gap = gapMinutes * 60000;
  const perDay = {};
  for (const t of taken) { const d = localDay(t, tz); perDay[d] = (perDay[d] || 0) + 1; }
  const busy = taken.map((t) => Date.parse(t)).filter(Number.isFinite);
  let t = Date.parse(now instanceof Date ? now.toISOString() : now);
  t = Math.ceil(t / 60000) * 60000;
  const out = [];
  for (let guard = 0; out.length < count && guard < 5000; guard++) {
    const z = zoned(new Date(t), tz);
    const weekend = z.wd === "Sat" || z.wd === "Sun";
    if (weekend || z.h >= endHour || (perDay[z.day] || 0) >= dailyCap) {
      const next = fromZoned(z.y, z.m, z.d, 12, 0, tz).getTime() + DAY;
      const n = zoned(new Date(next), tz);
      t = fromZoned(n.y, n.m, n.d, startHour, 0, tz).getTime();
      continue;
    }
    if (z.h < startHour) { t = fromZoned(z.y, z.m, z.d, startHour, 0, tz).getTime(); continue; }
    const clash = busy.filter((x) => Math.abs(x - t) < gap).sort((a, b) => b - a)[0];
    if (clash != null) { t = Math.ceil((clash + gap) / 60000) * 60000; continue; }
    out.push(new Date(t).toISOString());
    busy.push(t);
    perDay[z.day] = (perDay[z.day] || 0) + 1;
    t += gap;
  }
  return out;
}

export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export function retailBlock(a, { sent = [], templateId = null, rules = null, line = null } = {}) {
  if (a?.email_opt_out_at) return { code: "opted_out", label: "Opted out", tone: "grey" };
  if (a?.stage === "passed") return { code: "passed", label: "Passed", tone: "grey" };
  if (!EMAIL_RE.test(String(a?.email || "").trim())) return { code: "no_email", label: "No email", tone: "amber" };
  const st = outreachBlock(ruleFor(rules, a?.state), { line: line || "HYDRATION", accountType: a?.account_type });
  if (st) return st;
  const live = sent.filter((s) => ["queued", "sending", "sent"].includes(s.status));
  if (live.some((s) => s.status !== "sent")) return { code: "queued", label: "Already queued", tone: "grey" };
  if (templateId && live.some((s) => s.template_id === templateId)) return { code: "had_template", label: "Already sent this one", tone: "grey" };
  if (live.some((s) => s.sent_at && !s.outcome && !s.outcome_suggested && Date.now() - Date.parse(s.sent_at) < NO_REPLY_DAYS * DAY)) return { code: "waiting", label: "Emailed — waiting on a reply", tone: "grey" };
  if (live.some((s) => s.outcome === "positive" || s.outcome_suggested === "positive")) return { code: "replied", label: "Replied — you have the thread", tone: "grey" };
  return null;
}
export function dedupeByEmail(accounts) {
  const seen = new Map();
  const keep = [], dupes = [];
  for (const a of accounts) {
    const e = String(a.email || "").trim().toLowerCase();
    if (seen.has(e)) { dupes.push({ ...a, same_as: seen.get(e) }); continue; }
    seen.set(e, a.id); keep.push(a);
  }
  return { keep, dupes };
}

const isRetiredCard = (c) => !!c && (c.inactive === true || c.inactive === "true" || c.sourcing === "ruled_out");
export const vendorEmail = (card) => {
  const c = card?.contact || {};
  return [c.email, c.order_email, card?.order_email].map((e) => String(e || "").trim()).find((e) => EMAIL_RE.test(e)) || "";
};
export function vendorAudience(cards = []) {
  return (cards || []).filter((c) => c?.id && !isRetiredCard(c)).sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
}
export const VENDOR_TYPE_LABEL = {
  ingredient: "Ingredients", packaging: "Packaging", copack: "Co-packers", "3pl": "Warehousing & 3PL", freight: "Freight",
  service: "Services", distributor: "Distributors",
};
export const vendorTypeOf = (c) => VENDOR_TYPE_LABEL[String(c?.type || "").toLowerCase()] || (c?.type ? String(c.type) : "Other vendors");

export function seriesTemplates(templates = [], audience = "vendor") {
  const usable = (templates || []).filter((t) => t.audience === audience && t.status !== "retired" && t.series_step
    && (t.subjects || []).some((x) => String(x.text || "").trim()) && htmlToText(sanitizeHtml(t.body_html)).trim());
  const steps = [];
  const missing = [];
  for (let n = 1; n <= VENDOR_SERIES.steps; n++) {
    const t = usable.filter((x) => Number(x.series_step) === n).sort((a, b) => String(b.updated_at || b.created_at || "").localeCompare(String(a.updated_at || a.created_at || "")))[0] || null;
    steps.push(t);
    if (!t) missing.push(n);
  }
  return { steps, missing };
}

export function vendorSeriesState(rows = []) {
  const mine = (rows || []).filter((r) => r.series_step != null);
  if (!mine.length) return { state: "none", sent: 0, next: null, stoppedBy: null };
  const sent = mine.filter((r) => r.status === "sent").length;
  const waiting = mine.filter((r) => r.status === "queued" || r.status === "sending").sort((a, b) => String(a.scheduled_at).localeCompare(String(b.scheduled_at)));
  const replied = mine.find((r) => seriesStopper(r));
  if (waiting.length && !replied) return { state: "running", sent, next: waiting[0], stoppedBy: null };
  if (replied) return { state: "stopped", sent, next: null, stoppedBy: seriesStopper(replied) };
  if (sent >= SERIES.steps) return { state: "done", sent, next: null, stoppedBy: null };
  return { state: "stopped", sent, next: null, stoppedBy: "cancelled" };
}
export function seriesStopper(r) {
  if (!r || r.outcome === "ignored") return null;
  const o = r.outcome || r.outcome_suggested || (r.reply_at ? "reply" : null);
  if (!o || o === "auto_reply") return null;
  return o === "bounced" ? "bounced" : o === "negative" ? "no_thanks" : "replied";
}
export function vendorBlock(card, { sent = [] } = {}) {
  if (isRetiredCard(card)) return { code: "retired", label: "Retired vendor", tone: "grey" };
  if (!vendorEmail(card)) return { code: "no_email", label: "No email on the card", tone: "amber" };
  const st = vendorSeriesState(sent);
  if (st.state === "running") return { code: "running", label: `In the series — ${st.sent} of ${VENDOR_SERIES.steps} sent`, tone: "teal" };
  if (st.stoppedBy === "replied") return { code: "replied", label: "Replied — you have the thread", tone: "grey" };
  if (st.stoppedBy === "no_thanks") return { code: "opted_out", label: "Said no thanks", tone: "grey" };
  if (st.stoppedBy === "bounced") return { code: "bounced", label: "Bounced", tone: "rose" };
  if (st.state === "done") return { code: "had_series", label: "Had the series", tone: "grey" };
  if (st.stoppedBy === "cancelled" && st.sent) return { code: "had_series", label: `Stopped after ${st.sent} of ${VENDOR_SERIES.steps}`, tone: "grey" };
  return null;
}

export const threadSubject = (first) => { const s = String(first || "").trim(); return !s ? "" : /^re:/i.test(s) ? s : `Re: ${s}`; };

export const PREORDER_RE = /\bpre-?order/i;

export const RAPPORT_QUIET_DAYS = 21;
export function investorSeriesState(touches = [], now = new Date()) {
  const mine = (touches || []).filter((t) => t.kind === "rapport");
  const sentRows = mine.filter((t) => ["sent", "replied"].includes(t.status));
  const sent = sentRows.length;
  const drafts = mine.filter((t) => t.status === "drafted");
  if (!sent && !drafts.length && !mine.some((t) => t.send_at)) return { state: "none", sent: 0, next: null, hand: null, why: null };
  const auto = mine.some((t) => t.send_at);
  const replied = (touches || []).some((t) => t.status === "received" || t.status === "replied");
  const byAt = (k) => (a, b) => String(a[k] || "").localeCompare(String(b[k] || ""));
  const next = drafts.filter((t) => t.send_at).sort(byAt("send_at"))[0] || null;
  const hand = next ? null : drafts.sort(byAt("created_at"))[0] || null;
  const note = mine.map((t) => t.auto_note).filter(Boolean).pop() || null;
  if (replied) return { state: "stopped", sent, next: null, hand: null, why: "Replied — you have the thread" };
  if (next || hand) return { state: "running", sent, next, hand, why: null };
  if (sent >= SERIES.steps) return { state: "done", sent, next: null, hand: null, why: null };
  if (!auto && sent) {
    const last = Math.max(...sentRows.map((t) => Date.parse(t.sent_at || t.created_at || "") || 0));
    if (!last || ts(now) - last < RAPPORT_QUIET_DAYS * DAY) return { state: "running", sent, next: null, hand: null, why: null };
    return { state: "stopped", sent, next: null, hand: null, why: `No email in ${RAPPORT_QUIET_DAYS} days` };
  }
  return { state: "stopped", sent, next: null, hand: null, why: note || "Stopped" };
}

export function campaignStatus({ vendorSends = [], investorTouches = [], now = new Date() } = {}) {
  const tally = (key, label, audience, groups) => {
    const out = { key, label, audience, steps: SERIES.steps, running: 0, done: 0, stopped: 0, sentEmails: 0, next: null, nextCount: 0, handDrafts: 0, handSteps: [], stops: {} };
    for (const st of groups) {
      if (st.state === "none") continue;
      out.sentEmails += st.sent;
      if (st.state === "running") {
        out.running++;
        if (st.hand) {
          out.handDrafts++;
          const n = st.hand.series_step;
          if (n != null && !out.handSteps.includes(n)) out.handSteps = [...out.handSteps, n].sort((a, b) => a - b);
        }
        const at = st.next?.scheduled_at || st.next?.send_at;
        if (at && (!out.next || at < out.next)) { out.next = at; out.nextCount = 1; } else if (at && at === out.next) out.nextCount++;
      } else if (st.state === "done") out.done++;
      else { out.stopped++; const why = st.why || { replied: "Replied", no_thanks: "Said no thanks", bounced: "Bounced", cancelled: "Stopped" }[st.stoppedBy] || "Stopped"; out.stops[why] = (out.stops[why] || 0) + 1; }
    }
    return out;
  };
  const by = (rows, k) => { const m = new Map(); for (const r of rows) { if (!r[k]) continue; if (!m.has(r[k])) m.set(r[k], []); m.get(r[k]).push(r); } return [...m.values()]; };
  const camps = [
    tally("vendor", "Vendors · five-email series", "vendor", by(vendorSends.filter((r) => r.series_step != null), "vendor_id").map(vendorSeriesState)),
    tally("raise", "Investors · Rapport series", "raise", by(investorTouches, "prospect_id").map((g) => investorSeriesState(g, now))),
  ];
  return camps.filter((c) => c.running + c.done + c.stopped > 0).sort((a, b) => b.running - a.running);
}

export const RETAIL_LOOKUP_DAYS = 30;
const NOT_OWN_SITE = /(^|\.)(instagram|facebook|fb|linktr|linktree|yelp|google|goo|g|maps|tripadvisor|square|squareup|squarespace|wixsite|toasttab|doordash|ubereats|grubhub|weedmaps|leafly|kavawiki|kavabars|tiktok|twitter|x|youtube|business\.site|mapquest|yellowpages|bbb|nextdoor|groupon|eventbrite)\.[a-z.]+$/i;
export function shopDomain(a) {
  const raw = String(a?.website || "").trim();
  if (!raw) return null;
  const m = raw.toLowerCase().match(/^(?:https?:\/\/)?(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})(?:[/?#:]|$)/);
  if (!m || NOT_OWN_SITE.test(m[1])) return null;
  return m[1];
}
export const APOLLO_SENIORITIES = ["owner", "founder", "c_suite", "partner", "vp", "head", "director", "manager"];
export const apolloShopSearchBody = (domain) => ({ q_organization_domains_list: [domain], person_seniorities: APOLLO_SENIORITIES, page: 1, per_page: 5 });
export function apolloPickPerson(res) {
  const people = Array.isArray(res?.people) ? res.people.filter((x) => x && x.id) : [];
  if (!people.length) return null;
  const rank = (p) => { const i = APOLLO_SENIORITIES.indexOf(String(p.seniority || "").toLowerCase()); return i < 0 ? 99 : i; };
  const best = [...people].sort((a, b) => rank(a) - rank(b))[0];
  return { id: best.id, first_name: best.first_name || null, title: best.title || null };
}
export function retailNeedsLookup(a, now = new Date()) {
  if (!a || EMAIL_RE.test(String(a.email || "").trim())) return false;
  if (a.email_opt_out_at || a.stage === "passed") return false;
  if (!shopDomain(a)) return false;
  const at = Date.parse(a.email_lookup?.at || "");
  return !(Number.isFinite(at) && ts(now) - at < RETAIL_LOOKUP_DAYS * DAY);
}

export function sendOutcome(row, now = new Date()) {
  if (row.outcome && row.outcome !== "ignored") return row.outcome;
  if (row.outcome_suggested && row.outcome !== "ignored") return "to_label";
  if (!row.sent_at) return null;
  return ts(now) - Date.parse(row.sent_at) >= NO_REPLY_DAYS * DAY ? "no_reply" : "waiting";
}
const ts = (v) => (v instanceof Date ? v.getTime() : Date.parse(v));

export function wilson(k, n, z = 1.96) {
  if (!n) return [0, 1];
  const p = k / n, z2 = z * z;
  const centre = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}
export const MIN_SENT_TO_JUDGE = 10;

export function leaderboard(rows, templates = [], { by = "subject", since = null, now = new Date() } = {}) {
  const tplBy = Object.fromEntries(templates.map((t) => [t.id, t]));
  const groups = new Map();
  for (const r of rows) {
    if (!r.sent_at || !r.template_id || (since && Date.parse(r.sent_at) < ts(since))) continue;
    const key = by === "template" ? r.template_id : `${r.template_id}|${r.subject_key || ""}`;
    if (!groups.has(key)) groups.set(key, { key, template_id: r.template_id, subject_key: by === "template" ? null : r.subject_key, sent: 0, positive: 0, not_now: 0, negative: 0, no_reply: 0, waiting: 0, to_label: 0, auto_reply: 0, bounced: 0 });
    const g = groups.get(key);
    const o = sendOutcome(r, now);
    if (o === "bounced") { g.bounced++; continue; }
    g.sent++;
    if (o in g) g[o]++;
  }
  const out = [...groups.values()].map((g) => {
    const t = tplBy[g.template_id];
    const rate = g.sent ? g.positive / g.sent : 0;
    const [lo, hi] = wilson(g.positive, g.sent);
    return { ...g, template: t || null, subject: g.subject_key ? (t?.subjects || []).find((s) => s.key === g.subject_key)?.text || "" : null, rate, lo, hi };
  });
  const judged = out.filter((r) => r.sent >= MIN_SENT_TO_JUDGE && r.template?.status !== "retired");
  const leader = judged.filter((r) => r.positive > 0).sort((a, b) => b.rate - a.rate || b.sent - a.sent)[0] || null;
  for (const r of out) {
    r.verdict = r.template?.status === "retired" ? "retired"
      : r.sent < MIN_SENT_TO_JUDGE ? "too_few"
      : leader && r.key === leader.key ? "leading"
      : leader && r.hi < leader.rate ? "trailing" : "testing";
  }
  return out.sort((a, b) => ({ leading: 0, testing: 1, too_few: 2, trailing: 3, retired: 4 }[a.verdict] - { leading: 0, testing: 1, too_few: 2, trailing: 3, retired: 4 }[b.verdict]) || b.rate - a.rate || b.sent - a.sent);
}
export const VERDICTS = {
  leading:  { label: "Leading", tone: "gold" },
  testing:  { label: "Keep testing", tone: "grey" },
  too_few:  { label: "Too few to tell", tone: "grey" },
  trailing: { label: "Trailing", tone: "amber" },
  retired:  { label: "Retired", tone: "grey" },
};

export function groupMatrix(rows, { now = new Date() } = {}) {
  const groups = [...new Set(rows.filter((r) => r.sent_at && r.template_id && sendOutcome(r, now) !== "bounced").map((r) => r.group || "Other"))].sort();
  const cells = {};
  for (const r of rows) {
    if (!r.sent_at || !r.template_id) continue;
    const o = sendOutcome(r, now);
    if (o === "bounced") continue;
    const k = `${r.template_id}|${r.group || "Other"}`;
    cells[k] = cells[k] || { sent: 0, positive: 0 };
    cells[k].sent++;
    if (o === "positive") cells[k].positive++;
  }
  return { groups, cells };
}

export const OPT_OUT_RE = /\b(no,? thanks?|no thank you|not interested|unsubscribe|remove (me|us)|take (me|us) off|stop (emailing|e-?mailing|contacting)|do not (contact|email)|don'?t (contact|email))\b/i;
export function classifyHeuristic(m, text = "") {
  const h = m?.headers || {};
  const from = String(h.from || "").toLowerCase();
  if (/mailer-daemon|postmaster|mail delivery (subsystem|system)/.test(from) || /^(delivery status notification|undeliverable|undelivered mail|mail delivery failed|returned mail|delivery has failed|failure notice)/i.test(h.subject || "")) {
    return { label: "bounced", optOut: false };
  }
  if (isAutoReply(m)) return { label: "auto_reply", optOut: false };
  const opening = String(text || "").split(/\n\s*(on .+wrote:|-{2,}\s*original message|from:\s)/i)[0].slice(0, 400);
  if (OPT_OUT_RE.test(opening)) return { label: "negative", optOut: true };
  return null;
}
export function replySnippet(text, max = 280) {
  const own = String(text || "").split(/\n\s*(On .+wrote:|-{2,}\s*Original Message|From:\s|Sent from my )/i)[0]
    .split("\n").filter((l) => !/^\s*>/.test(l)).join(" ").replace(/\s+/g, " ").trim();
  return own.length > max ? `${own.slice(0, max - 1)}…` : own;
}

export function copyChecks(audience, { subjects = [], body_html = "", cfg = null, facts = null, series_step = null } = {}) {
  const text = htmlToText(sanitizeHtml(body_html));
  const subjText = subjects.map((s) => s.text).join("\n");
  const all = `${subjText}\n${text}`;
  const out = [];
  const push = (level, title, detail = "") => out.push({ level, title, detail });
  if (!text.trim()) { push("hold", "The body is empty"); return out; }
  if (!subjects.some((s) => String(s.text || "").trim())) push("hold", "No subject line");
  if (NEED_RE.test(all)) push("hold", "Says “need”", "Use “we’re looking for”, “we’d like” or “could you” instead");
  const ph = all.match(/\[[A-Z][A-Z0-9 _-]{2,}\]/);
  if (ph) push("hold", `Fill in ${ph[0]}`, "A placeholder is still in the copy — replace it before this goes out");
  if (audience === "raise") {
    const holds = draftHolds(all.split(DECK_LINK).join(""), cfg, []);
    const words = [...new Set(holds.map((h) => (h.category === "number" ? `the number ${h.match}` : h.category === "link" ? `the link ${h.match}` : `“${h.match}”`)))];
    if (holds.length) push("hold", `Held for review: ${words.slice(0, 4).join(", ")}${words.length > 4 ? "…" : ""}`, "Investor email states only approved facts (Raise › Settings), no valuation, projection, return or health language, and no link but the deck link or a site an approved fact names");
    else push("ok", "Every number is an approved fact; no blocked claims");
    if (series_step) push("ok", `Rapport series · email ${series_step}`, "No deck link needed — it introduces TenPlus before any pitch");
    else if (!text.includes(DECK_LINK) && !String(body_html).includes(DECK_LINK)) push("hold", "No {{deck_link}}", "A first email carries the investor's own tracked deck link");
    else push("ok", "Carries {{deck_link}}");
  } else if (audience === "press" || audience === "creator") {
    const health = blockedClaims(all, { blocked_terms: [] }).filter((h) => h.category === "health");
    const dose = all.match(/\bdos(e|es|ing)\b/i);
    const effect = audience === "creator" ? all.match(EFFECT_WORDS) : null;
    if (health.length || dose || effect) push("hold", `Claim to cut: ${[...new Set([...health.map((h) => h.match), ...(dose ? [dose[0]] : []), ...(effect ? [effect[0]] : [])].map((m) => `“${m}”`))].slice(0, 3).join(", ")}`, audience === "creator" ? "Creator copy talks about the drink and the moment — never what kava does or treats, and never “dose”" : "Press copy states the label facts only — never what kava treats, and never “dose”");
    else push("ok", "No health claims, no “dose”");
    if (/\balcohol alternative\b/i.test(all)) push("warn", "Says “alcohol alternative”", "TenPlus is a kava social tonic; “alcohol alternative” is never the main description");
    const note = all.match(/\[[^\]\n]{3,}\]/);
    if (note && !/\[[A-Z][A-Z0-9 _-]{2,}\]/.test(note[0])) push("warn", `Rewrite ${note[0]} in each draft`, "A line in brackets is Dylan's to write per person — the draft keeps it until she does");
    if (audience === "creator") for (const c of creatorAskChecks(all)) push(c.level, c.title, c.detail);
    push("ok", "Drafted in Gmail for a person to finish and send — the app never sends a pitch");
  } else if (audience === "vendor") {
    const health = blockedClaims(all, { blocked_terms: [] }).filter((h) => h.category === "health");
    if (health.length) push("hold", `Health claim: ${[...new Set(health.map((h) => `“${h.match}”`))].slice(0, 3).join(", ")}`, "This email sells a pre-order — never say what kava treats or prevents");
    else push("ok", "No health claims");
    if (PREORDER_RE.test(all)) push("ok", "Invites them to pre-order");
    else push("warn", "No pre-order invite", "Every vendor email asks them to back the launch with a pre-order at mytenplus.com");
    if (series_step) push("ok", `Vendor series · email ${series_step}`, `Sent ${VENDOR_SERIES.gapDays} days after email ${Math.max(1, series_step - 1)}${series_step > 1 ? ", as a reply in email 1's thread" : ""}`);
    else push("warn", "Not in the series", "Set “Sent as” to the email's place in the series (1–5)");
    push("ok", "Company address and opt-out line added to every email");
  } else {
    const health = blockedClaims(all, { blocked_terms: [] }).filter((h) => h.category === "health");
    const effect = all.match(EFFECT_WORDS);
    if (health.length || effect) push("hold", `Health or effect claim: ${[...new Set([...health.map((h) => h.match), ...(effect ? [effect[0]] : [])].map((m) => `“${m}”`))].slice(0, 3).join(", ")}`, "Kava copy describes taste, format and occasion — never what it treats or how it makes you feel");
    else push("ok", "No health or effect claims");
    const extra = unapprovedNumbers(all, facts || []);
    if (extra.length) push("warn", `Number${extra.length > 1 ? "s" : ""} not in your retail facts: ${[...new Set(extra.map((n) => n.match))].slice(0, 4).join(", ")}`, "Prices, margins and dates go in only once they're set — add them under Facts");
    push("ok", "Company address and opt-out line added to every email");
  }
  out.push(...playbookChecks(audience, { subjects, text }));
  return out;
}

export const COPY_PLAYBOOK = {
  raise: {
    structure: [
      "Subject: the company plus its strongest signal, 2–4 words (e.g. “Kava soda, first run Nov”).",
      "Why this investor — one sentence on their thesis, a portfolio company or something they wrote. Never “my name is” or “hope this finds you well”.",
      "What it is — one line a partner could repeat: the product, the category, who it's for.",
      "Proof — two or three short lines, each a fact with a date: production milestone, team, early demand. Approved facts only.",
      "The round — amount and instrument in a few words (never valuation, cap or projections), and the deck link.",
      "One ask, about interest rather than a meeting: “Worth a look?”",
      "Sign-off: name and title.",
    ],
    subject: { idealMax: 4, maxWords: 6, maxChars: 40 },
    body: { minWords: 50, idealMax: 110, maxWords: 125 },
    maxGrade: 8,
    maxQuestions: 1,
    maxLinks: 1,
    notes: [
      "Warm intros beat cold: about 10% of VC deals come in cold (Gompers et al., 885 VCs). Ask a warm path first when there is one.",
      "One link — the deck — and no attachment.",
    ],
  },
  retail: {
    structure: [
      "Subject: their name plus the drink, 2–4 words (e.g. “{{bar}} + kava soda”, “Samples for {{bar}}?”).",
      "Why them — one line about their menu, shelf, crowd or neighbourhood.",
      "What it is — one line: flavour and format (12 oz sparkling kava can). Taste and occasion only, never what it does to you.",
      "Why it works for them — only facts given: format, flavours, timing; local proof or support we bring.",
      "The offer — the smallest yes: a free 4-pack or a tasting dropped off.",
      "One ask — a yes/no question about the samples.",
    ],
    subject: { idealMax: 4, maxWords: 6, maxChars: 40 },
    body: { minWords: 50, idealMax: 110, maxWords: 125 },
    maxGrade: 8,
    maxQuestions: 1,
    maxLinks: 1,
    notes: [
      "Buyers decide on margin, proof it sells in places like theirs, and whether you ship like a real vendor — state prices only once they are set facts.",
      "The address and opt-out line are added to every email (CAN-SPAM covers B2B mail).",
    ],
  },
};
COPY_PLAYBOOK.vendor = {
  structure: [
    "One email of a five-part story (Rapport 1–5): why TenPlus exists, the market, the drink, the build, where it's going.",
    "One question about their experience — vendors have seen many brands launch.",
    "A short P.S. inviting a pre-order at mytenplus.com to back the launch.",
    "Signed by Dylan; the company address and opt-out line are added on send.",
  ],
  subject: { idealMax: 5, maxWords: 7, maxChars: 45 },
  body: { minWords: 50, idealMax: 140, maxWords: 170 },
  maxGrade: 8,
  maxQuestions: 2,
  maxLinks: 2,
  notes: [
    "They already know us as a customer — the series tells them the story behind the orders.",
    "A pre-order is the ask: it's the simplest way for a partner to back the launch.",
  ],
};

COPY_PLAYBOOK.press = {
  structure: [
    "Subject: the story in 2–5 words (e.g. “For your Dry January list”).",
    "One line about something they wrote — rewritten by hand in every draft.",
    "What it is and why it fits their beat now, in a sentence or two.",
    "The label facts only: 200 mg kavalactones and 100 mg L-theanine per can, felt in about 15 minutes, no alcohol so no hangover. Never what kava treats.",
    "One ask: can we send cans before they file?",
    "Signed by Dylan.",
  ],
  subject: { idealMax: 5, maxWords: 7, maxChars: 45 },
  body: { minWords: 60, idealMax: 160, maxWords: 200 },
  maxGrade: 8,
  maxQuestions: 1,
  maxLinks: 1,
  notes: [
    "Journalists drop sequences: one email, one follow-up in the same thread, never a drip.",
    "What a writer repeats becomes our claim, so the copy stays inside the can's label.",
  ],
};

COPY_PLAYBOOK.creator = {
  structure: [
    "Subject: short and warm, 2–4 words (e.g. “Cans for you?”).",
    "One line about their content — rewritten by hand in every draft.",
    "Who we are in a sentence, in Dylan's voice: TenPlus, a kava social tonic, two flavours.",
    "The offer: a 4-pack, sent free.",
    "One question: would you like to try it?",
    "Signed by Dylan.",
  ],
  subject: { idealMax: 4, maxWords: 6, maxChars: 40 },
  body: { minWords: 40, idealMax: 110, maxWords: 150 },
  maxGrade: 7,
  maxQuestions: 1,
  maxLinks: 1,
  notes: [
    "The first invite only offers the cans. The post ask — nicely, never a condition — and the #gifted / #ad line come later, once they've said yes.",
  ],
};

export const WEAK_PHRASES = [
  /\bhope (this|you('re| are)) (finds?|doing|well)/i, /\bjust (following|checking|circling|wanted to)\b/i, /\bi wanted to reach out\b/i,
  /\bmy name is\b/i, /\bper my last\b/i, /\btouch(ing)? base\b/i, /\bi'?d love (your|to get your) thoughts\b/i, /\bsynerg/i,
  /\brevolutionar|game[- ]?chang|disrupt/i, /\bbest[- ]in[- ]class\b|\bworld[- ]class\b|\bcutting[- ]edge\b/i,
  /\bdon'?t miss\b|\bact now\b|\blimited time\b/i, /!{2,}/,
];
export const EFFECT_WORDS = /\b(relax(es|ed|ing|ation)?|calm(s|ing|er)?|stress(ed|ful)?|anxi(ety|ous)|sleep|mood|non[- ]?addictive|addictive|safe(ly|r)?|soothing|sedat\w*)\b/i;
const MEETING_ASK = /\b(15|20|30)[- ]?min(ute)?s?\b|\b(book|schedule|hop on|jump on)\b.*\b(call|meeting|zoom|time)\b|\bcalendly\b|\bmeeting\b/i;

export const ANGLES = {
  raise: [
    { key: "thesis", label: "Their thesis", hint: "Open on a portfolio company or thesis of theirs; we are the kava version of that shift." },
    { key: "milestone", label: "Production proof", hint: "Lead with the first production run: co-packer booked, run date. The round closes around it." },
    { key: "founder", label: "Founder fit", hint: "Why this team wins in beverage, in two lines." },
    { key: "demand", label: "Demand signal", hint: "Lead with the strongest approved fact about early demand or distribution." },
    { key: "strategic", label: "Strategic fit", hint: "For strategics and family offices: the category or distribution fit with them." },
    { key: "short", label: "Ultra-short", hint: "Under 70 words: why them, what it is, one proof, the ask." },
  ],
  retail: [
    { key: "samples", label: "Sample drop", hint: "Lead with dropping off a free 4-pack or a tasting for the staff." },
    { key: "local", label: "Local first", hint: "They'd be one of the first places in their city to pour it." },
    { key: "customers", label: "Their crowd", hint: "Their regulars already drink kava or non-alcoholic drinks; a can fills the fridge or to-go gap." },
    { key: "gap", label: "Category gap", hint: "There's no ready-to-drink kava on their menu or shelf yet." },
    { key: "crowd", label: "We bring people", hint: "A tasting night or social push that sends people to their door." },
    { key: "short", label: "Ultra-short", hint: "Under 60 words: why them, what it is, the sample offer." },
  ],
  vendor: [],
  press: [],
};

const syllables = (w) => {
  const s = w.toLowerCase().replace(/[^a-z]/g, "");
  if (!s) return 0;
  if (s.length <= 3) return 1;
  const m = s.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "").match(/[aeiouy]{1,2}/g);
  return Math.max(1, m ? m.length : 1);
};
export function readingGrade(text) {
  const clean = String(text || "").replace(/\{\{[^}]+\}\}/g, "link").replace(/https?:\/\/\S+/g, "link");
  const words = clean.match(/[A-Za-z][A-Za-z'’-]*/g) || [];
  if (words.length < 10) return null;
  const sentences = Math.max(1, (clean.match(/[.!?]+(\s|$)/g) || []).length + (clean.match(/\n\s*\n/g) || []).length * 0);
  const syl = words.reduce((n, w) => n + syllables(w), 0);
  return Math.round((0.39 * (words.length / sentences) + 11.8 * (syl / words.length) - 15.59) * 10) / 10;
}

export function playbookChecks(audience, { subjects = [], text = "" }) {
  const pb = COPY_PLAYBOOK[audience];
  if (!pb) return [];
  const out = [];
  const push = (level, title, detail = "") => out.push({ level, title, detail, playbook: true });
  for (const s of subjects.filter((x) => String(x.text || "").trim())) {
    const w = wordCount(s.text);
    if (w > pb.subject.maxWords || s.text.length > pb.subject.maxChars) push("warn", `Subject ${s.key}: ${w} words, ${s.text.length} characters`, `2–${pb.subject.idealMax} words and under 30 characters get the most replies; phones cut at about 30`);
    if (/!/.test(s.text) || /\b[A-Z]{4,}\b/.test(s.text.replace(/\b(TenPlus|HYDRATION|INSPIRE|UPBEAT|SAFE)\b/g, ""))) push("warn", `Subject ${s.key} shouts`, "No exclamation marks or capitals");
  }
  const w = wordCount(text);
  if (w > pb.body.maxWords) push("warn", `${w} words — long for a cold email`, `${pb.body.minWords}–${pb.body.idealMax} words get the most replies; past ${pb.body.maxWords} they fall off`);
  else if (w < pb.body.minWords) push("warn", `${w} words — thin`, `Under ${pb.body.minWords} words replies drop too: say why them, what it is, one proof, the ask`);
  else push("ok", `${w} words`);
  const grade = readingGrade(text);
  if (grade != null && grade > pb.maxGrade) push("warn", `Reads at grade ${grade}`, "Shorter sentences and plainer words: grade 5 or lower gets the most replies");
  else if (grade != null) push("ok", `Reads at grade ${Math.max(1, grade)}`);
  const questions = (text.match(/\?/g) || []).length;
  if (questions === 0) push("warn", "No question to answer", "End on one easy question — that is the ask");
  else if (questions > pb.maxQuestions) push("warn", `${questions} questions`, "One question, and it is the ask");
  if (MEETING_ASK.test(text)) push("warn", "Asks for a meeting", "On a first email, ask about interest (“Worth a look?”, “Want a few cans to try?”) — it gets more replies than a meeting ask");
  const links = (text.match(/https?:\/\/|\{\{deck_link\}\}/g) || []).length;
  if (links > pb.maxLinks) push("warn", `${links} links`, "One link at most — more reads as marketing and hurts delivery");
  const weak = WEAK_PHRASES.filter((re) => re.test(text)).map((re) => (text.match(re) || [""])[0]);
  if (weak.length) push("warn", `Reads as mass mail: “${weak.slice(0, 2).join("”, “")}”`, "Cut stock openers, hype and urgency");
  if (audience !== "retail" && EFFECT_WORDS.test(text)) push("warn", `Effect word: “${text.match(EFFECT_WORDS)[0]}”`, "Describe taste, format and occasion, not what kava does");
  const pames = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const opener = pames.find((p) => !/^(hi|hey|hello|dear)\b[^\n]{0,40}$/i.test(p)) || "";
  if (opener && !/\{\{\s*(firm|bar|city|company|outlet|their_piece)\s*\}\}|\byou(r|'re)?\b/i.test(opener.split(/[.!?]/)[0])) push("warn", "Opens on us", "First line about them — their firm, their bar, their city — then us");
  return out;
}

export function copyScore(checks) {
  if (!checks?.length) return null;
  const holds = checks.filter((c) => c.level === "hold").length;
  const warns = checks.filter((c) => c.level === "warn").length;
  return Math.max(0, 100 - holds * 30 - warns * 10);
}

export const DEFAULT_RETAIL_FACTS = [
  "[What the drink is, in one line]",
  "[Its flavours]",
  "[When it is available]",
];

export const HAD_TOUCH = new Set(["drafting", "drafted", "sent", "replied"]);
export function hadTemplate(touches = [], tpl = null) {
  const ids = new Set();
  if (!tpl) return ids;
  const step = Number(tpl.series_step) || null;
  for (const t of touches) {
    if (!t?.prospect_id || !HAD_TOUCH.has(t.status)) continue;
    const same = t.template_id && t.template_id === tpl.id;
    const sameStep = step && t.kind === "rapport" && Number(t.series_step) === step;
    if (same || sameStep) ids.add(t.prospect_id);
  }
  return ids;
}
export const FIT_FLOORS = [null, 60, 70, 80, 90];
export const meetsFit = (p, floor) => floor == null || (p?.fit_score != null && Number(p.fit_score) >= floor);

export function raiseSendRows(touches = [], prospects = [], groupOf = () => "Other") {
  const byId = Object.fromEntries(prospects.map((p) => [p.id, p]));
  return touches.filter((t) => t.template_id && ["sent", "replied"].includes(t.status) && t.sent_at).map((t) => ({
    id: t.id, table: "raise_touches", template_id: t.template_id, subject_key: t.subject_key, sent_at: t.sent_at,
    outcome: t.outcome, outcome_suggested: t.outcome_suggested, reply_snippet: t.reply_snippet,
    recipient: byId[t.prospect_id]?.name || "", org: byId[t.prospect_id]?.firm || "", group: groupOf(byId[t.prospect_id]),
  }));
}
export function retailSendRows(sends = [], accounts = [], groupOf = () => "Other") {
  const byId = Object.fromEntries(accounts.map((a) => [a.id, a]));
  return sends.filter((s) => !s.vendor_id && s.status === "sent" && s.sent_at).map((s) => ({
    id: s.id, table: "outreach_sends", template_id: s.template_id, subject_key: s.subject_key, sent_at: s.sent_at,
    outcome: s.outcome, outcome_suggested: s.outcome_suggested, reply_snippet: s.reply_snippet, reply_at: s.reply_at,
    recipient: byId[s.account_id]?.name || s.to_email, org: [byId[s.account_id]?.city, byId[s.account_id]?.state].filter(Boolean).join(", "),
    group: s.group_label || groupOf(byId[s.account_id]),
  }));
}

export function vendorSendRows(sends = [], cards = []) {
  const byId = Object.fromEntries((cards || []).map((c) => [c.id, c]));
  return sends.filter((s) => s.vendor_id && s.status === "sent" && s.sent_at).map((s) => ({
    id: s.id, table: "outreach_sends", template_id: s.template_id, subject_key: s.subject_key, sent_at: s.sent_at,
    outcome: s.outcome, outcome_suggested: s.outcome_suggested, reply_snippet: s.reply_snippet, reply_at: s.reply_at,
    recipient: byId[s.vendor_id]?.name || s.to_email, org: s.to_email, group: s.group_label || vendorTypeOf(byId[s.vendor_id]),
  }));
}

export const RETAIL_TYPE_LABEL = {
  kava_bar: "Kava bars", kava_shop: "Kava shops", kratom_shop: "Kratom shops", na_bottle_shop: "NA bottle shops",
  smoke_shop: "Smoke shops", vape_shop: "Vape shops", bar: "Bars & restaurants", hotel_bar: "Hotel bars",
  lifestyle_club: "Premium clubs & lifestyle", lifestyle: "Premium clubs & lifestyle", grocery: "Grocery", liquor_store: "Liquor stores",
  wellness: "Wellness stores", retail: "Retail stores",
};

const FL_ZONES = [
  { zone: 1, label: "Florida · Zone 1 · Tampa Bay & Samesota", cities: ["tampa", "st. petersburg", "st petersburg", "saint petersburg", "clearwater", "largo", "pinellas park", "dunedin", "palm harbor", "tarpon springs", "seminole", "safety harbor", "oldsmar", "brandon", "riverview", "valrico", "wesley chapel", "land o' lakes", "land o lakes", "lutz", "new port richey", "plant city", "apollo beach", "ruskin", "samesota", "bradenton", "lakewood ranch", "lakeside", "venice", "north port", "osprey", "nokomis", "ellenton", "gulfport", "madeira beach", "treasure island", "st. pete beach", "lakeland"] },
  { zone: 2, label: "Florida · Zone 2 · Orlando, Daytona & Melbourne", cities: ["orlando", "winter park", "kissimmee", "oviedo", "sanford", "altamonte springs", "winter garden", "apopka", "lake mary", "longwood", "maitland", "casselberry", "clermont", "celebration", "st. cloud", "daytona beach", "ormond beach", "port orange", "new smyrna beach", "deland", "deltona", "edgewater", "holly hill", "south daytona", "melbourne", "palm bay", "west melbourne", "cocoa", "cocoa beach", "rockledge", "titusville", "merritt island", "satellite beach", "indialantic", "cape canaveral"] },
  { zone: 3, label: "Florida · Zone 3 · South Florida", cities: ["miami", "miami beach", "north miami", "hialeah", "coral gables", "homestead", "doral", "aventura", "fort lauderdale", "ft. lauderdale", "ft lauderdale", "hollywood", "pompano beach", "dania beach", "plantation", "davie", "coral springs", "deerfield beach", "west palm beach", "boca raton", "delray beach", "boynton beach", "lake worth", "lake worth beach", "jupiter", "palm beach gardens", "wellington", "stuart", "port st. lucie", "key west", "key largo"] },
];
const STATE_ORDER = ["NY", "CO", "CA"];
export function retailZone(a) {
  const st = String(a?.state || "").trim().toUpperCase();
  if (st === "FL") {
    const city = String(a?.city || "").trim().toLowerCase();
    const z = FL_ZONES.find((x) => x.cities.includes(city));
    return z ? { rank: z.zone, label: z.label } : { rank: 4, label: "Florida · Zone 4 · Jacksonville & the rest of Florida" };
  }
  const i = STATE_ORDER.indexOf(st);
  if (i >= 0) return { rank: 5 + i, label: { NY: "New York", CO: "Colorado", CA: "California" }[st] };
  return { rank: 9, label: st ? `Other states · ${st}` : "No state" };
}
export const sendOrder = (accounts = []) => [...accounts].sort((a, b) => retailZone(a).rank - retailZone(b).rank || String(a.name || "").localeCompare(String(b.name || "")));
export const retailTypeOf = (a) => RETAIL_TYPE_LABEL[a?.account_type] || "Other";

export const PRESS_DONE = new Set(["Declined", "Coverage ran"]);
export const PRESS_TYPE_LABEL = {
  national: "National writers", "national tv": "National TV", "local tv": "Local TV", "local print": "Local print",
  "local digital": "Local digital", "local newsletter": "Local newsletters", trade: "Trade press", podcast: "Podcasts",
};
export const pressTypeOf = (e) => PRESS_TYPE_LABEL[String(e?.type || "").toLowerCase()] || (e?.type ? String(e.type) : "Other press");
export const pressEmail = (e) => { const m = String(e?.email || "").trim().toLowerCase(); return EMAIL_RE.test(m) ? m : ""; };
export function pressAudience(prLog = []) {
  return (prLog || []).filter((e) => e && e.id != null && (e.outlet || e.contact) && !PRESS_DONE.has(e.status))
    .sort((a, b) => (Number(a.priority) || 9) - (Number(b.priority) || 9) || String(a.outlet || "").localeCompare(String(b.outlet || "")));
}
export function pressPiece(e) {
  const t = String(e?.evidenceTitle || "").trim();
  if (t) return t;
  const m = /Seen:\s*(.+?)\s*\(\d{4}-\d{2}\)/.exec(String(e?.notes || ""));
  return m && m[1].trim() ? m[1].trim() : "their recent piece";
}
export function pressVars(e) {
  const name = pressName(e?.contact);
  return { first_name: name ? firstWord(name) : "there", outlet: pressOrg(e?.outlet) || String(e?.outlet || "").trim(), their_piece: pressPiece(e) };
}
export function pressPitchState(rows = []) {
  const mine = (rows || []).filter((r) => r.status !== "discarded").sort((a, b) => String(b.drafted_at || b.created_at || "").localeCompare(String(a.drafted_at || a.created_at || "")));
  const last = mine[0] || null;
  if (!last) return { state: "none", last: null };
  return { state: last.status, last };
}
export const PRESS_STATE = {
  drafted: { label: "Drafted", tone: "amber" },
  sent: { label: "Pitched", tone: "teal" },
  replied: { label: "Replied", tone: "gold" },
};
export function pressBlock(e, { pitches = [], templateId = null } = {}) {
  if (PRESS_DONE.has(e?.status)) return { code: "done", label: e.status, tone: "grey" };
  if (!pressEmail(e)) return { code: "no_email", label: "No email — Find email on Press", tone: "amber" };
  const live = (pitches || []).filter((r) => r.status !== "discarded");
  if (templateId && live.some((r) => r.template_id === templateId)) return { code: "had", label: "Has this pitch", tone: "grey" };
  const st = pressPitchState(live);
  if (st.state === "drafted") return { code: "drafted", label: "A draft is waiting", tone: "amber", soft: true };
  if (st.state === "replied") return { code: "replied", label: "Replied — you have the thread", tone: "grey", soft: true };
  return null;
}
export function pressSendRows(pitches = [], prLog = []) {
  const byId = Object.fromEntries((prLog || []).map((e) => [String(e.id), e]));
  return (pitches || []).filter((p) => ["sent", "replied"].includes(p.status) && p.sent_at).map((p) => ({
    id: p.id, table: "press_pitches", template_id: p.template_id, subject_key: p.subject_key, sent_at: p.sent_at,
    outcome: p.outcome, outcome_suggested: p.outcome_suggested, reply_snippet: p.reply_snippet, reply_at: p.reply_at,
    recipient: p.contact || byId[p.pr_id]?.contact || p.to_email, org: p.outlet || byId[p.pr_id]?.outlet || "",
    group: p.group_label || pressTypeOf(byId[p.pr_id]),
  }));
}
export function pressThreadState(msgs = null) {
  if (msgs == null) return { state: "discarded" };
  const sent = (msgs || []).filter((m) => (m.labelIds || []).includes("SENT") && !(m.labelIds || []).includes("DRAFT")).sort((a, b) => a.internalDate - b.internalDate)[0];
  if (sent) return { state: "sent", sent_at: new Date(sent.internalDate).toISOString(), message_id: sent.id || null };
  if ((msgs || []).some((m) => (m.labelIds || []).includes("DRAFT"))) return { state: "drafted" };
  return { state: "discarded" };
}

export const CREATOR_DONE = new Set(["Dropped"]);
export const PLATFORM_LABEL = { ig: "Instagram", instagram: "Instagram", tiktok: "TikTok", tt: "TikTok", both: "Instagram + TikTok", youtube: "YouTube" };
export const creatorPlatform = (e) => PLATFORM_LABEL[String(e?.platform || "").trim().toLowerCase()] || (e?.platform ? String(e.platform) : "Other");
export const creatorHandle = (e) => { const h = String(e?.handle || "").trim().replace(/^@+/, ""); return h ? `@${h}` : ""; };
export const creatorEmail = pressEmail;
export const creatorTier = (e) => (Number(e?.tier) ? `Tier ${Number(e.tier)}` : e?.status ? String(e.status) : "No stage");
const CONDITION_RE = /\b(must|required to|requirement|in exchange for|in return for|on the condition|as long as you|only if you|you('ll| will) need to|you agree to)\b[^.]{0,50}\b(post|story|reel|tag|video)/i;
const POST_ASK_RE = /(\b(a|any|one) (post|story|reel|video)\b|\bpost (about|it)\b|\btag (us|@)|#\s?(gifted|ad)\b)/i;
export function creatorAskChecks(text = "") {
  const all = String(text || "");
  if (CONDITION_RE.test(all)) return [{ level: "warn", title: "Sounds like the cans come with a condition", detail: "The invite just offers the cans — no “in return for” or “you must”" }];
  if (POST_ASK_RE.test(all)) return [{ level: "warn", title: "Asks for a post in the first invite", detail: "Save the post ask (with #gifted) for later, once they've said yes" }];
  return [{ level: "ok", title: "Just offers the cans — the post ask comes later" }];
}
export function creatorAudience(roster = []) {
  return (roster || []).filter((e) => e && e.id != null && (e.name || e.handle) && !CREATOR_DONE.has(e.status))
    .sort((a, b) => (Number(a.tier) || 9) - (Number(b.tier) || 9) || String(a.name || a.handle || "").localeCompare(String(b.name || b.handle || "")));
}
export function creatorVars(e) {
  const name = String(e?.name || "").trim();
  return { first_name: name && !name.startsWith("@") ? firstWord(name) : "there", handle: creatorHandle(e) || name, platform: creatorPlatform(e) };
}
export function creatorBlock(e, { pitches = [], templateId = null } = {}) {
  if (CREATOR_DONE.has(e?.status)) return { code: "done", label: e.status, tone: "grey" };
  if (e?.stage === "shortlist" && !e?.picked) return { code: "not_picked", label: "Not picked yet — pick on Creators", tone: "grey" };
  if (!creatorEmail(e)) return { code: "no_email", label: "No email — add it on their Creators card", tone: "amber" };
  const live = (pitches || []).filter((r) => r.status !== "discarded");
  if (templateId && live.some((r) => r.template_id === templateId)) return { code: "had", label: "Has this email", tone: "grey" };
  const st = pressPitchState(live);
  if (st.state === "drafted") return { code: "drafted", label: "A draft is waiting", tone: "amber", soft: true };
  if (st.state === "replied") return { code: "replied", label: "Replied — you have the thread", tone: "grey", soft: true };
  return null;
}
export function creatorSendRows(pitches = [], roster = []) {
  const byId = Object.fromEntries((roster || []).map((e) => [String(e.id), e]));
  return (pitches || []).filter((p) => ["sent", "replied"].includes(p.status) && p.sent_at).map((p) => ({
    id: p.id, table: "press_pitches", template_id: p.template_id, subject_key: p.subject_key, sent_at: p.sent_at,
    outcome: p.outcome, outcome_suggested: p.outcome_suggested, reply_snippet: p.reply_snippet, reply_at: p.reply_at,
    recipient: p.contact || byId[p.pr_id]?.name || p.to_email, org: p.outlet || creatorHandle(byId[p.pr_id]) || "",
    group: p.group_label || creatorPlatform(byId[p.pr_id]),
  }));
}
export const PITCH_KINDS = {
  press: { listKey: "prLog", audience: pressAudience, email: pressEmail, vars: pressVars, group: pressTypeOf, block: pressBlock,
    contact: (e) => String(e?.contact || ""), org: (e) => String(e?.outlet || ""), missing: "Not on the press list" },
  creator: { listKey: "creators", audience: creatorAudience, email: creatorEmail, vars: creatorVars, group: creatorPlatform, block: creatorBlock,
    contact: (e) => String(e?.name || e?.handle || ""), org: (e) => creatorHandle(e), missing: "Not on the creator roster" },
};
export const pitchKind = (a) => PITCH_KINDS[a === "creator" ? "creator" : "press"];
export const pitchAudienceOf = (p) => (p?.audience === "creator" ? "creator" : "press");

