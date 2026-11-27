import { useEffect, useRef, useState } from "react";

import { authFetch } from "../../lib/authFetch";
import { chatState, canUse } from "../../lib/contentChat";
import { scriptBeats } from "../../lib/contentView";
import { saveScriptLine, saveShots } from "../../lib/contentData";
import { personOf } from "../../lib/contentSpaces";
import { FS, fieldFs, btnH, Button } from "./cardSizes";

const time = (iso) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");

export default function CardChat({ C, card, supabase, phone, onClose, decide }) {
  const [rows, setRows] = useState(null);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [me, setMe] = useState(null);
  const [, tick] = useState(0);
  const end = useRef(null);

  useEffect(() => {
    let off = false;
    supabase.auth.getSession().then(({ data }) => { if (!off) setMe(personOf(data?.session?.user?.email)); }).catch(() => {});
    const load = () => supabase.from("content_chat").select("*").eq("card_id", card.id).order("created_at", { ascending: true }).limit(300)
      .then(({ data, error }) => { if (!off) setRows(error ? [] : data || []); }, () => { if (!off) setRows([]); });
    load();
    const ch = supabase.channel("cchat_" + card.id)
      .on("postgres_changes", { event: "*", schema: "public", table: "content_chat", filter: `card_id=eq.${card.id}` }, load)
      .subscribe();
    return () => { off = true; supabase.removeChannel(ch); };
  }, [supabase, card.id]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [rows?.length]);
  useEffect(() => { const k = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  const st = chatState(rows || []);
  useEffect(() => { if (st !== "thinking") return undefined; const t = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(t); }, [st]);

  const ask = async (again = false) => {
    const t = text.trim();
    if (!again && !t) return;
    setErr("");
    if (!again) {
      const { data, error } = await supabase.from("content_chat").insert({ card_id: card.id, role: "user", author: me, text: t }).select("*").maybeSingle();
      if (error) { setErr(/content_chat/.test(error.message || "") ? "The chat isn't set up yet (migration 20261119150000)." : "Couldn't send. Try again."); return; }
      setRows((r) => [...(r || []), data || { id: "local-" + Date.now(), card_id: card.id, role: "user", author: me, text: t, created_at: new Date().toISOString() }]); setText("");
    }
    try {
      const r = await authFetch("/.netlify/functions/content-chat-background", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ card_id: card.id }) });
      if (!r.ok && r.status !== 202) setErr("Claude couldn't start. Press Ask again.");
    } catch { setErr("Claude couldn't start. Check your signal and press Ask again."); }
  };

  const beats = Object.fromEntries(scriptBeats(card).map((b) => [b.index, b]));
  const use = async (row, i, s) => {
    if (s.kind === "line") {
      const mine = beats[s.index]?.mine?.trim();
      if (mine && mine !== s.text && !window.confirm(`Replace your line for "${beats[s.index]?.beat}"?\n\nYours: ${mine}\n\nClaude's: ${s.text}`)) return;
      const ok = await decide(`Line for ${beats[s.index]?.beat || "the beat"} replaced`, () => saveScriptLine(supabase, card.id, s.index, s.text, card));
      if (!ok) return;
    } else {
      const shots = Array.isArray(card.plan?.shots) ? card.plan.shots : [];
      if (!window.confirm(`Replace shot ${s.index + 1}?\n\nNow: ${shots[s.index]?.text || ""}\n\nClaude's: ${s.text}`)) return;
      const ok = await decide(`Shot ${s.index + 1} replaced`, () => saveShots(supabase, card.id, shots.map((x, j) => (j === s.index ? { ...x, text: s.text } : x)), card));
      if (!ok) return;
    }
    await supabase.from("content_chat").update({ used: { ...(row.used || {}), [i]: new Date().toISOString() } }).eq("id", row.id);
  };

  const wrap = phone
    ? { position: "fixed", inset: 0, zIndex: 1600, background: C.bg, display: "flex", flexDirection: "column" }
    : { position: "fixed", top: 0, right: 0, bottom: 0, width: 440, maxWidth: "100vw", zIndex: 1600, background: C.card, borderLeft: `1px solid ${C.border}`, boxShadow: C.shadow, display: "flex", flexDirection: "column" };
  return (
    <aside role="dialog" aria-label="Talk to Claude" className="tv-fade" style={wrap}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 16px", borderBottom: `1px solid ${C.border}` }}>
        <b style={{ fontSize: FS.card, color: C.text, flex: 1 }}>Talk to Claude</b>
        <button aria-label="Close the chat" onClick={onClose} style={{ font: "inherit", fontSize: FS.card, background: "none", border: "none", color: C.text2, cursor: "pointer", minWidth: 44, minHeight: 44 }}>✕</button>
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: "12px 16px", display: "grid", gap: 10, alignContent: "start" }}>
        {rows === null ? <span style={{ fontSize: FS.body, color: C.text2 }}>Loading…</span>
          : !rows.length && <span style={{ fontSize: FS.body, color: C.text2 }}>Ask about the script, a line, the shot plan or an edit. Claude sees this card as it is now.</span>}
        {(rows || []).map((r) => (
          <div key={r.id} data-chat-role={r.role} style={{ justifySelf: r.role === "user" ? "end" : "start", maxWidth: "88%", background: r.role === "user" ? C.inset : "transparent", border: r.role === "user" ? `1px solid ${C.border}` : "none", borderRadius: 12, padding: r.role === "user" ? "8px 12px" : "2px 0" }}>
            <div style={{ fontSize: FS.meta, color: C.text2, marginBottom: 2 }}>{r.role === "claude" ? "Claude" : r.author ? r.author[0].toUpperCase() + r.author.slice(1) : "You"} · {time(r.created_at)}</div>
            <div style={{ fontSize: FS.body, color: r.error ? C.rose : C.text, whiteSpace: "pre-wrap", lineHeight: 1.45 }}>{r.text}</div>
            {Array.isArray(r.suggestions) && r.suggestions.map((s, i) => (
              <div key={i} style={{ marginTop: 8, border: `1px solid ${C.border}`, borderRadius: 10, padding: "8px 10px", display: "grid", gap: 4 }}>
                <div style={{ fontSize: FS.meta, color: C.text2 }}>{s.kind === "line" ? `Line · ${beats[s.index]?.beat || "beat " + (s.index + 1)}` : `Shot ${s.index + 1}`}</div>
                <div style={{ fontSize: FS.body, color: C.text, fontWeight: 700 }}>{s.text}</div>
                {s.why && <div style={{ fontSize: FS.meta, color: C.text2 }}>{s.why}</div>}
                <div>{r.used?.[i] ? <b style={{ fontSize: FS.meta, color: C.tealText }}>✓ Used</b>
                  : canUse(card, s) ? <Button C={C} style={{ minHeight: btnH(phone), padding: "4px 12px" }} onClick={() => use(r, i, s)}>Use this</Button>
                  : <span style={{ fontSize: FS.meta, color: C.text2 }}>{s.kind === "line" ? "The script is approved, so its lines are locked." : "The shot plan is approved."}</span>}</div>
              </div>
            ))}
          </div>
        ))}
        {st === "thinking" && <b style={{ fontSize: FS.body, color: C.amber }}>Claude is thinking…</b>}
        {st === "stuck" && <span style={{ fontSize: FS.body, color: C.amber }}>No answer yet. <button onClick={() => ask(true)} style={{ font: "inherit", fontWeight: 700, color: C.text, background: "none", border: "none", textDecoration: "underline", cursor: "pointer" }}>Ask again</button></span>}
        <div ref={end} />
      </div>
      <div style={{ padding: "10px 16px 14px", borderTop: `1px solid ${C.border}`, display: "grid", gap: 6 }}>
        {err && <span style={{ fontSize: FS.meta, color: C.rose }}>{err}</span>}
        <textarea aria-label="Message Claude" value={text} rows={phone ? 3 : 2} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) ask(); }}
          placeholder="Ask Claude about this video…" style={{ font: "inherit", fontSize: fieldFs(phone), color: C.text, background: C.inset, border: `1px solid ${C.border}`, borderRadius: 10, padding: "8px 10px", resize: "vertical" }} />
        <div style={{ display: "flex", justifyContent: "flex-end" }}><Button C={C} kind="primary" disabled={!text.trim() || st === "thinking"} style={phone ? { minHeight: 44 } : null} onClick={() => ask()}>Send</Button></div>
      </div>
    </aside>
  );
}
