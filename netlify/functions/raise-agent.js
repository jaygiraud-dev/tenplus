
const crypto = require("crypto");
const { google } = require("googleapis");
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const corsHeaders = require("./_lib/cors");
const { b64url, toMime } = require("./_lib/gmail-mime");
const { postToSlack } = require("./_lib/slack-send");
const R = require("../../src/lib/raise.js");
const O = require("../../src/lib/outreach.js");
const AI = require("./_lib/outreach-ai");

const MAX_ADD = 25;
const MAX_PATHS = 50;
const DAY = 86400000;

exports.handler = async (event) => {
  const cors = corsHeaders(event.headers?.origin || event.headers?.Origin);
  if (event.httpMethod === "OPTIONS") return resp(204, "", cors);
  if (event.httpMethod !== "POST")    return resp(405, { error: "Method not allowed" }, cors);

  const user = await requireAuth(event, { allowRaiseKey: true });
  if (!user) return resp(401, { error: "Not signed in" }, cors);

  const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return resp(500, { error: "Not set up yet: this needs the database server key (SUPABASE_SERVICE_KEY) in Netlify. Press ? › Setting up the connections." }, cors);

  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Invalid JSON" }, cors); }
  const handler = ACTIONS[String(body.action || "")];
  if (!handler) return resp(400, { error: `action must be one of: ${Object.keys(ACTIONS).join(", ")}` }, cors);

  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
  const cfg = R.normConfig((await sb.from("raise_config").select("config").eq("id", 1).maybeSingle()).data?.config);
  const now = new Date();
  const ctx = {
    sb, cfg, now, nowIso: now.toISOString(),
    today: localDate(now, cfg.outreach.timezone),
    agent: !!user.raise,
    actor: user.raise ? "agent" : (user.email || user.id || "user"),
    job: String(body.job || (user.raise ? "agent" : "app")).slice(0, 60),
  };
  try {
    const out = await handler(ctx, body);
    return resp(out?.status || 200, out?.status ? { ...out, status: undefined } : out, cors);
  } catch (err) {
    const msg = err?.message || String(err);
    await audit(ctx, { action: `${body.action}_error`, prospect_id: body.prospect_id || null, input: { action: body.action }, output: { error: msg } });
    return resp(500, { error: msg }, cors);
  }
};

