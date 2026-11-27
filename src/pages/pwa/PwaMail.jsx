import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pill, Skeleton } from "../../components/ui";
import MailCompose from "../../components/mail/MailCompose";
import { BoardStrip, Message } from "../../components/mail/MailReader";
import { TaskChips } from "../../components/mail/TaskChips";
import { MarkPaidDrawer } from "../../components/receipts/invoices";
import { mailCall } from "../../lib/mailApi";
import { messageFiles } from "../../lib/mailFiles";
import { authFetch } from "../../lib/authFetch";
import { FOLDERS, SORTS, SORT_IDS, sortRows, listSource, ageText, ageTone, displayName, listDate, parseAddresses, replyInit } from "../../lib/mailbox";
import { hiddenDupes, shownTasks, shownAsks, invoiceAskText } from "../../lib/mailTasks";
import { Screen, Sheet, ChipRow, Chip, Toast, iconBtn, field, TAP } from "./kit";

const FOLDER_KEY = "tenplus_pwa_mail_folder";
const SORT_KEY = "tenplus_pwa_mail_sort";
const savedFolder = (dflt) => { try { return localStorage.getItem(FOLDER_KEY) || dflt; } catch { return dflt; } };
const SYNC_EVERY = 120000;
const TURN_VIEW = "TURN";

