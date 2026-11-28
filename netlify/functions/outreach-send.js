
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const isScheduledTick = require("./_lib/scheduledTick");
const corsHeaders = require("./_lib/cors");
const { gmailFor } = require("./_lib/gmail-account");
const { deliverDue, deliverInvestorDue } = require("./_lib/outreach-deliver");
const { draftVendorEmail, clearStoppedDrafts } = require("./_lib/outreach-series");
const { seriesDraft } = require("./raise-agent");
const { sweepRetail } = require("./_lib/outreach-sweep");
const { pressList, draftPressPitch, syncPressPitches } = require("./_lib/press-pitches");
const O = require("../../src/lib/outreach.js");
const { byState } = require("../../src/lib/stateRules.js");
const R = require("../../src/lib/raise.js");

exports.handler = async (event) => {
  const cors = corsHeaders(event.headers?.origin || event.headers?.Origin);
  if (event.httpMethod === "OPTIONS") return resp(204, "", cors);
  if (event.httpMethod !== "POST") return resp(405, { error: "Method not allowed" }, cors);
  const user = await requireAuth(event);
  const tick = !user && isScheduledTick(event);
  if (!user && !tick) return resp(401, { error: "Not signed in" }, cors);

  const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return resp(500, { error: "Not set up yet: this needs the database server key (SUPABASE_SERVICE_KEY) in Netlify. Press ? › Setting up the connections." }, cors);
  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });

  if (tick) {
    try {
      const now = new Date();
      const { data: due } = await sb.from("outreach_sends").select("*").eq("status", "queued").lte("scheduled_at", now.toISOString()).limit(20);
      const inv = await sb.from("raise_touches").select("id").eq("status", "drafted").not("send_at", "is", null).lte("send_at", now.toISOString()).limit(1);
      const investorsDue = !inv.error && !!inv.data?.length;
      const hourly = now.getUTCMinutes() < 5;
      if (!due?.length && !investorsDue && !hourly) return resp(200, { delivered: null, swept: null }, cors);
      let pressBoxes = new Set();
      if (hourly) {
        const pp = await sb.from("press_pitches").select("mailbox").in("status", ["drafted", "sent"]).limit(200);
        if (!pp.error) pressBoxes = new Set((pp.data || []).map((r) => r.mailbox));
      }
      let investorOut = null;
      if (investorsDue) {
        try {
          const cfg = R.normConfig((await sb.from("raise_config").select("config").eq("id", 1).maybeSingle()).data?.config);
          const g = await gmailFor(sb, cfg.outreach.gmail_account || O.OUTREACH_MAILBOX);
          const r = await deliverInvestorDue({ sb, gmail: g.gmail, me: g.from, now, draftNext: seriesDraft });
          investorOut = { sent: r.sent, failed: r.failed, stopped: r.stopped };
        } catch (err) { console.error("outreach-send tick: investors:", err?.message || err); }
      }
      const dueBoxes = new Set((due || []).map((r) => r.mailbox || "hendra"));
      let boxes = [...dueBoxes];
      if (hourly) {
        const since = new Date(now.getTime() - 30 * 86400000).toISOString();
        const { data: out } = await sb.from("outreach_sends").select("*").eq("status", "sent").gte("sent_at", since).is("reply_at", null).limit(500);
        boxes = [...new Set([...boxes, O.OUTREACH_MAILBOX, ...(out || []).map((r) => r.mailbox || "hendra"), ...pressBoxes])];
      }
      let delivered = null, swept = null;
      for (const box of boxes) {
        let g;
        try { g = await gmailFor(sb, box); } catch (err) { console.error(`outreach-send tick: ${box}'s Gmail:`, err?.message || err); continue; }
        if (dueBoxes.has(box)) delivered = add(delivered, await deliverDue({ sb, gmail: g.gmail, from: g.from, now, mailbox: box }));
        if (hourly) {
          const w = await sweepRetail({ sb, gmail: g.gmail, me: g.from, now, mailbox: box });
          swept = add(swept, { checked: w.checked, replies: w.replies });
          await clearStoppedDrafts({ sb, gmail: g.gmail, mailbox: box }).catch((err) => console.error("outreach-send tick: clearing drafts:", err?.message || err));
          if (pressBoxes.has(box)) {
            const p = await syncPressPitches({ sb, gmail: g.gmail, me: g.from, mailbox: box, now }).catch((err) => { console.error("outreach-send tick: press:", err?.message || err); return null; });
            if (p) swept = add(swept, { checked: p.checked, replies: p.replies });
          }
        }
      }
      if (investorOut) delivered = add(delivered, investorOut);
      return resp(200, { delivered, swept }, cors);
    } catch (err) {
      console.error("outreach-send tick:", err?.message || err);
      return resp(500, { error: "tick failed" }, cors);
    }
  }

  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Invalid JSON" }, cors); }
  if (body.action === "queue_series") {
    try {
      if (!(await ownMailbox(sb, user))) return resp(403, { error: "Start the vendor series signed in as Hendra or Dylan" }, cors);
      return resp(200, await queueSeries(sb, body, String(user.email || "").toLowerCase(), O.normMailbox(body.mailbox)), cors);
    } catch (err) {
      return resp(500, { error: err?.message || String(err) }, cors);
    }
  }
  if (!["queue", "draft_press", "press_sync"].includes(body.action)) return resp(400, { error: "action must be queue, queue_series, draft_press or press_sync" }, cors);

  const cfg = R.normConfig((await sb.from("raise_config").select("config").eq("id", 1).maybeSingle()).data?.config);
  const who = String(user.email || "").toLowerCase();
  const approvers = cfg.eligibility.approvers.map((a) => String(a).toLowerCase());
  const approver = !approvers.length || approvers.includes(who);
  if (body.action === "press_sync") {
    if (!approver && !(await ownMailbox(sb, user))) return resp(403, { error: "Sign in as Hendra or Dylan to check the press pitches" }, cors);
    try { return resp(200, await pressSync(sb), cors); }
    catch (err) { return resp(500, { error: err?.message || String(err) }, cors); }
  }
  if (body.action === "draft_press" && body.audience === "creator" && !approver) {
    const box = await ownMailbox(sb, user);
    if (!box) return resp(403, { error: "Sign in as Hendra or Dylan to draft creator invites" }, cors);
    try { return resp(200, await draftPress(sb, { ...body, mailbox: box }, who), cors); }
    catch (err) { return resp(500, { error: err?.message || String(err) }, cors); }
  }
  if (!approver) return resp(403, { error: body.action === "draft_press" ? "Only Hendra drafts pitches from Outreach" : "Only Hendra sends outreach" }, cors);
  if (body.action === "draft_press") {
    try { return resp(200, await draftPress(sb, body, who), cors); }
    catch (err) { return resp(500, { error: err?.message || String(err) }, cors); }
  }

  try {
    return resp(200, await queue(sb, body, who), cors);
  } catch (err) {
    return resp(500, { error: err?.message || String(err) }, cors);
  }
};

