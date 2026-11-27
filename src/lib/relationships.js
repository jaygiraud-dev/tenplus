
import { applyGanttOps } from "./ganttPatch.js";
import { isProductionSku } from "./bom.js";
import { CARD_ID } from "./poBuild.js";

export const KINDS = {
  vendor:   { label: "Vendor",        record: "vendor card (Operations › Vendors)",           lifecycle: true },
  investor: { label: "Investor",      record: "Finance › Raise (financing_events + raise_prospects)", lifecycle: false },
  retailer: { label: "Retailer",      record: "Retail › Accounts (crm_accounts)",             lifecycle: false },
  creator:  { label: "Creator",       record: "Creators (influencer roster)",                  lifecycle: false },
  press:    { label: "Press contact", record: "Creators & Press › Press",                     lifecycle: false },
  event:    { label: "Event contact", record: "Events (events)",                              lifecycle: false },
};
export const OPEN_PO = ["draft", "sent", "confirmed"];

const DAY = 86400000;
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9@.]+/g, " ").trim();
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export const poVendorIds = (cardId) => [cardId, ...Object.keys(CARD_ID).filter((k) => CARD_ID[k] === cardId)];

const PERSONAL = new Set(["gmail.com", "googlemail.com", "yahoo.com", "outlook.com", "hotmail.com", "live.com", "icloud.com", "me.com", "aol.com", "protonmail.com", "proton.me", "msn.com"]);
export function cardAddresses(card) {
  const emails = [...new Set((JSON.stringify(card || {}).match(EMAIL_RE) || []).map((e) => e.toLowerCase()))];
  const domains = new Set(emails.map((e) => e.split("@")[1]).filter((d) => d && !PERSONAL.has(d)));
  const web = (String(card?.website || "").toLowerCase().match(/^(?:https?:\/\/)?(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})/) || [])[1];
  if (web && !PERSONAL.has(web)) domains.add(web);
  return { emails, domains: [...domains] };
}
export function threadIsCards(t, card, addr = cardAddresses(card)) {
  if (t.vendor_id) return t.vendor_id === card.id;
  const e = String(t.counterpart_email || "").toLowerCase();
  const d = String(t.counterpart_domain || "").toLowerCase();
  return (!!e && addr.emails.includes(e)) || (!!d && addr.domains.some((x) => d === x || d.endsWith(`.${x}`)));
}

export const isRetired = (card) => !!card && (card.inactive === true || card.inactive === "true" || card.sourcing === "ruled_out");

function cardNames(card) {
  const n = String(card?.name || "");
  return [n, n.split(" (")[0], (n.match(/\(([^)]+)\)/) || [])[1]].filter((x) => x && x.length >= 3);
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function ganttNamesVendor(t, card) {
  if (!t || !card) return false;
  if (t.vendor && t.vendor === card.name) return true;
  return cardNames(card).some((n) => new RegExp(`\\b${esc(n)}\\b`, "i").test(String(t.name || "")));
}

