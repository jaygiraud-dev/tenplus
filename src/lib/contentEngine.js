import { stageOf, passedSlots, isCarousel, isOneLiner, oneLinerLocked, oneLinerSound } from "./contentCards.js";
import { geminiOf } from "./cutRounds.js";
import { mayWorkOn } from "./contentIdeas.js";

export { STAGES as COLUMNS } from "./contentCards.js";
export const columnOf = (card) => stageOf(card, card?.versions || []);

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const plan = (c) => (isObj(c?.plan) ? c.plan : {});
const script = (c) => (isObj(plan(c).script) ? plan(c).script : {});
const lines = (c) => (isObj(script(c).lines) ? script(c).lines : {});
const hasLines = (c) => Object.values(lines(c)).some((t) => typeof t === "string" && t.trim());
const hasShots = (c) => Array.isArray(plan(c).shots) && plan(c).shots.length > 0;

export const JOBS = {
  write:         { label: "Write your lines",        who: "dylan",  runs: "person", where: "the card's 1 · Write" },
  review_script: { label: "Review the script",       who: "claude", runs: "person", where: "the card: Send my script to Claude" },
  finalise:      { label: "Approve the script",      who: "dylan",  runs: "person", where: "the card: Approve script" },
  shot_plan:     { label: "Write the shot plan",     who: "claude", runs: "os",     where: "the OS (Claude)" },
  film:          { label: "Film it, then Approve & build", who: "dylan", runs: "person", where: "her phone → ↑ B-roll, then the card" },
  edit:          { label: "Edit",                    who: "claude", runs: "worker", where: "a Claude + Gemini editing session" },
  gemini_check:  { label: "Gemini checks the cut",   who: "claude", runs: "os",     where: "the OS (Gemini)" },
  watch:         { label: "Watch the cut",           who: "dylan",  runs: "person", where: "the card's 3 · Approve" },
  schedule:      { label: "Book it in Metricool",    who: "claude", runs: "worker", where: "the cloud worker · Metricool connector" },
  post_check:    { label: "Check it went out",       who: "claude", runs: "worker", where: "the cloud worker · Metricool connector" },
  score:         { label: "Score it at 7 days",      who: "claude", runs: "worker", where: "the cloud worker · Metricool connector" },
};
export const QUEUED_KINDS = Object.keys(JOBS).filter((k) => JOBS[k].runs !== "person");
export const OS_KINDS = QUEUED_KINDS.filter((k) => JOBS[k].runs === "os");
export const WORKER_KINDS = QUEUED_KINDS.filter((k) => JOBS[k].runs === "worker");

export function nextJob(card, now = new Date()) {
  const c = card || {};
  const col = columnOf(c);
  const out = (job, ready, why) => ({ job, ...JOBS[job], column: col, ready, why });
  if (c.archived) return null;
  const versions = c.versions || [];
  const rev = isObj(c.review) ? c.review.status : null;

  if (col === "Scored") return null;
  if (col === "Posted") {
    const posted = Object.values(isObj(c.schedule) ? c.schedule : {}).map((d) => Date.parse(d?.posted_at || "")).filter(Number.isFinite);
    const days = posted.length ? (new Date(now) - Math.min(...posted)) / 86400000 : 0;
    return out("score", days >= 7, days >= 7 ? "7 days since it went out" : `scores at 7 days (${Math.floor(days)} so far)`);
  }
  if (col === "Scheduled") { const gone = passedSlots(c, now); return out("post_check", gone.length > 0, gone.length ? `its ${gone.join(" and ")} time has passed` : "waiting for its time"); }
  if (isCarousel(c) && col === "Build" && rev !== "approved") {
    if (rev === "declined") return null;
    if (rev === "changes") return { ...out("edit", true, `Dylan asked for changes (${(c.review.asks || []).length || 1})`), label: "Rebuild the slides", runs: "person", where: "a content chat (the slides are uploaded with content-cut.mjs slides)" };
    return { ...out("watch", true, "the finished slides are waiting for her"), label: "Check the slides", where: "the card's Approve" };
  }
  if (isCarousel(c) && col === "Shot Plan" && mayWorkOn(c)) {
    return { ...out("film", true, "slides approved: add the photos"), label: "Add the photos", where: "her phone → ↑ B-roll, then Claude builds the slides" };
  }
  if (isOneLiner(c) && col !== "Build") {
    if (!mayWorkOn(c)) return { job: null, column: col, who: "dylan", runs: "person", ready: false, why: "waiting for her Yes on Ideas", label: "Waiting for Dylan's Yes" };
    if (!oneLinerLocked(c)) return { ...out("write", true, "her line isn't locked yet"), label: "Write the line", where: "the card's Line tab" };
    if (!oneLinerSound(c)) return { job: null, column: col, who: "dylan", runs: "person", ready: false, why: "no sound picked", label: "Pick the sound", where: "the card's Line tab" };
    if (isObj(plan(c).one_liner) && plan(c).one_liner.filmed_at) return { job: null, column: col, who: "dylan", runs: "person", ready: false, why: "filmed in the app: she posts it", label: "Post it from the app", where: "the card's Post tab" };
    return { ...out("film", true, "line and sound settled: film it, then upload the clip"), label: "Film it", where: "the card's Film tab" };
  }
  if (col === "Build") {
    if (rev === "approved") return out("schedule", true, "Dylan approved the cut");
    if (rev === "changes") return out("edit", true, `Dylan asked for changes (${(c.review.asks || []).length || 1})`);
    if (rev === "declined") return null;
    if (!versions.length) return out("edit", true, "approved to build");
    if (!geminiOf(versions[0]).checked) return out("gemini_check", true, "the newest cut has no Gemini check");
    return out("watch", true, "the newest cut is waiting for her");
  }
  if (!mayWorkOn(c)) return { job: null, column: col, who: "dylan", runs: "person", ready: false, why: "waiting for her Yes on Ideas", label: "Waiting for Dylan's Yes" };
  if (!script(c).final_at && !hasShots(c)) {
    if (!hasLines(c)) return out("write", true, "no lines written yet");
    if (!script(c).review?.at) return out("review_script", !!script(c).sent_at, script(c).sent_at ? "sent, waiting on the review" : "her lines aren't sent yet");
    return out("finalise", true, "reviewed, not approved");
  }
  if (!hasShots(c)) return out("shot_plan", true, "the script is approved");
  if (!(isObj(plan(c).build) && plan(c).build.at)) return out("film", true, "shot plan ready: film it, then Approve & build");
  return out("edit", true, "approved to build");
}