export default function PwaMail({ C, active, openThread, onOpened, onBadge, refreshSignal }) {
  const [boot, setBoot] = useState(null);
  const [bootErr, setBootErr] = useState("");
  const [board, setBoard] = useState(null);
  const [syncedAt, setSyncedAt] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [folder, setFolder] = useState(() => (savedFolder(TURN_VIEW) === "UNREAD" ? "INBOX" : savedFolder(TURN_VIEW)));
  const [sort, setSort] = useState(() => { if (savedFolder(TURN_VIEW) === "UNREAD") return "unread_only"; try { const v = localStorage.getItem(SORT_KEY); return SORT_IDS.has(v) ? v : "newest"; } catch { return "newest"; } });
  const src = listSource(folder, sort);
  const [q, setQ] = useState("");
  const [list, setList] = useState(null);
  const [listErr, setListErr] = useState("");
  const [openId, setOpenId] = useState(null);
  const [compose, setCompose] = useState(null);
  const [toast, setToast] = useState(null);
  const [payInv, setPayInv] = useState(null);
  const toastTimer = useRef(null);
  const listSeq = useRef(0);

  useEffect(() => { try { localStorage.setItem(FOLDER_KEY, folder); } catch {  } }, [folder]);
  useEffect(() => { try { localStorage.setItem(SORT_KEY, sort); } catch {  } }, [sort]);

  const notify = useCallback((msg, t = "teal", action) => {
    clearTimeout(toastTimer.current);
    setToast({ msg, t, action, k: Date.now() });
    toastTimer.current = setTimeout(() => setToast(null), action ? 6000 : 3500);
  }, []);

  const loadBoot = useCallback(() => mailCall("boot").then((b) => { setBoot(b); setBootErr(""); }).catch((e) => setBootErr(e.message)), []);
  const loadBoard = useCallback(() => mailCall("board").then((d) => { setBoard(d.rows); setSyncedAt(d.synced_at); }).catch(() => {}), []);
  const loadList = useCallback((more) => {
    const my = ++listSeq.current;
    if (src === TURN_VIEW) return Promise.resolve();
    setListErr("");
    if (!more) setList((l) => (l && l.folder === src && l.q === q ? l : null));
    return mailCall("list", { folder: src, q, pageToken: more || undefined })
      .then((d) => {
        if (my !== listSeq.current) return;
        setList((l) => ({ folder: src, q, rows: more && l && l.folder === src && l.q === q ? [...l.rows, ...d.rows] : d.rows, next: d.nextPageToken }));
        if (src === "UNREAD" && !q && !more && !d.nextPageToken) setBoot((b) => (b && b.counts && b.counts.inboxUnread !== d.rows.length ? { ...b, counts: { ...b.counts, inboxUnread: d.rows.length } } : b));
      })
      .catch((e) => { if (my === listSeq.current) setListErr(e.message); });
  }, [src, q]);
  const sync = useCallback(async (loud) => {
    setSyncing(true);
    try { await mailCall("sync"); } catch (e) { if (loud) notify(e.message, "rose"); }
    setSyncing(false);
    loadBoard();
  }, [loadBoard, notify]);
  const refresh = useCallback((loud) => { loadBoot(); sync(loud); loadList(); }, [loadBoot, sync, loadList]);

  useEffect(() => { loadBoot(); loadBoard(); sync(false); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (boot) loadList(); }, [boot?.me?.email, src, q]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const tick = () => { if (document.visibilityState === "visible" && active) refresh(false); };
    const id = setInterval(tick, SYNC_EVERY);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", tick); };
  }, [refresh, active]);

  useEffect(() => { if (refreshSignal) refresh(false); }, [refreshSignal]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (openThread) { setOpenId(openThread); onOpened?.(); } }, [openThread]);   // eslint-disable-line react-hooks/exhaustive-deps

  const me = boot?.me || {};
  const mine = useMemo(() => [...new Set([...(me.aliases || []), me.email].filter(Boolean).map((e) => e.toLowerCase()))], [me.aliases, me.email]);
  const turnRows = useMemo(() => (board || []).filter((r) => r.whose_turn === "us"), [board]);
  const hide = useMemo(() => hiddenDupes(board || []), [board]);

  useEffect(() => { onBadge?.(turnRows.length); }, [turnRows.length, onBadge]);

  const startReply = (m, mode, lead) => setCompose(replyInit(m, mode, { mine, signature: me.signature, lead }));
  const newMessage = () => setCompose({ key: Date.now(), html: `<div><br></div>${me.signature ? `<div><br></div><div class="gmail_signature">${me.signature}</div>` : ""}` });
  const openDraft = async (draftId) => {
    try {
      const d = await mailCall("draft_get", { draftId });
      setCompose({ key: Date.now(), draftId, to: d.to, cc: d.cc, bcc: d.bcc, subject: d.subject, html: d.html || (d.text || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>"), threadId: d.threadId, inReplyTo: d.inReplyTo, references: d.references, attachments: messageFiles(d, { all: true }) });
    } catch (e) { notify(e.message, "rose"); }
  };
  const replyToThread = async (threadId, lead) => {
    try {
      const t = await mailCall("thread", { id: threadId, peek: true });
      const last = t.messages[t.messages.length - 1];
      if (last) startReply(last, "reply", lead);
    } catch (e) { notify(e.message, "rose"); }
  };
  const untrash = async (r) => {
    setToast(null);
    try { await mailCall("untrash", { threadIds: [r.id] }); notify("Restored"); } catch (e) { notify(e.message, "rose"); }
    loadList(); loadBoard(); loadBoot();
  };
  const swipeTrash = async (r) => {
    setList((l) => l && { ...l, rows: l.rows.filter((x) => x.id !== r.id) });
    try {
      await mailCall("trash", { threadIds: [r.id] });
      notify("Moved to Trash", "teal", { label: "Undo", run: () => untrash(r) });
      loadBoard(); loadBoot();
    } catch (e) { notify(e.message, "rose"); loadList(); }
  };
  const swipeUnread = async (r) => {
    const unread = !r.unread;
    setList((l) => l && { ...l, rows: src === "UNREAD" && !unread ? l.rows.filter((x) => x.id !== r.id) : l.rows.map((x) => (x.id === r.id ? { ...x, unread } : x)) });
    try {
      await mailCall("modify", { threadIds: [r.id], add: unread ? ["UNREAD"] : [], remove: unread ? [] : ["UNREAD"] });
      notify(unread ? "Marked unread" : "Marked read");
      loadBoot();
    } catch (e) { notify(e.message, "rose"); loadList(); }
  };
  const markDone = async (threadId) => {
    setBoard((rows) => (rows || []).filter((x) => x.thread_id !== threadId));
    try { await mailCall("board_done", { threadId }); notify("Off the board until they write again"); } catch (e) { notify(e.message, "rose"); loadBoard(); }
  };
  const closeTask = async (threadId, t, how) => {
    const gone = (y, tid) => (tid === threadId && y.id === t.id) || (t.gantt_id && y.gantt_id === t.gantt_id);
    setBoard((rows) => (rows || []).map((x) => ({ ...x, tasks: (x.tasks || []).filter((y) => !gone(y, x.thread_id)) })));
    setList((l) => l && { ...l, rows: l.rows.map((x) => (x.tasks?.length ? { ...x, tasks: x.tasks.filter((y) => !gone(y, x.threadId || x.id)) } : x)) });
    try {
      const r = await mailCall(how === "done" ? "task_done" : "task_dismiss", { threadId, taskId: t.id });
      notify(how === "done" ? (r.gantt === "ticked" ? "Done — ticked on the Gantt too" : "Done") : "Not a task — it won't come back");
    } catch (e) { notify(e.message, "rose"); loadList(); }
    loadBoard();
  };
  const taskAct = (threadId, after) => ({
    done: (t) => closeTask(t.thread_id || threadId, t, "done").then(() => after?.()),
    dismiss: (t) => closeTask(t.thread_id || threadId, t, "dismiss").then(() => after?.()),
    pay: (inv) => setPayInv({ inv, after }),
    askInvoice: (t) => { const id = t.thread_id || threadId; replyToThread(id, invoiceAskText(t, (board || []).find((b) => b.thread_id === id)?.counterpart_name)); },
    openDraft,
    fill: async (t) => {
      try {
        await authFetch("/.netlify/functions/forms-background", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "fill", threadId: t.thread_id || threadId, taskId: t.id }) });
        notify("Filling the form — the tag updates in a minute");
        setTimeout(() => { loadBoard(); after?.(); }, 45000);
      } catch (e) { notify(e.message, "rose"); }
    },
  });

  if (bootErr && !boot) {
    return (
      <div style={{ padding: "24px 4px", color: C.text2, fontSize: 15, lineHeight: 1.5 }}>
        <div style={{ color: C.amber, fontWeight: 700, marginBottom: 8 }}>{bootErr}</div>
        Connect Gmail once from the desktop's Mail tab, then come back here.
        <div><button onClick={loadBoot} style={{ ...field(C), width: "auto", marginTop: 14, fontWeight: 700, cursor: "pointer" }}>Try again</button></div>
      </div>
    );
  }

  const labels = boot?.labels || [];
  const folderLabel = folder === TURN_VIEW ? "Your turn" : folder === "ALL" ? "All mail" : FOLDERS.find((f) => f.id === folder)?.label || labels.find((l) => l.id === folder)?.name || folder;
  const pick = (f) => { setFolder(f); setQ(""); };

  return (
    <div>
      <form onSubmit={(e) => { e.preventDefault(); const v = e.target.elements.q.value.trim(); if (folder === TURN_VIEW && v) setFolder("ALL"); setQ(v); e.target.elements.q.blur(); }}
        style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10 }}>
        <input key={folder + "|" + q} name="q" type="search" defaultValue={q} placeholder="Search all mail" aria-label="Search all mail"
          enterKeyHint="search" style={{ ...field(C), borderRadius: 999, padding: "9px 16px" }} />
        <button onClick={newMessage} type="button" aria-label="Compose" style={{ ...iconBtn(C), background: C.roseFill, color: "#fff", borderRadius: 999, fontSize: 19 }}>✎</button>
      </form>

      <ChipRow>
        <Chip C={C} on={folder === TURN_VIEW} onClick={() => pick(TURN_VIEW)} count={board ? turnRows.length : null} tone="rose">Your turn</Chip>
        {FOLDERS.map((f) => (
          <Chip key={f.id} C={C} on={folder === f.id} onClick={() => pick(f.id)}
            count={f.id === "INBOX" ? boot?.counts?.inboxUnread : f.id === "DRAFT" ? boot?.counts?.drafts : null}>{f.label}</Chip>
        ))}
        <Chip C={C} on={folder === "ALL"} onClick={() => pick("ALL")}>All mail</Chip>
        {labels.map((l) => (
          <Chip key={l.id} C={C} on={folder === l.id} onClick={() => pick(l.id)}>
            <span style={{ width: 9, height: 9, borderRadius: 3, background: l.color || C.faint }} />{l.name}
          </Chip>
        ))}
      </ChipRow>
      {folder !== TURN_VIEW && (
        <ChipRow>
          {SORTS.map((o) => <Chip key={o.id} C={C} on={sort === o.id} onClick={() => setSort(o.id)}>{o.label}</Chip>)}
        </ChipRow>
      )}

      {folder === TURN_VIEW
        ? <TurnList C={C} rows={turnRows} loading={!board} hide={hide} syncedAt={syncedAt} syncing={syncing} onSync={() => sync(true)}
            onOpen={(r) => setOpenId(r.thread_id)} onReply={(r) => replyToThread(r.thread_id)} onDone={(r) => markDone(r.thread_id)} taskAct={taskAct} />
        : <MailList C={C} list={list} sort={sort} err={listErr} q={q} folder={folder} folderLabel={folderLabel} labels={labels}
            onOpen={(r) => (r.isDraft ? openDraft(r.draftId) : setOpenId(r.id))} onTrash={swipeTrash} onUnread={swipeUnread} onMore={() => loadList(list?.next)} onRefresh={() => refresh(true)} syncing={syncing} taskAct={taskAct} />}

      {openId && <Reader key={openId} C={C} threadId={openId} labels={labels} folder={folder} notify={notify}
        onReply={startReply} onClose={() => setOpenId(null)} onDone={(id) => { markDone(id); setOpenId(null); }}
        taskAct={taskAct} onChanged={() => { loadList(); loadBoard(); loadBoot(); }} />}

      {compose && <MailCompose key={compose.key} C={C} init={compose} notify={notify} mine={mine} sheet
        onClose={() => { setCompose(null); if (folder === "DRAFT") loadList(); loadBoot(); }}
        onSent={() => { setCompose(null); notify("Sent"); loadList(); loadBoard(); loadBoot(); }} />}

      {payInv && <MarkPaidDrawer inv={payInv.inv} C={C} onClose={() => setPayInv(null)}
        onConfirmed={() => { const after = payInv.after; setPayInv(null); notify("Marked paid in Finance — the tag clears"); loadBoard(); after?.(); }} />}

      <Toast C={C} toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}

