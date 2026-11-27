import { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import {
  CATEGORIES, DOC_TYPES, getPaidFromOptions, paidFromLabel, formatAmount, fmtDateShort, modelMonthLabel, getModelMonth, isFramedDoc, captureKind, bucketFromCategory,
  exportTransactionLogCSV, downloadCSV,
} from "../../lib/receiptUtils";
import { findCardByLast4, loadCards } from "../../lib/cardRegistry";
import { rememberVendorCategory } from "../../lib/categoryRules";
import { authFetch } from "../../lib/authFetch";
import { parseReceipt } from "../../lib/ocr";
import { bookReceiptAsExpense, unlinkReceipt, saveReceiptEdit } from "../../lib/reconcileFlow";
import EditReceiptModal from "./EditReceiptModal";
import { DocOverlay } from "./DocView";
import { needsReceipt } from "../../lib/categories";
import { MarkPaidDrawer, documentKey } from "./invoices";
import MoreInfo from "../MoreInfo";
import { Tile, TileRow, Card, CardTitle, Pill, Skeleton, NUM } from "../ui";
import { isCashAccount, cashAccountIds } from "../../lib/cashActuals";
import { getCards } from "../../lib/cardRegistry";

const TYPE_BADGE = {
  receipt:  { bg: "rgba(10,139,143,0.18)",  fg: "#2F8F4E", label: "Receipt" },
  invoice:  { bg: "rgba(201,169,110,0.20)", fg: "#E2F74B", label: "Invoice" },
  contract: { bg: "rgba(122,122,138,0.18)", fg: "#9A9AAA", label: "Contract" },
  quote:    { bg: "rgba(122,122,138,0.18)", fg: "#9A9AAA", label: "Quote" },
  other:    { bg: "rgba(122,122,138,0.18)", fg: "#9A9AAA", label: "Other" },
  bank:     { bg: "rgba(123,140,222,0.18)", fg: "#7B8CDE", label: "Bank line" },
};

export const STATUS_META = {
  needs_category: { color: "#D7262B", label: "Needs category",             hint: "A bank line with no receipt and no category yet. Book it in To do." },
  needs_receipt:  { color: "#D7262B", label: "Needs receipt",              hint: "Booked as an expense from a bank line; the receipt is still missing. Attach it in To do." },
  unmatched:      { color: "#E2F74B", label: "Needs bank line",            hint: "Receipt saved. Not in Budget vs Actual until it is booked or its bank line arrives." },
  booked:         { color: "#7B61FF", label: "Counted · needs bank line",  hint: "Counts in Budget vs Actual now. Still waiting for the bank line to prove it." },
  matched:        { color: "#2F8F4E", label: "Reconciled",                 hint: "Receipt and bank line are one row. Done." },
  pending:        { color: "#B8722D", label: "Invoice due",                hint: "Filed invoice, not paid yet. Mark paid to book the expense." },
  paid:           { color: "#2F8F4E", label: "Paid",                       hint: "Invoice paid; expense booked on the payment date." },
};
const STATUS_TONE = { needs_category: "rose", needs_receipt: "rose", unmatched: "amber", booked: null, matched: "teal", pending: "amber", paid: "teal" };
const statusOf = (r) => r._kind === "bank" ? r.status : (r.status || ((r.type === "invoice" || r.type === "quote") ? "pending" : "unmatched"));

export default function ReceiptLog({ C, refreshKey, onChanged, initialStatus = "all" }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [monthFilter, setMonthFilter] = useState("all");
  const [catFilter, setCatFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  useEffect(() => { if (initialStatus) setStatusFilter(initialStatus); }, [initialStatus]);
  const [linkedLine, setLinkedLine] = useState({});
  const [typeFilter, setTypeFilter] = useState("all");
  const [paidByFilter, setPaidByFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [previewUrl, setPreviewUrl] = useState(null);
  const [editing, setEditing] = useState(null);
  const [payFor, setPayFor] = useState(null);
  const [cards, setCards] = useState([]);
  const [txns, setTxns] = useState([]);

  useEffect(() => { load(); loadTxns(); }, [refreshKey]);
  const exportRows = () => {
    const out = filtered.map((r) => ({ date: r.date, description: r._kind === "bank" ? r._tx.description : (r.notes || ""), vendor: r.vendor, amount: r.amount, category: r.category || "" }));
    downloadCSV(exportTransactionLogCSV(out), `tenplus-ledger-${new Date().toISOString().slice(0, 10)}.csv`);
  };

  const loadTxns = async () => {
    const { data } = await supabase
      .from("transactions")
      .select("bucket, amount, amount_usd, month, status");
    setTxns(data || []);
  };

  const load = async () => {
    setLoading(true);
    const [{ data: recs, error }, { data: linked }, { data: tx }, cardList] = await Promise.all([
      supabase.from("receipts").select("*").order("date", { ascending: false }),
      supabase.from("transactions")
        .select("id, date, description, amount, booked_currency, source_account_id, receipt_id, match_confidence, matched_at")
        .eq("source", "csv").not("receipt_id", "is", null),
      supabase.from("transactions")
        .select("id, date, description, vendor, amount, booked_currency, amount_usd, source_account_id, month, status, category, bucket, auto_booked, match_note, created_at")
        .eq("source", "csv").is("receipt_id", null).in("status", ["imported", "confirmed"])
        .order("date", { ascending: false }),
      loadCards(),
    ]);
    setCards(cardList || []);
    setLinkedLine(Object.fromEntries((linked || []).map((t) => [t.receipt_id, t])));
    const bank = (tx || []).filter((t) => t.status === "imported" || needsReceipt(t)).map((t) => ({
      id: `tx:${t.id}`, _kind: "bank", _tx: t,
      type: "bank", date: t.date, vendor: t.vendor || t.description, amount: t.amount, currency: t.booked_currency || "CAD",
      amount_usd: t.amount_usd, category: t.category, month: t.month, paid_from: t.source_account_id,
      status: t.status === "confirmed" ? "needs_receipt" : "needs_category", notes: t.match_note, created_at: t.created_at,
    }));
    if (!error) setRows([...(recs || []), ...bank].sort((a, b) => (b.date || "").localeCompare(a.date || "")));
    setLoading(false);
  };

  const months = useMemo(() => {
    const set = new Set();
    rows.forEach((r) => r.month && set.add(r.month));
    return Array.from(set).sort((a, b) => b - a);
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (monthFilter !== "all" && r.month !== Number(monthFilter)) return false;
      if (catFilter !== "all" && r.category !== catFilter) return false;
      const st = statusOf(r);
      if (statusFilter === "needs_receipt" && !(st === "needs_receipt" || st === "needs_category")) return false;
      else if (statusFilter === "invoices" && !(st === "pending" || st === "paid")) return false;
      else if (!["all", "needs_receipt", "invoices"].includes(statusFilter) && st !== statusFilter) return false;
      if (typeFilter !== "all" && (r.type || "receipt") !== typeFilter) return false;
      if (paidByFilter !== "all" && (r.paid_from || "") !== paidByFilter) return false;
      if (q) {
        const hay = [r.vendor, r.category, r.notes, r.invoice_number, r.paid_from, r.currency, r.amount, r.amount_usd]
          .map((v) => String(v ?? "").toLowerCase()).join(" ");
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, monthFilter, catFilter, statusFilter, typeFilter, paidByFilter, search]);

  const statusCounts = useMemo(() => {
    const c = { all: rows.length, needs_receipt: 0, unmatched: 0, booked: 0, matched: 0, invoices: 0 };
    rows.forEach((r) => {
      const st = statusOf(r);
      if (st === "needs_receipt" || st === "needs_category") c.needs_receipt += 1;
      else if (st === "pending" || st === "paid") c.invoices += 1;
      else if (c[st] != null) c[st] += 1;
    });
    return c;
  }, [rows]);

  const usdOf = (r) => (r.amount_usd != null ? parseFloat(r.amount_usd) : parseFloat(r.amount) || 0);
  const totalAmt = filtered.reduce((s, r) => s + usdOf(r), 0);

  const updateRow = async (id, patch) => {
    if (String(id).startsWith("tx:")) {
      const txId = id.slice(3);
      const tp = {};
      if ("category" in patch) { tp.category = patch.category || null; tp.bucket = patch.category ? bucketFromCategory(patch.category) : null; }
      if ("date" in patch) { tp.date = patch.date; tp.month = patch.month; }
      if (!Object.keys(tp).length) return;
      const { error } = await supabase.from("transactions").update(tp).eq("id", txId);
      if (error) { alert("Could not save: " + error.message); return; }
      const row = rows.find((r) => r.id === id);
      if (patch.category && row) rememberVendorCategory(row.vendor, patch.category, { bank: true });
      setRows((p) => p.map((r) => (r.id === id ? { ...r, ...patch } : r)));
      onChanged?.();
      return;
    }
    const row = rows.find((r) => r.id === id) || { id };
    try {
      const written = await saveReceiptEdit(row, patch);
      setRows((p) => p.map((r) => (r.id === id ? { ...r, ...written } : r)));
      onChanged?.();
    } catch (e) {
      alert("Could not save receipt: " + (e.message || e));
    }
  };

  const unlinkRow = async (r) => {
    const line = linkedLine[r.id];
    if (!line) return;
    if (!confirm(`Unlink “${r.vendor || "this receipt"}” from the bank line “${line.description}” (${formatAmount(line.amount, line.booked_currency || "CAD")}, ${fmtDateShort(line.date)})?\n\nBoth go back to To do so you can pair them again.`)) return;
    try { await unlinkReceipt(line); await load(); loadTxns(); onChanged?.(); }
    catch (e) { alert("Could not unlink: " + e.message); }
  };

  const [leaving, setLeaving] = useState({});
  const fadeOut = (id) => new Promise((res) => { setLeaving((l) => ({ ...l, [id]: true })); setTimeout(res, 170); });
  const deleteRow = async (id) => {
    const r = rows.find((x) => x.id === id);
    if (r?._kind === "bank") {
      if (!confirm(`Remove this bank line?\n\n${r.vendor} · ${formatAmount(r.amount, r.currency)}\n\nIt comes back if you re-import the same CSV.`)) return;
      await fadeOut(id);
      await supabase.from("transactions").delete().eq("id", r._tx.id);
      setRows((p) => p.filter((x) => x.id !== id));
      onChanged?.();
      return;
    }
    if (!confirm("Delete this receipt? This will not delete the bank transaction it was matched to.")) return;
    await fadeOut(id);
    if (r?.image_path) {
      await supabase.storage.from("receipts").remove([r.image_path]).catch(() => {});
    }
    await supabase.from("receipts").delete().eq("id", id);
    setRows((p) => p.filter((x) => x.id !== id));
    onChanged?.();
  };

  const [booking, setBooking] = useState(false);

  const bookOne = async (r) => {
    if (!confirm(`Book "${r.vendor || "this receipt"}" (${formatAmount(r.amount, r.currency)}) as a ${r.category || "G&A - Other"} expense?\n\nIt counts in Budget vs Actual right away and stays here as "Counted · needs bank line" until its bank line arrives.`)) return;
    setBooking(true);
    try { await bookReceiptAsExpense(r); setRows((p) => p.map((x) => x.id === r.id ? { ...x, status: "booked" } : x)); loadTxns(); onChanged?.(); }
    catch (e) { alert(e.message); }
    setBooking(false);
  };

  const isJunk = (r) => {
    if (r._kind === "bank") return false;
    const amt = parseFloat(r.amount) || 0;
    const isInvoiceish = r.type === "invoice" || r.type === "quote";
    if (r.category === "Ignore") return true;
    if (amt <= 0 && !isInvoiceish) return true;
    return false;
  };
  const junkCount = rows.filter(isJunk).length;
  const cleanJunk = async () => {
    const junkRows = rows.filter(isJunk);
    if (junkRows.length === 0) return;
    if (!confirm(`Delete ${junkRows.length} junk row${junkRows.length === 1 ? "" : "s"}?\n\nThis removes zero-amount items and anything categorized as "Ignore" (e.g. notification emails, signature images). Real receipts/invoices are left alone.`)) return;
    const paths = junkRows.map((r) => r.image_path).filter(Boolean);
    if (paths.length) await supabase.storage.from("receipts").remove(paths).catch(() => {});
    const ids = junkRows.map((r) => r.id);
    await supabase.from("receipts").delete().in("id", ids);
    setRows((p) => p.filter((r) => !ids.includes(r.id)));
    onChanged?.();
  };

  const receiptKey = (r) => (r._kind === "bank" ? null : documentKey(r));
  const dupeGroups = useMemo(() => {
    const g = {};
    rows.forEach((r) => { const k = receiptKey(r); if (k) (g[k] = g[k] || []).push(r); });
    return Object.values(g).filter((arr) => arr.length > 1);
  }, [rows]);
  const dupeCount = dupeGroups.reduce((s, g) => s + (g.length - 1), 0);
  const removeDuplicates = async () => {
    const rank = (r) => (["matched", "booked", "paid"].includes(r.status) ? 100 : 0) + (r.image_url ? 10 : 0);
    const removeIds = [], removePaths = [];
    dupeGroups.forEach((g) => {
      const sorted = [...g].sort((a, b) => rank(b) - rank(a) || new Date(b.date || 0) - new Date(a.date || 0));
      sorted.slice(1).forEach((r) => { removeIds.push(r.id); if (r.image_path) removePaths.push(r.image_path); });
    });
    if (!removeIds.length) { alert("No duplicate receipts found."); return; }
    if (!confirm(`Remove ${removeIds.length} duplicate receipt${removeIds.length === 1 ? "" : "s"}?\n\nKeeps one of each charge (the reconciled/booked copy, or the newest). Also deletes any expense booked from the removed copies so nothing double-counts. Can't be undone.`)) return;
    await supabase.from("transactions").delete().in("receipt_id", removeIds).then(() => {}, () => {});
    if (removePaths.length) await supabase.storage.from("receipts").remove(removePaths).catch(() => {});
    const { error } = await supabase.from("receipts").delete().in("id", removeIds);
    if (error) { alert("Cleanup failed: " + error.message); return; }
    setRows((p) => p.filter((r) => !removeIds.includes(r.id)));
    onChanged?.();
  };

  const TILES = [
    { v: "needs_receipt", l: "Needs receipt", tone: "rose", t: "Bank lines with no receipt attached (and no category yet, or booked from a rule)." },
    { v: "unmatched", l: "Needs bank line", tone: "amber", t: STATUS_META.unmatched.hint },
    { v: "booked", l: "Counted", tone: null, t: STATUS_META.booked.hint },
    { v: "matched", l: "Reconciled", tone: "teal", t: STATUS_META.matched.hint },
    { v: "invoices", l: "Invoices", tone: "amber", t: "Invoices, due and paid." },
    { v: "all", l: "Everything", tone: null, t: "Every row." },
  ];
  const shownLabel = statusFilter === "all" ? "Everything" : (TILES.find((x) => x.v === statusFilter)?.l || "Ledger");
  const field = { background: C.inset, border: `1px solid ${C.border}`, borderRadius: 10, padding: "0 12px", height: 36, fontSize: 14, color: C.text, outline: "none", fontFamily: "inherit" };
  const quiet = { ...field, cursor: "pointer", fontWeight: 700, color: C.text2 };
  return (
    <section className="tv-enter" style={{ padding: "14px 16px 24px" }}>
      <TileRow min={165} style={{ marginBottom: 16 }}>
        {TILES.map((x) => (
          <Tile key={x.v} C={C} onClick={() => setStatusFilter(x.v)} selected={statusFilter === x.v}
            tone={statusCounts[x.v] ? x.tone : null} loud={x.v === "needs_receipt" && !loading && statusCounts.needs_receipt > 0}
            value={loading ? "…" : statusCounts[x.v]} label={x.l} />
        ))}
      </TileRow>

      {(dupeCount > 0 || junkCount > 0) && (
        <div className="tv-toast" style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
          {dupeCount > 0 && <button onClick={removeDuplicates} title="Delete duplicate copies of the same charge (keeps one)" style={{ ...quiet, color: C.amber, background: C.amberTint, borderColor: C.amberLine }}>Remove {dupeCount} duplicate{dupeCount === 1 ? "" : "s"}</button>}
          {junkCount > 0 && <button onClick={cleanJunk} title={`Remove ${junkCount} zero-amount / Ignore-tagged rows`} style={{ ...quiet, color: C.amber, background: C.amberTint, borderColor: C.amberLine }}>Clean {junkCount} junk row{junkCount === 1 ? "" : "s"}</button>}
        </div>
      )}

      <Card C={C} flush
        title={
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <CardTitle C={C} dot={C.goldText}>{shownLabel}</CardTitle>
            <Pill C={C}>{loading ? "…" : filtered.length} row{filtered.length === 1 ? "" : "s"}</Pill>
            {!loading && filtered.length > 0 && <span style={{ fontSize: 15, fontWeight: 800, color: C.goldText, ...NUM }} title="USD equivalent of the rows shown">{formatAmount(totalAmt, "USD")}</span>}
            <MoreInfo inline style={{ fontSize: 12.5, color: C.muted }}>One row per thing you paid for. A receipt and its bank line are the same row once reconciled. Anything that needs a decision is in To do.</MoreInfo>
          </div>
        }
        right={
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ position: "relative" }}>
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search vendor, category, amount…" style={{ ...field, width: 240, paddingRight: search ? 30 : 12 }} />
              {search && <button onClick={() => setSearch("")} title="Clear search" style={{ position: "absolute", right: 6, top: 6, width: 24, height: 24, border: "none", background: "transparent", color: C.muted, cursor: "pointer", fontSize: 13 }}>✕</button>}
            </div>
            <Filter label="Type" value={typeFilter} onChange={setTypeFilter} options={[
              { v: "all", l: "All types" },
              ...DOC_TYPES.map((t) => ({ v: t.value, l: t.label })),
              { v: "bank", l: "Bank line" },
            ]} C={C} />
            <Filter label="Month" value={monthFilter} onChange={setMonthFilter} options={[
              { v: "all", l: "All months" },
              ...months.map((m) => ({ v: m, l: modelMonthLabel(m) })),
            ]} C={C} />
            <Filter label="Category" value={catFilter} onChange={setCatFilter} options={[
              { v: "all", l: "All categories" },
              ...CATEGORIES.map((c) => ({ v: c, l: c })),
            ]} C={C} />
            <Filter label="Paid by" value={paidByFilter} onChange={setPaidByFilter} options={[
              { v: "all", l: "Anyone paid" },
              ...getPaidFromOptions().map((o) => ({ v: o.value, l: o.label })),
            ]} C={C} />
            <button onClick={exportRows} title="Download the rows shown as CSV" style={quiet}>Export CSV</button>
            <button onClick={load} title="Reload" aria-label="Reload" style={{ ...quiet, width: 36, padding: 0 }}>↻</button>
          </div>
        }>
        <div style={{ overflowX: "auto", borderTop: `1px solid ${C.border}` }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead>
              <tr style={{ background: C.inset, position: "sticky", top: 0, zIndex: 1 }}>
                <Th C={C}>Date</Th>
                <Th C={C}>Type</Th>
                <Th C={C}>Vendor</Th>
                <Th C={C} style={{ textAlign: "right" }}>Amount</Th>
                <Th C={C}>Category</Th>
                <Th C={C}>Paid by</Th>
                <Th C={C}>Status</Th>
                <Th C={C}>File</Th>
                <Th C={C} style={{ width: 80 }}></Th>
              </tr>
            </thead>
            <tbody className="tv-stagger">
              {loading && <tr><td colSpan={9} style={{ padding: "18px 20px" }}><Skeleton C={C} rows={6} /></td></tr>}
              {!loading && filtered.length === 0 && <tr><td colSpan={9} style={{ padding: 26, textAlign: "center", color: C.text2, fontSize: 14 }}>{rows.length ? "Nothing matches these filters." : "Nothing yet — upload a receipt or a bank CSV, or capture one with the /scan PWA on your phone."}</td></tr>}
              {!loading && filtered.map((r) => (
                <Row
                  key={r.id}
                  r={r}
                  C={C}
                  txns={txns}
                  leaving={!!leaving[r.id]}
                  onPreview={() => r.image_url && setPreviewUrl(r.image_url)}
                  onEdit={() => setEditing(r)}
                  onUpdate={(patch) => updateRow(r.id, patch)}
                  onDelete={() => deleteRow(r.id)}
                  onBook={() => bookOne(r)}
                  onMarkPaid={() => setPayFor(r)}
                  onUnlink={() => unlinkRow(r)}
                  linkedLine={linkedLine[r.id] || null}
                  cardLabel={(id) => { const c = cards.find((x) => x.id === id); return c ? `${c.label}${c.last4 ? ` ····${c.last4}` : ""}` : ""; }}
                  booking={booking}
                />
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {previewUrl && <DocOverlay url={previewUrl} onClose={() => setPreviewUrl(null)} />}
      {payFor && <MarkPaidDrawer inv={payFor} C={C} onClose={() => setPayFor(null)} onConfirmed={() => { setPayFor(null); load(); loadTxns(); onChanged?.(); }} />}
      {editing && <EditReceiptModal r={editing} C={C} onClose={() => setEditing(null)} onSave={async (patch) => { await updateRow(editing.id, patch); setEditing(null); }} />}
    </section>
  );
}

function Th({ children, C, style }) {
  return (
    <th style={{
      textAlign: "left",
      padding: "10px 12px",
      fontSize: 12.5,
      fontWeight: 700,
      color: C.text2,
      borderBottom: `1px solid ${C.border}`,
      whiteSpace: "nowrap",
      ...style,
    }}>{children}</th>
  );
}

function Row({ r, C, txns, leaving, onPreview, onEdit, onUpdate, onDelete, onBook, onMarkPaid, onUnlink, linkedLine, cardLabel, booking }) {
  const isBank = r._kind === "bank";
  const status = statusOf(r);
  const meta = STATUS_META[status] || STATUS_META.unmatched;
  const dotLabel = meta.label;

  return (
    <tr className={leaving ? "tv-out" : undefined} style={{ borderBottom: `1px solid ${C.border}` }}>
      <td style={{ padding: "10px 12px", color: C.text, whiteSpace: "nowrap" }}>
        <input
          type="date"
          value={r.date || ""}
          onChange={(e) => {
            const newDate = e.target.value;
            if (newDate) onUpdate({ date: newDate, month: getModelMonth(newDate) });
          }}
          title="Document date (printed on the invoice/receipt) — click to edit"
          style={{ background: "transparent", border: "none", color: C.text, fontSize: 14, fontFamily: "inherit", cursor: "text", padding: 0, outline: "none", width: 112, colorScheme: C.mode === "light" ? "light" : "dark" }}
        />
        {r.email_date && r.email_date.slice(0, 10) !== (r.date || "") && (
          <div title="Email received date (when it arrived in the inbox)" style={{ fontSize: 12, color: C.muted, whiteSpace: "nowrap", marginTop: 1 }}>
            ✉ {fmtDateShort(r.email_date)}
          </div>
        )}
      </td>
      <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>
        {(() => {
          const t = TYPE_BADGE[r.type || "receipt"] || TYPE_BADGE.other;
          return <Pill C={C}>{t.label}</Pill>;
        })()}
      </td>
      <td onClick={isBank ? undefined : onEdit} title={isBank ? r._tx.description : "Click to view / edit this receipt"} style={{ padding: "10px 12px", color: C.text, fontWeight: 500, maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", cursor: isBank ? "default" : "pointer" }}>
        <div style={{ fontSize: 15, fontWeight: 700, borderBottom: isBank ? "none" : `1px dashed ${C.borderLight || C.border}`, display: "inline-block" }}>{r.vendor || <span style={{ color: C.muted, fontStyle: "italic" }}>Unknown</span>}</div>
        {isBank && r.notes && <div style={{ fontSize: 12, color: C.muted }}>{r.notes}</div>}
        {linkedLine && (
          <div title={`Reconciled to this bank line${linkedLine.match_confidence === "high" ? " automatically" : ""}${linkedLine.matched_at ? ` on ${fmtDateShort(linkedLine.matched_at)}` : ""}`}
            style={{ fontSize: 12.5, color: C.tealText, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 320 }}>
            ↔ {linkedLine.description} · <span style={{ fontFamily: "JetBrains Mono, monospace" }}>{fmtDateShort(linkedLine.date)} · {formatAmount(linkedLine.amount, linkedLine.booked_currency || "CAD")}</span>{cardLabel?.(linkedLine.source_account_id) ? ` · ${cardLabel(linkedLine.source_account_id)}` : ""}
          </div>
        )}
        {r.invoice_number && (
          <div style={{ fontSize: 12, color: C.muted, fontFamily: "JetBrains Mono, monospace" }}>#{r.invoice_number}</div>
        )}
        {(() => {
          const who = r.uploaded_by ||
            (/dylan/i.test(r.scanned_from || "") ? "dylan" :
             /hendra/i.test(r.scanned_from || "") ? "hendra" : null);
          const isScanned = !r.uploaded_by && r.scanned_from;
          if (!who) return null;
          return (
            <div style={{ fontSize: 12.5, color: C.faint, marginTop: 2 }}>
              {isScanned ? "From email" : "Uploaded"} · {who === "hendra" ? "Hendra" : who === "dylan" ? "Dylan" : who}
            </div>
          );
        })()}
        {r.due_date && r.type === "invoice" && (() => {
          const daysOut = Math.round((new Date(r.due_date) - new Date()) / (1000 * 60 * 60 * 24));
          const overdue = daysOut < 0 && (r.status || "pending") !== "paid";
          return (
            <div style={{ fontSize: 12.5, color: overdue ? C.rose : C.muted, fontWeight: overdue ? 700 : 400 }}>
              due {fmtDateShort(r.due_date)}{overdue ? ` · ${Math.abs(daysOut)}d overdue` : ""}
            </div>
          );
        })()}
      </td>
      <td style={{ padding: "10px 12px", textAlign: "right", color: C.goldText, fontWeight: 700, whiteSpace: "nowrap", fontSize: 15, fontVariantNumeric: "tabular-nums" }}>
        {formatAmount(r.amount, r.currency)}
        {r.currency && r.currency !== "USD" && r.amount_usd != null && (
          <div style={{ fontSize: 12, color: C.muted }}>
            ≈ {formatAmount(r.amount_usd, "USD")}
          </div>
        )}
      </td>
      <td style={{ padding: "10px 12px" }}>
        <select
          value={r.category || ""}
          onChange={(e) => onUpdate({ category: e.target.value })}
          style={{ background: C.inset, color: r.category ? C.text : C.muted, border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 13.5, padding: "5px 8px", fontFamily: "inherit", maxWidth: 190 }}
        >
          <option value="">—</option>
          {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </td>
      <td style={{ padding: "10px 12px" }}>
        {isBank ? <span style={{ fontSize: 13.5, color: C.text2 }}>{cardLabel?.(r.paid_from) || paidFromLabel(r.paid_from) || "—"}</span> : <PaidFromChip r={r} onUpdate={onUpdate} C={C} />}
      </td>
      <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>
        <span title={meta.hint}><Pill C={C} tone={STATUS_TONE[status]}>{dotLabel}</Pill></span>
      </td>
      <td style={{ padding: "10px 12px" }}>
        {r.image_url ? (
          isFramedDoc(r.image_path) || isFramedDoc(r.image_url) ? (
            <div onClick={onPreview} title={captureKind(r.image_path || r.image_url) === "email" ? "Open the email" : "Open PDF"} style={{ width: 34, height: 34, borderRadius: 8, background: "#D7262B", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: captureKind(r.image_path || r.image_url) === "email" ? 13 : 8, fontWeight: 800, cursor: "zoom-in" }}>{captureKind(r.image_path || r.image_url) === "email" ? "✉" : "PDF"}</div>
          ) : (
            <img
              src={r.image_url}
              alt=""
              onClick={onPreview}
              style={{ width: 34, height: 34, borderRadius: 8, objectFit: "cover", cursor: "zoom-in", border: `1px solid ${C.border}` }}
            />
          )
        ) : <span style={{ color: C.muted, fontSize: 13 }}>—</span>}
      </td>
      <td style={{ padding: "10px 12px", whiteSpace: "nowrap", textAlign: "right" }}>
        {status === "unmatched" && (parseFloat(r.amount) || 0) > 0 && (
          <button onClick={onBook} disabled={booking} title="Count it in Budget vs Actual now; the bank line can still attach later"
            style={{ ...rowBtn(C), color: C.tealText, borderColor: C.tealLine, cursor: booking ? "wait" : "pointer" }}>Book</button>
        )}
        {status === "pending" && (
          <button onClick={onMarkPaid} title="Mark this invoice paid and book the expense"
            style={{ ...rowBtn(C), color: C.tealText, borderColor: C.tealLine }}>Mark paid</button>
        )}
        {linkedLine && (
          <button onClick={onUnlink} title="Wrong pairing? Unlink: receipt and bank line both go back to To do"
            style={rowBtn(C)}>Unlink</button>
        )}
        {!isBank && <button onClick={onEdit} title="Edit" aria-label="Edit" style={iconBtn(C)}>✎</button>}
        <button onClick={onDelete} title="Delete" aria-label="Delete" style={{ ...iconBtn(C), color: C.rose }}>✕</button>
      </td>
    </tr>
  );
}

const rowBtn = (C) => ({ background: "transparent", border: `1px solid ${C.border}`, color: C.text2, cursor: "pointer", fontSize: 13, fontWeight: 700, padding: "5px 10px", borderRadius: 8, marginRight: 6, fontFamily: "inherit" });
const iconBtn = (C) => ({ background: "transparent", border: "none", color: C.muted, cursor: "pointer", fontSize: 14, width: 30, height: 30, borderRadius: 8 });

function Filter({ label, value, onChange, options, C }) {
  return (
    <select
      title={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      style={{ background: C.inset, color: value === "all" ? C.text2 : C.text, border: `1px solid ${value === "all" ? C.border : C.text2}`, borderRadius: 10, padding: "0 10px", height: 36, fontSize: 13.5, fontWeight: 700, fontFamily: "inherit", cursor: "pointer", maxWidth: 190 }}
    >
      {options.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
    </select>
  );
}



function PaidFromChip({ r, onUpdate, C }) {
  const paidFrom = r.paid_from;
  const [scanning, setScanning] = useState(false);
  const [picking, setPicking] = useState(false);

  const scanCard = async () => {
    if (!r.image_url) { setPicking(true); return; }
    setScanning(true);
    try {
      const res = await fetch(r.image_url);
      const blob = await res.blob();
      const data = await parseReceipt(blob).catch(() => ({}));
      if (data.card_last4) {
        const card = findCardByLast4(data.card_last4);
        if (card) { onUpdate({ paid_from: card.paid_from }); return; }
      }
    } catch {}
    finally { setScanning(false); }
    setPicking(true);
  };

  const company = (pf) => isCashAccount(pf, cashAccountIds(getCards()));
  const shortLabel = (pf) => {
    const opt = getPaidFromOptions().find((o) => o.value === pf);
    const raw = opt?.label || pf;
    const m = raw.match(/\((\d{4})\)/);
    return m ? `····${m[1]}` : raw.split(/\s+/).slice(0, 2).join(" ");
  };

  if (picking) {
    return (
      <select
        autoFocus
        value={paidFrom || ""}
        onChange={(e) => { onUpdate({ paid_from: e.target.value || null }); setPicking(false); }}
        onBlur={() => setPicking(false)}
        style={{ background: C.inset, color: C.text, border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 13.5, padding: "5px 8px", fontFamily: "inherit" }}
      >
        <option value="">— unset</option>
        {getPaidFromOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    );
  }

  if (!paidFrom) {
    return (
      <button onClick={scanCard} disabled={scanning} title="Click to detect card from receipt image"
        style={{ background: "transparent", border: `1px dashed ${C.borderLight}`, borderRadius: 999, color: scanning ? C.tealText : C.muted, fontSize: 12.5, fontWeight: 700, padding: "4px 11px", cursor: scanning ? "wait" : "pointer", fontFamily: "inherit", minWidth: 70 }}>
        {scanning ? "Scanning…" : "Set card"}
      </button>
    );
  }

  const co = company(paidFrom);
  return (
    <button onClick={() => setPicking(true)} title={`${paidFromLabel(paidFrom)} — ${co ? "company cash" : "shareholder-paid"} · click to change`}
      style={{ background: co ? C.tealTint : C.inset, border: "none", borderRadius: 999, color: co ? C.tealText : C.text2, fontSize: 12.5, fontWeight: 700, padding: "4px 11px", cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" }}>
      {shortLabel(paidFrom)}
    </button>
  );
}
