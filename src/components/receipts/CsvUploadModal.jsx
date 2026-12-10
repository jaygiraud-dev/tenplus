import { useEffect, useState } from "react";
import { loadCards } from "../../lib/cardRegistry";
import { modelMonthLabel } from "../../lib/receiptUtils";
import { parseCsv, parseCsvWithMapping, importRows } from "../../lib/reconcileFlow";
import ColumnMappingModal from "./ColumnMappingModal";
import PersonalReview from "./PersonalReview";
import { classifyLines, needsReview } from "../../lib/personalReview";
import { loadReviewContext } from "../../lib/personalReviewData";
import { US_BANK_ID } from "../../lib/bankAccounts";

export default function CsvUploadModal({ C, files, onDone, onClose }) {
  const [queue, setQueue] = useState(() => Array.from(files || []));
  const [cards, setCards] = useState([]);
  const [cardSel, setCardSel] = useState(null);
  const [stage, setStage] = useState("idle");
  const [parsed, setParsed] = useState(null);
  const [summary, setSummary] = useState(null);
  const [review, setReview] = useState(null);
  const [error, setError] = useState("");
  const file = queue[0] || null;

  useEffect(() => { loadCards().then(setCards); }, []);

  const start = async (card = null) => {
    if (!file) return;
    setError("");
    try {
      const res = await parseCsv(file, { card });
      if (res.needsCard) { setStage("card"); return; }
      if (res.needsMapping) { setParsed(res); setStage("mapping"); return; }
      await finish(res.rows, res.card, res.credits);
    } catch (e) { setError(e.message || "Could not read CSV"); setStage("error"); }
  };
  const finish = async (rows, card, credits = []) => {
    setStage("importing");
    try {
      if (needsReview(rows, card, cards)) {
        const ctx = await loadReviewContext(rows);
        setReview({ rows: classifyLines(rows, ctx), card });
        setStage("review");
        return;
      }
      const s = await importRows(rows, card, { credits });
      setSummary(s);
      setStage("done");
      onDone?.(s);
    } catch (e) { setError(e.message || "Import failed"); setStage("error"); }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (file) start(); else onClose?.(); }, [file]);

  const next = () => { setSummary(null); setParsed(null); setCardSel(null); setStage("idle"); setQueue((q) => q.slice(1)); };
  const btn = { padding: "8px 16px", background: "#D7262B", color: "#fff", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 13, fontWeight: 700, fontFamily: "inherit" };
  const ghost = { ...btn, background: "transparent", color: C.muted, border: `1px solid ${C.borderLight}` };

  if (stage === "review" && review) {
    return <PersonalReview C={C} rows={review.rows} card={review.card} cards={cards} fileName={file?.name}
      onCancel={onClose}
      onImport={async ({ rows, ignoreKeys }) => {
        const s = await importRows(rows, review.card, { credits: [], ignoreKeys });
        setSummary({ ...s, setAside: ignoreKeys.size }); setReview(null); setStage("done"); onDone?.(s);
      }} />;
  }

  if (stage === "mapping" && parsed) {
    const mapSel = cardSel === null ? (parsed.card?.id || "") : cardSel;
    return <ColumnMappingModal C={C} headers={parsed.headers} rawRows={parsed.rawRows} guess={parsed.guess} headerless={parsed.headerless} cards={cards} cardSel={mapSel} setCardSel={setCardSel}
      onCancel={onClose}
      onConfirm={async (mapping) => {
        const card = cards.find((c) => c.id === mapSel) || null;
        try { const r = await parseCsvWithMapping(file, mapping, card, parsed.sig, { headerless: parsed.headerless, allowUntagged: true }); await finish(r.rows, r.card, r.credits); }
        catch (e) { setError(e.message); setStage("error"); }
      }} />;
  }

  return (
    <div onClick={stage === "importing" ? undefined : onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 1100, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: 20, width: 480, maxWidth: "95vw" }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: C.muted, marginBottom: 4 }}>Bank CSV</div>
        <div style={{ fontSize: 14.5, fontWeight: 700, color: C.text, marginBottom: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{file?.name}{queue.length > 1 ? <span style={{ color: C.muted, fontWeight: 400 }}> · {queue.length - 1} more queued</span> : null}</div>

        {stage === "card" && (
          <>
            <div style={{ fontSize: 13.5, color: C.text, marginBottom: 8 }}>Which card is this statement for? Next time this file shape is recognised automatically.</div>
            <select value={cardSel || ""} onChange={(e) => setCardSel(e.target.value)} style={{ width: "100%", padding: "8px 10px", background: C.inputBg, border: `1px solid ${C.borderLight}`, borderRadius: 4, color: C.text, fontSize: 13.5, fontFamily: "inherit", marginBottom: 14 }}>
              <option value="">— pick a card —</option>
              {cards.map((c) => <option key={c.id} value={c.id}>{c.last4 ? `····${c.last4} ` : ""}{c.label}</option>)}
            </select>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button onClick={onClose} style={ghost}>Cancel</button>
              <button disabled={!cardSel} onClick={() => start(cards.find((c) => c.id === cardSel))} style={{ ...btn, opacity: cardSel ? 1 : 0.4 }}>Import</button>
            </div>
          </>
        )}
        {(stage === "idle" || stage === "importing") && <div style={{ fontSize: 13.5, color: C.muted, padding: "8px 0" }}>{stage === "importing" ? "Saving lines and matching against your receipts…" : "Reading file…"}</div>}
        {stage === "error" && (
          <>
            <div style={{ fontSize: 13.5, color: "#D7262B", marginBottom: 12 }}>{error}</div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}><button onClick={queue.length > 1 ? next : onClose} style={ghost}>{queue.length > 1 ? "Skip file" : "Close"}</button></div>
          </>
        )}
        {stage === "done" && summary && (
          <>
            <div style={{ fontSize: 13.5, color: C.text, lineHeight: 1.7, marginBottom: 12 }}>
              <b>{summary.months.map(modelMonthLabel).join(" + ")}</b>{summary.card ? ` · ${summary.card.label}${summary.card.last4 ? ` ····${summary.card.last4}` : ""}` : ""}<br />
              {summary.imported} line{summary.imported === 1 ? "" : "s"} imported{summary.skipped ? `, ${summary.skipped} already captured` : ""}{summary.setAside ? `, ${summary.setAside} of them set aside as personal` : ""}<br />
              {summary.credits ? <>{summary.credits} credit{summary.credits === 1 ? "" : "s"} (money in, ${Number(summary.creditsTotal || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}) recorded for the bank reconciliation<br /></> : null}
              {!summary.credits && summary.card?.id === US_BANK_ID ? <span style={{ color: C.muted }}>No money in on this file. A wire or deposit still pending at the bank isn't in the CSV until it posts.<br /></span> : null}
              <span style={{ color: "#2F8F4E" }}>{summary.autoMatched} matched to receipts</span> · <span style={{ color: "#2F8F4E" }}>{summary.autoBooked} booked from rules</span> · {(summary.review || 0) + (summary.noReceipt || 0)} need you in To do
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button onClick={queue.length > 1 ? next : onClose} style={btn}>{queue.length > 1 ? "Next file" : "Done"}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
