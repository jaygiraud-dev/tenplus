
export const CAMPAIGN_SRC = "campaign";

export const CAMPAIGN_STEPS = [
  { key: "concept", name: "Concept and copy", ws: "brand", start: -35, end: -21,
    subs: ["Message and the line", "Copy for every piece", "How many pieces and who makes them"] },
  { key: "visuals", name: "Visuals and AI images", ws: "brand", start: -24, end: -10,
    subs: ["Photography or AI image prompts", "Feeling-first cut for Meta"] },
  { key: "creators", name: "Creator asks: brief, kits and posting dates", ws: "affiliates", start: -28, end: -7,
    subs: ["Brief: feeling-first, no claims", "Kits out", "Posting dates agreed"] },
  { key: "organic", name: "Organic posts: plan and schedule", ws: "brand", start: -14, end: "close" },
  { key: "email", name: "Email: write, design and schedule", ws: "brand", start: -14, end: -2 },
  { key: "press", name: "Press pitches", ws: "growth", start: -28, end: -7 },
  { key: "instore", name: "In-store: tastings, pop-ups and starter-pack sampling with the distributor's reps", ws: "events", start: -21, end: -7,
    subs: ["Which stores and which reps", "Tasting or pop-up dates agreed", "Starter-pack cases and sell sheets in place"] },
  { key: "ads", name: "Ads on what's working", ws: "growth", start: 0, end: "close",
    subs: ["Boost posts already beating the organic average", "Ads on the same topic"] },
];

export const CAMPAIGN_DATES = {
  black_friday: { label: "Black Friday", color: "#D7262B", launch: "2026-11-27", close: "2026-12-01", steps: ["concept", "email", "organic"] },
  holidays: { label: "Holidays", color: "#E2F74B", launch: "2026-12-02", close: "2026-12-24" },
  nye: { label: "NYE", color: "#7B61FF", launch: "2026-12-26", close: "2026-12-31" },
  dry_january: { label: "Dry January", color: "#2F8F4E", launch: "2027-01-01", close: "2027-01-31" },
  default_is_back: { label: "February push", color: "#6A6A7A", launch: "2027-02-01", close: "2027-02-05" },
  valentines: { label: "Valentine's", color: "#FF6B6B", launch: "2027-02-07", close: "2027-02-14" },
  spring_break: { label: "Spring break", color: "#4A9EFF", launch: "2027-03-01", close: "2027-03-31" },
};

export const defaultSteps = (campaign) => (CAMPAIGN_DATES[campaign]?.steps || CAMPAIGN_STEPS.map((s) => s.key)).slice();

export function dayMs(ymd) {
  const [y, m, d] = String(ymd).split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
}
const shift = (ms, days) => { const d = new Date(ms); d.setDate(d.getDate() + days); return d.getTime(); };

export const campaignTaskId = (campaign, launch, step) => `camp_${campaign}_${String(launch).replace(/-/g, "")}_${step}`;

export function campaignTasks({ campaign, label, launch, close, steps = defaultSteps(campaign), owner = "dylan", today = Date.now() }) {
  if (!campaign || !launch) return [];
  const L = dayMs(launch), E = close ? Math.max(dayMs(close), L) : L;
  const t0 = new Date(today); const T = new Date(t0.getFullYear(), t0.getMonth(), t0.getDate()).getTime();
  const name = label || campaign;
  return CAMPAIGN_STEPS.filter((s) => steps.includes(s.key)).map((s) => {
    let start = Math.max(shift(L, s.start), T);
    let end = s.end === "close" ? E : shift(L, s.end);
    if (end < start) end = start;
    if (start > end) start = end;
    return {
      step: s,
      row: {
        id: campaignTaskId(campaign, launch, s.key), ws: s.ws, name: `${name}: ${s.name}`,
        start, end, backlog: false, deps: [], crit: false, s: "todo", o: owner,
        n: (s.subs || []).map((x) => `□ ${x}`).join("\n"),
        src: CAMPAIGN_SRC, campaign, plan: "campaigns",
      },
    };
  });
}

export function alreadyPlanned(tasks, rows) {
  const have = new Set((tasks || []).map((t) => t && t.id));
  return new Set(rows.filter((r) => have.has(r.row.id)).map((r) => r.row.id));
}
