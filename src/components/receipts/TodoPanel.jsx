import { Fragment, useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { CATEGORIES, formatAmount, fmtDateShort, getModelMonth, modelMonthLabel, isFramedDoc, captureKind } from "../../lib/receiptUtils";
import { loadCards } from "../../lib/cardRegistry";
import { needsReceipt } from "../../lib/categories";
import { loadCategoryRules, categorize } from "../../lib/categoryRules";
import { runMatch, confirmMatch, rejectSuggestion, bookBankLine, ignoreBankLine, bookReceiptAsExpense, lastImportSummary, dismissImportSummary, saveReceiptEdit } from "../../lib/reconcileFlow";
import EditReceiptModal from "./EditReceiptModal";
import { DocOverlay } from "./DocView";
import { pairScore, rankFor } from "../../lib/pairHints";
import AttachReceiptModal from "./AttachReceiptModal";
import { MarkPaidDrawer, invoiceKey, daysUntilDue } from "./invoices";
import MoreInfo from "../MoreInfo";
import { Tile, TileRow, Skeleton } from "../ui";

const TEAL = "#2F8F4E", GOLD = "#E2F74B", ROSE = "#D7262B", VIOLET = "#7B61FF", AMBER = "#B8722D";

export default function TodoPanel({ C, refreshKey, onChanged, onCount, currentUser, onShowReconciled }) {
  const [lines, setLines] = useState([]);
  const [receipts, setReceipts] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [suggested, setSuggested] = useState({});
  const [cards, setCards] = useState([]);
  const [rules, setRules] = useState([]);
  const [reconciledThisMonth, setReconciledThisMonth] = useState(0);
  const [loading, setLoading] = useState(true);
  const [matching, setMatching] = useState(false);
  const [cats, setCats] = useState({});
  const [busy, setBusy] = useState({});
  const [attachFor, setAttachFor] = useState(null);
  const [payFor, setPayFor] = useState(null);
  const [banner, setBanner] = useState(() => lastImportSummary());
  const [monthFilter, setMonthFilter] = useState("all");
  const [showAllLines, setShowAllLines] = useState(false);
  const [preview, setPreview] = useState(null);
  const [editing, setEditing] = useState(null);
  const [pick, setPick] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [dropOn, setDropOn] = useState(null);

  const load = async () => {
    const b = lastImportSummary();
    let bq = null;
    if (b?.months?.length) {
      bq = supabase.from("transactions").select("status, receipt_id, category, bucket").eq("source", "csv").in("month", b.months);
      if (b.card?.id && !b.card.several) bq = bq.eq("source_account_id", b.card.id);
    }
    const [{ data: tx }, { data: rc }, { data: inv }, cardList, ruleList, { count }, bl] = await Promise.all([
      supabase.from("transactions")
        .select("id, date, description, vendor, amount, booked_currency, amount_usd, source_account_id, month, source, status, receipt_id, category, bucket, suggested_receipt_id, match_confidence, match_note, auto_booked, rejected_receipt_ids")
        .eq("source", "csv").is("receipt_id", null).in("status", ["imported", "confirmed"])
        .order("date", { ascending: false }),
      supabase.from("receipts")
        .select("id, date, vendor, amount, currency, amount_usd, category, category_source, image_url, image_path, status, paid_from, month, type, invoice_number")
        .in("status", ["unmatched", "booked"]).in("type", ["receipt", "other", "contract"])
        .order("date", { ascending: false }),
      supabase.from("receipts").select("*").in("type", ["invoice", "quote"]).in("status", ["pending", "paid"])
        .order("due_date", { ascending: true, nullsFirst: false }),
      loadCards(),
      loadCategoryRules(),
      supabase.from("transactions").select("id", { count: "exact", head: true })
        .eq("status", "confirmed").not("receipt_id", "is", null).eq("month", getModelMonth(new Date())),
      bq || Promise.resolve(null),
    ]);
    const bank = (tx || []).filter((t) => t.status === "imported" || needsReceipt(t));
    setLines(bank);
    setReceipts(rc || []);
    const paidKeys = new Set((inv || []).filter((r) => r.status === "paid").map(invoiceKey).filter(Boolean));
    const seen = new Set();
    setInvoices((inv || []).filter((r) => {
      if (r.status !== "pending") return false;
      const k = invoiceKey(r);
      if (k && (paidKeys.has(k) || seen.has(k))) return false;
      if (k) seen.add(k);
      return true;
    }));
    const sIds = bank.map((t) => t.suggested_receipt_id).filter(Boolean);
    if (sIds.length) {
      const { data: s } = await supabase.from("receipts").select("id, date, vendor, amount, currency, category, image_url, status, paid_from").in("id", sIds);
      setSuggested(Object.fromEntries((s || []).map((r) => [r.id, r])));
    } else setSuggested({});
    setCards(cardList || []);
    setRules(ruleList || []);
    setReconciledThisMonth(count || 0);
    if (b?.months?.length) {
      const lines = bl?.data;
      if (lines) {
        const matched = lines.filter((t) => t.receipt_id).length;
        const booked = lines.filter((t) => !t.receipt_id && t.status === "confirmed" && t.bucket !== "Ignore").length;
        const open = lines.filter((t) => t.status === "imported").length;
        setBanner({ ...b, autoMatched: matched, autoBooked: booked, review: 0, noReceipt: open, live: true });
      }
    }
    setLoading(false);
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      const shown = load();
      setMatching(true);
      let out = null;
      try { out = await runMatch(); } catch {  }
      await shown;
      if (!alive) return;
      setMatching(false);
      if (out?.changed) await load();
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  useEffect(() => {
    if (!pick) return;
    const onKey = (e) => { if (e.key === "Escape") setPick(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pick]);

  const cardLabel = (id) => { const c = cards.find((x) => x.id === id); return c ? (c.last4 ? `${c.label} ····${c.last4}` : c.label) : ""; };
  const months = useMemo(() => {
    const s = new Set();
    lines.forEach((t) => t.month && s.add(t.month)); receipts.forEach((r) => r.month && s.add(r.month));
    return [...s].sort((a, b) => b - a);
  }, [lines, receipts]);
  const inMonth = (m) => monthFilter === "all" || m === Number(monthFilter);

  const hasSuggestion = (t) => t.suggested_receipt_id && suggested[t.suggested_receipt_id];
  const review = lines.filter((t) => hasSuggestion(t) && inMonth(t.month));
  const noReceipt = lines.filter((t) => !hasSuggestion(t) && inMonth(t.month));
  const unbooked = noReceipt.filter((t) => t.status === "imported");
  const waiting = receipts.filter((r) => inMonth(r.month));
  const due = invoices;
  const needsYou = unbooked.length + review.length + due.length;
  useEffect(() => { onCount?.(needsYou); }, [needsYou, onCount]);

  const catFor = (t) => {
    if (cats[t.id] !== undefined) return cats[t.id];
    if (t.category) return t.category;
    return categorize([t.description], rules)?.category || "";
  };
  const ruleFor = (t) => (t.category ? (t.match_note || null) : (categorize([t.description], rules)?.keyword ? `rule “${categorize([t.description], rules).keyword}”` : null));

  const [leaving, setLeaving] = useState({});
  const out = (id) => (leaving[id] ? "tv-out" : undefined);
  const run = async (id, fn, { stay = false } = {}) => {
    setBusy((b) => ({ ...b, [id]: true }));
    try {
      const res = await fn();
      if (!stay && res !== false) { setLeaving((l) => ({ ...l, [id]: true })); await new Promise((r) => setTimeout(r, 170)); }
      await load(); onChanged?.();
    }
    catch (e) { alert(e.message || String(e)); }
    finally {
      setBusy((b) => { const n = { ...b }; delete n[id]; return n; });
      setLeaving((l) => { if (!l[id]) return l; const n = { ...l }; delete n[id]; return n; });
    }
  };

  const orphansFor = () => receipts;
  const delReceipt = (r) => run(r.id, async () => {
    if (!confirm(`Delete “${r.vendor || "this receipt"}” (${formatAmount(r.amount, r.currency)})?`)) return false;
    if (r.image_path) await supabase.storage.from("receipts").remove([r.image_path]).catch(() => {});
    await supabase.from("transactions").delete().eq("receipt_id", r.id).eq("source", "receipt");
    await supabase.from("receipts").delete().eq("id", r.id);
  });
  const delInvoice = (r) => run(r.id, async () => {
    if (!confirm(`Delete invoice ${r.invoice_number ? `#${r.invoice_number} ` : ""}from ${r.vendor || "Unknown"}? The email and any bank line are untouched.`)) return false;
    if (r.image_path) await supabase.storage.from("receipts").remove([r.image_path]).catch(() => {});
    await supabase.from("receipts").delete().eq("id", r.id);
  });
  const delLine = (t) => run(t.id, async () => {
    if (!confirm(`Remove this bank line?\n\n${t.description} · ${formatAmount(t.amount, t.booked_currency || "CAD")}\n\nIt will come back if you re-import the same CSV.`)) return false;
    await supabase.from("transactions").delete().eq("id", t.id);
  });

  const th = { textAlign: "left", padding: "5px 8px", fontSize: 12, fontWeight: 700, color: C.muted, borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap" };
  const td = { padding: "6px 8px", fontSize: 13.5, borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap", verticalAlign: "middle", color: C.text };
  const mono = { fontFamily: "JetBrains Mono, monospace" };
  const btn = (bg, color, border) => ({ padding: "4px 10px", background: bg, color, border: border ? `1px solid ${border}` : "none", borderRadius: 4, cursor: "pointer", fontSize: 12, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 5, fontFamily: "inherit", whiteSpace: "nowrap" });
  const xBtn = { background: "transparent", border: "none", color: C.muted, cursor: "pointer", fontSize: 14.5, lineHeight: 1, padding: "0 4px" };
  const sel = { padding: "3px 6px", background: C.inputBg, border: `1px solid ${C.borderLight}`, borderRadius: 3, fontSize: 13, color: C.text, fontFamily: "inherit", maxWidth: 220 };
  const pill = (color, label) => <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12.5, fontWeight: 600, color, whiteSpace: "nowrap" }}><span style={{ width: 7, height: 7, borderRadius: "50%", background: color }} />{label}</span>;
  const fileIcon = (r) => r.image_url ? (
    <span onClick={() => setPreview({ url: r.image_url, path: r.image_path })} title="Open" style={{ cursor: "zoom-in", display: "inline-flex" }}>
      {isFramedDoc(r.image_path || r.image_url)
        ? <span title={captureKind(r.image_path || r.image_url) === "email" ? "Open the email" : "Open the PDF"} style={{ width: 22, height: 22, borderRadius: 2, background: ROSE, color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: captureKind(r.image_path || r.image_url) === "email" ? 12 : 7, fontWeight: 800 }}>{captureKind(r.image_path || r.image_url) === "email" ? "✉" : "PDF"}</span>
        : <img src={r.image_url} alt="" style={{ width: 22, height: 22, borderRadius: 2, objectFit: "cover", border: `1px solid ${C.border}` }} />}
    </span>
  ) : null;

  const openEdit = async (r) => {
    const { data } = await supabase.from("receipts").select("*").eq("id", r.id).single();
    setEditing(data || r);
  };
  const vendorLink = (r, fallback = "Unknown") => (
    <span onClick={() => openEdit(r)} title="Click to view / edit" style={{ cursor: "pointer", borderBottom: `1px dashed ${C.borderLight || C.border}` }}>{r.vendor || <i style={{ color: C.muted }}>{fallback}</i>}</span>
  );
  const editBtn = (r) => <button onClick={() => openEdit(r)} title="Edit" style={{ ...xBtn, fontSize: 13.5 }}>✎</button>;

  const bookedWaiting = noReceipt.filter((t) => t.status !== "imported");
  const shownLines = [...unbooked, ...(showAllLines || bookedWaiting.length <= 8 ? bookedWaiting : bookedWaiting.slice(0, 8))];

  const pickedReceipt = pick?.side === "receipt" ? waiting.find((r) => r.id === pick.id) || null : null;
  const pickedLine = pick?.side === "line" ? noReceipt.find((t) => t.id === pick.id) || null : null;
  const leftRows = pickedLine ? rankFor(pickedLine, waiting, (l, r) => pairScore(r, l)) : waiting.map((c) => ({ c, hint: null }));
  const rightRows = pickedReceipt ? rankFor(pickedReceipt, noReceipt, pairScore) : shownLines.map((c) => ({ c, hint: null }));
  const pair = (t, r) => run(t.id, async () => { await confirmMatch(t, r, { cards }); setPick(null); });
  const hintBadge = (h) => h?.level ? (
    <span title={h.reasons.join(" · ")} style={{ fontSize: 12, fontWeight: 800, padding: "1px 6px", borderRadius: 3, whiteSpace: "nowrap",
      color: h.level === "likely" ? TEAL : GOLD, background: h.level === "likely" ? "rgba(10,139,143,0.15)" : "rgba(201,169,110,0.18)" }}>
      {h.level === "likely" ? "Likely" : "Possible"} · {h.reasons.join(" · ")}
    </span>
  ) : null;
  const rowBox = (selected, hint, isBusy, dragging) => ({
    padding: "7px 10px", borderBottom: `1px solid ${C.border}`, cursor: "pointer", opacity: isBusy || dragging ? 0.5 : 1,
    background: selected ? "rgba(10,139,143,0.12)" : hint?.level === "likely" ? "rgba(10,139,143,0.05)" : "transparent",
    boxShadow: selected ? `inset 3px 0 0 ${TEAL}` : "none",
  });

  return (
    <div className="tv-enter" style={{ display: "flex", flexDirection: "column" }}>
      {}
      <div style={{ padding: "14px 16px 0" }}>
        <TileRow min={180} style={{ marginBottom: 12 }}>
          <Tile C={C} loud={!loading && needsYou > 0} tone={needsYou ? "rose" : "teal"} value={loading ? "…" : needsYou} label="Need you">
            {!loading && needsYou > 0 && (
              <span style={{ fontSize: 13.5, display: "flex", gap: 6, flexWrap: "wrap" }}>
              {[
                due.length ? { l: `${due.length} invoice${due.length === 1 ? "" : "s"} due`, id: "todo-invoices" } : null,
                review.length ? { l: `${review.length} to review`, id: "todo-review" } : null,
                unbooked.length ? { l: `${unbooked.length} to categorise`, id: "todo-needs-category" } : null,
              ].filter(Boolean).map((x, i) => (
                <button key={x.id} onClick={() => document.getElementById(x.id)?.scrollIntoView({ behavior: "smooth", block: "center" })}
                  style={{ background: "transparent", border: "none", padding: 0, color: C.roseSoft, textDecoration: "underline", cursor: "pointer", fontFamily: "inherit", fontSize: 12 }}>
                  {i ? "· " : ""}{x.l} ↓
                </button>
              ))}
              </span>
            )}
          </Tile>
          <Tile C={C} tone={unbooked.length ? "rose" : null} value={loading ? "…" : noReceipt.length} label="Bank lines, no receipt" />
          <Tile C={C} tone="gold" value={loading ? "…" : waiting.length} label="Receipts, no bank line" />
          <Tile C={C} tone={review.length ? "amber" : null} value={loading ? "…" : review.length} label="Matches to review" />
          <Tile C={C} tone={due.length ? "amber" : null} value={loading ? "…" : due.length} label="Invoices due" />
          <Tile C={C} tone="teal" value={loading ? "…" : reconciledThisMonth} label="Reconciled this month" />
        </TileRow>
      </div>
      <div style={{ display: "flex", gap: 20, alignItems: "center", padding: "0 16px", flexWrap: "wrap" }}>
        <div style={{ marginLeft: "auto", display: "flex", gap: 6, alignItems: "center" }}>
          {matching && <span className="tv-saving" style={{ fontSize: 12.5, color: C.muted }}>Matching…</span>}
          <select value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)} style={{ ...sel, fontSize: 12, borderRadius: 999, padding: "3px 10px" }}>
            <option value="all">All months</option>
            {months.map((m) => <option key={m} value={m}>{modelMonthLabel(m)}</option>)}
          </select>
        </div>
      </div>

      {banner && (
        <div className="tv-toast" style={{ margin: "14px 16px 12px 16px", padding: "10px 12px", borderRadius: 6, background: "rgba(10,139,143,0.10)", border: "1px solid rgba(10,139,143,0.35)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div style={{ fontSize: 13.5, color: C.text }}>
            <b>{banner.months?.map(modelMonthLabel).join(" + ") || "CSV"}{banner.card ? ` (${banner.card.label}${banner.card.last4 ? ` ····${banner.card.last4}` : ""})` : ""}</b>
            {" · "}{banner.imported} line{banner.imported === 1 ? "" : "s"} imported{banner.skipped ? ` · ${banner.skipped} already captured` : ""}
            {" · "}{onShowReconciled ? <button onClick={onShowReconciled} title="See the pairs in the Ledger" style={{ background: "transparent", border: "none", padding: 0, color: TEAL, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 13.5, textDecoration: "underline" }}>{banner.autoMatched} matched to receipts automatically</button> : <b>{banner.autoMatched} matched to receipts automatically</b>}
            {" · "}<b>{banner.autoBooked} booked{banner.live ? "" : " from rules"}</b>
            {" · "}{(banner.review || 0) + (banner.noReceipt || 0)} still need a category{banner.live ? "" : ", below"}.
          </div>
          <button onClick={() => { dismissImportSummary(); setBanner(null); }} title="Dismiss" style={xBtn}>✕</button>
        </div>
      )}
      {!banner && <div style={{ height: 14 }} />}

      {}
      <div id="todo-invoices" />
      <Section C={C} title="Invoices due" loading={loading} count={due.length} accent={AMBER} sub="Marking paid books the expense on the payment date and retires the invoice."
        cols={["Date", "Due", "Invoice", "Amount", "Terms", ""]}>
        {due.map((r) => {
          const d = daysUntilDue(r);
          const overdue = d != null && d < 0;
          return (
            <tr key={r.id} className={out(r.id)} style={{ opacity: busy[r.id] ? 0.5 : 1 }}>
              <td style={{ ...td, color: C.muted, ...mono }}>{r.date ? fmtDateShort(r.date) : "—"}</td>
              <td style={{ ...td, ...mono, color: overdue ? ROSE : d != null && d <= 7 ? AMBER : C.muted }}>{r.due_date ? `${overdue ? `${Math.abs(d)}d overdue` : `Due ${fmtDateShort(r.due_date)}`}` : "No due date"}</td>
              <td style={td}><div style={{ display: "flex", alignItems: "center", gap: 8 }}>{fileIcon(r)}{vendorLink(r)} <span style={{ display: "inline-block", padding: "1px 5px", borderRadius: 2, fontSize: 12, fontWeight: 700, background: "rgba(201,169,110,0.20)", color: GOLD }}>{(r.type || "invoice").toUpperCase()}</span></div></td>
              <td style={{ ...td, textAlign: "right", fontWeight: 600, ...mono }}>{formatAmount(r.amount, r.currency)}</td>
              {}
              {(() => { const terms = [r.payment_terms, r.invoice_number ? `#${r.invoice_number}` : null].filter(Boolean).join(" · ") || "—";
                return <td title={terms} style={{ ...td, color: C.muted, maxWidth: 360, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{terms}</td>; })()}
              <td style={td}>
                <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", alignItems: "center" }}>
                  <button disabled={!!busy[r.id]} onClick={() => setPayFor(r)} style={btn(TEAL, "#fff")}>✓ Mark paid</button>
                  {editBtn(r)}
                  <button onClick={() => delInvoice(r)} title="Delete invoice" style={xBtn}>✕</button>
                </div>
              </td>
            </tr>
          );
        })}
      </Section>
      <div id="todo-review" />
      <Section C={C} title="Matches to review" loading={loading} count={review.length} accent={GOLD} sub="Close, but not certain. One click either way."
        cols={["Date", "Bank line", "", "Receipt", "Why it needs you", ""]}>
        {review.map((t) => {
          const r = suggested[t.suggested_receipt_id];
          return (
            <tr key={t.id} className={out(t.id)} style={{ opacity: busy[t.id] ? 0.5 : 1 }}>
              <td style={{ ...td, color: C.muted, ...mono }}>{fmtDateShort(t.date)}</td>
              <td style={td}>{t.description} <span style={{ ...mono, color: C.muted, fontSize: 13 }}>{formatAmount(t.amount, t.booked_currency || "CAD")}</span></td>
              <td style={{ ...td, color: C.muted }}>↔</td>
              <td style={td}><div style={{ display: "flex", alignItems: "center", gap: 8 }}>{fileIcon(r)}{r.vendor || "Unknown"} <span style={{ ...mono, color: C.muted, fontSize: 13 }}>{formatAmount(r.amount, r.currency)}</span> <span style={{ fontSize: 12, color: C.muted }}>{fmtDateShort(r.date)}</span></div></td>
              <td style={{ ...td, color: GOLD, fontSize: 13 }}>{t.match_note || (t.match_confidence === "ambiguous" ? "two receipts fit" : "not an exact match")}</td>
              <td style={td}>
                <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                  <button disabled={!!busy[t.id]} onClick={() => run(t.id, () => confirmMatch(t, r, { cards }))} style={btn(TEAL, "#fff")}>✓ Confirm</button>
                  <button disabled={!!busy[t.id]} onClick={() => run(t.id, () => rejectSuggestion(t))} style={btn("transparent", C.muted, C.borderLight)}>Not a match</button>
                </div>
              </td>
            </tr>
          );
        })}
      </Section>

      {}
      {(pickedReceipt || pickedLine) && (
        <div className="tv-toast" style={{ margin: "0 16px 8px 16px", padding: "8px 12px", borderRadius: 6, background: "rgba(10,139,143,0.10)", border: "1px solid rgba(10,139,143,0.35)", fontSize: 13.5, color: C.text, display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ flex: 1 }}>
            {pickedReceipt
              ? <>Pairing <b>{pickedReceipt.vendor || "receipt"}</b> <span style={mono}>{formatAmount(pickedReceipt.amount, pickedReceipt.currency)}</span> · {fmtDateShort(pickedReceipt.date)} — pick its bank line on the right and press <b>Pair</b>, or drag the receipt onto it.</>
              : <>Pairing <b>{pickedLine.description}</b> <span style={mono}>{formatAmount(pickedLine.amount, pickedLine.booked_currency || "CAD")}</span> · {fmtDateShort(pickedLine.date)} — pick its receipt on the left and press <b>Pair</b>.</>}
            {" "}Esc cancels.
          </span>
          <button onClick={() => setPick(null)} title="Cancel" style={xBtn}>✕</button>
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(440px, 1fr))", gap: 14, margin: "0 16px 14px 16px", alignItems: "start" }}>
        <Column C={C} title="Receipts with no bank line" loading={loading} count={waiting.length} accent={GOLD}
          sub="Waiting for the next CSV. Book to count them now.">
          {leftRows.map(({ c: r, hint }) => {
            const selected = pick?.side === "receipt" && pick.id === r.id;
            return (
              <div key={r.id} className={out(r.id)} draggable={!busy[r.id]}
                onDragStart={(e) => { e.dataTransfer.setData("text/tenplus-receipt", r.id); e.dataTransfer.effectAllowed = "link"; setDragId(r.id); }}
                onDragEnd={() => { setDragId(null); setDropOn(null); }}
                onClick={(e) => { if (e.target.closest("button, select, input, a, [data-noselect]")) return; setPick((p) => (p?.side === "receipt" && p.id === r.id ? null : { side: "receipt", id: r.id })); }}
                style={rowBox(selected, hint, busy[r.id], dragId === r.id)}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                  <span style={{ ...mono, fontSize: 13, color: C.muted, width: 70, flexShrink: 0, whiteSpace: "nowrap" }}>{fmtDateShort(r.date)}</span>
                  <span data-noselect style={{ display: "inline-flex" }}>{fileIcon(r)}</span>
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 14 }} data-noselect>{vendorLink(r)}</span>
                  <span style={{ ...mono, fontSize: 14, fontWeight: 600 }}>{formatAmount(r.amount, r.currency)}</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4, paddingLeft: 78, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 12.5, color: r.category ? C.muted : C.muted, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.category || "No category"}</span>
                  {hintBadge(hint)}
                  {r.status === "booked" ? pill(VIOLET, "Counted") : pill(GOLD, "Needs bank line")}
                  {pickedLine && <button disabled={!!busy[pickedLine.id]} onClick={() => pair(pickedLine, r)} style={btn(hint?.level === "likely" ? TEAL : "transparent", hint?.level === "likely" ? "#fff" : TEAL, TEAL)}>Pair ↔</button>}
                  {!pickedLine && r.status !== "booked" && (parseFloat(r.amount) || 0) > 0 && <button disabled={!!busy[r.id]} onClick={() => run(r.id, () => bookReceiptAsExpense(r))} title="Count it in Budget vs Actual now" style={btn(GOLD, "#000")}>Book now</button>}
                  {editBtn(r)}
                  <button onClick={() => delReceipt(r)} title="Delete receipt" style={xBtn}>✕</button>
                </div>
              </div>
            );
          })}
        </Column>

        <Column C={C} title="Bank lines with no receipt" loading={loading} count={noReceipt.length} accent={ROSE}
          sub="Category is pre-filled from your rules. Book it now and pair the receipt when it turns up."
          extra={!pick && bookedWaiting.length > 8 && <button onClick={() => setShowAllLines((v) => !v)} style={{ ...btn("transparent", C.muted, C.borderLight) }}>{showAllLines ? "Show fewer" : `Show all ${bookedWaiting.length} waiting`}</button>}>
          {rightRows.map(({ c: t, hint }, i) => {
            const cat = catFor(t); const rule = ruleFor(t); const booked = t.status === "confirmed";
            const selected = pick?.side === "line" && pick.id === t.id;
            const groupHead = !pick && (i === 0 || rightRows[i - 1].c.status !== t.status);
            return (
              <Fragment key={t.id}>
                {groupHead && (
                  <div id={booked ? undefined : "todo-needs-category"} style={{ padding: "8px 10px 4px", fontSize: 12, fontWeight: 700, color: booked ? C.muted : ROSE, borderBottom: `1px solid ${C.border}`, background: C.bg }}>
                    {booked ? `Booked, waiting for a receipt · ${bookedWaiting.length}` : `Needs a category · ${unbooked.length}`}
                  </div>
                )}
                <div className={out(t.id)}
                  onClick={(e) => { if (e.target.closest("button, select, input, a, [data-noselect]")) return; setPick((p) => (p?.side === "line" && p.id === t.id ? null : { side: "line", id: t.id })); }}
                  onDragOver={(e) => { if (dragId) { e.preventDefault(); e.dataTransfer.dropEffect = "link"; } }}
                  onDragEnter={() => dragId && setDropOn(t.id)}
                  onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDropOn((d) => (d === t.id ? null : d)); }}
                  onDrop={(e) => { e.preventDefault(); const rid = e.dataTransfer.getData("text/tenplus-receipt"); const r = waiting.find((x) => x.id === rid); setDropOn(null); setDragId(null); if (r) pair(t, r); }}
                  style={{ ...rowBox(selected, hint, busy[t.id], false), ...(dropOn === t.id ? { outline: `2px dashed ${TEAL}`, outlineOffset: -2, background: "rgba(10,139,143,0.10)" } : {}), ...(!booked && !hint ? { background: "rgba(232,23,93,0.04)" } : {}) }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                    <span style={{ ...mono, fontSize: 13, color: C.muted, width: 70, flexShrink: 0, whiteSpace: "nowrap" }}>{fmtDateShort(t.date)}</span>
                    <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 14 }} title={t.description}>{t.description}</span>
                    <span style={{ ...mono, fontSize: 14, fontWeight: 600 }}>{formatAmount(t.amount, t.booked_currency || "CAD")}</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4, paddingLeft: 78, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 12, color: C.muted }}>{cardLabel(t.source_account_id)}</span>
                    <select value={cat} onChange={(e) => booked ? run(t.id, () => bookBankLine(t, e.target.value), { stay: true }) : setCats((c) => ({ ...c, [t.id]: e.target.value }))} style={{ ...sel, color: cat ? C.text : C.muted, maxWidth: 190 }}>
                      <option value="">Pick a category…</option>
                      {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                    {rule && !pick && <span title={rule} style={{ width: 6, height: 6, borderRadius: "50%", background: TEAL }} />}
                    <span style={{ flex: 1 }} />
                    {hintBadge(hint)}
                    {pickedReceipt && <button disabled={!!busy[t.id]} onClick={() => pair(t, pickedReceipt)} style={btn(hint?.level === "likely" ? TEAL : "transparent", hint?.level === "likely" ? "#fff" : TEAL, TEAL)}>Pair ↔</button>}
                    {!pickedReceipt && <button disabled={!!busy[t.id]} onClick={() => setAttachFor(t)} title="Upload or pick its receipt" style={btn("transparent", C.muted, C.borderLight)}>Attach</button>}
                    {!pickedReceipt && !booked && <button disabled={!cat || !!busy[t.id]} onClick={() => run(t.id, () => bookBankLine(t, cat))} title={cat ? "Confirm as an expense; counts in Budget vs Actual" : "Pick a category first"} style={{ ...btn(GOLD, "#000"), opacity: cat ? 1 : 0.4 }}>Book</button>}
                    {!booked && <button onClick={() => run(t.id, () => ignoreBankLine(t))} title="Ignore (card payment, transfer, personal)" style={xBtn}>✕</button>}
                    {booked && <button onClick={() => delLine(t)} title="Remove this bank line" style={xBtn}>✕</button>}
                  </div>
                </div>
              </Fragment>
            );
          })}
        </Column>
      </div>

      {attachFor && (
        <AttachReceiptModal C={C} transaction={attachFor} orphans={orphansFor()} currentUser={currentUser}
          selectedCard={cards.find((c) => c.id === attachFor.source_account_id) || null}
          onClose={() => setAttachFor(null)}
          onPick={async (receipt) => { const t = attachFor; setAttachFor(null); await run(t.id, () => confirmMatch(t, receipt, { cards })); }} />
      )}
      {payFor && <MarkPaidDrawer inv={payFor} C={C} onClose={() => setPayFor(null)} onConfirmed={async () => { setPayFor(null); await load(); onChanged?.(); }} />}
      {preview && <DocOverlay url={preview.url} path={preview.path} onClose={() => setPreview(null)} />}
      {editing && <EditReceiptModal r={editing} C={C} onClose={() => setEditing(null)} onSave={async (patch) => {
        const r = editing; setEditing(null);
        try { await saveReceiptEdit(r, patch); } catch (e) { alert("Could not save: " + (e.message || e)); }
        await load(); onChanged?.();
      }} />}
    </div>
  );
}

function Column({ C, title, sub, accent, children, count, extra, loading }) {
  const mono = { fontFamily: "JetBrains Mono, monospace" };
  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, boxShadow: C.shadow, overflow: "hidden", minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", padding: "14px 18px", borderBottom: `1px solid ${C.border}`, gap: 10 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap", minWidth: 0 }}>
          <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: "50%", background: accent, alignSelf: "center" }} />
          <span style={{ fontSize: 16, fontWeight: 800, color: C.text }}>{title}</span>
          <span style={{ fontSize: 12.5, fontWeight: 800, color: C.text2, background: C.inset, padding: "2px 9px", borderRadius: 999 }}>{count}</span>
          {sub && <MoreInfo inline style={{ fontSize: 12.5, color: C.muted }}>{sub}</MoreInfo>}
        </div>
        {extra}
      </div>
      {loading
        ? <div style={{ padding: "16px 18px" }}><Skeleton C={C} rows={4} /></div>
        : count === 0
        ? <div style={{ padding: "14px 18px", fontSize: 14, color: C.text2 }}>Nothing here.</div>
        : <div className="tv-stagger" style={{ maxHeight: "calc(100vh - 230px)", minHeight: 180, overflowY: "auto" }}>{children}</div>}
    </div>
  );
}

