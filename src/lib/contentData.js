
import { btsPatch } from "./btsPhotos.js";
import { dismissGapPatch } from "./brollGaps.js";
import { photoPatch, lastSlidePatch, drawPatch } from "./carouselLook.js";
import { BUCKET, mediaPaths, attachMedia, postKey, refsPatch, insertBeat, editBeat, removeBeat, moveBeat } from "./contentView.js";
import { COVER_FIELDS, coverShotPatch } from "./coverShot.js";
import { pillarPatch } from "./weekPlan.js";
import { approvalPatch } from "./contentIdeas.js";
import { passedSlots } from "./contentCards.js";
import { templateCardRow, templateById } from "./linkedinTemplates.js";
import { hendraCardFields, spacePatch } from "./contentSpaces.js";
import { reviewPatch } from "./cutRounds.js";
import { shotsPatch, takeProposalPatch, buildPatch } from "./shotPlan.js";
import { handoffPatch } from "./contentHandoff.js";
import { brollEdit } from "./brollHistory.js";
import { formatPatch, formatAskPatch } from "./linkedinPost.js";

const PAGE = 1000;
const nowIso = () => new Date().toISOString();
const parse = (v) => { if (typeof v !== "string") return v; try { return JSON.parse(v); } catch { return null; } };

async function loadCards(supabase) {
  let all = [], from = 0;
  for (;;) {
    const { data, error } = await supabase.from("content_cards").select("*").order("sort_order", { ascending: true }).range(from, from + PAGE - 1);
    if (error) return { cards: all, error };
    all = all.concat(data || []);
    if (!data || data.length < PAGE) break;
    from += PAGE;
  }
  return { cards: all, error: null };
}

export async function loadVersions(supabase) {
  try {
    let all = [], from = 0;
    for (;;) {
      const { data, error } = await supabase.from("content_versions").select("*").order("built_at", { ascending: false }).range(from, from + PAGE - 1);
      if (error || !Array.isArray(data)) return all;
      all = all.concat(data);
      if (data.length < PAGE) break;
      from += PAGE;
    }
    return all;
  } catch { return []; }
}

export async function loadCadence(supabase) {
  try {
    const { data } = await supabase.from("settings").select("value").eq("key", "content_cadence").maybeSingle();
    const v = parse(data?.value);
    return v && typeof v === "object" ? v : null;
  } catch { return null; }
}

export function attachResults(cards, results) {
  const latest = new Map();
  for (const r of results || []) {
    const k = postKey(r?.post_url);
    if (!k) continue;
    const prev = latest.get(k);
    if (!prev || String(r.pulled_at || "") > String(prev.pulled_at || "")) latest.set(k, r);
  }
  return (cards || []).map((c) => {
    const sch = c && c.schedule && typeof c.schedule === "object" ? c.schedule : {};
    const live = [];
    for (const [platform, d] of Object.entries(sch)) {
      const r = d && latest.get(postKey(d.url));
      if (r) live.push({ ...r, platform: r.platform || platform });
    }
    return { ...c, liveResults: live };
  });
}

export function attachVersions(cards, versions) {
  const by = new Map();
  for (const v of versions || []) { if (!v?.card_id) continue; (by.get(v.card_id) || by.set(v.card_id, []).get(v.card_id)).push(v); }
  const t = (v) => Date.parse(v.built_at || v.created_at || "") || 0;
  return (cards || []).map((c) => ({ ...c, versions: (by.get(c.id) || []).sort((a, b) => t(b) - t(a)) }));
}

export function publicMedia(supabase, cards) {
  const map = {};
  for (const path of mediaPaths(cards)) {
    try { const url = supabase.storage.from(BUCKET).getPublicUrl(path)?.data?.publicUrl; if (url) map[path] = url; } catch {  }
  }
  return map;
}

export async function loadResults(supabase) {
  try {
    const { data, error } = await supabase.from("content_results").select("*").order("pulled_at", { ascending: false }).limit(2000);
    return error || !Array.isArray(data) ? [] : data;
  } catch { return []; }
}

export async function loadContent(supabase) {
  const [{ cards, error }, versions, cadence, results] = await Promise.all([loadCards(supabase), loadVersions(supabase), loadCadence(supabase), loadResults(supabase)]);
  const withCuts = attachResults(attachVersions(cards, versions), results);
  return { cards: attachMedia(withCuts, publicMedia(supabase, withCuts)), cadence, error };
}