const ACTIONS = {
  async context(ctx) {
    const { sb, cfg, nowIso, today } = ctx;
    const { round, investors } = await loadRound(sb, cfg);
    const [prospects, touches, paths, conn] = await Promise.all([
      allRows(() => sb.from("raise_prospects").select("*").order("created_at")),
      allRows(() => sb.from("raise_touches").select("id,prospect_id,warm_path_id,kind,status,subject,created_at,sent_at,released_at,gmail_thread_id").order("created_at")),
      allRows(() => sb.from("raise_warm_paths").select("*").order("created_at")),
      sb.from("raise_connections").select("id", { count: "exact", head: true }),
    ]);
    const byEvent = Object.fromEntries(investors.map((e) => [e.id, e]));
    const linked = new Set(prospects.map((p) => p.event_id).filter(Boolean));
    const list = prospects.map((p) => {
      const ev = byEvent[p.event_id] || null;
      const mine = paths.filter((w) => w.prospect_id === p.id);
      const theirs = touches.filter((t) => t.prospect_id === p.id);
      const last = [...theirs].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] || null;
      return {
        id: p.id, name: p.name, firm: p.firm, archetype: p.archetype, jurisdiction: p.jurisdiction,
        has_email: !!p.email, fit_score: p.fit_score, why_tenplus: p.why_tenplus, thesis_notes: p.thesis_notes || null,
        last_cpg_deal: p.evidence?.cpg_deal_company ? `${p.evidence.cpg_deal_company}${p.evidence.last_cpg_deal_date ? " (" + p.evidence.last_cpg_deal_date + ")" : ""}` : null,
        sourced_by: p.sourced_by, direct_connection: !!p.direct_connection,
        eligibility: p.eligibility_status, in_round: !!ev, step: R.effectiveStep(p), stage: ev?.stage || null,
        pipeline: R.pipelineStage(p, ev), do_not_contact: R.isDoNotContact(p, today),
        due: R.sequenceDue(p, touches, mine, cfg, nowIso), nurture_due: R.nurtureDue(p, touches, cfg, nowIso),
        priority: R.outreachPriority(p, mine, cfg),
        paused: R.pausedByDiscard(p, theirs), replied: R.hasReplied(p, theirs),
        touches: theirs.filter((t) => t.status !== "rejected_by_check").map((t) => ({ kind: t.kind, status: t.status, subject: t.subject, sent_at: t.sent_at })),
        warm_paths: mine.map((w) => ({ id: w.id, connector: w.connector_name, has_email: !!w.connector_email, relationship: w.relationship, strength: w.strength, status: w.status })),
        last_touch: last && { kind: last.kind, status: last.status, created_at: last.created_at, sent_at: last.sent_at },
      };
    }).sort((a, b) => b.priority - a.priority);
    const used = R.firstTouchesInWindow(touches, nowIso, cfg.outreach.cap_window_days);
    return {
      today,
      settings: {
        issuer: cfg.issuer, issuer_confirmed: cfg.issuer_confirmed,
        outreach_enabled: cfg.outreach.enabled,
        outreach: cfg.outreach, scoring: cfg.scoring, blocked_terms: cfg.blocked_terms,
      },
      drafting: { approved_facts: cfg.approved_facts, max_words: cfg.outreach.max_words, deck_link: R.DECK_LINK, ...(await liveTemplates(sb)) },
      sender: R.senderFor(cfg.outreach.gmail_account),
      round: round && { id: round.id, label: round.label, kind: round.kind, target_usd: round.expected_amount, expected_close: round.expected_date },
      cap: { used, cap: cfg.outreach.weekly_first_touch_cap, remaining: cfg.outreach.weekly_first_touch_cap == null ? null : Math.max(0, cfg.outreach.weekly_first_touch_cap - used), window_days: cfg.outreach.cap_window_days },
      rubric: R.RUBRIC,
      linkedin_connections: conn?.count ?? 0,
      prospects: list,
      round_investors_without_profile: investors.filter((e) => !linked.has(e.id)).map((e) => ({ name: e.counterparty, note: e.label, stage: e.stage })),
    };
  },

  async find_email(ctx, body) {
    const { sb } = ctx;
    if (ctx.agent) return { status: 403, error: "Email lookup is Hendra's button, not the agent's" };
    if (!isApprover(ctx)) return { status: 403, error: "Only a Raise approver looks up emails" };
    if (!process.env.APOLLO_API_KEY) return { status: 503, error: "Apollo isn't connected yet — add APOLLO_API_KEY in Netlify" };
    const { data: p } = await sb.from("raise_prospects").select("*").eq("id", String(body.prospect_id || "")).maybeSingle();
    if (!p) return { status: 404, error: "No such prospect" };
    if (R.isCanadian(p.jurisdiction)) return { status: 409, error: "Canadian prospect — CASL: use an email they published themselves" };
    const m = R.apolloMatchBody(p);
    if (m.error) return { status: 400, error: m.error };
    const r = await fetch("https://api.apollo.io/api/v1/people/match", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cache-Control": "no-cache", "X-Api-Key": process.env.APOLLO_API_KEY },
      body: JSON.stringify(m.body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { status: 502, error: `Apollo answered ${r.status}${j?.error ? ": " + j.error : ""}` };
    const found = R.apolloEmailFrom(j);
    const lookup = { source: "apollo", status: found.status, email: found.email, title: found.title, at: ctx.nowIso, by: ctx.actor };
    const patch = { evidence: { ...(p.evidence || {}), email_lookup: lookup } };
    const keep = found.email && !p.email;
    if (keep) patch.email = found.email;
    if (!p.linkedin_url && found.linkedin_url) patch.linkedin_url = found.linkedin_url;
    const { data, error } = await sb.from("raise_prospects").update(patch).eq("id", p.id).select().single();
    if (error) return { status: 500, error: error.message };
    await audit(ctx, { action: "email_lookup", prospect_id: p.id, input: { name: p.name, firm: p.firm }, output: { status: found.status, saved: !!keep } });
    return { prospect: data, found: !!found.email, saved: !!keep, email_status: found.status, email: found.email };
  },

  async add_prospects(ctx, body) {
    const { sb, cfg, today } = ctx;
    const input = Array.isArray(body.prospects) ? body.prospects : [];
    if (!input.length) return { status: 400, error: "prospects[] required" };
    if (input.length > MAX_ADD) return { status: 400, error: `Too many prospects (${input.length}); max ${MAX_ADD} per call` };

    const existing = await allRows(() => sb.from("raise_prospects").select("id,dedupe_key,email").order("created_at"));
    const { investors } = await loadRound(sb, cfg);
    const keys = new Set(existing.map((p) => p.dedupe_key).filter(Boolean));
    const emails = new Set(existing.map((p) => R.normEmail(p.email)).filter(Boolean));
    const roundNames = new Set(investors.map((e) => R.normName(e.counterparty)).filter(Boolean));

    const added = [], skipped = [];
    for (const raw of input) {
      const p = R.normProspectInput(raw);
      const reasons = [];
      if (!p.name) reasons.push("no name");
      if (ctx.agent) {
        reasons.push(...R.hardFilterFailures(raw, today));
        if (p.fit_score == null) reasons.push("not scored on all six criteria");
        if (!p.why_tenplus) reasons.push("no why-TenPlus line");
      }
      const key = R.dedupeKey(p);
      if (keys.has(key)) reasons.push("already in the pipeline (firm + name)");
      if (p.email && emails.has(p.email)) reasons.push("email already in the pipeline");
      if (roundNames.has(R.normName(p.name))) reasons.push("already an investor in the round");
      if (reasons.length) {
        skipped.push({ name: p.name, firm: p.firm, reasons });
        await audit(ctx, { action: "prospect_skipped", input: raw, output: { reasons } });
        continue;
      }
      const row = { ...p, dedupe_key: key, sourced_by: ctx.agent ? "agent" : "manual", step: p.fit_score != null ? "scored" : "sourced" };
      const { data, error } = await sb.from("raise_prospects").insert(row).select("id").single();
      if (error) {
        skipped.push({ name: p.name, firm: p.firm, reasons: [error.message] });
        await audit(ctx, { action: "prospect_skipped", input: raw, output: { reasons: [error.message] } });
        continue;
      }
      keys.add(key); if (p.email) emails.add(p.email);
      added.push({ id: data.id, name: p.name, firm: p.firm, fit_score: p.fit_score, direct_connection: false, warm_paths: 0 });
      await audit(ctx, { action: "prospect_added", prospect_id: data.id, input: raw, output: { fit_score: p.fit_score, fit_breakdown: p.fit_breakdown, why_tenplus: p.why_tenplus } });
    }
    if (added.length) {
      const m = await findWarmPaths(ctx, added.map((a) => a.id));
      for (const a of added) { a.direct_connection = m.direct.includes(a.id); a.warm_paths = m.paths.filter((w) => w.prospect_id === a.id).length; }
    }
    return { added, skipped };
  },

  async match_warm_paths(ctx, body) {
    const ids = Array.isArray(body.prospect_ids) && body.prospect_ids.length ? body.prospect_ids : null;
    const m = await findWarmPaths(ctx, ids);
    return { ok: true, connections: m.connections, paths_added: m.paths.length, direct_connections: m.direct.length };
  },

  async report(ctx, body) {
    const title = String(body.title || "").slice(0, 200);
    const text = String(body.text || "").slice(0, 12000);
    const out = await postToSlack("raise", { title, text });
    await audit(ctx, { action: "report", input: { title, chars: text.length }, output: out.body });
    const { status: slack_status, ...said } = out.body;
    return { ...said, ...(slack_status != null ? { slack_status } : {}), status: out.status === 200 ? undefined : out.status };
  },

  async score(ctx, body) {
    const { sb } = ctx;
    const p = await loadProspect(sb, body.prospect_id);
    if (!p) return { status: 404, error: "No such prospect" };
    const fit_breakdown = R.normBreakdown(body.fit_breakdown);
    const fit_score = R.fitScore(fit_breakdown, p.score_overrides);
    const patch = { fit_breakdown, fit_score };
    if (body.why_tenplus) patch.why_tenplus = String(body.why_tenplus).trim().split("\n")[0].slice(0, 280);
    if (p.step === "sourced" && fit_score != null) patch.step = "scored";
    const { error } = await sb.from("raise_prospects").update(patch).eq("id", p.id);
    if (error) throw new Error(error.message);
    await audit(ctx, { action: "score", prospect_id: p.id, input: { fit_breakdown: body.fit_breakdown, why_tenplus: body.why_tenplus }, output: { before: p.fit_score, after: fit_score } });
    return { ok: true, fit_score };
  },

  async add_warm_paths(ctx, body) {
    const { sb } = ctx;
    const input = Array.isArray(body.paths) ? body.paths : [];
    if (!input.length) return { status: 400, error: "paths[] required" };
    if (input.length > MAX_PATHS) return { status: 400, error: `Too many paths (${input.length}); max ${MAX_PATHS} per call` };
    const ids = new Set((await allRows(() => sb.from("raise_prospects").select("id").order("created_at"))).map((p) => p.id));
    const added = [], skipped = [];
    for (const raw of input) {
      const reasons = [];
      const email = R.normEmail(raw.connector_email);
      const strength = Math.round(Number(raw.strength));
      if (!ids.has(raw.prospect_id)) reasons.push("no such prospect");
      if (!String(raw.connector_name || "").trim()) reasons.push("no connector name");
      if (!(strength >= 1 && strength <= 5)) reasons.push("strength must be 1–5");
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) reasons.push("malformed connector email");
      if (reasons.length) { skipped.push({ connector: raw.connector_name, reasons }); continue; }
      const row = {
        prospect_id: raw.prospect_id, connector_name: String(raw.connector_name).trim().slice(0, 200), connector_email: email || null,
        relationship: String(raw.relationship || "").trim().slice(0, 200) || null, strength,
        source: String(raw.source || (ctx.agent ? "agent" : "manual")).slice(0, 40),
      };
      const { data, error } = await sb.from("raise_warm_paths").insert(row).select("id").single();
      if (error) { skipped.push({ connector: row.connector_name, reasons: [/duplicate|unique/i.test(error.message) ? "already listed" : error.message] }); continue; }
      added.push({ id: data.id, prospect_id: row.prospect_id, connector: row.connector_name, strength });
      await audit(ctx, { action: "warm_path_added", prospect_id: row.prospect_id, input: raw, output: { id: data.id } });
    }
    return { added, skipped };
  },

  async draft(ctx, body) {
    const input = draftInput(body);
    if (ctx.agent && input.kind === "rapport") return { status: 403, error: "Rapport emails are Hendra's to draft, from Outreach › Send" };
    if (input.template_id) {
      const t = (await ctx.sb.from("outreach_templates").select("id,audience,status,series_step").eq("id", input.template_id).maybeSingle()).data;
      if (!t || t.audience !== "raise") return { status: 400, error: "No investor template with that id" };
      if (t.status === "retired" || (ctx.agent && t.status !== "active")) return { status: 400, error: `That template is ${t.status} — only a live template is sent` };
      if ((input.kind === "rapport") !== (t.series_step != null)) return { status: 400, error: t.series_step != null ? "A rapport series template goes out as a rapport email" : "Only a rapport series template goes out as a rapport email" };
      input.series_step = t.series_step;
    } else if (input.kind === "rapport") return { status: 400, error: "A rapport email comes from a rapport series template" };
    if (body.auto_series) {
      if (!isApprover(ctx) || input.kind !== "rapport" || input.series_step !== 1) return { status: 403, error: "Only Hendra starts a Rapport series, from its email 1" };
      input.send_at = O.firstSendAt(ctx.now);
    } else if (ctx.series && body.send_at && Number.isFinite(Date.parse(body.send_at))) input.send_at = new Date(body.send_at).toISOString();
    const p = await loadProspect(ctx.sb, body.prospect_id);
    const g = await gate(ctx, p, input);
    if (g.verdict.refusals.length) return refused(ctx, p, input, g.verdict);
    if (g.verdict.blocked.length) {
      const { data: t, error } = await ctx.sb.from("raise_touches").insert({
        prospect_id: p.id, warm_path_id: input.warm_path_id, kind: input.kind, to_email: g.to, subject: input.subject, body: input.body,
        status: "rejected_by_check", check_result: g.verdict, created_by: ctx.actor, ...templateCols(input, input.html),
      }).select("id").single();
      if (error) throw new Error(error.message);
      await flag(ctx, { prospect_id: p.id, touch_id: t.id, code: "blocked_claim", message: `Draft to ${p.name} held for review: ${holdWords(g.verdict.blocked)}`, detail: { blocked: g.verdict.blocked } });
      await audit(ctx, { action: "draft_rejected", prospect_id: p.id, input, output: g.verdict });
      return { ok: false, rejected: true, touch_id: t.id, blocked: g.verdict.blocked };
    }
    const out = await toGmail(ctx, p, g, input);
    if (out.ok && input.send_at) {
      const { error } = await ctx.sb.from("raise_touches").update({ send_at: input.send_at }).eq("id", out.touch_id);
      if (error) return { ...out, ok: false, error: `Drafted, but not scheduled: ${error.message}` };
      out.send_at = input.send_at;
    }
    return out;
  },

  async recheck(ctx, body) {
    if (!isApprover(ctx)) return { status: 403, error: "Only Hendra rechecks a held draft" };
    const { sb } = ctx;
    const held = (await sb.from("raise_touches").select("*").eq("id", body.touch_id || "").maybeSingle()).data;
    if (!held || held.status !== "rejected_by_check") return { status: 404, error: "No held draft with that id" };
    const p = await loadProspect(sb, held.prospect_id);
    const input = { ...draftInput({ kind: held.kind, warm_path_id: held.warm_path_id, subject: body.subject ?? held.subject, body: body.body ?? held.body, template_id: held.template_id, subject_key: held.subject_key }), series_step: held.series_step ?? null };
    const g = await gate(ctx, p, input);
    if (g.verdict.refusals.length) {
      await audit(ctx, { action: "recheck_refused", prospect_id: p?.id || null, input: { touch_id: held.id, ...input }, output: g.verdict });
      return { ok: false, refused: g.verdict.refusals, blocked: g.verdict.blocked };
    }
    if (g.verdict.blocked.length) {
      await sb.from("raise_touches").update({ subject: input.subject, body: input.body, check_result: g.verdict }).eq("id", held.id);
      await audit(ctx, { action: "recheck_held", prospect_id: p.id, input: { touch_id: held.id, ...input }, output: g.verdict });
      return { ok: false, rejected: true, touch_id: held.id, blocked: g.verdict.blocked };
    }
    const out = await toGmail(ctx, p, g, input);
    if (out.ok) {
      await sb.from("raise_touches").update({ check_result: { ...(held.check_result || {}), superseded_by: out.touch_id } }).eq("id", held.id);
      await sb.from("raise_flags").update({ dismissed_at: ctx.nowIso, dismissed_by: ctx.actor }).eq("touch_id", held.id);
    }
    return out;
  },

  async release(ctx, body) {
    if (!isApprover(ctx)) return { status: 403, error: "Only Hendra decides after a deleted draft" };
    const { sb, nowIso, actor } = ctx;
    const t = (await sb.from("raise_touches").select("*").eq("id", body.touch_id || "").maybeSingle()).data;
    if (!t || t.status !== "discarded") return { status: 404, error: "No deleted draft with that id" };
    const decision = body.decision === "skip" ? "skip" : body.decision === "redraft" ? "redraft" : null;
    if (!decision) return { status: 400, error: "decision must be redraft or skip" };
    if (decision === "redraft") {
      await sb.from("raise_touches").update({ released_at: nowIso, released_by: actor }).eq("prospect_id", t.prospect_id).eq("status", "discarded");
    } else {
      await sb.from("raise_prospects").update({ do_not_contact: true, dnc_reason: "Hendra deleted the draft and chose Skip" }).eq("id", t.prospect_id);
    }
    await sb.from("raise_flags").update({ dismissed_at: nowIso, dismissed_by: actor }).eq("prospect_id", t.prospect_id).eq("code", "draft_deleted");
    await audit(ctx, { action: `draft_${decision}`, prospect_id: t.prospect_id, input: { touch_id: t.id }, output: { decision } });
    return { ok: true, decision };
  },

  async sync(ctx) {
    const { sb, cfg, nowIso, today } = ctx;
    const g = await gmailFor(sb, cfg.outreach.gmail_account);
    const [touches, prospects, paths] = await Promise.all([
      allRows(() => sb.from("raise_touches").select("*").order("created_at")),
      allRows(() => sb.from("raise_prospects").select("*").order("created_at")),
      allRows(() => sb.from("raise_warm_paths").select("*").order("created_at")),
    ]);
    const byId = Object.fromEntries(prospects.map((p) => [p.id, p]));
    const out = { waiting: 0, sent: [], discarded: [], replies: [], connector_replies: [], nurture: [] };

    const deadline = Date.now() + syncBudgetMs();
    const inTime = () => { if (Date.now() < deadline) return true; out.more = true; return false; };

    const markSent = async (t, p, sent, { leftover = false, via = "draft" } = {}) => {
      const sent_at = new Date(Number(sent.internalDate)).toISOString();
      const patch = { status: "sent", sent_at, gmail_message_id: sent.id, ...(via === "recipient" && sent.threadId ? { gmail_thread_id: sent.threadId } : {}) };
      await sb.from("raise_touches").update(patch).eq("id", t.id);
      Object.assign(t, patch);
      const step = R.stepAfterSend(p, t.kind);
      if (step) { await sb.from("raise_prospects").update({ step }).eq("id", p.id); p.step = step; }
      let stage = null;
      if ((t.kind === "first_touch" || t.kind === "rapport") && p.event_id) {
        const ev = (await sb.from("financing_events").select("*").eq("id", p.event_id).maybeSingle()).data;
        const patchEv = R.agentStagePatch(ev, "contacted", today);
        if (patchEv) { await sb.from("financing_events").update(patchEv).eq("id", ev.id); stage = "contacted"; }
      }
      if (t.kind === "intro_request" && t.warm_path_id) {
        await sb.from("raise_warm_paths").update({ status: "asked", updated_at: nowIso }).eq("id", t.warm_path_id).eq("status", "candidate");
      }
      if (t.send_at && t.kind === "rapport" && Number(t.series_step) < O.SERIES.steps) {
        const r = await seriesDraftWith(ctx, { prospect_id: p.id, step: Number(t.series_step) + 1, send_at: O.nextSendAt(t.send_at) }).catch((e) => ({ ok: false, error: e?.message || String(e) }));
        if (!r?.ok) await flag(ctx, { prospect_id: p.id, touch_id: t.id, code: "series_stopped", message: `Rapport email ${Number(t.series_step) + 1} to ${p.name} wasn't drafted: ${r?.error || (r?.refused || []).map((x) => x.message).join("; ") || "held for review"}` });
      }
      if (leftover) await flag(ctx, { prospect_id: p.id, touch_id: t.id, code: "draft_leftover", message: `${p.name} was emailed from Gmail on ${sent_at.slice(0, 10)}, not from this draft. Delete the draft in Gmail so it isn't sent twice.` });
      out.sent.push({ name: p.name, kind: t.kind, sent_at, step, stage, via });
      await audit(ctx, { action: "sent_detected", prospect_id: p.id, input: { touch_id: t.id }, output: { sent_at, step, stage, via, leftover } });
    };
    const sentToThem = (t, p) => {
      const to = String(t.to_email || p.email || "").trim();
      return to ? findSentTo(g.gmail, to, Date.parse(t.created_at) - 5 * 60000) : null;
    };

    await pool(touches.filter((x) => x.status === "drafted" && x.gmail_draft_id), SYNC_CONCURRENCY, async (t) => {
      if (!inTime()) return;
      const p = byId[t.prospect_id];
      if (!p) return;
      const label = R.TOUCH_KINDS[t.kind]?.label.toLowerCase() || "draft";
      if (await draftExists(g.gmail, t.gmail_draft_id)) {
        const other = await sentToThem(t, p);
        if (other) return markSent(t, p, other, { leftover: true, via: "recipient" });
        out.waiting++; return;
      }
      const inThread = R.sentMessageFor(t, t.gmail_thread_id ? await threadMessages(g.gmail, t.gmail_thread_id) : []);
      const sent = inThread || await sentToThem(t, p);
      if (sent) return markSent(t, p, sent, { via: inThread ? "draft" : "recipient" });
      await sb.from("raise_touches").update({ status: "discarded" }).eq("id", t.id);
      t.status = "discarded";
      await flag(ctx, { prospect_id: p.id, touch_id: t.id, code: "draft_deleted", message: `You deleted the ${label} to ${p.name} without sending it. Skip them, or redraft?` });
      out.discarded.push({ name: p.name, kind: t.kind });
      await audit(ctx, { action: "draft_discarded", prospect_id: p.id, input: { touch_id: t.id }, output: { kind: t.kind } });
    });

    await pool(touches.filter((x) => x.status === "discarded" && !x.released_at && R.TOUCH_KINDS[x.kind]?.cold && Date.parse(x.created_at) > Date.now() - 45 * 86400000), SYNC_CONCURRENCY, async (t) => {
      if (!inTime()) return;
      const p = byId[t.prospect_id];
      if (!p) return;
      const sent = await sentToThem(t, p);
      if (!sent) return;
      await markSent(t, p, sent, { via: "recipient" });
      await sb.from("raise_flags").update({ dismissed_at: nowIso, dismissed_by: "sync" }).eq("prospect_id", p.id).eq("code", "draft_deleted").is("dismissed_at", null);
    });

    const me = String(g.from || "").toLowerCase();
    await pool(prospects, SYNC_CONCURRENCY, async (p) => {
      const mine = touches.filter((t) => t.prospect_id === p.id);
      const sentCold = mine.filter((t) => ["sent", "replied"].includes(t.status) && t.sent_at && R.TOUCH_KINDS[t.kind]?.cold);
      if (!sentCold.length || !inTime()) return;
      const toInvestor = sentCold.filter((t) => t.kind !== "intro_request");
      if (p.email && toInvestor.length && !R.hasReplied(p, mine)) {
        const since = Math.min(...toInvestor.map((t) => Date.parse(t.sent_at)));
        const reply = await findReply(g.gmail, { from: [p.email], since, me });
        if (reply) {
          const ok = await recordReply(ctx, { p, reply, warm_path_id: null, me });
          if (ok) {
            const answered = [...toInvestor].filter((t) => t.status === "sent").sort((a, b) => Date.parse(b.sent_at) - Date.parse(a.sent_at))[0];
            if (answered) {
              await sb.from("raise_touches").update({ status: "replied" }).eq("id", answered.id);
              const label = await labelReply(g.gmail, reply, answered);
              if (Object.keys(label).length) await sb.from("raise_touches").update(label).eq("id", answered.id);
            }
            await sb.from("raise_prospects").update({ step: "replied" }).eq("id", p.id);
            await flag(ctx, { prospect_id: p.id, code: "replied", message: `${p.name} wrote back${reply.headers.subject ? ` ("${reply.headers.subject.slice(0, 120)}")` : ""}. The sequence has stopped — you have the thread.` });
            out.replies.push({ name: p.name, subject: reply.headers.subject || "" });
          }
        }
      }
      for (const t of sentCold.filter((x) => x.kind === "intro_request" && x.warm_path_id)) {
        const w = paths.find((x) => x.id === t.warm_path_id);
        if (!w?.connector_email || mine.some((x) => x.status === "received" && x.warm_path_id === w.id)) continue;
        const reply = await findReply(g.gmail, { from: [w.connector_email], since: Date.parse(t.sent_at), me });
        if (reply && await recordReply(ctx, { p, reply, warm_path_id: w.id, me })) {
          await flag(ctx, { prospect_id: p.id, code: "connector_replied", message: `${w.connector_name} answered your intro request for ${p.name}. Mark the warm path intro made or declined.` });
          out.connector_replies.push({ name: p.name, connector: w.connector_name });
        }
      }
    });

    for (const p of prospects) {
      if (!R.nurtureDue(p, touches, cfg, nowIso) || R.hasReplied(p, touches.filter((t) => t.prospect_id === p.id))) continue;
      await sb.from("raise_prospects").update({ step: "nurture" }).eq("id", p.id);
      out.nurture.push(p.name);
      await audit(ctx, { action: "nurture", prospect_id: p.id, input: null, output: { step: "nurture" } });
    }
    await audit(ctx, { action: "sync", input: null, output: { waiting: out.waiting, sent: out.sent.length, discarded: out.discarded.length, replies: out.replies.length, nurture: out.nurture.length, more: !!out.more } });
    return { ok: true, ...out, more: !!out.more };
  },

  async style(ctx) {
    const { sb, cfg } = ctx;
    let q = cfg.outreach.style_query;
    if (!q) {
      const { investors } = await loadRound(sb, cfg);
      const ids = new Set(investors.map((e) => e.id));
      const emails = (await allRows(() => sb.from("raise_prospects").select("email,event_id").order("created_at")))
        .filter((p) => p.email && ids.has(p.event_id)).map((p) => p.email).slice(0, 20);
      if (!emails.length) return { ok: true, examples: [] };
      q = `in:sent {${emails.map((e) => `to:${e}`).join(" ")}}`;
    }
    const g = await gmailFor(sb, cfg.outreach.gmail_account);
    const { data } = await g.gmail.users.messages.list({ userId: "me", q, maxResults: 10 });
    const examples = [];
    for (const m of data?.messages || []) {
      if (examples.length >= 5) break;
      const { data: full } = await g.gmail.users.messages.get({ userId: "me", id: m.id, format: "full" });
      const meta = R.normGmailMessage(full);
      const text = R.styleExample(plainText(full.payload));
      if (text.length >= 40) examples.push({ subject: meta.headers.subject || "", date: new Date(meta.internalDate).toISOString().slice(0, 10), text });
    }
    return { ok: true, examples };
  },

  async flag(ctx, body) {
    const message = String(body.message || "").trim().slice(0, 1000);
    if (!message) return { status: 400, error: "message required" };
    let prospect_id = null;
    if (body.prospect_id) {
      const p = await loadProspect(ctx.sb, body.prospect_id);
      if (!p) return { status: 404, error: "No such prospect" };
      prospect_id = p.id;
    }
    const id = await flag(ctx, { prospect_id, code: String(body.code || "note").slice(0, 40), message, detail: body.detail ?? null });
    await audit(ctx, { action: "flag", prospect_id, input: { code: body.code, message }, output: { flag_id: id } });
    return { ok: true, flag_id: id };
  },

  async move_stage(ctx, body) {
    const { sb, today } = ctx;
    const to = String(body.to || "");
    const p = await loadProspect(sb, body.prospect_id);
    if (!p) return { status: 404, error: "No such prospect" };
    const event = p.event_id ? (await sb.from("financing_events").select("*").eq("id", p.event_id).maybeSingle()).data : null;
    const patch = R.agentStagePatch(event, to, today);
    if (!patch) {
      const why = !event ? `${p.name} isn't an investor in the round` : `the agent can't move ${p.name} from ${event.stage} to ${to}`;
      await audit(ctx, { action: "stage_refused", prospect_id: p.id, input: { to, reason: body.reason }, output: { error: why } });
      return { ok: false, error: why };
    }
    if (to === "passed") patch.pass_reason = String(body.reason || event.pass_reason || "").slice(0, 500) || null;
    const { error } = await sb.from("financing_events").update(patch).eq("id", event.id);
    if (error) throw new Error(error.message);
    if (to === "passed") {
      await sb.from("raise_prospects").update({ do_not_contact_until: R.passDncUntil(today), dnc_reason: patch.pass_reason || "passed" }).eq("id", p.id);
      const waiting = (await rows(sb.from("raise_touches").select("id,status").eq("prospect_id", p.id))).filter((t) => t.status === "drafted");
      if (waiting.length) await flag(ctx, { prospect_id: p.id, code: "stale_draft", message: `${p.name} passed — delete the unsent draft${waiting.length > 1 ? "s" : ""} to them in Gmail` });
    }
    await audit(ctx, { action: "move_stage", prospect_id: p.id, input: { to, reason: body.reason }, output: { from: event.stage, patch } });
    return { ok: true, from: event.stage, to };
  },
};

