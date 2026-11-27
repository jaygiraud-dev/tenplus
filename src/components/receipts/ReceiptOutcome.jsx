import { useEffect, useMemo, useState } from "react";
import { formatAmount, fmtDateShort } from "../../lib/receiptUtils";

const TEAL = "#2F8F4E", GOLD = "#E2F74B", ROSE = "#D7262B";

export default function ReceiptOutcome({ outcome, C, onClose, onShowReconciled }) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    setGone(false);
    const t = setTimeout(() => { setGone(true); setTimeout(onClose, 400); }, outcome?.status === "matched" ? 7000 : 5000);
    return () => clearTimeout(t);
  }, [outcome, onClose]);
  const pieces = useMemo(() => Array.from({ length: 28 }, (_, i) => ({
    left: 8 + Math.random() * 84, delay: Math.random() * 0.5, dur: 1.6 + Math.random() * 1.2, rot: Math.random() * 720,
    color: [TEAL, GOLD, ROSE, "#7B61FF", "#FFFFFF"][i % 5], size: 6 + Math.random() * 6,
  })), [outcome]);
  if (!outcome) return null;
  const matched = outcome.status === "matched";
  const booked = outcome.status === "booked";
  const invoice = outcome.status === "invoice";
  const line = outcome.line;
  return (
    <div style={{ position: "fixed", left: "50%", bottom: 28, transform: `translateX(-50%) translateY(${gone ? 20 : 0}px)`, opacity: gone ? 0 : 1, transition: "all 0.4s ease", zIndex: 1200, width: 520, maxWidth: "92vw" }}>
      <style>{`@keyframes tenplus-confetti { 0% { transform: translateY(0) rotate(0); opacity: 1 } 100% { transform: translateY(-140px) rotate(var(--rot)); opacity: 0 } }
        @keyframes tenplus-pop { 0% { transform: scale(0.7); opacity: 0 } 60% { transform: scale(1.06); opacity: 1 } 100% { transform: scale(1) } }`}</style>
      <div style={{ position: "relative", background: C.card, border: `1px solid ${matched ? TEAL : GOLD}`, borderRadius: 10, padding: "14px 40px 14px 16px", boxShadow: "0 12px 40px rgba(0,0,0,0.45)", animation: "tenplus-pop 0.45s ease-out", overflow: "visible" }}>
        {matched && pieces.map((p, i) => (
          <span key={i} style={{ position: "absolute", left: `${p.left}%`, bottom: "60%", width: p.size, height: p.size * 0.6, background: p.color, borderRadius: 1, "--rot": `${p.rot}deg`, animation: `tenplus-confetti ${p.dur}s ease-out ${p.delay}s both`, pointerEvents: "none" }} />
        ))}
        <button onClick={() => { setGone(true); setTimeout(onClose, 300); }} title="Dismiss" style={{ position: "absolute", top: 8, right: 10, background: "transparent", border: "none", color: C.muted, cursor: "pointer", fontSize: 14, lineHeight: 1 }}>✕</button>
        <div style={{ fontSize: 12, fontWeight: 800, color: matched ? TEAL : GOLD, marginBottom: 4 }}>
          {matched ? "Reconciled" : invoice ? "Filed as an invoice" : booked ? "Filed · counted" : "Filed · waiting for its bank line"}
        </div>
        <div style={{ fontSize: 14.5, fontWeight: 700, color: C.text }}>
          {outcome.vendor || (invoice ? "Invoice" : "Receipt")} <span style={{ fontFamily: "JetBrains Mono, monospace", color: GOLD }}>{formatAmount(outcome.amount, outcome.currency)}</span>
          {outcome.date ? <span style={{ color: C.muted, fontWeight: 400 }}> · {fmtDateShort(outcome.date)}</span> : null}
        </div>
        {matched && line && (
          <div style={{ fontSize: 13.5, color: C.text, marginTop: 6, display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ color: TEAL, fontSize: 16 }}>↔</span>
            <span>{line.description}</span>
            <span style={{ fontFamily: "JetBrains Mono, monospace", color: C.muted }}>{fmtDateShort(line.date)} · {formatAmount(line.amount, line.booked_currency || "CAD")}</span>
          </div>
        )}
        <div style={{ fontSize: 13, color: C.muted, marginTop: 6 }}>
          {matched
            ? <>Receipt and bank line are one row now. {onShowReconciled && <button onClick={onShowReconciled} style={{ background: "transparent", border: "none", padding: 0, color: TEAL, textDecoration: "underline", cursor: "pointer", fontFamily: "inherit", fontSize: 13 }}>See it in the Ledger</button>}</>
            : invoice
            ? <>It's in To do › Invoices due{outcome.due_date ? <> · due {fmtDateShort(outcome.due_date)}</> : null}. Mark it paid there and the expense books on the payment date.</>
            : <>No bank line for it yet. It pairs by itself when the statement comes in. {outcome.category ? <>Category <b>{outcome.category}</b>.</> : null}</>}
          {outcome.streak > 1 && <span style={{ marginLeft: 8, color: GOLD }}>· {outcome.streak} receipts filed this session</span>}
        </div>
      </div>
    </div>
  );
}