function Section({ C, title, sub, accent, cols, children, count, extra, loading }) {
  const th = { textAlign: "left", padding: "5px 8px", fontSize: 12, fontWeight: 700, color: C.muted, borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap" };
  const mono = { fontFamily: "JetBrains Mono, monospace" };
  return (
    <div style={{ margin: "0 16px 16px 16px", background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, boxShadow: C.shadow, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", padding: "14px 18px", borderBottom: `1px solid ${C.border}`, gap: 10 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
          <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: "50%", background: accent, alignSelf: "center" }} />
          <span style={{ fontSize: 16, fontWeight: 800, color: C.text }}>{title}</span>
          <span style={{ fontSize: 12.5, fontWeight: 800, color: C.text2, background: C.inset, padding: "2px 9px", borderRadius: 999 }}>{count}</span>
          {sub && <MoreInfo inline style={{ fontSize: 12.5, color: C.muted }}>{sub}</MoreInfo>}
        </div>
        {extra}
      </div>
      {loading ? <div style={{ padding: "16px 18px" }}><Skeleton C={C} rows={2} /></div>
        : count === 0 ? <div style={{ padding: "14px 18px", fontSize: 14, color: C.text2 }}>Nothing here.</div> : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr>{cols.map((c, i) => <th key={i} style={{ ...th, textAlign: c === "Amount" ? "right" : "left" }}>{c}</th>)}</tr></thead>
            <tbody className="tv-stagger">{children}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}