const SYNC_CONCURRENCY = 5;
const syncBudgetMs = () => Number(process.env.RAISE_SYNC_BUDGET_MS) || 7000;
async function pool(items, n, fn) {
  let i = 0;
  const run = async () => { while (i < items.length) { const item = items[i++]; await fn(item); } };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, run));
}

async function rows(q) {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data || [];
}

async function allRows(make, page = 1000) {
  const out = [];
  for (let from = 0; ; from += page) {
    const { data, error } = await make().range(from, from + page - 1);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < page) return out;
  }
}

async function findWarmPaths(ctx, ids) {
  const { sb } = ctx;
  const all = await allRows(() => sb.from("raise_prospects").select("id,name,firm,direct_connection").order("created_at"));
  const prospects = ids ? all.filter((p) => ids.includes(p.id)) : all;
  if (!prospects.length) return { connections: 0, paths: [], direct: [] };
  const firmKeys = [...new Set(prospects.map((p) => R.normFirm(p.firm)).filter((k) => k.length >= 3))];
  const nameKeys = [...new Set(prospects.map((p) => R.normName(p.name)).filter(Boolean))];
  const conns = new Map();
  for (const [col, keys] of [["firm_key", firmKeys], ["name_key", nameKeys]]) {
    for (let i = 0; i < keys.length; i += 100) {
      for (const c of await rows(sb.from("raise_connections").select("*").in(col, keys.slice(i, i + 100)))) conns.set(c.id, c);
    }
  }
  const existing = await allRows(() => sb.from("raise_warm_paths").select("prospect_id,connector_name,connector_email").order("created_at"));
  const m = R.matchWarmPaths(prospects, [...conns.values()], existing);
  const inserted = [];
  for (const w of m.paths) {
    const { data, error } = await sb.from("raise_warm_paths").insert(w).select("id").single();
    if (!error) inserted.push({ ...w, id: data.id });
  }
  for (const id of m.direct) await sb.from("raise_prospects").update({ direct_connection: true }).eq("id", id);
  if (inserted.length || m.direct.length) {
    await audit(ctx, { action: "warm_paths_found", input: { prospects: prospects.length, connections_matched: conns.size },
      output: { paths: inserted.map((w) => ({ prospect_id: w.prospect_id, connector: w.connector_name })), direct: m.direct } });
  }
  return { connections: conns.size, paths: inserted, direct: m.direct };
}