async function fresh(supabase, id, cols, fallback) {
  try {
    const { data } = await supabase.from("content_cards").select(cols).eq("id", id).maybeSingle();
    if (data && typeof data === "object" && !Array.isArray(data)) return data;
  } catch {  }
  return fallback || {};
}
async function apply(supabase, id, patch, prev) {
  const { error } = await supabase.from("content_cards").update({ ...patch, updated_at: nowIso() }).eq("id", id);
  return error ? { error } : { prev, patch };
}
const objOf = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const queues = new Map();
export function queueFor(id, run) {
  const prev = queues.get(id) || Promise.resolve();
  const next = prev.catch(() => {}).then(run);
  queues.set(id, next);
  next.finally(() => { if (queues.get(id) === next) queues.delete(id); }).catch(() => {});
  return next;
}

export function approvePlan(...a) { return queueFor(a[1], () => approvePlanNow(...a)); }
async function approvePlanNow(supabase, id, card) {
  const row = await fresh(supabase, id, "plan", card);
  const plan = objOf(row.plan);
  return apply(supabase, id, { plan: { ...plan, approved_at: nowIso() } }, { plan: row.plan ?? null });
}
export function reviewCut(...a) { return queueFor(a[1], () => reviewCutNow(...a)); }
async function reviewCutNow(supabase, id, status, note, asks, card) {
  const row = await fresh(supabase, id, "review", card);
  const review = reviewPatch(objOf(row.review), status, note, asks, card?.versions?.[0]?.label || null, nowIso());
  return apply(supabase, id, { review }, { review: row.review ?? null });
}
export function filmDone(...a) { return queueFor(a[1], () => filmDoneNow(...a)); }
async function filmDoneNow(supabase, id, card) {
  const row = await fresh(supabase, id, "plan", card);
  return apply(supabase, id, { plan: { ...objOf(row.plan), needs_done: true } }, { plan: row.plan ?? null });
}
export function tickShot(...a) { return queueFor(a[1], () => tickShotNow(...a)); }
async function tickShotNow(supabase, id, text, done, card) {
  const row = await fresh(supabase, id, "plan", card);
  const plan = objOf(row.plan);
  const ticks = { ...objOf(plan.shot_ticks), [text]: !!done };
  return apply(supabase, id, { plan: { ...plan, shot_ticks: ticks } }, { plan: row.plan ?? null });
}
export function tickPhoto(...a) { return queueFor(a[1], () => tickPhotoNow(...a)); }
async function tickPhotoNow(supabase, id, n, done, card) {
  const row = await fresh(supabase, id, "plan", card);
  const plan = objOf(row.plan);
  const ticks = { ...objOf(plan.photo_ticks), [n]: !!done };
  return apply(supabase, id, { plan: { ...plan, photo_ticks: ticks } }, { plan: row.plan ?? null });
}
export function saveScriptLine(...a) { return queueFor(a[1], () => saveScriptLineNow(...a)); }
async function saveScriptLineNow(supabase, id, index, text, card) {
  const row = await fresh(supabase, id, "plan", card);
  const plan = objOf(row.plan);
  const script = objOf(plan.script);
  const lines = { ...objOf(script.lines) };
  const t = String(text ?? "").trim();
  if (t) lines[index] = t; else delete lines[index];
  return apply(supabase, id, { plan: { ...plan, script: { ...script, lines, updated_at: nowIso() } } }, { plan: row.plan ?? null });
}
export function saveAltLine(...a) { return queueFor(a[1], () => saveAltLineNow(...a)); }
async function saveAltLineNow(supabase, id, index, text, by, card) {
  const row = await fresh(supabase, id, "plan", card);
  const plan = objOf(row.plan);
  const script = objOf(plan.script);
  const alt = { ...objOf(script.alt) };
  const t = String(text ?? "").trim();
  if (t) alt[index] = { text: t, by: by || objOf(alt[index]).by || null, at: nowIso() }; else delete alt[index];
  return apply(supabase, id, { plan: { ...plan, script: { ...script, alt } } }, { plan: row.plan ?? null });
}
export function swapAltLine(...a) { return queueFor(a[1], () => swapAltLineNow(...a)); }
async function swapAltLineNow(supabase, id, index, me, card) {
  const row = await fresh(supabase, id, "plan", card);
  const plan = objOf(row.plan);
  const script = objOf(plan.script);
  const alt = { ...objOf(script.alt) };
  const theirs = objOf(alt[index]);
  if (!String(theirs.text || "").trim()) return { error: { message: "There's no other version of that line" } };
  const lines = { ...objOf(script.lines) };
  const mine = String(lines[index] ?? "").trim();
  lines[index] = String(theirs.text).trim();
  if (mine) alt[index] = { text: mine, by: me || null, at: nowIso(), swapped: true }; else delete alt[index];
  return apply(supabase, id, { plan: { ...plan, script: { ...script, lines, alt, updated_at: nowIso() } } }, { plan: row.plan ?? null });
}
export function saveBrollLine(...a) { return queueFor(a[1], () => saveBrollLineNow(...a)); }
async function saveBrollLineNow(supabase, id, index, text, card, by = null) {
  const row = await fresh(supabase, id, "plan", card);
  const plan = objOf(row.plan);
  const script = brollEdit(objOf(plan.script), index, text, by, nowIso());
  if (!script) return { prev: null, patch: {} };
  return apply(supabase, id, { plan: { ...plan, script } }, { plan: row.plan ?? null });
}
export function saveHooks(...a) { return queueFor(a[1], () => saveHooksNow(...a)); }
async function saveHooksNow(supabase, id, change, card, by = null) {
  const row = await fresh(supabase, id, "plan", card);
  const plan = objOf(row.plan);
  const script = change(objOf(plan.script), by, nowIso());
  if (!script) return { prev: null, patch: {} };
  return apply(supabase, id, { plan: { ...plan, script } }, { plan: row.plan ?? null });
}
export function saveOneLiner(...a) { return queueFor(a[1], () => saveOneLinerNow(...a)); }
async function saveOneLinerNow(supabase, id, change, card) {
  const row = await fresh(supabase, id, "plan", card);
  const plan = change(objOf(row.plan), nowIso());
  if (!plan) return { prev: null, patch: {} };
  return apply(supabase, id, { plan }, { plan: row.plan ?? null });
}
export function saveAudio(...a) { return queueFor(a[1], () => saveAudioNow(...a)); }
async function saveAudioNow(supabase, id, change, card) {
  const row = await fresh(supabase, id, "audio", card);
  const audio = change(objOf(row.audio), nowIso());
  if (!audio) return { prev: null, patch: {} };
  return apply(supabase, id, { audio }, { audio: row.audio ?? null });
}
export function passCard(...a) { return queueFor(a[1], () => passCardNow(...a)); }
async function passCardNow(supabase, id, to, note, from, card, tab = null) {
  const row = await fresh(supabase, id, "plan, owner, title", card);
  const cur = { ...card, ...row };
  const patch = handoffPatch(cur, { from, to, note, tab }, nowIso());
  if (!patch) return { error: { message: "Write a note for them first" } };
  return apply(supabase, id, patch, { owner: row.owner ?? null, plan: row.plan ?? null });
}
export function addBeat(...a) { return queueFor(a[1], () => addBeatNow(...a)); }
async function addBeatNow(supabase, id, after, beat, card) {
  const row = await fresh(supabase, id, "reference, plan", card);
  const next = insertBeat({ reference: row.reference ?? null, plan: row.plan ?? null }, after, beat);
  if (!next) return { error: { message: "Give the beat a name" } };
  return apply(supabase, id, next, { reference: row.reference ?? null, plan: row.plan ?? null });
}
export function changeBeat(...a) { return queueFor(a[1], () => changeBeatNow(...a)); }
async function changeBeatNow(supabase, id, index, patch, card) {
  const row = await fresh(supabase, id, "reference, plan", card);
  const cur = { reference: row.reference ?? null, plan: row.plan ?? null };
  const next = patch === null ? removeBeat(cur, index) : editBeat(cur, index, patch);
  if (!next) return { error: { message: patch === null ? "That beat is gone already" : "A beat needs a name" } };
  return apply(supabase, id, next, Object.fromEntries(Object.keys(next).map((k) => [k, cur[k]])));
}
export function shiftBeat(...a) { return queueFor(a[1], () => shiftBeatNow(...a)); }
async function shiftBeatNow(supabase, id, from, to, card) {
  const row = await fresh(supabase, id, "reference, plan", card);
  const cur = { reference: row.reference ?? null, plan: row.plan ?? null };
  const next = moveBeat(cur, from, to);
  if (!next) return { error: { message: "That can't move there" } };
  return apply(supabase, id, next, cur);
}
export function saveWhat(...a) { return queueFor(a[1], () => saveWhatNow(...a)); }
async function saveWhatNow(supabase, id, text, card) {
  const row = await fresh(supabase, id, "workspace", card);
  const ws = objOf(row.workspace), t = String(text ?? "").trim();
  const next = { ...ws }; if (t) next.what = t; else delete next.what;
  return apply(supabase, id, { workspace: next }, { workspace: row.workspace ?? null });
}
const withScript = (plan, extra) => ({ ...plan, script: { ...objOf(plan.script), ...extra } });
export function sendScript(...a) { return queueFor(a[1], () => sendScriptNow(...a)); }
async function sendScriptNow(supabase, id, card) {
  const row = await fresh(supabase, id, "plan", card);
  const plan = objOf(row.plan);
  return apply(supabase, id, { plan: withScript(plan, { sent_at: nowIso() }) }, { plan: row.plan ?? null });
}
export function takeReviewLine(...a) { return queueFor(a[1], () => takeReviewLineNow(...a)); }
async function takeReviewLineNow(supabase, id, index, card) {
  const row = await fresh(supabase, id, "plan", card);
  const plan = objOf(row.plan);
  const script = objOf(plan.script);
  const theirs = objOf(script.review).lines?.[index];
  if (typeof theirs !== "string" || !theirs.trim()) return { error: { message: "Claude has no version of that line" } };
  const next = withScript(plan, { lines: { ...objOf(script.lines), [index]: theirs.trim() }, accepted: { ...objOf(script.accepted), [index]: true }, updated_at: nowIso() });
  return apply(supabase, id, { plan: next }, { plan: row.plan ?? null });
}
export function finaliseScript(...a) { return queueFor(a[1], () => finaliseScriptNow(...a)); }
async function finaliseScriptNow(supabase, id, card) {
  const row = await fresh(supabase, id, "plan", card);
  return apply(supabase, id, { plan: withScript(objOf(row.plan), { final_at: nowIso() }) }, { plan: row.plan ?? null });
}
export function saveFormat(...a) { return queueFor(a[1], () => saveFormatNow(...a)); }
async function saveFormatNow(supabase, id, change, by, card) {
  const row = await fresh(supabase, id, "plan", card);
  const plan = formatPatch(row.plan, change, by);
  if (!plan) return { error: { message: "That format isn't one of the choices" } };
  return apply(supabase, id, { plan }, { plan: row.plan ?? null });
}
export function askFormat(...a) { return queueFor(a[1], () => askFormatNow(...a)); }
async function askFormatNow(supabase, id, card) {
  const row = await fresh(supabase, id, "plan", card);
  return apply(supabase, id, { plan: formatAskPatch(row.plan) }, { plan: row.plan ?? null });
}
export function saveShots(...a) { return queueFor(a[1], () => saveShotsNow(...a)); }
async function saveShotsNow(supabase, id, shots, card) {
  const row = await fresh(supabase, id, "plan", card);
  return apply(supabase, id, { plan: shotsPatch({ plan: row.plan }, shots) }, { plan: row.plan ?? null });
}
export function takeShotProposal(...a) { return queueFor(a[1], () => takeShotProposalNow(...a)); }
async function takeShotProposalNow(supabase, id, card) {
  const row = await fresh(supabase, id, "plan", card);
  const plan = takeProposalPatch({ plan: row.plan });
  if (!plan) return { error: { message: "Claude's version isn't there any more" } };
  return apply(supabase, id, { plan }, { plan: row.plan ?? null });
}
export function dropShotProposal(...a) { return queueFor(a[1], () => dropShotProposalNow(...a)); }
async function dropShotProposalNow(supabase, id, card) {
  const row = await fresh(supabase, id, "plan", card);
  const { shot_proposal: _gone, ...plan } = objOf(row.plan);
  return apply(supabase, id, { plan }, { plan: row.plan ?? null });
}
export function approveBuild(...a) { return queueFor(a[1], () => approveBuildNow(...a)); }
async function approveBuildNow(supabase, id, opts, card) {
  const row = await fresh(supabase, id, "plan", card);
  const plan = buildPatch({ plan: row.plan }, opts);
  if (!plan) return { error: { message: "Tick at least one take first" } };
  return apply(supabase, id, { plan }, { plan: row.plan ?? null });
}
export function pickEditStyle(...a) { return queueFor(a[1], () => pickEditStyleNow(...a)); }
async function pickEditStyleNow(supabase, id, key, card) {
  const row = await fresh(supabase, id, "plan", card);
  const plan = objOf(row.plan);
  return apply(supabase, id, { plan: { ...plan, footage: { ...objOf(plan.footage), style: key } } }, { plan: row.plan ?? null });
}
export function changePlan(...a) { return queueFor(a[1], () => changePlanNow(...a)); }
async function changePlanNow(supabase, id, note, asks, card) {
  const row = await fresh(supabase, id, "plan,review", card);
  const review = { ...objOf(row.review), status: "changes", at: nowIso(), note: note || null, asks: asks || [] };
  return apply(supabase, id, { review }, { review: row.review ?? null });
}
export function dismissFlag(...a) { return queueFor(a[1], () => dismissFlagNow(...a)); }
async function dismissFlagNow(supabase, id, src, text, card) {
  const col = src === "review" ? "review" : "plan";
  const row = await fresh(supabase, id, col, card);
  const cur = objOf(row[col]);
  let dropped = false;
  const flags = (Array.isArray(cur.flags) ? cur.flags : []).filter((f) => (!dropped && f === text ? (dropped = true, false) : true));
  return apply(supabase, id, { [col]: { ...cur, flags } }, { [col]: row[col] ?? null });
}
export function dismissBrollGap(...a) { return queueFor(a[1], () => dismissBrollGapNow(...a)); }
async function dismissBrollGapNow(supabase, id, gap, card) {
  const row = await fresh(supabase, id, "plan", card);
  const plan = dismissGapPatch(row.plan, gap);
  if (!plan) return { patch: { plan: row.plan } };
  return apply(supabase, id, { plan }, { plan: row.plan ?? null });
}
export function cutIt(...a) { return queueFor(a[1], () => cutItNow(...a)); }
async function cutItNow(supabase, id, note, card) {
  const row = await fresh(supabase, id, "review,archived", card);
  const body = String(note || "").trim();
  const review = { ...objOf(row.review), status: "declined", at: nowIso(), note: body || "Declined.", asks: [] };
  return apply(supabase, id, { review, archived: true }, { review: row.review ?? null, archived: !!row.archived });
}
export function restoreCard(...a) { return queueFor(a[1], () => restoreCardNow(...a)); }
async function restoreCardNow(supabase, id, card) {
  const row = await fresh(supabase, id, "review,archived", card);
  return apply(supabase, id, { review: { status: "review" }, archived: false }, { review: row.review ?? null, archived: !!row.archived });
}
export function wentOutPatch(schedule, platform, wentOut) {
  const sch = objOf(schedule);
  const d = objOf(sch[platform]);
  const next = wentOut
    ? { ...d, status: "posted", posted_at: d.posted_at || d.when || null }
    : { ...d, status: "none", missed: d.when || null, note: "Didn't go out" + (d.when ? " " + String(d.when).slice(0, 10) : "") + " · needs a new slot" };
  return { ...sch, [platform]: next };
}
export function markWentOut(...a) { return queueFor(a[1], () => markWentOutNow(...a)); }
async function markWentOutNow(supabase, id, platform, wentOut, card) {
  const row = await fresh(supabase, id, "schedule", card);
  return apply(supabase, id, { schedule: wentOutPatch(row.schedule, platform, wentOut) }, { schedule: row.schedule ?? null });
}

