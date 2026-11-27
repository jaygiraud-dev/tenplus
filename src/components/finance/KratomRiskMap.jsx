import { useState } from "react";
import { Pill, tone } from "../ui";
import MoreInfo from "../MoreInfo";
import { riskMap, RISK_GROUPS, complianceFor, ruleFor, CHANNELS } from "../../lib/stateRules";
import { STATE_PATHS, STATE_VIEWBOX } from "../../lib/usStatePaths";

const LEVEL_TONE = { ok: "teal", caution: "amber", blocked: "rose" };

export default function KratomRiskMap({ C, rules = [], head }) {
  const [pick, setPick] = useState(null);
  const [hover, setHover] = useState(null);
  const m = riskMap(rules);
  const shown = hover || pick;
  const rule = shown ? ruleFor(rules, shown) : null;
  const offMap = Object.keys(m.states).filter((s) => !STATE_PATHS[s]).sort();
  const grey = C.mode === "light" ? "rgba(11,31,48,0.08)" : "rgba(255,255,255,0.09)";
  const fill = (st) => {
    const s = m.states[st];
    if (!s || s.tone === "grey") return grey;
    return tone(C, s.tone).dot;
  };
  const swatch = (g) => (g.tone === "grey" ? grey : tone(C, g.tone).dot);
  const choose = (st) => setPick((p) => (p === st ? null : st));

  return (
    <div data-testid="kratom-risk-map" style={{ marginBottom: 14 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <div style={head("Kratom risk map", C.muted)}>Kratom risk map</div>
        {m.stale.length > 0 && <Pill C={C} tone="amber">Re-verify {m.stale.length}: {m.stale.join(", ")}</Pill>}
        <MoreInfo inline style={{ fontSize: 12.5, color: C.muted }}>
          Where INSPIRE could and couldn't sell, from the state rules table (not legal advice). HYDRATION is kava and isn't affected. Hover or tap a state for its rules; the same rows decide the account files, retail outreach and the site's no-ship list.
        </MoreInfo>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "12px 24px", alignItems: "start" }}>
        <div>
          <svg viewBox={STATE_VIEWBOX} style={{ width: "100%", maxWidth: 640, height: "auto", display: "block" }} role="img" aria-label="Kratom drink status by state" onMouseLeave={() => setHover(null)}>
            {Object.entries(STATE_PATHS).map(([st, d]) => (
              <path key={st} d={d} data-state={st} onMouseEnter={() => setHover(st)} onClick={() => choose(st)}
                style={{ fill: fill(st), fillOpacity: m.states[st]?.faint ? 0.4 : 1, stroke: shown === st ? C.text : C.card, strokeWidth: shown === st ? 2.5 : 1.2, cursor: "pointer", transition: "stroke 120ms" }}>
                <title>{st} · {m.states[st]?.label || "No state rules on file"}</title>
              </path>
            ))}
          </svg>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 16px", marginTop: 6, fontSize: 13, color: C.text2 || C.muted }}>
            {RISK_GROUPS.map((g) => (
              <span key={g.key} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <span style={{ width: 12, height: 12, borderRadius: 3, background: swatch(g), opacity: g.faint ? 0.4 : 1, display: "inline-block" }} />
                {g.label} · {m.counts[g.key]}
              </span>
            ))}
          </div>
          {offMap.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginTop: 8, fontSize: 13, color: C.muted }}>
              Not drawn:
              {offMap.map((st) => (
                <button key={st} onClick={() => choose(st)} style={{ background: pick === st ? C.inset : "none", border: "1px solid " + C.border, borderRadius: 999, padding: "2px 10px", color: C.text, font: "inherit", fontSize: 12.5, cursor: "pointer" }}>
                  {st} · {m.states[st].label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div style={{ background: C.inset || C.bg, borderRadius: 10, padding: "12px 14px", minHeight: 120 }} data-testid="kratom-risk-state">
          {!rule && <div style={{ fontSize: 13.5, color: C.muted }}>Hover or tap a state to see its kratom rules.</div>}
          {rule && (() => {
            const s = m.states[shown] || {};
            const ch = ["onprem", "retail", "d2c"].map((c) => ({ c, ...complianceFor(rule, { line: "INSPIRE", channel: c }) }));
            const bullets = [...new Set(ch.flatMap((x) => x.bullets))];
            return (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
                  <span style={{ fontSize: 17, fontWeight: 800, color: C.text }}>{shown}</span>
                  <Pill C={C} tone={s.tone === "grey" ? undefined : s.tone}>{s.label}</Pill>
                  {s.stale && <Pill C={C} tone="amber">Re-verify</Pill>}
                  {pick === shown && <button onClick={() => setPick(null)} aria-label="Clear" style={{ marginLeft: "auto", background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14 }}>✕</button>}
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
                  {ch.map((x) => <Pill key={x.c} C={C} tone={LEVEL_TONE[x.level]}>{CHANNELS[x.c]} · {x.level || "—"}</Pill>)}
                </div>
                {bullets.length > 0 && <ul style={{ margin: 0, paddingLeft: 18 }}>{bullets.map((b) => <li key={b} style={{ fontSize: 13, color: C.text, lineHeight: 1.5 }}>{b}</li>)}</ul>}
                <div style={{ fontSize: 12.5, color: C.muted, marginTop: 6 }}>verified {String(rule.verified_at || "—").slice(0, 10)}{rule.next_review ? ` · review by ${String(rule.next_review).slice(0, 10)}` : ""}</div>
              </>
            );
          })()}
        </div>
      </div>
    </div>
  );
}
