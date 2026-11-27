import { useEffect, useState } from "react";
import { Pill } from "../ui";
import MoreInfo from "../MoreInfo";
import { mitragynineChecks, openDecisions } from "../../lib/inspireSpec";
import { footerText, noShipList } from "../../lib/stateRules";
import KratomRiskMap from "./KratomRiskMap";

const sel = (C) => ({ background: C.inputBg || C.inset, color: C.text, border: "1px solid " + C.borderLight, borderRadius: 6, padding: "6px 8px", font: "inherit", fontSize: 13.5 });

export default function InspireSpec({ C, supabase, skus = [], bom = [], card, head }) {
  const [row, setRow] = useState(null);
  const [rules, setRules] = useState([]);
  const [owner, setOwner] = useState("");
  const [err, setErr] = useState(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      supabase.from("formulation_specs").select("*").eq("line", "inspire").maybeSingle(),
      supabase.from("state_rules").select("state,kratom_status,kratom_age_min,kratom_onprem,kratom_retail,kratom_d2c,beverage_format_ban,extract_ban,limits,seller_duties,local_bans,watch,verified_at,next_review"),
    ]).then(([s, r]) => {
      if (!alive) return;
      if (s.error) setErr(s.error.message);
      setRow(s.data || null);
      setOwner(s.data?.decisions?.reverify_owner || "");
      setRules(r.data || []);
    });
    return () => { alive = false; };
  }, [supabase]);

  if (!row) return err ? <div style={{ ...card, color: C.red, fontSize: 13.5 }}>INSPIRE spec: {err}</div> : null;
  const spec = row.spec || {};
  const decisions = row.decisions || {};
  const checks = mitragynineChecks(spec, { skus, bom });
  const open = openDecisions(decisions);
  const ns = noShipList(rules);

  async function decide(key, value) {
    const next = { ...decisions, [key]: value === "" ? null : value };
    setRow((r) => ({ ...r, decisions: next }));
    const { error } = await supabase.from("formulation_specs").update({ decisions: next, updated_at: new Date().toISOString() }).eq("line", "inspire");
    if (error) setErr(error.message);
  }

  const li = { fontSize: 13.5, color: C.text, lineHeight: 1.5 };
  return (
    <div style={card} data-testid="inspire-spec">
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <div style={{ ...head("", C.text), fontSize: 15, marginBottom: 0 }}>INSPIRE compliance spec</div>
        <span style={{ fontSize: 12.5, color: C.muted }}>verified {spec.verified_at || "—"}</span>
        {open.length > 0 && <Pill C={C} tone="amber">{open.length} decision{open.length === 1 ? "" : "s"} open</Pill>}
        <MoreInfo inline style={{ fontSize: 12.5, color: C.muted }}>{spec.basis} The state-by-state rules behind it are the state rules table — each account file in Retail › Accounts shows its state's.</MoreInfo>
      </div>
      {err && <div style={{ fontSize: 13, color: C.red, marginBottom: 8 }}>{err} <button onClick={() => setErr(null)} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer" }}>✕</button></div>}

      <div style={head("Mitragynine per can", C.muted)}>Mitragynine per can</div>
      <div style={{ display: "grid", gap: 4, marginBottom: 12 }}>
        {checks.map((c) => (
          <div key={c.sku.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <Pill C={C} tone={c.tone}>{c.tone === "teal" ? "Within spec" : c.tone === "rose" ? "Review" : "Check"}</Pill>
            <span style={li}><b>{c.sku.name}</b> · {c.text}</span>
          </div>
        ))}
        {checks.length === 0 && <div style={{ fontSize: 13.5, color: C.muted }}>No INSPIRE SKUs in the BOM.</div>}
        {spec.mitragynine?.note && <div style={{ fontSize: 13, color: C.muted }}>{spec.mitragynine.note}</div>}
      </div>

      {(spec.knowledge || []).length > 0 && (
        <div data-testid="inspire-knowledge" style={{ marginBottom: 12 }}>
          <div style={head("What we know", C.muted)}>What we know{spec.knowledge_at ? ` · ${spec.knowledge_at}` : ""}</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "10px 18px" }}>
            {spec.knowledge.map((k) => (
              <div key={k.title}>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: C.text, marginBottom: 2 }}>{k.title}</div>
                <ul style={{ margin: 0, paddingLeft: 18 }}>{(k.items || []).map((t) => <li key={t} style={{ ...li, fontSize: 13 }}>{t}</li>)}</ul>
              </div>
            ))}
          </div>
        </div>
      )}

      <KratomRiskMap C={C} rules={rules} head={head} />

      <div style={head("Formulation rules", C.muted)}>Formulation rules</div>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, marginBottom: 12 }}>
        <tbody>{(spec.rules || []).map((r) => (
          <tr key={r.key} style={{ borderTop: "1px solid " + C.border }}>
            <td style={{ padding: "5px 8px 5px 0", color: C.text, fontWeight: 600, whiteSpace: "nowrap", verticalAlign: "top" }}>{r.label}</td>
            <td style={{ padding: "5px 8px", color: C.text, verticalAlign: "top" }}>{r.target}</td>
            <td style={{ padding: "5px 0 5px 8px", color: C.muted, fontSize: 13, verticalAlign: "top" }}>{r.why}</td>
          </tr>))}</tbody>
      </table>

      <div style={head("Label", C.muted)}>Label — required lines</div>
      <ul style={{ margin: "0 0 6px", paddingLeft: 18 }}>{(spec.label || []).map((l) => <li key={l} style={li}>{l}</li>)}</ul>
      {(spec.label_notes || []).map((n) => <div key={n} style={{ fontSize: 13, color: C.muted, lineHeight: 1.5 }}>{n}</div>)}

      <div style={{ ...head("Decisions", C.muted), marginTop: 12 }}>Your calls</div>
      <div style={{ display: "grid", gap: 8, marginBottom: 12 }}>
        <label style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 13.5, color: C.text }}>
          Panel type
          <select value={decisions.panel || ""} onChange={(e) => decide("panel", e.target.value)} style={sel(C)}>
            <option value="">Not decided</option>
            {(spec.panel_options || []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <MoreInfo inline style={{ fontSize: 12.5, color: C.muted }}>{(spec.panel_options || []).map((o) => `${o.label}: ${o.note}`).join(" ")} Both paths carry federal risk.</MoreInfo>
        </label>
        <label style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 13.5, color: C.text }}>
          Kratom regulatory counsel before the label is locked
          <select value={decisions.counsel == null ? "" : decisions.counsel ? "yes" : "no"} onChange={(e) => decide("counsel", e.target.value === "" ? "" : e.target.value === "yes")} style={sel(C)}>
            <option value="">Not decided</option>
            <option value="yes">Yes</option>
            <option value="no">No</option>
          </select>
        </label>
        <label style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 13.5, color: C.text }}>
          Re-verifies the state rules each quarter
          <input value={owner} onChange={(e) => setOwner(e.target.value)} onBlur={() => owner.trim() !== (decisions.reverify_owner || "") && decide("reverify_owner", owner.trim())} placeholder="Who" style={{ ...sel(C), width: 160 }} />
        </label>
      </div>

      <div style={head("Site footer", C.muted)}>Site footer / product page — generated from the state rules</div>
      <div style={{ fontSize: 13.5, color: C.text, background: C.inset || C.bg, borderRadius: 8, padding: "8px 10px", lineHeight: 1.5 }}>{footerText(rules)}</div>
      <MoreInfo style={{ fontSize: 12.5, color: C.muted, marginTop: 6 }}>
        {ns.states.length} states where INSPIRE can't be shipped, plus {ns.locals.length} local bans. Copy it from here; when a state's rules change, this text changes with them.
      </MoreInfo>
    </div>
  );
}