export function planVendorRetire({ card, bom = [], skus = [], pos = [], threads = [], gantt = [] }) {
  const id = card.id;
  const skuOf = Object.fromEntries((skus || []).map((s) => [s.id, s]));
  const mine = (bom || []).filter((b) => b.vendor_id === id);
  const line = (b) => ({ sku_id: b.sku_id, sku: skuOf[b.sku_id]?.name || b.sku_id, ingredient: b.ingredient || b.cost_code, code: b.cost_code || null });
  const blockers = mine.filter((b) => isProductionSku(skuOf[b.sku_id])).map(line);
  const rnd = mine.filter((b) => skuOf[b.sku_id] && !isProductionSku(skuOf[b.sku_id])).map(line);

  const ids = new Set(poVendorIds(id));
  const cancelPos = (pos || []).filter((p) => ids.has(p.vendor_id) && OPEN_PO.includes(p.status))
    .map((p) => ({ id: p.id, po_number: p.po_number, status: p.status }));

  const addr = cardAddresses(card);
  const theirs = (threads || []).filter((t) => threadIsCards(t, card, addr));
  const closeThreads = theirs.filter((t) => t.status === "open")
    .map((t) => ({ account: t.account, thread_id: t.thread_id, subject: t.subject }));
  const allThreads = new Set(theirs.map((t) => `${t.account}|${t.thread_id}`));
  const tasks = [];
  for (const t of theirs) {
    for (const k of t.tasks || []) if (!k.done_at && !k.dismissed_at) tasks.push({ account: t.account, thread_id: t.thread_id, task_id: k.id, what: k.what, gantt_id: k.gantt_id || null });
  }

  const remove = [], close = [];
  for (const g of gantt || []) {
    if (!g || !g.id || g.s === "done") continue;
    const fromMail = g.src === "mail" && g.mail && allThreads.has(`${g.mail.account}|${g.mail.thread_id}`);
    if (fromMail) remove.push({ id: g.id, name: g.name });
    else if (ganttNamesVendor(g, card)) close.push({ id: g.id, name: g.name });
  }
  return { id, name: card.name || id, blockers, rnd, pos: cancelPos, threads: closeThreads, tasks, gantt: { remove, close } };
}

export const LOST_STAGES = ["passed", "dropped"];
export const investorLost = (e) => !!e && LOST_STAGES.includes(e.stage);

export const retailerLost = (a) => !!a && a.stage === "passed";

export const LOST_STATUS = { creator: "Dropped", press: "Declined", event: "cancelled" };
const lostBy = (kind, status) => String(status || "") === LOST_STATUS[kind];

export function relationshipBook({ investors = {}, retailers = {}, creators = [], press = [], events = [] } = {}) {
  const byEmail = new Map(), byThread = new Map(), byKey = new Map();
  const put = (map, k, w) => { if (k && !map.has(k)) map.set(k, w); };
  const keep = (w) => { byKey.set(`${w.kind}:${w.id}`, w); return w; };
  const ev = new Map((investors.events || []).map((e) => [String(e.id), e]));
  const byProspect = new Map();
  for (const p of investors.prospects || []) {
    const e = p.event_id && ev.get(String(p.event_id));
    if (!e) continue;
    const w = keep({ kind: "investor", id: String(e.id), name: e.counterparty || e.label || String(e.id), lost: investorLost(e) });
    byProspect.set(p.id, w);
    if (p.email) put(byEmail, String(p.email).toLowerCase(), w);
  }
  for (const t of investors.touches || []) if (byProspect.has(t.prospect_id)) put(byThread, t.gmail_thread_id, byProspect.get(t.prospect_id));
  const acct = new Map();
  for (const a of retailers.accounts || []) {
    const w = keep({ kind: "retailer", id: String(a.id), name: a.name || String(a.id), lost: retailerLost(a) });
    acct.set(String(a.id), w);
    if (a.email) put(byEmail, String(a.email).toLowerCase(), w);
  }
  for (const s of retailers.sends || []) if (acct.has(String(s.account_id))) put(byThread, s.gmail_thread_id, acct.get(String(s.account_id)));
  const add = (kind, id, name, email, status) => {
    if (id == null) return;
    const w = keep({ kind, id: String(id), name: name || String(id), lost: lostBy(kind, status) });
    for (const e of String(email || "").toLowerCase().match(EMAIL_RE) || []) put(byEmail, e, w);
  };
  for (const p of press || []) add("press", p.id, p.contact ? `${p.contact}${p.outlet ? ` (${p.outlet})` : ""}` : p.outlet, p.email, p.status);
  for (const c of creators || []) add("creator", c.id, c.name || c.handle, c.email, c.status);
  for (const e of events || []) add("event", e.id, e.name, e.contact_email, e.status);
  return { byEmail, byThread, byKey, lost: new Set([...byKey.entries()].filter(([, w]) => w.lost).map(([k]) => k)) };
}
export const relationshipFor = (book, threadId, email) => book.byThread.get(threadId) || (email ? book.byEmail.get(String(email).toLowerCase()) : null) || null;
export const isLostThread = (book, row) => !!row?.relationship_id && book.lost.has(`${row.relationship_kind}:${row.relationship_id}`);

