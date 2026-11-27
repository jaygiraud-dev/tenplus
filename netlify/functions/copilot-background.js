
const requireAuth = require("./_lib/requireAuth");
const { runCopilot, supabaseService } = require("./_lib/copilot-core");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return;
  const user = await requireAuth(event);
  if (!user) return;

  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return; }
  const jobId = String(body.job_id || "");
  if (!UUID.test(jobId)) return;

  let sb;
  try { sb = supabaseService(); } catch (e) { console.error("copilot-background:", e.message); return; }

  const { error: insErr } = await sb.from("copilot_jobs").insert({ id: jobId, user_id: user.id, status: "running" });
  if (insErr) { console.error("copilot-background: job insert failed", insErr.message); return; }

  let status = "error", result = null, error = null;
  try {
    const r = await runCopilot({ messages: body.messages, context: body.context, attachments: body.attachments });
    if (r.status === 200) { status = "done"; result = r.body; }
    else error = [r.body?.error, r.body?.detail].filter(Boolean).join(": ") || `Copilot failed (${r.status})`;
  } catch (e) {
    error = e?.message || String(e);
  }

  await sb.from("copilot_jobs")
    .update({ status, result, error, updated_at: new Date().toISOString() })
    .eq("id", jobId);

  await sb.from("copilot_jobs").delete().lt("created_at", new Date(Date.now() - 7 * 864e5).toISOString());
};
