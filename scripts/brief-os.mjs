#!/usr/bin/env node

import { createClient } from "@supabase/supabase-js";
import { createRequire } from "node:module";
import { person } from "./person.mjs";
import { dueForReview } from "../src/lib/stateRules.js";
const ME = person();

const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.log("OS: not read — SUPABASE_URL / SUPABASE_SERVICE_KEY missing in this environment.");
  process.exit(0);
}
const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const DAY = 86400000;
const TZ = "America/Vancouver";
const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const todayMs = new Date(today + "T00:00:00").getTime();
const fmt = (ms) => new Date(ms).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const fmtDay = (s) => (s ? fmt(new Date(String(s).slice(0, 10) + "T00:00:00").getTime()) : "—");
const money = (n, c = "USD") => `${c} ${Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

const q = async (p) => { const { data, error } = await p; if (error) throw new Error(error.message); return data || []; };

const { siteOf, atSite, shortPlace, SITE_KEYS, manualTrackLine } = await import("../src/lib/inbound.js");
const [settings, pos, flags, invoices, ships, gantt, lines, board, synced, cardsRow, profile] = await Promise.all([
  q(sb.from("finance_settings").select("key,txt").in("key", ["production_target_date", "production_mix", "production_date_confirmed", "copacker_vendor_id"])),
  q(sb.from("purchase_orders").select("vendor_id,vendor_name,po_number,status,order_date,created_at")),
  q(sb.from("vendor_flags").select("vendor_id,message,created_at").order("created_at", { ascending: false })),
  q(sb.from("receipts").select("vendor,amount,currency,due_date,invoice_number").in("type", ["invoice", "quote"]).eq("status", "pending").order("due_date", { ascending: true, nullsFirst: false })),
  q(sb.from("shipments").select("vendor_id,carrier,status,eta,eta_source,tracking_number,carrier_status,ship_to,delivered_on").not("status", "in", "(received,cancelled)")),
  q(sb.from("tenplus").select("tasks").eq("id", 2)),
  q(sb.from("transactions").select("status").eq("source", "csv").is("receipt_id", null).in("status", ["imported", "confirmed"])),
  q(sb.from("mail_threads").select("thread_id,counterpart_name,counterpart_email,vendor_id,vendor_name,relationship_kind,relationship_id,subject,whose_turn,last_said,last_message_at,open_asks,status,tasks").eq("account", ME.key).or(`status.eq.open,and(status.eq.done,last_message_at.gte.${new Date(Date.now() - 120 * 86400000).toISOString()})`).order("last_message_at", { ascending: true })).catch(() => []),
  q(sb.from("settings").select("value").eq("key", `mail_crm_synced_at_${ME.key}`)).catch(() => []),
  q(sb.from("tenplus").select("tasks").eq("id", 3)).catch(() => []),
  q(sb.from("company_profile").select("key,value").in("key", SITE_KEYS)).catch(() => []),
]);
const site = siteOf(Object.fromEntries(profile.map((r) => [r.key, r.value])));

const R = await import("../src/lib/relationships.js");
const { isRetired } = R;
let cards = [];
try { cards = JSON.parse(cardsRow[0]?.tasks || "{}").suppliers || []; } catch {  }
const retired = new Set(cards.filter(isRetired).map((c) => c.id));
const live = (vendorId) => !retired.has(vendorId === "packaging" ? "cansupply" : vendorId);
const lost = new Set([
  ...(await q(sb.from("financing_events").select("id").not("parent_id", "is", null).in("stage", R.LOST_STAGES)).catch(() => [])).map((e) => `investor:${e.id}`),
  ...(await q(sb.from("crm_accounts").select("id").eq("stage", "passed")).catch(() => [])).map((a) => `retailer:${a.id}`),
]);
const settled = (r) => retired.has(r.vendor_id) || (!!r.relationship_id && lost.has(`${r.relationship_kind}:${r.relationship_id}`));

const out = [];
const ago = (iso) => { const h = (Date.now() - new Date(iso).getTime()) / 3600000; return h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} d`; };
const S = Object.fromEntries(settings.map((r) => [r.key, r.txt]));