function TurnList({ C, rows, loading, hide, syncedAt, syncing, onSync, onOpen, onReply, onDone, taskAct }) {
  const stale = syncedAt && Date.now() - new Date(syncedAt).getTime() > 20 * 60000;
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "2px 2px 10px" }}>
        <span style={{ flex: 1, fontSize: 12.5, color: stale ? C.amber : C.faint }}>{syncedAt ? `Updated ${ageText(syncedAt)} ago` : "Not read yet"}</span>
        <button onClick={onSync} disabled={syncing} style={{ border: "none", background: "none", color: C.tealText, font: "inherit", fontSize: 13.5, fontWeight: 700, cursor: "pointer", minHeight: 32 }}>{syncing ? "Reading mail…" : "↻ Update"}</button>
      </div>
      {loading ? <Skeleton C={C} rows={5} /> : !rows.length
        ? <Empty C={C}>Nothing is waiting on you.</Empty>
        : rows.map((r) => {
          const tasks = shownTasks(r, hide);
          const ageT = ageTone(r.last_message_at);
          return (
            <div key={r.thread_id} style={card(C)}>
              <button onClick={() => onOpen(r)} style={rowBtn(C)}>
                <span style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                  <strong style={{ fontSize: 16, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.counterpart_name || r.counterpart_email || "Unknown"}</strong>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: ageT === "rose" ? C.rose : ageT === "amber" ? C.amber : C.faint, flex: "none" }}>{ageText(r.last_message_at)}</span>
                </span>
                {r.vendor_name && <span style={{ fontSize: 13, fontWeight: 700, color: C.tealText }}>{r.vendor_name}</span>}
                <span style={{ fontSize: 13.5, color: C.faint, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.subject}</span>
                {r.last_said && <span style={{ fontSize: 14.5, color: C.text2, lineHeight: 1.4 }}>{r.last_said}</span>}
                {shownAsks(r).length > 0 && (
                  <span style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 2 }}>
                    {shownAsks(r).map((a, j) => <Pill key={j} C={C} tone={a.by === "us" ? "rose" : "amber"} style={{ whiteSpace: "normal" }}>{a.by === "us" ? "You: " : "Them: "}{a.what}</Pill>)}
                  </span>
                )}
              </button>
              {tasks.length > 0 && <TaskChips C={C} tasks={tasks} act={taskAct(r.thread_id)} style={{ marginTop: 10 }} />}
              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                <button onClick={() => onReply(r)} style={{ ...pillBtn(C), flex: 1, background: C.text, color: C.bg, border: "none" }}>Reply</button>
                <button onClick={() => onOpen(r)} style={{ ...pillBtn(C), flex: 1 }}>Open</button>
                <button onClick={() => onDone(r)} aria-label="Done — take it off the board" style={{ ...pillBtn(C), width: TAP, padding: 0 }}>✕</button>
              </div>
            </div>
          );
        })}
    </div>
  );
}

