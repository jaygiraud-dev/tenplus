import { useEffect, useState } from "react";
import { Pill } from "../ui";
import { GrowArea } from "./LiveBits";
import { personOf } from "../../lib/contentSpaces";
import { passCard } from "../../lib/contentData";
import { authFetch } from "../../lib/authFetch";
import { holderOf, otherOf, nameOf, handoffsOf, handoffNotice, handoffLine } from "../../lib/contentHandoff";
import { actionAllowed } from "../../lib/cardNow";
import { FS, R, fieldFs, btnH, tapLink, Button } from "./cardSizes";

export function useMe(supabase) {
  const [me, setMe] = useState(null);
  useEffect(() => {
    let off = false;
    supabase?.auth?.getSession?.().then(({ data }) => { if (!off) setMe(personOf(data?.session?.user?.email)); }).catch(() => {});
    return () => { off = true; };
  }, [supabase]);
  return me;
}

function usePass({ card, supabase, onPatched, setError, me, tab }) {
  const [busy, setBusy] = useState(false);
  const holder = holderOf(card);
  const to = otherOf(holder);
  const from = me || holder;
  const send = async (text) => {
    const t = text.trim();
    if (!t || busy) return false;
    setBusy(true);
    let res;
    try {
      res = await Promise.race([
        passCard(supabase, card.id, to, t, from, card, tab || null),
        new Promise((ok) => setTimeout(() => ok({ error: { message: `It didn't save to ${nameOf(to)} in time. Check your connection and press Send again.` } }), 20000)),
      ]);
    } catch (e) {
      res = { error: { message: e?.message || "Could not pass it on" } };
    }
    setBusy(false);
    if (res?.error) { setError?.(res.error.message || "Could not pass it on"); return false; }
    onPatched?.(card.id, res.patch);
    if (to !== from) authFetch("/.netlify/functions/notify", { method: "POST", body: JSON.stringify(handoffNotice(card, { from, to, note: t })) }).catch(() => {});
    return true;
  };
  return { busy, to, from, send };
}

function PassForm({ C, card, phone, to, busy, onSend, onCancel, takeBack, takeLabel = "Take it back" }) {
  const [note, setNote] = useState("");
  const h = btnH(phone);
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <label htmlFor={"handoff-" + card.id} style={{ fontSize: FS.body, fontWeight: 700, color: C.text }}>{takeBack ? "What happens next on this post? (kept in the notes)" : `What does ${nameOf(to)} need to do on this post?`}</label>
      <GrowArea id={"handoff-" + card.id} rows={2} value={note} onChange={(e) => setNote(e.target.value)} autoCapitalize="sentences" spellCheck autoFocus
        placeholder={takeBack ? "e.g. I'll film it myself tonight" : "e.g. Film beats 3 to 5 at the whiteboard tonight"}
        style={{ width: "100%", boxSizing: "border-box", background: C.inset, border: "1px solid " + C.border, borderRadius: 12, color: C.text, font: "inherit", fontSize: fieldFs(phone), padding: "10px 12px", outline: "none", resize: "vertical", minHeight: 64, lineHeight: 1.5 }} />
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <Button C={C} kind="primary" disabled={!note.trim() || busy} onClick={async () => { if (await onSend(note)) setNote(""); }} style={{ minHeight: h, padding: "4px 14px" }}>{busy ? "Sending…" : takeBack ? takeLabel : `Send to ${nameOf(to)}`}</Button>
        <Button C={C} onClick={() => { setNote(""); onCancel(); }} style={{ minHeight: h, padding: "4px 14px" }}>Cancel</Button>
        {!note.trim()
          ? <span data-testid="pass-needs-note" style={{ fontSize: FS.meta, color: C.text2 }}>Write a note first{takeBack ? "" : ` so ${nameOf(to)} knows what to do`}.</span>
          : !takeBack && <span style={{ fontSize: FS.meta, color: C.text2 }}>{nameOf(to)} gets a Slack message with your note.</span>}
      </div>
    </div>
  );
}

