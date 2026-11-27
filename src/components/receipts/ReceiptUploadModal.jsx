import { currencyFromMarker } from "../../lib/currencyRule";
import { useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { rememberVendorCategory } from "../../lib/categoryRules";
import { matchAfterReceiptSave } from "../../lib/reconcileFlow";
import { authFetch } from "../../lib/authFetch";
import { parseReceipt } from "../../lib/ocr";
import { findDuplicateReceipts } from "../../lib/receiptDuplicates";
import {
  CATEGORIES, uploadReceiptImage, getModelMonth, todayISO, isPdfFile, getPaidFromOptions, UNPAID,
} from "../../lib/receiptUtils";
import { findCardByLast4, findCardById, getCards, rememberVendorCard } from "../../lib/cardRegistry";
import { cardForVendor, historyNote } from "../../lib/vendorCard";
import MoreInfo from "../MoreInfo";

const UPLOADER_OPTIONS = [
  { value: "hendra",   label: "Hendra" },
  { value: "dylan", label: "Dylan" },
];

export default function ReceiptUploadModal({ C, file, onClose, onSaved, currentUser }) {
  const [stage, setStage] = useState("processing");
  const [previewUrl, setPreviewUrl] = useState(null);
  const [extracted, setExtracted] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [uploadedBy, setUploadedBy] = useState(currentUser || "");
  const [paidFrom, setPaidFrom] = useState("");
  const [detectedCard, setDetectedCard] = useState(null);
  const [fromHistory, setFromHistory] = useState(null);
  const [paidByHand, setPaidByHand] = useState(false);
  const [duplicates, setDuplicates] = useState([]);
  const ranRef = useRef(false);

  useEffect(() => {
    if (!file || ranRef.current) return;
    ranRef.current = true;
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    runOcr(file);
    return () => URL.revokeObjectURL(url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  const runOcr = async (f) => {
    setStage("processing");
    setError(null);
    try {
      const data = await parseReceipt(f);
      setExtracted({
        vendor: data.vendor || "",
        date: data.date || todayISO(),
        amount: data.amount ?? "",
        currency: data.currency || "USD",
        category: data.category_suggestion || "G&A - Other",
        category_source: data.category_suggestion ? (data.category_source || "ocr") : "default",
        category_rule: data.category_rule || null,
        confidence: data.confidence || "low",
        card_last4: data.card_last4 || null,
        document_type: data.document_type || "receipt",
        invoice_number: data.invoice_number || "",
        due_date: data.due_date || "",
        payment_terms: data.payment_terms || "",
      });
      if (data.card_last4) {
        const card = findCardByLast4(data.card_last4);
        if (card) {
          setPaidFrom(card.id);
          setDetectedCard(card);
          if (card.home_currency && !currencyFromMarker(data.amount_printed)) data.currency = card.home_currency;
        } else {
          setDetectedCard({ last4: data.card_last4, label: null });
        }
      } else {
        const bill = data.document_type === "invoice" || data.document_type === "quote";
        const hit = await pickFromHistory(data.vendor, { bill });
        if (!hit && bill) setPaidFrom(UNPAID);
      }
      if (data.vendor && data.amount && data.date) {
        setDuplicates(await findDuplicateReceipts(supabase, data, "id, date, vendor, amount, invoice_number, image_url"));
      }
      setStage("review");
    } catch (err) {
      setError(err.message || "Could not read receipt");
      setExtracted({
        vendor: "",
        date: todayISO(),
        amount: "",
        currency: "USD",
        category: "G&A - Other",
        confidence: "low",
      });
      setStage("review");
    }
  };

  const pickFromHistory = async (vendor, { bill = false } = {}) => {
    const validIds = new Set(getPaidFromOptions().map((o) => o.value));
    let hit = await cardForVendor(supabase, vendor, { cards: getCards(), validIds });
    if (hit && bill && hit.from !== "rule") hit = null;
    setFromHistory(hit);
    if (hit) setPaidFrom(hit.paidFrom);
    return hit;
  };

  const vendorChanged = () => {
    if (detectedCard || (paidFrom && !fromHistory) || !extracted?.vendor) return;
    pickFromHistory(extracted.vendor).then((hit) => { if (!hit && fromHistory) setPaidFrom(""); });
  };

  const setF = (k, v) => setExtracted((p) => ({ ...p, [k]: v }));

  const save = async () => {
    if (!file || !extracted) return;
    setSaving(true);
    setError(null);
    try {
      const { path, publicUrl } = await uploadReceiptImage(file, extracted.date);
      const month = getModelMonth(extracted.date);
      const unpaid = paidFrom === UNPAID;
      const { data: saved, error: insertErr } = await supabase.from("receipts").insert({
        type: unpaid ? "invoice" : "receipt",
        date: extracted.date,
        vendor: (extracted.vendor || "").trim() || null,
        amount: parseFloat(extracted.amount) || 0,
        currency: extracted.currency || "USD",
        category: extracted.category || null,
        category_source: extracted.category_source || null,
        image_path: path,
        image_url: publicUrl,
        confidence: extracted.confidence || null,
        paid_from: unpaid ? null : (paidFrom || null),
        card_last4: extracted.card_last4 || null,
        invoice_number: (extracted.invoice_number || "").trim() || null,
        due_date: unpaid && extracted.due_date ? extracted.due_date : null,
        payment_terms: unpaid ? ((extracted.payment_terms || "").trim() || null) : null,
        uploaded_by: uploadedBy || null,
        month,
        status: unpaid ? "pending" : "unmatched",
      }).select("id").single();
      if (insertErr) throw insertErr;
      rememberVendorCategory(extracted.vendor, extracted.category);
      if (paidByHand && !unpaid && paidFrom) await rememberVendorCard(extracted.vendor, paidFrom);
      if (unpaid) {
        onSaved?.({ status: "invoice", vendor: extracted.vendor, amount: parseFloat(extracted.amount) || 0, currency: extracted.currency || "USD", due_date: extracted.due_date || null });
        onClose();
        return;
      }
      setStage("matching");
      const outcome = await matchAfterReceiptSave(extracted.date, saved?.id);
      onSaved?.(outcome);
      onClose();
    } catch (err) {
      setError(err.message || "Could not save receipt");
    } finally {
      setSaving(false);
    }
  };

  const conf = extracted?.confidence || "low";
  const confColor = conf === "high" ? "#2F8F4E" : conf === "medium" ? "#E2F74B" : "#D7262B";
  const iS = { width: "100%", padding: "8px 10px", background: C.inputBg, border: `1px solid ${C.borderLight}`, borderRadius: 4, color: C.text, fontSize: 14.5, fontFamily: "inherit", outline: "none", boxSizing: "border-box" };
  const pdf = isPdfFile(file);

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 1100, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: C.modalBg, border: `1px solid ${C.border}`, borderRadius: 8, padding: 20, width: 540, maxHeight: "88vh", overflowY: "auto" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
          <div style={{ fontSize: 14.5, fontWeight: 700, color: C.text }}>
            {stage === "processing" ? "Reading receipt…" : stage === "matching" ? "Saved · matching against bank lines…" : "Review & Save"}
          </div>
          {(stage === "review" || stage === "matching") && extracted && (
            <div style={{ fontSize: 12, fontWeight: 700, color: confColor }}>
              {conf} confidence
            </div>
          )}
        </div>

        {stage === "processing" && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", padding: "28px 0" }}>
            {previewUrl && (pdf
              ? <PdfBadge filename={file?.name} C={C} dim />
              : <img src={previewUrl} alt="" style={{ maxWidth: "100%", maxHeight: 280, borderRadius: 6, border: `1px solid ${C.border}`, opacity: 0.5, marginBottom: 18 }} />)}
            <div style={{ width: 36, height: 36, borderRadius: "50%", border: `3px solid ${C.borderLight}`, borderTopColor: C.accent, animation: "tenplusspin 0.9s linear infinite" }} />
            <div style={{ fontSize: 14.5, color: C.text, marginTop: 14 }}>Reading {pdf ? "PDF" : "receipt"}…</div>
            <style>{`@keyframes tenplusspin { to { transform: rotate(360deg) } }`}</style>
          </div>
        )}

        {(stage === "review" || stage === "matching") && extracted && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            <div>
              {previewUrl && (pdf
                ? <iframe src={previewUrl} title="receipt PDF" style={{ width: "100%", height: 360, border: `1px solid ${C.border}`, borderRadius: 6, background: "#fff" }} />
                : <img src={previewUrl} alt="" style={{ width: "100%", maxHeight: 360, objectFit: "contain", borderRadius: 6, border: `1px solid ${C.border}`, background: "#000" }} />)}
            </div>
            <div>
              <Field C={C} label="Vendor"><input value={extracted.vendor} onChange={(e) => setF("vendor", e.target.value)} onBlur={vendorChanged} style={iS} /></Field>
              <Field C={C} label="Date"><input type="date" value={extracted.date} onChange={(e) => setF("date", e.target.value)} style={iS} /></Field>
              <Field C={C} label="Amount">
                <div style={{ display: "flex", gap: 6 }}>
                  <div style={{ position: "relative", flex: 1 }}>
                    <span style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: C.muted, fontFamily: "JetBrains Mono, monospace", fontSize: 14.5 }}>$</span>
                    <input type="number" step="0.01" inputMode="decimal" value={extracted.amount} onChange={(e) => setF("amount", e.target.value)} style={{ ...iS, paddingLeft: 22, fontFamily: "JetBrains Mono, monospace" }} />
                  </div>
                  <select value={extracted.currency || "USD"} onChange={(e) => setF("currency", e.target.value)} style={{ ...iS, width: 80, flexShrink: 0 }}>
                    {["USD","CAD","EUR","GBP","AUD","MXN"].map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </Field>
              <Field C={C} label="Category">
                <select value={extracted.category} onChange={(e) => setExtracted((p) => ({ ...p, category: e.target.value, category_source: "user" }))} title={extracted.category_source === "rule" ? `Auto — matched rule “${extracted.category_rule}”` : "Model's guess — saving makes it the rule for this vendor"} style={iS}>
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </Field>
              <Field C={C} label="Paid By">
                {detectedCard && (
                  <div style={{ marginBottom: 5, fontSize: 12, padding: "3px 8px", borderRadius: 3, display: "inline-flex", alignItems: "center", gap: 5,
                    background: detectedCard.label ? "rgba(10,139,143,0.12)" : "rgba(232,23,93,0.10)",
                    color: detectedCard.label ? "#2F8F4E" : "#D7262B",
                    border: `1px solid ${detectedCard.label ? "rgba(10,139,143,0.3)" : "rgba(232,23,93,0.3)"}` }}>
                    {detectedCard.label ? `✓ Card ****${detectedCard.last4} → ${detectedCard.label}` : `⚠ Card ****${detectedCard.last4} not in registry`}
                  </div>
                )}
                {!detectedCard && fromHistory && paidFrom === fromHistory.paidFrom && (
                  <div style={{ marginBottom: 5, fontSize: 12, padding: "3px 8px", borderRadius: 3, display: "inline-flex", alignItems: "center", gap: 5,
                    background: "rgba(10,139,143,0.12)", color: "#2F8F4E", border: "1px solid rgba(10,139,143,0.3)" }}>
                    ✓ {historyNote(fromHistory, findCardById(fromHistory.paidFrom)?.label)}
                  </div>
                )}
                <select value={paidFrom} onChange={(e) => { setPaidFrom(e.target.value); setFromHistory(null); setPaidByHand(true); }} style={iS}>
                  <option value="">—</option>
                  {getPaidFromOptions({ withUnpaid: true }).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
              {paidFrom === UNPAID && (
                <>
                  <MoreInfo style={{ fontSize: 12.5, color: "#E2F74B", margin: "-4px 0 8px", lineHeight: 1.45 }}>
                    Files as an invoice: it goes to To do › Invoices due, and the expense is booked when you mark it paid there.
                  </MoreInfo>
                  <Field C={C} label="Due date"><input type="date" value={extracted.due_date || ""} onChange={(e) => setF("due_date", e.target.value)} style={iS} /></Field>
                  <Field C={C} label="Terms"><input value={extracted.payment_terms || ""} onChange={(e) => setF("payment_terms", e.target.value)} placeholder="Net 30, Due on receipt…" style={iS} /></Field>
                  <Field C={C} label="Invoice #"><input value={extracted.invoice_number || ""} onChange={(e) => setF("invoice_number", e.target.value)} style={iS} /></Field>
                </>
              )}
              <Field C={C} label="Uploaded By">
                <select value={uploadedBy} onChange={(e) => setUploadedBy(e.target.value)} style={iS}>
                  <option value="">—</option>
                  {UPLOADER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>

              {duplicates.length > 0 && (
                <div style={{ background: "rgba(201,169,110,0.12)", border: "1px solid rgba(201,169,110,0.4)", borderRadius: 6, padding: "8px 12px", marginTop: 8, fontSize: 13 }}>
                  <div style={{ fontWeight: 700, color: "#E2F74B", marginBottom: 4 }}>⚠ Possible duplicate{duplicates.length > 1 ? "s" : ""}</div>
                  {duplicates.map((d) => (
                    <div key={d.id} style={{ color: "#E2F74B", fontSize: 12, display: "flex", gap: 8 }}>
                      <span>{d.date}</span>
                      <span>{d.vendor}</span>
                      <span style={{ fontFamily: "JetBrains Mono, monospace" }}>${parseFloat(d.amount).toFixed(2)}</span>
                      {d.invoice_number && <span>#{d.invoice_number}</span>}
                      {d.reason === "number" && <span style={{ fontWeight: 700 }}>same number</span>}
                    </div>
                  ))}
                  <div style={{ color: "#E2F74B", fontSize: 12, marginTop: 4 }}>Save anyway if this is a separate charge.</div>
                </div>
              )}

              {error && <div style={{ background: "rgba(232,23,93,0.12)", border: "1px solid #E8175D55", color: "#D7262B", padding: "8px 12px", borderRadius: 6, fontSize: 13.5, marginTop: 8 }}>{error}</div>}

              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 14 }}>
                <button onClick={onClose} disabled={saving} style={{ padding: "8px 14px", background: "transparent", color: C.muted, border: `1px solid ${C.borderLight}`, borderRadius: 4, cursor: "pointer", fontSize: 13.5 }}>Discard</button>
                <button onClick={save} disabled={saving} style={{ padding: "8px 16px", background: "#D7262B", color: "#fff", border: "none", borderRadius: 4, cursor: saving ? "wait" : "pointer", fontSize: 13.5, fontWeight: 700, opacity: saving ? 0.7 : 1 }}>
                  {saving ? "Saving…" : "Save"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Field({ C, label, children }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: C.muted, marginBottom: 4 }}>{label}</div>
      {children}
    </div>
  );
}

function PdfBadge({ filename, C, dim }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, padding: "20px 12px", marginBottom: 18, opacity: dim ? 0.5 : 1 }}>
      <div style={{ width: 56, height: 72, borderRadius: 4, background: "#D7262B", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 800 }}>PDF</div>
      <div style={{ fontSize: 13, color: C.muted, maxWidth: 220, textAlign: "center", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{filename || "document.pdf"}</div>
    </div>
  );
}