async function loadProspect(sb, id) {
  if (!id) return null;
  return (await sb.from("raise_prospects").select("*").eq("id", id).maybeSingle()).data || null;
}

async function loadRound(sb, cfg) {
  if (!cfg.round_event_id) return { round: null, investors: [] };
  const round = (await sb.from("financing_events").select("*").eq("id", cfg.round_event_id).maybeSingle()).data || null;
  const investors = round ? await rows(sb.from("financing_events").select("*").eq("parent_id", round.id)) : [];
  return { round, investors };
}

async function flag(ctx, { prospect_id = null, touch_id = null, code, message, detail = null }) {
  const open = await rows(ctx.sb.from("raise_flags").select("id,prospect_id,code,dismissed_at").eq("code", code));
  const dup = open.find((f) => !f.dismissed_at && (f.prospect_id || null) === prospect_id && !touch_id);
  if (dup) return dup.id;
  const { data, error } = await ctx.sb.from("raise_flags").insert({ prospect_id, touch_id, code, message, detail }).select("id").single();
  if (error) throw new Error(error.message);
  return data.id;
}

async function audit(ctx, { action, prospect_id = null, input = null, output = null }) {
  const { error } = await ctx.sb.from("raise_audit").insert({ job: ctx.job, actor: ctx.actor, prospect_id, action, input, output });
  if (error) console.error("raise_audit insert failed:", error.message);
}