function MailList({ C, list, sort, err, q, folder, folderLabel, labels, onOpen, onTrash, onUnread, onMore, onRefresh, syncing, taskAct }) {
  const rows = useMemo(() => sortRows(list?.rows, sort), [list, sort]);
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "2px 2px 6px" }}>
        <span style={{ flex: 1, fontSize: 13.5, fontWeight: 800, color: C.text2 }}>{q ? `“${q}” in all mail` : folderLabel}</span>
        <button onClick={onRefresh} disabled={syncing} style={{ border: "none", background: "none", color: C.tealText, font: "inherit", fontSize: 13.5, fontWeight: 700, cursor: "pointer", minHeight: 32 }}>↻ Refresh</button>
      </div>
      {err && <div style={{ padding: "12px 4px", color: C.rose, fontSize: 14.5 }}>{err}</div>}
      {!list && !err && <Skeleton C={C} rows={8} />}
      {list && !rows.length && !err && <Empty C={C}>{q ? "Nothing matches in any folder." : sort === "unread_only" ? `Nothing unread in ${folderLabel}${list.next ? " so far" : ""}.` : `${folderLabel} is empty.`}</Empty>}
      {list && rows.length > 0 && (
        <div style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 16, overflow: "hidden" }}>
          {rows.map((r, i) => {
            const names = folder === "SENT" || r.isDraft ? `To: ${parseAddresses(r.to).map(displayName).join(", ") || "—"}` : (r.people || []).join(", ") || displayName(parseAddresses(r.from)[0]);
            const tags = labels.filter((l) => (r.labelIds || []).includes(l.id) && l.id !== folder);
            const inTrash = folder === "TRASH" || (r.labelIds || []).includes("TRASH");
            const left = !r.isDraft && !inTrash ? { label: "Trash", icon: <TrashIcon />, bg: C.roseFill, run: () => onTrash(r) } : null;
            const right = !r.isDraft ? { label: r.unread ? "Read" : "Unread", icon: <span style={{ width: 12, height: 12, borderRadius: "50%", background: r.unread ? "transparent" : "#fff", border: "2px solid #fff" }} />, bg: C.teal, run: () => onUnread(r) } : null;
            return (
              <SwipeRow key={(r.draftId || r.id) + i} C={C} left={left} right={right} style={{ borderTop: i ? "1px solid " + C.border : "none" }}>
              <button onClick={() => onOpen(r)}
                style={{ ...rowBtn(C), background: C.card, padding: "12px 14px 12px 12px", flexDirection: "row", gap: 8 }}>
                <span aria-label={r.unread ? "Unread" : undefined} style={{ width: 9, height: 9, borderRadius: "50%", background: r.unread ? C.tealDot : "transparent", flex: "none", marginTop: 6 }} />
                <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                    <span style={{ fontSize: 15.5, fontWeight: r.unread ? 800 : 400, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {names}{r.count > 1 ? <span style={{ color: C.faint, fontWeight: r.unread ? 600 : 400 }}> {r.count}</span> : null}
                    </span>
                    {r.attachment && <span role="img" aria-label="Has attachment" style={{ color: C.faint, flex: "none", alignSelf: "center", display: "inline-flex" }}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" /></svg></span>}
                    {r.starred && <span style={{ color: C.goldText }}>★</span>}
                    <span style={{ fontSize: 12.5, color: C.faint, flex: "none" }}>{r.date ? listDate(r.date) : ""}</span>
                  </span>
                  <span style={{ display: "flex", gap: 6, alignItems: "baseline", minWidth: 0 }}>
                    {(r.isDraft || r.hasDraft) && <span style={{ fontSize: 12.5, color: C.rose, fontWeight: 800, flex: "none" }}>Draft</span>}
                    {inTrash && folder !== "TRASH" && <span style={{ fontSize: 12.5, color: C.text2, fontWeight: 800, flex: "none" }}>In Trash</span>}
                    <span style={{ fontSize: 14.5, fontWeight: r.unread ? 700 : 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.subject || "(no subject)"}</span>
                  </span>
                  <span style={{ fontSize: 13.5, color: C.text2, lineHeight: 1.35, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{r.snippet}</span>
                  {tags.length > 0 && (
                    <span style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}>
                      {tags.map((l) => <span key={l.id} style={{ fontSize: 12, fontWeight: 700, background: l.color || C.inset, color: l.text || C.text2, borderRadius: 999, padding: "1px 8px" }}>{l.name}</span>)}
                    </span>
                  )}
                </span>
              </button>
              {}
              {r.tasks?.length > 0 && !r.isDraft && <TaskChips C={C} tasks={r.tasks} compact act={taskAct?.(r.threadId || r.id)} style={{ background: C.card, padding: "0 14px 12px 29px", marginTop: -4 }} />}
              </SwipeRow>
            );
          })}
        </div>
      )}
      {list?.next && <button onClick={onMore} style={{ ...pillBtn(C), width: "100%", marginTop: 12 }}>Older</button>}
    </div>
  );
}

const SWIPE_AT = 0.33;
function SwipeRow({ C, left, right, style, children }) {
  const ref = useRef(null);
  const g = useRef(null);
  const swiped = useRef(false);
  const [dx, setDx] = useState(0);
  const [settling, setSettling] = useState(false);
  const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const width = () => ref.current?.offsetWidth || 1;

  const down = (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    swiped.current = false;
    g.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), axis: null, dx: 0 };
    setSettling(false);
  };
  const move = (e) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    const mx = e.clientX - s.x, my = e.clientY - s.y;
    if (!s.axis) {
      if (Math.abs(mx) < 10 && Math.abs(my) < 10) return;
      s.axis = Math.abs(mx) > Math.abs(my) * 1.2 ? "x" : "y";
      if (s.axis === "x") { swiped.current = true; ref.current?.setPointerCapture?.(e.pointerId); }
    }
    if (s.axis !== "x") return;
    s.dx = (mx < 0 && !left) || (mx > 0 && !right) ? Math.max(-24, Math.min(24, mx / 4)) : mx;
    setDx(s.dx);
  };
  const end = (cancel) => (e) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    g.current = null;
    if (s.axis !== "x") return;
    const w = width(), v = s.dx;
    const flick = Math.abs(v) > 48 && Math.abs(v) / Math.max(1, performance.now() - s.t) > 0.6;
    const act = v < 0 ? left : right;
    setSettling(true);
    if (!cancel && act && (Math.abs(v) >= w * SWIPE_AT || flick)) {
      if (v < 0) { setDx(-w); setTimeout(act.run, reduce ? 0 : 180); }
      else { setDx(0); act.run(); }
    } else setDx(0);
  };

  const w = ref.current?.offsetWidth || 0;
  const armed = w && Math.abs(dx) >= w * SWIPE_AT;
  const side = dx < 0 ? left : dx > 0 ? right : null;
  return (
    <div ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={end(false)} onPointerCancel={end(true)}
      onClickCapture={(e) => { if (swiped.current) { e.stopPropagation(); e.preventDefault(); swiped.current = false; } }}
      style={{ position: "relative", overflow: "hidden", touchAction: "pan-y", ...style }}>
      {side && (
        <div aria-hidden="true" style={{ position: "absolute", inset: 0, background: side.bg, color: "#fff", display: "flex", alignItems: "center", justifyContent: dx < 0 ? "flex-end" : "flex-start", padding: "0 22px", gap: 8, fontSize: 14.5, fontWeight: 800 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, transform: `scale(${armed ? 1.12 : 1})`, opacity: armed ? 1 : 0.75, transition: "transform 140ms, opacity 140ms" }}>
            {dx < 0 ? <>{side.label}{side.icon}</> : <>{side.icon}{side.label}</>}
          </span>
        </div>
      )}
      <div style={{ position: "relative", transform: dx ? `translateX(${dx}px)` : undefined, transition: settling && !reduce ? "transform 180ms ease-out" : "none" }}
        onTransitionEnd={() => setSettling(false)}>
        {children}
      </div>
    </div>
  );
}

