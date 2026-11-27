import { useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { parseReceipt } from "../../lib/ocr";
import { getCards, findCardByLast4 } from "../../lib/cardRegistry";
import { resolveCurrency, markerBeforeAmount } from "../../lib/currencyRule";
import { usdRate } from "../../lib/reconcileFlow";
import { formatAmount, fmtDateShort, captureKind } from "../../lib/receiptUtils";
import MoreInfo from "../MoreInfo";

const CONCURRENCY = 3;
const TEAL = "#2F8F4E", GOLD = "#E2F74B", ROSE = "#D7262B";

export default function CurrencyAuditModal({ C, onClose }) {
  const [phase, setPhase] = useState("idle");
  const [total, setTotal] = useState(0);
  const [done, setDone] = useState(0);
  const [results, setResults] = useState([]);
  const [picked, setPicked] = useState(new Set());
  const [saved, setSaved] = useState(0);
  const [error, setError] = useState(null);
  const cancel = useRef(false);

  const cardFor = (r) => {
    const cards = getCards();
    return (r.paid_from && cards.find((c) => c.id === r.paid_from)) || (r.card_last4 && findCardByLast4(r.card_last4)) || null;
  };
  const verdict = (r, stored, detected, source, evidence) => ({ r, stored, detected, source, evidence, mismatch: detected !== stored });

  const check = async (r) => {
    const card = cardFor(r);
    const stored = String(r.currency || "USD").toUpperCase();
    try {
      if (captureKind(r.image_path || r.image_url) === "email") {
        const html = await (await fetch(r.image_url)).text();
        const text = html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ");
        const marked = markerBeforeAmount(text, r.amount);
        if (!marked) return { r, stored, detected: stored, source: "none", evidence: "no marker on the amount in the email", mismatch: false };
        return verdict(r, stored, marked, "printed", `${marked} in front of the amount in the email`);
      }
      const blob = await (await fetch(r.image_url)).blob();
      const data = await parseReceipt(blob);
      const resolved = resolveCurrency({ printed: data.amount_printed, card: card?.home_currency || null, model: data.currency });
      const ocrAmount = Number(data.amount);
      const amountDiffers = isFinite(ocrAmount) && ocrAmount > 0 && Math.abs(ocrAmount - Number(r.amount)) > Math.max(0.02, Number(r.amount) * 0.01);
      const evidence = resolved.source === "printed" ? `printed “${data.amount_printed}”`
        : resolved.source === "card" ? `bare $ · ${card.label} is a ${card.home_currency} card`
        : `bare $ · the model reads it as ${resolved.currency}`;
      return { ...verdict(r, stored, resolved.currency, resolved.source, evidence), ocrAmount, amountDiffers };
    } catch (err) {
      return { r, stored, failed: err.message || "could not read" };
    }
  };

  const start = async () => {
    setError(null); setPhase("scanning"); cancel.current = false;
    let list = [];
    try {
      const { data, error: e } = await supabase.from("receipts")
        .select("id, date, vendor, amount, currency, amount_usd, status, type, image_url, image_path, paid_from, card_last4")
        .not("image_url", "is", null).order("date", { ascending: false });
      if (e) throw e;
      list = data || [];
    } catch (err) { setError(err.message); setPhase("idle"); return; }
    setTotal(list.length); setDone(0);
    const out = [];
    for (let i = 0; i < list.length && !cancel.current; i += CONCURRENCY) {
      out.push(...await Promise.all(list.slice(i, i + CONCURRENCY).map(check)));
      setDone(Math.min(i + CONCURRENCY, list.length));
    }
    setResults(out);
    setPicked(new Set(out.filter((x) => x.mismatch && !x.amountDiffers && x.source !== "model").map((x) => x.r.id)));
    setPhase("review");
  };

  const apply = async () => {
    setPhase("saving");
    let n = 0;
    for (const x of results) {
      if (!x.mismatch || !picked.has(x.r.id)) continue;
      const amt = Number(x.r.amount) || 0;
      let amount_usd = null, exchange_rate = null;
      if (x.detected === "USD") { amount_usd = amt; exchange_rate = 1; }
      else { const rate = await usdRate(x.detected, x.r.date); if (rate) { amount_usd = Math.round(amt * rate * 100) / 100; exchange_rate = rate; } }
      const { error: e } = await supabase.from("receipts").update({ currency: x.detected, amount_usd, exchange_rate }).eq("id", x.r.id);
      if (!e) n++;
    }
    setSaved(n); setPhase("done");
  };

  const mismatches = results.filter((x) => x.mismatch);
  const agree = results.filter((x) => !x.mismatch && !x.failed).length;
  const failed = results.filter((x) => x.failed);
  const toggle = (id) => setPicked((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const btn = (bg, color, extra = {}) => ({ padding: "8px 18px", background: bg, color, border: "none", borderRadius: 5, cursor: "pointer", fontSize: 13.5, fontWeight: 700, fontFamily: "inherit", ...extra });
  const mono = { fontFamily: "JetBrains Mono, monospace" };

  return (
    <div onClick={() => { cancel.current = true; onClose(); }} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 1200, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: C.modalBg, border: `1px solid ${C.border}`, borderRadius: 10, width: "min(96vw, 820px)", maxHeight: "90vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ padding: "14px 18px", borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ fontSize: 14.5, fontWeight: 700, color: C.text }}>Check every receipt's currency</div>
          <button onClick={() => { cancel.current = true; onClose(); }} style={{ background: "transparent", border: "none", color: C.muted, cursor: "pointer", fontSize: 14 }}>✕</button>
        </div>

        <div style={{ flex: 1, overflowY: "auto", padding: "16px 18px" }}>
          {error && <div style={{ fontSize: 13.5, color: ROSE, marginBottom: 10 }}>{error}</div>}

          {phase === "idle" && (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, padding: "20px 0" }}>
              <MoreInfo style={{ fontSize: 14.5, color: C.text, textAlign: "center", lineHeight: 1.6, maxWidth: 560 }}>
                Every receipt with a document is re-read. The currency marker printed on the total (CA$, US$, €) decides; a bare $ defers to the card it was paid with. Receipts booked in the wrong currency are listed for you to confirm, then corrected along with their USD figure. Nothing changes until you click Apply.
              </MoreInfo>
              <button onClick={start} style={btn(TEAL, "#fff")}>Start</button>
            </div>
          )}

          {phase === "scanning" && (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, padding: "24px 0" }}>
              <div style={{ fontSize: 14.5, color: C.text }}>Reading {done} of {total}…</div>
              <div style={{ width: 320, height: 6, background: C.border, borderRadius: 3, overflow: "hidden" }}>
                <div style={{ width: `${total ? (done / total) * 100 : 0}%`, height: "100%", background: TEAL, transition: "width 0.3s" }} />
              </div>
              <div style={{ fontSize: 13, color: C.muted }}>About {Math.max(1, Math.ceil((total - done) / CONCURRENCY * 3))} s to go · each document goes through the OCR once</div>
              <button onClick={() => { cancel.current = true; }} style={btn("transparent", C.muted, { border: `1px solid ${C.borderLight}` })}>Stop and review what's done</button>
            </div>
          )}

          {(phase === "review" || phase === "saving") && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ fontSize: 14, color: C.text, lineHeight: 1.6 }}>
                <b style={{ color: mismatches.length ? ROSE : TEAL }}>{mismatches.length}</b> booked in a currency the document doesn't say · <b>{agree}</b> agree{failed.length ? <> · <span style={{ color: GOLD }}>{failed.length} couldn't be read</span></> : null}
                {results.length < total && <span style={{ color: C.muted }}> · stopped at {results.length} of {total}</span>}
              </div>
              {mismatches.length > 0 && (
                <div style={{ border: `1px solid ${C.border}`, borderRadius: 6, overflow: "hidden" }}>
                  {mismatches.map((x) => {
                    const on = picked.has(x.r.id);
                    return (
                      <label key={x.r.id} style={{ display: "grid", gridTemplateColumns: "20px 68px 1fr 110px 120px", gap: 10, alignItems: "center", padding: "7px 12px", borderBottom: `1px solid ${C.border}`, fontSize: 13.5, cursor: "pointer", background: on ? "transparent" : C.inputBg }}>
                        <input type="checkbox" checked={on} onChange={() => toggle(x.r.id)} />
                        <span style={{ ...mono, color: C.muted }}>{fmtDateShort(x.r.date)}</span>
                        <span style={{ minWidth: 0 }}>
                          <div style={{ color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{x.r.vendor || "Unknown"}{x.r.status === "matched" && <span style={{ marginLeft: 6, fontSize: 12, color: TEAL, fontWeight: 700 }}>Reconciled</span>}{x.r.type === "invoice" && <span style={{ marginLeft: 6, fontSize: 12, color: GOLD, fontWeight: 700 }}>Invoice</span>}</div>
                          <div style={{ fontSize: 12, color: C.muted }}>{x.evidence}{x.amountDiffers ? <span style={{ color: ROSE }}> · OCR read {x.ocrAmount}, not {x.r.amount} — check before applying</span> : null}</div>
                        </span>
                        <span style={{ ...mono, color: C.text, textAlign: "right" }}>{formatAmount(x.r.amount, x.stored)}</span>
                        <span style={{ ...mono, textAlign: "right" }}><span style={{ color: ROSE, textDecoration: "line-through" }}>{x.stored}</span> → <b style={{ color: TEAL }}>{x.detected}</b></span>
                      </label>
                    );
                  })}
                </div>
              )}
              {failed.length > 0 && (
                <div style={{ fontSize: 12.5, color: C.muted, lineHeight: 1.5 }}>
                  Couldn't read: {failed.slice(0, 8).map((x) => `${x.r.vendor || "Unknown"} ${fmtDateShort(x.r.date)}`).join(" · ")}{failed.length > 8 ? ` · +${failed.length - 8} more` : ""}
                </div>
              )}
              <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", alignItems: "center" }}>
                <MoreInfo inline style={{ fontSize: 12.5, color: C.muted, marginRight: "auto" }}>Applying sets the currency and recomputes the USD figure on the receipt's date.</MoreInfo>
                <button onClick={onClose} style={btn("transparent", C.muted, { border: `1px solid ${C.borderLight}` })}>Close</button>
                <button onClick={apply} disabled={phase === "saving" || picked.size === 0} style={btn(picked.size ? TEAL : C.border, "#fff", { opacity: phase === "saving" ? 0.6 : 1, cursor: picked.size ? "pointer" : "default" })}>
                  {phase === "saving" ? "Applying…" : `APPLY ${picked.size}`}
                </button>
              </div>
            </div>
          )}

          {phase === "done" && (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, padding: "20px 0" }}>
              <div style={{ fontSize: 14.5, color: C.text, textAlign: "center" }}>
                <b style={{ color: TEAL }}>{saved}</b> receipt{saved === 1 ? "" : "s"} corrected. Totals in USD have been recomputed on each receipt's date.
              </div>
              <button onClick={onClose} style={btn(TEAL, "#fff")}>Done</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