const isApprover = (ctx) => !ctx.agent && (ctx.cfg.eligibility.approvers.length === 0 || ctx.cfg.eligibility.approvers.includes(String(ctx.actor).toLowerCase()));

const templateCols = (input, html) => (input.template_id || html
  ? { template_id: input.template_id || null, subject_key: input.subject_key || null, body_html: html || null, series_step: input.series_step ?? null }
  : {});

async function seriesDraftWith(ctx, { prospect_id, step, send_at }) {
  const { data: tpls, error } = await ctx.sb.from("outreach_templates").select("*").eq("audience", "raise");
  if (error) throw new Error(error.message);
  const tpl = O.seriesTemplates(tpls || [], "raise").steps[step - 1];
  if (!tpl) return { ok: false, error: `No Rapport email ${step} — add one on Templates (Sent as · Rapport series email ${step})` };
  const p = await loadProspect(ctx.sb, prospect_id);
  if (!p) return { ok: false, error: "No such prospect" };
  const used = await rows(ctx.sb.from("raise_touches").select("subject_key").eq("template_id", tpl.id).in("status", ["drafting", "drafted", "sent", "replied"]));
  const counts = {};
  for (const u of used) if (u.subject_key) counts[u.subject_key] = (counts[u.subject_key] || 0) + 1;
  const e = O.renderEmail(tpl, O.nextSubjectKey(tpl, counts), O.raiseVars(p), "raise");
  const sctx = { ...ctx, agent: false, series: true, actor: "series", job: "series" };
  return ACTIONS.draft(sctx, { prospect_id, kind: "rapport", subject: e.subject, html: e.html, template_id: tpl.id, subject_key: e.subject_key, send_at });
}

