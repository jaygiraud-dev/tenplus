
const DAY = 86400000;
export const DUE_MARK = "📅";
const DUE_TOKEN = /\s*📅\s*(\d{4}-\d{2}-\d{2})(?=\s|$)/u;
const OWNER_END = /\s*@(hendra|dylan)\s*$/i;
const CHECK_DONE = /^[☑✓✅]\s/;
const CHECK_TODO = /^[□☐]\s/;
const BOX = /^[□☑✓✅☐]\s*/;

export const HARD_MARK = "❗";
const HARD_END = /\s*❗\s*$/u;
export const isHardLine = (line) => /❗/u.test(String(line || ""));

const isIso = (s) => {
  const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3];
};

export function splitDue(raw) {
  const s = String(raw ?? "");
  const m = s.match(DUE_TOKEN);
  if (!m || !isIso(m[1])) return { text: s.trim(), due: null };
  return { text: s.replace(DUE_TOKEN, "").replace(/\s{2,}/g, " ").trim(), due: m[1] };
}

export function withDue(text, due) {
  const base = splitDue(text).text;
  if (!due || !isIso(due)) return base;
  const m = base.match(OWNER_END);
  const bare = base.replace(OWNER_END, "").trimEnd();
  return `${bare} ${DUE_MARK} ${due}${m ? ` @${m[1].toLowerCase()}` : ""}`;
}

export function splitSub(raw) {
  const { text, due } = splitDue(raw);
  const m = text.match(OWNER_END);
  const words = text.replace(OWNER_END, "").trim();
  return { text: words.replace(HARD_END, "").trim(), due, owner: m ? m[1].toLowerCase() : null, hard: HARD_END.test(words) };
}

export function joinSub({ text, due, owner, hard }) {
  let bare = String(text ?? "").replace(OWNER_END, "").trim();
  if (hard) bare = bare.replace(HARD_END, "").trim() + " " + HARD_MARK;
  return withDue(PEOPLE_ONLY.includes(owner) ? `${bare} @${owner}` : bare, due);
}

export function dueDay(due) {
  if (!isIso(due)) return null;
  const [y, mo, d] = due.split("-").map(Number);
  return new Date(y, mo - 1, d).getTime();
}

export function setSubtaskDue(n, idx, due) {
  let ci = 0;
  return String(n || "").split("\n").map((line) => {
    const t = line.trim();
    if (!CHECK_DONE.test(t) && !CHECK_TODO.test(t)) return line;
    if (ci++ !== idx) return line;
    const box = t.match(BOX)[0].trim();
    return `${box} ${withDue(t.replace(BOX, ""), due)}`;
  }).join("\n");
}

export function setSubtaskOwner(n, idx, who) {
  const owner = PEOPLE_ONLY.includes(who) ? who : null;
  let ci = 0;
  return String(n || "").split("\n").map((line) => {
    const t = line.trim();
    if (!CHECK_DONE.test(t) && !CHECK_TODO.test(t)) return line;
    if (ci++ !== idx) return line;
    const indent = line.match(/^\s*/)[0];
    const bare = t.replace(OWNER_END, "").trimEnd();
    return indent + (owner ? `${bare} @${owner}` : bare);
  }).join("\n");
}

export function subtasksOf(n) {
  const out = [];
  let idx = 0;
  for (const line of String(n || "").split("\n")) {
    const t = line.trim();
    if (!CHECK_DONE.test(t) && !CHECK_TODO.test(t)) continue;
    const { text, due } = splitDue(t.replace(BOX, ""));
    const m = text.match(OWNER_END);
    const words = text.replace(OWNER_END, "").trim();
    out.push({ idx, text: words.replace(HARD_END, "").trim(), done: CHECK_DONE.test(t), assignee: m ? m[1].toLowerCase() : null, due, hard: HARD_END.test(words) });
    idx++;
  }
  return out;
}

export const PEOPLE_ONLY = ["hendra", "dylan"];
export function forViewer(subs, who) {
  if (!PEOPLE_ONLY.includes(who)) return subs;
  return subs.filter((s) => !s.assignee || s.assignee === who);
}

export function nextDue(n, who) {
  const days = forViewer(subtasksOf(n), who).filter((s) => !s.done && s.due).map((s) => dueDay(s.due)).filter((d) => d != null);
  return days.length ? Math.min(...days) : null;
}

export function weekView(task, { weekStart = -Infinity, weekEnd, today, spanShows, taskOverdue = false, who }) {
  const open = forViewer(subtasksOf(task?.n), who).filter((s) => !s.done);
  const datedSubs = open.filter((s) => s.due && dueDay(s.due) != null);
  if (!datedSubs.length) return { show: !!spanShows, visible: new Set(open.map((s) => s.idx)), next: null, dated: false };
  const undated = open.filter((s) => !s.due);
  const due = datedSubs.filter((s) => { const d = dueDay(s.due); return d < weekEnd && (d >= weekStart || d < today); }).sort((a, b) => dueDay(a.due) - dueDay(b.due));
  const visible = new Set([...undated, ...due].map((s) => s.idx));
  const show = undated.length ? (!!spanShows || due.length > 0) : (due.length > 0 || !!taskOverdue);
  const first = due[0];
  const next = first ? (() => {
    const day = dueDay(first.due);
    return { idx: first.idx, text: first.text, due: first.due, day, overdue: day < today, days: Math.round((day - today) / DAY) };
  })() : null;
  return { show, visible, next, dated: true };
}

export function dueLabel(due, today) {
  const day = dueDay(due);
  if (day == null) return "";
  const days = Math.round((day - today) / DAY);
  if (days < 0) return `${-days}d overdue`;
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  return "Due " + new Date(day).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

export function setSubtaskHard(n, idx, on) {
  let ci = 0;
  return String(n || "").split("\n").map((line) => {
    const t = line.trim();
    if (!CHECK_DONE.test(t) && !CHECK_TODO.test(t)) return line;
    if (ci++ !== idx) return line;
    const box = t.match(BOX)[0].trim();
    const parts = splitSub(t.replace(BOX, ""));
    return box + " " + joinSub({ ...parts, hard: !!on });
  }).join("\n");
}

export function hardDeadlines(n) {
  return subtasksOf(n).filter((s) => s.hard && !s.done).sort((a, b) => String(a.due || "9").localeCompare(String(b.due || "9")));
}
