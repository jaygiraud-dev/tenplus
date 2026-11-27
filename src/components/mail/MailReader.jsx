import { useEffect, useRef, useState } from "react";
import { Button, Pill, Skeleton } from "../ui";
import { mailCall, filesCall, downloadB64 } from "../../lib/mailApi";
import FilePreview from "./FilePreview";
import DriveMoveDialog from "./DriveMoveDialog";
import { TURN, ageText, fileSize, inviteWhen, parseAddresses, displayName } from "../../lib/mailbox";
import { shownTasks, shownAsks } from "../../lib/mailTasks";
import { YourMove } from "./TaskChips";

export default function MailReader({ C, threadId, stamp, labels, onReply, onChanged, onClose, notify, folder, taskAct }) {
  const [t, setT] = useState(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(new Set());
  const [busy, setBusy] = useState("");
  const [tagMenu, setTagMenu] = useState(false);
  const top = useRef(null);

  const load = (keepOpen) => {
    setError("");
    return mailCall("thread", { id: threadId, peek: keepOpen || undefined }).then((d) => {
      setT(d);
      if (!keepOpen) setOpen(new Set([d.messages[d.messages.length - 1]?.id]));
    }).catch((e) => setError(e.message));
  };
  useEffect(() => { setT(null); load(); }, [threadId]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (stamp) load(true); }, [stamp]);   // eslint-disable-line react-hooks/exhaustive-deps
  const shownId = t?.id;
  useEffect(() => {
    const el = top.current;
    if (el && shownId && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [shownId]);

  if (error) return <Panel C={C}><p style={{ color: C.rose, fontSize: 14 }}>{error}</p></Panel>;
  if (!t) return <Panel C={C}><Skeleton C={C} rows={5} /></Panel>;

  const msgs = t.messages;
  const last = msgs[msgs.length - 1];
  const labelIds = [...new Set(msgs.flatMap((m) => m.labelIds))];
  const tags = labels.filter((l) => labelIds.includes(l.id));
  const inInbox = labelIds.includes("INBOX"), starred = labelIds.includes("STARRED"), trashed = labelIds.includes("TRASH");

  const act = async (what, fn, done) => {
    setBusy(what);
    try { await fn(); if (done) notify?.(done); onChanged?.(); await load(); }
    catch (e) { notify?.(e.message, "rose"); }
    setBusy("");
  };
  const modify = (add, remove, done) => act("modify", () => mailCall("modify", { threadIds: [threadId], add, remove }), done);

  return (
    <Panel C={C} innerRef={top}>
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start", marginBottom: 12 }}>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: C.text, flex: 1, minWidth: 0, lineHeight: 1.3 }}>{msgs[0]?.subject || "(no subject)"}</h2>
        {onClose && <button onClick={onClose} aria-label="Close" style={{ border: "none", background: "none", color: C.text2, fontSize: 16, cursor: "pointer", width: 32, height: 32 }}>✕</button>}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 14, alignItems: "center" }}>
        <Button C={C} kind="primary" onClick={() => onReply(last, "reply", t)}>Reply</Button>
        <Button C={C} onClick={() => onReply(last, "replyAll", t)}>Reply all</Button>
        <Button C={C} onClick={() => onReply(last, "forward", t)}>Forward</Button>
        {inInbox && <Button C={C} disabled={!!busy} onClick={() => modify([], ["INBOX"], "Archived")}>Archive</Button>}
        {!inInbox && !trashed && folder !== "INBOX" && <Button C={C} disabled={!!busy} onClick={() => modify(["INBOX"], [], "Moved to Inbox")}>Move to Inbox</Button>}
        <Button C={C} disabled={!!busy} onClick={() => modify(starred ? [] : ["STARRED"], starred ? ["STARRED"] : [])}>{starred ? "★ Starred" : "☆ Star"}</Button>
        <Button C={C} disabled={!!busy} onClick={() => modify(["UNREAD"], [], "Marked unread")}>Mark unread</Button>
        {trashed
          ? <Button C={C} disabled={!!busy} onClick={() => act("trash", () => mailCall("untrash", { threadIds: [threadId] }), "Restored")}>Restore</Button>
          : <Button C={C} disabled={!!busy} onClick={() => act("trash", () => mailCall("trash", { threadIds: [threadId] }), "Moved to Trash")}>Trash</Button>}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginBottom: 14, position: "relative" }}>
        {tags.map((l) => (
          <span key={l.id} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12.5, fontWeight: 700, background: l.color || C.inset, color: l.text || C.text, borderRadius: 999, padding: "3px 4px 3px 10px" }}>
            {l.name}
            <button onClick={() => modify([], [l.id], `Removed ${l.name}`)} aria-label={`Remove tag ${l.name}`} style={{ border: "none", background: "none", color: "inherit", cursor: "pointer", fontSize: 11, width: 20, height: 20 }}>✕</button>
          </span>
        ))}
        <button onClick={() => setTagMenu((v) => !v)} style={{ border: "1px dashed " + C.border, background: "none", color: C.text2, borderRadius: 999, font: "inherit", fontSize: 12.5, fontWeight: 700, padding: "3px 10px", cursor: "pointer" }}>+ Tag</button>
        {tagMenu && (
          <div style={{ position: "absolute", top: 30, left: 0, zIndex: 20, background: C.card, border: "1px solid " + C.border, borderRadius: 12, boxShadow: C.shadowLoud, padding: 6, maxHeight: 280, overflowY: "auto", minWidth: 220 }}>
            {labels.filter((l) => !labelIds.includes(l.id)).map((l) => (
              <button key={l.id} onClick={() => { setTagMenu(false); modify([l.id], [], `Tagged ${l.name}`); }} style={{ display: "block", width: "100%", textAlign: "left", border: "none", background: "none", color: C.text, font: "inherit", fontSize: 14, padding: "7px 10px", borderRadius: 8, cursor: "pointer" }}>{l.name}</button>
            ))}
            {!labels.length && <div style={{ fontSize: 13, color: C.faint, padding: 8 }}>No tags yet — add one in the folder list.</div>}
          </div>
        )}
      </div>

      {t.board && t.board.status !== "noise" && <BoardStrip C={C} row={t.board} act={taskAct ? taskAct(threadId, () => { load(); onChanged?.(); }) : null} />}

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {}
        {[...msgs].reverse().map((m) => (
          <Message key={m.id} C={C} m={m} open={open.has(m.id)} toggle={() => setOpen((s) => { const n = new Set(s); n.has(m.id) ? n.delete(m.id) : n.add(m.id); return n; })}
            onReply={(mode) => onReply(m, mode, t)} notify={notify} />
        ))}
      </div>
    </Panel>
  );
}