exports.seriesDraft = async (sb, args) => {
  const cfg = R.normConfig((await sb.from("raise_config").select("config").eq("id", 1).maybeSingle()).data?.config);
  const now = new Date();
  return seriesDraftWith({ sb, cfg, now, nowIso: now.toISOString(), today: localDate(now, cfg.outreach.timezone) }, args);
};

function draftInput(body) {
  const html = body.html ? O.sanitizeHtml(String(body.html).slice(0, 20000)) : null;
  return {
    kind: String(body.kind || ""), subject: String(body.subject || "").slice(0, 200),
    body: html ? O.htmlToText(html) : String(body.body || "").slice(0, 10000), warm_path_id: body.warm_path_id || null,
    html, template_id: body.template_id || null, subject_key: body.template_id ? String(body.subject_key || "").slice(0, 10) || null : null,
  };
}

async function gate(ctx, p, input) {
  const { sb, cfg, nowIso } = ctx;
  const event = p?.event_id ? (await sb.from("financing_events").select("*").eq("id", p.event_id).maybeSingle()).data : null;
  const cols = "id,prospect_id,warm_path_id,kind,series_step,status,subject,created_at,sent_at,released_at,gmail_thread_id,gmail_message_id";
  const since = new Date(Date.parse(nowIso) - cfg.outreach.cap_window_days * DAY).toISOString();
  const recent = await rows(sb.from("raise_touches").select(cols).gte("created_at", since));
  const mine = p ? await rows(sb.from("raise_touches").select(cols).eq("prospect_id", p.id)) : [];
  const touches = [...new Map([...recent, ...mine].map((t) => [t.id, t])).values()];
  const paths = p ? await rows(sb.from("raise_warm_paths").select("*").eq("prospect_id", p.id)) : [];
  const verdict = R.checkDraft({ cfg, prospect: p, event, touches, paths, kind: input.kind, subject: input.subject, body: input.body, now: nowIso, warm_path_id: input.warm_path_id, agent: ctx.agent, series_step: input.series_step, send_at: input.send_at || null });
  return { verdict, event, mine, paths, to: p ? R.draftRecipient(p, input.kind, paths, input.warm_path_id) : null };
}

