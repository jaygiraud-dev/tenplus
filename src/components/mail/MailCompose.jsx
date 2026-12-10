import { useEffect, useRef, useState } from "react";
import { Button } from "../ui";
import { mailCall, filesCall, fileToB64 } from "../../lib/mailApi";
import { parseAddresses, formatAddresses, badAddresses, fileSize } from "../../lib/mailbox";
import { fileRef, fileRefs, messageFiles, addRefs, afterSave, attachProblem, totalBytes } from "../../lib/mailFiles";
import MailAttachPicker from "./MailAttachPicker";
import CalendarEventForm from "./CalendarEventForm";
import FilePreview from "./FilePreview";
import AddressInput from "./AddressInput";
import { inviteGuests, inviteTitle, inviteHtml, defaultSlot, addMinutes, INVITE_FILE } from "../../lib/calendar";
import { htmlToText } from "../../lib/sanitizeHtml";
import { usePane, resetPane, dragFrom, composeBox } from "../../lib/paneSize";

export default function MailCompose({ C, init, onClose, onSent, notify, sheet, mine = [], minimized = false, onMinimize, dockRight = 16 }) {
  const [to, setTo] = useState(init.to || "");
  const [cc, setCc] = useState(init.cc || "");
  const [bcc, setBcc] = useState(init.bcc || "");
  const [showCc, setShowCc] = useState(!!(init.cc || init.bcc));
  const [subject, setSubject] = useState(init.subject || "");
  const [files, setFiles] = useState(() => addRefs(fileRefs(init.attachments),
    init.forwardOf ? messageFiles({ id: init.forwardOf.messageId, attachments: init.forwardOf.attachments }, { all: true }) : []));
  const [menu, setMenu] = useState(false);
  const [picker, setPicker] = useState(null);
  const [preview, setPreview] = useState(null);
  const [invite, setInvite] = useState(null);
  const madeEvents = useRef([]);
  const [toDrive, setToDrive] = useState({});
  const [status, setStatus] = useState(init.draftId ? "Draft" : "");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const body = useRef(null);
  const filesNow = useRef(files);
  filesNow.current = files;
  const swapped = useRef(false);
  const draftId = useRef(init.draftId || null);
  const chain = useRef(Promise.resolve());
  const dirty = useRef(false);
  const timer = useRef(null);
  const closed = useRef(false);
  const [vh, setVh] = useState(null);
  const [size, setSize] = usePane("compose");
  const [win, setWin] = useState(() => ({ w: typeof window === "undefined" ? 1440 : window.innerWidth, h: typeof window === "undefined" ? 1000 : window.innerHeight }));
  useEffect(() => { const f = () => setWin({ w: window.innerWidth, h: window.innerHeight }); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  const box = composeBox(size, win.w, win.h);
  const grab = (sides, cursor) => (e) => {
    const s0 = { w: box.w, h: box.h };
    document.body.style.cursor = cursor;
    dragFrom(e, (dx, dy) => setSize({ w: sides.includes("l") ? s0.w - dx : (size?.w ?? s0.w), h: sides.includes("t") ? s0.h - dy : (size?.h ?? null) }));
  };
  useEffect(() => {
    const vv = sheet && typeof window !== "undefined" ? window.visualViewport : null;
    if (!vv) return;
    const fit = () => setVh({ h: vv.height, top: vv.offsetTop });
    fit();
    vv.addEventListener("resize", fit);
    vv.addEventListener("scroll", fit);
    return () => { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); };
  }, [sheet]);

  const toRef = useRef(null);
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    el.innerHTML = init.html || "<div><br></div>";
    if (!init.to && !init.draftId) { toRef.current?.focus(); return; }
    el.focus();
    const r = document.createRange();
    r.setStart(el.firstChild || el, 0);
    r.collapse(true);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const fields = () => {
    const html = body.current?.innerHTML || "";
    return { to, cc, bcc, subject, html, text: htmlToText(html), threadId: init.threadId, inReplyTo: init.inReplyTo, references: init.references, attachments: filesNow.current };
  };
  const hasContent = (f) => !!(f.to.trim() || f.subject.trim() || f.text.trim() || f.attachments.length);

  const save = () => {
    dirty.current = false;
    const f = fields();
    if (!hasContent(f)) return chain.current;
    chain.current = chain.current.then(async () => {
      setStatus("Saving…");
      try {
        const r = await mailCall("draft_save", { ...f, draftId: draftId.current });
        draftId.current = r.draftId;
        if (r.attachments?.length) {
          const next = afterSave(filesNow.current, r.attachments);
          filesNow.current = next;
          swapped.current = true;
          setFiles(next);
        }
        setStatus("Saved to Drafts");
      } catch (e) { setStatus(""); setError(e.message); }
    });
    return chain.current;
  };
  const touched = () => {
    dirty.current = true;
    clearTimeout(timer.current);
    timer.current = setTimeout(save, totalBytes(filesNow.current) > 3 * 1024 * 1024 ? 6000 : 1500);
  };
  const opened = useRef(false);
  const last = useRef("");
  useEffect(() => {
    const words = JSON.stringify([to, cc, bcc, subject]);
    const was = last.current;
    last.current = words;
    if (!opened.current) { opened.current = true; return; }
    const swap = swapped.current;
    swapped.current = false;
    if (swap && words === was) return;
    touched();
  }, [to, cc, bcc, subject, files]);   // eslint-disable-line react-hooks/exhaustive-deps

  const close = async () => {
    if (closed.current) return;
    closed.current = true;
    clearTimeout(timer.current);
    if (dirty.current) await save();
    else await chain.current;
    if (draftId.current) notify?.("Saved to Drafts");
    onClose?.();
  };
  useEffect(() => {
    const onKey = (e) => { if (e.key !== "Escape" || picker || invite || preview || minimized) return; if (menu) setMenu(false); else close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const discard = async () => {
    closed.current = true;
    clearTimeout(timer.current);
    await chain.current;
    if (draftId.current) { try { await mailCall("draft_discard", { draftId: draftId.current }); } catch {  } }
    const quiet = madeEvents.current;
    if (quiet.length && window.confirm(`Also delete ${quiet.length === 1 ? `"${quiet[0].title}"` : `the ${quiet.length} events you made here`} from your calendar? The guests were never sent the invite.`)) {
      for (const ev of quiet) { try { await mailCall("cal_delete", { calendarId: ev.calendarId, eventId: ev.id, sendInvites: false }); } catch {  } }
      notify?.("Draft discarded · event deleted");
      onClose?.();
      return;
    }
    notify?.("Draft discarded");
    onClose?.();
  };

  const send = async () => {
    const f = fields();
    const bad = badAddresses(f.to, f.cc, f.bcc);
    if (bad.length) { setError(`Not an email address: ${bad.join(", ")}`); return; }
    if (![f.to, f.cc, f.bcc].some((h) => parseAddresses(h).length)) { setError("Add at least one recipient."); return; }
    if (madeEvents.current.length && !filesNow.current.some((x) => x.filename === INVITE_FILE)
      && !window.confirm("The invite file was taken off this email, so the guests won't get the calendar invite. Send anyway?")) return;
    setSending(true); setError("");
    clearTimeout(timer.current);
    closed.current = true;
    try {
      await chain.current;
      const r = await mailCall("send", {
        ...f, to: formatAddresses(parseAddresses(f.to)), cc: formatAddresses(parseAddresses(f.cc)), bcc: formatAddresses(parseAddresses(f.bcc)),
        attachments: filesNow.current, draftId: draftId.current,
      });
      onSent?.(r);
    } catch (e) { closed.current = false; setError(e.message); setSending(false); }
  };

  const people = [to, cc].filter(Boolean).join(", ");
  const openInvite = () => {
    const slot = defaultSlot();
    setInvite({ title: inviteTitle(subject), allDay: false, date: slot.date, endDate: slot.date, start: slot.start, end: addMinutes(slot.start, 30), meet: true, guests: inviteGuests({ to, cc, bcc }, mine) });
  };
  const invited = (ev, how) => {
    setInvite(null);
    const el = body.current;
    if (el && ev) {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const holder = document.createElement("div");
      holder.innerHTML = inviteHtml(ev, tz);
      const anchor = [...el.children].find((c) => c.matches(".gmail_signature, .gmail_quote") || c.querySelector(".gmail_signature, .gmail_quote"));
      const frag = document.createDocumentFragment();
      while (holder.firstChild) frag.appendChild(holder.firstChild);
      if (anchor) el.insertBefore(frag, anchor); else el.appendChild(frag);
      touched();
    }
    const file = how?.invite && fileRef({ kind: "upload", ...how.invite });
    if (file) {
      madeEvents.current = [...madeEvents.current, { id: ev.id, calendarId: ev.calendarId, title: ev.title }];
      const next = [...filesNow.current.filter((x) => x.filename !== INVITE_FILE), file];
      filesNow.current = next;
      setFiles(next);
      notify?.(`Invite added to this email${ev?.meet ? " with the Meet link" : ""} — guests get it when you press Send`);
      return;
    }
    notify?.(how?.invited ? `Invite sent to ${how.invited} ${how.invited === 1 ? "guest" : "guests"}${ev?.meet ? " — the Meet link is in the email" : ""}` : `On your calendar${ev?.meet ? " — the Meet link is in the email" : ""}`);
  };
  const [dropping, setDropping] = useState(false);
  const dragDepth = useRef(0);
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  const dropProps = minimized || sheet ? {} : {
    onDragEnter: (e) => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth.current += 1; setDropping(true); },
    onDragOver: (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; },
    onDragLeave: (e) => { if (!hasFiles(e)) return; dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDropping(false); },
    onDrop: (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); dragDepth.current = 0; setDropping(false);
      const dropped = [...e.dataTransfer.files].filter((f) => f.type || f.size);
      if (dropped.length) addFiles(dropped); else setError("Drop files, not folders — zip a folder first.");
    },
  };
  const add = (picked) => {
    const refs = fileRefs(picked);
    const problem = attachProblem(filesNow.current, refs);
    if (problem) { setError(problem); return false; }
    setError("");
    setFiles((prev) => addRefs(prev, refs));
    return true;
  };
  const addFiles = async (list) => {
    const picked = [...(list || [])];
    const sized = picked.map((f) => fileRef({ kind: "upload", filename: f.name, mime: f.type, size: f.size, content_base64: "x" }));
    const problem = attachProblem(filesNow.current, sized);
    if (problem) { setError(problem); return; }
    const read = await Promise.all(picked.map(async (f) => fileRef({ kind: "upload", filename: f.name, mime: f.type || "application/octet-stream", size: f.size, content_base64: await fileToB64(f) })));
    add(read);
  };
  const saveToDrive = async (r) => {
    setToDrive((p) => ({ ...p, [r.key]: "saving" }));
    try {
      const out = r.kind === "upload"
        ? await filesCall("upload", { to: "drive", file: r, people })
        : await filesCall("to_drive", { messageId: r.messageId, partIds: [r.partId || r.attachmentId], people });
      setToDrive((p) => ({ ...p, [r.key]: "saved" }));
      notify?.(`${out.saved?.[0]?.already ? "Already in" : "Saved to"} ${out.folder} in Drive`);
    } catch (e) { setToDrive((p) => ({ ...p, [r.key]: undefined })); setError(e.message); }
  };

  const input = { width: "100%", border: "none", borderBottom: "1px solid " + C.border, background: "transparent", color: C.text, font: "inherit", fontSize: sheet ? 16 : 14, padding: "9px 2px", outline: "none" };
  const label = { fontSize: 12.5, color: C.faint, width: 52, flex: "none" };
  const line = (l, v, set, extra) => (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span style={label}>{l}</span>
      {l === "Subject"
        ? <input value={v} onChange={(e) => set(e.target.value)} style={input} aria-label={l} spellCheck={false} inputMode="text" autoCapitalize="sentences" autoCorrect="on" />
        : <AddressInput C={C} inputRef={l === "To" ? toRef : undefined} value={v} onChange={set} style={input} aria-label={l} spellCheck={false} inputMode="email" autoCapitalize="off" autoCorrect="off" />}
      {extra}
    </div>
  );

  return (
    <div className="tv-toast" role="dialog" aria-label={minimized ? "Minimized message" : "New message"} {...dropProps} style={minimized ? {
      position: "fixed", right: dockRight, bottom: 0, zIndex: 890, width: 280,
      background: C.card, border: "1px solid " + C.border, borderBottom: "none", borderRadius: "12px 12px 0 0", boxShadow: C.shadowLoud, display: "flex", flexDirection: "column",
    } : sheet ? {
      position: "fixed", left: 0, right: 0, top: vh ? vh.top : 0, zIndex: 900, height: vh ? vh.h : "100dvh",
      background: C.card, display: "flex", flexDirection: "column", paddingTop: vh && vh.top ? 0 : "env(safe-area-inset-top)",
    } : {
      position: "fixed", right: box.right, bottom: 0, zIndex: 900, width: box.w, height: box.h,
      background: C.card, border: "1px solid " + C.border, borderRadius: "16px 16px 0 0", boxShadow: C.shadowLoud, display: "flex", flexDirection: "column",
    }}>
      {!minimized && !sheet && <>
        <div role="separator" aria-orientation="vertical" aria-label="Resize the width" title="Drag to widen or narrow · double-click to reset"
          onPointerDown={grab("l", "ew-resize")} onDoubleClick={() => resetPane("compose")}
          style={{ position: "absolute", left: -4, top: 14, bottom: 0, width: 8, cursor: "ew-resize", zIndex: 2, touchAction: "none" }} />
        <div role="separator" aria-orientation="horizontal" aria-label="Resize the height" title="Drag to make it taller or shorter · double-click to reset"
          onPointerDown={grab("t", "ns-resize")} onDoubleClick={() => resetPane("compose")}
          style={{ position: "absolute", top: -4, left: 14, right: 0, height: 8, cursor: "ns-resize", zIndex: 2, touchAction: "none" }} />
        <div aria-hidden onPointerDown={grab("lt", "nwse-resize")} onDoubleClick={() => resetPane("compose")}
          style={{ position: "absolute", left: -4, top: -4, width: 18, height: 18, cursor: "nwse-resize", zIndex: 3, touchAction: "none" }} />
      </>}
      <div onClick={minimized ? () => onMinimize?.(false) : undefined} title={minimized ? "Open the draft" : undefined}
        style={{ display: "flex", alignItems: "center", gap: 10, padding: minimized ? "10px 12px" : "12px 16px", borderBottom: minimized ? "none" : "1px solid " + C.border, cursor: minimized ? "pointer" : "default" }}>
        <strong style={{ fontSize: minimized ? 14 : 15, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{subject || "New message"}</strong>
        {!minimized && <span style={{ fontSize: 12.5, color: C.faint }}>{status}</span>}
        {onMinimize && !sheet && <button onClick={(e) => { e.stopPropagation(); onMinimize(!minimized); }} aria-label={minimized ? "Open the draft" : "Minimize"} title={minimized ? "Open" : "Minimize — it waits at the bottom of the screen"}
          style={{ border: "none", background: "transparent", color: C.text2, fontSize: 16, fontWeight: 800, width: 32, height: 32, borderRadius: 8, cursor: "pointer" }}>{minimized ? "↑" : "—"}</button>}
        <button onClick={(e) => { e.stopPropagation(); close(); }} aria-label="Close (saves to Drafts)" title="Close — saves to Drafts" style={{ border: "none", background: "transparent", color: C.text2, fontSize: 16, width: 32, height: 32, borderRadius: 8, cursor: "pointer" }}>✕</button>
      </div>
      <div style={{ display: minimized ? "none" : "contents" }}>
      <div style={{ padding: "4px 16px 0" }}>
        {line("To", to, setTo, !showCc && <button onClick={() => setShowCc(true)} style={{ border: "none", background: "none", color: C.text2, font: "inherit", fontSize: 13, cursor: "pointer", whiteSpace: "nowrap" }}>Cc Bcc</button>)}
        {showCc && line("Cc", cc, setCc)}
        {showCc && line("Bcc", bcc, setBcc)}
        {line("Subject", subject, setSubject)}
      </div>
      <div ref={body} contentEditable suppressContentEditableWarning onInput={touched} aria-label="Message"
        style={{ flex: 1, overflowY: "auto", padding: "14px 16px", fontSize: sheet ? 16 : 14, lineHeight: 1.55, color: C.text, outline: "none", wordBreak: "break-word" }} />
      {files.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "8px 16px", borderTop: "1px solid " + C.border, maxHeight: 120, overflowY: "auto" }}>
          {files.map((a) => <Chip key={a.key} C={C} file={a} drive={toDrive[a.key]} onOpen={() => setPreview(a)} onDrive={(a.origin || a.kind) === "drive" ? null : () => saveToDrive(a)}
            onRemove={() => setFiles((p) => p.filter((x) => x.key !== a.key))} />)}
        </div>
      )}
      {error && <div role="alert" style={{ margin: "0 16px 8px", padding: "8px 12px", borderRadius: 10, background: C.roseTint, color: C.rose, fontSize: 13.5, display: "flex", gap: 8 }}>
        <span style={{ flex: 1 }}>{error}</span><button onClick={() => setError("")} aria-label="Dismiss" style={{ border: "none", background: "none", color: C.rose, cursor: "pointer" }}>✕</button></div>}
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 16px", paddingBottom: sheet && !(vh && vh.h < window.innerHeight - 80) ? "max(12px, env(safe-area-inset-bottom))" : 12, borderTop: "1px solid " + C.border }}>
        <Button C={C} kind="primary" onClick={send} disabled={sending}>{sending ? "Sending…" : "Send"}</Button>
        <div style={{ position: "relative" }}>
          <button type="button" onClick={() => setMenu((v) => !v)} aria-haspopup="menu" aria-expanded={menu}
            style={{ border: "none", background: menu ? C.inset : "transparent", fontSize: 14, fontWeight: 700, color: C.text2, cursor: "pointer", padding: "8px 10px", borderRadius: 8, minHeight: 40, font: "inherit" }}>📎 Attach ▾</button>
          {menu && (
            <div role="menu" style={{ position: "absolute", bottom: "calc(100% + 6px)", left: 0, zIndex: 2, minWidth: 190, background: C.card, border: "1px solid " + C.border, borderRadius: 12, boxShadow: C.shadowLoud, padding: 4 }}>
              <label role="menuitem" style={menuItem(C)}>
                From computer<input type="file" multiple onChange={(e) => { setMenu(false); addFiles(e.target.files); e.target.value = ""; }} style={{ display: "none" }} />
              </label>
              <button role="menuitem" type="button" style={menuItem(C)} onClick={() => { setMenu(false); setPicker("drive"); }}>From Drive</button>
              <button role="menuitem" type="button" style={menuItem(C)} onClick={() => { setMenu(false); setPicker("email"); }}>From email</button>
            </div>
          )}
        </div>
        <button type="button" onClick={openInvite} title="Make a calendar invite for the people on this email, with a Google Meet link"
          style={{ border: "none", background: invite ? C.inset : "transparent", fontSize: 14, fontWeight: 700, color: C.text2, cursor: "pointer", padding: "8px 10px", borderRadius: 8, minHeight: 40, font: "inherit" }}>📅 Invite</button>
        <span style={{ flex: 1 }} />
        <Button C={C} onClick={discard}>Discard</Button>
      </div>
      </div>
      {dropping && (
        <div aria-hidden style={{ position: "absolute", inset: 0, zIndex: 5, borderRadius: sheet ? 0 : "16px 16px 0 0", border: "2px dashed " + (C.accSolid || C.text), background: C.card + "ee", display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none", fontSize: 17, fontWeight: 800, color: C.text }}>
          📎 Drop files to attach
        </div>
      )}
      {picker && <MailAttachPicker C={C} source={picker} people={people} threadId={init.threadId} have={files} sheet={sheet}
        onClose={() => setPicker(null)} onPick={(refs) => { if (add(refs)) setPicker(null); }} />}
      {preview && <FilePreview C={C} file={preview} sheet={sheet} onClose={() => setPreview(null)} />}
      {invite && <CalendarEventForm C={C} init={invite} sheet={sheet} inEmail onDone={invited} onClose={() => setInvite(null)} />}
    </div>
  );
}

const menuItem = (C) => ({ display: "block", width: "100%", textAlign: "left", border: "none", background: "transparent", color: C.text, font: "inherit", fontSize: 14, fontWeight: 600, padding: "10px 12px", borderRadius: 8, cursor: "pointer", minHeight: 40, boxSizing: "border-box" });
const KIND_ICON = { upload: "", gmail: "✉ ", drive: "△ " };

function Chip({ C, file, drive, onDrive, onRemove, onOpen }) {
  const from = file.origin || file.kind;
  const label = `${KIND_ICON[from] || ""}${file.filename}${file.size ? ` · ${fileSize(file.size)}` : ""}`;
  const where = from === "drive" ? "from Drive" : from === "gmail" ? "from an email" : "from your computer";
  return (
    <span title={`${file.filename} — ${where}`} style={{ display: "inline-flex", alignItems: "center", gap: 2, maxWidth: "100%", background: C.inset, border: "1px solid " + C.border, borderRadius: 999, padding: "3px 4px 3px 11px", fontSize: 12.5, color: C.text }}>
      <button onClick={onOpen} aria-label={`Open ${file.filename}`} title="Open"
        style={{ border: "none", background: "none", padding: 0, font: "inherit", color: "inherit", cursor: "pointer", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginRight: 4, minWidth: 0 }}>{label}</button>
      {onDrive && <button onClick={onDrive} disabled={!!drive} aria-label={`Save ${file.filename} to Drive`} title={drive === "saved" ? "Saved to Drive" : "Save to Drive"}
        style={{ border: "none", background: "none", color: drive === "saved" ? C.tealText : C.text2, cursor: drive ? "default" : "pointer", fontSize: 12, height: 22, padding: "0 6px", borderRadius: 999, whiteSpace: "nowrap" }}>{drive === "saving" ? "…" : drive === "saved" ? "✓ Drive" : "→ Drive"}</button>}
      <button onClick={onRemove} aria-label={`Remove ${file.filename}`} style={{ border: "none", background: "none", color: C.text2, cursor: "pointer", fontSize: 12, width: 22, height: 22, borderRadius: 999 }}>✕</button>
    </span>
  );
}
