import { useEffect, useMemo, useState } from "react";
import { onFocusLeave } from "../../lib/useAutoSave";
import MoreInfo from "../MoreInfo";
import { PanelHead, btnStyle, fieldStyle } from "./setupKit";
import { CATEGORIES } from "../../lib/receiptUtils";
import { loadCategoryRules, addCategoryRule, deleteCategoryRule, matchRule, vendorKeyword } from "../../lib/categoryRules";

const SOURCE_LABEL = { seed: "seed", learned: "learned", manual: "added" };

export default function CategoryRulesPanel({ C }) {
  const [rules, setRules] = useState([]);
  const [q, setQ] = useState("");
  const [draft, setDraft] = useState(null);
  const [tryText, setTryText] = useState("");

  const reload = () => loadCategoryRules({ fresh: true }).then(setRules);
  useEffect(() => { reload(); }, []);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = needle ? rules.filter((r) => r.keyword.includes(needle) || (r.category || "").toLowerCase().includes(needle)) : rules;
    return [...list].sort((a, b) => (a.category || "").localeCompare(b.category || "") || a.keyword.localeCompare(b.keyword));
  }, [rules, q]);

  const grouped = useMemo(() => {
    const m = new Map();
    for (const r of filtered) { if (!m.has(r.category)) m.set(r.category, []); m.get(r.category).push(r); }
    return [...m.entries()];
  }, [filtered]);

  const tryHit = tryText.trim() ? matchRule(tryText, rules) : null;

  const commitDraft = async () => {
    if (!draft) return;
    const key = vendorKeyword(draft.keyword);
    if (!key || !draft.category) return;
    await addCategoryRule({ keyword: key, category: draft.category, source: "manual" });
    setDraft(null);
    reload();
  };

  const del = async (r) => {
    if (!confirm(`Delete rule “${r.keyword}” → ${r.category}?\n\nReceipts already categorised keep their category; only future matching changes.`)) return;
    await deleteCategoryRule(r.id);
    setRules((prev) => prev.filter((x) => x.id !== r.id));
  };

  const iS = fieldStyle(C);

  return (
    <section className="tv-enter" style={{ padding: "18px 20px", display: "flex", flexDirection: "column", gap: 14 }}>
      <PanelHead C={C} title="Auto-categorise rules" dot={C.goldText} count={rules.length || null}
        info="A keyword found in a vendor name, bank description or sender domain sets the category — on the Scan page, Ledger uploads, the inbox scan and bank CSV reconcile. Longest keyword wins (“google ads” beats “google”). Every category you set by hand teaches a rule for that vendor."
        right={<button onClick={() => setDraft({ keyword: "", category: "G&A - Software" })} style={btnStyle(C, "primary")}>+ Rule</button>} />

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter rules…" style={{ ...iS, minWidth: 200 }} />
        <div style={{ display: "flex", alignItems: "center", gap: 8, flex: 1, minWidth: 260 }}>
          <input value={tryText} onChange={(e) => setTryText(e.target.value)} placeholder="Try a vendor or bank line, e.g. “LYFT *RIDE 09-12”" style={{ ...iS, flex: 1 }} />
          <span style={{ fontSize: 13, color: tryHit ? C.text : C.muted, whiteSpace: "nowrap" }}>
            {!tryText.trim() ? "" : tryHit ? <>→ <b>{tryHit.category}</b> <span style={{ color: C.muted }}>(“{tryHit.keyword}”)</span></> : "→ no rule; the model's guess would be used"}
          </span>
        </div>
      </div>

      {draft && (
        <div className="tv-toast" style={{ padding: 12, background: C.inset, border: `1px solid ${C.border}`, borderRadius: 12, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}
          onBlur={(e) => onFocusLeave(e, () => { if (vendorKeyword(draft.keyword) && draft.category) commitDraft(); })}>
          <input autoFocus value={draft.keyword} onChange={(e) => setDraft((p) => ({ ...p, keyword: e.target.value }))} placeholder="Keyword, e.g. passport parking" style={{ ...iS, minWidth: 220 }} />
          <select value={draft.category} onChange={(e) => setDraft((p) => ({ ...p, category: e.target.value }))} style={{ ...iS, minWidth: 220 }}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          {vendorKeyword(draft.keyword) ? <MoreInfo inline style={{ fontSize: 12, color: C.muted, flex: 1 }}>{`Saved as “${vendorKeyword(draft.keyword)}” when you click away`}</MoreInfo> : <span style={{ fontSize: 12, color: C.muted, flex: 1 }}>Needs a keyword</span>}
          <button onMouseDown={(e) => e.preventDefault()} onClick={() => setDraft(null)} style={btnStyle(C, "quiet", { height: 32, fontSize: 13 })}>Discard</button>
        </div>
      )}

      {rules.length === 0 && (
        <div style={{ fontSize: 14, color: C.text2 }}>No rules yet.</div>
      )}

      <div className="tv-stagger" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 340px), 1fr))", gap: 12, alignItems: "start" }}>
      {grouped.map(([cat, list]) => (
        <div key={cat} style={{ background: C.inset, border: `1px solid ${C.border}`, borderRadius: 12, padding: "12px 14px" }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: C.text, marginBottom: 8, display: "flex", gap: 8, alignItems: "center" }}>
            {cat} <span style={{ fontSize: 12.5, fontWeight: 800, color: C.text2, background: C.card, padding: "1px 8px", borderRadius: 999 }}>{list.length}</span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {list.map((r) => (
              <span key={r.id || r.keyword} title={`${SOURCE_LABEL[r.source] || r.source || ""}${r.hits ? ` · matched ${r.hits}×` : ""}`}
                style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 6px 4px 11px", borderRadius: 999, border: `1px solid ${r.source === "learned" ? C.tealLine : C.border}`, background: r.source === "learned" ? C.tealTint : C.card, fontSize: 13.5, fontWeight: 600, color: r.source === "learned" ? C.tealText : C.text }}>
                {r.keyword}
                {r.hits > 0 && <span style={{ fontSize: 12, color: C.faint }}>{r.hits}×</span>}
                {r.id && <button onClick={() => del(r)} title="Delete rule" style={{ background: "transparent", border: "none", color: C.muted, cursor: "pointer", fontSize: 13.5, lineHeight: 1, padding: "0 2px" }}>✕</button>}
              </span>
            ))}
          </div>
        </div>
      ))}
      </div>
    </section>
  );
}
