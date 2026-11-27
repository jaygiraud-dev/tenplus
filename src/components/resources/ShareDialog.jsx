import { useEffect, useState } from "react";
import { Button, Pill } from "../ui";
import AddressInput from "../mail/AddressInput";
import { supabase } from "../../lib/supabase";
import { openCompose } from "../../lib/composeDock";
import { mailCall } from "../../lib/mailApi";
import { cachedBoot, putBoot } from "../../lib/mailCache";
import { parseAddresses, badAddresses } from "../../lib/mailbox";
import { shareEmail, defaultSubject, defaultNote } from "../../lib/resources";
import { createShares } from "../../lib/resourcesData";

export default function ShareDialog({ C, resources, currentUser, onClose, onShared }) {
  const [pages, setPages] = useState(resources);
  const [to, setTo] = useState("");
  const titles = pages.map((p) => p.title);
  const [subject, setSubject] = useState(() => defaultSubject(resources.map((r) => r.title)));
  const [note, setNote] = useState(() => defaultNote(resources.map((r) => r.title)));
  const [boot, setBoot] = useState(cachedBoot);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => { if (!boot) mailCall("boot").then((b) => setBoot(putBoot(b))).catch(() => {}); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const people = parseAddresses(to);
  const bad = badAddresses(to);
  const me = boot?.me || {};
  const mine = [...new Set([...(me.aliases || []), me.email].filter(Boolean).map((e) => e.toLowerCase()))];

  const write = async () => {
    setErr("");
    if (!pages.length) return setErr("Pick at least one page.");
    if (!people.length) return setErr("Add who it goes to.");
    if (bad.length) return setErr(`Check ${bad.join(", ")}`);
    setBusy(true);
    try {
      const out = await createShares(supabase, { recipients: people, resources: pages, origin: window.location.origin, by: currentUser || me.email || null });
      for (const p of out) {
        openCompose({
          key: `res-${p.batch_id}`,
          resourceBatch: p.batch_id,
          to: p.name ? `${p.name} <${p.email}>` : p.email,
          subject: subject.trim() || defaultSubject(titles),
          html: shareEmail({ name: p.name, email: p.email, note, items: p.items, signature: me.signature || "" }),
        }, { mine });
      }
      onShared(out.length);
    } catch (e) { setErr(e.message); setBusy(false); }
  };

  const field = { font: "inherit", fontSize: 15, color: C.text, background: C.inset, border: "1px solid " + C.border, borderRadius: 10, padding: "10px 12px", width: "100%", boxSizing: "border-box" };
  const label = { fontSize: 13, fontWeight: 700, color: C.text2, marginBottom: 6, display: "block" };
  return (
    <div className="tv-overlay" onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 900, background: "rgba(0,0,0,.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Share"
        style={{ width: "min(620px, 100%)", maxHeight: "92vh", overflow: "auto", background: C.card, borderRadius: 16, boxShadow: C.shadowLoud, padding: 22, display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          <h2 style={{ margin: 0, flex: 1, fontSize: 20, fontWeight: 800, color: C.text }}>Share {pages.length === 1 ? "a page" : `${pages.length} pages`}</h2>
          <button onClick={onClose} aria-label="Close" style={{ border: "none", background: "none", color: C.text, fontSize: 18, width: 40, height: 40, cursor: "pointer" }}>✕</button>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {pages.map((p) => (
            <Pill key={p.id} C={C} style={{ padding: "5px 6px 5px 12px" }}>{p.title}
              {pages.length > 1 && <button onClick={() => setPages((x) => x.filter((y) => y.id !== p.id))} aria-label={`Leave out ${p.title}`} style={{ border: "none", background: "none", color: "inherit", cursor: "pointer", fontSize: 13, padding: "0 4px" }}>✕</button>}
            </Pill>
          ))}
        </div>
        <div>
          <label style={label}>To — one email each, with their own links</label>
          <AddressInput C={C} value={to} onChange={setTo} exclude={mine} style={field} aria-label="To" spellCheck={false} inputMode="email" autoCapitalize="off" autoCorrect="off" autoFocus />
        </div>
        <div>
          <label style={label} htmlFor="res-subject">Subject</label>
          <input id="res-subject" value={subject} onChange={(e) => setSubject(e.target.value)} style={field} />
        </div>
        <div>
          <label style={label} htmlFor="res-note">Note — after “Hi &lt;first name&gt;,”, above the links</label>
          <textarea id="res-note" value={note} onChange={(e) => setNote(e.target.value)} rows={4} style={{ ...field, resize: "vertical", lineHeight: 1.5 }} />
        </div>
        {err && <div style={{ color: C.rose, fontSize: 14, fontWeight: 700 }}>{err}</div>}
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontSize: 13, color: C.text2, flex: 1, minWidth: 200 }}>
            {people.length ? `${people.length} ${people.length === 1 ? "email" : "emails"} open in Mail for you to check and send.` : "Nothing is sent until you press Send in Mail."}
          </span>
          <Button C={C} kind="primary" onClick={write} disabled={busy}>{busy ? "Writing…" : people.length > 1 ? `Write ${people.length} emails` : "Write the email"}</Button>
        </div>
      </div>
    </div>
  );
}
