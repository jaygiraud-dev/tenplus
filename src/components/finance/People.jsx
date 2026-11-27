import { useEffect, useMemo, useState } from "react";
import MoreInfo from "../MoreInfo";


const money = (n) => (n == null || isNaN(n) ? "—" : `$${Number(n).toLocaleString(undefined, { maximumFractionDigits: 0 })}`);
const PAYROLL_LINES = [
  { k: "execPayroll", l: "Exec" },
  { k: "marketingPayroll", l: "Marketing" },
  { k: "gaPayroll", l: "G&A" },
  { k: "opsPayroll", l: "Ops" },
];

export default function People({ C, supabase }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(null);

  useEffect(() => {
    let alive = true;
    supabase.from("people").select("*").order("sort_order").then(({ data, error }) => {
      if (!alive) return;
      if (error) setErr(error.message); else setRows(data || []);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [supabase]);

  const update = (id, patch) => {
    setRows((p) => p.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    supabase.from("people").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id)
      .then(({ error }) => { if (error) console.error("people update", error); });
  };
  const add = async () => {
    const row = { name: "New hire", type: "employee", monthly_cost: 0, active: true, sort_order: (rows[rows.length - 1]?.sort_order || rows.length) + 1 };
    const { data, error } = await supabase.from("people").insert(row).select().single();
    if (error) { alert("Could not add: " + error.message); return; }
    if (data) setRows((p) => [...p, data]);
  };
  const remove = async (id) => {
    if (!confirm("Remove this person?")) return;
    setRows((p) => p.filter((r) => r.id !== id));
    await supabase.from("people").delete().eq("id", id);
  };

  const totals = useMemo(() => {
    const act = rows.filter((r) => r.active);
    const emp = act.filter((r) => r.type === "employee").reduce((s, r) => s + Number(r.monthly_cost || 0), 0);
    const con = act.filter((r) => r.type === "contractor").reduce((s, r) => s + Number(r.monthly_cost || 0), 0);
    return { emp, con, total: emp + con, count: act.length };
  }, [rows]);

  const card = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, boxShadow: C.shadow, padding: 18 };
  const inp = { background: C.bg, border: `1px solid ${C.border}`, borderRadius: 4, padding: "5px 7px", color: C.text, fontSize: 13.5, outline: "none", fontFamily: "inherit", width: "100%", boxSizing: "border-box" };
  const th = { textAlign: "left", padding: "6px 8px", fontSize: 12, fontWeight: 700, color: C.muted };

  if (loading) return <div style={{ padding: 40, color: C.muted }}>Loading people…</div>;
  if (err) return <div style={{ padding: 24, color: "#D7262B" }}>Couldn’t load people: {err}<div style={{ color: C.muted, fontSize: 13.5, marginTop: 6 }}>Run the Slice 1 migration in Supabase.</div></div>;

  return (
    <div style={{ padding: "18px 20px 60px", margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 4 }}>
        <h1 style={{ fontSize: 30, fontWeight: 800, letterSpacing: "-0.02em", color: C.text, margin: 0 }}>People &amp; Payroll</h1>
        <button onClick={add} style={{ fontSize: 13.5, fontWeight: 700, padding: "7px 14px", borderRadius: 6, cursor: "pointer", border: "none", background: C.accent, color: C.accentOn }}>+ Add person</button>
      </div>
      <MoreInfo style={{ fontSize: 13.5, color: C.muted, marginBottom: 16 }}>Staff + contractors. Monthly cost feeds the rolling runway. Set a start (and end, if fixed-term) so payroll lands in the right months.</MoreInfo>

      {}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 12, marginBottom: 16 }}>
        {[["Monthly people cost", totals.total], ["Employees", totals.emp], ["Contractors", totals.con]].map(([l, v]) => (
          <div key={l} style={card}>
            <div style={{ fontSize: 12, fontWeight: 700, color: C.muted }}>{l}</div>
            <div style={{ fontSize: 32, fontWeight: 800, color: C.text, fontVariantNumeric: "tabular-nums", marginTop: 6 }}>{money(v)}<span style={{ fontSize: 13.5, color: C.muted, fontWeight: 400 }}>/mo</span></div>
          </div>
        ))}
      </div>

      {rows.length === 0 ? (
        <div style={{ ...card, textAlign: "center", padding: 40, color: C.muted }}>
          No people yet. Click <b style={{ color: C.text }}>+ Add person</b> when you make your first hire or sign a contractor.
        </div>
      ) : (
        <div style={{ ...card, overflowX: "auto", padding: 0 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, minWidth: 720 }}>
            <thead><tr style={{ borderBottom: `1px solid ${C.border}` }}>
              <th style={{ ...th, width: "20%" }}>Name</th><th style={{ ...th, width: "16%" }}>Role</th>
              <th style={{ ...th, width: "12%" }}>Type</th><th style={{ ...th, width: "13%" }}>P&L line</th><th style={{ ...th, width: "12%" }}>Monthly $</th>
              <th style={{ ...th, width: "12%" }}>Start</th><th style={{ ...th, width: "12%" }}>End</th><th style={{ ...th, width: 30 }}></th>
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} style={{ borderBottom: `1px solid ${C.border}`, opacity: r.active ? 1 : 0.5 }}>
                  <td style={{ padding: "6px 8px" }}><input value={r.name || ""} onChange={(e) => update(r.id, { name: e.target.value })} style={inp} /></td>
                  <td style={{ padding: "6px 8px" }}><input value={r.role || ""} onChange={(e) => update(r.id, { role: e.target.value })} placeholder="—" style={inp} /></td>
                  <td style={{ padding: "6px 8px" }}>
                    <select value={r.type} onChange={(e) => update(r.id, { type: e.target.value })} style={{ ...inp, cursor: "pointer" }}>
                      <option value="employee">Employee</option><option value="contractor">Contractor</option>
                    </select>
                  </td>
                  <td style={{ padding: "6px 8px" }}>
                    <select value={r.payroll_key || "gaPayroll"} onChange={(e) => update(r.id, { payroll_key: e.target.value })} style={{ ...inp, cursor: "pointer" }}>
                      {PAYROLL_LINES.map((p) => <option key={p.k} value={p.k}>{p.l}</option>)}
                    </select>
                  </td>
                  <td style={{ padding: "6px 8px" }}><input type="number" step="100" value={r.monthly_cost ?? 0} onChange={(e) => update(r.id, { monthly_cost: e.target.value === "" ? 0 : parseFloat(e.target.value) })} style={{ ...inp, textAlign: "right", fontFamily: "JetBrains Mono, monospace" }} /></td>
                  <td style={{ padding: "6px 8px" }}><input type="date" value={r.start_date || ""} onChange={(e) => update(r.id, { start_date: e.target.value || null })} style={{ ...inp, colorScheme: C.mode === "light" ? "light" : "dark" }} /></td>
                  <td style={{ padding: "6px 8px" }}><input type="date" value={r.end_date || ""} onChange={(e) => update(r.id, { end_date: e.target.value || null })} style={{ ...inp, colorScheme: C.mode === "light" ? "light" : "dark" }} /></td>
                  <td style={{ padding: "6px 8px", textAlign: "center" }}><button onClick={() => remove(r.id)} title="Remove" style={{ background: "transparent", border: "none", color: C.muted, cursor: "pointer", fontSize: 15 }}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