export function planLines(plan, { done = false } = {}) {
  const v = (a, b) => (done ? a : b);
  const out = [];
  if (plan.blockers?.length) {
    out.push(`Can't retire ${plan.name} yet — the recipe still buys from it:`);
    for (const b of plan.blockers) out.push(`  - ${b.ingredient}${b.code ? ` (${b.code})` : ""} in ${b.sku}`);
    out.push("Move each to its new supplier first (Operations › R&D / the BOM), then retire.");
    return out;
  }
  out.push(`${plan.name}: ${v("marked", "will be marked")} Ruled out on its vendor card.`);
  if (plan.pos.length) out.push(`POs ${v("cancelled", "to cancel")}: ${plan.pos.map((p) => `${p.po_number || p.id} (${p.status})`).join(", ")}`);
  if (plan.threads.length) out.push(`Conversations ${v("closed", "to close")} on the Board: ${plan.threads.length} — new email from them won't reopen them`);
  if (plan.tasks.length) out.push(`Email task tags ${v("dismissed", "to dismiss")}: ${plan.tasks.map((t) => t.what).join("; ")}`);
  const g = [...plan.gantt.remove, ...plan.gantt.close];
  if (g.length) out.push(`Gantt tasks ${v("closed", "to close")}: ${g.map((t) => t.name).join("; ")}`);
  if (plan.rnd?.length) out.push(`Still in R&D formulas (not costed, left as is): ${plan.rnd.map((b) => `${b.ingredient} in ${b.sku}`).join("; ")}`);
  if (!plan.pos.length && !plan.threads.length && !plan.tasks.length && !g.length) out.push("Nothing else was open.");
  return out;
}

export function withCardNote(notes, line, { atTop = true } = {}) {
  const s = String(notes || "");
  if (!s.trim()) return line;
  if (atTop) return `${line}\n${s}`;
  const i = s.indexOf("\n\n");
  return i < 0 ? `${s}\n\n${line}` : `${s.slice(0, i + 2)}${line}\n${s.slice(i + 2)}`;
}

async function q(p) { const { data, error } = await p; if (error) throw new Error(error.message); return data || []; }

export async function patchCards(sb, change, tries = 4) {
  for (let i = 0; i < tries; i++) {
    const { data, error } = await sb.from("tenplus").select("tasks, updated_at").eq("id", 3).maybeSingle();
    if (error) throw new Error(error.message);
    const doc = JSON.parse(data?.tasks || "{}");
    const next = change(doc);
    if (!next) return null;
    const { data: rows, error: wErr } = await sb.from("tenplus").update({ tasks: JSON.stringify(next) }).eq("id", 3).eq("updated_at", data.updated_at).select("id");
    if (wErr) throw new Error(wErr.message);
    if (rows && rows.length) return next;
  }
  throw new Error("Someone else is saving the vendor cards. Try again in a moment.");
}

export async function loadCards(sb) {
  const rows = await q(sb.from("tenplus").select("tasks").eq("id", 3));
  try { return JSON.parse(rows[0]?.tasks || "{}").suppliers || []; } catch { return []; }
}

export function findCards(cards, query) {
  const qn = norm(query);
  if (!qn) return [];
  const exact = cards.filter((c) => c.id === query || norm(c.name) === qn || norm(String(c.name).split(" (")[0]) === qn);
  if (exact.length) return exact;
  return cards.filter((c) => norm(c.name).includes(qn) || norm(c.id).includes(qn)
    || (JSON.stringify(c).match(EMAIL_RE) || []).some((e) => e.toLowerCase() === qn || e.toLowerCase().endsWith(`@${qn}`)));
}

