#!/usr/bin/env node

import { createClient } from "@supabase/supabase-js";
import { person } from "./person.mjs";
import * as R from "../src/lib/relationships.js";
import { stagePatch, STAGES } from "../src/lib/financing.js";
import { ruleFor, stateLine } from "../src/lib/stateRules.js";
import { stageLabel } from "../src/lib/creators.js";

const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
const argv = process.argv.slice(2);
const cmd = argv[0];
const VALUED = new Set(["reason", "as", "kind", "days", "via"]);
const flags = {}, pos = [];
for (let i = 1; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith("--")) { const k = a.slice(2); flags[k] = VALUED.has(k) ? (argv[++i] ?? "") : true; }
  else pos.push(a);
}
const flag = (k) => flags[k] ?? null;

if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  if (cmd === "settled") process.exit(0);
  console.error("SUPABASE_URL / SUPABASE_SERVICE_KEY missing");
  process.exit(1);
}
const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const me = person();
const TZ = "America/Vancouver";
const day = (s) => (s ? new Date(String(s).length <= 10 ? `${s}T12:00:00` : s).toLocaleDateString("en-US", { timeZone: TZ, month: "short", day: "numeric" }) : "—");
const money = (n, c = "USD") => `${c} ${Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const q = async (p) => { const { data, error } = await p; if (error) throw new Error(error.message); return data || []; };
const like = (s) => `%${String(s).replace(/[,()%*]/g, " ").trim()}%`;
const die = (m, code = 1) => { console.error(m); process.exit(code); };

async function oneVendor(query) {
  const hits = R.findCards(await R.loadCards(sb), query);
  if (!hits.length) die(`No vendor card matches "${query}".`);
  if (hits.length > 1) die(`"${query}" matches ${hits.length} cards: ${hits.map((c) => `${c.name} (${c.id})`).join(", ")} — use the id.`);
  return hits[0];
}

async function notesFor(kind, ref_id) {
  return q(sb.from("relationship_notes").select("note,said_by,created_at").eq("kind", kind).eq("ref_id", String(ref_id)).is("cleared_at", null).order("created_at", { ascending: false }).limit(5));
}
const noteLines = (notes) => notes.map((n) => `  settled ${day(n.created_at)} (${n.said_by || "?"}): ${n.note}`);

async function convLine(kind, id) {
  const conv = await q(sb.from("mail_threads").select("account,subject,whose_turn").eq("relationship_kind", kind).eq("relationship_id", String(id)).eq("status", "open"));
  return `  Mail: ${conv.length ? conv.map((t) => `${t.account}: "${t.subject}" (${t.whose_turn === "us" ? "your turn" : t.whose_turn === "them" ? "their turn" : "nothing open"})`).join("; ") : "no open conversations"}`;
}

async function checkVendor(c) {
  const ids = R.poVendorIds(c.id);
  const first = String(c.name).split(/[ (]/)[0];
  const [pos, inv, threads, log, notes] = await Promise.all([
    q(sb.from("purchase_orders").select("po_number,status,order_date").in("vendor_id", ids).order("created_at", { ascending: false }).limit(6)),
    q(sb.from("receipts").select("invoice_number,amount,currency,due_date,status").in("type", ["invoice", "quote"]).ilike("vendor", like(first)).order("date", { ascending: false }).limit(6)),
    q(sb.from("mail_threads").select("account,subject,whose_turn,status,closed_reason,last_message_at").eq("vendor_id", c.id).order("last_message_at", { ascending: false }).limit(20)),
    q(sb.from("relationship_log").select("action,reason,by_who,created_at").eq("kind", "vendor").eq("ref_id", c.id).order("created_at", { ascending: false }).limit(1)),
    notesFor("vendor", c.id),
  ]);
  const out = [];
  const last = log[0];
  out.push(`${c.name} — Vendor (card ${c.id}) · ${R.isRetired(c) ? `RETIRED${last?.action === "retire" ? ` ${day(last.created_at)}${last.reason ? `: ${last.reason}` : ""}` : ""} — settled, raise nothing about it` : `active · ${c.sourcing || "unclassified"}`}`);
  const openPo = pos.filter((p) => R.OPEN_PO.includes(p.status));
  out.push(`  POs: ${pos.length ? pos.map((p) => `${p.po_number} ${p.status}`).join(", ") : "none"}${openPo.length ? "" : pos.length ? " (none open)" : ""}`);
  const unpaid = inv.filter((r) => r.status === "pending");
  out.push(`  Invoices: ${unpaid.length ? unpaid.map((r) => `${r.invoice_number || "?"} ${money(r.amount, r.currency)} due ${day(r.due_date)} UNPAID`).join("; ") : "nothing unpaid"}${inv.some((r) => r.status === "paid") ? ` · paid: ${inv.filter((r) => r.status === "paid").map((r) => r.invoice_number || money(r.amount, r.currency)).join(", ")}` : ""}`);
  const open = threads.filter((t) => t.status === "open");
  out.push(`  Mail: ${open.length ? open.map((t) => `${t.account}: "${t.subject}" (${t.whose_turn === "us" ? "your turn" : t.whose_turn === "them" ? "their turn" : "nothing open"})`).join("; ") : "no open conversations"}`);
  out.push(...noteLines(notes));
  return out;
}

async function check(query) {
  const cards = R.findCards(await R.loadCards(sb), query);
  const L = like(query);
  const [fin, prospects, retail, events, roster] = await Promise.all([
    q(sb.from("financing_events").select("id,label,counterparty,stage,status,parent_id").or(`counterparty.ilike.${L},label.ilike.${L}`).limit(5)),
    q(sb.from("raise_prospects").select("id,event_id,name,firm,email,eligibility_status,do_not_contact,do_not_contact_until").or(`name.ilike.${L},firm.ilike.${L},email.ilike.${L}`).limit(5)),
    q(sb.from("crm_accounts").select("id,name,stage,email,contact_name,email_opt_out_at,next_action,state,account_type").or(`name.ilike.${L},email.ilike.${L},contact_name.ilike.${L}`).limit(5)),
    q(sb.from("events").select("id,name,status,event_date,end_date,contact_email").or(`name.ilike.${L},contact_email.ilike.${L}`).limit(5)),
    q(sb.from("tenplus").select("tasks").eq("id", 4)),
  ]);
  let doc = {};
  try { doc = JSON.parse(roster[0]?.tasks || "{}"); } catch {  }
  const qn = String(query).toLowerCase();
  const creators = (await q(sb.from("creators").select("id,name,handle,email,stage").or(`name.ilike.${L},handle.ilike.${like(String(query).replace(/^@/, ""))},email.ilike.${L}`).limit(5)))
    .map((c) => ({ id: c.id, name: c.name || `@${c.handle}`, handle: c.handle ? `@${c.handle}` : "", status: c.stage === "dropped" ? "Dropped" : stageLabel(c.stage) }));
  const press = (doc.prLog || []).filter((x) => `${x.outlet} ${x.contact} ${x.email || ""}`.toLowerCase().includes(qn)).slice(0, 5);

  const out = [];
  for (const c of cards.slice(0, 3)) out.push(...await checkVendor(c));
  const prospectOf = new Map(prospects.filter((p) => p.event_id).map((p) => [p.event_id, p]));
  for (const f of fin) {
    const p = prospectOf.get(f.id);
    const lost = f.parent_id && R.investorLost(f);
    const conv = f.parent_id ? await q(sb.from("mail_threads").select("account,subject,whose_turn,status").eq("relationship_kind", "investor").eq("relationship_id", String(f.id)).eq("status", "open")) : [];
    out.push(`${f.counterparty || f.label} — ${f.parent_id ? "Investor" : "Financing round"} · ${STAGES[f.stage]?.label || f.stage || "—"}${lost ? " — settled, raise nothing about it" : ""}${p?.do_not_contact || p?.do_not_contact_until ? ` · do not contact${p.do_not_contact_until ? ` until ${day(p.do_not_contact_until)}` : ""}` : ""}`);
    if (f.parent_id) out.push(`  Mail: ${conv.length ? conv.map((t) => `${t.account}: "${t.subject}" (${t.whose_turn === "us" ? "your turn" : t.whose_turn === "them" ? "their turn" : "nothing open"})`).join("; ") : "no open conversations"}`);
    out.push(...noteLines(await notesFor("investor", f.id)));
  }
  for (const p of prospects.filter((x) => !x.event_id || !fin.some((f) => f.id === x.event_id))) {
    out.push(`${p.name}${p.firm ? ` (${p.firm})` : ""} — Investor prospect · eligibility ${p.eligibility_status || "—"}${p.do_not_contact ? ` · DO NOT CONTACT${p.do_not_contact_until ? ` until ${day(p.do_not_contact_until)}` : ""}` : ""}`);
  }
  for (const a of retail) {
    const conv = await q(sb.from("mail_threads").select("account,subject,whose_turn").eq("relationship_kind", "retailer").eq("relationship_id", String(a.id)).eq("status", "open"));
    out.push(`${a.name} — Retailer · stage ${a.stage || "—"}${R.retailerLost(a) ? " — settled, raise nothing about it" : ""}${a.email_opt_out_at ? " · OPTED OUT of email" : ""}${a.next_action ? ` · next: ${a.next_action}` : ""}`);
    out.push(`  Mail: ${conv.length ? conv.map((t) => `${t.account}: "${t.subject}" (${t.whose_turn === "us" ? "your turn" : t.whose_turn === "them" ? "their turn" : "nothing open"})`).join("; ") : "no open conversations"}`);
    out.push(...noteLines(await notesFor("retailer", a.id)));
    if (a.state) {
      const rule = ruleFor(await q(sb.from("state_rules").select("*").eq("state", String(a.state).toUpperCase())), a.state);
      out.push(stateLine(rule, a.account_type) || `  State rules (${a.state}): none on file`);
    }
  }
  const settledMark = (kind, status) => (status === R.LOST_STATUS[kind] ? " — settled, raise nothing about it" : "");
  for (const e of events) {
    out.push(`${e.name} — Event · ${e.status}${settledMark("event", e.status)} · ${day(e.event_date)}${e.end_date && e.end_date !== e.event_date ? `–${day(e.end_date)}` : ""}${e.contact_email ? ` · organiser ${e.contact_email}` : ""}`);
    out.push(await convLine("event", e.id), ...noteLines(await notesFor("event", e.id)));
  }
  for (const c of creators) { out.push(`${c.name}${c.handle ? ` (${c.handle})` : ""} — Creator · ${c.status || "—"}${settledMark("creator", c.status)}`, await convLine("creator", c.id), ...noteLines(await notesFor("creator", c.id))); }
  for (const p of press) { out.push(`${p.contact || "?"} (${p.outlet || "?"}) — Press contact · ${p.status || "—"}${settledMark("press", p.status)}`, await convLine("press", p.id), ...noteLines(await notesFor("press", p.id))); }
  if (!out.length) out.push(`Nothing in the OS matches "${query}".`);
  console.log(out.join("\n"));
}

async function resolve(query, kind) {
  if (!kind || kind === "vendor") {
    const hits = R.findCards(await R.loadCards(sb), query);
    if (hits.length === 1) return { kind: "vendor", ref_id: hits[0].id, name: hits[0].name };
    if (kind === "vendor") die(hits.length ? `"${query}" matches several cards: ${hits.map((c) => c.id).join(", ")}` : `No vendor card matches "${query}".`);
  }
  const L = like(query);
  const look = {
    investor: async () => (await q(sb.from("financing_events").select("id,counterparty,label").not("parent_id", "is", null).or(`counterparty.ilike.${L},label.ilike.${L}`).limit(3))).map((r) => ({ ref_id: r.id, name: r.counterparty || r.label })),
    retailer: async () => (await q(sb.from("crm_accounts").select("id,name").ilike("name", L).limit(3))).map((r) => ({ ref_id: r.id, name: r.name })),
    event: async () => (await q(sb.from("events").select("id,name").ilike("name", L).limit(3))).map((r) => ({ ref_id: r.id, name: r.name })),
  };
  for (const k of kind ? [kind] : ["investor", "retailer", "event"]) {
    if (!look[k]) die(`Notes on ${k}s take --kind ${k} with an exact id for now.`);
    const hits = await look[k]();
    if (hits.length === 1) return { kind: k, ...hits[0] };
    if (hits.length > 1) die(`"${query}" matches several ${k}s: ${hits.map((h) => h.name).join(", ")}`);
  }
  die(`Nothing in the OS matches "${query}" — say which (--kind vendor|investor|retailer|event).`);
}

try {
  if (cmd === "check") {
    if (!pos[0]) die("usage: relationship.mjs check <name | email | domain>");
    await check(pos.join(" "));
  } else if (cmd === "retire") {
    const c = await oneVendor(pos[0] || "");
    const reason = typeof flag("reason") === "string" ? flag("reason") : "";
    if (flag("dry")) { console.log(R.planLines(await R.previewRetireVendor(sb, c.id)).join("\n")); process.exit(0); }
    if (!reason) die("Say why: --reason \"citric acid now from Quartz house stock\"");
    const r = await R.retireVendor(sb, c.id, { reason, by: me.first, via: "chat" });
    console.log(r.lines.join("\n"));
    process.exit(r.blocked ? 2 : 0);
  } else if (cmd === "pass" && ["creator", "press", "event"].includes(flag("kind"))) {
    const kind = flag("kind"), to = R.LOST_STATUS[kind], qn = pos.join(" ").toLowerCase();
    if (!qn) die(`usage: relationship.mjs pass <name> --kind ${kind}`);
    if (kind === "event") {
      const hits = await q(sb.from("events").select("id,name,status").ilike("name", like(qn)).limit(5));
      if (hits.length !== 1) die(hits.length ? `"${qn}" matches ${hits.map((h) => h.name).join(", ")} — be more exact.` : `No event matches "${qn}".`);
      if (hits[0].status === to) { console.log(`${hits[0].name} is already cancelled.`); process.exit(0); }
      const { error } = await sb.from("events").update({ status: to, budget_mode: "off", budget_forecast: false }).eq("id", hits[0].id);
      if (error) die(error.message);
      console.log(`${hits[0].name}: cancelled on Events (its budget line comes off). Its conversations are closed; the organiser's new email won't reopen them.`);
    } else if (kind === "creator") {
      const hits = await q(sb.from("creators").select("id,name,handle,stage").or(`name.ilike.${like(qn)},handle.ilike.${like(qn.replace(/^@/, ""))},email.ilike.${like(qn)}`).limit(5));
      if (hits.length !== 1) die(hits.length ? `"${qn}" matches ${hits.map((h) => h.name || h.handle).join(", ")} — be more exact.` : `No creator matches "${qn}".`);
      const h = hits[0];
      if (h.stage === "dropped") { console.log("Already Dropped."); process.exit(0); }
      const why = typeof flag("reason") === "string" ? flag("reason") : "Dropped from a chat";
      const { error } = await sb.from("creators").update({ stage: "dropped", stage_why: why, updated_by: me.first }).eq("id", h.id);
      if (error) die(error.message);
      console.log(`${h.name || "@" + h.handle}: Dropped on Creators. Their conversations are closed; their new email won't reopen them.`);
      process.exit(0);
    } else {
      const arr = "prLog";
      for (let i = 0; i < 4; i++) {
        const { data, error } = await sb.from("tenplus").select("tasks,updated_at").eq("id", 4).maybeSingle();
        if (error) die(error.message);
        const doc = JSON.parse(data?.tasks || "{}");
        const list = doc[arr] || [];
        const hits = list.filter((x) => `${x.name || ""} ${x.handle || ""} ${x.contact || ""} ${x.outlet || ""} ${x.email || ""}`.toLowerCase().includes(qn));
        if (hits.length !== 1) die(hits.length ? `"${qn}" matches ${hits.length} — be more exact.` : `No ${R.KINDS[kind].label.toLowerCase()} matches "${qn}".`);
        const h = hits[0];
        if (h.status === to) { console.log(`Already ${to}.`); process.exit(0); }
        const next = { ...doc, [arr]: list.map((x) => (x.id === h.id ? { ...x, status: to } : x)) };
        const { data: rows, error: wErr } = await sb.from("tenplus").update({ tasks: JSON.stringify(next) }).eq("id", 4).eq("updated_at", data.updated_at).select("id");
        if (wErr) die(wErr.message);
        if (rows?.length) { console.log(`${h.name || h.contact || h.outlet}: ${to}. Their conversations are closed; their new email won't reopen them.`); process.exit(0); }
      }
      die("Someone else is saving the roster — try again.");
    }
  } else if (cmd === "pass" && flag("kind") !== "investor" && (flag("kind") === "retailer" || !(await q(sb.from("financing_events").select("id").not("parent_id", "is", null).or(`counterparty.ilike.${like(pos.join(" "))},label.ilike.${like(pos.join(" "))}`).limit(1))).length)) {
    const hits = await q(sb.from("crm_accounts").select("id,name,stage").ilike("name", like(pos.join(" "))).limit(5));
    if (!pos.length || !hits.length) die(`No investor or retail account matches "${pos.join(" ")}".`);
    const exact = hits.filter((h) => h.name.toLowerCase() === pos.join(" ").toLowerCase());
    const pick = exact.length === 1 ? exact : hits;
    if (pick.length > 1) die(`"${pos.join(" ")}" matches ${pick.map((h) => h.name).join(", ")} — be more exact.`);
    const a = pick[0];
    if (a.stage === "passed") { console.log(`${a.name} is already Passed.`); process.exit(0); }
    const reason = typeof flag("reason") === "string" ? flag("reason") : "";
    const { error } = await sb.from("crm_accounts").update({ stage: "passed", updated_at: new Date().toISOString() }).eq("id", a.id);
    if (error) die(error.message);
    if (reason) await R.addNote(sb, { kind: "retailer", ref_id: a.id, name: a.name, note: `Passed: ${reason}`, said_by: me.first });
    const [log] = await q(sb.from("relationship_log").select("cascade").eq("kind", "retailer").eq("ref_id", String(a.id)).order("created_at", { ascending: false }).limit(1));
    console.log(`${a.name}: Passed on Retail › Accounts. Conversations closed: ${log?.cascade?.threads_closed ?? 0}; queued outreach cancelled: ${log?.cascade?.emails_cancelled ?? 0}; their new email won't reopen them.`);
  } else if (cmd === "pass" || cmd === "drop") {
    const L = like(pos.join(" "));
    const hits = await q(sb.from("financing_events").select("id,counterparty,label,stage,parent_id,closed_date,actual_amount,expected_amount").not("parent_id", "is", null).or(`counterparty.ilike.${L},label.ilike.${L}`).limit(5));
    if (!pos.length || !hits.length) die(`No investor in a round matches "${pos.join(" ")}".`);
    if (hits.length > 1) die(`"${pos.join(" ")}" matches ${hits.map((h) => h.counterparty || h.label).join(", ")} — be more exact.`);
    const e = hits[0], to = cmd === "pass" ? "passed" : "dropped";
    if (e.stage === to) { console.log(`${e.counterparty} is already ${STAGES[to].label}.`); process.exit(0); }
    const reason = typeof flag("reason") === "string" ? flag("reason") : "";
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
    const { error } = await sb.from("financing_events").update({ ...stagePatch(e, to, today), ...(reason ? { pass_reason: reason } : {}), updated_at: new Date().toISOString() }).eq("id", e.id);
    if (error) die(error.message);
    const [log] = await q(sb.from("relationship_log").select("cascade").eq("kind", "investor").eq("ref_id", String(e.id)).order("created_at", { ascending: false }).limit(1));
    console.log(`${e.counterparty || e.label}: ${STAGES[to].label} on Finance › Raise.${to === "passed" ? " No contact for 12 months." : ""} Conversations closed: ${log?.cascade?.threads_closed ?? 0}; their new email won't reopen them.`);
  } else if (cmd === "reactivate") {
    const c = await oneVendor(pos[0] || "");
    const as = typeof flag("as") === "string" ? flag("as") : "alternate";
    if (!["primary", "alternate", "prospect"].includes(as)) die("--as primary | alternate | prospect");
    const r = await R.reactivateVendor(sb, c.id, { as, reason: typeof flag("reason") === "string" ? flag("reason") : "", by: me.first });
    console.log(r.lines.join("\n"));
  } else if (cmd === "note") {
    const [who, ...rest] = pos;
    const text = rest.join(" ");
    if (!who || !text) die('usage: relationship.mjs note <name> "what is settled" [--kind vendor|investor|retailer|event]');
    const target = await resolve(who, typeof flag("kind") === "string" ? flag("kind") : null);
    const via = typeof flag("via") === "string" && flag("via").trim() ? flag("via").trim() : null;
    await R.addNote(sb, { ...target, note: text, said_by: via ? `${me.first} · ${via}` : me.first });
    console.log(`Noted on ${target.name} (${R.KINDS[target.kind].label}): ${text}`);
  } else if (cmd === "settled") {
    const days = Number(flag("days")) || 30;
    const rows = await R.settledSince(sb, { days });
    if (rows.length) console.log(`## Settled in the OS (last ${days} days) — never raise these as open\n${rows.map((r) => `- ${day(r.at)} · ${r.text}`).join("\n")}\n`);
  } else {
    die("usage: relationship.mjs check | retire | pass | drop | reactivate | note | settled  (see the top of the file)");
  }
} catch (err) {
  if (cmd === "settled") process.exit(0);
  die(String(err?.message || err));
}
