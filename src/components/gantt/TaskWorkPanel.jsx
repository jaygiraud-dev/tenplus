import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PEOPLE, NAME, defaults, startStatus, canAct, patchFor, requestPatch, editPatch, newVersion, versionOf, isReplaced, otherOf, statusLine, chipFor, isOpen, isComment, isForSub, postError, isTodoLine } from "../../lib/taskWork.js";
import { loadWork, watchWork, addPost, updateWork, removeWork, sendNotifications, markTaskNotesRead } from "../../lib/taskWorkData.js";

const IMG = /\.(png|jpe?g|gif|webp|avif|svg)$/i;
const isImage = (f) => (f.type || "").startsWith("image/") || IMG.test(f.name || "");
const URL_RE = /(https?:\/\/[^\s<>"']+)/g;
const when = (iso) => { try { return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); } catch { return ""; } };
const chipColor = (C, tone) => (tone === "rose" ? C.red : tone === "teal" ? C.green : tone === "amber" ? "#FFB347" : C.muted);
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
const sizeText = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round((n || 0) / 1024)) + " KB");

export function WorkChipText({ C, chip }) {
  if (!chip || !chip.label) return null;
  return <span style={{ fontSize: 12, fontWeight: 700, color: chipColor(C, chip.tone) }}>{chip.label}</span>;
}

const btn = (C, o = {}) => ({ background: o.fill ? C.accent : "transparent", color: o.fill ? C.bg : o.danger ? C.red : C.muted, border: o.fill ? "none" : "1px solid " + (o.danger ? C.red + "50" : C.borderLight), borderRadius: 4, fontSize: 12.5, fontWeight: o.fill ? 600 : 500, padding: "4px 10px", cursor: "pointer", fontFamily: "inherit" });

function Linkified({ C, text }) {
  const parts = String(text || "").split(URL_RE);
  return <>{parts.map((p, i) => (i % 2 ? <a key={i} href={p} target="_blank" rel="noreferrer" style={{ color: C.text, textDecoration: "underline", wordBreak: "break-all" }}>{p}</a> : <span key={i}>{p}</span>))}</>;
}

