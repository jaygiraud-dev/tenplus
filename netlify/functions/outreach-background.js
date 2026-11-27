
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const AI = require("./_lib/outreach-ai");
const { gmailFor } = require("./_lib/gmail-account");
const { sweepRetail } = require("./_lib/outreach-sweep");
const O = require("../../src/lib/outreach.js");
const R = require("../../src/lib/raise.js");

const JOB = /^[A-Za-z0-9_-]{8,64}$/;

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return;
  const user = await requireAuth(event);
  if (!user) return;
  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return; }
  const jobId = String(body.job_id || "");
  if (!JOB.test(jobId) || !["generate", "sweep"].includes(body.action)) return;

  const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
  const { error: insErr } = await sb.from("outreach_jobs").insert({ id: jobId, kind: body.action, status: "running", created_by: user.email || user.id });
  if (insErr) { console.error("outreach-background: job insert failed", insErr.message); return; }

  let status = "failed", result = null, error = null;
  try {
    result = body.action === "generate" ? await generate(sb, body, user) : await sweep(sb);
    status = "done";
  } catch (e) {
    error = e?.message || String(e);
  }
  await sb.from("outreach_jobs").update({ status, result, error, finished_at: new Date().toISOString() }).eq("id", jobId);
};

async function generate(sb, body, user) {
  const audience = body.audience === "raise" ? "raise" : "retail";
  let facts;
  if (audience === "raise") {
    const cfg = R.normConfig((await sb.from("raise_config").select("config").eq("id", 1).maybeSingle()).data?.config);
    facts = cfg.approved_facts;
  } else {
    const raw = (await sb.from("settings").select("value").eq("key", "outreach_retail_facts").maybeSingle()).data?.value;
    let list = null;
    try { list = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { list = null; }
    facts = Array.isArray(list) && list.length ? list.map(String) : O.DEFAULT_RETAIL_FACTS;
  }
  const base = body.base_template_id
    ? (await sb.from("outreach_templates").select("*").eq("id", body.base_template_id).maybeSingle()).data
    : null;
  const angles = (Array.isArray(body.angles) ? body.angles : []).map(String).slice(0, 4);
  const variants = await AI.writeVariants({
    audience, base: base?.audience === audience ? base : null, angles, group: body.group ? String(body.group).slice(0, 120) : null,
    count: body.count, facts,
  });
  if (!variants.length) throw new Error("Claude didn't return any usable copy — try again");
  const now = new Date().toISOString();
  const { data, error } = await sb.from("outreach_templates").insert(variants.map((v) => ({
    audience, name: v.name || "New variant", subjects: v.subjects, body_html: v.body_html, status: "draft",
    angle: v.angle || null, based_on: base?.id || null, written_by: "claude", job_id: String(body.job_id), created_at: now, updated_at: now,
  }))).select("id");
  if (error) throw new Error(error.message);
  return { template_ids: (data || []).map((r) => r.id), by: user.email || null };
}

async function sweep(sb) {
  const { data } = await sb.from("outreach_sends").select("mailbox").eq("status", "sent").limit(1000);
  const boxes = [...new Set([O.OUTREACH_MAILBOX, ...(data || []).map((r) => r.mailbox).filter(Boolean)])];
  const tot = { checked: 0, replies: 0, opted_out: 0, stopped: 0 };
  for (const box of boxes) {
    const g = await gmailFor(sb, box);
    const r = await sweepRetail({ sb, gmail: g.gmail, me: g.from, limit: 200, mailbox: box });
    for (const k of Object.keys(tot)) tot[k] += r[k] || 0;
  }
  return tot;
}
