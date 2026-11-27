import { useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { authFetch } from "../../lib/authFetch";
import { parseReceipt } from "../../lib/ocr";
import { formatAmount, fmtDateShort, getModelMonth, isFramedDoc, uploadReceiptImage, todayISO } from "../../lib/receiptUtils";

export default function AttachReceiptModal({ transaction, orphans, selectedCard, currentUser, onPick, onClose, C }) {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");

  const txAmt = Math.abs(parseFloat(transaction.amount) || 0);
  const txDateTs = transaction.date ? new Date(transaction.date).getTime() : null;
  const ranked = [...(orphans || [])].map((r) => {
    const amt = Math.abs(parseFloat(r.amount_usd ?? r.amount) || 0);
    const amtGap = Math.abs(amt - txAmt);
    const dateGap = (r.date && txDateTs) ? Math.abs(new Date(r.date).getTime() - txDateTs) / 86400000 : 9999;
    return { ...r, _amtGap: amtGap, _dateGap: dateGap, _score: amtGap * 10 + dateGap };
  }).filter((r) => {
    if (!q) return true;
    const ql = q.toLowerCase();
    return (r.vendor || "").toLowerCase().includes(ql) || (r.invoice_number || "").toLowerCase().includes(ql);
  }).sort((a, b) => a._score - b._score);

  const linkOrphan = async (r) => { setBusy(true); setErr(""); try { await onPick(r); } catch (e) { setErr(e.message); } finally { setBusy(false); } };

  const onFilePicked = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true); setErr("");
    try {
      const ocr = await parseReceipt(file).catch(() => ({}));
      const docDate = ocr.date || transaction.date || todayISO();
      const amount = typeof ocr.amount === "number" ? ocr.amount : (parseFloat(ocr.amount) || txAmt);
      const currency = (ocr.currency || "USD").toUpperCase();
      const { path, publicUrl } = await uploadReceiptImage(file, docDate);
      const insertRow = {
        type: ocr.document_type === "invoice" ? "invoice" : "receipt",
        vendor: ocr.vendor || transaction.description || null,
        date: docDate,
        amount,
        currency,
        amount_usd: currency === "USD" ? amount : (ocr.amount_usd ?? null),
        exchange_rate: currency === "USD" ? 1 : (ocr.exchange_rate ?? null),
        category: ocr.category_suggestion || null,
        category_source: ocr.category_suggestion ? (ocr.category_source || "ocr") : null,
        bucket: ocr.category_suggestion || null,
        image_path: path,
        image_url: publicUrl,
        confidence: ocr.confidence || null,
        month: getModelMonth(docDate),
        status: "unmatched",
        paid_from: selectedCard?.paid_from || null,
        uploaded_by: currentUser || null,
        scanned_from: "reconcile_attach",
      };
      const { data: saved, error: insErr } = await supabase.from("receipts").insert(insertRow).select().single();
      if (insErr) throw insErr;
      onPick(saved);
    } catch (e) { setErr(e.message || "Upload failed"); }
    finally { setBusy(false); }
  };

  return (
      <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 1100, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
        <div onClick={(e) => e.stopPropagation()} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: 18, width: 540, maxHeight: "85vh", overflowY: "auto", fontFamily: "'Manrope','Inter',sans-serif" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 4 }}>
            <div style={{ fontSize: 14.5, fontWeight: 700, color: C.text }}>Attach a receipt</div>
            <button onClick={onClose} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 18, lineHeight: 1 }}>×</button>
          </div>
          <div style={{ fontSize: 13, color: C.muted, marginBottom: 14 }}>
            {transaction.description} · <span style={{ color: "#C9A96E", fontFamily: "JetBrains Mono, monospace" }}>{formatAmount(transaction.amount, transaction.booked_currency || "CAD")}</span> · {fmtDateShort(transaction.date)}
          </div>

          <div style={{ fontSize: 12, color: C.muted, fontWeight: 700, marginBottom: 6 }}>
            Pick from unlinked receipts ({orphans?.length || 0})
          </div>
          {(!orphans || orphans.length === 0) ? (
            <div style={{ fontSize: 13, color: C.muted, fontStyle: "italic", padding: "10px 12px", border: `1px dashed ${C.borderLight}`, borderRadius: 4, marginBottom: 16 }}>
              No unlinked receipts in this batch — upload one below.
            </div>
          ) : (
            <>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by vendor or invoice #" style={{ width: "100%", background: C.inputBg, border: `1px solid ${C.borderLight}`, color: C.text, borderRadius: 4, padding: "6px 9px", fontSize: 13, fontFamily: "inherit", outline: "none", boxSizing: "border-box", marginBottom: 8 }}/>
              <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 240, overflowY: "auto", marginBottom: 16 }}>
                {ranked.map((r) => {
                  const closeAmt = r._amtGap < 0.5;
                  const closeDate = r._dateGap < 5;
                  return (
                    <button key={r.id} disabled={busy} onClick={() => linkOrphan(r)}
                      style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", background: C.inputBg, border: `1px solid ${closeAmt && closeDate ? "#0A8B8F" : C.border}`, borderRadius: 4, cursor: busy ? "wait" : "pointer", textAlign: "left", fontFamily: "inherit", opacity: busy ? 0.6 : 1 }}>
                      {r.image_url && (isFramedDoc(r.image_url)
                        ? <div style={{ width: 30, height: 30, borderRadius: 3, background: "#E8175D", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 800, flexShrink: 0 }}>PDF</div>
                        : <img src={r.image_url} alt="" style={{ width: 30, height: 30, borderRadius: 3, objectFit: "cover", border: `1px solid ${C.border}`, flexShrink: 0 }}/>
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.vendor || "Unknown"}</div>
                        <div style={{ fontSize: 12, color: C.muted }}>
                          {fmtDateShort(r.date)} · <span style={{ color: "#C9A96E", fontFamily: "JetBrains Mono, monospace" }}>{formatAmount(r.amount, r.currency)}</span>
                          {closeAmt && <span style={{ color: "#0A8B8F", marginLeft: 6, fontWeight: 700 }}>· amount match</span>}
                          {closeDate && !closeAmt && <span style={{ color: "#C9A96E", marginLeft: 6 }}>· {Math.round(r._dateGap)}d gap</span>}
                        </div>
                      </div>
                      <span style={{ fontSize: 12, color: "#E8175D", fontWeight: 700 }}>Link →</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <div style={{ fontSize: 12, color: C.muted, fontWeight: 700, marginBottom: 6 }}>
            Or upload a new receipt
          </div>
          <input ref={fileRef} type="file" accept="image/*,application/pdf" onChange={onFilePicked} style={{ display: "none" }}/>
          <button onClick={() => fileRef.current?.click()} disabled={busy}
            style={{ width: "100%", background: "transparent", color: "#E8175D", border: "1px dashed #E8175D88", borderRadius: 4, padding: "10px 12px", fontSize: 13.5, fontWeight: 700, cursor: busy ? "wait" : "pointer", fontFamily: "inherit", opacity: busy ? 0.6 : 1 }}>
            {busy ? "Working…" : "↑ Upload PDF or image"}
          </button>

          {err && <div style={{ fontSize: 13, color: "#FF6B6B", marginTop: 10 }}>{err}</div>}
        </div>
      </div>
  );
}

