import { useEffect, useState } from "react";
import { CATEGORIES, DOC_TYPES, getPaidFromOptions, getModelMonth, UNPAID } from "../../lib/receiptUtils";
import { DocView } from "./DocView";
import MoreInfo from "../MoreInfo";

const UPLOADER_OPTIONS = [
  { value: "hendra",   label: "Hendra" },
  { value: "dylan", label: "Dylan" },
];

function uploaderFromScannedFrom(scannedFrom) {
  if (!scannedFrom) return "";
  if (/dylan/i.test(scannedFrom)) return "dylan";
  if (/hendra/i.test(scannedFrom)) return "hendra";
  return "";
}

export default function EditReceiptModal({ r, C, onClose, onSave }) {
  const [type, setType]         = useState(r.type || "receipt");
  const [vendor, setVendor]     = useState(r.vendor || "");
  const [date, setDate]         = useState(r.date || "");
  const [dueDate, setDueDate]   = useState(r.due_date || "");
  const [invNum, setInvNum]     = useState(r.invoice_number || "");
  const [amount, setAmount]     = useState(r.amount ?? "");
  const [currency, setCurrency] = useState(r.currency || "USD");
  const [category, setCat]      = useState(r.category || "");
  const [paidFrom, setPaidFrom] = useState(r.paid_from || ((r.type === "invoice" || r.type === "quote") && r.status !== "paid" ? UNPAID : ""));
  const [notes, setNotes]       = useState(r.notes || "");
  const [uploadedBy, setUploadedBy] = useState(r.uploaded_by || uploaderFromScannedFrom(r.scanned_from) || "");
  const isInvoice = type === "invoice" || type === "quote";

  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") save(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const save = async () => {
    if (saving) return;
    setSaving(true);
    const m = getModelMonth(date);
    const amt = parseFloat(amount) || 0;
    let amount_usd = null, exchange_rate = null;
    if (currency === "USD") { amount_usd = amt; exchange_rate = 1; }
    else if (amt > 0) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 4000);
        const res = await fetch(`https://api.frankfurter.app/latest?from=${encodeURIComponent(currency)}&to=USD`, { signal: ctrl.signal });
        clearTimeout(timer);
        const j = await res.json();
        const rate = j?.rates?.USD;
        if (rate) { amount_usd = Math.round(amt * rate * 100) / 100; exchange_rate = rate; }
      } catch {  }
    }
    onSave({
      type,
      vendor: vendor.trim() || null,
      date,
      due_date: isInvoice && dueDate ? dueDate : null,
      invoice_number: isInvoice && invNum.trim() ? invNum.trim() : null,
      amount: amt,
      currency,
      amount_usd,
      exchange_rate,
      category: category || null,
      paid_from: paidFrom === UNPAID ? null : (paidFrom || null),
      ...(paidFrom === UNPAID && r.status !== "pending" ? { status: "pending" } : {}),
      ...(!isInvoice && r.status === "pending" ? { status: "unmatched" } : {}),
      notes: notes.trim() || null,
      uploaded_by: uploadedBy || null,
      month: m,
    });
  };

  const iS = { width: "100%", padding: "7px 9px", background: C.inputBg, border: `1px solid ${C.borderLight}`, borderRadius: 4, color: C.text, fontSize: 13.5, fontFamily: "inherit", outline: "none", boxSizing: "border-box" };

  return (
    <div onClick={save} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 1100, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: C.modalBg, border: `1px solid ${C.border}`, borderRadius: 8, padding: 20, width: 460, maxHeight: "85vh", overflowY: "auto" }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: C.text, marginBottom: 14 }}>Edit Receipt</div>
        {r.image_url && <div style={{ marginBottom: 12 }}><DocView url={r.image_url} path={r.image_path} style={{ height: 260, border: `1px solid ${C.border}` }} /></div>}
        <Lbl C={C} text="Type">
          <select value={type} onChange={(e) => setType(e.target.value)} style={iS}>
            {DOC_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </Lbl>
        <Lbl C={C} text="Vendor"><input value={vendor} onChange={(e) => setVendor(e.target.value)} style={iS} /></Lbl>
        <Lbl C={C} text={isInvoice ? "Invoice Date" : "Date"}><input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={iS} /></Lbl>
        {isInvoice && (
          <>
            <Lbl C={C} text="Due Date"><input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} style={iS} /></Lbl>
            <Lbl C={C} text="Invoice #"><input value={invNum} onChange={(e) => setInvNum(e.target.value)} style={iS} /></Lbl>
          </>
        )}
        <div style={{ display: "flex", gap: 8 }}>
          <div style={{ flex: 1 }}>
            <Lbl C={C} text="Amount"><input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} style={iS} /></Lbl>
          </div>
          <div style={{ width: 110 }}>
            <Lbl C={C} text="Currency">
              <select value={currency} onChange={(e) => setCurrency(e.target.value)} style={iS}>
                {["CAD", "USD", "EUR", "GBP", "AUD"].map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Lbl>
          </div>
        </div>
        <Lbl C={C} text="Category">
          <select value={category} onChange={(e) => setCat(e.target.value)} style={iS}>
            <option value="">—</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Lbl>
        <Lbl C={C} text="Paid By">
          <select value={paidFrom} onChange={(e) => { const v = e.target.value; setPaidFrom(v); if (v === UNPAID && !isInvoice) setType("invoice"); }} style={iS}>
            <option value="">—</option>
            {getPaidFromOptions({ withUnpaid: true }).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Lbl>
        <Lbl C={C} text="Uploaded By">
          <select value={uploadedBy} onChange={(e) => setUploadedBy(e.target.value)} style={iS}>
            <option value="">—</option>
            {UPLOADER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Lbl>
        <Lbl C={C} text="Notes"><textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} style={{ ...iS, resize: "vertical" }} /></Lbl>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 14 }}>
          <MoreInfo inline style={{ fontSize: 12, color: C.muted, alignSelf: "center", marginRight: "auto" }}>Saved when you close — click outside or press Esc</MoreInfo>
          <button onClick={onClose} title="Close without keeping these edits" style={{ padding: "6px 14px", background: "transparent", color: "#D7262B", border: "1px solid rgba(226,247,75,0.3)", borderRadius: 4, cursor: "pointer", fontSize: 13.5 }}>Discard edits</button>
          <button onClick={save} disabled={saving} style={{ padding: "6px 16px", background: C.accent, color: C.bg, border: "none", borderRadius: 4, cursor: saving ? "wait" : "pointer", fontSize: 13.5, fontWeight: 600, opacity: saving ? 0.7 : 1 }}>{saving ? "Saving…" : "Close"}</button>
        </div>
      </div>
    </div>
  );
}

function Lbl({ C, text, children }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ fontSize: 12, color: C.muted, fontWeight: 600, marginBottom: 3 }}>{text}</div>
      {children}
    </div>
  );
}