function Post({ C, iS, post, me, busy, version = 1, onAct, onRequest, onRemove, onEdit, onNewVersion, onFocusSub }) {
  const can = canAct(post, me);
  const [asking, setAsking] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [rv, setRv] = useState(otherOf(me));
  const [ap, setAp] = useState(otherOf(me));
  const [note, setNote] = useState("");
  const [nv, setNv] = useState(false);
  const [nvNote, setNvNote] = useState("");
  const [nvFiles, setNvFiles] = useState([]);
  const [nvLink, setNvLink] = useState("");
  const nvRef = useRef(null);
  const nvReady = !!(nvNote.trim() || nvFiles.length || nvLink.trim());
  const sendNv = async () => {
    if (!nvReady) return;
    const ok = await onNewVersion(nvNote, nvFiles, nvLink.trim() ? [{ url: nvLink.trim() }] : []);
    if (ok) { setNv(false); setNvNote(""); setNvFiles([]); setNvLink(""); }
  };
  const replaced = isReplaced(post);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const finishEdit = () => { if (!editing) return; setEditing(false); onEdit(draft); };
  const chip = chipFor(post);
  const line = statusLine(post);
  const files = post.files || [], links = post.links || [];
  const images = files.filter(isImage), others = files.filter((f) => !isImage(f));
  const chipBtn = { display: "inline-flex", alignItems: "center", gap: 4, border: "1px solid " + C.borderLight, borderRadius: 4, padding: "2px 8px", fontSize: 12.5, color: C.text, background: C.inputBg, textDecoration: "none", maxWidth: "100%" };
  return (
    <div data-post={post.id} style={{ padding: "8px 10px", border: "1px solid " + C.borderLight, borderRadius: 6, background: C.card, opacity: busy ? 0.6 : replaced ? 0.55 : 1 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontWeight: 700, fontSize: 13.5, color: C.text }}>{NAME[post.added_by] || post.added_by}</span>
        <span style={{ fontSize: 12, color: C.muted }}>{when(post.created_at)}</span>
        {(version > 1 || replaced) && <span style={{ fontSize: 12, fontWeight: 700, color: C.muted }}>v{version}</span>}
        {post.sub_text && <button type="button" onClick={() => onFocusSub(post.sub_text)} title="Show this task" style={{ ...btn(C), padding: "0 8px", borderRadius: 999, fontSize: 12 }}>On: {post.sub_text}</button>}
        <span style={{ flex: 1 }} />
        {can.edit && !editing && <button type="button" onClick={() => { setDraft(post.note || ""); setEditing(true); }} title="Edit" aria-label="Edit this post" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13 }}>✎</button>}
        {can.remove && <button type="button" onClick={onRemove} title="Remove" aria-label="Remove this post" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13 }}>✕</button>}
      </div>
      {editing && (
        <div style={{ marginTop: 4 }}>
          <textarea autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={finishEdit}
            onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); finishEdit(); } }}
            rows={Math.min(8, Math.max(2, draft.split("\n").length + 1))} aria-label="Edit note"
            style={{ ...iS, width: "100%", fontSize: 13.5, padding: "6px 8px", resize: "vertical", boxSizing: "border-box" }} />
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 4 }}><button type="button" onMouseDown={(e) => e.preventDefault()} onClick={finishEdit} style={btn(C)}>Done</button></div>
        </div>
      )}
      {!editing && post.note && <div style={{ fontSize: 13.5, color: C.text, marginTop: 4, whiteSpace: "pre-wrap", wordBreak: "break-word", lineHeight: 1.45 }}><Linkified C={C} text={post.note} /></div>}
      {images.length > 0 && <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>{images.map((f) => (
        <a key={f.path || f.url} href={f.url} target="_blank" rel="noreferrer" title={f.name}><img src={f.url} alt={f.name} style={{ height: 72, maxWidth: 160, objectFit: "cover", borderRadius: 4, border: "1px solid " + C.borderLight }} /></a>))}</div>}
      {(others.length > 0 || links.length > 0) && <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
        {others.map((f) => <a key={f.path || f.url} href={f.url} target="_blank" rel="noreferrer" style={chipBtn}>📄 <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</span><span style={{ color: C.muted }}>{sizeText(f.size)}</span></a>)}
        {links.map((l) => <a key={l.url} href={l.url} target="_blank" rel="noreferrer" style={chipBtn}>🔗 <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.title || host(l.url)}</span></a>)}
      </div>}
      {!isComment(post) && <div style={{ fontSize: 12.5, marginTop: 6, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><WorkChipText C={C} chip={chip} /><span style={{ color: C.muted }}>{line}</span></div>}
      {asking && (
        <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
          <input autoFocus value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && note.trim()) { onAct("changes", note); setAsking(false); setNote(""); } }} placeholder="What needs to change?" aria-label="What needs to change" style={{ ...iS, flex: 1, fontSize: 13, padding: "4px 6px" }} />
          <button type="button" disabled={!note.trim()} onClick={() => { onAct("changes", note); setAsking(false); setNote(""); }} style={{ ...btn(C, { fill: true }), opacity: note.trim() ? 1 : 0.5 }}>Send</button>
          <button type="button" onClick={() => { setAsking(false); setNote(""); }} style={btn(C)}>Cancel</button>
        </div>
      )}
      {requesting && (
        <div style={{ display: "flex", gap: 8, marginTop: 6, alignItems: "flex-end", flexWrap: "wrap" }}>
          {[["Who reviews it", rv, setRv], ["Final approval", ap, setAp]].map(([label, v, set]) => (
            <label key={label} style={{ fontSize: 12.5, color: C.muted, display: "flex", flexDirection: "column", gap: 2 }}>{label}
              <select value={v || ""} onChange={(e) => set(e.target.value || null)} aria-label={label} style={{ ...iS, width: 120, padding: "4px 6px" }}>
                <option value="">Nobody</option>{PEOPLE.map((p) => <option key={p} value={p}>{NAME[p]}</option>)}
              </select>
            </label>))}
          <button type="button" disabled={!startStatus({ reviewer: rv, approver: ap })} onClick={() => { onRequest(rv, ap); setRequesting(false); }} style={{ ...btn(C, { fill: true }), opacity: startStatus({ reviewer: rv, approver: ap }) ? 1 : 0.5 }}>Send</button>
          <button type="button" onClick={() => setRequesting(false)} style={btn(C)}>Cancel</button>
        </div>
      )}
      {can.request && !requesting && (
        <div style={{ marginTop: 6 }}><button type="button" onClick={() => { setRv(otherOf(me)); setAp(otherOf(me)); setRequesting(true); }} style={btn(C)}>Send for review</button></div>
      )}
      {(can.good || can.approve || can.changes || can.resend) && (
        <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
          {can.good && <button type="button" onClick={() => onAct("good")} style={btn(C, { fill: true })}>Looks good</button>}
          {can.approve && <button type="button" onClick={() => onAct("approve")} style={btn(C, { fill: true })}>Approve</button>}
          {can.changes && !asking && <button type="button" onClick={() => { setAsking(true); setNote(""); }} style={btn(C)}>Needs changes</button>}
          {can.resend && !nv && <button type="button" onClick={() => setNv(true)} style={btn(C, { fill: true })}>Send new version</button>}
        </div>
      )}
      {nv && (
        <div style={{ marginTop: 8, padding: 8, border: "1px solid " + C.borderLight, borderRadius: 6, background: C.inset || C.inputBg, display: "flex", flexDirection: "column", gap: 6 }}>
          <textarea autoFocus value={nvNote} onChange={(e) => setNvNote(e.target.value)} rows={2} placeholder="What changed? (e.g. darker colours, new logo size)" aria-label="What changed"
            style={{ ...iS, width: "100%", fontSize: 13.5, padding: "6px 8px", resize: "vertical", boxSizing: "border-box" }} />
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <input ref={nvRef} type="file" multiple hidden onChange={(e) => { const l = [...(e.target.files || [])]; if (l.length) setNvFiles((f) => [...f, ...l]); e.target.value = ""; }} />
            <button type="button" onClick={() => nvRef.current?.click()} style={btn(C)}>📎 Add files</button>
            <input value={nvLink} onChange={(e) => setNvLink(e.target.value)} placeholder="or paste a link (Canva, Figma, Drive)" aria-label="New version link" style={{ ...iS, flex: 1, minWidth: 160, fontSize: 13, padding: "4px 6px" }} />
          </div>
          {nvFiles.length > 0 && <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{nvFiles.map((f, i) => (
            <span key={i} style={{ display: "inline-flex", gap: 6, alignItems: "center", border: "1px solid " + C.borderLight, borderRadius: 4, padding: "2px 8px", fontSize: 12.5, color: C.text }}>📄 {f.name}
              <button type="button" onClick={() => setNvFiles((x) => x.filter((_, j) => j !== i))} aria-label={"Remove " + f.name} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer" }}>✕</button></span>))}</div>}
          <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", alignItems: "center" }}>
            <span style={{ fontSize: 12, color: C.muted, flex: 1 }}>Goes back to {[post.reviewer, post.approver].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).map((p) => NAME[p] || p).join(" and ")}</span>
            <button type="button" onClick={() => { setNv(false); setNvNote(""); setNvFiles([]); setNvLink(""); }} style={btn(C)}>Cancel</button>
            <button type="button" disabled={!nvReady || busy} onClick={sendNv} style={{ ...btn(C, { fill: true }), opacity: nvReady && !busy ? 1 : 0.5 }}>{busy ? "Sending…" : "Send"}</button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function WorkThread({ C, iS, task, subs = [], me, supabase, aboutReq, onFocusSub, onApproved, onTodo, onChanged, onNotice }) {
  const [posts, setPosts] = useState([]);
  const [missing, setMissing] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(null);
  const d = defaults({ owner: task.o, me });
  const [note, setNote] = useState("");
  const [files, setFiles] = useState([]);
  const [links, setLinks] = useState([]);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkText, setLinkText] = useState("");
  const [about, setAbout] = useState("");
  const [ask, setAsk] = useState(false);
  const [reviewer, setReviewer] = useState(d.reviewer);
  const [approver, setApprover] = useState(d.approver);
  const [notify, setNotify] = useState(d.notify);
  const [posting, setPosting] = useState(false);
  const [err, setErr] = useState("");
  const noteRef = useRef(null), composerRef = useRef(null), listRef = useRef(null), fileRef = useRef(null);
  const signedIn = PEOPLE.includes(me);

  const load = useCallback(async () => {
    const r = await loadWork(supabase, [task.id]);
    setPosts(r.rows); setMissing(r.missing); setLoaded(true);
  }, [supabase, task.id]);
  useEffect(() => {
    load();
    let off = () => {};
    try { off = watchWork(supabase, load); } catch {  }
    return () => off();
  }, [supabase, load]);
  useEffect(() => { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight; }, [posts.length]);
  useEffect(() => { if (signedIn) markTaskNotesRead(supabase, task.id, me).catch(() => {}); }, [supabase, task.id, me, signedIn]);

  useEffect(() => {
    if (!aboutReq) return;
    const match = subs.find((s) => isForSub({ sub_text: s }, aboutReq.text));
    setAbout(match ?? "");
    const el = composerRef.current;
    if (el && el.scrollIntoView) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    noteRef.current?.focus();
  }, [aboutReq?.n]);   // eslint-disable-line react-hooks/exhaustive-deps

  const aboutOptions = useMemo(() => [...new Set(subs.map((s) => s.trim()).filter((s) => s && !isTodoLine(s)))], [subs]);
  const aboutValue = aboutOptions.includes(about) ? about : "";
  const pending = files.length + links.length;
  const turnReviewOn = () => {};
  const addFiles = (list) => { const l = [...list]; if (!l.length) return; turnReviewOn(); setFiles((f) => [...f, ...l]); };
  const addLink = () => {
    const u = linkText.trim();
    if (!u) return;
    turnReviewOn(); setLinks((x) => [...x, { url: /^https?:\/\//i.test(u) ? u : "https://" + u }]); setLinkText(""); setLinkOpen(false);
  };
  const willStatus = ask ? startStatus({ reviewer, approver }) : null;
  const empty = !!postError({ note, files, links: linkText.trim() ? [...links, 1] : links });

  const who = (v, set, label) => (
    <label style={{ fontSize: 12.5, color: C.muted, display: "flex", flexDirection: "column", gap: 2 }}>{label}
      <select value={v || ""} onChange={(e) => set(e.target.value || null)} aria-label={label} style={{ ...iS, width: 120, padding: "4px 6px" }}>
        <option value="">Nobody</option>{PEOPLE.map((p) => <option key={p} value={p}>{NAME[p]}</option>)}
      </select>
    </label>
  );

  const post = async () => {
    if (!signedIn || posting) return;
    const pendingLinks = linkText.trim() ? [...links, { url: linkText.trim() }] : links;
    const bad = postError({ note, files, links: pendingLinks });
    if (bad) { setErr(bad); return; }
    setPosting(true); setErr("");
    const base = { task_id: task.id, sub_text: aboutValue || null, note, added_by: me, notify: notify.filter((p) => p !== me),
      reviewer: willStatus ? reviewer : null, approver: willStatus ? approver : null, status: willStatus };
    const r = await addPost(supabase, base, { files, links: pendingLinks });
    if (r.error) { setErr(r.error.message); setPosting(false); return; }
    if (r.missing) { setMissing(true); setPosting(false); return; }
    onTodo?.(null, r.row);
    const sent = await sendNotifications(r.row, "post", me, { project: task.name, sub: aboutValue || null });
    onNotice?.(sent ? "Posted — " + sent + (sent === 1 ? " person" : " people") + " told" : "Posted");
    setNote(""); setFiles([]); setLinks([]); setLinkText(""); setLinkOpen(false); setAsk(false); setPosting(false);
    await load(); onChanged?.();
  };

  const act = async (item, action, text = "") => {
    const patch = patchFor(item, action, me, text);
    if (!patch) return;
    setBusy(item.id);
    const { error } = await updateWork(supabase, item.id, patch);
    if (error) { onNotice?.("Couldn't save: " + error.message); setBusy(null); return; }
    const next = { ...item, ...patch };
    onTodo?.(item, next);
    await sendNotifications(next, action, me, { project: task.name, sub: item.sub_text });
    if (next.status === "approved" && item.sub_text
      && !posts.some((w) => w.id !== item.id && isForSub(w, item.sub_text) && isOpen(w))) onApproved?.(item.sub_text);
    setBusy(null); await load(); onChanged?.();
  };
  const request = async (item, reviewer, approver) => {
    const patch = requestPatch(item, me, { reviewer, approver });
    if (!patch) return;
    setBusy(item.id);
    const { error } = await updateWork(supabase, item.id, patch);
    if (error) { onNotice?.("Couldn't save: " + error.message); setBusy(null); return; }
    onTodo?.(item, { ...item, ...patch });
    const sent = await sendNotifications({ ...item, ...patch }, "request", me, { project: task.name, sub: item.sub_text });
    onNotice?.(sent ? "Sent for review" : "Sent for review (no one told)");
    setBusy(null); await load(); onChanged?.();
  };
  const sendNewVersion = async (item, text, nvFiles, nvLinks) => {
    const plan = newVersion(item, me, text);
    if (!plan) return false;
    setBusy(item.id);
    const r = await addPost(supabase, plan.base, { files: nvFiles, links: nvLinks });
    if (r.error || r.missing) { onNotice?.("Couldn't send: " + (r.error?.message || "not set up")); setBusy(null); return false; }
    const { error } = await updateWork(supabase, item.id, plan.oldPatch);
    if (error) onNotice?.("Sent, but the old version couldn't be closed: " + error.message);
    else onTodo?.(item, { ...item, ...plan.oldPatch });
    onTodo?.(null, r.row);
    const sent = await sendNotifications(r.row, "post", me, { project: task.name, sub: item.sub_text });
    onNotice?.(sent ? "New version sent" : "New version saved");
    setBusy(null); await load(); onChanged?.();
    return true;
  };
  const edit = async (item, text) => {
    const patch = editPatch(item, me, text);
    if (!patch) return;
    if (patch.error) { onNotice?.(patch.error); return; }
    setPosts((ps) => ps.map((p) => (p.id === item.id ? { ...p, ...patch } : p)));
    const { error } = await updateWork(supabase, item.id, patch);
    if (error) onNotice?.("Couldn't save: " + error.message);
    else onTodo?.(item, { ...item, ...patch });
    await load(); onChanged?.();
  };
  const remove = async (item) => {
    if (!confirm("Remove this post" + ((item.files || []).length ? " and its files" : "") + "?")) return;
    const r = await removeWork(supabase, item);
    if (!r?.error) onTodo?.(item, null, { remove: true });
    await load(); onChanged?.();
  };

  if (missing) return <div style={{ fontSize: 13, color: C.muted }}>Comments and work aren't set up yet.</div>;
  return (
    <div data-work-thread>
      <div ref={listRef} style={{ display: "grid", gap: 6, maxHeight: 340, overflowY: "auto", marginBottom: 8 }}>
        {loaded && !posts.length && <div style={{ fontSize: 13, color: C.muted }}>No comments yet.</div>}
        {posts.map((p) => <Post key={p.id} C={C} iS={iS} post={p} me={me} busy={busy === p.id} onFocusSub={onFocusSub} onAct={(a, t) => act(p, a, t)} onRequest={(rv, ap) => request(p, rv, ap)} onRemove={() => remove(p)} onEdit={(t) => edit(p, t)} version={versionOf(p, posts)} onNewVersion={(t, f, l) => sendNewVersion(p, t, f, l)} />)}
      </div>
      <div ref={composerRef} data-composer onMouseDown={(e) => e.stopPropagation()} style={{ padding: 10, border: "1px solid " + C.borderLight, borderRadius: 6, background: C.card }}>
        <textarea ref={noteRef} value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Add a note…" aria-label="Add a note" style={{ ...iS, resize: "vertical", lineHeight: 1.45, fontFamily: "inherit" }} />
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 6 }}>
          <input ref={fileRef} type="file" multiple aria-label="Choose files" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} style={{ display: "none" }} />
          <button type="button" onClick={() => fileRef.current?.click()} title="Up to 100 MB each" style={btn(C)}>📎 Add files</button>
          {!linkOpen && <button type="button" onClick={() => setLinkOpen(true)} style={btn(C)}>+ Link</button>}
          {linkOpen && <>
            <input autoFocus value={linkText} onChange={(e) => setLinkText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addLink(); } }} placeholder="Paste a link (Canva, Figma, Drive)" aria-label="Link" style={{ ...iS, flex: 1, minWidth: 180, width: "auto", fontSize: 13, padding: "4px 6px" }} />
            <button type="button" onClick={addLink} style={btn(C)}>Add link</button>
          </>}
          <span style={{ flex: 1 }} />
          <label style={{ fontSize: 12.5, color: C.muted, display: "flex", alignItems: "center", gap: 6 }}>About:
            <select value={aboutValue} onChange={(e) => setAbout(e.target.value)} aria-label="About" style={{ ...iS, width: 190, padding: "4px 6px" }}>
              <option value="">Whole project</option>{aboutOptions.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
        </div>
        {pending > 0 && <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
          {files.map((f, i) => <span key={"f" + i} style={{ display: "inline-flex", gap: 6, alignItems: "center", border: "1px solid " + C.borderLight, borderRadius: 4, padding: "2px 8px", fontSize: 12.5, color: C.text }}>📄 {f.name}<span style={{ color: C.muted }}>{sizeText(f.size)}</span>
            <button type="button" onClick={() => setFiles((x) => x.filter((_, j) => j !== i))} aria-label={`Remove ${f.name}`} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", padding: 0 }}>✕</button></span>)}
          {links.map((l, i) => <span key={"l" + i} style={{ display: "inline-flex", gap: 6, alignItems: "center", border: "1px solid " + C.borderLight, borderRadius: 4, padding: "2px 8px", fontSize: 12.5, color: C.text }}>🔗 {host(l.url)}
            <button type="button" onClick={() => setLinks((x) => x.filter((_, j) => j !== i))} aria-label={`Remove ${host(l.url)}`} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", padding: 0 }}>✕</button></span>)}
        </div>}
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "flex-end", marginTop: 8 }}>
          <label style={{ fontSize: 13, color: C.text, display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
            <input type="checkbox" checked={ask} onChange={(e) => setAsk(e.target.checked)} />Send for review
          </label>
          {ask && who(reviewer, setReviewer, "Who reviews it")}
          {ask && who(approver, setApprover, "Final approval")}
          <div style={{ fontSize: 12.5, color: C.muted }}>Let know
            <div style={{ display: "flex", gap: 10, marginTop: 5 }}>{PEOPLE.filter((p) => p !== me).map((p) => (
              <label key={p} style={{ display: "flex", gap: 4, alignItems: "center", color: C.text, cursor: "pointer" }}>
                <input type="checkbox" checked={notify.includes(p)} onChange={() => setNotify((x) => x.includes(p) ? x.filter((y) => y !== p) : [...x, p])} />{NAME[p]}
              </label>))}
            </div>
          </div>
          <span style={{ flex: 1 }} />
          <button type="button" onClick={post} disabled={posting || !signedIn || empty} style={{ ...btn(C, { fill: true }), opacity: posting || !signedIn || empty ? 0.5 : 1 }}>
            {posting ? "Posting…" : willStatus ? "Post and send for review" : "Post"}
          </button>
        </div>
        {err && <div style={{ fontSize: 12.5, color: C.red, marginTop: 6 }}>{err}</div>}
        {!signedIn && <div style={{ fontSize: 12.5, color: C.muted, marginTop: 6 }}>Sign in as Hendra or Dylan to post.</div>}
      </div>
    </div>
  );
}
