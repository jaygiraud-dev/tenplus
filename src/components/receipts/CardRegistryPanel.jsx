import { useEffect, useState } from "react";
import { onFocusLeave } from "../../lib/useAutoSave";
import { loadCards, saveCard, deleteCard, newCard, findCardByLast4, rememberVendorCard } from "../../lib/cardRegistry";
import { cardHasNumber } from "../../lib/cardNumbers";
import { fmtDateShort, formatAmount } from "../../lib/receiptUtils";
import { supabase } from "../../lib/supabase";
import { authFetch } from "../../lib/authFetch";
import { parseReceipt } from "../../lib/ocr";
import CurrencyAuditModal from "./CurrencyAuditModal";
import MoreInfo from "../MoreInfo";
import { PanelHead, btnStyle, fieldStyle } from "./setupKit";

const OWNER_OPTIONS = [
  { value: "company", label: "Company" },
  { value: "hendra",     label: "Hendra" },
  { value: "dylan",   label: "Dylan" },
];

export default function CardRegistryPanel({ C }) {
  const [cards, setCards] = useState([]);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => { loadCards().then(setCards); }, []);

  const startAdd = () => { setDraft(newCard()); setAdding(true); };

  const saveDraft = async () => {
    if (!draft.label.trim() || (draft.last4 && !draft.last4.match(/^\d{4}$/))) return;
    const existing = draft.last4 ? cards.find((c) => c.id !== draft.id && cardHasNumber(c, draft.last4)) : null;
    if (existing) { alert(`Card ****${draft.last4} is already registered as "${existing.label}"`); return; }
    setSaving(true);
    await saveCard(draft);
    for (const v of draft.vendors || []) await rememberVendorCard(v, draft.id);
    const updated = await loadCards();
    setCards(updated);
    setSaving(false);
    setAdding(false);
    setDraft(null);
  };

  const del = async (id) => {
    if (!confirm("Remove this card from the registry?")) return;
    await deleteCard(id);
    setCards((c) => c.filter((x) => x.id !== id));
  };

  const iS = fieldStyle(C);

  return (
    <section className="tv-enter" style={{ padding: "18px 20px", display: "flex", flexDirection: "column", gap: 14 }}>
      <PanelHead C={C} title="Cards & accounts" dot={C.goldText} count={cards.length || null}
        info="Cards and bank accounts you pay from. Card digits let receipts auto-tag; a bank account (no digits) is picked when its CSV is imported. Only an account ticked “Paid from the company bank account” lowers Cash now."
        right={<button onClick={startAdd} style={btnStyle(C, "primary")}>+ Card</button>} />

      {cards.length === 0 && !adding && (
        <div style={{ fontSize: 14, color: C.text2 }}>
          No cards yet. Add your company Visa and any personal cards used for business expenses.
        </div>
      )}

      {cards.length > 0 && (
        <div className="tv-stagger" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 250px), 1fr))", gap: 10 }}>
          {cards.map((c) => (
            <CardChip
              key={c.id}
              card={c}
              C={C}
              onEdit={() => { setDraft({ ...c, currency: c.home_currency || c.currency || "USD" }); setAdding(true); }}
              onDelete={() => del(c.id)}
            />
          ))}
        </div>
      )}

      {adding && draft && (
        <div className="tv-toast" style={{ padding: 16, background: C.inset, border: `1px solid ${C.border}`, borderRadius: 12 }}
          onBlur={(e) => onFocusLeave(e, () => { if (!saving && draft.label.trim() && (!draft.last4 || /^\d{4}$/.test(draft.last4))) saveDraft(); })}>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: C.text, marginBottom: 12 }}>
            {cards.find((c) => c.id === draft.id) ? "Edit card" : "New card"}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))", gap: 10, marginBottom: 12 }}>
            <Field label="Last 4 digits (blank for a bank account)" C={C}>
              <input
                value={draft.last4}
                onChange={(e) => setDraft((p) => ({ ...p, last4: e.target.value.replace(/\D/g, "").slice(0, 4) }))}
                placeholder="e.g. 4759"
                maxLength={4}
                style={{ ...iS, width: "100%", boxSizing: "border-box", fontFamily: "JetBrains Mono, monospace" }}
              />
            </Field>
            <Field label="Label / Nickname" C={C}>
              <input
                value={draft.label}
                onChange={(e) => setDraft((p) => ({ ...p, label: e.target.value }))}
                placeholder="e.g. Company Visa"
                style={{ ...iS, width: "100%", boxSizing: "border-box" }}
              />
            </Field>
            <Field label="Owner" C={C}>
              <select value={draft.owner} onChange={(e) => setDraft((p) => ({ ...p, owner: e.target.value }))} style={{ ...iS, width: "100%" }}>
                {OWNER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </Field>
            <Field label="Cash now" C={C}>
              <label style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 13.5, color: C.text, padding: "6px 0", cursor: "pointer" }}>
                <input type="checkbox" checked={!!draft.in_cash_now} onChange={(e) => setDraft((p) => ({ ...p, in_cash_now: e.target.checked }))} />
                Paid from the company bank account
              </label>
              <MoreInfo style={{ fontSize: 12, color: C.muted }}>Ticked: a payment on it lowers Cash now (the US Bank balance — the Company Visa 1111 is its debit card). Unticked: it's a shareholder's money — still an expense, owed back to them, never cash out.</MoreInfo>
            </Field>
            <Field label="Always pays (vendors)" C={C}>
              <input
                value={draft.vendorsText ?? (draft.vendors || []).join(", ")}
                onChange={(e) => setDraft((p) => ({ ...p, vendorsText: e.target.value, vendors: e.target.value.split(",").map((v) => v.trim()).filter(Boolean) }))}
                placeholder="e.g. Anthropic, Netlify"
                style={{ ...iS, width: "100%", boxSizing: "border-box" }}
              />
              <MoreInfo style={{ fontSize: 12, color: C.muted }}>A receipt from one of these vendors gets this card as Paid By when it doesn't print a card. Changing Paid By by hand on an upload adds the vendor here.</MoreInfo>
            </Field>
            <Field label="Statement Currency" C={C}>
              <select value={draft.currency} onChange={(e) => setDraft((p) => ({ ...p, currency: e.target.value }))} style={{ ...iS, width: "100%" }}>
                <option value="USD">USD</option>
                <option value="CAD">CAD</option>
                <option value="EUR">EUR</option>
                <option value="GBP">GBP</option>
              </select>
            </Field>
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center" }}>
            {draft.label.trim() && (!draft.last4 || /^\d{4}$/.test(draft.last4))
              ? (saving ? <span style={{ fontSize: 12, color: C.muted, marginRight: "auto" }}>Saving…</span> : <MoreInfo inline style={{ fontSize: 12, color: C.muted, marginRight: "auto" }}>Saved when you click away</MoreInfo>)
              : <span style={{ fontSize: 12, color: C.muted, marginRight: "auto" }}>Needs a label (and 4 digits if it is a card) — saved when you click away</span>}
            <button onMouseDown={(e) => e.preventDefault()} onClick={() => { setAdding(false); setDraft(null); }} style={btnStyle(C, "quiet", { height: 32, fontSize: 13 })}>Discard</button>
          </div>
        </div>
      )}

      {}
      <RescanSection C={C} />
    </section>
  );
}