const target = S.production_target_date || null;
if (target) {
  const tMs = new Date(target + "T00:00:00").getTime();
  const { productionDateState, tentativeNote } = await import("../src/lib/productionDate.js");
  const coId = String(S.copacker_vendor_id || "").trim();
  const coName = cards.find((c) => c.id === coId)?.name || coId || null;
  const P = productionDateState(S, coName);
  out.push(`RUN 1: production ${fmtDay(target)}${P.tentative ? ` (${tentativeNote(coName)})` : " (confirmed by " + (P.copacker || "the co-packer") + ")"} — ${Math.round((tMs - todayMs) / DAY)} days left`);
} else out.push("RUN 1: no production date set (Finance settings › production_target_date)");

try {
  const { loadRun1Pulse } = createRequire(import.meta.url)("../netlify/functions/_lib/pulse-data.js");
  const { briefLines } = await import("../src/lib/pulse.js");
  out.push(...briefLines(await loadRun1Pulse(sb)));
} catch (err) {
  out.push(`RUN 1 PULSE: not read — ${err.message}`);
}

const stale = pos.filter((p) => p.status === "sent" && live(p.vendor_id) && todayMs - new Date(p.order_date || p.created_at).getTime() > 5 * DAY);
if (stale.length) out.push(`POs sent > 5 days, not confirmed: ${stale.map((p) => `${p.vendor_name || p.vendor_id} ${p.po_number || ""} (sent ${fmtDay(p.order_date || p.created_at)})`.trim()).join("; ")}`);

const inboundLine = (s) => (s.status === "delivered" && !atSite(s.ship_to, site)
  ? `${s.vendor_id} delivered to ${shortPlace(s.ship_to)} ${fmtDay(s.delivered_on || s.eta)} — to move to ${site?.short || "the production site"}`
  : `${s.vendor_id} ${s.carrier || ""} ${s.carrier_status || s.status}, ETA ${fmtDay(s.eta)}`).replace(/\s+/g, " ");
if (ships.length) out.push(`Inbound: ${ships.map(inboundLine).join("; ")}`);
const manual = ships.map((s) => manualTrackLine(s, fmtDay)).filter(Boolean);
if (manual.length) out.push(`Not tracked live, look up: ${manual.join("; ")}`);

let tasks = [];
try { tasks = JSON.parse(gantt[0]?.tasks || "{}").tasks || []; } catch {  }
const blocked = tasks.filter((t) => t.s === "blocked");
const pastCrit = tasks.filter((t) => t.crit && t.s !== "done" && t.end && t.end < todayMs);
const dueWeek = tasks.filter((t) => t.s !== "done" && t.end && t.end >= todayMs && t.end <= todayMs + 7 * DAY);
if (blocked.length) out.push(`Blocked: ${blocked.map((t) => t.name).join("; ")}`);
if (pastCrit.length) out.push(`Critical, past their date: ${pastCrit.map((t) => `${t.name} (${fmt(t.end)})`).join("; ")}`);
if (dueWeek.length) out.push(`Gantt due this week: ${dueWeek.slice(0, 8).map((t) => `${t.name} (${fmt(t.end)})`).join("; ")}${dueWeek.length > 8 ? ` +${dueWeek.length - 8} more` : ""}`);

try {
  const sup = cards.filter((c) => c.name && !retired.has(c.id));
  const lastMail = {};
  for (const r of board) if (r.vendor_id) lastMail[r.vendor_id] = Math.max(lastMail[r.vendor_id] || 0, new Date(r.last_message_at).getTime());
  const madeAt = (t) => Number(String(t.id).match(/^t_(\d{12,})_/)?.[1]) || t.start || 0;
  const said = (c, t) => [c.name, c.name.split(" (")[0], (c.name.match(/\(([^)]+)\)/) || [])[1]].filter((n) => n && n.length >= 3)
    .some((n) => t.vendor === c.name || new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(t.name));
  const check = [];
  for (const t of tasks) {
    if (t.s === "done" || t.src === "mail") continue;
    const c = sup.find((x) => lastMail[x.id] && said(x, t));
    if (c && lastMail[c.id] > madeAt(t) + DAY) check.push(`${t.name} — ${c.name} emailed ${fmt(lastMail[c.id])}`);
  }
  if (check.length) out.push(`Gantt tasks to check against newer email: ${check.slice(0, 5).join("; ")}${check.length > 5 ? ` +${check.length - 5} more` : ""}`);
} catch {  }

