
export const FIRST_LOOK_DAYS = 3;
export const WINDOW_DAYS = 14;
export const LATE_NOTE_HOURS = 24;
export const PROPOSAL_STATES = ["open", "recorded", "declined"];
export const SOURCE = "Claude Meetings";
export const SCOUT_TOOLS = ["mcp__Meetings__list_meetings", "mcp__Meetings__get_meeting", "mcp__Meetings__get_meeting_action_items", "mcp__Meetings__get_meeting_transcript"];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function callId(uuid, sessionAt) {
  const u = String(uuid || "").trim().toLowerCase().replace(/^cm:/, "").replace(/@.*$/, "");
  if (!UUID.test(u)) return null;
  if (sessionAt == null) return `cm:${u}`;
  const t = new Date(sessionAt);
  return Number.isFinite(t.getTime()) ? `cm:${u}@${t.toISOString()}` : null;
}
const DAY = 86400000;

export function scanWindow(rows = [], now = Date.now()) {
  const floor = now - WINDOW_DAYS * DAY;
  const times = rows.map((r) => new Date(r.meeting_at).getTime()).filter((t) => Number.isFinite(t));
  const newest = times.length ? Math.max(...times) : null;
  const since = newest == null ? now - FIRST_LOOK_DAYS * DAY : Math.max(floor, newest - LATE_NOTE_HOURS * 3600000);
  const skip = rows.filter((r) => new Date(r.meeting_at).getTime() >= since).map((r) => String(r.meeting_id));
  return { since: new Date(since).toISOString(), skip: [...new Set(skip)] };
}

export function toProposals(input) {
  const list = Array.isArray(input) ? input : String(input || "").split("|");
  return list.map((t) => String(t?.text ?? t).replace(/\s+/g, " ").trim()).filter(Boolean)
    .map((text, i) => ({ n: i + 1, text, state: "open" }));
}

export function pickNumbers(arg, proposals = []) {
  const have = proposals.map((p) => p.n);
  const s = String(arg || "").trim().toLowerCase();
  if (!s) return [];
  if (s === "all") return have;
  const want = s.split(/[\s,]+/).map(Number).filter(Number.isInteger);
  return have.filter((n) => want.includes(n));
}

export function markProposals(proposals = [], numbers = [], state) {
  if (!PROPOSAL_STATES.includes(state)) throw new Error(`state must be one of ${PROPOSAL_STATES.join(", ")}`);
  return proposals.map((p) => (numbers.includes(p.n) ? { ...p, state } : p));
}

export const openProposals = (row) => (row?.proposals || []).filter((p) => p.state === "open");

export function pendingCalls(rows = []) {
  return rows.filter((r) => !r.skipped && openProposals(r).length)
    .sort((a, b) => new Date(b.meeting_at) - new Date(a.meeting_at));
}

const TZ = "America/Vancouver";
const whenText = (iso) => new Date(iso).toLocaleString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" });

export function pendingLines(rows = []) {
  const pending = pendingCalls(rows);
  if (!pending.length) return [];
  const out = [`CALLS — ${pending.length} call${pending.length === 1 ? "" : "s"} with writes waiting on a yes (scripts/calls.mjs pending)`];
  for (const r of pending.slice(0, 6)) {
    const open = openProposals(r);
    out.push(`  - ${whenText(r.meeting_at)} · ${r.title || "Untitled call"}${r.with_who ? ` · with ${r.with_who}` : ""} · ${open.length} to record: ${open.map((p) => `${p.n}. ${p.text}`).join(" · ").slice(0, 220)}`);
  }
  if (pending.length > 6) out.push(`  … +${pending.length - 6} more`);
  return out;
}