async function refused(ctx, p, input, verdict) {
  for (const r of verdict.refusals) {
    if (!R.QUIET_REFUSALS.has(r.code) && p) await flag(ctx, { prospect_id: p.id, code: r.code, message: r.message });
  }
  await audit(ctx, { action: "draft_refused", prospect_id: p?.id || null, input, output: verdict });
  return { ok: false, refused: verdict.refusals, blocked: verdict.blocked };
}

const holdWords = (blocked) => [...new Set(blocked.map((b) => (b.category === "number" ? `the number ${b.match}` : b.category === "link" ? "a link" : `"${b.match}"`)))].join(", ");

async function toGmail(ctx, p, g, input) {
  const { sb, cfg, actor } = ctx;
  const gm = await gmailFor(sb, cfg.outreach.gmail_account);
  let text = input.body, html = input.html || null, subject = input.subject, deck = null, thread = null;
  if (text.includes(R.DECK_LINK) || (html && html.includes(R.DECK_LINK))) {
    if (!g.event) return { ok: false, error: "No investor row to make a deck link for" };
    deck = await deckLinkFor(sb, p, g.event);
    text = text.split(R.DECK_LINK).join(deckUrl(deck.token));
    if (html) html = html.split(R.DECK_LINK).join(O.escapeHtml(deckUrl(deck.token)));
  }
  if (input.kind === "follow_up" || input.kind === "check_in" || (input.kind === "rapport" && Number(input.series_step) > 1)) {
    thread = await threadFor(gm.gmail, g.mine, input.kind === "rapport" ? ["rapport"] : ["first_touch", "follow_up", "check_in"]);
    if (thread) subject = thread.subject;
  }
  const { data: t, error: guard } = await sb.from("raise_touches").insert({
    prospect_id: p.id, warm_path_id: input.warm_path_id, kind: input.kind, to_email: g.to, subject, body: text,
    status: "drafting", check_result: g.verdict, created_by: actor, deck_link_id: deck?.id || null, ...templateCols(input, html),
  }).select("id").single();
  if (guard) {
    await flag(ctx, { prospect_id: p.id, code: "db_guard", message: guard.message });
    await audit(ctx, { action: "draft_refused", prospect_id: p.id, input, output: { refusals: [{ code: "db_guard", message: guard.message }] } });
    return { ok: false, refused: [{ code: "db_guard", message: guard.message }] };
  }
  let draft;
  try {
    draft = await createGmailDraft(gm, { to: g.to, subject, body: text, html, threadId: thread?.threadId, inReplyTo: thread?.inReplyTo, references: thread?.inReplyTo });
  } catch (err) {
    const msg = err?.errors?.[0]?.message || err?.message || String(err);
    await sb.from("raise_touches").delete().eq("id", t.id);
    await audit(ctx, { action: "draft_failed", prospect_id: p.id, input, output: { error: msg } });
    return { ok: false, error: msg };
  }
  await sb.from("raise_touches").update({ status: "drafted", gmail_draft_id: draft.id, gmail_thread_id: draft.threadId || null }).eq("id", t.id);
  await audit(ctx, { action: "draft_created", prospect_id: p.id, input: { ...input, to: g.to }, output: { touch_id: t.id, draft_id: draft.id, thread_id: draft.threadId || null, deck_link_id: deck?.id || null, threaded: !!thread } });
  return { ok: true, touch_id: t.id, draft_id: draft.id, to: g.to, subject, deck_link: deck ? deckUrl(deck.token) : null, threaded: !!thread };
}

async function deckLinkFor(sb, p, ev) {
  const have = (await rows(sb.from("deck_links").select("id,token,revoked,created_at").eq("event_id", ev.id)))
    .filter((l) => !l.revoked).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
  if (have) return have;
  const { data, error } = await sb.from("deck_links").insert({ token: crypto.randomBytes(16).toString("base64url"), recipient: `${p.name}${p.firm ? " — " + p.firm : ""}`, event_id: ev.id }).select("id,token").single();
  if (error) throw new Error(error.message);
  return data;
}
const deckUrl = (token) => `${String(process.env.URL || "https://tenplus-gtm.netlify.app").replace(/\/$/, "")}/deck/${token}`;

async function threadFor(gmail, mine, kinds) {
  const prev = (mine || []).filter((t) => ["sent", "replied"].includes(t.status) && t.gmail_thread_id && kinds.includes(t.kind))
    .sort((a, b) => Date.parse(b.sent_at || 0) - Date.parse(a.sent_at || 0))[0];
  if (!prev) return null;
  let msgId = null, subject = prev.subject || "";
  if (prev.gmail_message_id) {
    try {
      const { data } = await gmail.users.messages.get({ userId: "me", id: prev.gmail_message_id, format: "metadata", metadataHeaders: ["Message-ID", "Subject"] });
      const m = R.normGmailMessage(data);
      msgId = m.headers["message-id"] || null;
      subject = m.headers.subject || subject;
    } catch {  }
  }
  return { threadId: prev.gmail_thread_id, inReplyTo: msgId, subject: /^re:/i.test(subject) ? subject : `Re: ${subject}` };
}