function Reader({ C, threadId, labels, folder, notify, onReply, onClose, onDone, taskAct, onChanged }) {
  const [t, setT] = useState(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);

  const load = useCallback(() => {
    setError("");
    return mailCall("thread", { id: threadId }).then((d) => {
      setT(d);
      setOpen((s) => (s.size ? s : new Set([d.messages[d.messages.length - 1]?.id])));
    }).catch((e) => setError(e.message));
  }, [threadId]);
  useEffect(() => { load(); }, [load]);

  const msgs = t?.messages || [];
  const last = msgs[msgs.length - 1];
  const labelIds = [...new Set(msgs.flatMap((m) => m.labelIds || []))];
  const tags = labels.filter((l) => labelIds.includes(l.id));
  const inInbox = labelIds.includes("INBOX"), starred = labelIds.includes("STARRED"), trashed = labelIds.includes("TRASH");

  const act = async (fn, done, leave) => {
    setBusy(true);
    try { await fn(); if (done) notify(done); onChanged?.(); if (leave) { onClose(); return; } await load(); }
    catch (e) { notify(e.message, "rose"); }
    setBusy(false);
  };
  const modify = (add, remove, done, leave) => act(() => mailCall("modify", { threadIds: [threadId], add, remove }), done, leave);

  const top = t && (
    <>
      {inInbox && <button disabled={busy} onClick={() => modify([], ["INBOX"], "Archived", true)} aria-label="Archive" style={iconBtn(C)}><ArchiveIcon /></button>}
      {!trashed && <button disabled={busy} onClick={() => act(() => mailCall("trash", { threadIds: [threadId] }), "Moved to Trash", true)} aria-label="Trash" style={iconBtn(C)}><TrashIcon /></button>}
      <button onClick={() => setMore(true)} aria-label="More" style={{ ...iconBtn(C), fontSize: 20, fontWeight: 800 }}>⋯</button>
    </>
  );
  const bar = t && last && (
    <div style={{ display: "flex", gap: 8 }}>
      <button onClick={() => onReply(last, "reply")} style={{ ...pillBtn(C), flex: 1, background: C.text, color: C.bg, border: "none" }}>Reply</button>
      <button onClick={() => onReply(last, "replyAll")} style={{ ...pillBtn(C), flex: 1 }}>Reply all</button>
      <button onClick={() => onReply(last, "forward")} style={{ ...pillBtn(C), flex: 1 }}>Forward</button>
    </div>
  );

  return (
    <Screen C={C} title={folder === TURN_VIEW ? "Your turn" : ""} label="Conversation" onBack={onClose} right={top} footer={bar}>
      {error && <p style={{ color: C.rose, fontSize: 14.5 }}>{error}</p>}
      {!t && !error && <Skeleton C={C} rows={6} />}
      {t && (
        <>
          <h2 style={{ margin: "0 0 10px", fontSize: 20, fontWeight: 800, color: C.text, lineHeight: 1.3 }}>{msgs[0]?.subject || "(no subject)"}</h2>
          {tags.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
              {tags.map((l) => <span key={l.id} style={{ fontSize: 12.5, fontWeight: 700, background: l.color || C.inset, color: l.text || C.text, borderRadius: 999, padding: "3px 10px" }}>{l.name}</span>)}
            </div>
          )}
          {t.board && t.board.status !== "noise" && <BoardStrip C={C} row={t.board} act={taskAct(threadId, () => { load(); onChanged?.(); })} />}
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {}
            {[...msgs].reverse().map((m) => (
              <Message key={m.id} C={C} m={m} open={open.has(m.id)} notify={notify} sheet
                toggle={() => setOpen((s) => { const n = new Set(s); n.has(m.id) ? n.delete(m.id) : n.add(m.id); return n; })}
                onReply={(mode) => onReply(m, mode)} />
            ))}
          </div>
        </>
      )}
      {more && t && (
        <Sheet C={C} title="Conversation" onClose={() => setMore(false)}>
          <SheetItem C={C} onClick={() => { setMore(false); modify(starred ? [] : ["STARRED"], starred ? ["STARRED"] : [], starred ? "Unstarred" : "Starred"); }}>{starred ? "★ Unstar" : "☆ Star"}</SheetItem>
          <SheetItem C={C} onClick={() => { setMore(false); modify(["UNREAD"], [], "Marked unread", true); }}>Mark unread</SheetItem>
          {!inInbox && !trashed && <SheetItem C={C} onClick={() => { setMore(false); modify(["INBOX"], [], "Moved to Inbox"); }}>Move to Inbox</SheetItem>}
          {trashed && <SheetItem C={C} onClick={() => { setMore(false); act(() => mailCall("untrash", { threadIds: [threadId] }), "Restored"); }}>Restore from Trash</SheetItem>}
          {t.board && t.board.status !== "noise" && t.board.status !== "done" && <SheetItem C={C} onClick={() => { setMore(false); onDone(threadId); }}>Done — off the board until they write</SheetItem>}
          <div style={{ fontSize: 13, fontWeight: 800, color: C.text2, margin: "14px 4px 6px" }}>Tags</div>
          {labels.length === 0 && <div style={{ fontSize: 14, color: C.faint, padding: "4px" }}>No tags yet — add one on the desktop's Mail.</div>}
          {labels.map((l) => {
            const on = labelIds.includes(l.id);
            return (
              <SheetItem key={l.id} C={C} onClick={() => modify(on ? [] : [l.id], on ? [l.id] : [], on ? `Removed ${l.name}` : `Tagged ${l.name}`)}>
                <span style={{ width: 11, height: 11, borderRadius: 3, background: l.color || C.faint }} />
                <span style={{ flex: 1 }}>{l.name}</span>
                <span style={{ color: on ? C.tealText : C.faint, fontWeight: 800 }}>{on ? "✓" : ""}</span>
              </SheetItem>
            );
          })}
        </Sheet>
      )}
    </Screen>
  );
}

