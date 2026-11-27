import { useState, useCallback, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { onFocusLeave } from "./lib/useAutoSave";
import { authFetch } from "./lib/authFetch";
import { parseReceipt } from "./lib/ocr";
import { mergeSupplyDoc, parseSupplyDoc } from "./lib/merge3";
import MoreInfo from "./components/MoreInfo";
import VendorCoa, { useVendorCoa } from "./components/VendorCoa";
import { uploadVendorDoc, openVendorDoc, removeVendorDoc, mirrorToDrive, downloadVendorDoc, storagePathFor, VENDOR_DOCS_BUCKET } from "./lib/vendorDocs";
import { Tile, TileRow } from "./components/ui";
import { previewRetireVendor, retireVendor, reactivateVendor, planLines, withCardNote } from "./lib/relationships";

const gmailHref = (email) => {
  if (!email) return "#";
  const params = new URLSearchParams({
    authuser: "hendra@mytenplus.com",
    view:     "cm",
    fs:       "1",
    to:       email,
  });
  return `https://mail.google.com/mail/?${params.toString()}`;
};

const SEED_SUPPLIERS = [];

const SEED_DOCS = {"documents":[]};

const VENDOR_TYPE_MAP = {
  saffron:"ingredient",victoria_dale:"ingredient",florida_food_products:"ingredient",
  gilmore_bio_botanica:"ingredient",ingredion:"ingredient",northwind_naturals:"ingredient",
  orchid_tonghai:"ingredient",greenfield:"ingredient",ginger_folk:"ingredient",
  staunton:"ingredient",fintons:"ingredient",carver:"ingredient",jungwald:"ingredient",
  us_sweet_co:"ingredient",dorfler:"ingredient",
  cansupply:"packaging",
};
const VT = {
  ingredient:{ label:"Ingredient",   color:"#4ECDC4" },
  packaging: { label:"Packaging",    color:"#7B8CDE" },
  "3pl":     { label:"3PL",          color:"#C77DFF" },
  service:   { label:"Service Provider", color:"#FFB347" },
};
const DEFAULT_VENDOR_TYPES = Object.entries(VT).map(([k,v])=>({key:k,label:v.label,color:v.color}));
const getVendorType = (s, types) => {
  const key = s.type || VENDOR_TYPE_MAP[s.id] || "ingredient";
  return types.find(t => t.key === key) || types[0] || { key, label: key, color: "#888" };
};

const ghostBtn = (C, tone) => ({
  fontSize: 12, fontWeight: 600, lineHeight: "16px", fontFamily: "inherit",
  color: tone || C.text, background: "transparent",
  border: "1px solid " + C.borderLight, padding: "3px 10px",
  borderRadius: 4, cursor: "pointer", whiteSpace: "nowrap",
});
const solidBtn = (C) => ({ ...ghostBtn(C), fontWeight: 700, color: C.bg, background: C.accent, border: "1px solid " + C.accent });
const pillBtn = (C, on) => ({
  display: "inline-flex", alignItems: "center", gap: 5, whiteSpace: "nowrap",
  fontSize: 12, fontWeight: 600, lineHeight: "16px", fontFamily: "inherit",
  padding: "2px 10px", borderRadius: 4, cursor: "pointer",
  border: "1px solid " + (on ? C.accent : C.border),
  background: on ? C.accent : "transparent",
  color: on ? C.bg : C.muted,
});
const Divider = ({ C }) => <span style={{ width: 1, height: 14, background: C.border, margin: "0 4px" }} />;

const SOURCING = {
  primary:   { label: "Primary",   color: "#4ECDC4", hint: "In the live BOM — who we buy from" },
  alternate: { label: "Alternate", color: "#7B8CDE", hint: "Quotable backup, not in the formula" },
  ruled_out: { label: "Ruled out", color: "#8B7A6E", hint: "Evaluated and rejected" },
  prospect:  { label: "Prospect",  color: "#FFB347", hint: "Never evaluated" },
};
const SOURCING_ORDER = ["primary", "alternate", "prospect", "ruled_out"];
const sourcingOf = (s) => (s.sourcing && SOURCING[s.sourcing] ? s.sourcing : (s.inactive ? "ruled_out" : "prospect"));
const miniChip = (C, tone) => ({
  fontSize: 12, fontWeight: 600, lineHeight: "14px", whiteSpace: "nowrap",
  color: tone || C.muted, background: "none",
  border: "1px solid " + (tone ? tone + "55" : C.border),
  padding: "1px 6px", borderRadius: 3,
});

const SC_ROW_ID = 3;
const OWNER_COLOR = { hendra: "#D7262B", dylan: "#2F8F4E" };

const DOC_STATUS = {
  not_started: { label: "Not Started", color: "#FF6B6B" },
  in_progress:  { label: "In Progress", color: "#7B8CDE" },
  submitted:    { label: "Submitted",   color: "#7B8CDE" },
  approved:     { label: "Approved",    color: "#4ECDC4" },
  on_file:      { label: "On File",     color: "#4ECDC4" },
  expired:      { label: "Expired",     color: "#FFB347" },
};
const DOC_TYPES = ["credit_application","product_spec","coa","pricing_letter","quote","po_template","order_form","other"];

const TAG_DEFS = {
  vegan:       { label: "Vegan",       color: "#4ECDC4" },
  gluten_free: { label: "Gluten-Free", color: "#7B8CDE" },
  non_gmo:     { label: "Non-GMO",     color: "#C77DFF" },
};
const KNOWN_TAG_KEYS = Object.keys(TAG_DEFS);
const tagKey = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
const tagMeta = (t) => {
  const k = tagKey(t);
  if (TAG_DEFS[k]) return { key: k, ...TAG_DEFS[k] };
  return { key: k, label: String(t).replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()), color: "#8B9AAD" };
};

const SEED_DOC_ADDENDUM_IDS = new Set([
  "vd_spec_ap58", "vd_spec_qr51", "vd_spec_rs61",
  "saffron_diet_confirmation", "staunton_spec_request",
]);

const SEED_PRODUCT_ADDENDUM = {};

function getStatus(s) {
  if (!s.contact?.email && !s.contact?.name) return "missing";
  if (!s.payment_terms || s.payment_terms === "TBD") return "partial";
  if (!s.lead_time_days && !s.lead_time_weeks && !s.lead_time_note) return "partial";
  return "complete";
}

const hasRealValue = (v) => v != null && String(v).trim() !== "" && !/^tbd$/i.test(String(v).trim());
function vendorHasMoq(s) {
  if (hasRealValue(s.moq)) return true;
  return (s.products || []).some((p) => hasRealValue(p.moq) || hasRealValue(p.moq_lbs) || hasRealValue(p.moq_kg));
}
function derivedFlags(s) {
  const out = [];
  const typeKey = s.type || VENDOR_TYPE_MAP[s.id] || "ingredient";
  if (typeKey === "ingredient" && !vendorHasMoq(s)) {
    out.push({ supplier_id: s.id, flag: "Missing MOQ — request minimum order qty from vendor", detail: "No MOQ on file. Needed to size production runs and plan the PO.", derived: true });
  }
  return out;
}

function Editable({ value, onSave, placeholder = "—", multiline = false, style = {} }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value || "");
  const C = window.__tenplus_C;

  const confirm = () => { if (draft !== (value || "")) onSave(draft); setEditing(false); };
  const cancel = () => { setDraft(value || ""); setEditing(false); };

  if (editing) {
    const inputStyle = { background: C.inputBg, border: "1px solid " + C.accent, borderRadius: 3, color: C.text, fontSize: 13, fontFamily: "inherit", padding: "3px 6px", width: "100%", outline: "none", resize: multiline ? "vertical" : "none", minHeight: multiline ? 52 : "auto", boxSizing: "border-box" };
    return (
      <span style={{ display: "flex", gap: 4, alignItems: "flex-start" }}>
        {multiline
          ? <textarea value={draft} onChange={e => setDraft(e.target.value)} autoFocus onBlur={confirm} onKeyDown={e => { if (e.key === "Escape") cancel(); }} style={inputStyle} rows={Math.min(24, Math.max(2, draft.split("\n").length + 1))} />
          : <input value={draft} onChange={e => setDraft(e.target.value)} autoFocus onBlur={confirm} onKeyDown={e => { if (e.key === "Enter") confirm(); if (e.key === "Escape") cancel(); }} style={{ ...inputStyle, display: "inline-block", width: "auto", flex: 1 }} />
        }
      </span>
    );
  }

  const displayVal = value || placeholder;
  const isEmpty = !value;
  return (
    <span
      onClick={() => { setDraft(value || ""); setEditing(true); }}
      title="Click to edit"
      style={{ cursor: "text", borderBottom: "1px dashed transparent", color: isEmpty ? "#5E6873" : "inherit", ...style, ":hover": { borderBottomColor: C.accent } }}
      onMouseEnter={e => e.currentTarget.style.borderBottomColor = C.accent}
      onMouseLeave={e => e.currentTarget.style.borderBottomColor = "transparent"}
    >
      {multiline && !isEmpty ? <NoteLines text={value} /> : displayVal}
    </span>
  );
}

const NOTE_LEAD = /^(\d{4}-\d{2}-\d{2}(?: ·)?|[A-Z][\w #&/.'()-]{0,24}:)(\s.*)$/;
function NoteLines({ text }) {
  const C = window.__tenplus_C;
  return (
    <span style={{ display: "block" }}>
      {String(text).split("\n").map((line, i) => {
        if (!line.trim()) return <span key={i} style={{ display: "block", height: 8 }} />;
        const m = line.match(NOTE_LEAD);
        return (
          <span key={i} style={{ display: "block", marginBottom: 3 }}>
            {m ? <><span style={{ color: C.text, fontWeight: 600 }}>{m[1]}</span>{m[2]}</> : line}
          </span>
        );
      })}
    </span>
  );
}

function DocBadge({ doc }) {
  const C = window.__tenplus_C;
  const ds = DOC_STATUS[doc.status] || DOC_STATUS.not_started;
  return (
    <span style={miniChip(C, ds.color)}>
      {doc.type === "credit_application" ? "CREDIT APP" : doc.type === "product_spec" ? "SPEC" : doc.type === "coa" ? "COA" : doc.type === "pricing_letter" ? "PRICING" : doc.type === "quote" ? "QUOTE" : doc.type === "po_template" ? "PO TMPL" : doc.type === "order_form" ? "ORDER FORM" : "DOC"} · {ds.label}
    </span>
  );
}

function TagChips({ tags, style = {} }) {
  const C = window.__tenplus_C;
  const list = (tags || []).filter(Boolean);
  if (!list.length) return null;
  return (
    <div style={{ display: "flex", gap: 4, flexWrap: "wrap", ...style }}>
      {list.map((t, i) => {
        const m = tagMeta(t);
        return (
          <span key={i} title={m.label} style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.02em", color: C.muted, background: "none", border: "1px solid " + C.border, padding: "1px 6px", borderRadius: 10, whiteSpace: "nowrap" }}>
            {m.label}
          </span>
        );
      })}
    </div>
  );
}

function TagEditor({ tags, onChange }) {
  const C = window.__tenplus_C;
  const [custom, setCustom] = useState("");
  const active = new Set((tags || []).map(tagKey));
  const toggle = (key) => {
    const next = (tags || []).filter((t) => tagKey(t) !== key);
    if (!active.has(key)) next.push(key);
    onChange(next);
  };
  const addCustom = () => {
    const k = tagKey(custom);
    if (!k || active.has(k)) { setCustom(""); return; }
    onChange([...(tags || []), k]);
    setCustom("");
  };
  const removeTag = (key) => onChange((tags || []).filter((t) => tagKey(t) !== key));
  const customTags = (tags || []).filter((t) => !KNOWN_TAG_KEYS.includes(tagKey(t)));
  return (
    <div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {KNOWN_TAG_KEYS.map((key) => {
          const m = TAG_DEFS[key];
          const on = active.has(key);
          return (
            <button key={key} onClick={() => toggle(key)} style={{ fontSize: 12, fontWeight: 700, padding: "3px 11px", borderRadius: 12, cursor: "pointer", border: "1px solid " + (on ? m.color : C.borderLight), background: on ? m.color + "22" : "transparent", color: on ? m.color : C.muted }}>
              {on ? "✓ " : "+ "}{m.label}
            </button>
          );
        })}
      </div>
      {customTags.length > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
          {customTags.map((t, i) => {
            const m = tagMeta(t);
            return (
              <span key={i} style={{ fontSize: 12, fontWeight: 700, color: m.color, background: m.color + "20", border: "1px solid " + m.color + "44", padding: "2px 4px 2px 9px", borderRadius: 12, display: "inline-flex", alignItems: "center", gap: 4 }}>
                {m.label}
                <button onClick={() => removeTag(m.key)} title="Remove tag" style={{ background: "none", border: "none", color: m.color, cursor: "pointer", fontSize: 13.5, padding: "0 3px", lineHeight: 1 }}>×</button>
              </span>
            );
          })}
        </div>
      )}
      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
        <input value={custom} onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addCustom(); }} placeholder="Add tag (e.g. Kosher, Organic)…" style={{ flex: 1, background: C.inputBg, border: "1px solid " + C.borderLight, borderRadius: 3, color: C.text, fontSize: 13, fontFamily: "inherit", padding: "4px 7px", outline: "none" }} />
        <button onClick={addCustom} style={{ background: "none", border: "1px solid " + C.borderLight, color: C.muted, borderRadius: 3, fontSize: 13, padding: "4px 10px", cursor: "pointer" }}>Add</button>
      </div>
    </div>
  );
}