const liveFlags = flags.filter((f) => live(f.vendor_id));
if (liveFlags.length) {
  out.push("Purchasing flags:");
  for (const f of liveFlags.slice(0, 8)) out.push(`  - ${f.vendor_id}: ${String(f.message || "").replace(/\s+/g, " ").slice(0, 140)}`);
}

const overdue = invoices.filter((r) => r.due_date && r.due_date < today);
const soon = invoices.filter((r) => r.due_date && r.due_date >= today && new Date(r.due_date + "T00:00:00").getTime() <= todayMs + 7 * DAY);
const noDate = invoices.filter((r) => !r.due_date);
const inv = (r) => `${r.vendor} ${money(r.amount, r.currency)}${r.due_date ? ` due ${fmtDay(r.due_date)}` : ""}`;
if (overdue.length) out.push(`Invoices OVERDUE: ${overdue.map(inv).join("; ")}`);
if (soon.length) out.push(`Invoices due within 7 days: ${soon.map(inv).join("; ")}`);
if (noDate.length) out.push(`Invoices with no due date: ${noDate.length}`);
const needCat = lines.filter((l) => l.status === "imported").length, needRcpt = lines.filter((l) => l.status === "confirmed").length;
if (needCat || needRcpt) out.push(`Books: ${needCat} bank lines need a category, ${needRcpt} need a receipt (Finance › Books › Expenses › To do)`);

try {
  const rules = await q(sb.from("state_rules").select("state,next_review"));
  const due = dueForReview(rules, today);
  const soonRules = rules.filter((r) => r.next_review >= today && new Date(r.next_review + "T00:00:00").getTime() <= todayMs + 7 * DAY);
  if (due.length) out.push(`State rules to RE-VERIFY (past their review date): ${due.map((r) => `${r.state} (${fmtDay(r.next_review)})`).join(", ")}`);
  if (soonRules.length) out.push(`State rules due for review this week: ${soonRules.map((r) => `${r.state} (${fmtDay(r.next_review)})`).join(", ")}`);
} catch {  }

try {
  const { briefLine } = await import("../src/lib/competitorWatch.js");
  const reps = await q(sb.from("competitor_reports").select("month,created_at").order("created_at", { ascending: false }).limit(1));
  const line = briefLine(reps[0], new Date().toISOString());
  if (line) out.push(line);
} catch {  }

const syncedAt = synced[0]?.value || null;
if (!syncedAt) out.push("MAIL: the board hasn't synced yet — read the inbox with inbox-scout");
else {
  const stale = Date.now() - new Date(syncedAt).getTime() > 30 * 60000;
  const who = (r) => `${r.counterpart_name || r.counterpart_email || "?"}${r.vendor_name ? ` (${r.vendor_name})` : ""}`;
  const open = board.filter((r) => r.status === "open" && !settled(r));
  const us = open.filter((r) => r.whose_turn === "us"), them = open.filter((r) => r.whose_turn === "them");
  out.push(`MAIL — ${ME.first}'s mailbox (board, updated ${ago(syncedAt)} ago${stale ? " — STALE, check with inbox-scout" : ""}): ${us.length} waiting on you, ${them.length} on them`);
  for (const r of us.slice(0, 10)) out.push(`  - YOU · ${who(r)} · ${ago(r.last_message_at)} · ${String(r.last_said || r.subject || "").slice(0, 150)}`);
  if (us.length > 10) out.push(`  … +${us.length - 10} more on Mail › Board`);
  for (const r of them.filter((x) => Date.now() - new Date(x.last_message_at).getTime() > 3 * 86400000).slice(0, 6)) out.push(`  - THEM > 3 d · ${who(r)} · ${ago(r.last_message_at)} · ${String(r.last_said || r.subject || "").slice(0, 120)}`);
  const { taskLines } = await import("../src/lib/mailTasks.js");
  out.push(...taskLines(board.filter((r) => !settled(r))));
}

try {
  const { pendingLines, WINDOW_DAYS } = await import("../src/lib/calls.js");
  const calls = await q(sb.from("call_log").select("meeting_id,title,with_who,meeting_at,proposals,skipped").eq("account", ME.key).gte("meeting_at", new Date(Date.now() - WINDOW_DAYS * DAY).toISOString()));
  out.push(...pendingLines(calls));
} catch (err) {
  out.push(`CALLS: not read — ${err.message}`);
}

console.log(out.join("\n"));
