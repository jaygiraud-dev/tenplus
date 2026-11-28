import { useCallback, useEffect, useState } from "react";
import { SECTIONS, ROLE_ORDER, sectionsOf, toggleSection, memberErrors, normEmail } from "../lib/teamAccess";

// Team & access (the account menu, for whoever's role can manage the team — Dylan, the super admin).
// Who is on the team and their role (app_users), and what each role can open (app_roles).
// Every change saves at once; the database refuses anyone else's writes and keeps one super admin.
export default function TeamAccess({ C, supabase, me, onClose }) {
  const [team, setTeam] = useState([]);
  const [roles, setRoles] = useState([]);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState({ email: "", name: "", role: "admin" });

  const load = useCallback(async () => {
    const [u, r] = await Promise.all([
      supabase.from("app_users").select("email,name,person,role,created_at").order("created_at"),
      supabase.from("app_roles").select("role,label,rank,sections,can_manage_team,updated_by,updated_at").order("rank", { ascending: false }),
    ]);
    if (u.error || r.error) setErr((u.error || r.error).message);
    setTeam(u.data || []);
    setRoles((r.data || []).sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role)));
  }, [supabase]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const saved = (msg) => { setErr(""); setNote(msg); setTimeout(() => setNote(""), 2500); };
  const fail = (e) => { setErr(e?.message || String(e)); load(); };

  const setRole = async (email, role) => {
    setTeam((t) => t.map((x) => (x.email === email ? { ...x, role } : x)));
    const { error } = await supabase.from("app_users").update({ role }).eq("email", email);
    error ? fail(error) : saved("Saved");
  };
  const setName = async (email, name) => {
    const { error } = await supabase.from("app_users").update({ name: name.trim() }).eq("email", email);
    error ? fail(error) : saved("Saved");
  };
  const remove = async (m) => {
    if (!window.confirm(`Take ${m.name || m.email} off the team? They won't be able to sign in or see anything. Their account stays, so adding them back lets them in again.`)) return;
    const { error } = await supabase.from("app_users").delete().eq("email", m.email);
    error ? fail(error) : (saved("Removed"), load());
  };
  const add = async () => {
    const problems = memberErrors(draft, team);
    if (problems.length) return setErr(problems.join(" · "));
    const name = draft.name.trim();
    const person = (name.split(/\s+/)[0] || normEmail(draft.email).split("@")[0]).toLowerCase().replace(/[^a-z0-9]/g, "");
    const { error } = await supabase.from("app_users").insert({ email: normEmail(draft.email), name, person, role: draft.role });
    if (error) return fail(error);
    setDraft({ email: "", name: "", role: "admin" });
    saved("Added — they can now press \"Create an account\" on the sign-in screen with that email");
    load();
  };
  const updateRole = async (role, patch) => {
    setRoles((rs) => rs.map((r) => (r.role === role ? { ...r, ...patch } : r)));
    const { error } = await supabase.from("app_roles").update(patch).eq("role", role);
    error ? fail(error) : saved("Saved");
  };

  const label = (k) => roles.find((r) => r.role === k)?.label || k;
  const card = { background: C.card, border: "1px solid " + C.border, borderRadius: 12, padding: 14 };
  const input = { padding: "8px 10px", borderRadius: 8, border: "1px solid " + C.border, background: C.inputBg || C.card, color: C.text, font: "inherit", fontSize: 14, minWidth: 0 };
  const h = { fontSize: 17, fontWeight: 800, margin: "0 0 10px" };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 2000, background: "rgba(0,0,0,0.5)", display: "flex", justifyContent: "center", alignItems: "flex-start", padding: "40px 16px", overflowY: "auto" }}>
      <div role="dialog" aria-label="Team and access" onClick={(e) => e.stopPropagation()} className="tv-enter"
        style={{ width: "min(760px, 100%)", background: C.bg, color: C.text, borderRadius: 16, border: "1px solid " + C.border, boxShadow: C.shadowLoud || C.shadow, padding: 20, display: "grid", gap: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 24, fontWeight: 800 }}>Team &amp; access</div>
            <div style={{ fontSize: 13, color: C.muted }}>Signed in as {me?.name || me?.email} · {label(me?.role)}{note && <span style={{ color: C.tealText || C.teal, fontWeight: 700 }}> · {note}</span>}</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", color: C.muted, fontSize: 20, cursor: "pointer" }}>✕</button>
        </div>
        {err && (
          <div role="alert" style={{ display: "flex", gap: 10, alignItems: "flex-start", background: C.roseTint || C.card, border: "1px solid " + (C.roseLine || C.border), color: C.text, borderRadius: 10, padding: "8px 12px", fontSize: 13.5 }}>
            <span style={{ flex: 1 }}>{err}</span>
            <button type="button" onClick={() => setErr("")} aria-label="Dismiss" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer" }}>✕</button>
          </div>
        )}

        <section style={card}>
          <h3 style={h}>The team</h3>
          <div style={{ display: "grid", gap: 8 }}>
            {team.map((m) => (
              <div key={m.email} style={{ display: "grid", gridTemplateColumns: "minmax(110px,1fr) minmax(160px,1.6fr) 150px 32px", gap: 8, alignItems: "center" }}>
                <input defaultValue={m.name} placeholder="Name" aria-label={"Name for " + m.email} onBlur={(e) => e.target.value.trim() !== (m.name || "") && setName(m.email, e.target.value)} style={input} />
                <div style={{ fontSize: 13.5, color: C.text2 || C.text, overflow: "hidden", textOverflow: "ellipsis" }} title={m.email}>{m.email}{normEmail(m.email) === normEmail(me?.email) && <span style={{ color: C.muted }}> · you</span>}</div>
                <select value={m.role} onChange={(e) => setRole(m.email, e.target.value)} aria-label={"Role for " + m.email} style={input}>
                  {roles.map((r) => <option key={r.role} value={r.role}>{r.label}</option>)}
                </select>
                <button type="button" onClick={() => remove(m)} title="Take off the team" aria-label={"Remove " + m.email} style={{ background: "none", border: "none", color: C.muted, fontSize: 16, cursor: "pointer" }}>✕</button>
              </div>
            ))}
          </div>
          <div style={{ borderTop: "1px solid " + C.border, marginTop: 12, paddingTop: 12, display: "grid", gridTemplateColumns: "minmax(110px,1fr) minmax(160px,1.6fr) 150px auto", gap: 8, alignItems: "center" }}>
            <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Name" style={input} />
            <input value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} onKeyDown={(e) => e.key === "Enter" && add()} placeholder="Email they'll sign in with" type="email" style={input} />
            <select value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })} style={input}>
              {roles.map((r) => <option key={r.role} value={r.role}>{r.label}</option>)}
            </select>
            <button type="button" onClick={add} style={{ padding: "8px 14px", borderRadius: 8, border: "none", background: C.accent, color: C.accentOn, font: "inherit", fontSize: 14, fontWeight: 700, cursor: "pointer" }}>Add to team</button>
          </div>
          <div style={{ fontSize: 12.5, color: C.muted, marginTop: 8 }}>Someone added here opens the site, presses "New here? Create an account" and chooses their own password. Only emails on this list can make an account or see anything.</div>
        </section>

        <section style={card}>
          <h3 style={h}>What each role can open</h3>
          <div style={{ overflowX: "auto" }}>
            <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13.5 }}>
              <thead>
                <tr>
                  <th style={{ textAlign: "left", padding: "6px 8px", color: C.muted, fontWeight: 700 }}>Role</th>
                  {SECTIONS.map((s) => <th key={s.k} style={{ padding: "6px 6px", color: C.muted, fontWeight: 700, whiteSpace: "nowrap" }}>{s.label}</th>)}
                  <th style={{ padding: "6px 6px", color: C.muted, fontWeight: 700, whiteSpace: "nowrap" }}>Manages team</th>
                </tr>
              </thead>
              <tbody>
                {roles.map((r) => {
                  const locked = r.role === "super_admin";
                  const open = sectionsOf(r);
                  return (
                    <tr key={r.role} style={{ borderTop: "1px solid " + C.border }}>
                      <td style={{ padding: "8px", fontWeight: 700, whiteSpace: "nowrap" }}>{r.label}{locked && <div style={{ fontSize: 12, color: C.muted, fontWeight: 500 }}>always everything</div>}</td>
                      {SECTIONS.map((s) => (
                        <td key={s.k} style={{ textAlign: "center", padding: 6 }}>
                          <input type="checkbox" checked={open.includes(s.k)} disabled={locked} aria-label={`${r.label} can open ${s.label}`}
                            onChange={() => updateRole(r.role, { sections: toggleSection(r.sections, s.k) })} style={{ width: 18, height: 18, cursor: locked ? "default" : "pointer" }} />
                        </td>
                      ))}
                      <td style={{ textAlign: "center", padding: 6 }}>
                        <input type="checkbox" checked={locked || !!r.can_manage_team} disabled={locked} aria-label={`${r.label} can manage the team`}
                          onChange={(e) => updateRole(r.role, { can_manage_team: e.target.checked })} style={{ width: 18, height: 18, cursor: locked ? "default" : "pointer" }} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{ fontSize: 12.5, color: C.muted, marginTop: 8, lineHeight: 1.5 }}>
            A section someone's role can't open is hidden from their menu. Everyone on the team can still see the data behind it through Claude or the database, so treat this as tidiness, not a lock on secrets. "Manages team" lets that role use this screen. The team always keeps at least one super admin.
          </div>
        </section>
      </div>
    </div>
  );
}