async function queue(sb, body, who) {
  const tpl = (await sb.from("outreach_templates").select("*").eq("id", body.template_id || "").maybeSingle()).data;
  if (!tpl || tpl.audience !== "retail") return { status: 400, error: "No retail template with that id" };
  if (tpl.status === "retired") return { status: 400, error: "That template is retired" };
  const held = O.copyChecks("retail", { subjects: tpl.subjects || [], body_html: tpl.body_html }).filter((c) => c.level === "hold");
  if (held.length) return { status: 400, error: `“${tpl.name}” is held: ${held.map((h) => h.title).join("; ")} — fix it on Templates` };
  const ids = [...new Set((Array.isArray(body.account_ids) ? body.account_ids : []).map(String))];
  if (!ids.length) return { status: 400, error: "No accounts chosen" };
  if (ids.length > O.SEND_RULES.maxPerBatch) return { status: 400, error: `At most ${O.SEND_RULES.maxPerBatch} in one batch` };

  const { data: accounts, error } = await sb.from("crm_accounts").select("*").in("id", ids);
  if (error) throw new Error(error.message);
  const { data: stRows } = await sb.from("state_rules").select("*");
  const rules = byState(stRows || []);
  const { data: prior } = await sb.from("outreach_sends").select("id,account_id,to_email,template_id,status,sent_at,outcome,outcome_suggested,subject_key,scheduled_at");
  const sends = prior || [];
  const skipped = [];
  const ok = [];
  const busyEmails = new Set(sends.filter((s) => s.status === "queued" || (s.template_id === tpl.id && s.status === "sent")).map((s) => String(s.to_email).toLowerCase()));
  for (const a of accounts || []) {
    const block = O.retailBlock(a, { sent: sends.filter((s) => s.account_id === a.id), templateId: tpl.id, rules, line: tpl.line });
    if (block && !block.soft) { skipped.push({ account_id: a.id, reason: block.label }); continue; }
    if (busyEmails.has(String(a.email).trim().toLowerCase())) { skipped.push({ account_id: a.id, reason: "That inbox already has this email" }); continue; }
    ok.push(a);
  }
  const { keep: unordered, dupes } = O.dedupeByEmail(ok);
  const keep = O.sendOrder(unordered);
  for (const d of dupes) skipped.push({ account_id: d.id, reason: "Same inbox as another account — sent once" });
  const mailbox = O.normMailbox(body.mailbox);

  const counts = {};
  for (const s of sends) if (s.template_id === tpl.id && ["queued", "sending", "sent"].includes(s.status) && s.subject_key) counts[s.subject_key] = (counts[s.subject_key] || 0) + 1;
  const keys = O.assignSubjects(keep.map((a) => a.id), tpl, counts);
  const rows = [];
  for (const a of keep) {
    const e = O.renderEmail(tpl, keys[a.id], O.retailVars(a), "retail");
    if (e.missing.length) { skipped.push({ account_id: a.id, reason: `Nothing to fill ${e.missing.map((m) => `{{${m}}}`).join(", ")}` }); continue; }
    if (!e.subject) { skipped.push({ account_id: a.id, reason: "Empty subject line" }); continue; }
    rows.push({ a, e });
  }
  if (!rows.length) return { queued: [], skipped };

  const tz = O.SEND_RULES.tz;
  const taken = sends.filter((s) => s.status === "queued").map((s) => s.scheduled_at).concat(sends.filter((s) => s.status === "sent" && s.sent_at).map((s) => s.sent_at));
  const slots = O.scheduleSlots(rows.length, { now: new Date(O.retailStartAt(new Date())), taken });
  const labels = body.group_labels && typeof body.group_labels === "object" ? body.group_labels : {};
  const insert = rows.map(({ a, e }, i) => ({
    template_id: tpl.id, subject_key: e.subject_key, subject: e.subject, body_html: e.html, body_text: e.text,
    account_id: a.id, to_email: String(a.email).trim(), group_label: String(labels[a.id] || O.retailTypeOf(a)).slice(0, 80),
    mailbox, status: "queued", scheduled_at: slots[i], queued_by: who,
  }));
  const { data: made, error: insErr } = await sb.from("outreach_sends").insert(insert).select("id,account_id,scheduled_at,subject_key");
  if (insErr) throw new Error(insErr.message);
  if (tpl.status === "draft") await sb.from("outreach_templates").update({ status: "active", updated_at: new Date().toISOString() }).eq("id", tpl.id);
  return { queued: made, skipped, zone: tz, mailbox };
}

