import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { authFetch } from "../../lib/authFetch";
import { formatAmount, fmtDateShort, getModelMonth, getPaidFromOptions } from "../../lib/receiptUtils";
import { DocView } from "./DocView";
import MoreInfo from "../MoreInfo";
import { bucketFromCategory } from "../../lib/categories";
import { pingModelSync } from "../../lib/modelSync";

export function documentKey(r) {
  const vendorSlug = (r.vendor || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 24);
  if (!vendorSlug) return null;
  const invNum = (r.invoice_number || "").replace(/^#+/, "").trim().toLowerCase();
  const date = (r.date || "").slice(0, 10) || "?";
  const amt = Math.round((parseFloat(r.amount) || 0) * 100);
  return invNum ? `${vendorSlug}::inv::${invNum}::${date}` : `${vendorSlug}::amt::${amt}::${date}`;
}
export const invoiceKey = documentKey;

export function daysUntilDue(r) {
  if (!r.due_date) return null;
  const today = startOfDay(new Date());
  return Math.round((new Date(r.due_date + "T00:00:00") - today) / 86400000);
}

export async function triggerGmailScan({ since, onProgress } = {}) {
  const MAX_ROUNDS = 80, MAX_RETRIES = 3;
  const total = { scanned: 0, already_saved: 0, new_documents: 0, new_communications: 0, auto_retired: 0, remaining: 0, rounds: 0, new_rows: [], errors: [], skipped: [], per_account: {}, accounts: [] };
  let ledgerAfter = null, retries = 0;
  for (let round = 1; round <= MAX_ROUNDS; round++) {
    const body = { driver: "client", ...(since ? { since } : {}), ...(ledgerAfter ? { ledger_after: ledgerAfter } : {}) };
    const r = await authFetch("/.netlify/functions/scan-inbox", { method: "POST", body: JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      if ((r.status === 502 || r.status === 504) && retries++ < MAX_RETRIES) { onProgress?.({ round, filed: total.new_rows.length, remaining: total.remaining, retry: true }); continue; }
      const err = new Error(data.error || `HTTP ${r.status}`); err.partial = total; throw err;
    }
    retries = 0;
    ledgerAfter = data.ledger_after || ledgerAfter;
    total.rounds = round;
    total.scanned = data.scanned ?? total.scanned;
    total.already_saved = data.already_saved ?? total.already_saved;
    total.new_documents += data.new_documents || 0;
    total.new_communications += data.new_communications || 0;
    total.auto_retired += data.auto_retired || 0;
    total.new_rows.push(...(data.new_rows || []));
    total.errors.push(...(data.errors || []));
    total.skipped.push(...(data.skipped || []));
    total.remaining = data.remaining || 0;
    total.scan_mode = data.scan_mode; total.since_epoch = data.since_epoch;
    total.accounts = data.accounts || total.accounts; total.per_account = data.per_account || total.per_account;
    onProgress?.({ round, filed: total.new_rows.length, remaining: total.remaining });
    if (!total.remaining) break;
  }
  if (!total.errors.length) delete total.errors;
  if (!total.skipped.length) delete total.skipped;
  return total;
}

export function MarkPaidDrawer({ inv, C, onClose, onConfirmed, sb = supabase }) {
  const today = new Date().toISOString().slice(0, 10);
  const [paidDate, setPaidDate] = useState(today);
  const paidFromOptions = getPaidFromOptions();
  const defaultPaidFrom = inv.paid_from
    || paidFromOptions.find((o) => o.card)?.value
    || paidFromOptions[0]?.value
    || "";
  const [paidFrom, setPaidFrom] = useState(defaultPaidFrom);
  const [ref, setRef]           = useState("");
  const [saving, setSaving]     = useState(false);
  const [err, setErr]           = useState("");

  const confirm = async () => {
    setSaving(true);
    setErr("");
    try {
      const { error: upErr } = await sb.from("receipts").update({
        status: "paid",
        paid_date: paidDate,
        paid_from: paidFrom || null,
        payment_ref: ref.trim() || null,
      }).eq("id", inv.id);
      if (upErr) throw upErr;

      const { error: txErr } = await sb.from("transactions").insert({
        date: paidDate,
        description: `${inv.vendor || "Vendor"} — ${inv.invoice_number ? `Invoice #${inv.invoice_number}` : "Invoice"}`,
        vendor: inv.vendor || null,
        vendor_id: inv.vendor_id || null,
        amount: parseFloat(inv.amount) || 0,
        category: inv.category || null,
        bucket: bucketFromCategory(inv.category || "G&A - Other") || "G&A",
        month: getModelMonth(paidDate),
        source: "invoice",
        receipt_id: inv.id,
        source_account_id: paidFrom || null,
        status: "confirmed",
        notes: ref.trim() || null,
      });
      if (txErr) throw txErr;
      pingModelSync();
      onConfirmed();
    } catch (e) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 1100, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: C.modalBg, border: `1px solid ${C.border}`, borderRadius: 10, padding: 24, width: 460, maxWidth: "100%" }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: C.muted, marginBottom: 4 }}>
          Mark Paid
        </div>
        <div style={{ fontSize: 17, fontWeight: 700, color: C.text, marginBottom: 4 }}>
          {inv.invoice_number ? `Invoice #${inv.invoice_number}` : "Invoice"}
        </div>
        <div style={{ fontSize: 14.5, color: C.muted, marginBottom: 14 }}>
          {inv.vendor || "Unknown vendor"} · <span style={{ fontFamily: "JetBrains Mono, monospace", color: "#E2F74B" }}>{formatAmount(inv.amount)}</span>
        </div>

        {inv.image_url && <div style={{ marginBottom: 14 }}><DocView url={inv.image_url} path={inv.image_path} style={{ height: 220, border: `1px solid ${C.border}` }} /></div>}

        <Field label="Payment date" C={C}>
          <input type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} style={inputStyle(C)} />
        </Field>
        <Field label="Paid from" C={C}>
          <select value={paidFrom} onChange={(e) => setPaidFrom(e.target.value)} style={inputStyle(C)}>
            <option value="">— select card or account —</option>
            {paidFromOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        <Field label="Reference (optional)" C={C}>
          <input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="confirmation #, memo…" style={inputStyle(C)} />
        </Field>

        {err && <div style={{ fontSize: 13.5, color: "#D7262B", margin: "10px 0" }}>{err}</div>}

        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 16 }}>
          <button onClick={onClose} disabled={saving} style={{ padding: "8px 14px", background: "transparent", color: C.muted, border: `1px solid ${C.borderLight}`, borderRadius: 4, cursor: "pointer", fontSize: 13.5 }}>Cancel</button>
          <button onClick={confirm} disabled={saving} style={{ padding: "8px 18px", background: "#2F8F4E", color: "#fff", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 13.5, fontWeight: 700, opacity: saving ? 0.6 : 1 }}>
            {saving ? "Confirming…" : "Confirm payment"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({ label, C, children }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ fontSize: 12, color: C.muted, fontWeight: 600, marginBottom: 4 }}>{label}</div>
      {children}
    </div>
  );
}

