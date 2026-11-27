import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PageHeader, Tile, TileRow, Segmented, Button, Skeleton, Card, Flag } from "../ui";
import MoreInfo from "../MoreInfo";
import MailBoard from "./MailBoard";
import MailReader from "./MailReader";
import { openCompose, onComposeDone } from "../../lib/composeDock";
import { usePane, resetPane, dragFrom, clamp, listMax, PANES } from "../../lib/paneSize";
import MailStatus from "./MailStatus";
import MailCalendar from "./MailCalendar";
import MailOutreach from "./MailOutreach";
import MailNextTile from "./MailNextTile";
import { TaskChips } from "./TaskChips";
import { MarkPaidDrawer } from "../receipts/invoices";
import { hiddenDupes, shownTasks } from "../../lib/mailTasks";
import { nudgeText } from "../../lib/pulse";
import { invoiceAskText } from "../../lib/mailTasks";
import { mailCall } from "../../lib/mailApi";
import { cachedBoot, cachedList, putBoot, putList } from "../../lib/mailCache";
import { messageFiles } from "../../lib/mailFiles";
import { authFetch } from "../../lib/authFetch";
import { supabase } from "../../lib/supabase";
import { FOLDERS, SORTS, SORT_IDS, sortRows, listSource, replyInit, parseAddresses, displayName, listDate } from "../../lib/mailbox";

const VIEW_KEY = "tenplus_mail_view";
const FOLDER_KEY = "tenplus_mail_folder";
const SORT_KEY = "tenplus_mail_sort";
const savedFolder = () => { try { return localStorage.getItem(FOLDER_KEY) || "INBOX"; } catch { return "INBOX"; } };
const SYNC_EVERY = 120000;