async function liveTemplates(sb) {
  const { data: tpls, error } = await sb.from("outreach_templates").select("id,name,angle,subjects,body_html").eq("audience", "raise").eq("status", "active").is("series_step", null);
  if (error || !tpls?.length) return { templates: [], pick: null };
  const sent = await rows(sb.from("raise_touches").select("template_id,subject_key").not("template_id", "is", null).in("status", ["drafting", "drafted", "sent", "replied"]));
  const n = (id, k) => sent.filter((t) => t.template_id === id && (k == null || t.subject_key === k)).length;
  const templates = tpls.map((t) => ({
    id: t.id, name: t.name, angle: t.angle,
    subjects: (t.subjects || []).filter((x) => String(x.text || "").trim()).map((x) => ({ key: x.key, text: x.text, sent: n(t.id, x.key) })),
    html: O.sanitizeHtml(t.body_html), text: O.htmlToText(O.sanitizeHtml(t.body_html)), sent: n(t.id),
  })).filter((t) => t.subjects.length && t.text);
  const best = [...templates].sort((a, b) => a.sent - b.sent)[0];
  const subj = best ? [...best.subjects].sort((a, b) => a.sent - b.sent || a.key.localeCompare(b.key))[0] : null;
  return {
    templates,
    pick: best && subj ? { template_id: best.id, subject_key: subj.key, subject: subj.text, html: best.html } : null,
    how: "A first touch starts from `pick`: its subject verbatim, its html with {{first_name}} and {{firm}} filled, at most one added sentence on why TenPlus fits them; send html, template_id and subject_key to `draft`.",
  };
}

async function labelReply(gmail, reply, answered) {
  try {
    const { data: full } = await gmail.users.messages.get({ userId: "me", id: reply.id, format: "full" });
    const text = plainText(full.payload);
    const l = await AI.classifyReply({ audience: "raise", sentSubject: answered.subject, sentText: answered.body, replyText: text, message: R.normGmailMessage(full) });
    return { reply_snippet: O.replySnippet(text) || null, outcome_suggested: l.label || null };
  } catch (err) {
    console.error("raise-agent: labelling a reply failed:", err?.message || err);
    return {};
  }
}

async function gmailFor(sb, account) {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) throw new Error("Google OAuth env vars missing");
  const token = (await sb.from("settings").select("value").eq("key", `gmail_refresh_token_${account}`).maybeSingle()).data?.value;
  if (!token) throw new Error(`No Gmail connection for ${account}`);
  const from = (await sb.from("settings").select("value").eq("key", `gmail_email_${account}`).maybeSingle()).data?.value || null;
  const oauth = new google.auth.OAuth2(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET);
  oauth.setCredentials({ refresh_token: token });
  return { gmail: google.gmail({ version: "v1", auth: oauth }), from };
}

async function createGmailDraft(g, { to, subject, body, html, threadId, inReplyTo, references }) {
  const raw = b64url(toMime({ to, from: g.from, subject, body, html, inReplyTo, references }));
  const { data } = await g.gmail.users.drafts.create({ userId: "me", requestBody: { message: { raw, ...(threadId ? { threadId } : {}) } } });
  return { id: data.id, threadId: data.message?.threadId || null };
}

const gone = (err) => Number(err?.code || err?.response?.status || err?.status) === 404;

async function draftExists(gmail, id) {
  try { await gmail.users.drafts.get({ userId: "me", id, format: "minimal" }); return true; }
  catch (err) { if (gone(err)) return false; throw err; }
}

const META = ["From", "To", "Subject", "Message-ID", "Auto-Submitted", "X-Autoreply", "X-Autorespond", "Precedence"];
async function threadMessages(gmail, id) {
  try {
    const { data } = await gmail.users.threads.get({ userId: "me", id, format: "metadata", metadataHeaders: META });
    return (data?.messages || []).map(R.normGmailMessage);
  } catch (err) { if (gone(err)) return []; throw err; }
}

async function findReply(gmail, { from, since, me }) {
  const q = `${from.map((a) => `from:${a}`).join(" OR ")} after:${Math.floor(since / 1000)}`;
  const { data } = await gmail.users.messages.list({ userId: "me", q, maxResults: 10 });
  const msgs = [];
  for (const m of data?.messages || []) {
    const { data: full } = await gmail.users.messages.get({ userId: "me", id: m.id, format: "metadata", metadataHeaders: META });
    msgs.push(R.normGmailMessage(full));
  }
  return R.firstReply(msgs, { since, me, from });
}

async function findSentTo(gmail, to, since) {
  const q = `in:sent to:${to} after:${Math.floor(since / 1000)}`;
  const { data } = await gmail.users.messages.list({ userId: "me", q, maxResults: 10 });
  let first = null;
  for (const m of data?.messages || []) {
    const { data: full } = await gmail.users.messages.get({ userId: "me", id: m.id, format: "metadata", metadataHeaders: META });
    if (!full || (full.labelIds || []).includes("DRAFT") || Number(full.internalDate) < since) continue;
    if (!first || Number(full.internalDate) < Number(first.internalDate)) first = full;
  }
  return first;
}

async function recordReply(ctx, { p, reply, warm_path_id, me }) {
  const { error } = await ctx.sb.from("raise_touches").insert({
    prospect_id: p.id, warm_path_id, kind: "reply_in", status: "received", to_email: me || null,
    subject: (reply.headers.subject || "").slice(0, 200), gmail_message_id: reply.id, gmail_thread_id: reply.threadId,
    sent_at: new Date(reply.internalDate).toISOString(), created_by: "sync",
  });
  if (error) return false;
  await audit(ctx, { action: warm_path_id ? "connector_replied" : "reply_received", prospect_id: p.id, input: { gmail_message_id: reply.id }, output: { subject: reply.headers.subject || "" } });
  return true;
}

function plainText(payload) {
  const parts = [];
  const walk = (pt) => { if (!pt) return; parts.push(pt); for (const c of pt.parts || []) walk(c); };
  walk(payload);
  const dec = (pt) => Buffer.from(String(pt?.body?.data || ""), "base64url").toString("utf8");
  const plain = parts.find((pt) => pt.mimeType === "text/plain" && pt.body?.data);
  if (plain) return dec(plain);
  const html = parts.find((pt) => pt.mimeType === "text/html" && pt.body?.data);
  return html ? dec(html).replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&") : "";
}

function localDate(d, tz) {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d); }
  catch { return d.toISOString().slice(0, 10); }
}

function resp(status, payload, cors) {
  return {
    statusCode: status,
    headers: { "Content-Type": "application/json", ...cors },
    body: typeof payload === "string" ? payload : JSON.stringify(payload),
  };
}
