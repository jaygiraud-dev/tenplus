import { useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { rememberVendorCategory } from "../../lib/categoryRules";
import { matchAfterReceiptSave } from "../../lib/reconcileFlow";
import { authFetch } from "../../lib/authFetch";
import { parseReceipt } from "../../lib/ocr";
import { findDuplicateReceipts, duplicateLine } from "../../lib/receiptDuplicates";
import {
  CATEGORIES, getPaidFromOptions, uploadReceiptImage, getModelMonth, todayISO, isPdfFile, UNPAID,
} from "../../lib/receiptUtils";
import { findCardByLast4, findCardById, getCards, rememberVendorCard } from "../../lib/cardRegistry";
import { cardForVendor, historyNote } from "../../lib/vendorCard";
import MoreInfo from "../MoreInfo";

const STATUS = { queued: "queued", processing: "processing", review: "review", saving: "saving", saved: "saved", skipped: "skipped", error: "error" };

function initItem(file, idx) {
  return {
    id: idx,
    file,
    status: STATUS.queued,
    previewUrl: URL.createObjectURL(file),
    extracted: null,
    error: null,
  };
}

const UPLOADER_OPTIONS = [
  { value: "hendra",   label: "Hendra" },
  { value: "dylan", label: "Dylan" },
];

export default function BulkReceiptUploadModal({ C, files, onClose, onSaved, currentUser }) {
  const [items, setItems] = useState(() => Array.from(files).map(initItem));
  const [defaultUploader, setDefaultUploader] = useState(currentUser || "");
  const [activeIdx, setActiveIdx] = useState(null);
  const processingRef = useRef(false);

  const update = (id, patch) => setItems((prev) => prev.map((it) => it.id === id ? { ...it, ...patch } : it));

  useEffect(() => {
    if (processingRef.current) return;
    const next = items.find((it) => it.status === STATUS.queued);
    if (!next) return;
    processingRef.current = true;
    update(next.id, { status: STATUS.processing });

    (async () => {
      try {
        const data = await parseReceipt(next.file).catch(() => ({}));
        let paidFrom = "";
        let detectedCard = null;
        if (data.card_last4) {
          const card = findCardByLast4(data.card_last4);
          if (card) { paidFrom = card.id; detectedCard = card; }
          else detectedCard = { last4: data.card_last4, label: null };
        }
        const bill = data.document_type === "invoice" || data.document_type === "quote";
        let fromHistory = null;
        if (!detectedCard && data.vendor) {
          fromHistory = await cardForVendor(supabase, data.vendor, { cards: getCards(), validIds: new Set(getPaidFromOptions().map((o) => o.value)) });
          if (fromHistory && bill && fromHistory.from !== "rule") fromHistory = null;
          if (fromHistory) paidFrom = fromHistory.paidFrom;
        }
        if (!paidFrom && bill) paidFrom = UNPAID;
        let duplicates = [];
        if (data.vendor && data.amount && data.date) {
          duplicates = await findDuplicateReceipts(supabase, data);
        }
        const extracted = {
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
          uploadedBy: defaultUploader,
          paidFrom,
          detectedCard,
          fromHistory,
          duplicates,
        };
        update(next.id, { status: STATUS.review, extracted });
        if (activeIdx === null) setActiveIdx(next.id);
      } catch (err) {
        update(next.id, {
          status: STATUS.review,
          extracted: { vendor: "", date: todayISO(), amount: "", currency: "USD", category: "G&A - Other", confidence: "low", uploadedBy: defaultUploader, paidFrom: "", detectedCard: null },
          error: err.message || "OCR failed",
        });
        if (activeIdx === null) setActiveIdx(next.id);
      } finally {
        processingRef.current = false;
        setTimeout(() => {
          processingRef.current = false;
        }, 100);
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  const setF = (id, k, v) => setItems((prev) => prev.map((it) => it.id === id ? { ...it, extracted: { ...it.extracted, [k]: v } } : it));

  const saveOne = async (item) => {
    if (!item.extracted) return;
    update(item.id, { status: STATUS.saving, error: null });
    try {
      const { path, publicUrl } = await uploadReceiptImage(item.file, item.extracted.date);
      const month = getModelMonth(item.extracted.date);
      const x = item.extracted;
      const unpaid = x.paidFrom === UNPAID;
      const { data: saved, error: insertErr } = await supabase.from("receipts").insert({
        type: unpaid ? "invoice" : "receipt",
        date: x.date,
        vendor: (x.vendor || "").trim() || null,
        amount: parseFloat(x.amount) || 0,
        currency: x.currency || "USD",
        category: x.category || null,
        category_source: x.category_source || null,
        image_path: path,
        image_url: publicUrl,
        confidence: x.confidence || null,
        paid_from: unpaid ? null : (x.paidFrom || null),
        card_last4: x.card_last4 || null,
        invoice_number: (x.invoice_number || "").trim() || null,
        due_date: unpaid && x.due_date ? x.due_date : null,
        payment_terms: unpaid ? ((x.payment_terms || "").trim() || null) : null,
        uploaded_by: x.uploadedBy || null,
        month,
        status: unpaid ? "pending" : "unmatched",
      }).select("id").single();
      if (insertErr) throw insertErr;
      rememberVendorCategory(x.vendor, x.category);
      if (x.paidByHand && !unpaid && x.paidFrom) await rememberVendorCard(x.vendor, x.paidFrom);
      if (unpaid) {
        update(item.id, { status: STATUS.saved, outcome: { status: "invoice" } });
        onSaved?.({ status: "invoice", vendor: x.vendor, amount: parseFloat(x.amount) || 0, currency: x.currency || "USD", due_date: x.due_date || null });
        return;
      }
      update(item.id, { status: STATUS.saved, outcome: { status: "matching" } });
      matchAfterReceiptSave(item.extracted.date, saved?.id).then((outcome) => { update(item.id, { outcome }); onSaved?.(outcome); });
    } catch (err) {
      update(item.id, { status: STATUS.review, error: err.message || "Save failed" });
    }
  };

  const skipOne = (item) => update(item.id, { status: STATUS.skipped });

  const itemsRef = useRef(items);
  useEffect(() => { itemsRef.current = items; }, [items]);

  const saveAll = async () => {
    const toSave = itemsRef.current.filter((it) => it.status === STATUS.review && it.extracted);
    for (const item of toSave) await saveOne(item);
  };

  const skipAllDuplicates = () => {
    setItems((prev) => prev.map((it) =>
      it.status === STATUS.review && it.extracted?.duplicates?.length > 0
        ? { ...it, status: STATUS.skipped }
        : it
    ));
  };

  const allDone = items.every((it) => [STATUS.saved, STATUS.skipped, STATUS.error].includes(it.status));
  const pendingReview = items.filter((it) => it.status === STATUS.review).length;
  const savedCount = items.filter((it) => it.status === STATUS.saved).length;
  const skippedCount = items.filter((it) => it.status === STATUS.skipped).length;
  const duplicateReviewCount = items.filter((it) => it.status === STATUS.review && it.extracted?.duplicates?.length > 0).length;

  const active = activeIdx !== null ? items.find((it) => it.id === activeIdx) : null;

  const iS = { width: "100%", padding: "7px 10px", background: C.inputBg, border: `1px solid ${C.borderLight}`, borderRadius: 4, color: C.text, fontSize: 13.5, fontFamily: "inherit", outline: "none", boxSizing: "border-box" };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", zIndex: 1100, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: C.modalBg, border: `1px solid ${C.border}`, borderRadius: 10, width: "min(96vw, 900px)", maxHeight: "92vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>

        {}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 18px", borderBottom: `1px solid ${C.border}` }}>
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <div style={{ fontSize: 14.5, fontWeight: 700, color: C.text }}>
              Bulk Receipt Upload — {items.length} file{items.length !== 1 ? "s" : ""}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 12, color: C.muted, fontWeight: 600 }}>Uploaded by</span>
              <select value={defaultUploader} onChange={(e) => setDefaultUploader(e.target.value)} style={{ background: C.card, color: C.text, border: `1px solid ${C.borderLight}`, borderRadius: 4, padding: "4px 8px", fontSize: 13, fontFamily: "inherit" }}>
                <option value="">—</option>
                {UPLOADER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {duplicateReviewCount > 0 && (
              <button onClick={skipAllDuplicates} style={{ padding: "6px 14px", background: "transparent", color: "#E2F74B", border: "1px solid rgba(201,169,110,0.5)", borderRadius: 4, cursor: "pointer", fontSize: 13, fontWeight: 700 }}>
                SKIP DUPLICATES ({duplicateReviewCount})
              </button>
            )}
            {pendingReview > 0 && (
              <button onClick={saveAll} style={{ padding: "6px 14px", background: "#D7262B", color: "#fff", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 13, fontWeight: 700 }}>
                SAVE ALL ({pendingReview})
              </button>
            )}
            <button onClick={onClose} style={{ padding: "6px 12px", background: "transparent", color: C.muted, border: `1px solid ${C.borderLight}`, borderRadius: 4, cursor: "pointer", fontSize: 13 }}>
              {allDone ? "Close" : "Cancel"}
            </button>
          </div>
        </div>

        <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
          {}
          <div style={{ width: 220, borderRight: `1px solid ${C.border}`, overflowY: "auto", flexShrink: 0 }}>
            {items.map((item) => {
              const isActive = item.id === activeIdx;
              const statusColor = { queued: C.muted, processing: "#E2F74B", review: "#2F8F4E", saving: "#E2F74B", saved: "#2ECC71", skipped: C.muted, error: "#D7262B" }[item.status];
              const statusIcon = { queued: "○", processing: "⟳", review: "✎", saving: "↑", saved: "✓", skipped: "–", error: "✕" }[item.status];
              return (
                <div key={item.id}
                  onClick={() => item.status !== STATUS.queued && setActiveIdx(item.id)}
                  style={{ padding: "10px 12px", borderBottom: `1px solid ${C.border}`, background: isActive ? `${C.accent}18` : "transparent", cursor: item.status !== STATUS.queued ? "pointer" : "default", display: "flex", gap: 8, alignItems: "center" }}>
                  <div style={{ width: 18, height: 18, borderRadius: "50%", background: isActive ? "#D7262B" : C.card, border: `2px solid ${statusColor}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, color: isActive ? "#fff" : statusColor, flexShrink: 0 }}>
                    {statusIcon}
                  </div>
                  <div style={{ flex: 1, overflow: "hidden" }}>
                    <div style={{ fontSize: 12, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", display: "flex", alignItems: "center", gap: 4 }}>
                      {item.extracted?.duplicates?.length > 0 && <span title="Possible duplicate" style={{ color: "#E2F74B", fontSize: 12 }}>⚠</span>}
                      {item.extracted?.vendor || item.file.name.replace(/\.[^.]+$/, "")}
                    </div>
                    <div style={{ fontSize: 12, color: statusColor, fontWeight: 600 }}>
                      {item.status}{item.extracted?.amount ? ` · $${parseFloat(item.extracted.amount).toFixed(2)}` : ""}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {}
          <div style={{ flex: 1, overflow: "auto", padding: 18 }}>
            {!active && (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100%", color: C.muted, gap: 12 }}>
                <div style={{ fontSize: 28 }}>📥</div>
                <div style={{ fontSize: 13.5 }}>Select a receipt from the list to review</div>
                {savedCount > 0 && <div style={{ fontSize: 13.5, color: "#2ECC71", fontWeight: 600 }}>{savedCount} saved</div>}
              </div>
            )}
            {active && active.status === STATUS.processing && (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100%", gap: 14 }}>
                <div style={{ width: 36, height: 36, borderRadius: "50%", border: `3px solid ${C.borderLight}`, borderTopColor: "#D7262B", animation: "tenplusspin 0.9s linear infinite" }} />
                <div style={{ fontSize: 14.5, color: C.muted }}>Reading {isPdfFile(active.file) ? "PDF" : "receipt"}…</div>
                <style>{`@keyframes tenplusspin { to { transform: rotate(360deg) } }`}</style>
              </div>
            )}
            {active && (active.status === STATUS.review || active.status === STATUS.saving || active.status === STATUS.saved || active.status === STATUS.skipped) && active.extracted && (
              <ReviewPane C={C} item={active} iS={iS} setF={setF} onSave={saveOne} onSkip={skipOne} />
            )}
          </div>
        </div>

        {}
        <div style={{ padding: "8px 18px", borderTop: `1px solid ${C.border}`, display: "flex", gap: 16, fontSize: 12, color: C.muted }}>
          {["queued", "processing", "review", "saved", "skipped", "error"].map((s) => {
            const n = items.filter((it) => it.status === s).length;
            if (!n) return null;
            const col = { queued: C.muted, processing: "#E2F74B", review: "#2F8F4E", saved: "#2ECC71", skipped: C.muted, error: "#D7262B" }[s];
            return <span key={s} style={{ color: col, fontWeight: 600 }}>{n} {s}</span>;
          })}
        </div>
      </div>
    </div>
  );
}

function ReviewPane({ C, item, iS, setF, onSave, onSkip }) {
  const { id, file, extracted, error, status, previewUrl } = item;
  const pdf = isPdfFile(file);
  const conf = extracted?.confidence || "low";
  const confColor = conf === "high" ? "#2F8F4E" : conf === "medium" ? "#E2F74B" : "#D7262B";
  const isSaved = status === STATUS.saved;
  const outcome = item.outcome;
  const outcomeLine = !isSaved ? null : !outcome || outcome.status === "matching" ? "Saved · matching against bank lines…"
    : outcome.status === "matched" ? `Reconciled ↔ ${outcome.line?.description || "bank line"}${outcome.line ? ` · ${outcome.line.date}` : ""}`
    : outcome.status === "invoice" ? "Filed as an invoice · To do › Invoices due"
    : outcome.status === "booked" ? "Saved · counted, waiting for its bank line" : "Saved · waiting for its bank line";
  const isSaving = status === STATUS.saving;
  const isSkipped = status === STATUS.skipped;
  const hasDupes = (extracted?.duplicates?.length || 0) > 0;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 18, height: "100%" }}>
      <div style={{ display: "flex", alignItems: "flex-start" }}>
        {pdf
          ? <iframe src={previewUrl} title="receipt" style={{ width: "100%", height: 360, border: `1px solid ${C.border}`, borderRadius: 6, background: "#fff" }} />
          : <img src={previewUrl} alt="" style={{ width: "100%", maxHeight: 360, objectFit: "contain", borderRadius: 6, border: `1px solid ${C.border}`, background: "#000" }} />}
      </div>
      <div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 160 }}>{file.name}</div>
          <div style={{ fontSize: 12, fontWeight: 700, color: confColor, flexShrink: 0 }}>{conf} conf</div>
        </div>

        <BField C={C} label="Vendor">
          <input disabled={isSaved} value={extracted.vendor} onChange={(e) => setF(id, "vendor", e.target.value)} style={iS} />
        </BField>
        <BField C={C} label="Date">
          <input type="date" disabled={isSaved} value={extracted.date} onChange={(e) => setF(id, "date", e.target.value)} style={iS} />
        </BField>
        <BField C={C} label="Amount">
          <div style={{ display: "flex", gap: 6 }}>
            <div style={{ position: "relative", flex: 1 }}>
              <span style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: C.muted, fontFamily: "JetBrains Mono, monospace", fontSize: 13.5 }}>$</span>
              <input type="number" step="0.01" inputMode="decimal" disabled={isSaved} value={extracted.amount} onChange={(e) => setF(id, "amount", e.target.value)} style={{ ...iS, paddingLeft: 22, fontFamily: "JetBrains Mono, monospace" }} />
            </div>
            <div style={{ display: "flex", borderRadius: 4, overflow: "hidden", border: `1px solid ${C.borderLight}`, flexShrink: 0 }}>
              {["USD", "CAD"].map((cur) => (
                <button key={cur} disabled={isSaved} onClick={() => setF(id, "currency", cur)}
                  style={{ padding: "0 10px", background: extracted.currency === cur ? (cur === "CAD" ? "#2F8F4E" : "#1a5fa8") : C.inputBg, color: extracted.currency === cur ? "#fff" : C.muted, border: "none", cursor: isSaved ? "default" : "pointer", fontSize: 13, fontWeight: 700, fontFamily: "inherit" }}>
                  {cur}
                </button>
              ))}
            </div>
          </div>
        </BField>
        <BField C={C} label="Category">
          <select disabled={isSaved} value={extracted.category} onChange={(e) => { setF(id, "category", e.target.value); setF(id, "category_source", "user"); }} title={extracted.category_source === "rule" ? `Auto — matched rule “${extracted.category_rule}”` : "Model's guess — saving makes it the rule for this vendor"} style={iS}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </BField>
        <BField C={C} label="Paid By">
          {extracted.detectedCard && (
            <div style={{ marginBottom: 4, fontSize: 12, padding: "2px 7px", borderRadius: 3, display: "inline-flex", alignItems: "center", gap: 4,
              background: extracted.detectedCard.label ? "rgba(10,139,143,0.12)" : "rgba(232,23,93,0.10)",
              color: extracted.detectedCard.label ? "#2F8F4E" : "#D7262B" }}>
              {extracted.detectedCard.label ? `✓ ****${extracted.detectedCard.last4} → ${extracted.detectedCard.label}` : `⚠ ****${extracted.detectedCard.last4} not in registry`}
            </div>
          )}
          {!extracted.detectedCard && extracted.fromHistory && extracted.paidFrom === extracted.fromHistory.paidFrom && (
            <div style={{ marginBottom: 4, fontSize: 12, padding: "2px 7px", borderRadius: 3, display: "inline-flex", alignItems: "center", gap: 4,
              background: "rgba(10,139,143,0.12)", color: "#2F8F4E" }}>
              ✓ {historyNote(extracted.fromHistory, findCardById(extracted.fromHistory.paidFrom)?.label)}
            </div>
          )}
          <select disabled={isSaved} value={extracted.paidFrom || ""} onChange={(e) => { setF(id, "paidFrom", e.target.value); setF(id, "paidByHand", true); }} style={iS}>
            <option value="">—</option>
            {getPaidFromOptions({ withUnpaid: true }).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </BField>
        {extracted.paidFrom === UNPAID && (
          <>
            <MoreInfo style={{ fontSize: 12, color: "#E2F74B", margin: "-2px 0 6px", lineHeight: 1.45 }}>Files as an invoice: To do › Invoices due, booked when you mark it paid.</MoreInfo>
            <BField C={C} label="Due date"><input type="date" disabled={isSaved} value={extracted.due_date || ""} onChange={(e) => setF(id, "due_date", e.target.value)} style={iS} /></BField>
            <BField C={C} label="Terms"><input disabled={isSaved} value={extracted.payment_terms || ""} onChange={(e) => setF(id, "payment_terms", e.target.value)} placeholder="Net 30, Due on receipt…" style={iS} /></BField>
            <BField C={C} label="Invoice #"><input disabled={isSaved} value={extracted.invoice_number || ""} onChange={(e) => setF(id, "invoice_number", e.target.value)} style={iS} /></BField>
          </>
        )}
        <BField C={C} label="Uploaded By">
          <select disabled={isSaved} value={extracted.uploadedBy || ""} onChange={(e) => setF(id, "uploadedBy", e.target.value)} style={iS}>
            <option value="">—</option>
            {UPLOADER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </BField>

        {extracted.duplicates?.length > 0 && (
          <div style={{ background: "rgba(201,169,110,0.10)", border: "1px solid rgba(201,169,110,0.35)", borderRadius: 5, padding: "6px 10px", marginTop: 6, fontSize: 12 }}>
            <span style={{ color: "#E2F74B", fontWeight: 700 }}>⚠ Possible duplicate</span>
            {extracted.duplicates.map((d) => (
              <div key={d.id} style={{ color: "#E2F74B", marginTop: 2 }}>{duplicateLine(d)}</div>
            ))}
          </div>
        )}
        {error && <div style={{ background: "rgba(232,23,93,0.12)", border: "1px solid #E8175D55", color: "#D7262B", padding: "7px 10px", borderRadius: 5, fontSize: 13, marginTop: 8 }}>{error}</div>}

        <div style={{ marginTop: 14, display: "flex", justifyContent: "flex-end", gap: 8, alignItems: "center" }}>
          {isSaved && <div style={{ fontSize: 13.5, fontWeight: 700, color: outcome?.status === "matched" ? "#2F8F4E" : "#2ECC71" }}>{outcome?.status === "matched" ? "✓ Reconciled" : "✓ Saved"}<div style={{ fontSize: 12, fontWeight: 500, color: C.muted, letterSpacing: 0, marginTop: 2 }}>{outcomeLine}</div></div>}
          {isSkipped && (
            <>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: C.muted }}>– Skipped</div>
              <button onClick={() => onSave(item)} style={{ padding: "6px 14px", background: "#D7262B", color: "#fff", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 13, fontWeight: 700 }}>
                SAVE ANYWAY
              </button>
            </>
          )}
          {!isSaved && !isSkipped && (
            <>
              {hasDupes && (
                <button onClick={() => onSkip(item)} style={{ padding: "8px 14px", background: "transparent", color: "#E2F74B", border: "1px solid rgba(201,169,110,0.5)", borderRadius: 4, cursor: "pointer", fontSize: 13.5, fontWeight: 700 }}>
                  SKIP
                </button>
              )}
              <button onClick={() => onSave(item)} disabled={isSaving} style={{ padding: "8px 18px", background: "#D7262B", color: "#fff", border: "none", borderRadius: 4, cursor: isSaving ? "wait" : "pointer", fontSize: 13.5, fontWeight: 700, opacity: isSaving ? 0.7 : 1 }}>
                {isSaving ? "Saving…" : "Save"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function BField({ C, label, children }) {
  return (
    <div style={{ marginBottom: 9 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: C.muted, marginBottom: 3 }}>{label}</div>
      {children}
    </div>
  );
}