async function imageUrlToBase64(url) {
  const res = await fetch(url);
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ base64: reader.result.split(",")[1], mediaType: blob.type || "image/jpeg" });
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function RescanSection({ C }) {
  const [showModal, setShowModal] = useState(false);
  const [showCurrency, setShowCurrency] = useState(false);
  const toolBtn = { ...btnStyle(C, "quiet"), whiteSpace: "nowrap" };
  return (
    <>
      {}
      <div style={{ paddingTop: 14, borderTop: `1px solid ${C.border}`, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <button onClick={() => setShowModal(true)} style={toolBtn}>Re-scan receipts</button>
        <MoreInfo inline style={{ fontSize: 12.5, color: C.muted }}>Re-scan existing receipt images to detect card last-4 digits and auto-tag Paid By.</MoreInfo>
        <span style={{ width: 6 }} />
        <button onClick={() => setShowCurrency(true)} style={toolBtn}>Check currencies</button>
        <MoreInfo inline style={{ fontSize: 12.5, color: C.muted }}>Re-read every receipt for the currency printed on it (CA$ / US$) and correct the ones booked in the wrong one.</MoreInfo>
      </div>
      {showModal && <RescanModal C={C} onClose={() => setShowModal(false)} />}
      {showCurrency && <CurrencyAuditModal C={C} onClose={() => setShowCurrency(false)} />}
    </>
  );
}

const RESCAN_CONCURRENCY = 3;

function RescanModal({ C, onClose }) {
  const [phase, setPhase] = useState("idle");
  const [receipts, setReceipts] = useState([]);
  const [pending, setPending] = useState([]);
  const [processed, setProcessed] = useState(0);
  const [total, setTotal] = useState(0);
  const [results, setResults] = useState([]);
  const [saveCount, setSaveCount] = useState(0);
  const [error, setError] = useState(null);

  const load = async () => {
    setPhase("loading");
    setError(null);
    try {
      const { data, error: e } = await supabase
        .from("receipts")
        .select("id, date, vendor, amount, currency, image_url, image_path, paid_from")
        .is("paid_from", null)
        .not("image_url", "is", null)
        .order("date", { ascending: false });
      if (e) throw e;
      setReceipts(data || []);
      setPhase("confirm");
    } catch (err) { setError(err.message); setPhase("idle"); }
  };

  const runScan = async () => {
    setPhase("scanning");
    setTotal(receipts.length);
    setProcessed(0);
    const found = [];

    for (let i = 0; i < receipts.length; i += RESCAN_CONCURRENCY) {
      const batch = receipts.slice(i, i + RESCAN_CONCURRENCY);
      const batchResults = await Promise.allSettled(batch.map(async (r) => {
        try {
          const blob = await (await fetch(r.image_url)).blob();
          const data = await parseReceipt(blob).catch(() => ({}));
          const card = data.card_last4 ? findCardByLast4(data.card_last4) : null;
          return { receipt: r, last4: data.card_last4 || null, card: card || null };
        } catch {
          return { receipt: r, last4: null, card: null, failed: true };
        }
      }));
      batchResults.forEach((res) => {
        if (res.status === "fulfilled") found.push(res.value);
        else found.push({ receipt: batch[found.length % RESCAN_CONCURRENCY], last4: null, card: null, failed: true });
      });
      setProcessed(Math.min(i + RESCAN_CONCURRENCY, receipts.length));
    }

    setResults(found);
    setPhase("review");
  };

  const applyUpdates = async () => {
    const toSave = results.filter((r) => r.card);
    setPhase("saving");
    let saved = 0;
    for (const r of toSave) {
      const { error: e } = await supabase
        .from("receipts")
        .update({ paid_from: r.card.paid_from })
        .eq("id", r.receipt.id);
      if (!e) saved++;
    }
    setSaveCount(saved);
    setPhase("done");
  };

  const tagged = results.filter((r) => r.card).length;
  const unrecognized = results.filter((r) => r.last4 && !r.card).length;
  const noCard = results.filter((r) => !r.last4 && !r.failed).length;
  const failed = results.filter((r) => r.failed).length;

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 1200, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: C.modalBg, border: `1px solid ${C.border}`, borderRadius: 10, width: "min(96vw, 720px)", maxHeight: "90vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>

        <div style={{ padding: "14px 18px", borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ fontSize: 14.5, fontWeight: 700, color: C.text }}>Re-scan Receipts for Card Tags</div>
          <button onClick={onClose} style={{ background: "transparent", border: "none", color: C.muted, cursor: "pointer", fontSize: 14 }}>✕</button>
        </div>

        <div style={{ flex: 1, overflowY: "auto", padding: "16px 18px" }}>

          {phase === "idle" && (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, padding: "20px 0" }}>
              <MoreInfo style={{ fontSize: 14.5, color: C.text, textAlign: "center" }}>
                This will load all receipts without a Paid By tag, re-OCR each image to detect the card last-4 digits, and auto-tag them using your card registry.
              </MoreInfo>
              <button onClick={load} style={{ padding: "9px 20px", background: "#2F8F4E", color: "#fff", border: "none", borderRadius: 5, cursor: "pointer", fontSize: 13.5, fontWeight: 700 }}>
                LOAD UNTAGGED RECEIPTS
              </button>
            </div>
          )}

          {phase === "loading" && <CentreMsg text="Loading receipts…" C={C} />}

          {phase === "confirm" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ fontSize: 14.5, color: C.text }}>
                Found <strong style={{ color: "#2F8F4E" }}>{receipts.length}</strong> receipt{receipts.length !== 1 ? "s" : ""} without a Paid By tag.
                <MoreInfo inline>Each will be sent to Claude OCR to detect the card number. This takes ~{Math.ceil(receipts.length / RESCAN_CONCURRENCY * 3)} seconds.</MoreInfo>
              </div>
              {receipts.length === 0
                ? <div style={{ fontSize: 13.5, color: C.muted, fontStyle: "italic" }}>Nothing to re-scan — all receipts already have a card tag.</div>
                : <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 240, overflowY: "auto", border: `1px solid ${C.border}`, borderRadius: 5, padding: "8px 12px" }}>
                    {receipts.map((r) => (
                      <div key={r.id} style={{ display: "flex", gap: 10, fontSize: 13, color: C.text }}>
                        <span style={{ fontFamily: "JetBrains Mono, monospace", color: C.muted, flexShrink: 0 }}>{fmtDateShort(r.date)}</span>
                        <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.vendor || "Unknown"}</span>
                        <span style={{ fontFamily: "JetBrains Mono, monospace", color: "#E2F74B" }}>{formatAmount(r.amount, r.currency)}</span>
                      </div>
                    ))}
                  </div>
              }
              {receipts.length > 0 && (
                <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                  <button onClick={onClose} style={{ padding: "7px 14px", background: "transparent", color: C.muted, border: `1px solid ${C.borderLight}`, borderRadius: 4, cursor: "pointer", fontSize: 13.5 }}>Cancel</button>
                  <button onClick={runScan} style={{ padding: "7px 16px", background: "#2F8F4E", color: "#fff", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 13.5, fontWeight: 700 }}>
                    SCAN {receipts.length} RECEIPTS
                  </button>
                </div>
              )}
            </div>
          )}

          {phase === "scanning" && (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, padding: "20px 0" }}>
              <div style={{ width: 220, height: 6, background: C.border, borderRadius: 3, overflow: "hidden" }}>
                <div style={{ height: "100%", width: `${total ? (processed / total) * 100 : 0}%`, background: "#2F8F4E", borderRadius: 3, transition: "width 0.3s" }} />
              </div>
              <div style={{ fontSize: 13.5, color: C.muted }}>Scanning {processed} of {total}…</div>
            </div>
          )}

          {phase === "review" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
                <Pill label="Will tag" value={tagged} color="#2F8F4E" C={C} />
                <Pill label="Unrecognized card" value={unrecognized} color="#E2F74B" C={C} />
                <Pill label="No card on receipt" value={noCard} color={C.muted} C={C} />
                {failed > 0 && <Pill label="Scan failed" value={failed} color="#D7262B" C={C} />}
              </div>
              <div style={{ border: `1px solid ${C.border}`, borderRadius: 5, overflow: "hidden" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: C.card }}>
                      <th style={thS}>Date</th>
                      <th style={thS}>Vendor</th>
                      <th style={{ ...thS, textAlign: "right" }}>Amount</th>
                      <th style={thS}>Detected</th>
                      <th style={thS}>Will Set To</th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((r, i) => (
                      <tr key={i} style={{ borderBottom: `1px solid ${C.border}`, background: r.card ? "rgba(10,139,143,0.04)" : "transparent" }}>
                        <td style={{ padding: "6px 10px", fontFamily: "JetBrains Mono, monospace", color: C.muted }}>{fmtDateShort(r.receipt.date)}</td>
                        <td style={{ padding: "6px 10px", color: C.text, maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.receipt.vendor || "Unknown"}</td>
                        <td style={{ padding: "6px 10px", textAlign: "right", fontFamily: "JetBrains Mono, monospace", color: "#E2F74B" }}>{formatAmount(r.receipt.amount, r.receipt.currency)}</td>
                        <td style={{ padding: "6px 10px" }}>
                          {r.last4
                            ? <span style={{ fontFamily: "JetBrains Mono, monospace", fontWeight: 700, color: r.card ? "#2F8F4E" : "#E2F74B" }}>****{r.last4}</span>
                            : <span style={{ color: C.muted, fontStyle: "italic" }}>{r.failed ? "failed" : "not found"}</span>}
                        </td>
                        <td style={{ padding: "6px 10px" }}>
                          {r.card
                            ? <span style={{ color: "#2F8F4E", fontWeight: 600 }}>{r.card.label}</span>
                            : <span style={{ color: C.muted }}>—</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                <button onClick={onClose} style={{ padding: "7px 14px", background: "transparent", color: C.muted, border: `1px solid ${C.borderLight}`, borderRadius: 4, cursor: "pointer", fontSize: 13.5 }}>Cancel</button>
                {tagged > 0 && (
                  <button onClick={applyUpdates} style={{ padding: "7px 16px", background: "#D7262B", color: "#fff", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 13.5, fontWeight: 700 }}>
                    APPLY {tagged} UPDATES
                  </button>
                )}
              </div>
            </div>
          )}

          {phase === "saving" && <CentreMsg text="Saving updates…" C={C} />}

          {phase === "done" && (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 16, padding: "20px 0" }}>
              <div style={{ fontSize: 32 }}>✓</div>
              <div style={{ fontSize: 14, fontWeight: 700, color: "#2F8F4E" }}>{saveCount} receipt{saveCount !== 1 ? "s" : ""} tagged</div>
              <div style={{ fontSize: 13.5, color: C.muted }}>
                {unrecognized > 0 ? `${unrecognized} receipt${unrecognized !== 1 ? "s" : ""} had an unrecognized card last-4 — add those cards to your registry and re-run.` : "All detected cards were matched to your registry."}
              </div>
              <button onClick={onClose} style={{ padding: "8px 20px", background: "#2F8F4E", color: "#fff", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 13.5, fontWeight: 700 }}>Done</button>
            </div>
          )}

          {error && <div style={{ color: "#D7262B", fontSize: 13.5, marginTop: 10 }}>{error}</div>}
        </div>
      </div>
    </div>
  );
}