async function ownMailbox(sb, user) {
  const me = String(user?.email || "").toLowerCase();
  if (!me) return null;
  const { data } = await sb.from("settings").select("key,value").in("key", ["gmail_email_hendra", "gmail_email_dylan"]);
  const hit = (data || []).find((r) => String(r.value || "").trim().toLowerCase() === me);
  return hit ? hit.key.replace("gmail_email_", "") : null;
}

const SERIES_START_MAX = 40;

async function queueSeries(sb, body, who, mailbox) {
  const ids = [...new Set((Array.isArray(body.vendor_ids) ? body.vendor_ids : []).map(String))];
  if (!ids.length) return { status: 400, error: "No vendors chosen" };
  if (ids.length > O.SEND_RULES.maxPerBatch) return { status: 400, error: `At most ${O.SEND_RULES.maxPerBatch} in one batch` };

  const { data: tpls, error: tErr } = await sb.from("outreach_templates").select("*").eq("audience", "vendor");
  if (tErr) throw new Error(tErr.message);
  const { steps, missing } = O.seriesTemplates(tpls || []);
  if (missing.length) return { status: 400, error: `The series is missing email ${missing.join(", ")} — add it on Templates (Sent as · email n)` };
  for (const t of steps) {
    const held = O.copyChecks("vendor", { subjects: t.subjects || [], body_html: t.body_html, series_step: t.series_step }).filter((c) => c.level === "hold");
    if (held.length) return { status: 400, error: `“${t.name}” is held: ${held.map((h) => h.title).join("; ")} — fix it on Templates` };
  }

  const { data: doc } = await sb.from("tenplus").select("tasks").eq("id", 3).maybeSingle();
  let cards = [];
  try { cards = JSON.parse(doc?.tasks || "{}").suppliers || []; } catch { cards = []; }
  const byId = Object.fromEntries(cards.map((c) => [c.id, c]));

  const { data: prior } = await sb.from("outreach_sends").select("id,vendor_id,to_email,template_id,status,sent_at,scheduled_at,series_step,subject_key,reply_at,outcome,outcome_suggested");
  const sends = prior || [];
  const skipped = [];
  const ok = [];
  for (const id of ids) {
    const c = byId[id];
    if (!c) { skipped.push({ vendor_id: id, reason: "No vendor card with that id" }); continue; }
    const block = O.vendorBlock(c, { sent: sends.filter((s) => s.vendor_id === id) });
    if (block) { skipped.push({ vendor_id: id, reason: block.label }); continue; }
    ok.push({ ...c, email: O.vendorEmail(c) });
  }
  const busy = new Set(sends.filter((s) => s.series_step != null && (s.status === "queued" || s.status === "sending")).map((s) => String(s.to_email).toLowerCase()));
  const fresh = ok.filter((c) => { if (busy.has(c.email.toLowerCase())) { skipped.push({ vendor_id: c.id, reason: "That inbox is already in the series" }); return false; } return true; });
  const { keep, dupes } = O.dedupeByEmail(fresh);
  for (const d of dupes) skipped.push({ vendor_id: d.id, reason: "Same inbox as another vendor — sent once" });

  if (!keep.length) return { queued: [], skipped };
  if (keep.length > SERIES_START_MAX) return { status: 400, error: `Start at most ${SERIES_START_MAX} vendors at a time — each one's email 1 is drafted in Dylan's Gmail now` };

  const g = await gmailFor(sb, mailbox);
  const scheduled_at = O.firstSendAt(new Date());
  const counts = {};
  for (const s of sends) if (s.template_id === steps[0].id && s.subject_key && ["queued", "sending", "sent"].includes(s.status)) counts[s.subject_key] = (counts[s.subject_key] || 0) + 1;
  const made = [];
  for (let i = 0; i < keep.length; i += 4) {
    await Promise.all(keep.slice(i, i + 4).map(async (c) => {
      try { made.push(await draftVendorEmail({ sb, gmail: g.gmail, from: g.from, card: c, tpl: steps[0], scheduled_at, who, counts, mailbox })); }
      catch (err) { skipped.push({ vendor_id: c.id, reason: err?.message || String(err) }); }
    }));
  }
  const drafts = steps.filter((t) => t.status === "draft").map((t) => t.id);
  if (made.length && drafts.length) await sb.from("outreach_templates").update({ status: "active", updated_at: new Date().toISOString() }).in("id", drafts);
  return { queued: made, vendors: made.length, skipped, mailbox, first: scheduled_at, plan: O.seriesPlan(new Date()), zone: O.SERIES.tz };
}

