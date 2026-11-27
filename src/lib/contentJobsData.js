import { jobRow, JOBS } from "./contentEngine.js";
import { authFetch } from "./authFetch.js";

const DAYS = 30;
const missing = (e) => /content_jobs|relation .* does not exist|schema cache/i.test(e?.message || "");

export async function loadJobs(supabase) {
  try {
    const since = new Date(Date.now() - DAYS * 86400000).toISOString();
    const { data, error } = await supabase.from("content_jobs").select("*").gte("created_at", since).order("created_at", { ascending: false }).limit(500);
    return error ? [] : data || [];
  } catch { return []; }
}

export async function startJob(supabase, card, kind, { by = null, versionId = null, note = null } = {}) {
  const row = jobRow(card, kind, { by, versionId, note });
  if (!row) return { error: `${JOBS[kind]?.label || kind} isn't a job the engine runs` };
  const { data, error } = await supabase.from("content_jobs").insert(row).select("*").maybeSingle();
  if (error) {
    if (error.code === "23505") return { error: `${JOBS[kind].label} is already waiting or running` };
    return { error: missing(error) ? "The job queue isn't set up yet (migration 20261119120000)" : error.message };
  }
  if (data) {
    try { await authFetch("/.netlify/functions/content-job-background", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job_id: data.id }) }); }
    catch {  }
  }
  return { job: data };
}

export async function retryJob(job) {
  if (!job || job.status !== "queued" || job.result?.session_url) return;
  try { await authFetch("/.netlify/functions/content-job-background", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job_id: job.id }) }); } catch {  }
}

export async function cancelJob(supabase, job) {
  const { error } = await supabase.from("content_jobs").update({ status: "cancelled", finished_at: new Date().toISOString() }).eq("id", job.id).eq("status", "queued");
  return { error: error?.message || null };
}
