import { useEffect, useMemo, useState } from "react";
import { supabase as defaultSupabase } from "../lib/supabase";
import MoreInfo from "./MoreInfo";


const PRIORITY = {
  low:    { label: "Low",    color: "#7B8CDE" },
  medium: { label: "Medium", color: "#E2F74B" },
  high:   { label: "High",   color: "#D7262B" },
};
const STATUS = {
  open:        { label: "Open",        color: "#E2F74B" },
  in_progress: { label: "In Progress", color: "#7B61FF" },
  done:        { label: "Done",        color: "#22C55E" },
  declined:    { label: "Declined",    color: "#6A6A7A" },
};
const STATUS_ORDER = ["open", "in_progress", "done", "declined"];

const fmtDate = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
};

function Chip({ map, value, C }) {
  const o = map[value];
  if (!o) return <span style={{ color: C.muted, fontSize: 13 }}>—</span>;
  return (
    <span style={{ background: o.color + "22", color: o.color, border: `1px solid ${o.color}55`, borderRadius: 4, padding: "2px 9px", fontSize: 13, fontWeight: 600, whiteSpace: "nowrap" }}>
      {o.label}
    </span>
  );
}

export default function ChangeRequests({ C, supabase = defaultSupabase, currentUser }) {
  const [rows, setRows]       = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState("");
  const [filter, setFilter]   = useState("active");

  const [title, setTitle]       = useState("");
  const [body, setBody]         = useState("");
  const [area, setArea]         = useState("");
  const [priority, setPriority] = useState("medium");
  const [saving, setSaving]     = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const { data, error: err } = await supabase.from("change_requests").select("*").order("created_at", { ascending: false });
      if (cancelled) return;
      if (err) setError(err.message);
      else setRows(data || []);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [supabase]);

  const submit = async () => {
    const t = title.trim();
    if (!t || saving) return;
    setSaving(true);
    const row = {
      title: t,
      body: body.trim() || null,
      area: area.trim() || null,
      priority,
      status: "open",
      requested_by: currentUser || null,
    };
    const { data, error: err } = await supabase.from("change_requests").insert(row).select().single();
    setSaving(false);
    if (err) { setError("Couldn't submit: " + err.message); return; }
    setRows((prev) => [data, ...prev]);
    setTitle(""); setBody(""); setArea(""); setPriority("medium");
  };

  const cycleStatus = async (r) => {
    const idx = STATUS_ORDER.indexOf(r.status);
    const next = STATUS_ORDER[(idx + 1) % STATUS_ORDER.length];
    setRows((prev) => prev.map((x) => x.id === r.id ? { ...x, status: next } : x));
    const { error: err } = await supabase.from("change_requests").update({ status: next, updated_at: new Date().toISOString() }).eq("id", r.id);
    if (err) { setError("Couldn't update: " + err.message); setRows((prev) => prev.map((x) => x.id === r.id ? r : x)); }
  };

  const remove = async (id) => {
    if (!confirm("Delete this request?")) return;
    const prev = rows;
    setRows((p) => p.filter((x) => x.id !== id));
    const { error: err } = await supabase.from("change_requests").delete().eq("id", id);
    if (err) { setError("Couldn't delete: " + err.message); setRows(prev); }
  };

  const visible = useMemo(() => {
    if (filter === "all") return rows;
    if (filter === "done") return rows.filter((r) => r.status === "done" || r.status === "declined");
    return rows.filter((r) => r.status === "open" || r.status === "in_progress");
  }, [rows, filter]);

  const openCount = rows.filter((r) => r.status === "open" || r.status === "in_progress").length;

  const iS = { background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 11px", color: C.text, fontSize: 14.5, width: "100%", boxSizing: "border-box", fontFamily: "inherit", outline: "none" };
  const lbl = { fontFamily: "JetBrains Mono, monospace", fontSize: 12, color: C.muted, marginBottom: 5, display: "block" };

  return (
    <div style={{ padding: "20px 24px 80px", margin: "0 auto" }}>
      <div style={{ marginBottom: 6 }}>
        <div style={{ fontFamily: "inherit", fontWeight: 800, fontSize: 24, color: C.text }}>Change Requests</div>
        <MoreInfo style={{ fontSize: 14, color: C.muted, marginTop: 4 }}>
          Ask for changes to the app — new features, fixes, tweaks. Hendra picks them up from here.
        </MoreInfo>
      </div>

      {error && (
        <div onClick={() => setError("")} style={{ padding: "8px 12px", background: "rgba(226,247,75,0.10)", color: "#D7262B", border: "1px solid rgba(226,247,75,0.4)", borderRadius: 6, margin: "12px 0", fontSize: 13.5, cursor: "pointer" }}>
          {error} · click to dismiss
        </div>
      )}

      {}
      <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: 16, margin: "16px 0 22px" }}>
        <span style={lbl}>New request</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What should change? (short title)"
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(); }}
          style={{ ...iS, marginBottom: 10, fontSize: 15 }} />
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} placeholder="Details — what you want, why, and where you see it (optional)"
          style={{ ...iS, marginBottom: 10, resize: "vertical", lineHeight: 1.5 }} />
        <div style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
          <div style={{ flex: "1 1 240px" }}>
            <span style={lbl}>Area (optional)</span>
            <input value={area} onChange={(e) => setArea(e.target.value)} placeholder="e.g. Content, Budget, Gantt…" style={iS} />
          </div>
          <div>
            <span style={lbl}>Priority</span>
            <div style={{ display: "flex", gap: 6 }}>
              {Object.keys(PRIORITY).map((k) => (
                <button key={k} onClick={() => setPriority(k)}
                  style={{ padding: "7px 12px", borderRadius: 6, border: `1px solid ${priority === k ? PRIORITY[k].color : C.border}`, background: priority === k ? PRIORITY[k].color + "22" : "transparent", color: priority === k ? PRIORITY[k].color : C.muted, fontSize: 13.5, fontWeight: 600, cursor: "pointer" }}>
                  {PRIORITY[k].label}
                </button>
              ))}
            </div>
          </div>
          <button onClick={submit} disabled={!title.trim() || saving}
            style={{ marginLeft: "auto", background: "#D7262B", color: "#fff", border: "none", borderRadius: 6, padding: "9px 18px", fontSize: 13.5, fontWeight: 700, cursor: title.trim() && !saving ? "pointer" : "default", opacity: title.trim() && !saving ? 1 : 0.5 }}>
            {saving ? "Submitting…" : "Submit request"}
          </button>
        </div>
      </div>

      {}
      <div style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 12 }}>
        {[{ k: "active", l: `Active (${openCount})` }, { k: "done", l: "Resolved" }, { k: "all", l: "All" }].map((f) => (
          <button key={f.k} onClick={() => setFilter(f.k)}
            style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 13, padding: "5px 12px", borderRadius: 999, border: `1px solid ${filter === f.k ? C.accent : C.border}`, background: filter === f.k ? C.accent + "22" : "transparent", color: filter === f.k ? C.accent : C.muted, cursor: "pointer", fontWeight: 600 }}>
            {f.l}
          </button>
        ))}
      </div>

      {}
      {loading ? (
        <div style={{ padding: 40, textAlign: "center", color: C.muted }}>Loading…</div>
      ) : visible.length === 0 ? (
        <div style={{ padding: 40, textAlign: "center", color: C.muted, fontSize: 14.5, fontStyle: "italic" }}>No requests here yet.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {visible.map((r) => (
            <div key={r.id} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: "13px 15px" }}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14.5, fontWeight: 600, color: C.text, lineHeight: 1.35 }}>{r.title}</div>
                  {r.body && <div style={{ fontSize: 14, color: C.muted, marginTop: 5, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{r.body}</div>}
                  <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 9, flexWrap: "wrap" }}>
                    <Chip map={PRIORITY} value={r.priority} C={C} />
                    {r.area && <span style={{ fontSize: 13, color: C.muted, background: C.bg, border: `1px solid ${C.borderLight || C.border}`, borderRadius: 4, padding: "2px 8px" }}>{r.area}</span>}
                    <span style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12.5, color: C.muted }}>
                      {r.requested_by ? r.requested_by.charAt(0).toUpperCase() + r.requested_by.slice(1) : "—"} · {fmtDate(r.created_at)}
                    </span>
                  </div>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end", flexShrink: 0 }}>
                  <button onClick={() => cycleStatus(r)} title="Click to advance status"
                    style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}>
                    <Chip map={STATUS} value={r.status} C={C} />
                  </button>
                  <button onClick={() => remove(r.id)} title="Delete"
                    style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 15, lineHeight: 1 }}>×</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