export default function Mail({ C }) {
  const [boot, setBoot] = useState(cachedBoot);
  const [bootErr, setBootErr] = useState("");
  const [view, setView] = useState(() => { try { const v = localStorage.getItem(VIEW_KEY); return v === "mail" || v === "calendar" || v === "outreach" ? v : "status"; } catch { return "status"; } });
  const [board, setBoard] = useState(null);
  const [syncedAt, setSyncedAt] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [filter, setFilter] = useState("us");
  const [status, setStatus] = useState(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [folder, setFolder] = useState(() => (savedFolder() === "UNREAD" ? "INBOX" : savedFolder()));
  const [sort, setSort] = useState(() => { if (savedFolder() === "UNREAD") return "unread_only"; try { const v = localStorage.getItem(SORT_KEY); return SORT_IDS.has(v) ? v : "newest"; } catch { return "newest"; } });
  const src = listSource(folder, sort);
  const [q, setQ] = useState("");
  const [list, setList] = useState(() => cachedList(src, q));
  const [listErr, setListErr] = useState("");
  const [openId, setOpenId] = useState(null);
  const [readerStamp, setReaderStamp] = useState(0);
  const [toast, setToast] = useState(null);
  const [newTag, setNewTag] = useState("");
  const [payInv, setPayInv] = useState(null);
  const [wide, setWide] = useState(() => typeof window === "undefined" || window.innerWidth >= 1100);
  const toastTimer = useRef(null);
  const listSeq = useRef(0);
  const [listW, setListW] = usePane("list");
  const gridRef = useRef(null);
  const retryT = useRef(null);

  useEffect(() => { const f = () => setWide(window.innerWidth >= 1100); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  useEffect(() => { try { localStorage.setItem(VIEW_KEY, view); } catch {  } }, [view]);
  useEffect(() => { try { localStorage.setItem(FOLDER_KEY, folder); } catch {  } }, [folder]);
  useEffect(() => { try { localStorage.setItem(SORT_KEY, sort); } catch {  } }, [sort]);

  const notify = useCallback((msg, t = "teal", action) => {
    clearTimeout(toastTimer.current);
    setToast({ msg, t, action, k: Date.now() });
    toastTimer.current = setTimeout(() => setToast(null), action ? 6000 : 3800);
  }, []);

  const loadBoot = useCallback(() => mailCall("boot").then((b) => setBoot(putBoot(b))).catch((e) => setBootErr(e.message)), []);
  const loadBoard = useCallback(() => mailCall("board").then((d) => { setBoard(d.rows); setSyncedAt(d.synced_at); }).catch(() => {}), []);
  const loadStatus = useCallback(() => mailCall("status").then(setStatus).catch(() => {}), []);
  const loadList = useCallback((more) => {
    const my = ++listSeq.current;
    setListErr("");
    if (!more) setList((l) => (l && l.folder === src && l.q === q ? l : cachedList(src, q)));
    return mailCall("list", { folder: src, q, pageToken: more || undefined })
      .then((d) => {
        if (my !== listSeq.current) return;
        setList((l) => putList(src, q, { folder: src, q, rows: more && l && l.folder === src && l.q === q ? [...l.rows, ...d.rows] : d.rows, next: d.nextPageToken, more: !!more }));
        if (src === "UNREAD" && !q && !more && !d.nextPageToken) setBoot((b) => (b && b.counts && b.counts.inboxUnread !== d.rows.length ? { ...b, counts: { ...b.counts, inboxUnread: d.rows.length } } : b));
      })
      .catch((e) => {
        if (my !== listSeq.current) return;
        if (e.status === 429) {
          setList((l) => { if (!l || l.folder !== src || l.q !== q) setListErr("Gmail is busy — trying again in a moment…"); return l; });
          clearTimeout(retryT.current);
          retryT.current = setTimeout(() => { if (my === listSeq.current) loadList(more); }, 30000);
          return;
        }
        setListErr(e.message);
      });
  }, [src, q]);   // eslint-disable-line react-hooks/exhaustive-deps
  const sync = useCallback(async (quiet) => {
    setSyncing(true);
    try { await mailCall("sync"); } catch (e) { if (!quiet) notify(e.message, "rose"); }
    setSyncing(false);
    loadBoard();
    loadStatus();
  }, [loadBoard, loadStatus, notify]);

  useEffect(() => { loadBoot(); loadBoard(); loadStatus(); sync(true); }, []);
  useEffect(() => onComposeDone((how) => {
    if (how === "sent" || folder === "DRAFT" || folder === "SENT") loadList();
    if (how === "sent") loadBoard();
    mailCall("boot").then(setBoot).catch(() => {});
  }), [folder, loadList, loadBoard]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (boot) loadList(); }, [boot?.me?.email, src, q]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(retryT.current), []);
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === "visible") { sync(true); loadList(); mailCall("boot").then(setBoot).catch(() => {}); } }, SYNC_EVERY);
    return () => clearInterval(id);
  }, [sync, loadList]);

  const me = boot?.me || {};
  const mine = useMemo(() => [...new Set([...(me.aliases || []), me.email].filter(Boolean).map((e) => e.toLowerCase()))], [me.aliases, me.email]);
  const signature = me.signature ? `<div><br></div><div class="gmail_signature">${me.signature}</div>` : "";

  const setCompose = (init) => openCompose(init, { mine });
  const startReply = (m, mode, lead) => setCompose(replyInit(m, mode, { mine, signature: me.signature, lead }));
  const newMessage = () => setCompose({ key: Date.now(), html: `<div><br></div>${signature}` });
  const openDraft = async (row) => {
    try {
      const d = await mailCall("draft_get", { draftId: row.draftId });
      setCompose({ key: Date.now(), draftId: row.draftId, to: d.to, cc: d.cc, bcc: d.bcc, subject: d.subject, html: d.html || (d.text || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>"), threadId: d.threadId, inReplyTo: d.inReplyTo, references: d.references, attachments: messageFiles(d, { all: true }) });
    } catch (e) { notify(e.message, "rose"); }
  };
  const replyToThread = async (threadId, lead) => {
    try {
      const t = await mailCall("thread", { id: threadId, peek: true });
      const last = t.messages[t.messages.length - 1];
      if (last) startReply(last, "reply", lead);
    } catch (e) { notify(e.message, "rose"); }
  };
  const replyFromBoard = (r) => replyToThread(r.thread_id);
  const nudge = (threadId, row) => replyToThread(threadId, row?.next?.lead || nudgeText(row || { ball: { thread: (board || []).find((b) => b.thread_id === threadId) } }));
  const askInvoice = (threadId, t) => replyToThread(threadId, invoiceAskText(t, (board || []).find((b) => b.thread_id === threadId)?.counterpart_name));
  const find = ({ folder: f, q: query }) => { setFolder(f); setQ(query || ""); setOpenId(null); setView("mail"); };
  const mark = async (vendorId, kind) => {
    try { await mailCall("status_mark", { vendor_id: vendorId, kind }); notify(kind === "ordered" ? "Marked ordered" : kind === "not_needed" ? "Marked: no PO needed" : "Mark removed"); loadStatus(); }
    catch (e) { notify(e.message, "rose"); }
  };
  const setStep = async (vendorId, step, value, was) => {
    try {
      const d = new Date(), today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const r = await mailCall("status_set", { vendor_id: vendorId, step, value, today });
      notify(r.text || "Saved", "teal", was && was !== value ? { label: "Undo", run: () => { setToast(null); setStep(vendorId, step, was, null); } } : undefined);
    } catch (e) { notify(e.message, "rose"); }
    loadStatus();
  };
  const flagDelete = async (id) => {
    try { await mailCall("flag_delete", { id }); loadStatus(); } catch (e) { notify(e.message, "rose"); }
  };
  const link = async (threadId, pipeline) => {
    setBoard((rows) => (rows || []).map((x) => (x.thread_id === threadId ? { ...x, pipeline } : x)));
    try { await mailCall("link", { threadId, pipeline }); loadStatus(); } catch (e) { notify(e.message, "rose"); loadBoard(); }
  };
  const runVendors = useMemo(() => new Set((status?.pipelines?.[0]?.rows || []).map((r) => r.id)), [status]);
  const openFromBoard = (r) => { setOpenId(r.thread_id); setView("mail"); };
  const markDone = async (r) => {
    setBoard((rows) => (rows || []).filter((x) => x.thread_id !== r.thread_id));
    try { await mailCall("board_done", { threadId: r.thread_id }); } catch (e) { notify(e.message, "rose"); loadBoard(); }
  };
  const closeTask = async (threadId, t, how) => {
    const gone = (y, tid) => (tid === threadId && y.id === t.id) || (t.gantt_id && y.gantt_id === t.gantt_id);
    setBoard((rows) => (rows || []).map((x) => ({ ...x, tasks: (x.tasks || []).filter((y) => !gone(y, x.thread_id)) })));
    setList((l) => l && { ...l, rows: l.rows.map((x) => (x.tasks?.length ? { ...x, tasks: x.tasks.filter((y) => !gone(y, x.threadId || x.id)) } : x)) });
    try {
      const r = await mailCall(how === "done" ? "task_done" : "task_dismiss", { threadId, taskId: t.id });
      notify(how === "done" ? (r.gantt === "ticked" ? "Done — ticked on the Gantt too" : "Done") : (r.gantt === "deleted" ? "Not a task — its Gantt task is deleted too" : "Not a task — it won't come back"));
    } catch (e) { notify(e.message, "rose"); loadList(); }
    loadBoard(); loadStatus();
  };
  const dismissAsk = async (threadId, a) => {
    const strip = (x) => (x.thread_id === threadId ? { ...x, open_asks: (x.open_asks || []).filter((y) => !(y.what === a.what && y.by === a.by)) } : x);
    setBoard((rows) => (rows || []).map(strip));
    try { await mailCall("ask_dismiss", { threadId, what: a.what, by: a.by }); } catch (e) { notify(e.message, "rose"); }
    loadBoard(); loadStatus();
  };
  const payById = async (id) => {
    const { data, error } = await supabase.from("receipts").select("*").eq("id", id).maybeSingle();
    if (error || !data) return notify(error?.message || "That invoice isn't in Finance any more", "rose");
    setPayInv({ inv: data });
  };
  const taskAct = (threadId, after) => ({
    askDismiss: (tid, a) => dismissAsk(tid || threadId, a).then(() => after?.()),
    done: (t) => closeTask(t.thread_id || threadId, t, "done").then(() => after?.()),
    dismiss: (t) => closeTask(t.thread_id || threadId, t, "dismiss").then(() => after?.()),
    pay: (inv) => setPayInv({ inv, after }),
    askInvoice: (t) => askInvoice(t.thread_id || threadId, t),
    openDraft: (draftId) => openDraft({ draftId }),
    fill: async (t) => {
      try {
        await authFetch("/.netlify/functions/forms-background", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "fill", threadId: t.thread_id || threadId, taskId: t.id }) });
        notify("Filling the form — the tag updates in a minute");
        setTimeout(() => { loadBoard(); after?.(); }, 45000);
      } catch (e) { notify(e.message, "rose"); }
    },
  });
  const addTag = async () => {
    const name = newTag.trim();
    if (!name) return;
    try { await mailCall("label_create", { name }); setNewTag(""); notify(`Tag "${name}" added`); loadBoot(); }
    catch (e) { notify(e.message, "rose"); }
  };

  const shown = useMemo(() => sortRows(list?.rows, sort), [list, sort]);

  if (bootErr) {
    return (
      <div>
        <PageHeader C={C} title="Mail" />
        <Flag C={C} tone="amber">
          <span style={{ flex: 1 }}>{bootErr}</span>
          <button onClick={() => { setBootErr(""); loadBoot(); }} style={{ marginLeft: 12, border: "1px solid currentColor", background: "none", color: "inherit", borderRadius: 8, padding: "4px 10px", font: "inherit", cursor: "pointer" }}>Try again</button>
        </Flag>
      </div>
    );
  }

  const nUs = (board || []).filter((r) => r.whose_turn === "us").length;
  const taskHide = hiddenDupes(board || []);
  const nTasks = (board || []).reduce((a, r) => a + shownTasks(r, taskHide).length, 0);
  const folderLabel = folder === "ALL" ? "All mail" : FOLDERS.find((f) => f.id === folder)?.label || boot?.labels?.find((l) => l.id === folder)?.name || folder;
  const pulse = status?.pipelines?.[0];
  const toPayUsd = (pulse?.toPay || []).filter((i) => (i.currency || "USD") === "USD").reduce((a, i) => a + (i.value || 0), 0);

  const trashRow = async (r) => {
    setList((l) => l && { ...l, rows: l.rows.filter((x) => x.id !== r.id) });
    if (openId === r.id) setOpenId(null);
    try {
      await mailCall("trash", { threadIds: [r.id] });
      notify("Moved to Trash", "teal", { label: "Undo", run: async () => {
        setToast(null);
        try { await mailCall("untrash", { threadIds: [r.id] }); notify("Restored"); } catch (e) { notify(e.message, "rose"); }
        loadList(); loadBoard(); loadBoot();
      } });
      loadBoard(); loadBoot();
    } catch (e) { notify(e.message, "rose"); loadList(); }
  };

  const listPane = (
    <Card C={C} flush style={{ minWidth: 0 }}
      title={<form onSubmit={(e) => { e.preventDefault(); setQ(e.target.elements.q.value.trim()); }} style={{ display: "flex", gap: 8, width: "100%" }}>
        <input key={folder + "|" + q} name="q" defaultValue={q} placeholder="Search all mail" aria-label="Search all mail"
          style={{ flex: 1, minWidth: 0, background: C.inset, border: "1px solid " + C.border, borderRadius: 10, color: C.text, font: "inherit", fontSize: 14, padding: "8px 12px" }} />
      </form>}>
      {}
      <div role="group" aria-label="Sort" style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "0 18px 12px", borderBottom: "1px solid " + C.border }}>
        {SORTS.map((o) => {
          const on = sort === o.id;
          return <button key={o.id} type="button" aria-pressed={on} onClick={() => { setSort(o.id); setOpenId(null); }}
            style={{ border: "1px solid " + (on ? (C.accSolid || C.text) : C.border), background: on ? (C.accSolid || C.text) : "transparent", color: on ? (C.accOn || C.bg) : C.text2, font: "inherit", fontSize: 12.5, fontWeight: on ? 800 : 600, padding: "4px 10px", borderRadius: 999, cursor: "pointer" }}>{o.label}</button>;
        })}
      </div>
      {listErr && <div style={{ padding: "14px 20px", color: C.rose, fontSize: 14 }}>{listErr}</div>}
      {!list && !listErr && <div style={{ padding: 20 }}><Skeleton C={C} rows={8} /></div>}
      {list && !shown.length && !listErr && <div style={{ padding: "20px", fontSize: 14, color: C.text2 }}>{q ? "Nothing matches in any folder." : sort === "unread_only" ? `Nothing unread in ${folderLabel}${list.next ? " so far" : ""}.` : `${folderLabel} is empty.`}</div>}
      {shown.map((r, i) => {
        const on = r.id === openId && !r.isDraft;
        const names = folder === "SENT" || r.isDraft ? `To: ${parseAddresses(r.to).map(displayName).join(", ") || "—"}` : (r.people || []).join(", ") || displayName(parseAddresses(r.from)[0]);
        const tags = (boot?.labels || []).filter((l) => r.labelIds.includes(l.id));
        const inTrash = folder === "TRASH" || (r.labelIds || []).includes("TRASH");
        const canTrash = !r.isDraft && !inTrash;
        return (
          <div key={(r.draftId || r.id) + i} className="mail-row" style={{ borderTop: i ? "1px solid " + C.border : "none", background: on ? C.inset : "transparent" }}>
          <div style={{ position: "relative" }}>
          <button onClick={() => (r.isDraft ? openDraft(r) : setOpenId(r.id))}
            style={{ display: "flex", flexDirection: "column", gap: 3, width: "100%", textAlign: "left", border: "none", background: on ? C.inset : "transparent", padding: "12px 18px", font: "inherit", color: C.text, cursor: "pointer" }}>
            <span style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
              {r.unread && <span aria-label="Unread" style={{ width: 8, height: 8, borderRadius: "50%", background: C.tealDot, flex: "none", alignSelf: "center" }} />}
              <span style={{ fontSize: 14.5, fontWeight: r.unread ? 800 : 400, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{names}{r.count > 1 ? <span style={{ color: C.faint, fontWeight: r.unread ? 600 : 400 }}> · {r.count}</span> : null}</span>
              {r.attachment && <span role="img" aria-label="Has attachment" title="Has attachment" style={{ color: C.faint, flex: "none", alignSelf: "center", display: "inline-flex" }}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" /></svg></span>}
              {r.starred && <span style={{ color: C.goldText }}>★</span>}
              {r.hasDraft && !r.isDraft && <span style={{ fontSize: 12, color: C.rose, fontWeight: 700 }}>Draft</span>}
              {inTrash && folder !== "TRASH" && <span style={{ fontSize: 12, color: C.text2, fontWeight: 700 }}>In Trash</span>}
              <span style={{ fontSize: 12.5, color: C.faint, flex: "none" }}>{r.date ? listDate(r.date) : ""}</span>
            </span>
            <span style={{ fontSize: 14, fontWeight: r.unread ? 700 : 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.subject}</span>
            <span style={{ fontSize: 13, color: C.text2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.snippet}</span>
            {tags.length > 0 && <span style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>{tags.map((l) => <span key={l.id} style={{ fontSize: 12, fontWeight: 700, background: l.color || C.inset, color: l.text || C.text2, borderRadius: 999, padding: "1px 8px" }}>{l.name}</span>)}</span>}
          </button>
          {canTrash && (
            <button className="mail-row-act" onClick={() => trashRow(r)} aria-label={`Trash: ${r.subject || "(no subject)"}`} title="Move to Trash"
              style={{ position: "absolute", right: 12, bottom: 10, width: 34, height: 34, display: "inline-flex", alignItems: "center", justifyContent: "center", border: "1px solid " + C.border, borderRadius: 10, background: C.card, color: C.text2, cursor: "pointer", boxShadow: C.shadow }}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" /></svg>
            </button>
          )}
          </div>
          {}
          {r.tasks?.length > 0 && !r.isDraft && <TaskChips C={C} tasks={r.tasks} compact act={taskAct(r.threadId || r.id, () => { if (openId === (r.threadId || r.id)) setReaderStamp((n) => n + 1); })}
            style={{ padding: "0 18px 12px", marginTop: -4 }} />}
          </div>
        );
      })}
      {list?.next && <div style={{ padding: 12, textAlign: "center" }}><Button C={C} onClick={() => loadList(list.next)}>Older</Button></div>}
    </Card>
  );

  const rail = (
    <nav aria-label="Folders" style={{ display: "flex", flexDirection: wide ? "column" : "row", flexWrap: "wrap", gap: 2, minWidth: 0 }}>
      <Button C={C} kind="act" onClick={newMessage} style={{ marginBottom: wide ? 12 : 0 }}>Compose</Button>
      {FOLDERS.map((f) => {
        const on = folder === f.id;
        const n = f.id === "INBOX" ? boot?.counts?.inboxUnread : f.id === "DRAFT" ? boot?.counts?.drafts : null;
        return (
          <button key={f.id} onClick={() => { setFolder(f.id); setQ(""); setOpenId(null); }} aria-current={on ? "page" : undefined}
            style={{ display: "flex", justifyContent: "space-between", gap: 8, border: "none", background: on ? (C.accSolid || C.text) : "transparent", color: on ? (C.accOn || C.bg) : C.text, font: "inherit", fontSize: 14.5, fontWeight: on ? 800 : 600, padding: "8px 12px", borderRadius: 10, cursor: "pointer", textAlign: "left" }}>
            <span>{f.label}</span>{n ? <span style={{ fontWeight: 800 }}>{n}</span> : null}
          </button>
        );
      })}
      {wide && <div style={{ fontSize: 12.5, color: C.faint, fontWeight: 700, margin: "16px 12px 4px" }}>Tags</div>}
      {(boot?.labels || []).map((l) => {
        const on = folder === l.id;
        return (
          <button key={l.id} onClick={() => { setFolder(l.id); setQ(""); setOpenId(null); }}
            style={{ display: "flex", alignItems: "center", gap: 8, border: "none", background: on ? C.inset : "transparent", color: C.text, font: "inherit", fontSize: 14, fontWeight: on ? 800 : 500, padding: "6px 12px", borderRadius: 10, cursor: "pointer", textAlign: "left" }}>
            <span style={{ width: 9, height: 9, borderRadius: 3, background: l.color || C.faint, flex: "none" }} />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.name}</span>
          </button>
        );
      })}
      {wide && <form onSubmit={(e) => { e.preventDefault(); addTag(); }} style={{ padding: "6px 6px 0 12px" }}>
        <input value={newTag} onChange={(e) => setNewTag(e.target.value)} placeholder="+ New tag" aria-label="New tag"
          style={{ width: "100%", background: "transparent", border: "none", borderBottom: "1px solid " + C.border, color: C.text, font: "inherit", fontSize: 13.5, padding: "6px 0" }} />
      </form>}
    </nav>
  );

  const reader = openId
    ? <MailReader key={openId} C={C} threadId={openId} stamp={readerStamp} folder={folder} labels={boot?.labels || []} onReply={startReply} notify={notify} taskAct={taskAct}
        onChanged={() => { loadList(); loadBoard(); mailCall("boot").then(setBoot).catch(() => {}); }} onClose={wide ? null : () => setOpenId(null)} />
    : <Card C={C}><div style={{ fontSize: 14, color: C.text2, padding: "30px 0", textAlign: "center" }}>Pick a conversation.</div></Card>;

  return (
    <div style={{ padding: "20px clamp(16px, 2vw, 24px) 60px", margin: "0 auto", boxSizing: "border-box" }}>
      <PageHeader C={C} title="Mail"
        info={<MoreInfo inline style={{ fontSize: 13, color: C.text2 }}>Your Gmail ({me.email || "…"}) inside the OS. Status lists each Run 1 supplier, then everyone else — whose turn it is and what each side owes — updated from Gmail every few minutes, each new email read once. Calendar is your Google Calendar: make appointments with a Meet link, see the calendars you follow, and the OS's Events as all-day days. Outreach is every audience's email sequences in one place — templates, sends and replies, investors and retailers. Claude writes drafts; only your Send button sends.</MoreInfo>}
        right={<Segmented C={C} label="View" value={view} onChange={setView} options={[{ value: "status", label: "Status" }, { value: "calendar", label: "Calendar" }, { value: "outreach", label: "Outreach" }, { value: "mail", label: "Mail" }]} />} />

      {view === "calendar" || view === "outreach" ? null : view === "status" ? (
        <TileRow min={170}>
          <Tile C={C} value={pulse ? pulse.counts.you : "–"} label="Need you" tone="rose" loud={!!pulse?.counts.you} onClick={() => setStatusFilter("you")} selected={statusFilter === "you"} />
          <Tile C={C} value={pulse ? pulse.counts.stalled : "–"} label="Stalled" sub={`Their turn, quiet over 3 days`} tone="amber" onClick={() => setStatusFilter("stalled")} selected={statusFilter === "stalled"} />
          <Tile C={C} value={pulse ? pulse.counts.moving : "–"} label="Moving — their turn" tone="teal" onClick={() => setStatusFilter("moving")} selected={statusFilter === "moving"} />
          <Tile C={C} value={pulse ? `USD ${Math.round(toPayUsd).toLocaleString("en-US")}` : "–"} label="To pay this week" tone="gold" sub={(pulse?.toPay || []).map((i) => `${i.who.split(/ \/ | \(/)[0]} ${i.overdue ? "overdue" : "due"}`).join(" · ") || "Nothing due"} />
        </TileRow>
      ) : (
      <TileRow min={170}>
        {}
        <MailNextTile C={C} notify={notify} onOpen={() => setView("calendar")} />
        <Tile C={C} value={board ? nUs : "–"} label="Waiting on you" tone="rose" loud={nUs > 0} onClick={() => { setView("status"); setFilter("us"); }} />
        <Tile C={C} value={board ? nTasks : "–"} label="Tasks in email" sub="Pay, sign, send… — each one a Gantt task" tone="gold" onClick={() => { setView("status"); setFilter("tasks"); }} />
        <Tile C={C} value={boot ? boot.counts.inboxUnread : "–"} label="Unread in Inbox" onClick={() => { setView("mail"); setFolder("INBOX"); setSort("unread_only"); setQ(""); setOpenId(null); }} />
        <Tile C={C} value={boot ? boot.counts.drafts : "–"} label="Drafts" sub="Claude's drafts wait here for you" onClick={() => { setView("mail"); setFolder("DRAFT"); }} />
        </TileRow>
      )}

      {view === "calendar"
        ? <MailCalendar C={C} notify={notify} />
        : view === "outreach"
        ? <MailOutreach C={C} />
        : view === "status"
        ? <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <MailStatus C={C} data={status} loading={!status} filter={statusFilter} setFilter={setStatusFilter} onReply={(id) => replyToThread(id)} onNudge={nudge} onOpen={(id) => { setOpenId(id); setView("mail"); }} onFind={find} onPay={payById} onMark={mark} onSet={setStep} onFlagDelete={flagDelete} onUnlink={(id) => link(id, null)} taskAct={taskAct} />
            {}
            <MailBoard C={C} heading="Everyone else" rows={board && board.filter((r) => r.pipeline !== "run1" && !(r.vendor_id && runVendors.has(r.vendor_id)))} loading={!board} filter={filter} setFilter={setFilter} onOpen={openFromBoard} onReply={replyFromBoard} onDone={markDone} syncedAt={syncedAt} onSync={() => sync(false)} syncing={syncing} runVendors={runVendors} onLink={link} taskAct={taskAct} />
          </div>
        : wide
          ? <div ref={gridRef} style={{ display: "grid", gridTemplateColumns: `190px 16px ${clamp(listW, PANES.list.min, listMax(gridRef.current?.offsetWidth || 1264))}px 16px minmax(0, 1fr)`, alignItems: "start" }}>
              {rail}<span />{listPane}
              {}
              <div role="separator" aria-orientation="vertical" aria-label="Resize the list" title="Drag to widen or narrow · double-click to reset"
                onPointerDown={(e) => { const w0 = clamp(listW, PANES.list.min, listMax(gridRef.current?.offsetWidth)); document.body.style.cursor = "col-resize"; dragFrom(e, (dx) => setListW(clamp(w0 + dx, PANES.list.min, listMax(gridRef.current?.offsetWidth)))); }}
                onDoubleClick={() => resetPane("list")}
                className="mail-resize" style={{ alignSelf: "stretch", minHeight: 240, cursor: "col-resize", display: "flex", justifyContent: "center", touchAction: "none", color: C.teal }}>
                <span style={{ width: 3, borderRadius: 2, background: C.border, margin: "8px 0", transition: "background 120ms" }} />
              </div>
              {reader}
            </div>
          : <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>{rail}{openId ? reader : listPane}</div>}


      {payInv && <MarkPaidDrawer inv={payInv.inv} C={C} onClose={() => setPayInv(null)}
        onConfirmed={() => { const after = payInv.after; setPayInv(null); notify("Marked paid in Finance — the tag clears"); loadBoard(); loadStatus(); after?.(); }} />}

      {toast && <div key={toast.k} className="tv-toast" role="status" style={{ position: "fixed", left: 24, bottom: 24, zIndex: 950, background: toast.t === "rose" ? C.roseFill : C.text, color: toast.t === "rose" ? "#fff" : C.bg, borderRadius: 12, padding: "11px 16px", fontSize: 14, fontWeight: 700, boxShadow: C.shadowLoud, maxWidth: "min(520px, calc(100vw - 48px))", display: "flex", gap: 10, alignItems: "center" }}>
        <span>{toast.msg}</span>
        {toast.action && <button onClick={toast.action.run} style={{ border: "none", background: "none", color: "inherit", cursor: "pointer", font: "inherit", fontSize: 14, fontWeight: 800, textDecoration: "underline", padding: "2px 4px" }}>{toast.action.label}</button>}
        <button onClick={() => setToast(null)} aria-label="Dismiss" style={{ border: "none", background: "none", color: "inherit", cursor: "pointer", fontSize: 13 }}>✕</button>
      </div>}
    </div>
  );
}
