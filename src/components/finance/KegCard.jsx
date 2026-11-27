
import { useEffect, useState } from "react";
import { Pill } from "../ui";
import MoreInfo from "../MoreInfo";
import { loadKegCosting, saveKegFormat } from "../../lib/kegsData";
import { flavorLabel } from "../../lib/bom";
import { VENDOR_NAME } from "../../lib/vendorLeads";

const FIELDS = [
  { k: "volume_l", label: "Keg size", unit: "L", step: "0.5", min: 1 },
  { k: "serving_oz", label: "Pour", unit: "oz", step: "0.5", min: 1 },
  { k: "loss_pct", label: "Lost in the line", unit: "%", step: "1", min: 0 },
];

export default function KegCard({ C, supabase, card, lbl, money }) {
  const [d, setD] = useState(null);
  const [buf, setBuf] = useState({});
  const [err, setErr] = useState(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    loadKegCosting(supabase).then((r) => { if (alive) setD(r); }).catch((e) => { if (alive) setErr(e.message || String(e)); });
    return () => { alive = false; };
  }, [supabase, tick]);

  if (err) return <div style={{ ...card, marginBottom: 16, color: C.red }}>Couldn’t load keg costing: {err}</div>;
  if (!d) return <div style={{ ...card, marginBottom: 16, color: C.muted }}>Loading kegs…</div>;

  const keg = d.format, cost = d.cost, vendor = VENDOR_NAME[cost.vendor] || cost.vendor || "the co-packer";
  const commit = async (k, raw) => {
    setBuf((b) => { const n = { ...b }; delete n[k]; return n; });
    const v = parseFloat(raw);
    if (!Number.isFinite(v) || v === Number(keg[k])) return;
    if (k !== "loss_pct" && !(v > 0)) return;
    if (k === "loss_pct" && (v < 0 || v >= 100)) return;
    const { error } = await saveKegFormat(supabase, keg.id, { [k]: v });
    if (error) setErr(error.message); else setTick((t) => t + 1);
  };
  const priceText = (p) => (p.known ? money(p.price) + (p.estimate ? " (estimate)" : "") : "to be confirmed");
  const mono = { fontFamily: "JetBrains Mono, monospace" };
  const inputStyle = { width: 64, textAlign: "right", background: C.card, border: `1px solid ${C.border}`, borderRadius: 5, padding: "6px 8px", color: C.text, ...mono, fontSize: 14, fontWeight: 700, outline: "none" };

  return (
    <div data-keg-card style={{ ...card, marginBottom: 16 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        <div style={lbl}>Kegs — {keg.label}, {keg.line} uncarbonated, for kava bars</div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {!cost.kegPrice.known && <Pill C={C} tone="amber">Keg price to be confirmed</Pill>}
          {!cost.fillPrice.known && <Pill C={C} tone="amber">Fill fee to be confirmed</Pill>}
          {d.interested.length > 0 && <Pill C={C} tone="teal">{d.interested.length} account{d.interested.length === 1 ? "" : "s"} interested</Pill>}
        </div>
      </div>
      {d.notSetUp && <div style={{ fontSize: 13, color: C.amber, marginBottom: 10 }}>The keg_formats table isn’t set up yet — showing the default 20 L keg.</div>}

      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 14 }}>
        {FIELDS.map((f) => (
          <label key={f.k} style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ fontSize: 12, color: C.muted }}>{f.label}</span>
            <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <input type="text" inputMode="decimal" aria-label={f.label} disabled={d.notSetUp}
                value={buf[f.k] !== undefined ? buf[f.k] : String(keg[f.k])}
                onChange={(e) => setBuf((b) => ({ ...b, [f.k]: e.target.value }))}
                onFocus={(e) => e.target.select()}
                onBlur={(e) => commit(f.k, e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                style={inputStyle} />
              <span style={{ color: C.muted, fontSize: 14 }}>{f.unit}</span>
            </span>
          </label>
        ))}
        <div style={{ fontSize: 13, color: C.text2, display: "flex", flexDirection: "column", gap: 3 }}>
          <span>Keg from {vendor}: <b style={{ color: C.text }}>{priceText(cost.kegPrice)}</b>{keg.trips > 1 ? ` ÷ ${keg.trips} trips` : ""}</span>
          <span>Filling fee: <b style={{ color: C.text }}>{priceText(cost.fillPrice)}</b> a keg</span>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14 }}>
        {cost.rows.map((r) => (
          <div key={r.sku.id} style={{ ...card, background: C.bg }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <span style={{ fontSize: 16, fontWeight: 800, color: C.text }}>{flavorLabel(r.sku)} {keg.line}</span>
              <span style={{ fontSize: 13, color: C.muted }}>{r.servings} pours of {keg.serving_oz} oz</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, fontSize: 13 }}>
              <div><span style={{ color: C.muted }}>Liquid / L</span><br /><b style={{ color: C.text, ...mono }}>{money(r.liquidPerL)}</b></div>
              <div><span style={{ color: C.muted }}>Liquid / keg</span><br /><b style={{ color: C.text, ...mono }}>{money(r.liquid)}</b></div>
              <div><span style={{ color: C.muted }}>Cost / keg</span><br /><b style={{ color: r.complete ? C.text : C.amber, ...mono }}>{r.complete ? money(r.perKeg) : `${money(r.knownPerKeg)} + keg + fill`}</b></div>
              <div><span style={{ color: C.muted }}>Cost / pour</span><br /><b style={{ color: r.complete ? C.text : C.amber, ...mono }}>{r.complete ? money(r.perServing) : `${money(r.knownPerServing)} + keg + fill`}</b></div>
              <div><span style={{ color: C.muted }}>Kavalactones / pour</span><br /><b style={{ color: C.text, ...mono }}>{Math.round(r.kavaMg)} mg</b></div>
              <div><span style={{ color: C.muted }}>Same liquid in a can</span><br /><b style={{ color: C.text, ...mono }}>{money(r.liquidPerCan)}</b></div>
            </div>
            {r.unpriced.length > 0 && <div style={{ fontSize: 12.5, color: C.amber, marginTop: 8 }}>Not priced: {r.unpriced.join(", ")}</div>}
          </div>
        ))}
      </div>
      <MoreInfo style={{ fontSize: 13, color: C.muted, marginTop: 12 }}>
        A keg is a pack of the HYDRATION SKUs — the same formula, not carbonated. Liquid = the BOM per litre at the price tier the current run’s order reaches, with nothing that isn’t in the liquid (no can, end, handle, tray or pallet). The keg and the filling fee are Good Spring’s vendor_prices rows (KEG-DISP-20L, KEG-FILL); until they’re quoted the cost per keg shows the liquid plus “keg + fill”. A pour of 12 oz carries what a can carries: 200 mg kavalactones. Not in it yet: a keg-only batch’s $150 batch fee (kegs filled from a can run’s batch carry none), freight, and a returnable keg’s deposit and cleaning. Kava bars’ price per pour is set on Retail › Channel economics (“Kava bars — keg”).
      </MoreInfo>
    </div>
  );
}
