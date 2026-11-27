
const NAMES = { hendra: "Hendra", dylan: "Dylan" };
export const SOURCES = {
  chat: "Claude", "plan-v2": "the launch plan import", "marketing-launch": "the marketing launch import",
  mail: "Mail (from an email)", phone: "the phone", quick: "Quick add", campaign: "Plan a campaign",
  event: "Events", "launch-plan": "Launch plan",
};

const idTime = (id) => { const m = /^t_(\d{13})_/.exec(String(id || "")); return m ? +m[1] : null; };

export function taskMeta(t) {
  if (!t) return null;
  const createdAt = Number(t.ca) || idTime(t.id) || null;
  const createdBy = NAMES[t.cb] || SOURCES[t.src] || null;
  const updatedAt = Number(t.u) || null;
  const updatedBy = NAMES[t.ub] || null;
  return { createdAt, createdBy, updatedAt, updatedBy };
}

const day = (ms) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const when = (ms) => new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function taskMetaLine(t) {
  const m = taskMeta(t);
  if (!m) return "";
  const parts = [];
  if (m.createdBy || m.createdAt) parts.push(["Created", m.createdBy && "by " + m.createdBy].filter(Boolean).join(" ") + (m.createdAt ? " · " + day(m.createdAt) : ""));
  else parts.push("Created: not recorded");
  if (m.updatedAt) parts.push("Last updated " + when(m.updatedAt) + (m.updatedBy ? " by " + m.updatedBy : ""));
  return parts.join(" · ");
}
