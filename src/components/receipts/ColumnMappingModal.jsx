import { useState } from "react";
import MoreInfo from "../MoreInfo";

export default function ColumnMappingModal({ headers, rawRows, guess = {}, headerless = false, cards = [], cardSel, setCardSel, onConfirm, onCancel, C }) {
  const [dateCol, setDateCol] = useState(guess.date || headers[0] || "");
  const [descCol, setDescCol] = useState(guess.description || headers[1] || "");
  const [amtMode, setAmtMode] = useState("single");
  const [amtCol, setAmtCol] = useState(guess.amount || "");
  const sampleOf = (h) => { const v = (rawRows.find((r) => String(r[h] ?? "").trim()) || {})[h]; return v ? String(v).slice(0, 28) : ""; };
  const label = (h) => (sampleOf(h) ? `${h}  —  e.g. ${sampleOf(h)}` : h);
  const [catCol, setCatCol] = useState(guess.category || "");
  const [debitCol, setDebitCol] = useState("");
  const [creditCol, setCreditCol] = useState("");

  const preview = rawRows.slice(0, 3);
  const sel = (val, set) => (
    <select value={val} onChange={e => set(e.target.value)} style={{ background: "transparent", color: C.text, border: `1px solid ${C.border}`, borderRadius: 4, fontSize: 13, padding: "4px 8px", fontFamily: "inherit" }}>
      <option value="">— pick column —</option>
      {headers.map(h => <option key={h} value={h}>{label(h)}</option>)}
    </select>
  );
  const hasCard = cardSel && cardSel !== "all";
  const rowsNameCards = rawRows.slice(0, 5).every((r) => Object.values(r).some((v) => /(?:\.{2,}|ending|\*{2,}|#)\s*\d{4}\b/i.test(String(v ?? ""))));
  const ready = dateCol && descCol && (amtMode === "single" ? amtCol : (debitCol || creditCol)) ;

  const confirm = () => {
    const mapping = { date: dateCol, description: descCol };
    if (catCol) mapping.category = catCol;
    if (amtMode === "single") mapping.amount = amtCol;
    else { mapping.debit = debitCol; mapping.credit = creditCol; }
    onConfirm(mapping);
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: 24, width: 540, maxWidth: "95vw", maxHeight: "90vh", overflowY: "auto" }}>
        <div style={{ fontFamily: "inherit", fontWeight: 800, fontSize: 18, color: C.text, marginBottom: 4 }}>Map CSV columns</div>
        <MoreInfo style={{ fontSize: 13.5, color: C.muted, marginBottom: 18 }}>{headerless ? "This CSV has no header row, so the columns are numbered. " : "This CSV format isn't recognised. "}Check the guess below and fix anything that's wrong.</MoreInfo>

        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{ fontSize: 13.5, color: C.text, width: 100, flexShrink: 0 }}>{rowsNameCards ? "Default card" : "Card"}</span>
            <select value={hasCard ? cardSel : ""} onChange={e => setCardSel(e.target.value)}
              style={{ background: "transparent", color: hasCard || rowsNameCards ? C.text : "#E2F74B", border: `1px solid ${hasCard || rowsNameCards ? C.border : "#E2F74B"}`, borderRadius: 4, fontSize: 13, padding: "4px 8px", fontFamily: "inherit" }}>
              <option value="">{rowsNameCards ? "— each line names its card —" : "— each line names its card, or ask me —"}</option>
              {cards.map(c => <option key={c.id} value={c.id}>{c.last4 ? `••${c.last4}` : ""}{c.name || c.label ? ` ${c.name || c.label}` : ""}</option>)}
            </select>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{ fontSize: 13.5, color: C.text, width: 100, flexShrink: 0 }}>Date</span>
            {sel(dateCol, setDateCol)}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{ fontSize: 13.5, color: C.text, width: 100, flexShrink: 0 }}>Description</span>
            {sel(descCol, setDescCol)}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{ fontSize: 13.5, color: C.text, width: 100, flexShrink: 0 }}>Merchant category</span>
            <select value={catCol} onChange={e => setCatCol(e.target.value)} style={{ background: "transparent", color: C.text, border: `1px solid ${C.border}`, borderRadius: 4, fontSize: 13, padding: "4px 8px", fontFamily: "inherit" }}>
              <option value="">— none (optional) —</option>
              {headers.map(h => <option key={h} value={h}>{label(h)}</option>)}
            </select>
          </div>
          <div>
            <div style={{ display: "flex", gap: 12, marginBottom: 8 }}>
              <button onClick={() => setAmtMode("single")} style={{ fontSize: 13, padding: "4px 10px", borderRadius: 4, cursor: "pointer", border: `1px solid ${amtMode === "single" ? C.accent : C.border}`, background: amtMode === "single" ? C.accent + "22" : "transparent", color: amtMode === "single" ? C.accent : C.muted }}>Single amount column</button>
              <button onClick={() => setAmtMode("debitcredit")} style={{ fontSize: 13, padding: "4px 10px", borderRadius: 4, cursor: "pointer", border: `1px solid ${amtMode === "debitcredit" ? C.accent : C.border}`, background: amtMode === "debitcredit" ? C.accent + "22" : "transparent", color: amtMode === "debitcredit" ? C.accent : C.muted }}>Separate Debit / Credit columns</button>
            </div>
            {amtMode === "single" && (
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <span style={{ fontSize: 13.5, color: C.text, width: 100, flexShrink: 0 }}>Amount</span>
                {sel(amtCol, setAmtCol)}
              </div>
            )}
            {amtMode === "debitcredit" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <span style={{ fontSize: 13.5, color: C.text, width: 100, flexShrink: 0 }}>Debit</span>
                  {sel(debitCol, setDebitCol)}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <span style={{ fontSize: 13.5, color: C.text, width: 100, flexShrink: 0 }}>Credit</span>
                  {sel(creditCol, setCreditCol)}
                </div>
              </div>
            )}
          </div>
        </div>

        {preview.length > 0 && (
          <div style={{ marginBottom: 20 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 8 }}>Preview (first 3 rows)</div>
            <div style={{ overflowX: "auto", border: `1px solid ${C.border}`, borderRadius: 4 }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                <thead>
                  <tr style={{ background: C.bg }}>
                    {headers.map(h => <th key={h} style={{ padding: "4px 8px", textAlign: "left", color: C.muted, borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap" }}>{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {preview.map((row, i) => (
                    <tr key={i} style={{ borderBottom: `1px solid ${C.border}` }}>
                      {headers.map(h => <td key={h} style={{ padding: "4px 8px", color: C.text, whiteSpace: "nowrap", maxWidth: 120, overflow: "hidden", textOverflow: "ellipsis" }}>{String(row[h] ?? "")}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button onClick={onCancel} style={{ padding: "8px 16px", background: "transparent", border: `1px solid ${C.border}`, borderRadius: 5, color: C.muted, fontSize: 13.5, cursor: "pointer" }}>Cancel</button>
          <button onClick={confirm} disabled={!ready} style={{ padding: "8px 16px", background: ready ? "#D7262B" : C.border, border: "none", borderRadius: 5, color: "#fff", fontSize: 13.5, fontWeight: 700, cursor: ready ? "pointer" : "default", opacity: ready ? 1 : 0.5 }}>Use this mapping</button>
        </div>
      </div>
    </div>
  );
}
