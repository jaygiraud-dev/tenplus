import { useEffect, useState } from "react";
import { Card, Tile, TileRow, Pill, Flag, NUM } from "../ui";
import MoreInfo from "../MoreInfo";
import { marginSource } from "../../lib/distributorEcon";
import { DISTRIBUTOR_GROUPS } from "../../lib/stateRules";

const money = (n) => (n == null || isNaN(n) ? "—" : `$${Number(n).toFixed(2)}`);
const pct = (n) => (n == null || isNaN(n) ? "—" : `${Number(n).toFixed(1)}%`);

export default function DistributorLane({ C, channel, stack, states, targetGm, quote, onTarget, onQuote }) {
  const src = marginSource(quote);
  const [t, setT] = useState(String(targetGm ?? ""));
  const [q, setQ] = useState(quote || "");
  useEffect(() => setT(String(targetGm ?? "")), [targetGm]);
  useEffect(() => setQ(quote || ""), [quote]);
  const inp = { background: C.inset || C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: "6px 9px", color: C.text, fontSize: 14, outline: "none", fontFamily: "inherit", boxSizing: "border-box" };
  const label = { fontSize: 13, fontWeight: 700, color: C.text2 || C.muted, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" };

  const commitTarget = () => {
    const n = parseFloat(t);
    if (!(n >= 0 && n < 100)) { setT(String(targetGm ?? "")); return; }
    if (n !== Number(targetGm)) onTarget(n);
  };
  const [, setTick] = useState(0);
  const floorKey = stack ? `tenplus_dist_floor_ok:${money(stack.tenplusPrice)}|${money(stack.floor)}` : "";
  const commitQuote =() => { const v = q.trim(); if (v !== (quote || "").trim()) onQuote(v || null); };

  return (
    <Card C={C} id="distributor-lane" title="Distributors via KeyTrax" style={{ marginBottom: 24 }}
      right={<Pill C={C} tone={src.assumption ? "amber" : "teal"}>{src.label}</Pill>}>
      <MoreInfo style={{ fontSize: 13, color: C.muted, marginBottom: 12 }}>
        KeyTrax connects brands to beer and liquor distributors: TenPlus uploads its COA and label, KeyTrax checks each state, and a distributor places its PO with TenPlus through the platform. Three tiers off the {channel?.pack || "pack"} shelf price: the retailer keeps its margin, the distributor its margin, and TenPlus is paid what's left (less KeyTrax's fee, the row's Commission). Edit the margins on the "{channel?.name}" row above. The floor is the lowest price per can to a distributor that keeps TenPlus's target gross margin over the blended COGS/can (Production Planner's cost + inbound freight).
      </MoreInfo>
      {!stack ? (
        <div style={{ fontSize: 14, color: C.muted }}>No pack price or COGS for this lane yet.</div>
      ) : (
        <>
          <TileRow min={180} style={{ marginBottom: 16 }}>
            <Tile C={C} value={money(stack.shelf)} unit="/ can" label="Shelf price" sub={`Retailer keeps ${pct(stack.retailerMarginPct)}`} />
            <Tile C={C} value={money(stack.retailerPays)} unit="/ can" label="Retailer pays" sub={`Distributor keeps ${pct(stack.distributorMarginPct)}`} />
            <Tile C={C} tone={stack.belowFloor ? "rose" : "teal"} value={money(stack.tenplusPrice)} unit="/ can" label="TenPlus's price"
              sub={`Your margin ${pct(stack.tenplusGmPct)}${stack.commissionPct ? ` after ${pct(stack.commissionPct)} fee` : ""}`} />
            <Tile C={C} tone="gold" value={money(stack.floor)} unit="/ can" label="Floor price"
              sub={`${pct(stack.targetGmPct)} margin over ${money(stack.cogs)} COGS${stack.headroom != null ? ` · ${stack.headroom >= 0 ? "+" : "−"}${money(Math.abs(stack.headroom))} headroom` : ""}`} />
          </TileRow>
          {stack.belowFloor && !hidden(floorKey) && (
            <Flag C={C} tone="rose" style={{ marginBottom: 12 }} onDismiss={() => { hide(floorKey); setTick((x) => x + 1); }}>
              <span data-below-floor>At these margins TenPlus's price is under the floor{stack.shelfAtFloor != null ? ` — the shelf would need ${money(stack.shelfAtFloor)} a can` : ""}.</span>
            </Flag>
          )}
          <div style={{ display: "flex", gap: 20, flexWrap: "wrap", marginBottom: 18 }}>
            <label style={label}>Target margin
              <input aria-label="Target gross margin for distributors" type="number" min="0" max="99" step="1" value={t}
                onChange={(e) => setT(e.target.value)} onBlur={commitTarget} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                style={{ ...inp, width: 70, textAlign: "right", ...NUM }} />%
            </label>
            <label style={{ ...label, flex: "1 1 260px" }}>Distributor margin quoted by
              <input aria-label="Who quoted the distributor margin" value={q} placeholder="Nobody yet — an assumption"
                onChange={(e) => setQ(e.target.value)} onBlur={commitQuote} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                style={{ ...inp, flex: 1, minWidth: 180 }} />
            </label>
          </div>
        </>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>Where a distributor may put it on a shelf</div>
        {(states || []).map((s) => <StateGate key={s.line} C={C} s={s} />)}
      </div>
    </Card>
  );
}

function hidden(key) { try { return !!key && localStorage.getItem(key) === "1"; } catch { return false; } }
function hide(key) { try { localStorage.setItem(key, "1"); } catch {  } }

function StateGate({ C, s }) {
  const shown = DISTRIBUTOR_GROUPS.filter((g) => g.key !== "reverify" || s.counts.reverify);
  return (
    <details data-gate={s.line} style={{ background: C.inset || C.bg, border: `1px solid ${C.border}`, borderRadius: 12, padding: "10px 14px" }}>
      <summary style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 15, color: C.text }}>
        <b>{s.line}</b><span style={{ color: C.muted, fontSize: 13 }}>{s.line === "HYDRATION" ? "kava" : "kratom · launch not decided"}</span>
        {shown.map((g) => <Pill key={g.key} C={C} tone={s.counts[g.key] ? g.tone : undefined}>{s.counts[g.key]} {g.label}</Pill>)}
      </summary>
      {s.total === 0 ? <div style={{ fontSize: 14, color: C.muted, marginTop: 8 }}>No state rules on file.</div> : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
          {shown.map((g) => s.groups[g.key].length > 0 && (
            <div key={g.key} style={{ fontSize: 14, color: C.text }}>
              <div style={{ fontWeight: 700, marginBottom: 2 }}>{g.key === "reverify" ? "Re-verify (past review — not shown as ok)" : g.label[0].toUpperCase() + g.label.slice(1)}</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px" }}>
                {s.groups[g.key].map((e) => (
                  <span key={e.state} title={e.note || undefined} style={{ ...NUM }}>
                    {e.state}{e.was ? ` (was ${e.was})` : ""}{e.stale ? " · re-verify" : ""}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </details>
  );
}