const PRESS_MAX = 40;

async function draftPress(sb, body, who) {
  const tpl = (await sb.from("outreach_templates").select("*").eq("id", body.template_id || "").maybeSingle()).data;
  const audience = body.audience === "creator" ? "creator" : "press";
  const K = O.pitchKind(audience);
  if (!tpl || tpl.audience !== audience) return { status: 400, error: `No ${audience} template with that id` };
  if (tpl.status === "retired") return { status: 400, error: "That template is retired" };
  const held = O.copyChecks(audience, { subjects: tpl.subjects || [], body_html: tpl.body_html }).filter((c) => c.level === "hold");
  if (held.length) return { status: 400, error: `“${tpl.name}” is held: ${held.map((h) => h.title).join("; ")} — fix it on Templates` };
  const ids = [...new Set((Array.isArray(body.pr_ids) ? body.pr_ids : []).map(String))];
  if (!ids.length) return { status: 400, error: "No one chosen" };
  if (ids.length > PRESS_MAX) return { status: 400, error: `Draft at most ${PRESS_MAX} pitches at a time — each one is made in Gmail now` };
  const mailbox = O.normMailbox(body.mailbox);

  const list = await pressList(sb, audience);
  const byId = Object.fromEntries(list.map((e) => [String(e.id), e]));
  const { data: prior, error } = await sb.from("press_pitches").select("id,audience,pr_id,to_email,template_id,status,subject_key");
  if (error) throw new Error(error.message);
  const pitches = (prior || []).filter((p) => O.pitchAudienceOf(p) === audience);
  const skipped = [];
  const ok = [];
  for (const id of ids) {
    const e = byId[id];
    if (!e) { skipped.push({ pr_id: id, reason: K.missing }); continue; }
    const block = K.block(e, { pitches: pitches.filter((p) => p.pr_id === id), templateId: tpl.id });
    if (block && !block.soft) { skipped.push({ pr_id: id, reason: block.label }); continue; }
    ok.push({ ...e, email: K.email(e) });
  }
  const had = new Set(pitches.filter((p) => p.template_id === tpl.id && p.status !== "discarded").map((p) => String(p.to_email).toLowerCase()));
  const fresh = ok.filter((e) => { if (had.has(e.email)) { skipped.push({ pr_id: String(e.id), reason: "That inbox already has this pitch" }); return false; } return true; });
  const { keep, dupes } = O.dedupeByEmail(fresh);
  for (const d of dupes) skipped.push({ pr_id: String(d.id), reason: "Same inbox as another entry — drafted once" });
  if (!keep.length) return { drafted: [], skipped, mailbox };

  const g = await gmailFor(sb, mailbox);
  const counts = {};
  for (const p of pitches) if (p.template_id === tpl.id && p.subject_key && p.status !== "discarded") counts[p.subject_key] = (counts[p.subject_key] || 0) + 1;
  const made = [];
  for (const e of keep) {
    try { made.push(await draftPressPitch({ sb, gmail: g.gmail, from: g.from, entry: e, tpl, who, counts, mailbox, audience })); }
    catch (err) { skipped.push({ pr_id: String(e.id), reason: err?.message || String(err) }); }
  }
  if (made.length && tpl.status === "draft") await sb.from("outreach_templates").update({ status: "active", updated_at: new Date().toISOString() }).eq("id", tpl.id);
  return { drafted: made, skipped, mailbox, audience };
}

async function pressSync(sb) {
  const { data, error } = await sb.from("press_pitches").select("mailbox").in("status", ["drafted", "sent"]).limit(500);
  if (error) throw new Error(error.message);
  const tot = { checked: 0, sent: 0, replies: 0, discarded: 0 };
  for (const box of [...new Set((data || []).map((r) => r.mailbox))]) {
    const g = await gmailFor(sb, box);
    const r = await syncPressPitches({ sb, gmail: g.gmail, me: g.from, mailbox: box });
    for (const k of Object.keys(tot)) tot[k] += r[k] || 0;
  }
  return tot;
}

function add(a, b) {
  if (!b) return a;
  if (!a) return { ...b };
  for (const k of Object.keys(b)) a[k] = (a[k] || 0) + (b[k] || 0);
  return a;
}

function resp(status, payload, cors) {
  const code = payload?.status && typeof payload.status === "number" ? payload.status : status;
  const bodyOut = payload?.status && typeof payload.status === "number" ? { ...payload, status: undefined } : payload;
  return { statusCode: code, headers: { "Content-Type": "application/json", ...cors }, body: typeof bodyOut === "string" ? bodyOut : JSON.stringify(bodyOut) };
}