export async function markAllWentOut(supabase, id, card, now = new Date()) {
  const row = await fresh(supabase, id, "schedule", card);
  const slots = passedSlots({ schedule: row.schedule }, now);
  const schedule = slots.reduce((sch, p) => wentOutPatch(sch, p, true), objOf(row.schedule));
  return apply(supabase, id, { schedule }, { schedule: row.schedule ?? null });
}

export function markPosted(...a) { return queueFor(a[1], () => markPostedNow(...a)); }
async function markPostedNow(supabase, id, platforms, card) {
  const row = await fresh(supabase, id, "schedule", card);
  const schedule = (platforms || []).reduce((sch, p) => wentOutPatch(sch, p, true), objOf(row.schedule));
  return apply(supabase, id, { schedule }, { schedule: row.schedule ?? null });
}

export const EDITABLE = ["title", "caption", "hashtags", "pinned", "publish_date"];
export function saveSpace(...a) { return queueFor(a[1], () => saveSpaceNow(...a)); }
async function saveSpaceNow(supabase, id, toHendra, card) {
  const row = await fresh(supabase, id, "accounts,destinations", card);
  return apply(supabase, id, spacePatch(row, toHendra), { accounts: row.accounts ?? [], destinations: row.destinations ?? [] });
}
export function saveField(...a) { return queueFor(a[1], () => saveFieldNow(...a)); }
async function saveFieldNow(supabase, id, key, value, card) {
  if (!EDITABLE.includes(key)) return { error: { message: "Not an editable field" } };
  const row = await fresh(supabase, id, key, card);
  const v = key === "publish_date" ? (value || null) : value;
  return apply(supabase, id, { [key]: v }, { [key]: row[key] ?? null });
}
export function saveCoverShot(...a) { return queueFor(a[1], () => saveCoverShotNow(...a)); }
async function saveCoverShotNow(supabase, id, key, value, card) {
  if (![...COVER_FIELDS, "type", "done"].includes(key)) return { error: { message: "Not a cover shot field" } };
  const row = await fresh(supabase, id, "plan", card);
  return apply(supabase, id, { plan: coverShotPatch(row.plan, key, value) }, { plan: row.plan ?? null });
}
export function savePillar(...a) { return queueFor(a[1], () => savePillarNow(...a)); }
async function savePillarNow(supabase, id, value, card) {
  const row = await fresh(supabase, id, "plan", card);
  return apply(supabase, id, { plan: pillarPatch(row.plan, value) }, { plan: row.plan ?? null });
}
export function saveBts(...a) { return queueFor(a[1], () => saveBtsNow(...a)); }
async function saveBtsNow(supabase, id, state, by, card) {
  const row = await fresh(supabase, id, "plan", card);
  return apply(supabase, id, { plan: btsPatch(row.plan, state, by) }, { plan: row.plan ?? null });
}
export function saveApproval(...a) { return queueFor(a[1], () => saveApprovalNow(...a)); }
async function saveApprovalNow(supabase, id, state, why, by, card) {
  const row = await fresh(supabase, id, "plan", card);
  return apply(supabase, id, { plan: approvalPatch(row.plan, state, why, by) }, { plan: row.plan ?? null });
}
export async function loadWeekRow(supabase) {
  try {
    const { data } = await supabase.from("content_plan_sections").select("key, targets").eq("key", "cadence");
    return Array.isArray(data) ? data[0] || null : null;
  } catch { return null; }
}
export const REFERENCE_FIELDS = ["url", "views", "multiple", "why_it_works", "note"];
export function referencePatch(stored, key, value) {
  const ref = objOf(stored);
  let v = typeof value === "string" ? value.trim() : value;
  if (key === "views" || key === "multiple") {
    const digits = String(v ?? "").replace(/[^0-9.]/g, "");
    const n = Number(digits);
    v = digits === "" || !Number.isFinite(n) ? null : n;
  } else if (v === "") v = null;
  const next = { ...ref, [key]: v };
  if (key === "why_it_works" && "why" in next) delete next.why;
  return Object.values(next).some((x) => x != null && x !== "") ? next : null;
}
export function saveReference(...a) { return queueFor(a[1], () => saveReferenceNow(...a)); }
async function saveReferenceNow(supabase, id, key, value, card) {
  if (!REFERENCE_FIELDS.includes(key)) return { error: { message: "Not a reference field" } };
  const row = await fresh(supabase, id, "reference", card);
  const prev = row.reference ?? null;
  return apply(supabase, id, { reference: referencePatch(prev, key, value) }, { reference: prev });
}
export function saveSeriesNote(...a) { return queueFor(a[1], () => saveSeriesNoteNow(...a)); }
async function saveSeriesNoteNow(supabase, id, note, card) {
  const row = await fresh(supabase, id, "reference", card);
  const prev = row.reference ?? null;
  const ref = prev && typeof prev === "object" ? prev : {};
  const lines = (t) => String(t || "").split("\n").map((x) => x.trim()).filter(Boolean);
  const next = { wins: lines(note.wins), flops: lines(note.flops), rule: String(note.rule || "").trim() || null };
  return apply(supabase, id, { reference: { ...ref, series_note: next } }, { reference: prev });
}
export function saveRefs(...a) { return queueFor(a[1], () => saveRefsNow(...a)); }
async function saveRefsNow(supabase, id, op, card) {
  const row = await fresh(supabase, id, "reference", card);
  const prev = row.reference ?? null;
  const next = refsPatch({ ...card, reference: prev }, op);
  if (!next) return { error: { message: op?.add ? "That link is already on this card, or isn't a link" : "Nothing to save" } };
  const res = await apply(supabase, id, { reference: next }, { reference: prev });
  if (!res.error && op?.add) {
    const added = next.refs[next.refs.length - 1];
    const note = [added.main ? "Main reference: copy its edit style." : null, added.notes].filter(Boolean).join(" ") || null;
    await supabase.from("content_references").insert({ url: added.url, note, creator: added.creator, source: "dylan-app", status: "new", card_id: id }).then(() => {}, () => {});
  }
  return res;
}
export async function addReference(supabase, url, note, extra = {}) {
  const link = String(url || "").trim();
  const line = String(note || "").trim();
  if (!link && !(extra.idea && line)) return { skipped: true };
  const m = link.match(/(?:instagram\.com|tiktok\.com)\/@?([\w.]+)/i);
  const handle = m && !["reel", "reels", "p", "tv", "explore", "video"].includes(m[1].toLowerCase()) ? "@" + m[1].replace(/^@/, "") : null;
  const by = extra.by === "hendra" || (!extra.by && extra.hendra) ? "hendra" : "dylan";
  const mine = extra.idea ? { added_by: by, ...(extra.from_card ? { from_card: extra.from_card } : {}) } : {};
  const row = {
    title: extra.idea && line ? (line.length > 70 ? line.slice(0, 69).trimEnd() + "…" : line) : handle ? `Reference: ${handle}` : "New reference",
    reference: link ? { url: link, note: line || null, ...mine } : { note: line || null, ...mine },
    owner: "dylan", status: "not_started", publish_date: extra.publish_date || null, updated_at: nowIso(),
    ...(extra.hendra ? hendraCardFields() : {}),
  };
  if (extra.idea) row.plan = { ...(extra.pillar && !extra.hendra ? { pillar: extra.pillar } : {}), idea_by: by };
  if (extra.format === "one_liner" || extra.format === "reel") row.plan = { ...(row.plan || {}), card_format: extra.format === "one_liner" ? "one_liner" : "talking" };
  else if (extra.format === "carousel") row.format_id = "photo-carousel";
  const { data, error } = await supabase.from("content_cards").insert(row).select().single();
  if (error) return { error };
  if (!link) return { card: data };
  const ref = { url: link, note: row.reference.note, creator: handle, source: extra.hendra ? "hendra-app" : "dylan-app", status: "new", card_id: data.id };
  const { error: refError } = await supabase.from("content_references").insert(ref);
  return refError ? { card: data, refError } : { card: data };
}

