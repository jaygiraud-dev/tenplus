import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { authFetch } from "../lib/authFetch";
import MoreInfo from "./MoreInfo";
import { PROFILE_GROUPS, SECRET_KEYS, maskValue } from "../lib/companyProfile";

const IMPORT_POLL_MS = 3000, IMPORT_MAX_MS = 120000;

export default function CompanyProfile({ C }) {
  const [vals, setVals] = useState(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(new Set());
  const [imp, setImp] = useState(null);
  const timers = useRef({});

  const load = async () => {
    const { data, error } = await supabase.from("company_profile").select("key,value");
    if (error) { setErr(error.message); return; }
    const v = Object.fromEntries((data || []).map((r) => [r.key, r.value]));
    try { setImp(v._import ? JSON.parse(v._import) : null); } catch { setImp(null); }
    setVals(v);
  };
  useEffect(() => { load(); }, []);

  const save = (key, value) => {
    clearTimeout(timers.current[key]);
    timers.current[key] = setTimeout(async () => {
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase.from("company_profile").upsert({ key, value, updated_at: new Date().toISOString(), updated_by: user?.email || null });
      if (error) setErr(error.message);
    }, 500);
  };
  const set = (key, value) => { setVals((v) => ({ ...v, [key]: value })); save(key, value); };

  const runImport = async () => {
    setImp({ state: "working" });
    try {
      const r = await authFetch("/.netlify/functions/forms-background", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "import_profile" }) });
      if (!r.ok && r.status !== 202) throw new Error(`Import didn't start (${r.status})`);
    } catch (e) { setImp({ state: "error", error: e.message }); return; }
    const started = Date.now();
    const poll = async () => {
      const { data } = await supabase.from("company_profile").select("value").eq("key", "_import").maybeSingle();
      let s = null; try { s = JSON.parse(data?.value || "null"); } catch {  }
      if (s && s.state !== "working" && new Date(s.at).getTime() >= started - 5000) { setImp(s); load(); return; }
      if (Date.now() - started > IMPORT_MAX_MS) { setImp({ state: "error", error: "Still reading — reopen the menu in a minute" }); return; }
      setTimeout(poll, IMPORT_POLL_MS);
    };
    setTimeout(poll, IMPORT_POLL_MS);
  };
  const dismissImport = async () => { setImp(null); await supabase.from("company_profile").delete().eq("key", "_import"); };

  const input = { width: "100%", padding: "5px 8px", background: C.inputBg, border: "1px solid " + C.borderLight, borderRadius: 4, color: C.text, fontSize: 13, fontFamily: "inherit", outline: "none", boxSizing: "border-box" };
  const v = vals || {};
  const bankMissing = !v.bank_account_number || !v.bank_routing_number;

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: C.accent }}>Company profile</span>
        <button onClick={() => setOpen((o) => !o)} style={{ background: "none", border: "none", color: C.accent, cursor: "pointer", fontSize: 12.5, fontWeight: 700, fontFamily: "inherit" }}>{open ? "Close" : "Edit"}</button>
      </div>
      <MoreInfo style={{ color: C.muted, marginBottom: 8 }}>
        <div style={{ fontSize: 12, color: C.muted, lineHeight: 1.45, marginBottom: 8 }}>Everything vendor forms ask about us. Mail fills incoming PDF forms from it (never a signature or date). Saves as you type. Account and routing numbers stay masked until you press Show, and are never sent to a model, Slack or chat.</div>
      </MoreInfo>
      {err && <div style={{ fontSize: 12.5, color: C.rose || "#FF6B6B", marginBottom: 8 }}>{err}</div>}

      {!vals ? <div style={{ fontSize: 12.5, color: C.muted }}>Reading…</div> : !open ? (
        <div style={{ padding: "10px 12px", background: C.bg, borderRadius: 6, fontSize: 12.5, color: C.muted, lineHeight: 1.7 }}>
          {v.legal_name && <div style={{ fontWeight: 700, color: C.text }}>{v.legal_name}{v.dba ? `, DBA ${v.dba}` : ""}</div>}
          {v.address && <div>{v.address}</div>}
          {(v.city || v.state || v.zip) && <div>{[v.city, v.state, v.zip].filter(Boolean).join(", ")}</div>}
          {v.ein && <div>EIN {v.ein}</div>}
          <div style={{ marginTop: 4, color: bankMissing ? (C.amber || C.yellow) : C.muted }}>{bankMissing ? "Bank details not filled yet" : `${v.bank_name || "Bank"} · account ${maskValue(v.bank_account_number)}`}</div>
        </div>
      ) : (
        <div>
          {PROFILE_GROUPS.map((g) => (
            <div key={g.key} style={{ marginBottom: 6 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, margin: "12px 0 8px", paddingTop: 10, borderTop: "1px solid " + C.border }}>{g.label}</div>
              {g.fields.map((f) => {
                const secret = SECRET_KEYS.has(f.key) && !shown.has(f.key);
                return (
                  <label key={f.key} style={{ display: "block", marginBottom: 8 }}>
                    <span style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: C.muted, fontWeight: 600, marginBottom: 2 }}>
                      {f.label}
                      {SECRET_KEYS.has(f.key) && v[f.key] && <button type="button" onClick={() => setShown((s) => { const n = new Set(s); n.has(f.key) ? n.delete(f.key) : n.add(f.key); return n; })}
                        style={{ background: "none", border: "none", color: C.accent, cursor: "pointer", fontSize: 12, fontWeight: 700, padding: 0, fontFamily: "inherit" }}>{shown.has(f.key) ? "Hide" : "Show"}</button>}
                    </span>
                    {secret && v[f.key]
                      ? <input readOnly value={maskValue(v[f.key])} onFocus={() => setShown((s) => new Set(s).add(f.key))} aria-label={f.label} style={input} />
                      : f.multiline
                        ? <textarea value={v[f.key] || ""} onChange={(e) => set(f.key, e.target.value)} aria-label={f.label} rows={4} style={{ ...input, resize: "vertical", lineHeight: 1.4 }} />
                        : <input value={v[f.key] || ""} onChange={(e) => set(f.key, e.target.value)} aria-label={f.label} autoComplete="off" spellCheck={false} style={input} />}
                  </label>
                );
              })}
            </div>
          ))}
        </div>
      )}

      <div style={{ marginTop: 10 }}>
        <button onClick={runImport} disabled={imp?.state === "working"}
          style={{ width: "100%", padding: "6px 10px", background: "transparent", color: C.accent, border: "1px solid " + C.accent, borderRadius: 4, fontSize: 12.5, fontWeight: 700, cursor: imp?.state === "working" ? "wait" : "pointer", fontFamily: "inherit" }}>
          {imp?.state === "working" ? "Reading the credit application…" : "Import from the signed Victoria Dale credit application"}
        </button>
        {imp && imp.state !== "working" && (
          <div style={{ display: "flex", gap: 6, alignItems: "flex-start", marginTop: 6, fontSize: 12.5, color: imp.state === "error" ? (C.rose || "#FF6B6B") : C.muted, lineHeight: 1.4 }}>
            <span style={{ flex: 1 }}>{imp.state === "error" ? `Import failed — ${imp.error}` : imp.filled?.length ? `Filled ${imp.filled.length} blank field${imp.filled.length === 1 ? "" : "s"} from ${imp.title || "the credit application"} — check them above.` : "Nothing new — every field it found was already filled."}</span>
            <button onClick={dismissImport} aria-label="Dismiss" style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", fontSize: 13, padding: 0 }}>✕</button>
          </div>
        )}
      </div>
    </div>
  );
}