async function threadsOf(sb, card) {
  const addr = cardAddresses(card);
  const cols = "account,thread_id,subject,vendor_id,counterpart_email,counterpart_domain,status,tasks";
  const [tagged, loose] = await Promise.all([
    q(sb.from("mail_threads").select(cols).eq("vendor_id", card.id)),
    addr.emails.length || addr.domains.length
      ? q(sb.from("mail_threads").select(cols).is("vendor_id", null).neq("status", "noise").or([
        ...(addr.emails.length ? [`counterpart_email.in.(${addr.emails.map((e) => `"${e}"`).join(",")})`] : []),
        ...addr.domains.map((d) => `counterpart_domain.ilike.*${d}`),
      ].join(",")))
      : [],
  ]);
  return [...tagged, ...loose.filter((t) => threadIsCards(t, card, addr))];
}

async function loadVendorWorld(sb, card) {
  const ids = poVendorIds(card.id);
  const [bom, skus, pos, threads, gantt] = await Promise.all([
    q(sb.from("bom_items").select("sku_id,vendor_id,ingredient,cost_code").eq("vendor_id", card.id)),
    q(sb.from("skus").select("id,name,stage,active")),
    q(sb.from("purchase_orders").select("id,po_number,status,vendor_id").in("vendor_id", ids)),
    threadsOf(sb, card),
    q(sb.from("tenplus").select("tasks").eq("id", 2)),
  ]);
  let g = [];
  try { const d = JSON.parse(gantt[0]?.tasks || "{}"); g = Array.isArray(d) ? d : d.tasks || []; } catch {  }
  return { bom, skus, pos, threads, gantt: g };
}

export async function previewRetireVendor(sb, cardId) {
  const card = (await loadCards(sb)).find((c) => c.id === cardId);
  if (!card) throw new Error(`No vendor card "${cardId}".`);
  return planVendorRetire({ card, ...(await loadVendorWorld(sb, card)) });
}

export async function retireVendor(sb, cardId, { reason = "", by = "Hendra", via = "chat", now = Date.now(), skipCard = false } = {}) {
  const plan = await previewRetireVendor(sb, cardId);
  if (plan.blockers.length) return { plan, blocked: true, lines: planLines(plan) };
  const day = ymd(now), at = new Date(now).toISOString();
  const why = `${plan.name} retired ${day}${reason ? ` — ${reason}` : ""}`;

  if (!skipCard) {
    await patchCards(sb, (doc) => {
      const list = doc.suppliers || [];
      const i = list.findIndex((c) => c.id === cardId);
      if (i < 0) return null;
      const c = list[i];
      const next = { ...c, inactive: true, sourcing: "ruled_out", sourcing_note: reason || c.sourcing_note || null,
        notes: withCardNote(c.notes, `Retired ${day} — ${reason || "ruled out"} (${by})`) };
      const suppliers = list.slice(); suppliers[i] = next;
      return { ...doc, suppliers };
    });
  }
  for (const p of plan.pos) {
    const { error } = await sb.from("purchase_orders").update({ status: "cancelled" }).eq("id", p.id).in("status", OPEN_PO);
    if (error) throw new Error(`${p.po_number}: ${error.message}`);
  }
  const card = (await loadCards(sb)).find((c) => c.id === cardId);
  const threads = await threadsOf(sb, card);
  for (const t of threads) {
    const open = (t.tasks || []).some((k) => !k.done_at && !k.dismissed_at);
    if (t.status !== "open" && !open && t.vendor_id === cardId) continue;
    const tasks = (t.tasks || []).map((k) => (!k.done_at && !k.dismissed_at ? { ...k, dismissed_at: at, done_by: why, done_via: "relationship" } : k));
    const patch = { tasks, vendor_id: cardId, vendor_name: plan.name, ...(t.status === "open" ? { status: "done", whose_turn: "none", closed_reason: why } : {}) };
    const { error } = await sb.from("mail_threads").update(patch).eq("account", t.account).eq("thread_id", t.thread_id);
    if (error) throw new Error(error.message);
  }
  if (plan.gantt.remove.length || plan.gantt.close.length) {
    await applyGanttOps(sb, { remove: plan.gantt.remove.map((g) => g.id), close: plan.gantt.close.map((g) => ({ id: g.id, line: `Closed ${day} — ${why}` })) });
  }
  const cascade = { pos: plan.pos, threads: plan.threads, tasks: plan.tasks.map((t) => t.what), gantt: plan.gantt };
  const { error } = await sb.from("relationship_log").insert({ kind: "vendor", ref_id: cardId, name: plan.name, action: "retire", reason: reason || null, by_who: by, via, cascade });
  if (error) throw new Error(error.message);
  return { plan, blocked: false, lines: planLines(plan, { done: true }) };
}