export async function createTextPost(supabase, templateId) {
  const t = templateById(templateId);
  if (!t) return { error: { message: "Unknown template" } };
  const { data, error } = await supabase.from("content_cards").insert({ ...templateCardRow(t, { publish_date: null }), updated_at: nowIso() }).select().single();
  return error ? { error } : { card: data };
}
export function textPostedPatch(schedule, url, now = new Date()) {
  const sch = objOf(schedule);
  const d = objOf(sch.linkedin);
  const link = String(url || "").trim();
  return { ...sch, linkedin: { ...d, status: "posted", posted_at: d.posted_at || now.toISOString(), ...(link ? { url: link } : {}) } };
}
export function appPostedPatch(schedule, url, now = new Date()) {
  const sch = objOf(schedule);
  const d = objOf(sch.instagram);
  const link = String(url || "").trim();
  return { ...sch, instagram: { ...d, status: "posted", posted_at: d.posted_at || now.toISOString(), when: d.when || now.toISOString().slice(0, 16), ...(link ? { url: link } : {}) } };
}
export function markAppPosted(...a) { return queueFor(a[1], () => markAppPostedNow(...a)); }
async function markAppPostedNow(supabase, id, url, card) {
  const row = await fresh(supabase, id, "schedule", card);
  return apply(supabase, id, { schedule: appPostedPatch(row.schedule, url) }, { schedule: row.schedule ?? null });
}
export function saveExtra(...a) { return queueFor(a[1], () => saveExtraNow(...a)); }
async function saveExtraNow(supabase, id, change, card) {
  const row = await fresh(supabase, id, "studio_extra", card);
  const extra = change(objOf(row.studio_extra), nowIso());
  if (!extra) return { prev: null, patch: {} };
  return apply(supabase, id, { studio_extra: extra }, { studio_extra: row.studio_extra ?? null });
}
export function markTextPosted(...a) { return queueFor(a[1], () => markTextPostedNow(...a)); }
async function markTextPostedNow(supabase, id, url, card) {
  const row = await fresh(supabase, id, "schedule", card);
  return apply(supabase, id, { schedule: textPostedPatch(row.schedule, url) }, { schedule: row.schedule ?? null });
}

