const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const str = (v) => (typeof v === "string" ? v.trim() : "");
const FROM = new Set(["dylan", "claude", "line"]);

export function normGaps(input) {
  const list = Array.isArray(input) ? input : Array.isArray(input?.gaps) ? input.gaps : [];
  const seen = new Set();
  return list.filter(isObj).map((g) => ({ n: Number(g.n), line: str(g.line).slice(0, 400), wanted: str(g.wanted).slice(0, 200), from: FROM.has(g.from) ? g.from : "line" }))
    .filter((g) => Number.isInteger(g.n) && g.n > 0 && !seen.has(g.n) && seen.add(g.n)).sort((a, b) => a.n - b.n);
}
export const gapKey = (g) => `${g.n}|${str(g.wanted).toLowerCase()}`;
export function gapsPatch(plan, gaps, at = new Date().toISOString()) {
  const p = isObj(plan) ? plan : {};
  const build = isObj(p.build) ? p.build : {};
  return { ...p, build: { ...build, broll_gaps: normGaps(gaps), broll_gaps_at: at } };
}
export function dismissGapPatch(plan, gap) {
  const p = isObj(plan) ? plan : {};
  const build = isObj(p.build) ? p.build : {};
  const cur = Array.isArray(build.broll_gaps_dismissed) ? build.broll_gaps_dismissed : [];
  const k = gapKey(gap);
  if (cur.includes(k)) return null;
  return { ...p, build: { ...build, broll_gaps_dismissed: [...cur, k] } };
}
export function openGaps(card) {
  const build = isObj(card?.plan?.build) ? card.plan.build : {};
  const gone = new Set(Array.isArray(build.broll_gaps_dismissed) ? build.broll_gaps_dismissed : []);
  return normGaps(build.broll_gaps).filter((g) => !gone.has(gapKey(g)));
}
export const gapText = (g) => `No clip for line ${g.n}${str(g.wanted) ? ` · wanted: ${str(g.wanted).replace(/\.$/, "")}` : ""}`;