export async function reactivateVendor(sb, cardId, { as = "alternate", reason = "", by = "Hendra", via = "chat", now = Date.now(), skipCard = false } = {}) {
  const card = (await loadCards(sb)).find((c) => c.id === cardId);
  if (!card) throw new Error(`No vendor card "${cardId}".`);
  if (!skipCard) {
    await patchCards(sb, (doc) => {
      const list = doc.suppliers || [];
      const i = list.findIndex((c) => c.id === cardId);
      if (i < 0) return null;
      const c = list[i];
      const suppliers = list.slice();
      suppliers[i] = { ...c, inactive: false, sourcing: as, notes: withCardNote(c.notes, `Reactivated ${ymd(now)} as ${as}${reason ? ` — ${reason}` : ""} (${by})`) };
      return { ...doc, suppliers };
    });
  }
  const { error } = await sb.from("relationship_log").insert({ kind: "vendor", ref_id: cardId, name: card.name, action: "reactivate", reason: reason || null, by_who: by, via, cascade: { as } });
  if (error) throw new Error(error.message);
  return { lines: [`${card.name}: back as ${as}. Cancelled POs stay cancelled; its email shows on the Board again from the next message.`] };
}

export async function addNote(sb, { kind, ref_id, name, note, said_by = "Hendra", source = "chat", now = Date.now() }) {
  if (!KINDS[kind]) throw new Error(`Unknown relationship type "${kind}".`);
  if (!String(note || "").trim()) throw new Error("Empty note.");
  const { error } = await sb.from("relationship_notes").insert({ kind, ref_id, name, note: note.trim(), said_by, source });
  if (error) throw new Error(error.message);
  if (kind === "vendor") {
    await patchCards(sb, (doc) => {
      const list = doc.suppliers || [];
      const i = list.findIndex((c) => c.id === ref_id);
      if (i < 0) return null;
      const suppliers = list.slice();
      suppliers[i] = { ...list[i], notes: withCardNote(list[i].notes, `${ymd(now)} · ${said_by}: ${note.trim()}`, { atTop: false }) };
      return { ...doc, suppliers };
    });
  }
}

export async function settledSince(sb, { days = 30, now = Date.now(), limit = 12 } = {}) {
  const since = new Date(now - days * DAY).toISOString();
  const [log, notes] = await Promise.all([
    q(sb.from("relationship_log").select("kind,ref_id,name,action,reason,created_at").gte("created_at", since).order("created_at", { ascending: false }).limit(limit)),
    q(sb.from("relationship_notes").select("kind,ref_id,name,note,created_at").is("cleared_at", null).gte("created_at", since).order("created_at", { ascending: false }).limit(limit)),
  ]);
  const seen = new Set();
  const life = log.filter((r) => { const k = `${r.kind}:${r.ref_id}`; if (seen.has(k)) return false; seen.add(k); return true; });
  return [
    ...life.map((r) => ({ at: r.created_at, text: `${r.name || r.ref_id} (${KINDS[r.kind]?.label || r.kind}) — ${r.action === "retire" ? "RETIRED" : "reactivated"}${r.reason ? `: ${r.reason}` : ""}` })),
    ...notes.map((r) => ({ at: r.created_at, text: `${r.name || r.ref_id} — ${r.note}` })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}