const thS = { padding: "7px 10px", textAlign: "left", fontSize: 12, fontWeight: 700, color: "#7A7A8A", borderBottom: "1px solid rgba(201,169,110,0.18)" };

function Pill({ label, value, color, C }) {
  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 4, padding: "5px 10px", display: "flex", flexDirection: "column" }}>
      <span style={{ fontSize: 12, fontWeight: 700, color: C.muted }}>{label}</span>
      <span style={{ fontSize: 16, fontWeight: 700, fontFamily: "JetBrains Mono, monospace", color }}>{value}</span>
    </div>
  );
}

function CentreMsg({ text, C }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, padding: "28px 0" }}>
      <div style={{ width: 30, height: 30, borderRadius: "50%", border: `3px solid ${C.borderLight}`, borderTopColor: "#2F8F4E", animation: "tenplusspin 0.9s linear infinite" }} />
      <div style={{ fontSize: 13.5, color: C.muted }}>{text}</div>
      <style>{`@keyframes tenplusspin { to { transform: rotate(360deg) } }`}</style>
    </div>
  );
}

function CardChip({ card, C, onEdit, onDelete }) {
  const owner = card.owner === "company" ? "Company" : card.owner === "hendra" ? "Hendra" : card.owner === "dylan" ? "Dylan" : card.owner;
  const pill = (bg, fg, t) => <span style={{ fontSize: 12.5, fontWeight: 700, padding: "3px 10px", borderRadius: 999, background: bg, color: fg, whiteSpace: "nowrap" }}>{t}</span>;
  return (
    <div style={{ background: C.inset, border: `1px solid ${C.border}`, borderRadius: 12, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <div style={{ fontSize: 15, fontWeight: 800, color: C.text, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{card.label}</div>
        <span style={{ fontSize: 14, fontWeight: 700, color: C.text2, fontVariantNumeric: "tabular-nums" }}>{card.last4 ? `····${card.last4}` : "Bank"}</span>
        <button onClick={onEdit} title="Edit" aria-label="Edit" style={{ background: "transparent", border: "none", color: C.muted, cursor: "pointer", fontSize: 14, width: 28, height: 28, borderRadius: 8 }}>✎</button>
        <button onClick={onDelete} title="Remove" aria-label="Remove" style={{ background: "transparent", border: "none", color: C.rose, cursor: "pointer", fontSize: 14, width: 28, height: 28, borderRadius: 8 }}>✕</button>
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {pill(C.card, C.text2, owner)}
        {pill(C.card, C.text2, card.home_currency || card.currency || "USD")}
        {card.in_cash_now ? pill(C.tealTint, C.tealText, "Lowers Cash now") : pill(C.card, C.faint, "Shareholder-paid")}
        {(card.former_last4 || []).length > 0 && pill(C.card, C.faint, `Was ····${card.former_last4.join(", ····")}`)}
        {(card.vendors || []).length > 0 && pill(C.card, C.text2, `Always pays: ${card.vendors.join(", ")}`)}
      </div>
    </div>
  );
}

function Field({ label, C, children }) {
  return (
    <div>
      <div style={{ fontSize: 12.5, fontWeight: 700, color: C.text2, marginBottom: 6 }}>{label}</div>
      {children}
    </div>
  );
}
