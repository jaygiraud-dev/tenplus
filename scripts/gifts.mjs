#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { STATUS, STATUSES, statusLabel, typeLabel, statusPatch, addressText, peopleFrom, parseCsv, importPlan, reviewState, TYPES, orderMatchPlan, reviewQueue } from "../src/lib/gifts.js";
import { allRows } from "../src/lib/pageRows.js";
import { isSponsorCampaign } from "../src/lib/sponsors.js";

const argv = process.argv.slice(2);
const cmd = argv[0];
const VALUED = new Set(["why", "by", "campaign", "csv"]);
const flags = {}, pos = [];
for (let i = 1; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith("--")) { const k = a.slice(2); flags[k] = VALUED.has(k) ? (argv[++i] ?? "") : true; }
  else pos.push(a);
}
const APPLY = !!flags.apply;
const BY = typeof flags.by === "string" && flags.by ? flags.by : "Claude";
const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) { console.error("SUPABASE_URL / SUPABASE_SERVICE_KEY missing"); process.exit(1); }
const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const die = (m) => { console.error(m); process.exit(1); };
const DRY = APPLY ? "" : " — dry run, add --apply";

async function campaigns() {
  const { data, error } = await sb.from("seeding_campaigns").select("id, name, audience_type, campaign_date, end_date").order("campaign_date");
  if (error) die(error.message);
  return data || [];
}
async function defaultCampaign() {
  const gifts = (await campaigns()).filter((c) => c.audience_type === "gift" && !isSponsorCampaign(c));
  const today = new Date().toISOString().slice(0, 10);
  return (gifts.find((c) => !c.end_date || c.end_date >= today) || gifts[gifts.length - 1] || {}).name || null;
}
async function campaignId(name) {
  if (!name) return null;
  const c = (await campaigns()).find((x) => x.name.toLowerCase() === String(name).toLowerCase());
  if (!c) die(`No campaign called "${name}"`);
  return c.id;
}
const all = async () => {
  const { data, error } = await sb.from("gifts").select("*").order("created_at");
  if (error) die(/does not exist|schema cache/.test(error.message) ? "The gifts table isn't there yet — run supabase/migrations/20261127090000_gifts.sql" : error.message);
  return data || [];
};
function find(rows, q) {
  const s = String(q || "").trim().toLowerCase();
  if (!s) die("Name or email?");
  const exact = rows.filter((g) => String(g.name || "").toLowerCase() === s || String(g.email || "").toLowerCase() === s);
  if (exact.length === 1) return exact[0];
  const near = rows.filter((g) => `${g.name || ""} ${g.email || ""}`.toLowerCase().includes(s));
  if (near.length === 1) return near[0];
  die(near.length ? `"${q}" matches ${near.map((g) => g.name).join(", ")} — be more exact.` : `No gift for "${q}".`);
}
const line = (g, camps = {}) => `${g.name} · ${typeLabel(g.recipient_type)} · ${statusLabel(g.status)} · ${g.pack}${camps[g.campaign_id] ? ` · ${camps[g.campaign_id]}` : ""}${g.shopify_order_name ? ` · ${g.shopify_order_name}` : ""}${g.ship_date ? ` · shipped ${g.ship_date}` : ""}${g.email ? ` · ${g.email}` : ""}${reviewState(g) ? ` · review: ${reviewState(g)}` : ""}`;
const FIELDS = new Set(["name", "recipient_type", "how_we_know_them", "email", "phone", "address1", "address2", "city", "state", "zip", "country", "pack", "gift_note", "review_ask_ok", "shopify_order_name", "ship_date", "delivered_at", "review_asked_at", "review_received_at", "review_url", "cost_product", "cost_shipping", "notes", "added_by", "creator_id", "press_id", "crm_account_id", "event_id"]);
function parsePairs(pairs) {
  const p = {};
  let status = null;
  for (const kv of pairs) {
    const [k, ...v] = kv.split("="); const val = v.join("=");
    if (k === "status") { if (!STATUS[val]) die(`Status is one of: ${STATUSES.map((x) => x.key).join(", ")}`); status = val; continue; }
    if (!FIELDS.has(k)) die(`Can't set ${k}`);
    if (k === "recipient_type" && !TYPES[val]) die(`Type is one of: ${Object.keys(TYPES).join(", ")}`);
    p[k] = val === "" ? null : k === "review_ask_ok" ? /^(y|yes|true|1)$/i.test(val) : /^cost_/.test(k) ? Number(val) : val;
  }
  return { patch: p, status };
}