function Panel({ C, children, innerRef }) {
  return <section ref={innerRef} style={{ scrollMarginTop: 16, background: C.card, border: "1px solid " + C.border, borderRadius: 16, boxShadow: C.shadow, padding: "18px 20px", minWidth: 0 }}>{children}</section>;
}

export function BoardStrip({ C, row, act }) {
  const tasks = shownTasks(row);
  const asks = shownAsks(row);
  const ours = asks.filter((a) => a.by === "us"), theirs = asks.filter((a) => a.by !== "us");
  const turn = TURN[row.whose_turn] || TURN.none;
  return (
    <div style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 12, padding: "10px 14px", marginBottom: 14, display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontSize: 12.5, color: C.text2 }}>
        <Pill C={C} tone={turn.tone} strong>{turn.label}</Pill>
        {row.vendor_name && <span style={{ fontWeight: 700, color: C.text }}>{row.vendor_name}</span>}
        {row.last_message_at && <span>{ageText(row.last_message_at)}</span>}
      </div>
      {row.last_said && <div style={{ fontSize: 14, color: C.text, lineHeight: 1.45 }}>{row.last_said}</div>}
      {theirs.length > 0 && <div style={{ fontSize: 13, color: C.text2, lineHeight: 1.45 }}><strong style={{ fontWeight: 700 }}>They owe:</strong> {theirs.map((a) => a.what).join(" · ")}</div>}
      <YourMove C={C} tasks={tasks} asks={ours} act={act} onAskDismiss={act?.askDismiss && ((x) => act.askDismiss(row.thread_id, x))} />
    </div>
  );
}