export function buildTag(card) {
  if (columnOf(card) !== "Build") return null;
  const rev = isObj(card?.review) ? card.review.status : null;
  if (rev === "approved") return { text: "Built · approved", tone: "teal" };
  if (isCarousel(card)) return rev === "changes" ? { text: "Changes asked", tone: "amber" } : { text: "Slides in ✓", tone: "teal", loud: true };
  if (rev === "changes") return { text: "Editing · round " + ((card.review.rounds || []).filter((r) => r.status === "changes").length + 1), tone: "amber" };
  const g = geminiOf(card?.versions?.[0]);
  return g.checked ? { text: "Built ✓", tone: "teal", loud: true } : { text: "Built · Gemini not run", tone: "amber" };
}

export const JOB_STATUSES = ["queued", "running", "done", "failed", "cancelled"];
const t = (j) => Date.parse(j?.created_at || "") || 0;
export const jobsOf = (cardId, jobs) => (jobs || []).filter((j) => j && j.card_id === cardId).sort((a, b) => t(b) - t(a));
export const isOpen = (j) => j && (j.status === "queued" || j.status === "running");
export const openJob = (cardId, kind, jobs) => jobsOf(cardId, jobs).find((j) => isOpen(j) && (!kind || j.kind === kind)) || null;

export function jobRow(card, kind, { by = null, versionId = null, note = null } = {}) {
  if (!QUEUED_KINDS.includes(kind) || !card?.id) return null;
  const v = kind === "gemini_check" ? versionId || card.versions?.[0]?.id || null : versionId;
  return { card_id: card.id, kind, status: "queued", runs: JOBS[kind].runs, version_id: v, requested_by: by, note };
}

const FAIL_DAYS = 3;
const VERB = { shot_plan: "Shot plan", edit: "Edit", gemini_check: "Gemini check", schedule: "Booking", post_check: "Post check", score: "Scoring" };
export function jobPill(cardId, jobs, now = new Date()) {
  const j = jobsOf(cardId, jobs)[0];
  if (!j) return null;
  const name = VERB[j.kind] || j.kind;
  if (j.status === "queued") return { job: j, tone: "amber", text: j.runs === "worker" && !j.result?.session_url ? `${name} waiting for the worker` : `${name} starting…` };
  if (j.status === "running") return { job: j, tone: "violet", text: `${name} running…` };
  if (j.status === "failed" && (new Date(now) - (Date.parse(j.finished_at || j.created_at || "") || 0)) / 86400000 <= FAIL_DAYS) return { job: j, tone: "rose", text: `${name} failed`, detail: j.note || null };
  return null;
}

export const STUCK_HOURS = 6;
export function stuckJobs(jobs, now = new Date()) {
  return (jobs || []).filter((j) => j && j.status === "queued" && j.runs === "worker" && (new Date(now) - t(j)) / 3600000 > STUCK_HOURS);
}
