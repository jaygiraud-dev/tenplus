
const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const str = (v) => (typeof v === "string" ? v.trim() : "");

export const PEOPLE = ["dylan", "hendra"];
export const TABS = ["write", "plan", "film", "approve", "post"];
export const OLD_REEL_TABS = ["write", "film", "approve", "post"];
export const CAROUSEL_TABS = ["reference", "slides", "make", "approve", "post"];
export const LINKEDIN_TABS = ["idea", "format", "write", "post"];
export const ONE_LINER_TABS = ["line", "film", "approve", "post"];
const ANY_TAB = new Set([...TABS, ...CAROUSEL_TABS, ...LINKEDIN_TABS, ...ONE_LINER_TABS]);
export const nameOf = (p) => (p === "hendra" ? "Hendra" : p === "dylan" ? "Dylan" : "Someone");
export const otherOf = (p) => (p === "hendra" ? "dylan" : "hendra");
export const holderOf = (card) => (str(card?.owner).toLowerCase() === "hendra" ? "hendra" : "dylan");

export function handoffsOf(card) {
  const h = isObj(card?.plan) && Array.isArray(card.plan.handoffs) ? card.plan.handoffs : [];
  return h.filter((x) => isObj(x) && PEOPLE.includes(x.to) && str(x.at));
}

export function handoffPatch(card, { from, to, note, tab }, now = new Date().toISOString()) {
  const t = str(note);
  if (!PEOPLE.includes(to) || !t) return null;
  const plan = isObj(card?.plan) ? card.plan : {};
  const entry = { from: PEOPLE.includes(from) ? from : null, to, note: t, at: now, ...(ANY_TAB.has(tab) ? { tab } : {}) };
  return { owner: to, plan: { ...plan, handoffs: [...handoffsOf(card), entry] } };
}

export function handoffNotice(card, { from, to, note }) {
  const title = str(card?.title) || "a post";
  return {
    target_user: to,
    source_user: PEOPLE.includes(from) ? from : null,
    type: "content_handoff",
    title: `${nameOf(from)} passed "${title}" to you`,
    body: str(note),
    link: "Sales & Marketing › Content",
    payload: { piece_id: card?.id || null },
  };
}

const fmt = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); };
export const handoffLine = (h) => [`${nameOf(h.from)} → ${nameOf(h.to)}`, fmt(h.at)].filter(Boolean).join(" · ");
