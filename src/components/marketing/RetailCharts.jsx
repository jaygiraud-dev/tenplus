import { useMemo, useState } from "react";
import { Card, accent } from "../ui";
import { CHANNEL_GROUPS, GROUP_BY_KEY, channelCounts, stateMix, groupColor, channelOf, pct } from "../../lib/retailCharts";


const KEY = "tenplus_retail_charts_open";
const readOpen = () => { try { return localStorage.getItem(KEY) !== "0"; } catch { return true; } };

export default function RetailCharts({ C, base, channel, setChannel, state, setState }) {
  const [open, setOpen] = useState(readOpen);
  const toggle = () => setOpen((v) => { try { localStorage.setItem(KEY, v ? "0" : "1"); } catch {  } return !v; });
  const mode = C.mode === "dark" ? "dark" : "light";

  const forChannels = useMemo(() => (state === "all" ? base : base.filter((a) => a.state === state)), [base, state]);
  const forStates = useMemo(() => (channel === "all" ? base : base.filter((a) => channelOf(a.account_type) === channel)), [base, channel]);
  const counts = useMemo(() => channelCounts(forChannels), [forChannels]);
  const mix = useMemo(() => stateMix(forStates, 8), [forStates]);
  const nStates = useMemo(() => new Set(base.map((a) => String(a.state || "").toUpperCase()).filter(Boolean)).size, [base]);

  const a = accent(C);
  const foldBtn = (
    <button onClick={toggle} aria-expanded={open} style={{ background: "none", border: `1px solid ${C.borderLight}`, borderRadius: 6, padding: "5px 10px", font: "inherit", fontSize: 13, color: C.muted, cursor: "pointer" }}>
      {open ? "▾ Hide charts" : "▸ Show charts"}
    </button>
  );

  if (!open) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
        {foldBtn}
        <span style={{ fontSize: 13, color: C.muted }}>{base.length.toLocaleString()} accounts · {nStates} states</span>
      </div>
    );
  }

  const max = Math.max(1, ...counts.map((r) => r.n));
  const maxState = Math.max(1, ...mix.rows.map((r) => r.total));
  const legend = CHANNEL_GROUPS.filter((g) => forStates.some((x) => channelOf(x.account_type) === g.key));
  const sub = { fontSize: 13, fontWeight: 700, color: C.text, margin: "0 0 10px" };
  const meta = { fontSize: 12.5, color: C.muted, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };
  const rowBtn = (on, dim) => ({
    display: "grid", alignItems: "center", gap: 10, width: "100%", padding: "4px 6px", margin: "0 -6px", background: on ? C.inset : "none",
    border: "none", borderRadius: 6, font: "inherit", textAlign: "left", cursor: "pointer", opacity: dim ? 0.45 : 1,
    outline: on ? `1px solid ${a.line || C.borderLight}` : "none",
  });

  return (
    <Card C={C} title="Where the accounts are" right={foldBtn} style={{ marginBottom: 14 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 24 }}>
        {}
        <div>
          <h3 style={sub}>Share by channel{state !== "all" ? ` · ${state}` : ""}</h3>
          {counts.length === 0 && <div style={{ fontSize: 13, color: C.muted }}>No accounts match.</div>}
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {counts.map((r) => {
              const on = channel === r.key;
              return (
                <button key={r.key} onClick={() => setChannel(on ? "all" : r.key)} title={`${r.label}: ${r.n.toLocaleString()} accounts (${pct(r.share)}). Click to ${on ? "clear" : "show only these"}.`}
                  style={{ ...rowBtn(on, channel !== "all" && !on), gridTemplateColumns: "minmax(110px, 160px) 1fr auto" }}>
                  <span style={{ fontSize: 13.5, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.label}</span>
                  <span style={{ height: 14, display: "flex" }}>
                    <span className="tv-fill" style={{ width: `${Math.max(1.5, (r.n / max) * 100)}%`, background: groupColor(r.key, mode), borderRadius: "0 4px 4px 0" }} />
                  </span>
                  <span style={meta}><b style={{ color: C.text, fontWeight: 700 }}>{r.n.toLocaleString()}</b> · {pct(r.share)}</span>
                </button>
              );
            })}
          </div>
        </div>

        {}
        <div>
          <h3 style={sub}>Channel mix, top {mix.rows.length} of {mix.states} states{channel !== "all" ? ` · ${GROUP_BY_KEY[channel]?.label}` : ""}</h3>
          {legend.length > 1 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px", marginBottom: 8 }}>
              {legend.map((g) => (
                <span key={g.key} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12.5, color: C.muted }}>
                  <span style={{ width: 9, height: 9, borderRadius: 2, background: groupColor(g.key, mode) }} />{g.label}
                </span>
              ))}
            </div>
          )}
          {mix.rows.length === 0 && <div style={{ fontSize: 13, color: C.muted }}>No accounts with a state.</div>}
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {mix.rows.map((r) => {
              const on = state === r.state;
              const tip = `${r.state}: ${r.total.toLocaleString()} accounts — ` + r.parts.map((p) => `${GROUP_BY_KEY[p.key].label} ${p.n}`).join(", ") + `. Click to ${on ? "clear" : "show only " + r.state}.`;
              return (
                <button key={r.state} onClick={() => setState(on ? "all" : r.state)} title={tip}
                  style={{ ...rowBtn(on, state !== "all" && !on), gridTemplateColumns: "34px 1fr auto" }}>
                  <span style={{ fontSize: 13.5, fontWeight: 700, color: C.text, fontFamily: "'JetBrains Mono', monospace" }}>{r.state}</span>
                  <span style={{ height: 14, display: "flex" }}>
                    <span className="tv-fill" style={{ width: `${Math.max(1.5, (r.total / maxState) * 100)}%`, display: "flex", gap: 2, borderRadius: "0 4px 4px 0", overflow: "hidden" }}>
                      {r.parts.map((p) => <span key={p.key} style={{ flex: p.n, background: groupColor(p.key, mode) }} />)}
                    </span>
                  </span>
                  <span style={meta}><b style={{ color: C.text, fontWeight: 700 }}>{r.total.toLocaleString()}</b></span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </Card>
  );
}
