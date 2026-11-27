import { useEffect, useMemo, useState } from "react";
import { Pill, tone } from "../ui";
import MoreInfo from "../MoreInfo";
import { rollup, splitText, typeLabel, CASE_CANS } from "../../lib/lineInterest";
import { loadInterest, watchInterest } from "../../lib/lineInterestData";

const casesText = (n) => `${Number.isInteger(n) ? n : n.toFixed(1)}`;

export default function SecondDrinkInterest({ C, supabase }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => loadInterest(supabase).then((d) => alive && setData(d), (e) => alive && setErr(e.message || String(e)));
    load();
    const stop = watchInterest(supabase, load);
    return () => { alive = false; stop(); };
  }, [supabase]);
  const R = useMemo(() => (data ? rollup(data.rows, data.accounts, { rules: data.rules, lines: ["inspire", "upbeat", "blue_lotus"] }) : null), [data]);

  if (err) return <div role="alert" style={{ fontSize: 13.5, color: tone(C, "rose").fg }}>{err}</div>;
  if (!R) return null;
  const shown = ["inspire", "upbeat", ...(R.blue_lotus.accounts || R.blue_lotus.notInterested ? ["blue_lotus"] : [])];
  return (
    <div data-testid="second-drink-interest" style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 15, fontWeight: 700, color: C.text }}>Retailer interest</span>
        <span style={{ fontSize: 13, color: C.text2 }}>What retailers said about the sample cans. Retailer interest, not a decision.</span>
        <MoreInfo inline style={{ fontSize: 12.5, color: C.text2 }}>
          Each account's answer is recorded on its file (Retail › Accounts › Interest in other lines) or from a chat with scripts/line-interest.mjs. Interested counts both "interested" and "would pre-order". Cases are 24-can cases. An account in a state where INSPIRE can't be sold is listed but never counted.
        </MoreInfo>
      </div>
      {data.missing && <div style={{ fontSize: 13.5, color: C.text2 }}>Not set up yet — the line interest table hasn't been created.</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 10 }}>
        {shown.map((k) => {
          const L = R[k];
          return (
            <div key={k} data-line={k} style={{ background: C.inset, border: `1px solid ${C.border}`, borderRadius: 12, padding: "12px 14px", display: "grid", gap: 8, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 800, color: C.text }}>{L.label}</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
                <Num C={C} n={L.accounts} label="interested" />
                <Num C={C} n={L.wouldPreorder} label="would pre-order" />
                <Num C={C} n={casesText(L.cases)} label={L.cases ? `cases · ${L.cases * CASE_CANS} cans` : "cases"} />
              </div>
              {L.accounts > 0 && (
                <div style={{ fontSize: 13, color: C.text2, lineHeight: 1.5 }}>
                  <div>By state: {splitText(L.byState).join(" · ")}</div>
                  <div>By type: {splitText(L.byType, typeLabel).join(" · ")}</div>
                </div>
              )}
              {L.notInterested > 0 && <div style={{ fontSize: 13, color: C.text2 }}>{L.notInterested} not interested</div>}
              {(L.blocked.length > 0 || L.check.length > 0) && (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {L.blocked.map((b) => <Pill key={b.account_id} C={C} tone="rose">{b.name} · {b.label} — not counted</Pill>)}
                  {L.check.map((b) => <Pill key={b.account_id} C={C} tone="amber">{b.name} · {b.label}</Pill>)}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Num({ C, n, label }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 22, fontWeight: 800, color: C.text, fontVariantNumeric: "tabular-nums" }}>{n}</div>
      <div style={{ fontSize: 12.5, color: C.text2 }}>{label}</div>
    </div>
  );
}
