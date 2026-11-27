import { tone, Pill } from "../ui";
import MoreInfo from "../MoreInfo";
import { accountCompliance } from "../../lib/stateRules";

const day = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—");
const PILL = { rose: "Not sold here", amber: "Check first", teal: "OK", grey: "Nothing on file" };

export default function StateRulesCard({ C, rule, state, accountType }) {
  const st = String(state || "").trim().toUpperCase();
  if (!st) return null;
  const parts = accountCompliance(rule, accountType);
  const stale = parts.some((p) => p.stale);
  return (
    <div data-testid="state-rules" style={{ background: C.inset || C.bg, border: `1px solid ${C.border}`, borderRadius: 12, padding: "12px 14px", display: "grid", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 15, fontWeight: 700, color: C.text }}>State rules · {st}</span>
        <span style={{ fontSize: 12.5, color: stale ? tone(C, "amber").fg : C.muted }}>
          {rule ? (stale ? `Re-verify — review was due ${day(rule.next_review)}` : `verified ${day(rule.verified_at)}`) : "no rules on file for this state"}
        </span>
        <MoreInfo inline style={{ fontSize: 12.5, color: C.muted }}>
          What INSPIRE (kratom) and HYDRATION (kava) may do in this state for this kind of outlet, from the state rules table. Not legal advice: every row carries the date it was checked and a review date. The rules as they stood when this file opened are in its activity log.
        </MoreInfo>
      </div>
      {rule && parts.map((p) => (
        <div key={p.line} style={{ display: "grid", gap: 4 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <Pill C={C} tone={p.tone === "grey" ? undefined : p.tone}>{PILL[p.tone]}</Pill>
            <span style={{ fontSize: 14, fontWeight: 700, color: C.text }}>{p.headline}</span>
          </div>
          {p.bullets.length > 0 && (
            <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 2 }}>
              {p.bullets.map((b) => <li key={b} style={{ fontSize: 13.5, color: C.text2 || C.muted, lineHeight: 1.45 }}>{b}</li>)}
            </ul>
          )}
        </div>
      ))}
      {rule && (rule.sources || []).length > 0 && (
        <div style={{ fontSize: 12.5, color: C.muted, display: "flex", gap: 10, flexWrap: "wrap" }}>
          Sources:
          {rule.sources.map((s) => <a key={s.url} href={s.url} target="_blank" rel="noreferrer" style={{ color: C.muted }}>{s.title || s.url}</a>)}
        </div>
      )}
    </div>
  );
}
