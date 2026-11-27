
export const VERDICT_TONES = ["teal", "amber", "rose"];

export const COMPARE_ROWS = [
  { key: "federal",  label: "Federal scheduling" },
  { key: "states",   label: "State bans" },
  { key: "gras",     label: "Food safety (GRAS) basis" },
  { key: "evidence", label: "Human evidence" },
  { key: "slot",     label: "TenPlus slot" },
];

const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === "string" ? v.trim() : "");
const strs = (v) => arr(v).map(str).filter(Boolean);

export function normResearch(r) {
  if (!r || typeof r !== "object" || Array.isArray(r)) return null;
  const verdict = r.verdict && typeof r.verdict === "object"
    ? { label: str(r.verdict.label), tone: VERDICT_TONES.includes(r.verdict.tone) ? r.verdict.tone : null }
    : null;
  const out = {
    as_of: str(r.as_of),
    source: str(r.source),
    subject: str(r.subject),
    verdict: verdict && verdict.label ? verdict : null,
    bottom_line: str(r.bottom_line),
    sections: arr(r.sections)
      .map((s) => ({ title: str(s?.title), items: strs(s?.items) }))
      .filter((s) => s.title && s.items.length),
    actions: strs(r.actions),
    questions: strs(r.questions),
    sources: strs(r.sources),
    compare: r.compare && typeof r.compare === "object" && !Array.isArray(r.compare) ? r.compare : null,
  };
  const empty = !out.bottom_line && !out.sections.length && !out.actions.length && !out.questions.length;
  return empty ? null : out;
}

export function researchByLine(rows) {
  const out = {};
  for (const row of arr(rows)) {
    const r = normResearch(row?.spec?.regulatory);
    if (row?.line && r) out[row.line] = r;
  }
  return out;
}

export function comparison(byLine, lines, currentKey) {
  const cols = arr(lines)
    .filter((l) => byLine?.[l.key]?.compare)
    .map((l) => ({ key: l.key, name: l.name, subject: byLine[l.key].subject || l.name, current: l.key === currentKey }));
  if (cols.length < 2) return null;
  const rows = COMPARE_ROWS.map((r) => ({
    ...r,
    cells: cols.map((c) => str(byLine[c.key].compare[r.key]) || "—"),
  }));
  return { cols, rows };
}

export function fmtAsOf(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(iso));
  if (!m) return str(iso);
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${MON[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`;
}
