import { scheduleRows, lastPostedDay } from "./contentView.js";
import { isTagged, addedAt } from "./footage.js";
import { geminiOf } from "./cutRounds.js";
import { isCarousel } from "./contentCards.js";
import { stuckJobs, STUCK_HOURS, JOBS as ENGINE } from "./contentEngine.js";

const DAY = 86400000;
const daysSince = (iso, now) => { const t = Date.parse(iso || ""); return Number.isFinite(t) ? Math.floor((now.getTime() - t) / DAY) : null; };
const RECENT_DAYS = 14;

export const JOBS = [
  { key: "broll_in", label: "B-roll comes in from Drive", days: 7, fix: "Library" },
  { key: "broll_tagged", label: "New B-roll gets tagged", days: 2, fix: "Library" },
  { key: "cuts_on_cards", label: "Cuts reach their cards", fix: "content-cut.mjs add" },
  { key: "gemini", label: "Gemini checks every cut", fix: "the card's Ask Gemini to check this cut" },
  { key: "engine", label: "The editing worker picks up jobs", fix: "the content-engine routine (docs/routines/content-engine.md)" },
  { key: "cross_post", label: "Posts go to YouTube too", fix: "Metricool, then the card's YouTube slot" },
  { key: "results", label: "Post results are pulled", days: 8, fix: "content-results.mjs (Friday review)" },
  { key: "social", label: "Weekly social numbers are pulled", days: 8, fix: "social-daily.mjs (Friday review)" },
];

const postedRecently = (c, now) => {
  const d = lastPostedDay(c);
  return d && daysSince(d + "T12:00:00Z", now) != null && daysSince(d + "T12:00:00Z", now) <= RECENT_DAYS;
};
const live = (cards) => (cards || []).filter((c) => c && !c.archived);
const titles = (list) => list.slice(0, 3).map((c) => c.title || "Untitled").join(" · ") + (list.length > 3 ? ` · +${list.length - 3} more` : "");

export function pipelineJobs({ cards = [], footage = [], folder = null, resultsAt = null, socialDay = null, engineJobs = null, now = new Date() } = {}) {
  const out = [];
  const job = (key) => JOBS.find((j) => j.key === key);
  const push = (key, state, detail, fact = "") => out.push({ ...job(key), state, detail, fact: `${key}:${state}:${fact}` });

  const times = footage.map(addedAt).map((x) => Date.parse(x || "")).filter(Number.isFinite);
  const last = times.length ? new Date(Math.max(...times)).toISOString() : null;
  const lastDays = daysSince(last, now);
  if (!folder?.id) push("broll_in", "off", "No Drive folder picked yet", "nofolder");
  else if (lastDays == null || lastDays > job("broll_in").days) push("broll_in", "late", last ? `Last clip came in ${lastDays} days ago` : "No clip has come in yet", String(last || ""));
  else push("broll_in", "ok", lastDays === 0 ? "A clip came in today" : `Last clip ${lastDays} day${lastDays === 1 ? "" : "s"} ago`);

  const waiting = footage.filter((c) => !isTagged(c) && c?.detail?.status !== "removed");
  const oldest = Math.max(0, ...waiting.map((c) => daysSince(addedAt(c), now) ?? 0));
  if (waiting.length && oldest > job("broll_tagged").days) push("broll_tagged", "late", `${waiting.length} clip${waiting.length === 1 ? "" : "s"} waiting, oldest ${oldest} days`, String(waiting.length));
  else push("broll_tagged", "ok", waiting.length ? `${waiting.length} waiting, all under ${job("broll_tagged").days + 1} days` : "Nothing waiting");

  const posted = live(cards).filter((c) => postedRecently(c, now));
  const noCut = posted.filter((c) => !(c.versions || []).length);
  if (noCut.length) push("cuts_on_cards", "late", `Posted with no cut on the card: ${titles(noCut)}`, noCut.map((c) => c.id).sort().join(","));
  else push("cuts_on_cards", "ok", posted.length ? `Every post of the last ${RECENT_DAYS} days has its cut` : "Nothing posted lately");

  const unchecked = live(cards).filter((c) => !isCarousel(c) && (c.versions || []).length && (!c.review?.status || c.review.status === "review") && !geminiOf(c.versions[0]).checked);
  if (unchecked.length) push("gemini", "late", `Waiting for Dylan without Gemini's check: ${titles(unchecked)}`, unchecked.map((c) => c.id).sort().join(","));
  else push("gemini", "ok", "Every cut waiting for Dylan has been checked");

  if (engineJobs) {
    const stuck = stuckJobs(engineJobs, now);
    const byId = Object.fromEntries(live(cards).map((c) => [c.id, c]));
    if (stuck.length) push("engine", "late", `Waiting over ${STUCK_HOURS} h: ${stuck.slice(0, 3).map((j) => `${ENGINE[j.kind]?.label || j.kind} · ${byId[j.card_id]?.title || "a card"}`).join(" · ")}${stuck.length > 3 ? ` · +${stuck.length - 3} more` : ""}`, stuck.map((j) => j.id).sort().join(","));
    else push("engine", "ok", engineJobs.some((j) => j.status === "queued" || j.status === "running") ? "Jobs are moving" : "Nothing waiting");
  }

  const igtt = posted.filter((c) => scheduleRows(c, now).some((r) => (r.platform === "instagram" || r.platform === "tiktok") && r.state === "posted"));
  const noYt = igtt.filter((c) => !(c.schedule && typeof c.schedule === "object" && c.schedule.youtube));
  if (noYt.length) push("cross_post", "late", `No YouTube slot on the card: ${titles(noYt)}`, noYt.map((c) => c.id).sort().join(","));
  else push("cross_post", "ok", igtt.length ? "Every recent post has its YouTube slot (Facebook isn't recorded on cards)" : "Nothing posted lately");

  const rDays = daysSince(resultsAt, now);
  if (rDays == null || rDays > job("results").days) push("results", "late", resultsAt ? `Last pulled ${rDays} days ago` : "Never pulled", String(resultsAt || ""));
  else push("results", "ok", `Pulled ${rDays === 0 ? "today" : rDays + " days ago"}`);
  const sDays = socialDay ? daysSince(socialDay + "T12:00:00Z", now) : null;
  if (sDays == null || sDays > job("social").days) push("social", "late", socialDay ? `Newest day is ${socialDay}` : "Never pulled", String(socialDay || ""));
  else push("social", "ok", `Newest day ${socialDay}`);

  return out;
}

export function pipelineSummary(jobs, dismissed = {}) {
  const shown = (jobs || []).filter((j) => j.state !== "ok" && !dismissed[j.fact]);
  return { problems: shown, ok: (jobs || []).filter((j) => j.state === "ok").length, total: (jobs || []).length };
}
