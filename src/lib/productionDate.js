
function findProductionTask(tasks) {
  return tasks.find(t => t.id === "production")
    || tasks.find(t => t.ms && /production\s*start/i.test(t.name || ""))
    || tasks.find(t => t.ms && /production|canning|co.?pack/i.test(t.name || ""))
    || tasks.find(t => /production\s*start/i.test(t.name || ""))
    || tasks.find(t => /production run|production at|canning|co.?pack/i.test(t.name || ""))
    || tasks.find(t => /production/i.test(t.name || ""))
    || null;
}

export function resolveProductionDate({ targetDate, tasks = [], targets = [] } = {}) {
  if (targetDate) {
    const ts = new Date(targetDate + "T00:00:00").getTime();
    if (!isNaN(ts)) return { date: ts, taskId: null, source: "purchasing", sourceLabel: "Purchasing › Target production date" };
  }
  const task = findProductionTask(tasks);
  const taskDate = task ? (task.ms ? (task.end || task.start) : (task.start || task.end)) : null;
  if (taskDate != null) {
    return { date: taskDate, taskId: task.id, source: "task", sourceLabel: `task "${task.name}"${task.ms ? " (milestone)" : ""}` };
  }
  const target = (targets || []).find(t => /production/i.test(t.name || ""));
  if (target?.date != null) {
    return { date: target.date, taskId: null, source: "target", sourceLabel: `milestone "${target.name}"` };
  }
  return null;
}

export const PRODUCTION_DATE_UNSET_LABEL =
  "⚠ not set — set a Target production date on the Purchasing screen";

export const CONFIRMED_KEY = "production_date_confirmed";
export const isConfirmedTxt = (txt) => String(txt ?? "").trim().toLowerCase() === "yes";
export const TENTATIVE_ALARM_DAYS = 10;

export function shortCopacker(name) {
  const s = String(name || "").trim();
  if (!s || /^the co-?packer$/i.test(s)) return "the co-packer";
  const out = s.replace(/([\s,]+(bev(erage)?s?|co\.?|company|canning|inc\.?|llc|ltd\.?|corp\.?))+$/i, "").trim();
  return out || s;
}

export const TENTATIVE = "tentative";
export const tentativeNote = (copackerName) => `tentative — not confirmed by ${shortCopacker(copackerName)}`;

export function productionDateState(S = {}, copackerName = null) {
  const date = S.production_target_date || null;
  const confirmed = isConfirmedTxt(S[CONFIRMED_KEY]);
  return { date, confirmed, tentative: !!date && !confirmed, copacker: copackerName ? shortCopacker(copackerName) : null };
}
