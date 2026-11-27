import { roundTiers, tierFill, openTier, tierDilution, SEED_TIERS, closeByTentative } from "../../lib/safeTiers";
import MoreInfo from "../MoreInfo";

const fmt$ = (n) => (n == null ? "—" : "$" + Math.round(Number(n) || 0).toLocaleString());
const fmtM = (n) => (n == null ? "—" : n >= 1e6 ? "$" + (n / 1e6).toFixed(n % 1e6 ? 2 : 0).replace(/\.?0+$/, "") + "M" : fmt$(n));

export default function SafeTiers({ S, round, investors = [], today, onChange, production = null }) {
  const { C, iS, lbl, mono, bG } = S;
  const tiers = roundTiers(round);
  const edit = typeof onChange === "function";
  const raw = Array.isArray(round?.terms?.tiers) ? round.terms.tiers : [];
  const setTier = (i, patch) => onChange(raw.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  const addTier = () => onChange([...raw, { name: `Tier ${raw.length + 1}`, size: null, valuation_cap: null, discount_pct: null, mfn: false, close_by: null, opens: "" }]);
  const removeTier = (i) => onChange(raw.filter((_, j) => j !== i));

  if (!tiers.length) {
    return edit ? (
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10 }}>
        <button onClick={() => onChange(SEED_TIERS.map((t) => ({ ...t })))} style={bG}>Use tiers</button>
        <MoreInfo inline>One cap for everyone, or steps: the first money in gets a lower cap and a bigger discount, later money a higher cap. "Use tiers" starts from the Seed plan — $200K at $4.5M / 20% + MFN until Run 1 is filled, $300K at $5.5M / 15% until it ships and sells, $500K at $7M / 10%. Step the price on events an investor can check, not bare dates.</MoreInfo>
      </div>
    ) : null;
  }

  const fill = tierFill(tiers, investors);
  const tentTip = production ? `Run 1's production date${production.date ? ` (${production.date})` : ""} isn't confirmed by ${production.copacker || "the co-packer"} yet` : "";
  const tentative = (t) => closeByTentative(t, production) && <span title={tentTip} style={{ fontSize: 12, color: C.amber || C.yellow }}>{edit ? "tentative" : " · tentative"}</span>;
  const open = openTier(tiers, investors, today);
  const dil = tierDilution(tiers);
  const cell = { ...iS, width: "100%", padding: "4px 6px", fontSize: 13 };
  const cols = edit ? "22px 1.2fr 110px 120px 70px 44px 132px 1.3fr 130px 18px" : "22px 1.2fr 100px 90px 70px 44px 100px 1.3fr 150px";
  const head = ["", "Tier", "Size $", "Cap $", "Disc %", "MFN", "Close by", "Opens · ends", "Committed"];

  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginBottom: 6 }}>
        <div style={{ ...lbl, marginBottom: 0 }}>Tiers · {fmt$(dil.raised)}</div>
        <span style={{ fontSize: 12.5, color: C.muted }}>
          {dil.pct > 0 ? `${dil.pct.toFixed(1)}% dilution if full · blended cap ${fmtM(dil.blendedCap)}` : ""}
          {open ? ` · open now: ${open.n}. ${open.name}` : " · no tier open"}
        </span>
        <MoreInfo inline>Post-money SAFE: each tier owns its size ÷ its cap, and they add up. A tier fills with committed money (Docs &amp; wire, Funded) in it; the open tier is the first that isn't full or past its close-by. Each investor's tier is set in their drawer on Raise › Board — the terms they signed. A blank expected close follows their tier's close-by.</MoreInfo>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: cols, gap: 6, fontSize: 12, color: C.muted, fontWeight: 700, padding: "0 4px 4px" }}>
        {head.map((h, i) => <span key={i} style={{ textAlign: i >= 2 && i <= 4 ? "right" : "left" }}>{h}</span>)}
        {edit && <span />}
      </div>
      {fill.map((t, i) => {
        const isOpen = open && open.n === t.n;
        const closed = !t.full && t.close_by && today && t.close_by < today;
        const pct = t.size > 0 ? Math.min(100, (t.committed / t.size) * 100) : 0;
        const tone = t.full ? C.green : isOpen ? C.yellow : C.muted;
        return (
          <div key={i} style={{ display: "grid", gridTemplateColumns: cols, gap: 6, alignItems: "center", padding: "4px", fontSize: 13, borderTop: "1px solid " + C.border, background: isOpen ? (C.inset || "transparent") : "transparent", opacity: closed ? 0.6 : 1 }}>
            <span style={{ fontWeight: 700, color: tone }}>{t.n}</span>
            {edit ? <input value={raw[i]?.name ?? ""} onChange={(e) => setTier(i, { name: e.target.value })} style={{ ...cell, fontWeight: 700 }} />
              : <span style={{ fontWeight: 700 }}>{t.name}{isOpen && <span style={{ color: C.yellow, fontSize: 12 }}> · open now</span>}{t.full && <span style={{ color: C.green, fontSize: 12 }}> · full</span>}{closed && <span style={{ fontSize: 12 }}> · closed</span>}</span>}
            {edit ? <input type="number" value={raw[i]?.size ?? ""} onChange={(e) => setTier(i, { size: e.target.value === "" ? null : Number(e.target.value) })} style={{ ...cell, textAlign: "right", ...mono }} />
              : <span style={{ textAlign: "right", ...mono }}>{fmt$(t.size)}</span>}
            {edit ? <input type="number" value={raw[i]?.valuation_cap ?? ""} onChange={(e) => setTier(i, { valuation_cap: e.target.value === "" ? null : Number(e.target.value) })} style={{ ...cell, textAlign: "right", ...mono }} />
              : <span style={{ textAlign: "right", ...mono }}>{fmtM(t.valuation_cap)}</span>}
            {edit ? <input type="number" value={raw[i]?.discount_pct ?? ""} onChange={(e) => setTier(i, { discount_pct: e.target.value === "" ? null : Number(e.target.value) })} style={{ ...cell, textAlign: "right", ...mono }} />
              : <span style={{ textAlign: "right", ...mono }}>{t.discount_pct == null ? "—" : t.discount_pct + "%"}</span>}
            {edit ? <input type="checkbox" checked={!!raw[i]?.mfn} onChange={(e) => setTier(i, { mfn: e.target.checked })} />
              : <span>{t.mfn ? "✓" : ""}</span>}
            {edit ? <span style={{ display: "flex", flexDirection: "column", gap: 2 }}><input type="date" value={raw[i]?.close_by || ""} onChange={(e) => setTier(i, { close_by: e.target.value || null })} style={cell} />{tentative(t)}</span>
              : <span>{t.close_by || "—"}{tentative(t)}</span>}
            {edit ? <input value={raw[i]?.opens ?? ""} onChange={(e) => setTier(i, { opens: e.target.value })} placeholder="what opens / ends it" style={cell} />
              : <span style={{ color: C.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={t.opens}>{t.opens}</span>}
            <div title={`${fmt$(t.committed)} committed of ${fmt$(t.size)}${t.pipeline ? ` · ${fmt$(t.pipeline)} in talks` : ""}`}>
              <div style={{ fontSize: 12, ...mono, color: t.committed ? C.text : C.muted }}>{fmt$(t.committed)}{t.pipeline ? <span style={{ color: C.muted }}> + {fmt$(t.pipeline)}</span> : null}</div>
              <div style={{ height: 4, background: C.border, borderRadius: 2, marginTop: 2 }}><div style={{ width: pct + "%", height: 4, borderRadius: 2, background: t.full ? C.green : C.yellow }} /></div>
            </div>
            {edit && <button onClick={() => removeTier(i)} title="Delete this tier" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13.5, opacity: 0.45, padding: 0 }}>✕</button>}
          </div>
        );
      })}
      {edit && <div style={{ marginTop: 6 }}><button onClick={addTier} style={bG}>+ Tier</button></div>}
    </div>
  );
}