export const REF_DRAFT_KEY = "tenplus_ref_draft";
export function readRefDraft(store) {
  try { const v = JSON.parse(store?.getItem(REF_DRAFT_KEY) || "null"); return v && (v.link || v.note) ? { link: String(v.link || ""), note: String(v.note || "") } : null; } catch { return null; }
}
export function writeRefDraft(store, link, note) {
  try { if (link || note) store?.setItem(REF_DRAFT_KEY, JSON.stringify({ link, note })); else store?.removeItem(REF_DRAFT_KEY); } catch {  }
}
export async function undo(supabase, id, prevFields) {
  const { error } = await supabase.from("content_cards").update({ ...prevFields, updated_at: nowIso() }).eq("id", id);
  return error ? { error } : { ok: true };
}

export async function deleteCard(supabase, id) {
  const [card, vers, atts, refs] = await Promise.all([
    supabase.from("content_cards").select("*").eq("id", id).maybeSingle(),
    supabase.from("content_versions").select("*").eq("card_id", id),
    supabase.from("card_attachments").select("*").eq("card_id", id),
    supabase.from("content_references").select("id").eq("card_id", id),
  ]);
  const bad = [card, vers, atts, refs].find((r) => r.error);
  if (bad) return { error: bad.error };
  if (!card.data) return { error: new Error("That card is already gone") };
  const { error } = await supabase.from("content_cards").delete().eq("id", id);
  if (error) return { error };
  return { snapshot: { card: card.data, versions: vers.data || [], attachments: atts.data || [], refIds: (refs.data || []).map((r) => r.id) } };
}
export async function restoreDeleted(supabase, snap) {
  if (!snap?.card) return { error: new Error("Nothing to bring back") };
  const { error } = await supabase.from("content_cards").insert(snap.card);
  if (error) return { error };
  const id = snap.card.id;
  const rest = await Promise.all([
    snap.versions?.length ? supabase.from("content_versions").insert(snap.versions) : null,
    snap.attachments?.length ? supabase.from("card_attachments").insert(snap.attachments) : null,
    snap.refIds?.length ? supabase.from("content_references").update({ card_id: id }).in("id", snap.refIds) : null,
  ]);
  const bad = rest.find((r) => r?.error);
  return bad ? { error: bad.error } : { ok: true };
}