function SheetItem({ C, onClick, children }) {
  return (
    <button onClick={onClick} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", minHeight: 48, border: "none", borderTop: "1px solid " + C.border, background: "none", color: C.text, font: "inherit", fontSize: 16, fontWeight: 600, textAlign: "left", padding: "0 4px", cursor: "pointer" }}>
      {children}
    </button>
  );
}

function Empty({ C, children }) {
  return <div style={{ padding: "28px 8px", textAlign: "center", fontSize: 15, color: C.text2 }}>{children}</div>;
}

const card = (C) => ({ background: C.card, border: "1px solid " + C.border, borderRadius: 16, padding: "14px 14px 12px", marginBottom: 10 });
const rowBtn = (C) => ({ display: "flex", flexDirection: "column", gap: 3, width: "100%", textAlign: "left", border: "none", background: "transparent", padding: 0, font: "inherit", color: C.text, cursor: "pointer", WebkitTapHighlightColor: "transparent" });
const pillBtn = (C) => ({ minHeight: TAP, border: "1px solid " + C.border, background: C.inset, color: C.text, borderRadius: 12, font: "inherit", fontSize: 15, fontWeight: 800, padding: "0 12px", cursor: "pointer", WebkitTapHighlightColor: "transparent" });

const ArchiveIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="4" width="18" height="5" rx="1.5" /><path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4" />
  </svg>
);
const TrashIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
  </svg>
);

