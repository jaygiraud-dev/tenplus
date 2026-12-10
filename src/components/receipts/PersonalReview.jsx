import { useMemo, useState } from "react";
import { VERDICT_ORDER, VERDICT_LABEL, reviewTotals, importPlan, rawLast4 } from "../../lib/personalReview";
import { saveCard } from "../../lib/cardRegistry";

const money = (n) => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function PersonalReview({ C, rows: initial, card, cards, fileName, onImport, onCancel }) {
  const [rows, setRows] = useState(initial);
  const [open, setOpen] = useState({ dupe: false });
  const [assign, setAssign] = useState({});
  const [fresh, setFresh] = useState({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const unknown = useMemo(() => {
    const m = new Map();
    rows.forEach((r) => { if (!r.source_account_id && !card?.id) { const k = rawLast4(r.raw) || "?"; m.set(k, (m.get(k) || 0) + 1); } });
    return [...m.entries()];
  }, [rows, card]);
  const ready = unknown.every(([k]) => assign[k] && (assign[k] !== "__new__" || (fresh[k]?.label || "").trim()));
  const t = reviewTotals(rows);

  const toggle = (i) => setRows((rs) => rs.map((r, j) => (j === i && r.verdict !== "dupe" ? { ...r, checked: !r.checked } : r)));
  const tickGroup = (v, on) => setRows((rs) => rs.map((r) => (r.verdict === v ? { ...r, checked: on } : r)));

  const go = async () => {
    setBusy(true); setErr("");
    try {
      const ids = {};
      for (const [k] of unknown) {
        if (assign[k] === "__new__") {
          const f = fresh[k] || {};
          const id = `card-${k}-${Date.now().toString(36)}`;
          await saveCard({ id, last4: k === "?" ? "" : k, label: f.label.trim(), owner: f.owner || "hendra", home_currency: f.currency || "CAD", in_cash_now: false, sort_order: 90 });
          ids[k] = { id, cur: f.currency || "CAD" };
        } else {
          const c = cards.find((x) => x.id === assign[k]);
          ids[k] = { id: assign[k], cur: c?.home_currency || c?.currency || "CAD" };
        }
      }
      const tagged = rows.map((r) => {
        if (r.source_account_id || card?.id) return r;
        const a = ids[rawLast4(r.raw) || "?"];
        return a ? { ...r, source_account_id: a.id, booked_currency: a.cur } : r;
      });
      await onImport(importPlan(tagged));
    } catch (e) { setErr(e.message || "Import failed"); setBusy(false); }
  };

  const th = { textAlign: "left", fontSize: 12, color: C.muted, fontWeight: 600, padding: "4px 8px" };
  const td = { padding: "5px 8px", fontSize: 13, color: C.text, verticalAlign: "top" };
  const btn = { padding: "8px 16px", background: "#D7262B", color: "#fff", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 13, fontWeight: 700, fontFamily: "inherit" };
  const ghost = { ...btn, background: "transparent", color: C.muted, border: `1px solid ${C.borderLight}` };
  const sel = { background: C.inputBg, color: C.text, border: `1px solid ${C.borderLight}`, borderRadius: 4, fontSize: 13, padding: "4px 8px", fontFamily: "inherit" };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 1100, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: 20, width: 980, maxWidth: "98vw", maxHeight: "92vh", display: "flex", flexDirection: "column" }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: C.muted }}>Review before booking</div>
        <div style={{ fontSize: 16, fontWeight: 800, color: C.text, margin: "2px 0 4px" }}>{fileName} — which of these are TenPlus's?</div>
        <div style={{ fontSize: 13, color: C.muted, marginBottom: 10 }}>
          Nothing is saved yet. Ticked lines go in as TenPlus expenses and are matched to receipts; unticked lines are kept as Ignore so they never reach the P&amp;L or To do, and the next file won't show them again.
        </div>

        {unknown.length > 0 && (
          <div style={{ border: `1px solid ${C.borderLight}`, borderRadius: 6, padding: 10, marginBottom: 10 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.text, marginBottom: 6 }}>Some lines name a card the OS doesn't know. Which card is each?</div>
            {unknown.map(([k, n]) => (
              <div key={k} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6, flexWrap: "wrap" }}>
                <span style={{ fontSize: 13, color: C.text, minWidth: 130 }}>{k === "?" ? "No card number" : `····${k}`} · {n} line{n === 1 ? "" : "s"}</span>
                <select value={assign[k] || ""} onChange={(e) => setAssign({ ...assign, [k]: e.target.value })} style={sel}>
                  <option value="">— pick —</option>
                  {cards.filter((c) => !c.in_cash_now).map((c) => <option key={c.id} value={c.id}>{c.last4 ? `····${c.last4} ` : ""}{c.label}</option>)}
                  <option value="__new__">+ A new card…</option>
                </select>
                {assign[k] === "__new__" && (
                  <>
                    <input placeholder={`Name, e.g. Dylan CIBC Visa`} value={fresh[k]?.label || ""} onChange={(e) => setFresh({ ...fresh, [k]: { ...fresh[k], label: e.target.value } })} style={{ ...sel, width: 220 }} />
                    <select value={fresh[k]?.owner || "hendra"} onChange={(e) => setFresh({ ...fresh, [k]: { ...fresh[k], owner: e.target.value } })} style={sel}><option value="hendra">Hendra's</option><option value="dylan">Dylan's</option></select>
                    <select value={fresh[k]?.currency || "CAD"} onChange={(e) => setFresh({ ...fresh, [k]: { ...fresh[k], currency: e.target.value } })} style={sel}><option>CAD</option><option>USD</option></select>
                  </>
                )}
              </div>
            ))}
          </div>
        )}

        <div style={{ overflowY: "auto", flex: 1, minHeight: 120 }}>
          {VERDICT_ORDER.map((v) => {
            const list = rows.map((r, i) => ({ r, i })).filter((x) => x.r.verdict === v);
            if (!list.length) return null;
            const shown = v === "dupe" ? open.dupe : true;
            return (
              <div key={v} style={{ marginBottom: 12 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "4px 0" }}>
                  <b style={{ fontSize: 13.5, color: v === "tenplus" ? "#2F8F4E" : C.text }}>{VERDICT_LABEL[v]} ({list.length})</b>
                  {v === "dupe" && <button onClick={() => setOpen({ ...open, dupe: !open.dupe })} style={{ ...ghost, padding: "2px 8px", fontSize: 12 }}>{open.dupe ? "Hide" : "Show"}</button>}
                  {v !== "dupe" && <button onClick={() => tickGroup(v, true)} style={{ ...ghost, padding: "2px 8px", fontSize: 12 }}>Tick all</button>}
                  {v !== "dupe" && <button onClick={() => tickGroup(v, false)} style={{ ...ghost, padding: "2px 8px", fontSize: 12 }}>Untick all</button>}
                </div>
                {shown && (
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead><tr><th style={{ ...th, width: 28 }} /><th style={{ ...th, width: 90 }}>Date</th><th style={th}>Description</th><th style={{ ...th, textAlign: "right", width: 90 }}>Amount</th><th style={{ ...th, width: 90 }}>Card</th><th style={th}>Why</th></tr></thead>
                    <tbody>
                      {list.map(({ r, i }) => {
                        const c = cards.find((x) => x.id === (r.source_account_id || card?.id));
                        return (
                          <tr key={i} onClick={() => toggle(i)} style={{ cursor: v === "dupe" ? "default" : "pointer", borderTop: `1px solid ${C.borderLight}`, opacity: v === "dupe" ? 0.6 : 1 }}>
                            <td style={td}>{v !== "dupe" && <input type="checkbox" checked={!!r.checked} onChange={() => toggle(i)} onClick={(e) => e.stopPropagation()} />}</td>
                            <td style={td}>{r.date}</td>
                            <td style={td}>{r.description}</td>
                            <td style={{ ...td, textAlign: "right" }}>{money(r.amount)}</td>
                            <td style={td}>{c?.last4 ? `····${c.last4}` : rawLast4(r.raw) ? `····${rawLast4(r.raw)}` : ""}</td>
                            <td style={{ ...td, color: C.muted }}>{r.reason}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            );
          })}
        </div>

        {err && <div style={{ color: "#D7262B", fontSize: 13, margin: "6px 0" }}>{err}</div>}
        <div style={{ display: "flex", gap: 10, alignItems: "center", justifyContent: "space-between", marginTop: 10 }}>
          <div style={{ fontSize: 13, color: C.text }}><b>{t.tenplus}</b> as TenPlus (${money(t.tenplusTotal)}) · <b>{t.set_aside}</b> set aside as personal · {t.dupe} already in the OS</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={onCancel} disabled={busy} style={ghost}>Cancel — save nothing</button>
            <button onClick={go} disabled={busy || !ready} style={{ ...btn, opacity: busy || !ready ? 0.4 : 1 }}>{busy ? "Saving…" : `Import · ${t.tenplus} as TenPlus`}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