function NoteList({ C, notes }) {
  return (
    <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
      {notes.map((x, i) => (
        <li key={x.at + i} style={{ background: C.inset, borderRadius: 10, padding: "8px 10px", display: "grid", gap: 2 }}>
          <span style={{ fontSize: FS.meta, fontWeight: 700, color: C.text2 }}>{handoffLine(x)}</span>
          <span style={{ fontSize: FS.body, color: C.text, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{x.note}</span>
        </li>
      ))}
    </ol>
  );
}

export function NowBar({ C, card, phone, supabase, me, now, tab, onAction, onPatched, setError, busy: pageBusy }) {
  const [open, setOpen] = useState(false);
  const [earlierOpen, setEarlierOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const pass = usePass({ card, supabase, onPatched, setError, me, tab });
  const takeBack = !!me && pass.to === me;
  const lastFrom = handoffsOf(card).at(-1)?.from;
  const h = btnH(phone);
  const linkBtn = { background: "none", border: 0, padding: 0, font: "inherit", fontSize: FS.meta, fontWeight: 700, color: C.text2, textDecoration: "underline", cursor: "pointer", ...tapLink(phone) };
  const press = async (a) => { if (running || pageBusy) return; setRunning(true); try { await onAction(a); } finally { setRunning(false); } };
  const action = now.action && actionAllowed(card, now.action) ? now.action : null;
  const alt = now.alt && actionAllowed(card, now.alt) ? now.alt : null;
  const passLabel = takeBack ? (lastFrom === me ? "Take it back" : "Take it over") : `Pass to ${nameOf(pass.to)} ›`;
  const passBtn = !open && supabase && (phone
    ? <button type="button" onClick={() => setOpen(true)} style={{ ...linkBtn, fontSize: FS.body }}>{passLabel}</button>
    : <Button C={C} onClick={() => setOpen(true)} style={{ minHeight: h, padding: "4px 14px" }}>{passLabel}</Button>);
  const fromLine = now.from && <span data-testid="now-from" style={{ fontSize: FS.meta, fontWeight: 700, color: C.text2 }}>{now.from}</span>;
  const sentence = (
    <p data-testid="now-line" style={{ margin: 0, fontSize: phone ? 15 : FS.row || 15, fontWeight: 700, color: C.text, lineHeight: 1.45, whiteSpace: "pre-wrap" }}>
      {now.noteIsLine ? `“${now.line}”` : now.line}
    </p>
  );
  return (
    <section data-testid="now-bar" data-row={String(now.row)} aria-label="Now" style={{ background: C.card, border: "1px solid " + C.border, borderRadius: R.box || 12, padding: phone ? 12 : "10px 14px", display: "grid", gap: 8 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <span data-testid="now-who" style={{ flex: "none" }}><Pill C={C} tone={now.tone} strong={now.tone === "rose"}>{now.pill}</Pill></span>
        <div style={{ flex: "1 1 260px", minWidth: 0, display: "grid", gap: 2 }}>
          {sentence}
          {now.from && fromLine}
        </div>
        {action && <Button C={C} kind="act" data-testid="now-action" disabled={running || pageBusy} onClick={() => press(action)} style={{ minHeight: h, padding: "4px 16px" }}>{action.label}</Button>}
        {alt && <Button C={C} disabled={running || pageBusy} onClick={() => press(alt)} style={{ minHeight: h, padding: "4px 14px" }}>{alt.label}</Button>}
        {now.link && <a href={now.link.href} target="_blank" rel="noreferrer" style={{ fontSize: FS.body, fontWeight: 700, color: C.text, ...tapLink(phone) }}>{now.link.label}</a>}
        {!phone && passBtn}
      </div>
      {now.note && !now.noteIsLine && (
        <div data-testid="now-note" style={{ background: C.inset, borderRadius: 10, padding: "8px 10px", display: "grid", gap: 2 }}>
          <span style={{ fontSize: FS.meta, fontWeight: 700, color: C.text2 }}>{handoffLine({ from: now.note.from, to: holderOf(card), at: now.note.at })}</span>
          <span style={{ fontSize: FS.body, color: C.text, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{now.note.text}</span>
        </div>
      )}
      {now.more && <div><button type="button" data-testid="now-more" onClick={() => onAction(now.more)} style={linkBtn}>{now.more.label}</button></div>}
      {phone && passBtn && <div>{passBtn}</div>}
      {open && <PassForm C={C} card={card} phone={phone} to={pass.to} busy={pass.busy} takeBack={takeBack} takeLabel={passLabel}
        onSend={async (t) => { const ok = await pass.send(t); if (ok) setOpen(false); return ok; }} onCancel={() => setOpen(false)} />}
      {now.earlier.length > 0 && (
        <div style={{ display: "grid", gap: 8 }}>
          <div><button type="button" aria-expanded={earlierOpen} onClick={() => setEarlierOpen(!earlierOpen)} style={linkBtn}>{earlierOpen ? "Hide earlier notes" : `Earlier notes (${now.earlier.length})`}</button></div>
          {earlierOpen && <NoteList C={C} notes={now.earlier} />}
        </div>
      )}
    </section>
  );
}