function inputStyle(C) {
  return { width: "100%", padding: "8px 10px", background: C.inputBg, border: `1px solid ${C.borderLight}`, borderRadius: 4, color: C.text, fontSize: 13.5, fontFamily: "inherit", outline: "none", boxSizing: "border-box" };
}

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function EditInvoiceModal({ inv, C, onClose, onSaved, sb = supabase }) {
  const [draft, setDraft] = useState({
    vendor:         inv.vendor || "",
    invoice_number: inv.invoice_number || "",
    date:           inv.date || "",
    due_date:       inv.due_date || "",
    amount:         inv.amount ?? "",
    currency:       inv.currency || "USD",
    category:       inv.category || "",
    payment_terms:  inv.payment_terms || "",
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const set = (k, v) => setDraft((d) => ({ ...d, [k]: v }));
  const iS = inputStyle(C);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") save(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setErr("");
    try {
      const { error } = await sb.from("receipts").update({
        vendor:         draft.vendor.trim() || null,
        invoice_number: draft.invoice_number.trim() || null,
        date:           draft.date || null,
        due_date:       draft.due_date || null,
        amount:         parseFloat(draft.amount) || 0,
        currency:       draft.currency || "USD",
        category:       draft.category || null,
        payment_terms:  draft.payment_terms.trim() || null,
      }).eq("id", inv.id);
      if (error) throw error;
      onSaved();
    } catch (e) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div onClick={save} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 1100, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: C.modalBg, border: `1px solid ${C.border}`, borderRadius: 10, padding: 24, width: 460, maxWidth: "100%" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: C.muted }}>Edit Invoice</div>
          <button onClick={save} title="Close (saves)" style={{ background: "none", border: "none", color: C.muted, fontSize: 18, cursor: "pointer", lineHeight: 1 }}>×</button>
        </div>
        <MoreInfo style={{ fontSize: 12, color: C.muted, marginBottom: 14 }}>Saved when you close — click outside, ×, or Esc</MoreInfo>

        <Field label="Vendor" C={C}><input value={draft.vendor} onChange={(e) => set("vendor", e.target.value)} style={iS} /></Field>
        <Field label="Invoice #" C={C}><input value={draft.invoice_number} onChange={(e) => set("invoice_number", e.target.value)} style={iS} /></Field>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <Field label="Date" C={C}><input type="date" value={draft.date} onChange={(e) => set("date", e.target.value)} style={{ ...iS, colorScheme: "dark" }} /></Field>
          <Field label="Due Date" C={C}><input type="date" value={draft.due_date} onChange={(e) => set("due_date", e.target.value)} style={{ ...iS, colorScheme: "dark" }} /></Field>
        </div>
        <Field label="Amount" C={C}>
          <div style={{ display: "flex", gap: 8 }}>
            <input type="number" step="0.01" value={draft.amount} onChange={(e) => set("amount", e.target.value)} style={{ ...iS, flex: 1, fontFamily: "JetBrains Mono, monospace" }} />
            <select value={draft.currency} onChange={(e) => set("currency", e.target.value)} style={{ ...iS, width: 80, flexShrink: 0 }}>
              {["USD","CAD","EUR","GBP","AUD","MXN"].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </Field>
        <Field label="Payment Terms" C={C}><input value={draft.payment_terms} onChange={(e) => set("payment_terms", e.target.value)} placeholder="Net 30, Due on receipt…" style={iS} /></Field>

        {err && <div style={{ fontSize: 13.5, color: "#D7262B", margin: "8px 0" }}>{err}</div>}

        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 16 }}>
          <button onClick={onClose} disabled={saving} title="Close without keeping these edits" style={{ padding: "8px 14px", background: "transparent", color: "#D7262B", border: "1px solid rgba(226,247,75,0.3)", borderRadius: 4, cursor: "pointer", fontSize: 13.5 }}>Discard edits</button>
          <button onClick={save} disabled={saving} style={{ padding: "8px 18px", background: C.accent, color: C.accentOn, border: "none", borderRadius: 4, cursor: saving ? "wait" : "pointer", fontSize: 13.5, fontWeight: 700, opacity: saving ? 0.7 : 1 }}>
            {saving ? "Saving…" : "Close"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ScanResultModal({ C, result, onClose, onScanAgain }) {
  const rows = result.new_rows || [];
  const invoices = rows.filter((r) => r.type === "invoice" || r.type === "quote");
  const receipts = rows.filter((r) => r.type === "receipt");
  const other    = rows.filter((r) => !["invoice","quote","receipt"].includes(r.type));
  const hasNew   = rows.length > 0;
  const hasMore  = result.remaining > 0;
  const hasErrors = (result.errors || []).length > 0;

  const Row = ({ r }) => {
    const isInv = r.type === "invoice" || r.type === "quote";
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 0", borderBottom: `1px solid ${C.border}` }}>
        <div style={{ width: 6, height: 6, borderRadius: "50%", flexShrink: 0, background: isInv ? "#E2F74B" : "#2F8F4E" }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14.5, fontWeight: 600, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {r.vendor || "Unknown vendor"}
            {r.invoice_number ? <span style={{ fontWeight: 400, color: C.muted, marginLeft: 6, fontSize: 13 }}>#{r.invoice_number}</span> : null}
          </div>
          <div style={{ fontSize: 13, color: C.muted, marginTop: 1 }}>
            {fmtDateShort(r.date)}
            {r.due_date ? <span style={{ color: "#E2F74B", marginLeft: 6 }}>due {fmtDateShort(r.due_date)}</span> : null}
          </div>
        </div>
        <div style={{ fontSize: 14.5, fontFamily: "JetBrains Mono, monospace", color: C.text, flexShrink: 0 }}>
          {formatAmount(r.amount, r.currency)}
        </div>
        <div style={{ fontSize: 12, fontWeight: 700, color: isInv ? "#E2F74B" : "#2F8F4E", flexShrink: 0 }}>
          {isInv ? "Invoice" : "Receipt"}
        </div>
      </div>
    );
  };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 200, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: C.modalBg || C.card, border: `1px solid ${C.border}`, borderRadius: 10, width: "min(96vw, 580px)", maxHeight: "80vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>

        {}
        <div style={{ padding: "16px 20px", borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <div style={{ fontSize: 14.5, fontWeight: 700, color: C.text }}>
              {hasNew ? `${rows.length} new item${rows.length !== 1 ? "s" : ""} pulled in` : "Scan complete — nothing new"}
            </div>
            <div style={{ fontSize: 13, color: C.muted, marginTop: 3 }}>
              {result.scanned} emails scanned · {result.already_saved} already in app
              {hasErrors ? <span style={{ color: "#D7262B", marginLeft: 8 }}>· {result.errors.length} error{result.errors.length > 1 ? "s" : ""}</span> : null}
            </div>
          </div>
          <button onClick={onClose} style={{ background: "transparent", border: `1px solid ${C.borderLight}`, color: C.muted, borderRadius: 4, padding: "4px 10px", fontSize: 13, cursor: "pointer" }}>Close</button>
        </div>

        {}
        <div style={{ overflowY: "auto", flex: 1, padding: "4px 20px 12px" }}>
          {!hasNew && (
            <div style={{ padding: "28px 0", textAlign: "center", color: C.muted, fontSize: 14.5 }}>
              All emails in the selected window were already imported.
            </div>
          )}

          {invoices.length > 0 && (
            <>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#E2F74B", padding: "14px 0 4px" }}>
                Invoices added to Payables ({invoices.length})
              </div>
              {invoices.map((r) => <Row key={r.id} r={r} />)}
            </>
          )}

          {receipts.length > 0 && (
            <>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#2F8F4E", padding: "14px 0 4px" }}>
                Receipts added to Ledger ({receipts.length})
              </div>
              {receipts.map((r) => <Row key={r.id} r={r} />)}
            </>
          )}

          {other.length > 0 && (
            <>
              <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, padding: "14px 0 4px" }}>
                Other ({other.length})
              </div>
              {other.map((r) => <Row key={r.id} r={r} />)}
            </>
          )}

          {(result.auto_retired > 0) && (
            <>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#055787", padding: "14px 0 4px" }}>
                Invoices auto-retired ({result.auto_retired}) — receipt proves card was charged
              </div>
              <MoreInfo style={{ fontSize: 13, color: C.muted, paddingBottom: 8 }}>
                These invoices had a matching receipt in the same batch. They've been marked paid automatically.
              </MoreInfo>
            </>
          )}

          {hasErrors && (
            <div style={{ marginTop: 12, padding: "10px 14px", background: "rgba(226,247,75,0.08)", border: "1px solid rgba(226,247,75,0.3)", borderRadius: 6 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: "#D7262B", marginBottom: 4 }}>Errors ({result.errors.length})</div>
              {result.errors.map((e, i) => (
                <div key={i} style={{ fontSize: 13, color: "#D7262B", opacity: 0.8 }}>{e.subject || e.id}: {e.error}</div>
              ))}
            </div>
          )}
        </div>

        {}
        <div style={{ padding: "12px 20px", borderTop: `1px solid ${C.border}`, display: "flex", alignItems: "center", gap: 10 }}>
          {hasMore && (
            <button onClick={onScanAgain} style={{ padding: "8px 16px", background: "#D7262B", color: "#fff", border: "none", borderRadius: 4, fontSize: 13, fontWeight: 700, cursor: "pointer" }}>
              ↻ SCAN NEXT {result.remaining} EMAILS
            </button>
          )}
          <div style={{ flex: 1 }} />
          {invoices.length > 0 && (
            <MoreInfo style={{ fontSize: 13, color: C.muted }}>
              Invoices are now in the <strong style={{ color: C.text }}>Upcoming / Overdue</strong> sections above
            </MoreInfo>
          )}
          {receipts.length > 0 && !invoices.length && (
            <MoreInfo style={{ fontSize: 13, color: C.muted }}>
              Receipts are now in the <strong style={{ color: C.text }}>Ledger → Receipts</strong> tab
            </MoreInfo>
          )}
        </div>
      </div>
    </div>
  );
}
