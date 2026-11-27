
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const isScheduledTick = require("./_lib/scheduledTick");

exports.handler = async (event) => {
  const user = await requireAuth(event || { headers: {} });
  const tick = !user && isScheduledTick(event);
  if (!user && !tick) return resp(401, { error: "Not signed in" });

  const { SUPABASE_URL, SUPABASE_SERVICE_KEY, SLACK_WEBHOOK_URL, URL: SITE_URL } = process.env;
  const siteUrl = SITE_URL || "https://tenplus-gtm.netlify.app";

  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return resp(500, { error: "Supabase env vars missing" });
  if (!SLACK_WEBHOOK_URL) return resp(200, { skipped: "SLACK_WEBHOOK_URL not configured" });

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
  const todayISO = new Date().toISOString().slice(0, 10);
  const weekOutISO = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const monthAgoISO = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);

  const [invoicesRes, reviewsRes, lowConfRes] = await Promise.all([
    supabase.from("receipts").select("vendor, invoice_number, amount, currency, amount_usd, due_date, status, type")
      .in("type", ["invoice", "quote"]).eq("status", "pending").not("due_date", "is", null)
      .lte("due_date", weekOutISO).order("due_date", { ascending: true }),
    supabase.from("content_pieces").select("short_id, title, review_requested_from, review_requested_by, review_requested_at")
      .not("review_requested_from", "is", null).order("review_requested_at", { ascending: false }).limit(15),
    supabase.from("receipts").select("vendor, amount, currency, date")
      .eq("confidence", "low").gte("date", monthAgoISO).order("date", { ascending: false }).limit(10),
  ]);

  const overdue   = (invoicesRes.data || []).filter((i) => i.due_date < todayISO);
  const dueWeek   = (invoicesRes.data || []).filter((i) => i.due_date >= todayISO && i.due_date <= weekOutISO);
  const reviews   = (reviewsRes.data || []);
  const lowConf   = (lowConfRes.data || []);
  const totalUsd  = (rows) => rows.reduce((s, r) => s + (parseFloat(r.amount_usd) || parseFloat(r.amount) || 0), 0);
  const fmt$      = (n) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  const dollars$  = (r) => r.currency && r.currency !== "USD"
    ? `${r.currency === "CAD" ? "CA$" : r.currency + " "}${r.amount}${r.amount_usd ? ` (≈ ${fmt$(parseFloat(r.amount_usd))})` : ""}`
    : `${fmt$(parseFloat(r.amount) || 0)}`;

  const lines = [];
  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
  lines.push(`*TenPlus Daily Digest · ${today}*`);

  if (overdue.length === 0 && dueWeek.length === 0 && reviews.length === 0 && lowConf.length === 0) {
    lines.push("Inbox clear — nothing needs you today. ✨");
  } else {
    if (overdue.length > 0) {
      lines.push("");
      lines.push(`🔴 *${overdue.length} overdue invoice${overdue.length === 1 ? "" : "s"} · ${fmt$(totalUsd(overdue))} owed*`);
      for (const inv of overdue.slice(0, 5)) {
        const daysOver = Math.round((new Date(todayISO) - new Date(inv.due_date)) / 86400000);
        lines.push(`  • ${inv.vendor || "Vendor"}${inv.invoice_number ? ` #${inv.invoice_number}` : ""} — ${dollars$(inv)} (${daysOver}d overdue)`);
      }
      if (overdue.length > 5) lines.push(`  …and ${overdue.length - 5} more`);
    }

    if (dueWeek.length > 0) {
      lines.push("");
      lines.push(`💰 *${dueWeek.length} invoice${dueWeek.length === 1 ? "" : "s"} due this week · ${fmt$(totalUsd(dueWeek))}*`);
      for (const inv of dueWeek.slice(0, 5)) {
        const daysOut = Math.round((new Date(inv.due_date) - new Date(todayISO)) / 86400000);
        const when = daysOut === 0 ? "today" : `in ${daysOut}d`;
        lines.push(`  • ${inv.vendor || "Vendor"}${inv.invoice_number ? ` #${inv.invoice_number}` : ""} — ${dollars$(inv)} (${when})`);
      }
      if (dueWeek.length > 5) lines.push(`  …and ${dueWeek.length - 5} more`);
    }

    if (reviews.length > 0) {
      lines.push("");
      lines.push(`👁 *${reviews.length} content review${reviews.length === 1 ? "" : "s"} waiting*`);
      for (const p of reviews.slice(0, 5)) {
        const target = p.review_requested_from === "both" ? "Dylan + Hendra" : (p.review_requested_from || "").charAt(0).toUpperCase() + (p.review_requested_from || "").slice(1);
        lines.push(`  • <${siteUrl}/?card=${p.id}|${p.short_id || "card"} · ${p.title}> → ${target}`);
      }
      if (reviews.length > 5) lines.push(`  …and ${reviews.length - 5} more`);
    }

    if (lowConf.length > 0) {
      lines.push("");
      lines.push(`❓ *${lowConf.length} low-confidence receipt${lowConf.length === 1 ? "" : "s"} to verify*`);
      for (const r of lowConf.slice(0, 5)) {
        lines.push(`  • ${r.vendor || "unknown"} — ${dollars$(r)} (${r.date})`);
      }
    }

    lines.push("");
    lines.push(`<${siteUrl}|Open dashboard →>`);
  }

  let slack = { ok: false };
  try {
    const r = await fetch(SLACK_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: lines.join("\n") }),
    });
    slack = { ok: r.ok, status: r.status };
  } catch (err) {
    slack = { ok: false, error: err.message };
  }

  if (tick) return resp(200, { sent: slack.ok });
  return resp(200, {
    sent: slack.ok,
    counts: { overdue: overdue.length, due_week: dueWeek.length, reviews: reviews.length, low_conf: lowConf.length },
  });
};

const resp = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json" },
  body: typeof body === "string" ? body : JSON.stringify(body),
});
