import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { modelMonthLabel, fmtDateShort } from "../../lib/receiptUtils";
import { loadCards } from "../../lib/cardRegistry";
import { rerunMonth, discardMonth, listImportBatches, undoImport } from "../../lib/reconcileFlow";
import { NO_RECEIPT_CATEGORIES } from "../../lib/categories";
import { panelStyle, PanelHead, btnStyle, thStyle, tdStyle } from "./setupKit";

export default function CsvUploadsPanel({ C, refreshKey, onChanged, onUpload }) {
  const [rows, setRows] = useState([]);
  const [cards, setCards] = useState([]);
  const [busy, setBusy] = useState(null);
  const [batches, setBatches] = useState([]);

  const load = async () => {
    const [{ data }, cardList, batchList] = await Promise.all([
      supabase.from("transactions").select("month, source_account_id, status, receipt_id, bucket, category, created_at").eq("source", "csv"),
      loadCards(),
      listImportBatches(),
    ]);
    setCards(cardList || []);
    setBatches(batchList || []);
    const g = {};
    (data || []).forEach((t) => {
      const k = `${t.month}|${t.source_account_id || ""}`;
      const e = (g[k] = g[k] || { month: t.month, cardId: t.source_account_id, lines: 0, reconciled: 0, booked: 0, ignored: 0, open: 0, uploaded: t.created_at });
      e.lines++;
      if (t.receipt_id) e.reconciled++;
      else if (t.bucket === "Ignore" || NO_RECEIPT_CATEGORIES.includes(t.category)) e.ignored++;
      else if (t.status === "confirmed") e.booked++;
      else e.open++;
      if (t.created_at > e.uploaded) e.uploaded = t.created_at;
    });
    setRows(Object.values(g).sort((a, b) => b.month - a.month || (a.cardId || "").localeCompare(b.cardId || "")));
  };
  useEffect(() => { load(); }, [refreshKey]);

  const cardLabel = (id) => { const c = cards.find((x) => x.id === id); return c ? `${c.label}${c.last4 ? ` ····${c.last4}` : ""}` : "Unknown card"; };
  const act = async (key, fn) => { setBusy(key); try { await fn(); await load(); onChanged?.(); } catch (e) { alert(e.message); } finally { setBusy(null); } };

  const th = thStyle(C);
  const td = tdStyle(C);
  const mono = {};

  return (
    <section className="tv-enter" style={panelStyle(C)}>
      <PanelHead C={C} title="Bank CSV uploads" dot={C.goldText} count={rows.length || null}
        info="One per card per month. Re-run re-matches against everything scanned since."
        right={<button onClick={onUpload} style={btnStyle(C, "primary")}>+ Upload CSV</button>} />
      {}
      {batches.length > 0 && (
        <div className="tv-stagger" style={{ display: "flex", flexDirection: "column", gap: 8, paddingBottom: 12, borderBottom: `1px solid ${C.border}` }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: C.text2 }}>Imports</div>
          {batches.map((b) => {
            const mRange = (b.months || []).length ? [...b.months].sort((x, y) => x - y) : [];
            const span = mRange.length ? (mRange.length === 1 ? modelMonthLabel(mRange[0]) : `${modelMonthLabel(mRange[0])} – ${modelMonthLabel(mRange[mRange.length - 1])}`) : "—";
            const sm = b.summary || {};
            return (
              <div key={b.id} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13.5, color: b.undone_at ? C.muted : C.text, opacity: busy === b.id ? 0.5 : 1, flexWrap: "wrap" }}>
                <span style={{ ...mono, fontSize: 12.5, color: C.muted }}>{fmtDateShort(b.created_at)}</span>
                <span style={{ fontWeight: 600 }}>{b.label || "Several cards"}</span>
                <span style={{ color: C.muted }}>{span}</span>
                <span style={{ ...mono }}>{b.line_count} lines{b.skipped ? ` · ${b.skipped} already captured` : ""}</span>
                {b.summary && !b.undone_at && <span style={{ color: C.muted }}>{sm.autoMatched || 0} reconciled · {sm.autoBooked || 0} booked · {(sm.review || 0) + (sm.noReceipt || 0)} open</span>}
                <span style={{ flex: 1 }} />
                {b.undone_at
                  ? <span style={{ fontSize: 12.5, color: C.muted, fontStyle: "italic" }}>undone {fmtDateShort(b.undone_at)}</span>
                  : <button onClick={() => { if (confirm(`Undo this import?\n\n${b.line_count} bank lines go; every receipt they matched, every line they changed and every rule they learned goes back to how it was before the drag-in. Receipts you uploaded since stay.`)) act(b.id, async () => { const r = await undoImport(b.id); alert(`Undone: ${r.deleted} lines removed · ${r.receiptsRestored} receipts restored · ${r.rulesDeleted} learned rules dropped.`); }); }}
                      style={btnStyle(C, "danger", { height: 32, fontSize: 13 })}>Undo this import</button>}
              </div>
            );
          })}
        </div>
      )}
      {rows.length === 0 ? <div style={{ fontSize: 14, color: C.text2 }}>No bank statements imported yet.</div> : (
        <div style={{ overflowX: "auto", margin: "0 -20px", borderTop: `1px solid ${C.border}` }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr><th style={th}>Month</th><th style={th}>Card</th><th style={{ ...th, textAlign: "right" }}>Lines</th><th style={{ ...th, textAlign: "right" }}>Reconciled</th><th style={{ ...th, textAlign: "right" }}>Booked, no receipt</th><th style={{ ...th, textAlign: "right" }}>Open</th><th style={th}>Uploaded</th><th style={th}></th></tr></thead>
          <tbody className="tv-stagger">
            {rows.map((r) => {
              const key = `${r.month}|${r.cardId}`;
              return (
                <tr key={key} style={{ opacity: busy === key ? 0.5 : 1 }}>
                  <td style={td}>{modelMonthLabel(r.month)}</td>
                  <td style={{ ...td, color: C.muted }}>{cardLabel(r.cardId)}</td>
                  <td style={{ ...td, textAlign: "right", ...mono }}>{r.lines}</td>
                  <td style={{ ...td, textAlign: "right", ...mono, color: r.reconciled ? C.tealText : C.muted }}>{r.reconciled}</td>
                  <td style={{ ...td, textAlign: "right", ...mono, color: r.booked ? C.text : C.muted }}>{r.booked}</td>
                  <td style={{ ...td, textAlign: "right", ...mono, color: r.open ? C.rose : C.muted, fontWeight: r.open ? 700 : 400 }}>{r.open}</td>
                  <td style={{ ...td, color: C.muted }}>{fmtDateShort(r.uploaded)}</td>
                  <td style={{ ...td, textAlign: "right" }}>
                    <div style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                      <button onClick={() => { if (confirm(`Re-run ${modelMonthLabel(r.month)} (${cardLabel(r.cardId)})? Every bank line goes back to unmatched and is matched again against your receipts. Categories you set by hand on booked lines are kept only where a receipt or rule says the same.`)) act(key, () => rerunMonth(r.month, r.cardId)); }}
                        style={{ ...btnStyle(C, "quiet", { height: 32, fontSize: 13 }), fontFamily: "inherit" }}>Re-run</button>
                      <button onClick={() => { if (confirm(`Discard the ${r.lines} bank lines for ${modelMonthLabel(r.month)} (${cardLabel(r.cardId)})? Receipts go back to waiting; re-upload the CSV to start over.`)) act(key, () => discardMonth(r.month, r.cardId)); }}
                        title="Discard this month's lines" style={{ background: "transparent", border: "none", color: C.muted, cursor: "pointer", fontSize: 14.5, lineHeight: 1 }}>✕</button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      )}
    </section>
  );
}
