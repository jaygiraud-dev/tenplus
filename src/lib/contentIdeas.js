import { stageOf, whoseMove } from "./contentCards.js";
import { liveRefs, mainRef, embedUrl, isHttp, refNumbers, scriptBeats, scriptProgress, shownDate } from "./contentView.js";
import { pillarOf, PILLARS, weekFit, weekStartOf, dayKeyOf, pillarInfo, addDays, DAY_LABEL } from "./weekPlan.js";

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v) => (typeof v === "string" ? v.trim() : "");
export const STATES = ["yes", "no", "later"];
const clip = (t, n = 140) => (t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t);

export const approvalOf = (card) => {
  const a = isObj(card?.plan) && isObj(card.plan.approval) ? card.plan.approval : null;
  return a && STATES.includes(a.state) ? a : null;
};
export const inTheWorks = (card) => {
  const stage = stageOf(card, card?.versions || []);
  return ["Build", "Scheduled", "Posted", "Scored"].includes(stage) || !!card?.plan?.approved_at;
};
export function needsApproval(card) {
  if (!card || card.archived || card.deleted_at || card.deleted) return false;
  if (approvalOf(card)) return false;
  return !inTheWorks(card);
}
export const mayWorkOn = (card) => !!card && !card.archived && (approvalOf(card)?.state === "yes" || (!approvalOf(card) && inTheWorks(card)));
export const ideasOf = (cards) => (cards || []).filter(needsApproval);
export const parked = (cards) => (cards || []).filter((c) => c && !c.archived && approvalOf(c)?.state === "later" && !inTheWorks(c));
export const saidNo = (cards) => (cards || []).filter((c) => c && !c.archived && approvalOf(c)?.state === "no");

export function approvalPatch(plan, state, why, by, now = new Date()) {
  const out = { ...(isObj(plan) ? plan : {}) };
  if (!STATES.includes(state)) { delete out.approval; return out; }
  const a = { state, by: str(by) || "dylan", at: (now instanceof Date ? now : new Date(now)).toISOString() };
  if (str(why)) a.why = str(why);
  out.approval = a;
  return out;
}

const DYLAN_SOURCES = new Set(["dylan", "dylan-app", "dylan-chat", "dylan_app", "dylan_chat"]);
export function ideaSource(card) {
  const c = card || {};
  const r = isObj(c.reference) ? c.reference : {};
  const mine = (v) => DYLAN_SOURCES.has(str(v).toLowerCase());
  if (mine(c.source) || mine(c.created_by) || mine(r.added_by) || mine(r.source)) return "you";
  const ref = mainRef(c) || liveRefs(c)[0];
  if (ref && (mine(ref.added_by) || mine(ref.source))) return "you";
  if (isObj(c.plan) && mine(c.plan.idea_by)) return "you";
  const jays = (v) => ["hendra", "hendra-app"].includes(str(v).toLowerCase());
  if (jays(r.added_by) || (isObj(c.plan) && jays(c.plan.idea_by))) return "Hendra";
  return "Claude";
}

export function previewOf(card) {
  const ref = mainRef(card) || liveRefs(card)[0] || null;
  if (!ref) return { kind: "none", ref: null };
  const url = isHttp(ref.url) ? ref.url : null;
  const thumb = [ref.thumb, ref.thumbnail, ref.thumb_url].map(str).find(isHttp) || null;
  if (thumb) return { kind: "thumb", ref, url, thumb };
  const embed = embedUrl(ref.url);
  if (embed) return { kind: "embed", ref, url, embed };
  return { kind: url ? "link" : "none", ref, url };
}

export function whyIdea(card) {
  const c = card || {}, p = isObj(c.plan) ? c.plan : {}, r = isObj(c.reference) ? c.reference : {};
  const ref = mainRef(c) || liveRefs(c)[0];
  const t = [p.why_idea, r.series_note, ref?.why_it_works, ref?.why, typeof p.hypothesis === "string" ? p.hypothesis : "", typeof c.hypothesis === "string" ? c.hypothesis : ""].map(str).find(Boolean);
  return t ? clip(t) : "";
}
export function scriptLine(card) {
  const beats = scriptBeats(card);
  if (!beats.length) return "No script yet";
  const { filled, total } = scriptProgress(card);
  const hook = str(beats[0].mine) || str(beats[0].words);
  return (hook ? `Hook: “${clip(hook, 70)}” · ` : "") + `${filled} of ${total} lines written`;
}
export const statsOf = (card) => { const ref = mainRef(card) || liveRefs(card)[0]; return ref ? refNumbers(ref).filter(([k]) => k === "Views" || k === "Against its median") : []; };
export const notesOf = (card) => { const ref = mainRef(card) || liveRefs(card)[0]; return str(ref?.notes) || str(card?.reference?.note) || ""; };

export function slotFit(card, week) {
  const day = shownDate(card), key = pillarOf(card);
  if (!day || !key) return "";
  const ws = weekStartOf(day), fit = weekFit([card], ws, week, shownDate);
  const slot = fit.slots.find((s) => s.cards.length);
  const dl = dayKeyOf(day), name = pillarInfo(key)?.label || "";
  if (slot) return `${dl[0].toUpperCase()}${dl.slice(1)} · ${name} ✓`;
  if (key === "extra") return "Extra";
  return "off its day";
}

