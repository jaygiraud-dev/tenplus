const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const Anthropic = require("@anthropic-ai/sdk");
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const corsHeaders = require("./_lib/cors");
const { OS_KINDS, WORKER_KINDS } = require("../../src/lib/contentEngine.js");
const { SHOT_SYSTEM, SHOT_SCHEMA, shotPlanHold, shotInput, normalizeShots, shotPlanPatch, REVISE_SYSTEM, REVISE_SCHEMA, reviseHold, reviseInput, proposalPatch } = require("../../src/lib/shotPlan.js");
const { reviewPrompt, uploadFromUrl, ask, deleteFile, geminiKey, geminiModel } = require("../../src/lib/geminiApi.js");
const { geminiFromText } = require("../../src/lib/cutRounds.js");

const MODEL = "claude-sonnet-5-5";
const BUCKET = "content-media";

function editRules() {
  for (const p of [join(__dirname, "content-engine/rules/edit-rules.md"), join(process.cwd(), "content-engine/rules/edit-rules.md"), join(__dirname, "../../content-engine/rules/edit-rules.md")]) {
    try { return readFileSync(p, "utf8"); } catch {  }
  }
  return "";
}

exports.handler = async (event) => {
  const cors = corsHeaders(event.headers?.origin || event.headers?.Origin);
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: cors, body: "" };
  if (event.httpMethod !== "POST") return resp(405, { error: "POST only" }, cors);
  const user = await requireAuth(event);
  if (!user || user.service) return resp(401, { error: "Sign in first" }, cors);

  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Bad JSON" }, cors); }
  if (!body.job_id) return resp(400, { error: "No job" }, cors);
  const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return resp(500, { error: "Not set up yet: this needs the database server key (SUPABASE_SERVICE_KEY) in Netlify. Press ? › Setting up the connections." }, cors);
  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });

  const { data: wjob } = await sb.from("content_jobs").select("*").eq("id", body.job_id).eq("status", "queued").in("kind", WORKER_KINDS).maybeSingle();
  if (wjob) {
    const { CONTENT_WORKER_FIRE_URL: fireUrl, CONTENT_WORKER_TOKEN: token } = process.env;
    if (!fireUrl || !token) {
      await sb.from("content_jobs").update({ note: "Waiting: the editing worker isn't connected yet (CONTENT_WORKER_FIRE_URL)" }).eq("id", wjob.id);
      return resp(202, { queued: true, fired: false }, cors);
    }
    if (wjob.result?.session_url) return resp(200, { queued: true, fired: true, again: true }, cors);
    try {
      const r = await fetch(fireUrl, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "anthropic-beta": "experimental-cc-routine-2026-04-01", "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
        body: JSON.stringify({ text: `content_jobs ${wjob.id}` }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`the worker wouldn't start (${r.status}${j?.error?.message ? ": " + j.error.message : ""})`);
      await sb.from("content_jobs").update({ note: "A Claude session is starting", result: { ...(wjob.result || {}), session_url: j.claude_code_session_url || null, session_id: j.claude_code_session_id || null, fired_at: new Date().toISOString() } }).eq("id", wjob.id);
      return resp(200, { queued: true, fired: true }, cors);
    } catch (e) {
      await sb.from("content_jobs").update({ note: `Waiting: ${String(e.message || e).slice(0, 200)}` }).eq("id", wjob.id);
      return resp(502, { error: String(e.message || e) }, cors);
    }
  }

  const { data: job } = await sb.from("content_jobs").update({ status: "running", started_at: new Date().toISOString(), worker: "os" })
    .eq("id", body.job_id).eq("status", "queued").in("kind", OS_KINDS).select("*").maybeSingle();
  if (!job) return resp(409, { error: "That job isn't waiting to run here" }, cors);
  const finish = (status, note, result = null) => sb.from("content_jobs").update({ status, note: String(note || "").slice(0, 300) || null, result, finished_at: new Date().toISOString() }).eq("id", job.id);

  try {
    const { data: card, error } = await sb.from("content_cards").select("id, title, workspace, reference, plan").eq("id", job.card_id).maybeSingle();
    if (error || !card) throw new Error("Card not found");
    const ask = job.note || "";

    if (job.kind === "shot_plan" && Array.isArray(card.plan?.shots) && card.plan.shots.length) {
      const hold = reviseHold(card);
      if (hold) throw new Error(hold);
      if (!process.env.ANTHROPIC_API_KEY) throw new Error("Claude isn't set up (ANTHROPIC_API_KEY)");
      const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
      const r = await anthropic.messages.create({
        model: MODEL, max_tokens: 4000, system: REVISE_SYSTEM,
        output_config: { effort: "medium", format: { type: "json_schema", schema: REVISE_SCHEMA } },
        messages: [{ role: "user", content: JSON.stringify(reviseInput(card, ask)) }],
      });
      let raw = null;
      try { raw = JSON.parse((r.content || []).filter((b) => b.type === "text").map((b) => b.text).join("")); } catch {  }
      const out = normalizeShots(raw);
      if (!out) throw new Error("Claude's revision came back empty");
      const { data: fresh } = await sb.from("content_cards").select("plan").eq("id", card.id).maybeSingle();
      const plan = proposalPatch({ plan: fresh?.plan ?? card.plan }, out, { ask, note: raw?.note });
      const { error: wErr } = await sb.from("content_cards").update({ plan, updated_at: new Date().toISOString() }).eq("id", card.id);
      if (wErr) throw new Error(wErr.message);
      await finish("done", raw?.note || "Revised");
      return resp(200, { ok: true }, cors);
    }

    if (job.kind === "shot_plan") {
      const hold = shotPlanHold(card);
      if (hold) throw new Error(hold);
      if (!process.env.ANTHROPIC_API_KEY) throw new Error("Claude isn't set up (ANTHROPIC_API_KEY)");
      const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
      const r = await anthropic.messages.create({
        model: MODEL, max_tokens: 4000, system: SHOT_SYSTEM,
        output_config: { effort: "medium", format: { type: "json_schema", schema: SHOT_SCHEMA } },
        messages: [{ role: "user", content: JSON.stringify(shotInput(card)) }],
      });
      let raw = null;
      try { raw = JSON.parse((r.content || []).filter((b) => b.type === "text").map((b) => b.text).join("")); } catch {  }
      const out = normalizeShots(raw);
      if (!out) throw new Error("The shot plan came back empty");
      const { data: fresh } = await sb.from("content_cards").select("plan").eq("id", card.id).maybeSingle();
      const plan = shotPlanPatch({ ...card, plan: fresh?.plan ?? card.plan }, out);
      if (!plan) throw new Error("It got a shot plan meanwhile; nothing written");
      const { error: wErr } = await sb.from("content_cards").update({ plan, updated_at: new Date().toISOString() }).eq("id", card.id);
      if (wErr) throw new Error(wErr.message);
      await finish("done", `${out.shots.length} shots`);
      return resp(200, { ok: true }, cors);
    }

    if (job.kind === "gemini_check") {
      const key = geminiKey(process.env);
      if (!key) throw new Error("Gemini isn't set up (GEMINI_API_KEY)");
      let q = sb.from("content_versions").select("*").eq("card_id", card.id);
      q = job.version_id ? q.eq("id", job.version_id) : q.order("built_at", { ascending: false }).limit(1);
      const { data: rows } = await q;
      const v = (rows || [])[0];
      if (!v) throw new Error("No cut on this card");
      const src = v.storage_path && !v.purged_at ? `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${String(v.storage_path).split("/").map(encodeURIComponent).join("/")}` : /^https?:\/\//.test(v.url || "") ? v.url : null;
      if (!src) throw new Error("The cut isn't in storage any more");
      const file = await uploadFromUrl(src, { key, name: `${(card.title || "cut").slice(0, 40)} ${v.label || ""}.mp4`.trim() });
      const lines = Object.values(card.plan?.script?.lines || {}).filter((x) => typeof x === "string" && x.trim());
      const model = geminiModel(process.env);
      const { text } = await ask([file], reviewPrompt({ context: `${card.title || ""}${lines.length ? `. Her lines: ${lines.join(" / ")}` : ""}`, rules: editRules() }), { key, model });
      await deleteFile(file.name, { key });
      const g = geminiFromText(text, { model, at: new Date().toISOString() });
      const { error: gErr } = await sb.from("content_versions").update({ gemini: g }).eq("id", v.id);
      if (gErr) throw new Error(gErr.message);
      await finish("done", `${v.label || "Cut"}: ready to post ${g.ready === true ? "yes" : g.ready === false ? "no" : "?"}${g.overall != null ? `, ${g.overall}/10` : ""}`, { version_id: v.id });
      return resp(200, { ok: true }, cors);
    }
    throw new Error(`${job.kind} doesn't run here`);
  } catch (e) {
    await finish("failed", e.message || e);
    return resp(502, { error: String(e.message || e) }, cors);
  }
};

function resp(statusCode, body, cors = {}) {
  return { statusCode, headers: { "Content-Type": "application/json", ...cors }, body: JSON.stringify(body) };
}