export function saveSlidePhoto(...a) { return queueFor(a[1], () => saveSlidePhotoNow(...a)); }
async function saveSlidePhotoNow(supabase, id, index, photo, card) {
  const row = await fresh(supabase, id, "plan", card);
  return apply(supabase, id, { plan: photoPatch(row.plan, index, photo ? { ...photo, at: nowIso() } : null) }, { plan: row.plan ?? null });
}
export function saveLastSlide(...a) { return queueFor(a[1], () => saveLastSlideNow(...a)); }
async function saveLastSlideNow(supabase, id, mode, card) {
  const row = await fresh(supabase, id, "plan", card);
  return apply(supabase, id, { plan: lastSlidePatch(row.plan, mode) }, { plan: row.plan ?? null });
}
export function askDraw(...a) { return queueFor(a[1], () => askDrawNow(...a)); }
async function askDrawNow(supabase, id, by, again, card) {
  const row = await fresh(supabase, id, "plan", card);
  return apply(supabase, id, { plan: drawPatch(row.plan, { by, again }) }, { plan: row.plan ?? null });
}
export async function uploadSlidePhoto(supabase, cardId, index, file) {
  const jpeg = await toJpeg(file, 2400);
  const path = `carousel/${cardId}/slide-${index + 1}-${Date.now()}.jpg`;
  const { error } = await supabase.storage.from("content-assets").upload(path, jpeg, { contentType: "image/jpeg", upsert: false });
  if (error) throw new Error("Couldn't upload the photo: " + error.message);
  const url = supabase.storage.from("content-assets").getPublicUrl(path)?.data?.publicUrl;
  const name = String(file.name || "photo").replace(/\.[^.]+$/, "") + ".jpg";
  let library = true;
  try { const { uploadBroll } = await import("./brollUpload.js"); await uploadBroll(new File([jpeg], name, { type: "image/jpeg" })); }
  catch (e) { library = String(e.message || e); }
  return { url, name, library };
}
async function toJpeg(file, maxSide) {
  const bmp = await (typeof createImageBitmap === "function" ? createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null) : null);
  let w, h, draw;
  if (bmp) { w = bmp.width; h = bmp.height; draw = (ctx, W, H) => ctx.drawImage(bmp, 0, 0, W, H); }
  else {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("This photo can't be opened here. Try a JPEG, or pick it from the Library.")); i.src = URL.createObjectURL(file); });
    w = img.naturalWidth; h = img.naturalHeight; draw = (ctx, W, H) => ctx.drawImage(img, 0, 0, W, H);
  }
  const s = Math.min(1, maxSide / Math.max(w, h));
  const W = Math.round(w * s), H = Math.round(h * s);
  const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
  draw(canvas.getContext("2d"), W, H);
  return await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't read the photo"))), "image/jpeg", 0.9));
}