function SupplierCard({ supplier, docs, flags, actions, onUpdate, onDocUpdate, onActionDone, onClick, selected }) {
  const C = window.__tenplus_C;
  const status = getStatus(supplier);
  const statusColor = status === "complete" ? "#4ECDC4" : status === "partial" ? C.accent : "#FF6B6B";
  const statusLabel = status === "complete" ? "Complete" : status === "partial" ? "Partial" : "Missing Contact";
  const myFlags = [...flags.filter(f => f.supplier_id === supplier.id), ...derivedFlags(supplier)];
  const myActions = actions.filter(a => a.supplier_id === supplier.id);
  const myDocs = docs.filter(d => d.supplier_id === supplier.id);

  const upd = (field, val) => onUpdate(supplier.id, field, val);
  const updContact = (field, val) => onUpdate(supplier.id, "contact", { ...supplier.contact, [field]: val });

  return (
    <div
      onClick={() => onClick(supplier.id)}
      style={{ background: selected ? C.cardHover : C.card, border: "1px solid " + (selected ? C.accent : C.border), borderRadius: 6, padding: "12px 14px", cursor: "pointer", transition: "border-color 0.15s" }}
    >
      {}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
        <div style={{ fontWeight: 700, fontSize: 13.5, color: C.text, flex: 1, marginRight: 8 }}>{supplier.name}</div>
        <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
          {(() => { const vt = VT[VENDOR_TYPE_MAP[supplier.id] || "ingredient"]; return <span style={{ fontSize: 12, fontWeight: 700, color: vt.color, background: vt.color + "20", padding: "2px 6px", borderRadius: 3 }}>{vt.label}</span>; })()}
          <span style={{ fontSize: 12, fontWeight: 700, color: statusColor, background: statusColor + "20", padding: "2px 6px", borderRadius: 3 }}>{statusLabel}</span>
        </div>
      </div>

      {}
      {supplier.supply_alert && (
        <div onClick={e => e.stopPropagation()} style={{ fontSize: 12, color: C.accent, background: C.accent + "12", border: "1px solid " + C.accent + "30", borderRadius: 3, padding: "4px 7px", marginBottom: 7 }}>
          ⚠ {supplier.supply_alert}
        </div>
      )}

      {}
      {myFlags.map((f, i) => (
        <div key={i} style={{ fontSize: 12, color: "#FFB347", background: "#FFB34712", border: "1px solid #FFB34730", borderRadius: 3, padding: "4px 7px", marginBottom: 7 }}>
          ⚑ {f.flag}
        </div>
      ))}

      {}
      <div onClick={e => e.stopPropagation()} style={{ marginBottom: 8 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 3 }}>Contact</div>
        <div style={{ fontSize: 13, color: C.text }}>
          <Editable value={supplier.contact?.name} onSave={v => updContact("name", v)} placeholder="Add contact name" />
        </div>
        {supplier.contact?.email
          ? <a href={gmailHref(supplier.contact.email)} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} style={{ fontSize: 12, color: "#7B8CDE", display: "block" }}>{supplier.contact.email}</a>
          : <div style={{ fontSize: 12 }}><Editable value={null} onSave={v => updContact("email", v)} placeholder="Add email" /></div>
        }
        {supplier.contact?.order_email
          ? <div style={{ display: "flex", alignItems: "center", gap: 4 }}><span style={{ fontSize: 12, color: C.muted }}>Orders:</span><a href={gmailHref(supplier.contact.order_email)} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} style={{ fontSize: 12, color: "#7B8CDE" }}>{supplier.contact.order_email}</a></div>
          : <div style={{ fontSize: 12 }}><Editable value={null} onSave={v => updContact("order_email", v)} placeholder="Add order email" /></div>
        }
        {(supplier.contact?.phone || supplier.contact?.mobile) && (
          <div style={{ fontSize: 12, color: C.muted }}>{supplier.contact?.phone || supplier.contact?.mobile}</div>
        )}
      </div>

      {}
      <div onClick={e => e.stopPropagation()} style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
        {(supplier.lead_time_days || supplier.lead_time_weeks) && (
          <span style={{ fontSize: 12, background: C.border, color: C.muted, padding: "2px 6px", borderRadius: 3 }}>
            {supplier.lead_time_days ? supplier.lead_time_days + "d lead" : supplier.lead_time_weeks + "wk lead"}
          </span>
        )}
        {supplier.moq && <span style={{ fontSize: 12, background: C.border, color: C.muted, padding: "2px 6px", borderRadius: 3 }}>MOQ: {typeof supplier.moq === "string" ? supplier.moq.split(";")[0].slice(0, 20) : supplier.moq}</span>}
        {supplier.incoterms && <span style={{ fontSize: 12, background: C.border, color: C.muted, padding: "2px 6px", borderRadius: 3 }}>{supplier.incoterms.split(";")[0]}</span>}
      </div>

      {}
      {myDocs.length > 0 && (
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 8 }}>
          {myDocs.map(d => <DocBadge key={d.id} doc={d} />)}
        </div>
      )}

      {}
      {myActions.length > 0 && (
        <div onClick={e => e.stopPropagation()} style={{ borderTop: "1px solid " + C.border, paddingTop: 7, marginTop: 4 }}>
          {myActions.map(a => (
            <div key={a.id} style={{ display: "flex", alignItems: "flex-start", gap: 5, marginBottom: 3 }}>
              <button onClick={() => onActionDone(a.id)} title="Mark done" style={{ background: "none", border: "1px solid #4ECDC460", borderRadius: 2, color: "#4ECDC4", cursor: "pointer", fontSize: 12, padding: "0 3px", flexShrink: 0, lineHeight: "14px" }}>✓</button>
              <span style={{ fontSize: 12, color: "#FFB347", lineHeight: 1.3 }}>{a.action}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function LastContactEditor({ supplier, onUpdate }) {
  const C = window.__tenplus_C;
  const [adding, setAdding] = useState(false);
  const lc = supplier.last_contact;
  const today = new Date().toISOString().split("T")[0];
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [method, setMethod] = useState("email");
  const history = supplier.contact_history || [];

  const save = () => {
    const entry = { date, note, method };
    const newHistory = [entry, ...history].slice(0, 20);
    onUpdate(supplier.id, "_multi", { last_contact: entry, contact_history: newHistory });
    setAdding(false); setNote(""); setDate(today); setMethod("email");
  };

  return (
    <div>
      {lc && !adding && (
        <div style={{ marginBottom: 8 }}>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: { email: "#7B8CDE", call: "#4ECDC4", meeting: "#C77DFF", other: C.muted }[lc.method] || C.muted, background: ({ email: "#7B8CDE", call: "#4ECDC4", meeting: "#C77DFF", other: C.muted }[lc.method] || C.muted) + "20", padding: "1px 5px", borderRadius: 2 }}>{(lc.method || "note").toUpperCase()}</span>
            <span style={{ fontSize: 13, color: C.text }}>{lc.date}</span>
          </div>
          {lc.note && <div style={{ fontSize: 12, color: C.muted, marginTop: 3, lineHeight: 1.4 }}>{lc.note}</div>}
        </div>
      )}
      {!adding && <button onClick={() => setAdding(true)} style={{ fontSize: 12, color: C.accent, background: "none", border: "1px solid " + C.accent + "44", padding: "3px 8px", borderRadius: 3, cursor: "pointer" }}>+ Log Contact</button>}
      {adding && (
        <div style={{ background: C.inputBg, border: "1px solid " + C.borderLight, borderRadius: 4, padding: 8, marginTop: 4 }}
          onBlur={(e) => onFocusLeave(e, () => { if (note.trim()) save(); else setAdding(false); })}>
          <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
            {["email", "call", "meeting", "other"].map(m => (
              <button key={m} onClick={() => setMethod(m)} style={{ fontSize: 12, fontWeight: 600, padding: "2px 8px", borderRadius: 3, border: "none", cursor: "pointer", background: method === m ? C.accent : C.card, color: method === m ? C.bg : C.muted, textTransform: "capitalize" }}>{m}</button>
            ))}
          </div>
          <input type="date" value={date} onChange={e => setDate(e.target.value)} style={{ background: C.bg, border: "1px solid " + C.borderLight, borderRadius: 3, color: C.text, fontSize: 13, padding: "3px 6px", marginBottom: 6, width: "100%", boxSizing: "border-box" }} />
          <textarea value={note} onChange={e => setNote(e.target.value)} placeholder="What happened?" rows={2} style={{ background: C.bg, border: "1px solid " + C.borderLight, borderRadius: 3, color: C.text, fontSize: 13, padding: "4px 6px", width: "100%", boxSizing: "border-box", resize: "vertical", fontFamily: "inherit" }} />
          <div style={{ display: "flex", gap: 6, marginTop: 6, alignItems: "center" }}>
            <MoreInfo inline style={{ fontSize: 12, color: C.muted, flex: 1 }}>{note.trim() ? "Saved when you click away" : "Add a note — saved when you click away"}</MoreInfo>
            <button onMouseDown={(e) => e.preventDefault()} onClick={() => { setNote(""); setAdding(false); }} title="Discard" style={{ fontSize: 12, color: C.muted, background: "none", border: "1px solid " + C.borderLight, borderRadius: 3, padding: "3px 10px", cursor: "pointer" }}>Discard</button>
          </div>
        </div>
      )}
      {history.length > 1 && !adding && (
        <div style={{ marginTop: 8, borderTop: "1px solid " + C.border, paddingTop: 6 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 4 }}>HISTORY</div>
          {history.slice(1, 6).map((h, i) => (
            <div key={i} style={{ fontSize: 12, color: C.muted, marginBottom: 3 }}>
              <span style={{ fontWeight: 600 }}>{h.date}</span> · {(h.method || "note").toUpperCase()} — {h.note?.slice(0, 50) || "No note"}{(h.note?.length || 0) > 50 ? "…" : ""}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RetireDialog({ C, supplier, retire, setRetire, onConfirm }) {
  const close = () => !retire.busy && setRetire(null);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const plan = retire.plan;
  const blocked = !!plan?.blockers?.length;
  const lines = retire.done || (plan ? planLines(plan) : []);
  return createPortal(
    <div onClick={close} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.5)", zIndex: 3000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 10, padding: 20, width: "min(520px, 100%)", maxHeight: "85vh", overflowY: "auto", boxShadow: C.shadow }}>
        <div style={{ display: "flex", alignItems: "center", marginBottom: 12 }}>
          <span style={{ fontSize: 17, fontWeight: 700, color: C.text, flex: 1 }}>{retire.done ? `${supplier.name} retired` : `Retire ${supplier.name}?`}</span>
          <button onClick={close} aria-label="Close" style={{ background: "none", border: "none", color: C.muted, fontSize: 18, cursor: "pointer" }}>✕</button>
        </div>
        {!plan && !retire.error && <div style={{ fontSize: 14, color: C.muted }}>Checking what's open with them…</div>}
        {lines.map((l, i) => <div key={i} style={{ fontSize: 14, color: blocked && i === 0 ? "#E5484D" : C.text, lineHeight: 1.5, paddingLeft: l.startsWith("  ") ? 12 : 0 }}>{l.trim()}</div>)}
        {retire.error && <div style={{ fontSize: 14, color: "#E5484D", marginTop: 8 }}>{retire.error}</div>}
        {plan && !blocked && !retire.done && (
          <>
            <input value={retire.reason} onChange={(e) => setRetire((r) => ({ ...r, reason: e.target.value }))} placeholder="Why (e.g. citric acid now from Quartz house stock)"
              style={{ width: "100%", boxSizing: "border-box", marginTop: 14, background: C.inputBg, border: "1px solid " + C.borderLight, borderRadius: 4, color: C.text, fontSize: 14, padding: "7px 9px", outline: "none" }} />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
              <button onClick={onConfirm} disabled={retire.busy}
                style={{ background: "#8B7A6E", color: "#fff", border: "none", borderRadius: 4, fontSize: 14, fontWeight: 600, padding: "7px 16px", cursor: "pointer", opacity: retire.busy ? 0.6 : 1 }}>
                {retire.busy ? "Retiring…" : `Retire ${supplier.name}`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

function DetailPanel({ supplier, docs, flags, actions, vendorTypes, onAddVendorType, onUpdate, onDocUpdate, onDocAdd, onDocDelete, onActionDone, onActionAdd, onDelete, onClose, supabase, currentUser, ganttTasks = [], onCreateGanttTask, onAddSubtask, onSetTaskStatus, onDismissFlag }) {
  const C = window.__tenplus_C;
  const [addingDoc, setAddingDoc] = useState(false);
  const freshDoc = () => ({ id: "doc_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
    type: "credit_application", title: "", file: "", url: "", storage_path: "", status: "not_started", notes: "" });
  const [newDoc, setNewDoc] = useState(freshDoc);
  const [mirrorNote, setMirrorNote] = useState("");
  const [addingAction, setAddingAction] = useState(false);
  const [newAction, setNewAction] = useState("");
  const [taskMode, setTaskMode] = useState("backlog");
  const [taskOwner, setTaskOwner] = useState("dylan");
  const [parentTaskId, setParentTaskId] = useState("");
  const [docTab, setDocTab] = useState("docs");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [retire, setRetire] = useState(null);
  const [confirmDocDelete, setConfirmDocDelete] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const fileInputRef = useRef(null);

  const [vendorReceipts, setVendorReceipts] = useState([]);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const receiptInputRef = useRef(null);

  const [vendorComms, setVendorComms] = useState([]);
  const [linkedTasks, setLinkedTasks] = useState([]);
  const coaRows = useVendorCoa(supabase, supplier?.id);

  const loadVendorReceipts = async () => {
    if (!supabase || !supplier?.name) return;
    const { data } = await supabase
      .from("receipts")
      .select("id, type, vendor, date, due_date, invoice_number, amount, currency, status, image_url, image_path")
      .ilike("vendor", `%${supplier.name.split(/\s+/)[0]}%`)
      .order("date", { ascending: false })
      .limit(50);
    setVendorReceipts(data || []);
  };

  useEffect(() => { loadVendorReceipts(); /* eslint-disable-next-line */ }, [supplier?.id, supabase]);

  const loadVendorComms = async () => {
    if (!supabase || !supplier?.name) return;
    const domain = (supplier.contact?.email || supplier.contact?.order_email || "").split("@")[1]?.toLowerCase() || null;
    const firstWord = supplier.name.split(/\s+/)[0];
    const ors = [];
    if (domain) ors.push(`from_domain.eq.${domain}`);
    ors.push(`vendor_name.ilike.%${firstWord}%`);
    const { data } = await supabase
      .from("vendor_communications")
      .select("id, subject, snippet, from_address, sent_at, gmail_thread_id, direction")
      .or(ors.join(","))
      .order("sent_at", { ascending: false })
      .limit(25);
    setVendorComms(data || []);
  };
  useEffect(() => { loadVendorComms(); /* eslint-disable-next-line */ }, [supplier?.id, supabase]);

  const loadLinkedTasks = async () => {
    if (!supabase || !supplier?.name) return;
    try {
      const { data } = await supabase.from("tenplus").select("tasks").eq("id", 2).single();
      if (!data?.tasks) return setLinkedTasks([]);
      const raw = typeof data.tasks === "string" ? JSON.parse(data.tasks) : data.tasks;
      const allTasks = Array.isArray(raw) ? raw : (raw.tasks || []);
      const fullName = supplier.name.trim().toLowerCase();
      const aka = (supplier.also_known_as || "").trim().toLowerCase();
      const matches = allTasks.filter((t) => {
        if (t.vendor && t.vendor.trim().toLowerCase() === fullName) return true;
        const blob = ((t.name || "") + " " + (t.n || "")).toLowerCase();
        return blob.includes(fullName) || (aka.length >= 3 && blob.includes(aka));
      });
      setLinkedTasks(matches);
    } catch { setLinkedTasks([]); }
  };
  useEffect(() => { loadLinkedTasks(); /* eslint-disable-next-line */ }, [supplier?.id, supplier?.name, supabase]);

  const deleteVendorReceipt = async (rec) => {
    if (!confirm(`Delete this attached document?\n\n${rec.type?.toUpperCase() || "DOC"} · ${rec.vendor || "Unknown"}${rec.invoice_number ? ` · #${rec.invoice_number}` : ""}${rec.amount ? ` · $${rec.amount}` : ""}\n\nThis removes the file from TenPlus but does not touch the original email or any bank transaction.`)) return;
    if (rec.image_path) {
      await supabase.storage.from("receipts").remove([rec.image_path]).catch(() => {});
    }
    await supabase.from("receipts").delete().eq("id", rec.id);
    setVendorReceipts((p) => p.filter((x) => x.id !== rec.id));
  };

  const onReceiptFilePicked = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingReceipt(true);
    try {
      const ocr = await parseReceipt(file).catch(() => ({}));
      const docDate = ocr.date || new Date().toISOString().slice(0, 10);
      const month = ((new Date(docDate).getFullYear() - 2026) * 12) + (new Date(docDate).getMonth() + 1);
      const isInvoice = ocr.document_type === "invoice" || ocr.document_type === "quote";

      const year  = new Date(docDate).getFullYear();
      const mm    = String(new Date(docDate).getMonth() + 1).padStart(2, "0");
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const storagePath = `${year}/${mm}/${Date.now()}_${safeName}`;
      const { error: upErr } = await supabase.storage.from("receipts").upload(storagePath, file, { contentType: file.type, upsert: false });
      if (upErr) throw upErr;
      const { data: { publicUrl } } = supabase.storage.from("receipts").getPublicUrl(storagePath);

      const { error } = await supabase.from("receipts").insert({
        type: ["receipt", "invoice", "contract", "quote", "other"].includes(ocr.document_type) ? ocr.document_type : "receipt",
        vendor: ocr.vendor || supplier.name,
        date: docDate,
        due_date: isInvoice ? (ocr.due_date || null) : null,
        invoice_number: isInvoice ? (ocr.invoice_number || null) : null,
        amount: typeof ocr.amount === "number" ? ocr.amount : parseFloat(ocr.amount) || 0,
        currency: (ocr.currency || "USD").toUpperCase(),
        amount_usd: ocr.amount_usd ?? (ocr.currency === "USD" ? (typeof ocr.amount === "number" ? ocr.amount : parseFloat(ocr.amount) || 0) : null),
        exchange_rate: ocr.exchange_rate ?? (ocr.currency === "USD" ? 1 : null),
        category: ocr.category_suggestion || null,
        bucket: ocr.category_suggestion || null,
        image_path: storagePath,
        image_url: publicUrl,
        confidence: ocr.confidence || null,
        month,
        status: isInvoice ? "pending" : "unmatched",
        scanned_from: "supplier_crm",
      });
      if (error) throw error;
      loadVendorReceipts();
    } catch (err) {
      alert("Could not save: " + (err.message || err));
    } finally {
      setUploadingReceipt(false);
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) { setUploadError("File too large (max 15 MB)"); e.target.value = ""; return; }
    setUploading(true); setUploadError("");

    setMirrorNote("");
    try {
      const path = await uploadVendorDoc(supabase, { file, supplierId: supplier.id, docId: newDoc.id });
      setNewDoc(p => ({ ...p, file: file.name, storage_path: path, url: "", title: p.title || file.name.replace(/\.[^.]+$/, "") }));

      if (supplier.drive_folder_id) {
        try {
          const driveId = await mirrorToDrive({ blob: file, filename: file.name, mime: file.type, driveFolderId: supplier.drive_folder_id });
          if (driveId) setNewDoc(p => ({ ...p, drive_file_id: driveId }));
        } catch (err) {
          setMirrorNote("Uploaded, but the Drive copy failed — " + (err.message || err));
        }
      } else {
        setMirrorNote("Uploaded. No Drive folder for this vendor yet — run Sync Vendor Folders, then Mirror to Drive.");
      }
    } catch (err) {
      setUploadError("Upload failed — " + (err.message || err));
    }
    setUploading(false);
    e.target.value = "";
  };

  const myDocs = docs.filter(d => d.supplier_id === supplier.id);
  const dismissed = supplier.dismissed_flags || [];
  const myFlags = [...flags.filter(f => f.supplier_id === supplier.id), ...derivedFlags(supplier)].filter(f => !dismissed.includes(f.flag));
  const myActions = actions.filter(a => a.supplier_id === supplier.id);

  const upd = (field, val) => onUpdate(supplier.id, field, val);
  const who = currentUser ? currentUser[0].toUpperCase() + currentUser.slice(1) : "OS";
  const chooseSourcing = async (k) => {
    const was = sourcingOf(supplier);
    if (k === was) return;
    if (k === "ruled_out") {
      setRetire({ plan: null, reason: supplier.sourcing_note || "", busy: true });
      try { const plan = await previewRetireVendor(supabase, supplier.id); setRetire((r) => r && { ...r, plan, busy: false }); }
      catch (e) { setRetire((r) => r && { ...r, busy: false, error: String(e?.message || e) }); }
      return;
    }
    upd("_multi", { sourcing: k, inactive: false, ...(was === "ruled_out" ? { notes: withCardNote(supplier.notes, `Reactivated ${new Date().toISOString().slice(0, 10)} as ${k} (${who})`) } : {}) });
    if (was === "ruled_out") {
      reactivateVendor(supabase, supplier.id, { as: k, by: who, via: "os", skipCard: true }).catch((e) => console.error("reactivate", e));
    }
  };
  const confirmRetire = async () => {
    const reason = (retire?.reason || "").trim();
    setRetire((r) => ({ ...r, busy: true, error: null }));
    try {
      const out = await retireVendor(supabase, supplier.id, { reason, by: who, via: "os", skipCard: true });
      if (out.blocked) { setRetire((r) => ({ ...r, plan: out.plan, busy: false })); return; }
      upd("_multi", { sourcing: "ruled_out", inactive: true, ...(reason ? { sourcing_note: reason } : {}),
        notes: withCardNote(supplier.notes, `Retired ${new Date().toISOString().slice(0, 10)} — ${reason || "ruled out"} (${who})`) });
      setRetire((r) => ({ ...r, busy: false, done: out.lines }));
    } catch (e) { setRetire((r) => ({ ...r, busy: false, error: String(e?.message || e) })); }
  };
  const updContact = (field, val) => onUpdate(supplier.id, "contact", { ...supplier.contact, [field]: val });

  const inp = (val, onChange, ph) => (
    <input value={val} onChange={e => onChange(e.target.value)} placeholder={ph}
      style={{ background: C.inputBg, border: "1px solid " + C.borderLight, borderRadius: 3, color: C.text, fontSize: 13, fontFamily: "inherit", padding: "4px 7px", width: "100%", outline: "none", boxSizing: "border-box" }} />
  );

  return (
    <div style={{ position: "fixed", right: 0, top: 0, bottom: 0, width: 480, background: C.modalBg, borderLeft: "2px solid " + C.accent, zIndex: 50, overflowY: "auto", padding: 20, boxShadow: "-8px 0 32px rgba(0,0,0,0.5)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16, gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: C.text }}>
            <Editable value={supplier.name} onSave={v => upd("name", v || supplier.name)} placeholder="Vendor name" />
          </div>
          <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>
            aka <Editable value={supplier.also_known_as} onSave={v => upd("also_known_as", v)} placeholder="Add alternate name" />
          </div>
        </div>
        <button onClick={onClose} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 18, flexShrink: 0 }}>×</button>
      </div>

      {}
      {supplier.supply_alert && (
        <div style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13, color: C.accent, background: C.accent + "12", border: "1px solid " + C.accent + "30", borderRadius: 4, padding: "6px 10px", marginBottom: 12 }}>
          <span style={{ flex: 1 }}>⚠ {supplier.supply_alert}</span>
          <button onClick={() => upd("supply_alert", "")} title="Dismiss this alert (removes it from the vendor record)"
            style={{ background: "none", border: "none", color: C.accent, cursor: "pointer", fontSize: 14.5, padding: 0, lineHeight: 1, flexShrink: 0 }}>✕</button>
        </div>
      )}
      {myFlags.map((f, i) => (
        <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13, color: "#FFB347", background: "#FFB34712", border: "1px solid #FFB34730", borderRadius: 4, padding: "6px 10px", marginBottom: 8 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700 }}>⚑ {f.flag}</div>
            <div style={{ marginTop: 3, lineHeight: 1.4 }}>{f.detail}</div>
          </div>
          <button onClick={() => { if (f.derived) upd("dismissed_flags", [...dismissed, f.flag]); else if (typeof onDismissFlag === "function") onDismissFlag(f); }}
            title="Dismiss this flag"
            style={{ background: "none", border: "none", color: "#FFB347", cursor: "pointer", fontSize: 14.5, padding: 0, lineHeight: 1, flexShrink: 0 }}>✕</button>
        </div>
      ))}

      {}
      <Section label="Contact">
        <Row label="Name"><Editable value={supplier.contact?.name} onSave={v => updContact("name", v)} placeholder="Add name" /></Row>
        <Row label="Email">
          {supplier.contact?.email
            ? <span><Editable value={supplier.contact.email} onSave={v => updContact("email", v)} /> <a href={gmailHref(supplier.contact.email)} target="_blank" rel="noreferrer" title="Compose new email in Gmail" style={{ color: "#7B8CDE", fontSize: 12 }}>↗</a></span>
            : <Editable value={null} onSave={v => updContact("email", v)} placeholder="Add email" />}
        </Row>
        <Row label="Order Email">
          {supplier.contact?.order_email
            ? <span><Editable value={supplier.contact.order_email} onSave={v => updContact("order_email", v)} /> <a href={gmailHref(supplier.contact.order_email)} target="_blank" rel="noreferrer" title="Compose new email in Gmail" style={{ color: "#7B8CDE", fontSize: 12 }}>↗</a></span>
            : <Editable value={null} onSave={v => updContact("order_email", v)} placeholder="Add order email" />}
        </Row>
        <Row label="Phone"><Editable value={supplier.contact?.phone || supplier.contact?.mobile} onSave={v => updContact("phone", v)} placeholder="Add phone" /></Row>
        {supplier.contact?.title && <Row label="Title"><span style={{ color: window.__tenplus_C.muted }}>{supplier.contact.title}</span></Row>}
      </Section>

      {}
      <Section label="Terms & Logistics">
        <Row label="Type">
          {(() => { const currentKey = supplier.type || VENDOR_TYPE_MAP[supplier.id] || "ingredient"; const current = vendorTypes.find(t => t.key === currentKey); return (
            <select value={currentKey} onChange={e => { if (e.target.value === "__new__") { const label = prompt("New vendor type name (e.g. 3PL, Marketing, Legal):"); if (!label) return; const key = label.toLowerCase().replace(/[^a-z0-9]/g,"_").replace(/_+/g,"_").replace(/^_|_$/g,""); if (!key || vendorTypes.some(t => t.key === key)) return; const colors = ["#FF6B6B","#FFB347","#4ECDC4","#7B8CDE","#C77DFF","#8B7A3E","#2F8F4E","#D7262B"]; const color = colors[vendorTypes.length % colors.length]; onAddVendorType({ key, label, color }); upd("type", key); return; } upd("type", e.target.value); }}
              style={{ background: C.inputBg, border: "1px solid " + C.borderLight, color: current?.color || C.text, borderRadius: 3, fontSize: 13, padding: "3px 6px", fontWeight: 600 }}>
              {vendorTypes.map(t => <option key={t.key} value={t.key} style={{ color: C.text }}>{t.label}</option>)}
              <option value="__new__" style={{ color: C.muted }}>+ New type...</option>
            </select>
          ); })()}
        </Row>
        <Row label="Payment"><Editable value={supplier.payment_terms} onSave={v => upd("payment_terms", v)} placeholder="Add payment terms" multiline /></Row>
        <Row label="Lead Time"><Editable value={supplier.lead_time_note || (supplier.lead_time_days ? supplier.lead_time_days + " days" : supplier.lead_time_weeks ? supplier.lead_time_weeks + " weeks" : null)} onSave={v => {const m=v&&v.match(/(\d+(?:\.\d+)?)\s*(d|day|days|w|wk|wks|week|weeks|mo|mos|month|months)/i);let patch={lead_time_note:v,lead_time_days:null,lead_time_weeks:null};if(m){const n=parseFloat(m[1]),u=m[2].toLowerCase();if(u.startsWith("d"))patch.lead_time_days=Math.round(n);else if(u.startsWith("w"))patch.lead_time_weeks=n;else if(u.startsWith("mo"))patch.lead_time_days=Math.round(n*30);}onUpdate(supplier.id,"_multi",patch);}} placeholder="e.g. 11 weeks, 77 days" /></Row>
        <Row label="MOQ"><Editable value={typeof supplier.moq === "string" ? supplier.moq : supplier.moq ? String(supplier.moq) : null} onSave={v => upd("moq", v)} placeholder="Add MOQ" /></Row>
        <Row label="Incoterms"><Editable value={supplier.incoterms} onSave={v => upd("incoterms", v)} placeholder="Add incoterms" /></Row>
        <Row label="Shelf Life"><Editable value={supplier.shelf_life} onSave={v => upd("shelf_life", v)} placeholder="Add shelf life" /></Row>
        {supplier.address && <Row label="Address"><span style={{ color: C.muted, fontSize: 12 }}>{supplier.address || supplier.address_billing}</span></Row>}
      </Section>

      {}
      <Section label="Certifications & Tags">
        <TagEditor tags={supplier.tags} onChange={(next) => upd("tags", next)} />
      </Section>

      {}
      <Section label="Last Contact">
        <LastContactEditor supplier={supplier} onUpdate={onUpdate} />
      </Section>

      {}
      <Section label="Notes">
        <Editable value={supplier.notes} onSave={v => upd("notes", v)} placeholder="Add notes…" multiline style={{ fontSize: 13, color: C.muted, lineHeight: 1.5, display: "block", width: "100%" }} />
      </Section>

      {}
      <Section label={
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <span>Receipts &amp; Invoices</span>
          <div>
            <input ref={receiptInputRef} type="file" accept="image/*,application/pdf" onChange={onReceiptFilePicked} style={{ display: "none" }} />
            <button
              onClick={() => receiptInputRef.current?.click()}
              disabled={uploadingReceipt}
              style={{ background: "none", border: "1px solid " + C.borderLight, color: C.muted, borderRadius: 3, fontSize: 12, padding: "1px 7px", cursor: "pointer", opacity: uploadingReceipt ? 0.6 : 1 }}>
              {uploadingReceipt ? "Uploading…" : "+ Add Document"}
            </button>
          </div>
        </div>
      }>
        {vendorReceipts.length === 0 ? (
          <div style={{ fontSize: 13, color: C.muted, fontStyle: "italic" }}>
            No invoices or receipts found for "{supplier.name}". Capture one with the /scan PWA, or upload directly above.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {vendorReceipts.map((r) => <VendorReceiptRow key={r.id} r={r} C={C} onDelete={deleteVendorReceipt} />)}
          </div>
        )}
      </Section>

      {}
      <Section label={
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span>Communications</span>
          <span style={{ fontSize: 12, color: C.muted }}>{vendorComms.length ? vendorComms.length + " threads" : ""}</span>
        </div>
      }>
        {vendorComms.length === 0 ? (
          <div style={{ fontSize: 13, color: C.muted, fontStyle: "italic" }}>
            No logged email threads. Non-invoice emails from this vendor's domain show up here after the next inbox scan.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {vendorComms.map((c) => {
              const when = c.sent_at ? new Date(c.sent_at) : null;
              const dateStr = when ? when.toISOString().slice(0, 10) : "—";
              const href = c.gmail_thread_id ? `https://mail.google.com/mail/u/0/#all/${c.gmail_thread_id}` : null;
              return (
                <div key={c.id} style={{ display: "flex", alignItems: "flex-start", gap: 6, padding: "5px 7px", background: C.inputBg, borderRadius: 3, fontSize: 13 }}>
                  <span style={{ fontSize: 12, color: c.direction === "outbound" ? "#7B8CDE" : "#4ECDC4", flexShrink: 0, marginTop: 1 }}>{c.direction === "outbound" ? "→" : "←"}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                      <span style={{ color: C.text, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {href ? <a href={href} target="_blank" rel="noreferrer" style={{ color: C.text, textDecoration: "none" }}>{c.subject || "(no subject)"}</a> : (c.subject || "(no subject)")}
                      </span>
                      <span style={{ fontSize: 12, color: C.muted, flexShrink: 0 }}>{dateStr}</span>
                    </div>
                    {c.snippet && <div style={{ fontSize: 12, color: C.muted, marginTop: 2, lineHeight: 1.4, overflow: "hidden", textOverflow: "ellipsis", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>{c.snippet}</div>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Section>

      {}
      <Section label={
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span>Products</span>
          <button onClick={() => onUpdate(supplier.id, "products", [...(supplier.products || []), { code: "", description: "", pricing: "TBD", moq: "", shelf_life: "", notes: "" }])}
            style={{ background: "none", border: "1px solid " + C.borderLight, color: C.muted, borderRadius: 3, fontSize: 12, padding: "1px 7px", cursor: "pointer" }}>+ Add</button>
        </div>
      }>
        {(!supplier.products || supplier.products.length === 0) && <div style={{ fontSize: 13, color: C.muted }}>No products on file</div>}
        {(supplier.products || []).map((p, i) => {
          const updProd = (field, val) => {
            const next = (supplier.products || []).map((x, j) => j === i ? { ...x, [field]: val } : x);
            onUpdate(supplier.id, "products", next);
          };
          const delProd = () => onUpdate(supplier.id, "products", (supplier.products || []).filter((_, j) => j !== i));
          const priceDisplay = p.pricing && !Array.isArray(p.pricing) ? p.pricing
            : p.price_per_lb ? "$" + p.price_per_lb + "/lb"
            : p.current_price_per_kg ? "$" + p.current_price_per_kg + "/kg"
            : p.pricing_tiers ? "Tiered (see notes)"
            : Array.isArray(p.pricing) ? "Tiered (see notes)"
            : "TBD";
          const shelfDisplay = p.shelf_life || (p.shelf_life_months ? p.shelf_life_months + " months" : "");
          return (
            <div key={i} style={{ marginBottom: 10, paddingBottom: 10, borderBottom: "1px solid " + C.border }}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 6, marginBottom: 4 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", gap: 6, alignItems: "baseline", flexWrap: "wrap" }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: C.accent }}>
                      <Editable value={p.code} onSave={v => updProd("code", v)} placeholder="Code" />
                    </span>
                    <span style={{ fontSize: 13, color: C.text }}>
                      <Editable value={p.description} onSave={v => updProd("description", v)} placeholder="Description" />
                    </span>
                  </div>
                </div>
                <button onClick={delProd} title="Remove product" style={{ fontSize: 13, color: C.muted, background: "none", border: "none", cursor: "pointer", padding: "0 2px", opacity: 0.4, flexShrink: 0 }}>✕</button>
              </div>
              <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
                {supplier.type === "packaging" && (
                  <>
                    <div style={{ fontSize: 12, color: C.muted }} title="This per-each price drives the BOM / unit economics / run cost. It's the single source of truth for packaging cost.">$/each <span style={{ fontSize: 12, color: "#4ECDC4" }}>▸ BOM</span>: <span style={{ color: "#4ECDC4", fontWeight: 700 }}>$<Editable value={p.unit_price != null && p.unit_price !== "" ? String(p.unit_price) : ""} onSave={v => updProd("unit_price", v === "" ? null : parseFloat(String(v).replace(/[^0-9.]/g, "")))} placeholder="0.00" /></span></div>
                    <div style={{ fontSize: 12, color: C.muted }}>MOQ each: <span style={{ color: C.text }}><Editable value={p.moq_each != null && p.moq_each !== "" ? String(p.moq_each) : ""} onSave={v => updProd("moq_each", v === "" ? null : parseInt(String(v).replace(/[^0-9]/g, "")))} placeholder="—" /></span></div>
                  </>
                )}
                <div style={{ fontSize: 12, color: C.muted }}>{supplier.type === "packaging" ? "Pricing note" : "Price"}: <span style={{ color: C.text }}><Editable value={priceDisplay !== "Tiered (see notes)" ? priceDisplay : p.pricing_note || ""} onSave={v => updProd("pricing", v)} placeholder="TBD" /></span></div>
                <div style={{ fontSize: 12, color: C.muted }}>MOQ: <span style={{ color: C.text }}><Editable value={p.moq ? String(p.moq) : ""} onSave={v => updProd("moq", v)} placeholder="—" /></span></div>
                <div style={{ fontSize: 12, color: C.muted }}>Shelf life: <span style={{ color: C.text }}><Editable value={shelfDisplay} onSave={v => updProd("shelf_life", v)} placeholder="—" /></span></div>
              </div>
              {(p.pricing_tiers || Array.isArray(p.pricing)) && (
                <div style={{ fontSize: 12, color: C.muted, marginTop: 3 }}>
                  {p.pricing_tiers && p.pricing_tiers.map((t, j) => <span key={j} style={{ marginRight: 8 }}>
                    {t.min_lbs != null ? (t.max_lbs ? t.min_lbs+"–"+t.max_lbs+" lbs" : t.min_lbs+"+ lbs") : t.qty_kg != null ? t.qty_kg+" kg" : ""}
                    {" → "}
                    <span style={{ color: "#4ECDC4" }}>{t.price_per_lb != null ? "$"+t.price_per_lb+"/lb" : t.price_per_kg != null ? "$"+t.price_per_kg+"/kg" : ""}</span>
                  </span>)}
                  {Array.isArray(p.pricing) && p.pricing.map((t, j) => <span key={j} style={{ marginRight: 8 }}>
                    {t.format} → <span style={{ color: "#4ECDC4" }}>{t.price_per_lb != null ? "$"+t.price_per_lb+"/lb" : ""}</span>
                  </span>)}
                </div>
              )}
              {p.notes && <div style={{ fontSize: 12, color: C.muted, marginTop: 3 }}><Editable value={p.notes} onSave={v => updProd("notes", v)} placeholder="Notes" multiline /></div>}
            </div>
          );
        })}
      </Section>

      {}
      {coaRows && coaRows.length > 0 && (
        <Section label={
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>Certificates of analysis</span>
            <span style={{ fontSize: 12, color: C.muted }}>{coaRows.length} on file</span>
          </div>
        }>
          <VendorCoa rows={coaRows} C={C} />
        </Section>
      )}

      {}
      <Section label={
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span>Documents</span>
          <button onClick={() => setAddingDoc(p => !p)} style={{ background: "none", border: "1px solid " + C.borderLight, color: C.muted, borderRadius: 3, fontSize: 12, padding: "1px 7px", cursor: "pointer" }}>+ Add</button>
        </div>
      }>
        {addingDoc && (
          <div style={{ background: C.card, border: "1px solid " + C.borderLight, borderRadius: 4, padding: 10, marginBottom: 10 }}
            onBlur={(e) => onFocusLeave(e, () => { if (uploading) return; if (newDoc.title) { onDocAdd(supplier.id, newDoc); setAddingDoc(false); setNewDoc(freshDoc()); } })}>
            <div style={{ display: "grid", gap: 6 }}>
              <select value={newDoc.type} onChange={e => setNewDoc(p => ({ ...p, type: e.target.value }))} style={{ background: C.inputBg, border: "1px solid " + C.borderLight, color: C.text, borderRadius: 3, fontSize: 13, padding: "4px 6px" }}>
                {DOC_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
              {inp(newDoc.title, v => setNewDoc(p => ({ ...p, title: v })), "Title")}
              {}
              <div>
                <input ref={fileInputRef} type="file" onChange={handleFileUpload} style={{ display: "none" }} />
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <button type="button" onClick={() => fileInputRef.current?.click()} disabled={uploading}
                    style={{ fontSize: 12, fontWeight: 600, padding: "5px 10px", background: C.card, border: "1px solid " + C.borderLight, borderRadius: 3, color: C.muted, cursor: "pointer", flexShrink: 0 }}>
                    {uploading ? "Uploading…" : "📎 Choose File"}
                  </button>
                  {newDoc.file
                    ? <span style={{ fontSize: 12, color: "#4ECDC4", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>✓ {newDoc.file}</span>
                    : <span style={{ fontSize: 12, color: C.muted }}>or</span>
                  }
                  {!newDoc.file && inp(newDoc.url, v => setNewDoc(p => ({ ...p, url: v })), "Paste URL")}
                </div>
                {uploadError && <div style={{ fontSize: 12, color: "#FF6B6B", marginTop: 3 }}>{uploadError}</div>}
                {mirrorNote && <div style={{ fontSize: 12, color: "#FFB347", marginTop: 3, lineHeight: 1.4 }}>{mirrorNote}</div>}
              </div>
              <select value={newDoc.status} onChange={e => setNewDoc(p => ({ ...p, status: e.target.value }))} style={{ background: C.inputBg, border: "1px solid " + C.borderLight, color: C.text, borderRadius: 3, fontSize: 13, padding: "4px 6px" }}>
                {Object.entries(DOC_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
              {inp(newDoc.notes, v => setNewDoc(p => ({ ...p, notes: v })), "Notes (optional)")}
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <MoreInfo inline style={{ fontSize: 12, color: C.muted, flex: 1 }}>{newDoc.title ? "Saved when you click away" : "Give it a title — saved when you click away"}</MoreInfo>
                <button onMouseDown={(e) => e.preventDefault()} onClick={() => { setAddingDoc(false); setNewDoc(freshDoc()); }} title="Discard" style={{ background: "none", border: "1px solid " + C.borderLight, color: C.muted, borderRadius: 3, fontSize: 13, padding: "4px 10px", cursor: "pointer" }}>Discard</button>
              </div>
            </div>
          </div>
        )}
        {myDocs.length === 0 && !addingDoc && <div style={{ fontSize: 13, color: C.muted }}>No documents on file</div>}
        {myDocs.map(doc => {
          const ds = DOC_STATUS[doc.status] || DOC_STATUS.not_started;
          const armedDelete = confirmDocDelete === doc.id;
          return (
            <div key={doc.id} style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 8, paddingBottom: 8, borderBottom: "1px solid " + C.border }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{doc.title}</div>
                {doc.notes && <div style={{ fontSize: 12, color: C.muted, marginTop: 2, lineHeight: 1.4 }}>{doc.notes}</div>}
                {(doc.storage_path || doc.url) && (
                  <a href="#" onClick={async e => {
                      e.preventDefault(); e.stopPropagation();
                      try { await openVendorDoc(supabase, doc); }
                      catch (err) { alert("Could not open this file: " + (err.message || err)); }
                    }}
                    style={{ fontSize: 12, color: "#7B8CDE", cursor: "pointer" }}>
                    {doc.storage_path ? `Open ${doc.file || "file"} ↗` : doc.url?.startsWith("data:") ? `Open ${doc.file || "file"} ↗` : "Open link ↗"}
                  </a>
                )}
                {doc.drive_file_id && (
                  <a href={`https://drive.google.com/file/d/${doc.drive_file_id}/view`} target="_blank" rel="noreferrer"
                     onClick={e => e.stopPropagation()} title="The archived copy in this vendor's Drive folder"
                     style={{ fontSize: 12, color: C.muted, marginLeft: 8 }}>Drive ↗</a>
                )}
                {doc.file && !doc.storage_path && !doc.url && <div style={{ fontSize: 12, color: C.muted }}>{doc.file}</div>}
                {doc.valid_until && <div style={{ fontSize: 12, color: "#FFB347" }}>Expires: {doc.valid_until}</div>}
              </div>
              <select
                value={doc.status}
                onChange={e => onDocUpdate(doc.id, "status", e.target.value)}
                onClick={e => e.stopPropagation()}
                style={{ background: ds.color + "20", border: "1px solid " + ds.color + "60", color: ds.color, borderRadius: 3, fontSize: 12, fontWeight: 700, padding: "2px 4px", cursor: "pointer", flexShrink: 0 }}
              >
                {Object.entries(DOC_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
              {armedDelete
                ? <button onClick={() => { onDocDelete(doc.id); setConfirmDocDelete(null); }} style={{ fontSize: 12, fontWeight: 700, color: "#fff", background: "#FF6B6B", border: "none", borderRadius: 3, padding: "2px 6px", cursor: "pointer", flexShrink: 0 }}>Delete?</button>
                : <button onClick={() => setConfirmDocDelete(doc.id)} title="Delete document" style={{ fontSize: 13, color: C.muted, background: "none", border: "none", cursor: "pointer", padding: "0 2px", flexShrink: 0, lineHeight: 1, opacity: 0.5 }}>✕</button>
              }
            </div>
          );
        })}
      </Section>

      {}
      <Section label={
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span>Tasks{linkedTasks.length ? ` (${linkedTasks.length})` : ""}</span>
          <button onClick={() => setAddingAction(p => !p)} style={{ background: "none", border: "1px solid " + C.borderLight, color: C.muted, borderRadius: 3, fontSize: 12, padding: "1px 7px", cursor: "pointer" }}>{addingAction ? "Cancel" : "+ Task"}</button>
        </div>
      }>
        {linkedTasks.length === 0 ? (
          !addingAction && (
            <div style={{ fontSize: 13, color: C.muted, fontStyle: "italic", marginBottom: myActions.length ? 8 : 0 }}>
              No tasks for "{supplier.name}" yet. Hit + Task — it becomes a real project that shows on the Dashboard and the Gantt.
            </div>
          )
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            {linkedTasks.map((t) => {
              const done = t.s === "done";
              const stIcon = done ? "✓" : t.s === "in_progress" ? "◐" : t.s === "blocked" ? "⊘" : t.s === "waiting" ? "…" : "○";
              const stColor = done ? "#4ECDC4" : t.s === "blocked" ? "#FF6B6B" : t.s === "in_progress" ? "#FFB347" : C.muted;
              const canToggle = typeof onSetTaskStatus === "function";
              const toggle = () => {
                if (!canToggle) return;
                const ns = done ? "todo" : "done";
                onSetTaskStatus(t.id, ns);
                setLinkedTasks((p) => p.map((x) => (x.id === t.id ? { ...x, s: ns } : x)));
              };
              return (
                <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 7px", background: C.inputBg, borderRadius: 3, fontSize: 13 }}>
                  <button onClick={toggle} disabled={!canToggle} title={canToggle ? (done ? "Mark not done" : "Mark done") : undefined}
                    style={{ color: stColor, flexShrink: 0, fontSize: 13.5, background: "none", border: "none", padding: 0, lineHeight: 1, cursor: canToggle ? "pointer" : "default" }}>{stIcon}</button>
                  <span style={{ flex: 1, color: done ? C.muted : C.text, textDecoration: done ? "line-through" : "none", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.name}</span>
                  {t.o && <span style={{ fontSize: 12, color: C.muted, textTransform: "capitalize" }}>{t.o}</span>}
                </div>
              );
            })}
          </div>
        )}
        {addingAction && (() => {
          const parents = (ganttTasks || []).filter(t => !t.backlog && (t.s || "todo") !== "done").sort((a, b) => (a.name || "").localeCompare(b.name || ""));
          const canSubtask = parents.length > 0 && typeof onAddSubtask === "function";
          const submit = () => {
            const text = newAction.trim();
            if (!text) return;
            if (taskMode === "subtask" && parentTaskId && canSubtask) {
              onAddSubtask(parentTaskId, `${text} (${supplier.name})`, taskOwner);
            } else if (typeof onCreateGanttTask === "function") {
              const created = onCreateGanttTask({ name: text, o: taskOwner, vendor: supplier.name, n: `Vendor: ${supplier.name}` });
              if (created && created.id) setLinkedTasks((p) => [...p, created]);
            } else {
              onActionAdd(supplier.id, text);
            }
            setNewAction(""); setParentTaskId(""); setAddingAction(false);
          };
          const modeBtn = (k, lbl) => (
            <button onClick={() => setTaskMode(k)} disabled={k === "subtask" && !canSubtask}
              style={{ fontSize: 12, fontWeight: 700, padding: "3px 9px", borderRadius: 4, cursor: k === "subtask" && !canSubtask ? "not-allowed" : "pointer",
                border: "1px solid " + (taskMode === k ? C.accent : C.borderLight), background: taskMode === k ? C.accent + "22" : "transparent",
                color: taskMode === k ? C.accent : C.muted, opacity: k === "subtask" && !canSubtask ? 0.4 : 1 }}>{lbl}</button>
          );
          const ownBtn = (k) => (
            <button key={k} onClick={() => setTaskOwner(k)} style={{ fontSize: 12, fontWeight: 700, padding: "2px 8px", borderRadius: 10, cursor: "pointer",
              border: "1px solid " + (taskOwner === k ? OWNER_COLOR[k] + "88" : C.borderLight), background: taskOwner === k ? OWNER_COLOR[k] + "18" : "transparent", color: taskOwner === k ? OWNER_COLOR[k] : C.muted }}>{k}</button>
          );
          return (
            <div style={{ marginBottom: 10, display: "flex", flexDirection: "column", gap: 7 }}>
              <input value={newAction} onChange={e => setNewAction(e.target.value)} placeholder="What needs doing…" autoFocus
                onKeyDown={e => { if (e.key === "Enter") submit(); }}
                style={{ background: C.inputBg, border: "1px solid " + C.borderLight, borderRadius: 3, color: C.text, fontSize: 13, padding: "5px 8px", outline: "none" }} />
              <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                {modeBtn("backlog", "New task")}
                {modeBtn("subtask", "Add to task")}
                <span style={{ width: 1, height: 16, background: C.borderLight, margin: "0 2px" }} />
                {["dylan", "hendra"].map(ownBtn)}
              </div>
              {taskMode === "subtask" && canSubtask && (
                <select value={parentTaskId} onChange={e => setParentTaskId(e.target.value)}
                  style={{ background: C.inputBg, border: "1px solid " + C.borderLight, borderRadius: 3, color: C.text, fontSize: 13, padding: "5px 8px", outline: "none" }}>
                  <option value="">Choose a Gantt task…</option>
                  {parents.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              )}
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <button onClick={submit} disabled={!newAction.trim() || (taskMode === "subtask" && !parentTaskId)}
                  style={{ background: C.accent, color: C.accentOn, border: "none", borderRadius: 3, fontSize: 13, fontWeight: 600, padding: "5px 14px", cursor: "pointer", opacity: (!newAction.trim() || (taskMode === "subtask" && !parentTaskId)) ? 0.5 : 1 }}>
                  {taskMode === "subtask" ? "Add subtask" : "Create task"}
                </button>
                <MoreInfo inline style={{ fontSize: 12, color: C.muted, lineHeight: 1.3 }}>
                  {taskMode === "subtask" ? "Adds a task under the chosen project." : "Creates a backlog project (no date) — shows on the Dashboard."}
                </MoreInfo>
              </div>
            </div>
          );
        })()}
        {}
        {myActions.length > 0 && (
          <div style={{ marginTop: (linkedTasks.length || addingAction) ? 12 : 0, paddingTop: (linkedTasks.length || addingAction) ? 8 : 0, borderTop: (linkedTasks.length || addingAction) ? "1px dashed " + C.borderLight : "none" }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 3 }}>Suggested — not yet tasks</div>
            <MoreInfo style={{ fontSize: 12, color: C.muted, marginBottom: 7, lineHeight: 1.4 }}>Older saved notes for this vendor. <b style={{ color: C.text }}>→ Task</b> turns one into a real task above; ✕ dismisses it.</MoreInfo>
            {myActions.map(a => (
              <div key={a.id} style={{ display: "flex", alignItems: "flex-start", gap: 6, marginBottom: 6 }}>
                <span style={{ flex: 1, fontSize: 13, color: C.muted, lineHeight: 1.4 }}>{a.action}</span>
                {typeof onCreateGanttTask === "function" && (
                  <button onClick={() => { const created = onCreateGanttTask({ name: a.action, o: "dylan", vendor: supplier.name, n: `Vendor: ${supplier.name}` }); onActionDone(a.id); if (created && created.id) setLinkedTasks((p) => [...p, created]); }}
                    title="Turn this suggestion into a real task (shows above and on the Dashboard)"
                    style={{ background: "none", border: "1px solid " + C.accent + "66", borderRadius: 3, color: C.accent, cursor: "pointer", fontSize: 12, fontWeight: 700, padding: "2px 7px", flexShrink: 0, whiteSpace: "nowrap" }}>→ Task</button>
                )}
                <button onClick={() => onActionDone(a.id)} title="Dismiss this suggestion (doesn't create anything)"
                  style={{ background: "none", border: "1px solid " + C.borderLight, borderRadius: 3, color: C.muted, cursor: "pointer", fontSize: 12, padding: "1px 6px", flexShrink: 0, lineHeight: "14px" }}>✕</button>
              </div>
            ))}
          </div>
        )}
      </Section>

      {retire && <RetireDialog C={C} supplier={supplier} retire={retire} setRetire={setRetire} onConfirm={confirmRetire} />}
      {}
      <div style={{ borderTop: "1px solid " + C.border, paddingTop: 16, marginTop: 8, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ fontSize: 12, color: C.muted, marginRight: 2 }}>Sourcing</span>
        {SOURCING_ORDER.map(k => {
          const on = sourcingOf(supplier) === k;
          return (
            <button key={k} title={SOURCING[k].hint}
              onClick={() => chooseSourcing(k)}
              style={{ ...pillBtn(C, on), borderColor: on ? SOURCING[k].color : C.border, background: on ? SOURCING[k].color + "22" : "transparent", color: on ? SOURCING[k].color : C.muted }}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: SOURCING[k].color, flexShrink: 0 }} />
              {SOURCING[k].label}
            </button>
          );
        })}
        {supplier.sourcing_note && <div style={{ fontSize: 12, color: C.muted, width: "100%", lineHeight: 1.5, marginTop: 2 }}>{supplier.sourcing_note}</div>}
        {!confirmDelete
          ? <button onClick={() => setConfirmDelete(true)} style={{ fontSize: 12, color: "#FF6B6B", background: "none", border: "1px solid #FF6B6B44", borderRadius: 3, padding: "4px 10px", cursor: "pointer" }}>Delete Vendor</button>
          : <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 13, color: C.muted }}>Really delete <strong style={{ color: "#FF6B6B" }}>{supplier.name}</strong>?</span>
              <button onClick={() => onDelete(supplier.id)} style={{ fontSize: 12, fontWeight: 700, color: "#fff", background: "#FF6B6B", border: "none", borderRadius: 3, padding: "4px 10px", cursor: "pointer" }}>Yes, Delete</button>
              <button onClick={() => setConfirmDelete(false)} style={{ fontSize: 12, color: C.muted, background: "none", border: "1px solid " + C.borderLight, borderRadius: 3, padding: "4px 10px", cursor: "pointer" }}>Cancel</button>
            </div>
        }
      </div>
    </div>
  );
}

function Section({ label, children }) {
  const C = window.__tenplus_C;
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 7, paddingBottom: 4, borderBottom: "1px solid " + C.border }}>
        {label}
      </div>
      {children}
    </div>
  );
}

function VendorReceiptRow({ r, C, onDelete }) {
  const TYPE_FG = { receipt: "#2F8F4E", invoice: "#E2F74B", contract: "#9A9AAA", quote: "#9A9AAA", other: "#9A9AAA" };
  const fg = TYPE_FG[r.type || "receipt"] || TYPE_FG.other;
  const fmt$ = (n) => {
    const v = parseFloat(n); if (!isFinite(v)) return "—";
    return v.toLocaleString("en-US", { style: "currency", currency: r.currency || "USD", maximumFractionDigits: 0 });
  };
  const fmtD = (d) => {
    if (!d) return "—";
    const x = new Date(d);
    return x.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "2-digit" });
  };
  const isPdf = /\.pdf($|\?)/i.test(r.image_url || r.image_path || "");
  const status = (r.status || "").toUpperCase();
  const statusColor = r.status === "paid" || r.status === "matched" ? "#2F8F4E"
                    : r.status === "pending" ? "#B8722D"
                    : r.status === "ignored" ? C.muted
                    : "#E2F74B";

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 6px", borderRadius: 3, background: C.card + "80", fontSize: 13 }}>
      <span style={{ fontSize: 12, fontWeight: 700, padding: "1px 5px", borderRadius: 2, background: fg + "20", color: fg, flexShrink: 0 }}>{(r.type || "receipt").toUpperCase()}</span>
      <div style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: C.text }}>
        {r.invoice_number ? <>#{r.invoice_number}</> : (r.vendor || "—")} · <span style={{ color: C.muted }}>{fmtD(r.date)}</span>
      </div>
      <span style={{ fontFamily: "JetBrains Mono, monospace", color: "#E2F74B", flexShrink: 0 }}>{fmt$(r.amount)}</span>
      {status && <span style={{ fontSize: 12, fontWeight: 700, color: statusColor, flexShrink: 0 }}>{status}</span>}
      {r.image_url && (
        <a href={r.image_url} target="_blank" rel="noreferrer" style={{ fontSize: 12, fontWeight: 700, color: C.muted, textDecoration: "none", border: "1px solid " + C.borderLight, borderRadius: 3, padding: "1px 6px", flexShrink: 0 }}>
          {isPdf ? "PDF" : "VIEW"}
        </a>
      )}
      {onDelete && (
        <button onClick={() => onDelete(r)} title="Delete this attached document" style={{ fontSize: 13.5, lineHeight: 1, color: C.muted, background: "transparent", border: "1px solid " + C.borderLight, borderRadius: 3, padding: "1px 6px", cursor: "pointer", flexShrink: 0 }}>
          ×
        </button>
      )}
    </div>
  );
}

function Row({ label, children }) {
  const C = window.__tenplus_C;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "90px 1fr", gap: 6, marginBottom: 5, alignItems: "flex-start" }}>
      <span style={{ fontSize: 12, color: C.muted, paddingTop: 1 }}>{label}</span>
      <span style={{ fontSize: 13, color: C.text }}>{children}</span>
    </div>
  );
}

export default function SupplyChain({ C, supabase, currentUser, ganttTasks = [], onCreateGanttTask, onAddSubtask, onSetTaskStatus }) {
  window.__tenplus_C = C;

  const [data, setData] = useState({ suppliers: SEED_SUPPLIERS, vendor_types: DEFAULT_VENDOR_TYPES, ...SEED_DOCS });
  const [selected, setSelected] = useState(null);
  const [vtFilter, setVtFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState("primary");
  const [viewMode, setViewMode] = useState(() => localStorage.getItem("tenplus_vendor_view") || "cards");
  useEffect(() => { try { localStorage.setItem("tenplus_vendor_view", viewMode); } catch {} }, [viewMode]);
  const [loaded, setLoaded] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const saveT = useRef(null);
  const dataRef = useRef(data);

  const mergeWithSeed = (raw) => {
    const d = typeof raw === "string" ? JSON.parse(raw) : raw;
    const seed = { suppliers: SEED_SUPPLIERS, vendor_types: DEFAULT_VENDOR_TYPES, ...SEED_DOCS };
    const savedSuppliers = Array.isArray(d.suppliers) ? d.suppliers : [];
    const deletedIds = new Set(d.deleted_supplier_ids || []);
    const savedMap = Object.fromEntries(savedSuppliers.map(s => [s.id, s]));
    const mergeSupplier = (seedS, saved) => {
      if (!saved) return seedS;
      const allContactKeys = new Set([...Object.keys(seedS.contact || {}), ...Object.keys(saved.contact || {})]);
      const contact = {};
      allContactKeys.forEach(k => { contact[k] = saved.contact?.[k] || seedS.contact?.[k] || ""; });
      const merged = { ...seedS, ...saved, contact };
      const addCodes = SEED_PRODUCT_ADDENDUM[seedS.id];
      if (addCodes && Array.isArray(seedS.products)) {
        const have = new Set((merged.products || []).map(p => p.code));
        const extra = seedS.products.filter(p => addCodes.includes(p.code) && !have.has(p.code));
        if (extra.length) merged.products = [...(merged.products || []), ...extra];
      }
      return merged;
    };
    const mergedSuppliers = seed.suppliers
      .filter(s => !deletedIds.has(s.id))
      .map(s => mergeSupplier(s, savedMap[s.id]));
    const seedIds = new Set(seed.suppliers.map(s => s.id));
    const extraSuppliers = savedSuppliers.filter(s => !seedIds.has(s.id) && !deletedIds.has(s.id));
    const deletedDocIds = new Set(d.deleted_document_ids || []);
    let documents;
    if (Array.isArray(d.documents)) {
      const savedDocIds = new Set(d.documents.map(x => x.id));
      const addendum = seed.documents.filter(x => SEED_DOC_ADDENDUM_IDS.has(x.id) && !savedDocIds.has(x.id) && !deletedDocIds.has(x.id));
      documents = [...d.documents, ...addendum];
    } else {
      documents = seed.documents;
    }
    return {
      suppliers: [...mergedSuppliers, ...extraSuppliers],
      documents,
      flags: Array.isArray(d.flags) ? d.flags : seed.flags,
      pending_actions: Array.isArray(d.pending_actions) ? d.pending_actions : seed.pending_actions,
      vendor_types: Array.isArray(d.vendor_types) && d.vendor_types.length ? d.vendor_types : DEFAULT_VENDOR_TYPES,
      deleted_supplier_ids: [...deletedIds],
      deleted_document_ids: [...deletedDocIds],
    };
  };

  const baseDoc = useRef(null);
  const dbStamp = useRef(null);
  const savingRef = useRef(false);
  const retryT = useRef(null);
  const [saveError, setSaveError] = useState(null);

  const applyDoc = useCallback(doc => {
    const d = mergeWithSeed(doc);
    setData(d); dataRef.current = d;
    return d;
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const { data: row, error } = await supabase.from("tenplus").select("tasks, updated_at").eq("id", SC_ROW_ID).maybeSingle();
        if (error) console.error("SC load error:", error);
        if (row?.tasks) {
          const doc = parseSupplyDoc(row.tasks);
          if (doc) { applyDoc(doc); baseDoc.current = parseSupplyDoc(row.tasks); dbStamp.current = row.updated_at; }
        }
      } catch(e) { console.error("SC load exception:", e); }
      setLoaded(true);
    })();
  }, [applyDoc]);

  const fetchIfChanged = useCallback(async () => {
    const { data: st, error: se } = await supabase.from("tenplus").select("updated_at").eq("id", SC_ROW_ID).maybeSingle();
    if (se) throw se;
    if (st && dbStamp.current && st.updated_at === dbStamp.current) return null;
    const { data, error } = await supabase.from("tenplus").select("tasks, updated_at").eq("id", SC_ROW_ID).maybeSingle();
    if (error) throw error;
    return data || null;
  }, [supabase]);

  const flushSave = useCallback(async () => {
    if (retryT.current) { clearTimeout(retryT.current); retryT.current = null; }
    if (savingRef.current) { retryT.current = setTimeout(() => { flushSave(); }, 300); return; }
    savingRef.current = true;
    setSyncing(true);
    try {
      let out = dataRef.current;
      const fresh = await fetchIfChanged();
      if (fresh?.tasks) {
        const remote = parseSupplyDoc(fresh.tasks);
        if (remote) out = applyDoc(mergeSupplyDoc(baseDoc.current, remote, dataRef.current));
      }
      const payload = JSON.stringify(out);
      const { data: wrote, error } = await supabase.from("tenplus")
        .upsert({ id: SC_ROW_ID, tasks: payload }).select("updated_at").maybeSingle();
      if (error) throw error;
      baseDoc.current = parseSupplyDoc(payload);
      dbStamp.current = wrote?.updated_at ?? null;
      setSaveError(null);
    } catch (e) {
      console.error("SC save error:", e);
      setSaveError(e?.message || "Save failed");
      retryT.current = setTimeout(() => { flushSave(); }, 5000);
    }
    savingRef.current = false;
    setSyncing(false);
  }, [supabase, fetchIfChanged, applyDoc]);

  const refresh = useCallback(async () => {
    if (savingRef.current || saveT.current) return;
    try {
      const fresh = await fetchIfChanged();
      if (!fresh?.tasks) return;
      const remote = parseSupplyDoc(fresh.tasks);
      if (!remote) return;
      applyDoc(mergeSupplyDoc(baseDoc.current, remote, dataRef.current));
      baseDoc.current = parseSupplyDoc(fresh.tasks);
      dbStamp.current = fresh.updated_at;
    } catch {}
  }, [fetchIfChanged, applyDoc]);

  useEffect(() => {
    if (!loaded) return;
    const ch = supabase.channel("sc_sync")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "tenplus", filter: `id=eq.${SC_ROW_ID}` }, () => refresh())
      .subscribe();
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    const onHidden = () => { if (document.visibilityState === "hidden" && saveT.current) { clearTimeout(saveT.current); saveT.current = null; flushSave(); } };
    document.addEventListener("visibilitychange", onVisible);
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("focus", onVisible);
    window.addEventListener("pagehide", onHidden);
    const iv = setInterval(refresh, 120000);
    return () => {
      supabase.removeChannel(ch);
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("pagehide", onHidden);
      clearInterval(iv);
    };
  }, [loaded, supabase, refresh, flushSave]);

  const persist = useCallback(updater => {
    setData(prev => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      dataRef.current = next;
      if (saveT.current) clearTimeout(saveT.current);
      saveT.current = setTimeout(() => { saveT.current = null; flushSave(); }, 300);
      return next;
    });
  }, [flushSave]);

  const updateSupplier = useCallback((id, field, val) => {
    persist(prev => ({ ...prev, suppliers: prev.suppliers.map(s => s.id === id ? { ...s, ...(field === "_multi" ? val : { [field]: val }) } : s) }));
  }, [persist]);

  const updateDoc = useCallback((docId, field, val) => {
    persist(prev => ({ ...prev, documents: prev.documents.map(d => d.id === docId ? { ...d, [field]: val } : d) }));
  }, [persist]);

  const addDoc = useCallback((supplierId, doc) => {
    const newDoc = { ...doc, id: doc.id || "doc_" + Date.now(), supplier_id: supplierId };
    persist(prev => ({ ...prev, documents: [...prev.documents, newDoc] }));
  }, [persist]);

  const dismissAction = useCallback(actionId => {
    persist(prev => ({ ...prev, pending_actions: prev.pending_actions.filter(a => a.id !== actionId) }));
  }, [persist]);

  const deleteDoc = useCallback((docId) => {
    const gone = (dataRef.current.documents || []).find(d => d.id === docId);
    if (gone?.storage_path) removeVendorDoc(supabase, gone.storage_path);
    persist(prev => ({
      ...prev,
      documents: prev.documents.filter(d => d.id !== docId),
      deleted_document_ids: SEED_DOC_ADDENDUM_IDS.has(docId)
        ? [...(prev.deleted_document_ids || []), docId]
        : (prev.deleted_document_ids || []),
    }));
  }, [persist, supabase]);

  const addAction = useCallback((supplierId, actionText) => {
    const newAction = { id: "pa_" + Date.now(), supplier_id: supplierId, action: actionText };
    persist(prev => ({ ...prev, pending_actions: [...prev.pending_actions, newAction] }));
  }, [persist]);

  const deleteSupplier = useCallback((id) => {
    persist(prev => ({
      ...prev,
      suppliers: prev.suppliers.filter(s => s.id !== id),
      deleted_supplier_ids: [...(prev.deleted_supplier_ids || []), id],
    }));
    setSelected(null);
  }, [persist]);

  const addSupplier = useCallback(() => {
    const name = prompt("Vendor name:");
    if (!name || !name.trim()) return;
    const id = "v_" + Date.now();
    const newS = { id, name: name.trim(), type: "ingredient", contact: {}, products: [], notes: "" };
    persist(prev => ({ ...prev, suppliers: [...prev.suppliers, newS] }));
    setSelected(id);
    const parentId = extractFolderId(localStorage.getItem(LS_VENDORS_PARENT) || "");
    if (parentId) {
      requestFolderSync(parentId, [newS], dataRef.current.suppliers || [])
        .then((j) => {
          const res = (j.results || [])[0];
          if (res?.folder_id) persist(prev => ({ ...prev, suppliers: prev.suppliers.map(s => s.id === id ? { ...s, drive_folder_id: res.folder_id } : s) }));
        })
        .catch((e) => console.error("auto Drive folder sync failed:", e));
    }
  }, [persist]);

  const exportData = () => {
    const blob = new Blob([JSON.stringify({ suppliers: data.suppliers }, null, 2)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "suppliers.json"; a.click();
    const blob2 = new Blob([JSON.stringify({ documents: data.documents, flags: data.flags, pending_actions: data.pending_actions }, null, 2)], { type: "application/json" });
    const b = document.createElement("a"); b.href = URL.createObjectURL(blob2); b.download = "documents.json"; b.click();
  };


  const docs = data.documents || [];
  const flags = data.flags || [];
  const actions = data.pending_actions || [];
  const suppliers = data.suppliers || [];
  const vendorTypes = data.vendor_types || DEFAULT_VENDOR_TYPES;

  const complete = suppliers.filter(s => getStatus(s) === "complete").length;
  const creditsPending = docs.filter(d => d.type === "credit_application" && d.status === "not_started").length;
  const expired = docs.filter(d => d.status === "expired").length;
  const onFile = docs.filter(d => d.status === "on_file").length;
  const activeSupplierIds = new Set(suppliers.filter(s => !s.inactive).map(s => s.id));
  const pendingCount = actions.filter(a => activeSupplierIds.has(a.supplier_id)).length;

  const selectedSupplier = selected ? suppliers.find(s => s.id === selected) : null;
  const vtKey = s => s.type || VENDOR_TYPE_MAP[s.id] || "ingredient";
  const q = query.trim().toLowerCase();
  const matchesQuery = (s) => {
    if (!q) return true;
    const c = s.contact || {};
    const hay = [
      s.name, s.also_known_as, s.notes, s.website,
      c.name, c.email, c.order_email, c.title,
      ...(s.products || []).flatMap(p => [p.code, p.description, p.pricing]),
    ].filter(Boolean).join(" ").toLowerCase();
    return q.split(/\s+/).every(w => hay.includes(w));
  };
  const visibleSuppliers = suppliers
    .filter(s => q || activeFilter === "all" || sourcingOf(s) === activeFilter)
    .filter(s => vtFilter === "all" || vtKey(s) === vtFilter)
    .filter(matchesQuery);
  const sourcingCounts = SOURCING_ORDER.reduce((a, k) => ({ ...a, [k]: suppliers.filter(s => sourcingOf(s) === k).length }), {});

  return (
    <div style={{ background: C.bg, color: C.text, fontFamily: "'Inter','Inter',system-ui,sans-serif", fontSize: 14.5 }}>
      {}
      <div style={{ padding: "24px 16px 0" }}>
        <TileRow min={200} style={{ marginBottom: 16 }}>
          <Tile C={C} loud={pendingCount > 0} tone={pendingCount ? "rose" : "teal"} value={pendingCount} label={`Open vendor action${pendingCount === 1 ? "" : "s"}`} sub={pendingCount ? "On the vendor cards" : "Nothing open"} />
          <Tile C={C} tone={creditsPending ? "rose" : null} value={creditsPending} label="Credit apps due" sub={creditsPending ? "Not started or in progress" : "None due"} />
          <Tile C={C} tone={expired ? "amber" : null} value={expired} label="Expired docs" sub={expired ? "Quotes or specs to refresh" : "All current"} />
          <Tile C={C} value={suppliers.length} label="Vendors" sub={`${complete} complete · ${onFile} docs on file`} />
        </TileRow>
      </div>
      <div style={{ padding: "10px 16px", borderBottom: "1px solid " + C.border, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ marginLeft: "auto", display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          {}
          {!loaded && <span style={{ fontSize: 12, color: C.muted }}>Loading…</span>}
          {saveError && <button onClick={() => flushSave()} title={"Not saved — " + saveError + " (click to retry)"} style={{ fontSize: 12, fontWeight: 700, color: "#fff", background: C.red, border: "1px solid " + C.red, padding: "3px 10px", borderRadius: 999, cursor: "pointer", lineHeight: "16px" }}>⚠ NOT SAVED</button>}
          {!saveError && loaded && syncing && <span style={{ fontSize: 12, color: C.yellow }}>Saving…</span>}
          {!saveError && loaded && !syncing && <span style={{ fontSize: 12, color: C.green }}>Synced</span>}
          <Divider C={C} />
          <div style={{ display: "inline-flex", border: "1px solid " + C.borderLight, borderRadius: 4, overflow: "hidden" }}>
            {[["cards", "▦ Cards"], ["table", "▤ Table"]].map(([m, l]) => (
              <button key={m} onClick={() => setViewMode(m)} style={{ fontSize: 12, fontWeight: 600, lineHeight: "16px", fontFamily: "inherit", padding: "3px 10px", border: "none", cursor: "pointer", background: viewMode === m ? C.accent : "transparent", color: viewMode === m ? C.bg : C.muted }}>{l}</button>
            ))}
          </div>
          <button onClick={addSupplier} title="New vendor — linked to its Drive folder when one by that name exists" style={solidBtn(C)}>+ Vendor</button>
          <SyncVendorFoldersButton C={C} suppliers={suppliers} onSyncDone={(mapping) => persist(prev => ({ ...prev, suppliers: prev.suppliers.map(s => mapping[s.id] ? { ...s, drive_folder_id: mapping[s.id] } : s) }))} />
          <MoveToStorageButton C={C} data={data} supabase={supabase} onMoved={(moved, dropIds) => persist(prev => ({
            ...prev,
            documents: prev.documents.filter(d => !dropIds.includes(d.id)).map(d => moved[d.id] ? { ...d, storage_path: moved[d.id], url: undefined } : d),
          }))} />
          <MirrorToDriveButton C={C} data={data} supabase={supabase}
            onMirrored={(map) => persist(prev => ({ ...prev, documents: prev.documents.map(d => map[d.id] ? { ...d, drive_file_id: map[d.id] } : d) }))}
            onFoldersCreated={(map) => persist(prev => ({ ...prev, suppliers: prev.suppliers.map(s => map[s.id] ? { ...s, drive_folder_id: map[s.id] } : s) }))} />
          {}
          <MoreMenu C={C} items={[{ label: "Export JSON", onClick: exportData }]} />
        </div>
      </div>

      {}
      <div style={{ padding: "8px 16px", borderBottom: "1px solid " + C.border, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
          <span style={{ position: "absolute", left: 8, fontSize: 13, color: C.muted, pointerEvents: "none" }}>⌕</span>
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => { if (e.key === "Escape") setQuery(""); }}
            placeholder="Search vendors, contacts, products…"
            style={{ width: 248, fontSize: 13, fontFamily: "inherit", color: C.text, background: C.card,
                     border: "1px solid " + (query ? C.accent : C.borderLight), borderRadius: 4,
                     padding: "3px 22px 3px 22px", outline: "none", lineHeight: "16px" }} />
          {query && (
            <button onClick={() => setQuery("")} title="Clear search"
              style={{ position: "absolute", right: 3, fontSize: 13.5, lineHeight: 1, color: C.muted, background: "none", border: "none", cursor: "pointer", padding: "2px 4px" }}>×</button>
          )}
        </div>
        <Divider C={C} />
        <span style={{ display: "inline-flex", gap: 6, opacity: q ? 0.4 : 1 }} title={q ? "Search covers every sourcing bucket" : undefined}>
          {SOURCING_ORDER.map(k => (
            <button key={k} onClick={() => setActiveFilter(k)} title={SOURCING[k].hint} style={pillBtn(C, activeFilter === k)}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: activeFilter === k ? C.bg : SOURCING[k].color, flexShrink: 0 }} />
              {SOURCING[k].label} ({sourcingCounts[k]})
            </button>
          ))}
          <button onClick={() => setActiveFilter("all")} style={pillBtn(C, activeFilter === "all")}>All ({suppliers.length})</button>
        </span>
        <Divider C={C} />
        <button onClick={() => setVtFilter("all")} style={pillBtn(C, vtFilter === "all")}>All types</button>
        {vendorTypes.map(vt => {
          const cnt = suppliers.filter(s => sourcingOf(s) !== "ruled_out" && vtKey(s) === vt.key).length;
          const on = vtFilter === vt.key;
          return (
            <button key={vt.key} onClick={() => setVtFilter(vt.key)} style={pillBtn(C, on)}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: on ? C.bg : vt.color, flexShrink: 0 }} />
              {vt.label} ({cnt})
            </button>
          );
        })}
        <button onClick={() => { const label = prompt("New vendor type name (e.g. 3PL, Marketing, Legal):"); if (!label) return; const key = label.toLowerCase().replace(/[^a-z0-9]/g,"_").replace(/_+/g,"_").replace(/^_|_$/g,""); if (!key || vendorTypes.some(t => t.key === key)) return; const colors = ["#FF6B6B","#FFB347","#4ECDC4","#7B8CDE","#C77DFF","#8B7A3E","#2F8F4E","#D7262B"]; const color = colors[vendorTypes.length % colors.length]; persist(prev => ({ ...prev, vendor_types: [...(prev.vendor_types || DEFAULT_VENDOR_TYPES), { key, label, color }] })); }}
          style={{ ...pillBtn(C, false), borderStyle: "dashed" }}>+ Type</button>
        {q && <span style={{ marginLeft: "auto", fontSize: 12, color: C.muted }}>{visibleSuppliers.length} of {suppliers.length} match · all buckets</span>}
      </div>

      {}
      {viewMode === "cards" ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(258px, 1fr))", gap: 12, padding: 16, paddingRight: selectedSupplier ? 512 : 16 }}>
          {visibleSuppliers.map(s => {
            const status = getStatus(s);
            const sDocs = docs.filter(d => d.supplier_id === s.id);
            const sActions = actions.filter(a => a.supplier_id === s.id);
            const sFlags = flags.filter(f => f.supplier_id === s.id);
            const vt = getVendorType(s, vendorTypes);
            return <VendorCard key={s.id} s={s} C={C} vt={vt} status={status} sDocs={sDocs} sActions={sActions} sFlags={sFlags} selected={selected === s.id} onClick={() => setSelected(selected === s.id ? null : s.id)} />;
          })}
          {visibleSuppliers.length === 0 && (
            <div style={{ color: C.muted, fontSize: 13.5, padding: 20 }}>
              {query ? <>No vendors match “{query}”. <button onClick={() => setQuery("")} style={{ ...ghostBtn(C, C.accent), marginLeft: 6 }}>Clear search</button></> : "No vendors match this filter."}
            </div>
          )}
        </div>
      ) : (
      <div style={{ paddingRight: selectedSupplier ? 500 : 0, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ borderBottom: "1px solid " + C.borderLight, position: "sticky", top: 0, background: C.bg, zIndex: 5 }}>
              {["Supplier","Contact","Lead Time","MOQ","Payment Terms","Products","Status","Last Contact","Docs","Actions"].map(h => (
                <th key={h} style={{ padding: "8px 12px", textAlign: "left", fontSize: 12, fontWeight: 700, color: C.muted, whiteSpace: "nowrap" }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleSuppliers.map(s => {
              const status = getStatus(s);
              const statusColor = status === "complete" ? "#4ECDC4" : status === "partial" ? C.accent : "#FF6B6B";
              const statusLabel = status === "complete" ? "Complete" : status === "partial" ? "Partial" : "Missing";
              const sDocs = docs.filter(d => d.supplier_id === s.id);
              const sActions = actions.filter(a => a.supplier_id === s.id);
              const sFlags = flags.filter(f => f.supplier_id === s.id);
              const vt = getVendorType(s, vendorTypes);
              const isSelected = selected === s.id;
              const lt = s.lead_time_days ? s.lead_time_days + "d" : s.lead_time_weeks ? s.lead_time_weeks + " wk" : "—";
              const moq = s.moq ? (typeof s.moq === "string" ? s.moq.split(";")[0].slice(0, 30) : s.moq) : "—";
              const terms = s.payment_terms && s.payment_terms !== "TBD" ? s.payment_terms.slice(0, 35) : "TBD";
              return (
                <tr key={s.id} onClick={() => setSelected(isSelected ? null : s.id)} style={{ borderBottom: "1px solid " + C.border, cursor: "pointer", background: isSelected ? C.cardHover : "transparent", transition: "background 0.1s", opacity: s.inactive ? 0.5 : 1 }}
                  onMouseEnter={e => { if (!isSelected) e.currentTarget.style.background = C.card; }}
                  onMouseLeave={e => { if (!isSelected) e.currentTarget.style.background = "transparent"; }}
                >
                  <td style={{ padding: "10px 12px", verticalAlign: "top" }}>
                    <div style={{ fontWeight: 700, fontSize: 13.5, color: C.text, marginBottom: 2 }}>{s.name}</div>
                    <span style={{ fontSize: 12, fontWeight: 700, color: vt.color, background: vt.color + "20", padding: "1px 5px", borderRadius: 2 }}>{vt.label}</span>
                    {s.tags?.length > 0 && <TagChips tags={s.tags} style={{ marginTop: 4 }} />}
                    {sFlags.map((f, i) => <div key={i} style={{ fontSize: 12, color: "#FFB347", marginTop: 3 }}>⚑ {f.flag}</div>)}
                    {s.supply_alert && <div style={{ fontSize: 12, color: C.accent, marginTop: 3 }}>⚠ {s.supply_alert}</div>}
                  </td>
                  <td style={{ padding: "10px 12px", verticalAlign: "top" }}>
                    <div style={{ fontSize: 13, color: C.text }}>{s.contact?.name || <span style={{ color: C.muted }}>—</span>}</div>
                    {s.contact?.email && <div style={{ fontSize: 12, color: "#7B8CDE" }}>{s.contact.email}</div>}
                    {(s.contact?.phone || s.contact?.mobile) && <div style={{ fontSize: 12, color: C.muted }}>{s.contact?.phone || s.contact?.mobile}</div>}
                  </td>
                  <td style={{ padding: "10px 12px", verticalAlign: "top", whiteSpace: "nowrap" }}>
                    <span style={{ fontWeight: 600 }}>{lt}</span>
                    {s.lead_time_note && <div style={{ fontSize: 12, color: C.muted, whiteSpace: "normal", maxWidth: 140 }}>{s.lead_time_note.slice(0, 60)}{s.lead_time_note.length > 60 ? "…" : ""}</div>}
                  </td>
                  <td style={{ padding: "10px 12px", verticalAlign: "top", fontSize: 12 }}>{moq}</td>
                  <td style={{ padding: "10px 12px", verticalAlign: "top", fontSize: 12, maxWidth: 160 }}>{terms}{terms.length >= 35 ? "…" : ""}</td>
                  <td style={{ padding: "10px 12px", verticalAlign: "top", textAlign: "center" }}>
                    <span style={{ fontWeight: 700 }}>{s.products?.length || 0}</span>
                  </td>
                  <td style={{ padding: "10px 12px", verticalAlign: "top" }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: statusColor, background: statusColor + "20", padding: "2px 6px", borderRadius: 3, whiteSpace: "nowrap" }}>{statusLabel}</span>
                  </td>
                  <td onClick={e => e.stopPropagation()} style={{ padding: "10px 12px", verticalAlign: "top", minWidth: 120 }}>
                    {s.last_contact
                      ? <div><div style={{ fontSize: 12, color: C.text }}>{s.last_contact.date}</div><div style={{ fontSize: 12, color: C.muted, maxWidth: 130 }}>{s.last_contact.note?.slice(0, 40)}{(s.last_contact.note?.length || 0) > 40 ? "…" : ""}</div></div>
                      : <span style={{ color: C.muted, fontSize: 12 }}>—</span>
                    }
                  </td>
                  <td style={{ padding: "10px 12px", verticalAlign: "top" }}>
                    <div style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
                      {sDocs.length > 0 ? sDocs.map(d => <DocBadge key={d.id} doc={d} />) : <span style={{ color: C.muted, fontSize: 12 }}>—</span>}
                    </div>
                  </td>
                  <td style={{ padding: "10px 12px", verticalAlign: "top" }}>
                    {sActions.length > 0
                      ? <span style={{ fontSize: 12, fontWeight: 700, color: "#FFB347", background: "#FFB34720", padding: "2px 6px", borderRadius: 3 }}>{sActions.length} pending</span>
                      : <span style={{ color: C.muted, fontSize: 12 }}>—</span>
                    }
                  </td>
                </tr>
              );
            })}
            {visibleSuppliers.length === 0 && (
              <tr><td colSpan={10} style={{ color: C.muted, fontSize: 13.5, padding: 20 }}>
                {query ? <>No vendors match “{query}”. <button onClick={() => setQuery("")} style={{ ...ghostBtn(C, C.accent), marginLeft: 6 }}>Clear search</button></> : "No vendors match this filter."}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>
      )}

      {}
      {selectedSupplier && <div onClick={() => setSelected(null)} style={{ position: "fixed", inset: 0, zIndex: 40 }} />}
      {selectedSupplier && (
        <DetailPanel
          supplier={selectedSupplier}
          docs={docs}
          flags={flags}
          actions={actions}
          vendorTypes={vendorTypes}
          onAddVendorType={(t) => persist(prev => ({ ...prev, vendor_types: [...(prev.vendor_types || DEFAULT_VENDOR_TYPES), t] }))}
          onUpdate={updateSupplier}
          onDocUpdate={updateDoc}
          onDocAdd={addDoc}
          onDocDelete={deleteDoc}
          onActionDone={dismissAction}
          onActionAdd={addAction}
          onDelete={deleteSupplier}
          onClose={() => setSelected(null)}
          supabase={supabase}
          currentUser={currentUser}
          ganttTasks={ganttTasks}
          onCreateGanttTask={onCreateGanttTask}
          onAddSubtask={onAddSubtask}
          onSetTaskStatus={onSetTaskStatus}
          onDismissFlag={(f) => persist(prev => ({ ...prev, flags: (prev.flags || []).filter(x => !(x.supplier_id === f.supplier_id && x.flag === f.flag)) }))}
        />
      )}
    </div>
  );
}

const LS_VENDORS_PARENT = "tenplus_drive_vendors_parent_url";

function extractFolderId(input) {
  if (!input) return null;
  const m = String(input).match(/\/folders\/([A-Za-z0-9_-]+)/);
  if (m) return m[1];
  if (/^[A-Za-z0-9_-]{10,}$/.test(input.trim())) return input.trim();
  return null;
}

async function requestFolderSync(parentFolderId, vendors, known = []) {
  const r = await authFetch("/.netlify/functions/drive", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "sync_supplier_folders",
      parent_folder_id: parentFolderId,
      suppliers: vendors.map((s) => ({ id: s.id, name: s.name, drive_folder_id: s.drive_folder_id })),
      known_suppliers: known.map((s) => ({ id: s.id, name: s.name, drive_folder_id: s.drive_folder_id })),
    }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error([j.error, j.detail].filter(Boolean).join(" — "));
  return j;
}

function MoreMenu({ C, items }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ position: "relative" }}>
      <button onClick={() => setOpen(o => !o)} title="More" style={{ ...ghostBtn(C, C.muted), fontSize: 14.5, padding: "3px 9px" }}>⋯</button>
      {open && (
        <>
          <div onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 49 }} />
          <div style={{ position: "absolute", right: 0, top: "calc(100% + 4px)", background: C.card, border: "1px solid " + C.borderLight, borderRadius: 6, padding: 4, zIndex: 50, minWidth: 150, boxShadow: "0 6px 20px rgba(0,0,0,0.3)" }}>
            {items.map((it, i) => (
              <button key={i} onClick={() => { setOpen(false); it.onClick(); }} style={{ display: "block", width: "100%", textAlign: "left", fontSize: 13, color: C.text, background: "none", border: "none", padding: "6px 10px", borderRadius: 4, cursor: "pointer" }}
                onMouseEnter={e => e.currentTarget.style.background = C.cardHover} onMouseLeave={e => e.currentTarget.style.background = "none"}>{it.label}</button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function VendorCard({ s, C, vt, status, sDocs, sActions, sFlags, selected, onClick }) {
  const statusColor = status === "complete" ? "#4ECDC4" : status === "partial" ? C.accent : "#FF6B6B";
  const statusLabel = status === "complete" ? "Complete" : status === "partial" ? "Partial" : "Missing";
  const lt = s.lead_time_days ? s.lead_time_days + "d" : s.lead_time_weeks ? s.lead_time_weeks + " wk" : "—";
  const moq = s.moq ? (typeof s.moq === "string" ? s.moq.split(";")[0] : String(s.moq)) : "—";
  const terms = s.payment_terms && s.payment_terms !== "TBD" ? s.payment_terms : "TBD";
  const fact = (label, val) => (
    <div style={{ minWidth: 0, display: "flex", gap: 4 }} title={String(val)}>
      <span style={{ color: C.muted, flexShrink: 0 }}>{label}</span>
      <span style={{ color: C.text, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{val}</span>
    </div>
  );

  const onFile = sDocs.filter(d => d.status === "on_file" || d.status === "approved");
  const needsWork = sDocs.filter(d => d.status !== "on_file" && d.status !== "approved");

  return (
    <div onClick={onClick}
      style={{ background: selected ? C.cardHover : C.card, border: "1px solid " + (selected ? C.accent : C.border), borderRadius: 8, padding: 13, cursor: "pointer", opacity: s.inactive ? 0.55 : 1, display: "flex", flexDirection: "column", gap: 8, transition: "border-color .15s" }}
      onMouseEnter={e => { if (!selected) e.currentTarget.style.borderColor = C.borderLight; }}
      onMouseLeave={e => { if (!selected) e.currentTarget.style.borderColor = C.border; }}>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
        <div style={{ fontWeight: 700, fontSize: 14.5, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.name}</div>
        <span title={statusLabel} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: status === "missing" ? statusColor : C.muted, whiteSpace: "nowrap", flexShrink: 0 }}>
          <span style={{ width: 6, height: 6, borderRadius: "50%", background: statusColor }} />
          {statusLabel}
        </span>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: C.muted, flexWrap: "wrap" }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          <span style={{ width: 6, height: 6, borderRadius: "50%", background: vt.color, flexShrink: 0 }} />
          {vt.label}
        </span>
        {}
        {sourcingOf(s) !== "primary" && (
          <span title={SOURCING[sourcingOf(s)].hint} style={miniChip(C, SOURCING[sourcingOf(s)].color)}>
            {SOURCING[sourcingOf(s)].label}
          </span>
        )}
      </div>

      <div style={{ fontSize: 13, color: s.contact?.name ? C.text : C.muted, minWidth: 0 }}>
        {s.contact?.name || "No contact"}
        {s.contact?.email && <div style={{ fontSize: 12, color: C.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.contact.email}</div>}
      </div>

      <TagChips tags={s.tags} />

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px 10px", fontSize: 12.5 }}>
        {fact("Lead", lt)}{fact("MOQ", moq)}{fact("Terms", terms)}{fact("Products", s.products?.length || 0)}
      </div>

      {(sDocs.length > 0 || sActions.length > 0 || s.drive_folder_id) && (
        <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center", fontSize: 12 }}>
          {onFile.length > 0 && (
            <span style={{ color: C.muted }} title={onFile.map(d => d.title || d.type).join("\n")}>
              {onFile.length} doc{onFile.length === 1 ? "" : "s"} on file
            </span>
          )}
          {needsWork.map(d => <DocBadge key={d.id} doc={d} />)}
          {sActions.length > 0 && <span style={miniChip(C, "#FFB347")}>{sActions.length} action{sActions.length === 1 ? "" : "s"}</span>}
          {s.drive_folder_id && <a href={`https://drive.google.com/drive/folders/${s.drive_folder_id}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} title="Open Drive folder" style={{ color: C.muted, textDecoration: "none", borderBottom: "1px dotted " + C.borderLight }}>Drive</a>}
        </div>
      )}

      {sFlags.map((f, i) => <div key={i} style={{ fontSize: 12, color: "#FFB347" }}>⚑ {f.flag}</div>)}
    </div>
  );
}

function MoveToStorageButton({ C, data, supabase, onMoved }) {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState("");
  const [result, setResult] = useState(null);

  const supplierIds = new Set((data.suppliers || []).map((s) => s.id));
  const inlined = (data.documents || []).filter((d) => String(d.url || "").startsWith("data:"));

  const run = async () => {
    setRunning(true); setResult(null);
    const moved = {}, dropIds = [], failures = [];
    for (let i = 0; i < inlined.length; i++) {
      const doc = inlined[i];
      setProgress(`${i + 1}/${inlined.length}`);
      if (!supplierIds.has(doc.supplier_id)) { dropIds.push(doc.id); continue; }
      try {
        const [head, b64] = String(doc.url).split(",");
        const mime = (head.match(/:(.*?);/) || [, "application/octet-stream"])[1];
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let j = 0; j < bin.length; j++) bytes[j] = bin.charCodeAt(j);

        const filename = doc.file || (doc.title || "document") + ".pdf";
        const path = storagePathFor(doc.supplier_id, doc.id, filename);
        const { error: upErr } = await supabase.storage.from(VENDOR_DOCS_BUCKET)
          .upload(path, new Blob([bytes], { type: mime }), { contentType: mime, upsert: true });
        if (upErr) throw upErr;

        const { data: back, error: dlErr } = await supabase.storage.from(VENDOR_DOCS_BUCKET).download(path);
        if (dlErr) throw dlErr;
        const stored = new Uint8Array(await back.arrayBuffer());
        if (stored.length !== bytes.length) throw new Error(`size mismatch ${bytes.length} vs ${stored.length}`);
        for (let j = 0; j < bytes.length; j++) if (stored[j] !== bytes[j]) throw new Error("byte mismatch at " + j);

        moved[doc.id] = path;
      } catch (err) {
        failures.push((doc.title || doc.id) + ": " + (err.message || err));
      }
    }
    if (Object.keys(moved).length || dropIds.length) onMoved(moved, dropIds);
    setProgress("");
    setResult({ moved: Object.keys(moved).length, dropped: dropIds.length, failures });
    setRunning(false);
  };

  if (!inlined.length && !result) return null;
  return (
    <div style={{ position: "relative" }}>
      <button onClick={run} disabled={running}
        title={inlined.length + " documents are still stored inline in the database row. Move them to the private bucket."}
        style={{ ...ghostBtn(C, C.yellow), borderColor: C.yellow + "66", cursor: running ? "wait" : "pointer" }}>
        {running ? "Moving " + progress + "…" : "↷ Move " + inlined.length + " files to Storage"}
      </button>
      {result && (
        <div style={{ position: "absolute", top: "110%", right: 0, zIndex: 60, background: C.modalBg,
                      border: "1px solid " + C.borderLight, borderRadius: 4, padding: 10, width: 280, fontSize: 12, lineHeight: 1.5 }}>
          <div style={{ color: C.green }}>{result.moved} moved to the bucket</div>
          {result.dropped > 0 && <div style={{ color: C.muted }}>{result.dropped} dropped — vendor no longer exists</div>}
          {result.failures.length > 0 && (
            <div style={{ color: C.red, marginTop: 4 }}>
              {result.failures.length} failed (inline copy kept):
              {result.failures.slice(0, 3).map((f, i) => <div key={i} style={{ fontSize: 12 }}>{f}</div>)}
            </div>
          )}
          <button onClick={() => setResult(null)} style={{ marginTop: 6, fontSize: 12, background: "transparent", border: "1px solid " + C.borderLight, color: C.muted, borderRadius: 3, padding: "2px 8px", cursor: "pointer" }}>Close</button>
        </div>
      )}
    </div>
  );
}

function MirrorToDriveButton({ C, data, onMirrored, onFoldersCreated, supabase }) {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState("");
  const [result, setResult] = useState(null);

  const supplierById = Object.fromEntries((data.suppliers || []).map((s) => [s.id, s]));
  const pending = (data.documents || []).filter(
    (d) => !d.drive_file_id && (d.storage_path || String(d.url || "").startsWith("data:"))
  );

  const run = async () => {
    setRunning(true); setResult(null);
    const map = {};
    const skipped = [];
    let failed = 0;

    const folders = {};
    const needFolder = [...new Set(pending.map(d => d.supplier_id))]
      .map(id => supplierById[id]).filter(s => s && !s.drive_folder_id);
    if (needFolder.length) {
      const parentId = extractFolderId(localStorage.getItem(LS_VENDORS_PARENT) || "");
      if (parentId) {
        setProgress(`finding ${needFolder.length} Drive folder${needFolder.length === 1 ? "" : "s"}…`);
        try {
          const j = await requestFolderSync(parentId, needFolder, data.suppliers || []);
          const mapping = {};
          (j.results || []).forEach(r => { if (!r.error && r.folder_id) { folders[r.supplier_id] = r.folder_id; mapping[r.supplier_id] = r.folder_id; } });
          if (Object.keys(mapping).length) onFoldersCreated?.(mapping);
        } catch (e) {
          console.error("folder sync during mirror failed:", e);
        }
      }
    }

    const byPath = {};
    (data.documents || []).forEach(d => { if (d.storage_path && d.drive_file_id) byPath[d.storage_path] = d.drive_file_id; });

    for (let i = 0; i < pending.length; i++) {
      const doc = pending[i];
      setProgress(`${i + 1} / ${pending.length} — ${doc.title || doc.file || doc.id}`);
      if (doc.storage_path && byPath[doc.storage_path]) { map[doc.id] = byPath[doc.storage_path]; continue; }
      const sup = supplierById[doc.supplier_id];
      const folderId = folders[doc.supplier_id] || sup?.drive_folder_id;
      if (!folderId) { skipped.push(sup?.name || doc.supplier_id || doc.title || doc.id); continue; }
      try {
        let blob;
        if (doc.storage_path) {
          blob = await downloadVendorDoc(supabase, doc.storage_path);
        } else {
          const [head, b64] = String(doc.url).split(",");
          const mime = (head.match(/:(.*?);/) || [, "application/octet-stream"])[1];
          const bin = atob(b64);
          const arr = new Uint8Array(bin.length);
          for (let j = 0; j < bin.length; j++) arr[j] = bin.charCodeAt(j);
          blob = new Blob([arr], { type: mime });
        }
        const driveId = await mirrorToDrive({
          blob, filename: doc.file || (doc.title || "document") + ".pdf",
          mime: blob.type, driveFolderId: folderId,
        });
        if (driveId) { map[doc.id] = driveId; if (doc.storage_path) byPath[doc.storage_path] = driveId; } else failed++;
      } catch { failed++; }
    }
    if (Object.keys(map).length) onMirrored(map);
    setProgress("");
    setResult({ done: Object.keys(map).length, failed, skipped });
    setRunning(false);
  };

  if (!pending.length && !result) return null;
  return (
    <div style={{ position: "relative" }}>
      <button onClick={run} disabled={running}
        title={"Copy documents into each vendor's Drive folder as the archive copy. " + pending.length + " not yet mirrored."}
        style={{ ...ghostBtn(C, running ? C.muted : C.text), cursor: running ? "wait" : "pointer" }}>
        {running ? "Mirroring… " + progress : "☁ Mirror " + pending.length + " to Drive"}
      </button>
      {result && (
        <div style={{ position: "absolute", top: "110%", right: 0, zIndex: 60, background: C.modalBg,
                      border: "1px solid " + C.borderLight, borderRadius: 4, padding: 10, width: 260, fontSize: 12, lineHeight: 1.5 }}>
          <div style={{ color: C.green }}>{result.done} mirrored to Drive</div>
          {result.failed > 0 && <div style={{ color: C.red }}>{result.failed} failed — press again to retry</div>}
          {result.skipped.length > 0 && (
            <div style={{ color: C.yellow, marginTop: 4 }}>
              {result.skipped.length} skipped — couldn't make a Drive folder for {[...new Set(result.skipped)].join(", ")}.
              {" "}Open <strong>Sync to Drive</strong> and paste the vendors parent folder URL, then press this again.
            </div>
          )}
          <button onClick={() => setResult(null)} style={{ marginTop: 6, fontSize: 12, background: "transparent", border: "1px solid " + C.borderLight, color: C.muted, borderRadius: 3, padding: "2px 8px", cursor: "pointer" }}>Close</button>
        </div>
      )}
    </div>
  );
}

function SyncVendorFoldersButton({ C, suppliers, onSyncDone }) {
  const [open, setOpen] = useState(false);
  const [parentUrl, setParentUrl] = useState(() => localStorage.getItem(LS_VENDORS_PARENT) || "");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [err, setErr] = useState("");
  const [unused, setUnused] = useState(null);
  const [trashSel, setTrashSel] = useState(new Set());
  const [trashing, setTrashing] = useState(false);

  const parentFolderId = extractFolderId(parentUrl);
  const activeSuppliers = (suppliers || []).filter((s) => !s.inactive);

  const sync = async () => {
    if (!parentFolderId) { setErr("Paste a Drive folder URL first"); return; }
    setLoading(true); setErr(""); setResult(null);
    try {
      localStorage.setItem(LS_VENDORS_PARENT, parentUrl);
      const r = await authFetch("/.netlify/functions/drive", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sync_supplier_folders",
          parent_folder_id: parentFolderId,
          suppliers: activeSuppliers.map((s) => ({ id: s.id, name: s.name, drive_folder_id: s.drive_folder_id })),
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error([j.error, j.detail].filter(Boolean).join(" — "));
      setResult(j);
      const mapping = {};
      (j.results || []).forEach((r) => { if (!r.error && r.folder_id) mapping[r.supplier_id] = r.folder_id; });
      if (Object.keys(mapping).length) onSyncDone?.(mapping);
    } catch (e) { setErr(e.message); }
    finally { setLoading(false); }
  };

  const findUnused = async () => {
    if (!parentFolderId) { setErr("Paste a Drive folder URL first"); return; }
    setErr(""); setUnused(null); setTrashSel(new Set());
    try {
      const r = await authFetch("/.netlify/functions/drive", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "list_unused_folders",
          parent_folder_id: parentFolderId,
          keep_names: activeSuppliers.map((s) => s.name),
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error([j.error, j.detail].filter(Boolean).join(" — "));
      setUnused(j);
      setTrashSel(new Set((j.unused || []).map((f) => f.id)));
    } catch (e) { setErr(e.message); }
  };

  const trashSelected = async () => {
    if (!trashSel.size) return;
    if (!confirm(`Trash ${trashSel.size} folder${trashSel.size === 1 ? "" : "s"}?\n\nRecoverable from Drive trash for 30 days.`)) return;
    setTrashing(true); setErr("");
    try {
      const r = await authFetch("/.netlify/functions/drive", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "trash_folders", file_ids: Array.from(trashSel) }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error([j.error, j.detail].filter(Boolean).join(" — "));
      setUnused((u) => u ? ({ ...u, unused: u.unused.filter((f) => !trashSel.has(f.id)) }) : u);
      setTrashSel(new Set());
    } catch (e) { setErr(e.message); }
    finally { setTrashing(false); }
  };

  return (
    <>
      <button onClick={() => { setOpen(true); setResult(null); setErr(""); setUnused(null); }}
        title="Link each supplier to its Drive folder under a folder you choose (finds folders, never makes them)"
        style={ghostBtn(C)}>
        ↗ Sync to Drive
      </button>
      {open && (
        <div onClick={() => setOpen(false)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <div onClick={(e) => e.stopPropagation()}
            style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: 20, width: 540, maxHeight: "85vh", overflowY: "auto", fontFamily: "'Inter','Inter',sans-serif" }}>
            <div style={{ fontSize: 14.5, fontWeight: 700, color: C.text, marginBottom: 6 }}>Sync supplier folders to Drive</div>
            <MoreInfo style={{ fontSize: 13, color: C.muted, lineHeight: 1.5, marginBottom: 14 }}>
              For each {activeSuppliers.length} active supplier, finds the folder by that name under the parent below (capitals and accents don't matter) and links it to the card. It never makes a folder — a supplier with none is listed so you can make it in Drive.
            </MoreInfo>

            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 12, color: C.muted, fontWeight: 600, marginBottom: 4 }}>Parent folder (paste Drive URL)</div>
              <input
                value={parentUrl}
                onChange={(e) => setParentUrl(e.target.value)}
                placeholder="https://drive.google.com/drive/folders/…"
                style={{ width: "100%", background: C.inputBg, border: `1px solid ${parentFolderId ? C.green + "60" : C.borderLight}`, color: C.text, borderRadius: 4, padding: "7px 9px", fontSize: 13, fontFamily: "JetBrains Mono, monospace", outline: "none", boxSizing: "border-box" }}/>
              {parentFolderId
                ? <div style={{ fontSize: 12, color: "#4ECDC4", marginTop: 4 }}>{`✓ Folder ID detected: ${parentFolderId}`}</div>
                : <MoreInfo style={{ fontSize: 12, color: C.muted, marginTop: 4 }}>Open the folder in Drive, copy the URL from the address bar.</MoreInfo>}
            </div>

            {err && <div style={{ fontSize: 13, color: "#FF6B6B", marginBottom: 10, lineHeight: 1.5 }}>{err}</div>}

            {result && (() => {
              const missing = (result.results || []).filter((r) => r.status === "missing").length;
              const linked  = (result.results || []).filter((r) => r.status === "linked").length;
              const exists  = (result.results || []).filter((r) => r.status === "exists").length;
              const parentUrl = `https://drive.google.com/drive/folders/${result.parent_folder_id}`;
              return (
                <div style={{ marginBottom: 12 }}>
                  <div style={{ background: "rgba(78,205,196,0.12)", border: "1px solid #4ECDC4", borderRadius: 6, padding: "12px 14px", marginBottom: 8 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                      <span style={{ fontSize: 16, color: "#4ECDC4" }}>✓</span>
                      <span style={{ fontSize: 14.5, fontWeight: 700, color: C.text }}>
                        Linked {result.synced} supplier folder{result.synced === 1 ? "" : "s"}
                        {result.errors ? ` · ${result.errors} errored` : ""}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: C.muted, marginLeft: 24, lineHeight: 1.5 }}>
                      {missing > 0 && <>○ {missing} with no folder in Drive </>}
                      {linked  > 0 && <>↪ {linked} linked to existing </>}
                      {exists  > 0 && <>· {exists} already in place </>}
                    </div>
                    <a href={parentUrl} target="_blank" rel="noreferrer" style={{ display: "inline-block", marginTop: 6, marginLeft: 24, fontSize: 13, color: "#4ECDC4", fontWeight: 600, textDecoration: "none" }}>
                      Open parent folder in Drive ↗
                    </a>
                  </div>
                  <details style={{ fontSize: 13, color: C.muted }}>
                    <summary style={{ cursor: "pointer", padding: "2px 0", fontSize: 12, fontWeight: 600 }}>
                      Per-supplier details
                    </summary>
                    <div style={{ background: C.inputBg, borderRadius: 4, padding: 10, marginTop: 6, maxHeight: 220, overflowY: "auto" }}>
                      {result.results?.map((r) => (
                        <div key={r.supplier_id} style={{ fontSize: 12, color: r.error ? "#FF6B6B" : C.muted, padding: "2px 0" }}>
                          {r.error ? `✕ ${r.name}: ${r.error}` : r.status === "missing" ? `○ ${r.name} — no folder in Drive` : `${r.status === "exists" ? "·" : "↪"} ${r.name}`}
                        </div>
                      ))}
                    </div>
                  </details>
                </div>
              );
            })()}

            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 10 }}>
              <button onClick={findUnused} disabled={!parentFolderId} style={{ background: "transparent", color: C.muted, border: `1px solid ${C.borderLight}`, borderRadius: 4, padding: "5px 12px", fontSize: 12, cursor: "pointer", fontFamily: "inherit", opacity: parentFolderId ? 1 : 0.5 }}>
                Find non-supplier folders
              </button>
              <div style={{ display: "flex", gap: 6 }}>
                <button onClick={() => setOpen(false)} style={{ background: "transparent", color: C.muted, border: `1px solid ${C.borderLight}`, borderRadius: 4, padding: "5px 12px", fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>Close</button>
                <button onClick={sync} disabled={loading || !parentFolderId}
                  style={{ background: C.accent, color: C.accentOn, border: "none", borderRadius: 4, padding: "5px 14px", fontSize: 13, fontWeight: 600, cursor: loading ? "wait" : "pointer", opacity: (loading || !parentFolderId) ? 0.5 : 1, fontFamily: "inherit" }}>
                  {loading ? "Syncing…" : "Sync"}
                </button>
              </div>
            </div>

            {unused && (
              <div style={{ borderTop: `1px solid ${C.border}`, marginTop: 10, paddingTop: 12 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: C.text, marginBottom: 6 }}>
                  {unused.unused.length} folder{unused.unused.length === 1 ? "" : "s"} under parent that aren't in your supplier list
                </div>
                {unused.unused.length === 0 ? (
                  <div style={{ fontSize: 13, color: C.muted, fontStyle: "italic" }}>Nothing to clean up.</div>
                ) : (
                  <>
                    <div style={{ maxHeight: 220, overflowY: "auto", background: C.inputBg, borderRadius: 4, padding: 6, marginBottom: 8 }}>
                      {unused.unused.map((f) => (
                        <label key={f.id} style={{ display: "flex", alignItems: "center", gap: 6, padding: "3px 4px", fontSize: 13, color: C.text, cursor: "pointer" }}>
                          <input type="checkbox" checked={trashSel.has(f.id)} onChange={() => setTrashSel((s) => { const n = new Set(s); n.has(f.id) ? n.delete(f.id) : n.add(f.id); return n; })}/>
                          <span style={{ flex: 1 }}>{f.name}</span>
                          <span style={{ fontSize: 12, color: C.muted }}>{(f.modifiedTime || "").slice(0, 10)}</span>
                        </label>
                      ))}
                    </div>
                    <button onClick={trashSelected} disabled={!trashSel.size || trashing} style={{ background: "#FF6B6B", color: "#fff", border: "none", borderRadius: 4, padding: "5px 14px", fontSize: 13, fontWeight: 600, cursor: trashing ? "wait" : "pointer", opacity: (trashSel.size && !trashing) ? 1 : 0.5, fontFamily: "inherit" }}>
                      {trashing ? "Trashing…" : `Trash ${trashSel.size} selected`}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
