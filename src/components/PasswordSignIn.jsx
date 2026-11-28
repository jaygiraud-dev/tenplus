import { useState } from "react";
import { supabase } from "../lib/supabase";
import { accountError, normEmail } from "../lib/teamAccess";

// Email + password sign-in, and "Create account" for someone on the team who has none yet
// (the database checks the email is on the team: create_team_account in supabase/team-access.sql).
// colors: { text, muted, field, border, accent, accentOn, error }
export default function PasswordSignIn({ colors: K, width = 300 }) {
  const [mode, setMode] = useState("signin"); // signin | create
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const creating = mode === "create";

  const submit = async (e) => {
    e.preventDefault();
    setErr("");
    const em = normEmail(email);
    if (creating && pw !== pw2) return setErr("The two passwords don't match.");
    setBusy(true);
    try {
      if (creating) {
        const { error } = await supabase.rpc("create_team_account", { p_email: em, p_password: pw });
        if (error) { setErr(accountError(error.message)); return; }
      }
      const { error } = await supabase.auth.signInWithPassword({ email: em, password: pw });
      if (error) setErr(accountError(error.message));
    } finally { setBusy(false); }
  };

  const field = { width: "100%", boxSizing: "border-box", padding: "11px 13px", borderRadius: 8, border: "1px solid " + K.border, background: K.field, color: K.text, font: "inherit", fontSize: 16 };
  const swap = () => { setMode(creating ? "signin" : "create"); setErr(""); setPw2(""); };
  return (
    <form onSubmit={submit} style={{ display: "grid", gap: 10, width: "100%", maxWidth: width }}>
      {creating && <div style={{ color: K.muted, fontSize: 13.5, lineHeight: 1.45, textAlign: "center" }}>Use the email you were added with, and choose a password.</div>}
      <input type="email" placeholder="Email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required style={field} />
      <input type="password" placeholder={creating ? "Choose a password (8+ characters)" : "Password"} autoComplete={creating ? "new-password" : "current-password"} value={pw} onChange={(e) => setPw(e.target.value)} required minLength={creating ? 8 : undefined} style={field} />
      {creating && <input type="password" placeholder="Password again" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} required style={field} />}
      {err && <div role="alert" style={{ color: K.error, fontSize: 13.5, lineHeight: 1.4 }}>{err}</div>}
      <button type="submit" disabled={busy} style={{ padding: "12px 16px", minHeight: 44, borderRadius: 8, border: "none", background: K.accent, color: K.accentOn, font: "inherit", fontSize: 15, fontWeight: 700, cursor: busy ? "default" : "pointer", opacity: busy ? 0.7 : 1 }}>
        {busy ? (creating ? "Creating your account…" : "Signing in…") : (creating ? "Create account" : "Sign in")}
      </button>
      <button type="button" onClick={swap} style={{ background: "none", border: "none", color: K.muted, font: "inherit", fontSize: 13.5, fontWeight: 600, cursor: "pointer", textDecoration: "underline", padding: 6 }}>
        {creating ? "I already have an account" : "New here? Create an account"}
      </button>
    </form>
  );
}