export function groupByPillar(cards) {
  const groups = PILLARS.map((p) => ({ key: p.key, label: p.label, tone: p.tone, cards: [] }));
  const none = { key: "", label: "No pillar", tone: null, cards: [] };
  for (const c of cards || []) { const g = groups.find((x) => x.key === pillarOf(c)); (g || none).cards.push(c); }
  const byDay = (a, b) => String(shownDate(a) || "9999").localeCompare(String(shownDate(b) || "9999"));
  return [...groups, none].filter((g) => g.cards.length).map((g) => ({ ...g, cards: g.cards.sort(byDay) }));
}
const shortDay = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
export function groupByWeek(cards, today) {
  const thisWeek = weekStartOf(today), focus = addDays(thisWeek, 7);
  const byDay = (a, b) => String(shownDate(a)).localeCompare(String(shownDate(b)));
  const weeks = new Map(), past = [], none = [];
  for (const c of cards || []) {
    const d = shownDate(c);
    if (!d) { none.push(c); continue; }
    const ws = weekStartOf(d);
    if (ws < thisWeek) { past.push(c); continue; }
    if (!weeks.has(ws)) weeks.set(ws, []);
    weeks.get(ws).push(c);
  }
  if (!weeks.has(focus)) weeks.set(focus, []);
  const label = (ws) => ws === thisWeek ? "This week" : ws === focus ? "Next week" : ws === addDays(focus, 7) ? "The week after" : "Week of " + shortDay(ws);
  const out = [];
  if (past.length) out.push({ key: "past", label: "Date passed", range: "", focus: false, cards: past.sort(byDay) });
  for (const ws of [...weeks.keys()].sort()) out.push({ key: ws, label: label(ws), range: shortDay(ws) + " – " + shortDay(addDays(ws, 5)), focus: ws === focus, cards: weeks.get(ws).sort(byDay) });
  if (none.length) out.push({ key: "none", label: "No date yet", range: "", focus: false, cards: none });
  return out;
}
export function openSlots(cards, weekStart, week) {
  const fit = weekFit((cards || []).filter((c) => c && !c.archived && !needsApproval(c) && !['no', 'later'].includes(approvalOf(c)?.state)), weekStart, week, shownDate);
  return { filled: fit.filled, total: fit.total, open: fit.slots.filter((s) => s.status === "empty").map((s) => `${DAY_LABEL[s.day] || s.day} · ${pillarInfo(s.pillar)?.label || s.pillar}`) };
}
export const bySource = (cards, f, me = "you") => (f === "you" ? (cards || []).filter((c) => ideaSource(c) === me) : f === "claude" ? (cards || []).filter((c) => ideaSource(c) === "Claude") : cards || []);

export function ideaCounts(cards, now = new Date()) {
  const t = (now instanceof Date ? now : new Date(now)).getTime();
  const list = cards || [];
  return {
    waiting: list.filter(needsApproval).length,
    yesWeek: list.filter((c) => { const a = approvalOf(c); return !c?.archived && a?.state === "yes" && t - Date.parse(a.at || "") <= 7 * 86400000; }).length,
    no: saidNo(list).length,
    later: parked(list).length,
  };
}

export function ideasLearning(cards, limit = 12) {
  const rows = saidNo(cards).map((c) => ({ at: approvalOf(c).at || "", line: `“${c.title || "Untitled"}”${pillarOf(c) ? " [" + pillarInfo(pillarOf(c)).label + "]" : ""}: ${approvalOf(c).why || "no reason given"}` }));
  rows.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return rows.slice(0, limit).map((r) => r.line);
}
export function ideasText(cards) {
  const wait = (cards || []).filter(needsApproval).map((c) => c.title || "Untitled");
  const no = ideasLearning(cards);
  const out = [];
  out.push(wait.length ? `## Waiting for Dylan's yes (do not fill in, script or plan these; put new ideas on the Ideas board)\n${wait.map((t) => "  - " + t).join("\n")}` : "## Waiting for Dylan's yes\n  (nothing: every idea has an answer)");
  if (no.length) out.push(`## Ideas she said No to (pitch differently)\n${no.map((l) => "  - " + l).join("\n")}`);
  return out.join("\n\n");
}

export function allStatus(card, now = new Date()) {
  const a = approvalOf(card);
  if (a?.state === "no") return { label: "Said no", tone: null };
  if (a?.state === "later") return { label: "Not now", tone: null };
  if (needsApproval(card)) return { label: "Idea · needs your yes", tone: "rose" };
  const sched = card && typeof card.schedule === "object" && card.schedule ? Object.values(card.schedule) : [];
  if (sched.some((d) => d && (d.posted_at || d.postedAt || d.status === "posted"))) return { label: "Posted", tone: "teal" };
  if (sched.some((d) => d && (d.at || d.time || d.status === "queued"))) return { label: "Scheduled", tone: "teal" };
  const m = whoseMove(card, (card && card.versions) || [], now);
  return { label: (m.who === "claude" ? "With Claude · " : "Your move · ") + (m.move || "In the works"), tone: m.who === "claude" ? null : "amber" };
}
export function allByDate(cards, today) {
  const live = (cards || []).filter((c) => c && !c.archived);
  const byDay = (a, b) => String(shownDate(a)).localeCompare(String(shownDate(b))) || String(a.title || "").localeCompare(String(b.title || ""));
  const weeks = new Map(), none = [];
  for (const c of live) { const d = shownDate(c); if (!d) { none.push(c); continue; } const ws = weekStartOf(d); if (!weeks.has(ws)) weeks.set(ws, []); weeks.get(ws).push(c); }
  const thisWeek = weekStartOf(today);
  const label = (ws) => ws === thisWeek ? "This week" : ws === addDays(thisWeek, 7) ? "Next week" : ws === addDays(thisWeek, 14) ? "The week after" : "Week of " + shortDay(ws);
  const out = [...weeks.keys()].sort().map((ws) => ({ key: ws, label: label(ws), range: shortDay(ws) + " – " + shortDay(addDays(ws, 6)), past: ws < thisWeek, cards: weeks.get(ws).sort(byDay) }));
  if (none.length) out.push({ key: "none", label: "No date yet", range: "", past: false, cards: none });
  return out;
}