if (cmd === "list") {
  const [rows, camps] = [await all(), Object.fromEntries((await campaigns()).map((c) => [c.id, c.name]))];
  const cid = flags.campaign ? await campaignId(flags.campaign) : null;
  for (const st of STATUSES) {
    if (pos[0] && st.key !== pos[0]) continue;
    const xs = rows.filter((g) => g.status === st.key && (!cid || g.campaign_id === cid));
    if (!xs.length) continue;
    console.log(`\n${st.label} (${xs.length})`);
    for (const g of xs) console.log("  " + line(g, camps));
  }
} else if (cmd === "show") {
  const g = find(await all(), pos.join(" "));
  console.log(line(g));
  if (addressText(g)) console.log(`  address: ${addressText(g)}${g.country && g.country !== "US" ? ` (${g.country})` : ""}`);
  for (const k of ["how_we_know_them", "phone", "gift_note", "notes", "added_by", "creator_id", "press_id", "crm_account_id", "cost_product", "cost_shipping"]) if (g[k] != null && g[k] !== "") console.log(`  ${k}: ${g[k]}`);
  console.log(`  review ask OK: ${g.review_ask_ok ? "yes" : "no"}`);
  for (const h of g.status_history || []) console.log(`  ${String(h.at).slice(0, 16).replace("T", " ")} ${h.from ? statusLabel(h.from) + " → " : ""}${statusLabel(h.to)} · ${h.by || ""}${h.why ? ` · ${h.why}` : ""}`);
} else if (cmd === "add") {
  const name = pos.filter((p) => !p.includes("=")).join(" ").trim();
  if (!name) die("add <name> [field=value …]");
  const { patch, status } = parsePairs(pos.filter((p) => p.includes("=")));
  const row = { name, ...patch, status: status || "idea", campaign_id: await campaignId(flags.campaign || await defaultCampaign()), added_by: BY, updated_by: BY, status_why: flags.why || null };
  console.log(`Add: ${line(row)}${DRY}`);
  if (APPLY) { const { error } = await sb.from("gifts").insert(row); if (error) die(error.message); console.log("Added."); }
} else if (cmd === "set") {
  const g = find(await all(), pos.filter((p) => !p.includes("=")).join(" "));
  const { patch, status } = parsePairs(pos.filter((p) => p.includes("=")));
  let full = { ...patch, updated_by: BY };
  if (status) {
    let sp;
    try { sp = statusPatch({ ...g, ...patch }, status, { why: typeof flags.why === "string" ? flags.why : "", by: BY }); } catch (e) { die(e.message); }
    if (sp) full = { ...full, ...sp };
  }
  console.log(`${g.name}: ${JSON.stringify(full)}${DRY}`);
  if (APPLY) { const { error } = await sb.from("gifts").update(full).eq("id", g.id); if (error) die(error.message); console.log("Saved."); }
} else if (cmd === "match" && !pos.length) {
  const since = new Date(Date.now() - 120 * 86400000).toISOString();
  const [gifts, or] = await Promise.all([all(), sb.from("shopify_orders").select("id,name,email_hash,created_at,cancelled_at,test,subtotal_price,shipped_at,delivered_at").gte("created_at", since)]);
  if (or.error) die(or.error.message);
  const plan = orderMatchPlan(gifts, or.data || []);
  console.log(`${plan.updates.length} gift${plan.updates.length === 1 ? "" : "s"} to move · ${plan.unlinked.length} free order${plan.unlinked.length === 1 ? "" : "s"} on no gift · ${reviewQueue(gifts).length} waiting for the review list${DRY}`);
  for (const u of plan.updates) console.log(`  ${u.name}: ${JSON.stringify(u.patch)}`);
  for (const o of plan.unlinked) console.log(`  free order ${o.name} (${String(o.created_at).slice(0, 10)}) is on no gift`);
  if (APPLY) for (const u of plan.updates) { const { error } = await sb.from("gifts").update({ ...u.patch, updated_by: BY }).eq("id", u.id); if (error) die(`${u.name}: ${error.message}`); }
} else if (cmd === "match") {
  const order = pos[pos.length - 1];
  const g = find(await all(), pos.slice(0, -1).join(" "));
  const name = /^#?\d+$/.test(order || "") ? `#${String(order).replace(/^#/, "")}` : die("Give the Shopify order number, e.g. 1042");
  const { data: o } = await sb.from("shopify_orders").select("id, name, shipped_at, delivered_at").eq("name", name).maybeSingle();
  const patch = { shopify_order_name: name, shopify_order_id: o?.id ?? null, matched_via: "order_number", updated_by: BY };
  if (STATUS[g.status].rank < STATUS.order_created.rank) { patch.status = "order_created"; patch.status_why = `Matched to Shopify order ${name}`; }
  console.log(`${g.name} → Shopify ${name}${o ? "" : " (not synced from Shopify yet — the number is kept)"}${DRY}`);
  if (APPLY) { const { error } = await sb.from("gifts").update(patch).eq("id", g.id); if (error) die(error.message); console.log("Matched."); }
} else if (cmd === "import") {
  if (!flags.csv) die("import --csv <file>");
  const sheet = parseCsv(readFileSync(flags.csv, "utf8"));
  const cid = await campaignId(flags.campaign || await defaultCampaign());
  const [existing, cr, acc, doc] = await Promise.all([
    all(),
    sb.from("creators").select("id, name, handle, email, phone, address, city, stage"),
    allRows(() => sb.from("crm_accounts").select("id, name, contact_name, email, phone, city, state").order("id")),
    sb.from("tenplus").select("tasks").eq("id", 4).maybeSingle(),
  ]);
  let press = [];
  try { press = JSON.parse(doc.data?.tasks || "{}").prLog || []; } catch { press = []; }
  const people = peopleFrom({ creators: cr.data || [], press, accounts: acc.data || [], gifts: existing });
  const { add, skip } = importPlan(sheet, { existing, people, campaignId: cid });
  console.log(`Sheet: ${sheet.length} rows → ${add.length} to add, ${skip.length} already in or blank${DRY}`);
  for (const g of add) console.log(`  + ${line(g)}${g.linked ? ` · linked to ${g.linked}` : ""}${addressText(g) ? ` · ${addressText(g)}` : ""}${g.notes ? ` · notes: ${g.notes.replace(/\n/g, " / ")}` : ""}`);
  for (const k of skip) console.log(`  = ${k.row.Name || "(blank)"} — ${k.why}`);
  if (APPLY && add.length) {
    const rows = add.map(({ linked, ...g }) => ({ ...g, added_by: g.added_by || BY, updated_by: BY }));
    const { error } = await sb.from("gifts").insert(rows);
    if (error) die(error.message);
    console.log(`Added ${rows.length}.`);
  }
} else {
  console.log(readFileSync(new URL(import.meta.url)).toString().split("\n").filter((l) => l.startsWith("//")).join("\n"));
}