export function Message({ C, m, open, toggle, onReply, notify, sheet = false }) {
  const from = parseAddresses(m.from)[0];
  const [saving, setSaving] = useState(false);
  const [rsvp, setRsvp] = useState("");
  const when = new Date(m.date).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

  const [placed, setPlaced] = useState(null);
  const [moving, setMoving] = useState(false);
  const placedFrom = (r, files) => setPlaced({ folder: r.folder, folderId: r.folder_id, link: r.folder_link, files: files.filter((f) => f.id).map((f) => ({ id: f.id, name: f.name })) });
  const saveAll = async () => {
    setSaving(true);
    try {
      const r = await mailCall("save_to_drive", { messageId: m.id });
      const fresh = r.saved.filter((s) => !s.already).length;
      placedFrom(r, r.saved);
      notify?.(`${fresh ? `Saved ${fresh}` : "Already saved"} to ${r.folder} in Drive`);
    } catch (e) { notify?.(e.message, "rose"); }
    setSaving(false);
  };
  const moved = (r) => {
    setMoving(false);
    setPlaced((p) => p && { ...p, folder: r.folder, folderId: r.folder_id, link: r.folder_link });
    notify?.(`Moved ${r.moved.length === 1 ? r.moved[0].name : `${r.moved.length} files`} to ${r.folder}`);
  };
  const [one, setOne] = useState({});
  const saveOne = async (a) => {
    setOne((p) => ({ ...p, [a.attachmentId]: "saving" }));
    try {
      const r = await filesCall("to_drive", { messageId: m.id, partIds: [a.partId || a.attachmentId] });
      setOne((p) => ({ ...p, [a.attachmentId]: "saved" }));
      placedFrom(r, r.saved || []);
      notify?.(`${r.saved?.[0]?.already ? "Already in" : "Saved to"} ${r.folder} in Drive`);
    } catch (e) { setOne((p) => ({ ...p, [a.attachmentId]: undefined })); notify?.(e.message, "rose"); }
  };
  const download = async (a) => {
    try { const r = await mailCall("attachment", { messageId: m.id, attachmentId: a.attachmentId }); downloadB64(r.data_b64, a.filename, a.mimeType); }
    catch (e) { notify?.(e.message, "rose"); }
  };
  const [preview, setPreview] = useState(null);
  const answer = async (response) => {
    try { await mailCall("rsvp", { messageId: m.id, uid: m.invite.uid, response }); setRsvp(response); notify?.(`Answered: ${response}`); }
    catch (e) { notify?.(e.message, "rose"); }
  };

  return (
    <article style={{ border: "1px solid " + C.border, borderRadius: 12, background: C.inset, overflow: "hidden" }}>
      <header onClick={toggle} style={{ display: "flex", gap: 10, alignItems: "baseline", padding: "10px 14px", cursor: "pointer", flexWrap: "wrap" }}>
        <strong style={{ fontSize: 14.5, color: C.text }}>{displayName(from) || m.from}</strong>
        {from?.name && <span style={{ fontSize: 12.5, color: C.faint }}>{from.email}</span>}
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 12.5, color: C.faint }}>{when}</span>
      </header>
      {!open && <div onClick={toggle} style={{ padding: "0 14px 10px", fontSize: 13.5, color: C.text2, cursor: "pointer", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.snippet}</div>}
      {open && (
        <div style={{ padding: "0 14px 14px" }}>
          <div style={{ fontSize: 12.5, color: C.faint, marginBottom: 10 }}>
            to {m.to}{m.cc ? ` · cc ${m.cc}` : ""}
          </div>
          {}
          <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
            <Button C={C} onClick={() => onReply("reply")} style={{ minHeight: 34, padding: "6px 12px", fontSize: 13 }}>Reply</Button>
            <Button C={C} onClick={() => onReply("replyAll")} style={{ minHeight: 34, padding: "6px 12px", fontSize: 13 }}>Reply all</Button>
            <Button C={C} onClick={() => onReply("forward")} style={{ minHeight: 34, padding: "6px 12px", fontSize: 13 }}>Forward</Button>
          </div>
          {m.invite && (
            <div style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 12, padding: "12px 14px", marginBottom: 12, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
              <div style={{ flex: 1, minWidth: 200 }}>
                <div style={{ fontSize: 15, fontWeight: 800, color: C.text }}>📅 {m.invite.summary || "Invitation"}</div>
                <div style={{ fontSize: 13.5, color: C.text2 }}>{inviteWhen(m.invite)}{m.invite.location ? ` · ${m.invite.location}` : ""}{m.invite.organizer ? ` · from ${m.invite.organizer}` : ""}</div>
              </div>
              {m.invite.method === "REQUEST" && (rsvp
                ? <Pill C={C} tone="teal" strong>{rsvp === "accept" ? "Going" : rsvp === "maybe" ? "Maybe" : "Declined"}</Pill>
                : <div style={{ display: "flex", gap: 6 }}>
                    <Button C={C} kind="primary" onClick={() => answer("accept")}>Accept</Button>
                    <Button C={C} onClick={() => answer("maybe")}>Maybe</Button>
                    <Button C={C} onClick={() => answer("decline")}>Decline</Button>
                  </div>)}
            </div>
          )}
          {}
          {m.attachments.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12, alignItems: "center" }}>
              {m.attachments.map((a) => (
                <span key={a.attachmentId} style={{ display: "inline-flex", border: "1px solid " + C.border, background: C.card, borderRadius: 10, overflow: "hidden" }}>
                  <button onClick={() => setPreview(a)} title="Open" aria-label={`Open ${a.filename}`} style={{ border: "none", background: "transparent", color: C.text, font: "inherit", fontSize: 13, padding: "6px 10px", cursor: "pointer" }}>
                    📎 {a.filename} <span style={{ color: C.faint }}>· {fileSize(a.size)}</span>
                  </button>
                  <button onClick={() => saveOne(a)} disabled={!!one[a.attachmentId]} title="Save this file to Drive" aria-label={`Save ${a.filename} to Drive`}
                    style={{ border: "none", borderLeft: "1px solid " + C.border, background: "transparent", color: one[a.attachmentId] === "saved" ? C.tealText : C.text2, font: "inherit", fontSize: 12.5, padding: "6px 9px", cursor: one[a.attachmentId] ? "default" : "pointer", whiteSpace: "nowrap" }}>
                    {one[a.attachmentId] === "saving" ? "…" : one[a.attachmentId] === "saved" ? "✓ Drive" : "→ Drive"}
                  </button>
                </span>
              ))}
              <Button C={C} onClick={saveAll} disabled={saving} style={{ minHeight: 34, padding: "6px 12px", fontSize: 13 }}>{saving ? "Saving…" : `Save ${m.attachments.length > 1 ? "all " : ""}to Drive`}</Button>
            </div>
          )}
          {placed && placed.files.length > 0 && (
            <div role="status" style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "baseline", margin: "-4px 0 12px", fontSize: 13, color: C.text2 }}>
              <span style={{ color: C.tealText }}>✓</span>
              <span>{placed.files.length === 1 ? placed.files[0].name : `${placed.files.length} files`} in <a href={placed.link} target="_blank" rel="noreferrer" style={{ color: C.text, fontWeight: 700 }}>{placed.folder}</a></span>
              <span style={{ color: C.faint }}>·</span>
              <button type="button" onClick={() => setMoving(true)} style={{ border: "none", background: "transparent", color: C.text, font: "inherit", fontSize: 13, fontWeight: 700, padding: 0, cursor: "pointer", textDecoration: "underline" }}>Wrong folder? Move…</button>
            </div>
          )}
          {moving && placed && <DriveMoveDialog C={C} sheet={sheet} files={placed.files} start={{ id: placed.folderId, name: placed.folder }} onMoved={moved} onClose={() => setMoving(false)} />}
          <Body C={C} m={m} />
          {preview && <FilePreview C={C} sheet={sheet} onClose={() => setPreview(null)} onDownload={() => download(preview)}
            file={{ kind: "gmail", messageId: m.id, partId: preview.partId || null, attachmentId: preview.attachmentId, filename: preview.filename, mime: preview.mimeType, size: preview.size }} />}
        </div>
      )}
    </article>
  );
}

function Body({ C, m }) {
  const ref = useRef(null);
  const [h, setH] = useState(120);
  if (!m.html) return <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 14, lineHeight: 1.55, color: C.text }}>{m.text || m.snippet}</div>;
  const doc = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>body{margin:0;padding:12px;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#111;background:#fff;word-wrap:break-word;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}blockquote{margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex;color:#555}</style></head><body>${m.html}</body></html>`;
  const fit = () => {
    try {
      const d = ref.current?.contentDocument;
      if (!d?.body) return;
      const measure = () => setH((prev) => { const next = Math.min(4000, d.documentElement.scrollHeight + 4); return Math.abs(next - prev) > 2 ? next : prev; });
      measure();
      for (const img of d.images || []) if (!img.complete) img.addEventListener("load", measure, { once: true });
      setTimeout(measure, 400);
    } catch {  }
  };
  return <iframe ref={ref} title="Message" srcDoc={doc} onLoad={fit} sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
    style={{ width: "100%", height: h, border: "1px solid " + C.border, borderRadius: 10, background: "#fff", display: "block" }} />;
}

