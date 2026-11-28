import { useEffect, useMemo, useRef, useState } from "react";
import { Card, Tile, TileRow, Pill, Button, Segmented, Skeleton, Flag } from "../ui";
import MoreInfo from "../MoreInfo";
import { HelpTip } from "../HelpPanel";
import { authFetch } from "../../lib/authFetch";
import { FOLDER_SETTING, STATUS_SETTING, CLEANUP_SETTING, DEFAULT_CLEANUP, librarySummary, searchClips, sortClips, isTagged, addedAt, clipTitle, whereItLives, whereText, leaveDrivePlan, gb, pageAll } from "../../lib/footage";

const PAGE = 60;
const parse = (v) => { if (typeof v !== "string") return v; try { return JSON.parse(v); } catch { return null; } };
const day = (iso) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "—");
const ago = (iso) => {
  if (!iso) return "never";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 2 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const secs = (n) => (n == null ? "" : n < 60 ? `${Math.round(n)}s` : `${Math.floor(n / 60)}:${String(Math.round(n % 60)).padStart(2, "0")}`);
const FILTERS = [{ value: "all", label: "All" }, { value: "waiting", label: "Waiting to be tagged" }, { value: "tagged", label: "Tagged" }];

export default function ContentLibrary({ C, supabase }) {
  const [clips, setClips] = useState(null);
  const [folder, setFolder] = useState(null);
  const [status, setStatus] = useState(null);
  const [thumbs, setThumbs] = useState({});
  const [checking, setChecking] = useState(false);
  const [err, setErr] = useState(null);
  const [link, setLink] = useState("");
  const [changing, setChanging] = useState(false);
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState(null);
  const [cleanup, setCleanup] = useState(DEFAULT_CLEANUP);
  const [clearing, setClearing] = useState(false);
  const [cleared, setCleared] = useState(null);
  const first = useRef(true);

  const load = async () => {
    const [f, s] = await Promise.all([
      pageAll((a, b) => supabase.from("content_footage").select("*").order("created_at", { ascending: false }).order("clip_id").range(a, b)),
      supabase.from("settings").select("key,value").in("key", [FOLDER_SETTING, STATUS_SETTING, CLEANUP_SETTING]),
    ]);
    setClips(f.error ? [] : f.data || []);
    const byKey = Object.fromEntries((s.data || []).map((r) => [r.key, parse(r.value)]));
    setFolder(byKey[FOLDER_SETTING] || null); setStatus(byKey[STATUS_SETTING] || null);
    setCleanup({ ...DEFAULT_CLEANUP, ...(byKey[CLEANUP_SETTING] || {}) });
    return byKey[FOLDER_SETTING] || null;
  };
  const check = async () => {
    setChecking(true); setErr(null);
    try {
      const r = await authFetch("/.netlify/functions/content-footage", { method: "POST", body: JSON.stringify({ action: "sync" }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErr(j.error || `Drive check failed (${r.status})`);
      if (j.thumbs) setThumbs(j.thumbs);
      if (j.quota) setStatus((st) => ({ ...(st || {}), quota: j.quota }));
    } catch { setErr("Couldn't reach Drive — try again"); }
    await load(); setChecking(false);
  };
  const useFolder = async () => {
    setChecking(true); setErr(null);
    try {
      const r = await authFetch("/.netlify/functions/content-footage", { method: "POST", body: JSON.stringify({ action: "set_folder", link }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error || "Couldn't use that folder"); setChecking(false); return; }
      setFolder(j.folder); setLink(""); setChanging(false);
    } catch { setErr("Couldn't reach Drive — try again"); setChecking(false); return; }
    await check();
  };
  useEffect(() => {
    if (!first.current) return; first.current = false;
    load().then((f) => { if (f?.id) check(); }).catch(() => setClips([]));
    const ch = supabase.channel("library_sync").on("postgres_changes", { event: "*", schema: "public", table: "content_footage" }, () => load()).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [supabase]);   // eslint-disable-line react-hooks/exhaustive-deps

  const sum = useMemo(() => librarySummary(clips || []), [clips]);
  const list = useMemo(() => {
    let l = (clips || []).filter((c) => c?.detail?.status !== "removed");
    if (filter === "waiting") l = l.filter((c) => !isTagged(c));
    if (filter === "tagged") l = l.filter(isTagged);
    return sortClips(searchClips(l, q));
  }, [clips, filter, q]);

  const leave = useMemo(() => leaveDrivePlan(clips || [], { days: Number(cleanup.original_days) || DEFAULT_CLEANUP.original_days }), [clips, cleanup]);
  const quota = status?.quota && Number(status.quota.limit) > 0 ? { used: Number(status.quota.usage) || 0, limit: Number(status.quota.limit) } : null;
  const onNas = useMemo(() => (clips || []).filter((c) => whereItLives(c).onNas).length, [clips]);
  const clearOriginals = async (ids, restore = false) => {
    setClearing(true); setErr(null);
    try {
      const r = await authFetch("/.netlify/functions/content-footage", { method: "POST", body: JSON.stringify({ action: restore ? "restore_originals" : "clear_originals", clip_ids: ids }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErr(j.error || "Couldn't reach Drive");
      else setCleared(restore ? null : { ids: j.done || [], at: Date.now() });
    } catch { setErr("Couldn't reach Drive — try again"); }
    await load(); setClearing(false);
  };
  const saveDays = async (v) => {
    const days = Math.max(7, Math.min(365, Math.round(Number(v) || DEFAULT_CLEANUP.original_days)));
    const next = { ...cleanup, original_days: days };
    setCleanup(next);
    try { await supabase.from("settings").upsert({ key: CLEANUP_SETTING, value: JSON.stringify(next), updated_at: new Date().toISOString() }, { onConflict: "key" }); } catch { setErr("Couldn't save the days"); }
  };
  if (clips == null) return <Card C={C}><Skeleton C={C} rows={6} /></Card>;
  const field = { font: "inherit", fontSize: 14, height: 38, padding: "0 12px", borderRadius: 10, border: `1px solid ${C.border}`, background: C.inset, color: C.text };
  const stale = sum.daysSinceLast != null && sum.daysSinceLast > 7;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div><HelpTip C={C} page="content" section="broll" label="How the Library works" /></div>
      <TileRow min={175}>
        <Tile C={C} value={sum.total} label="Clips" sub={sum.fromDrive ? `${sum.fromDrive} from Drive` : "None from Drive yet"} />
        <Tile C={C} value={sum.untagged} label="Waiting to be tagged" tone={sum.untagged ? "amber" : "teal"} loud={sum.untagged > 0 && sum.waitingDays > 2}
          sub={sum.untagged && sum.waitingDays ? `Oldest ${sum.waitingDays} d` : undefined} onClick={() => setFilter((f) => (f === "waiting" ? "all" : "waiting"))} selected={filter === "waiting"} />
        <Tile C={C} value={sum.thisWeek} label="Came in this week" />
        <Tile C={C} value={sum.lastAdded ? day(sum.lastAdded) : "—"} label="Last clip in" tone={stale ? "amber" : null} sub={sum.daysSinceLast != null ? `${sum.daysSinceLast} d ago` : undefined} />
        <Tile C={C} value={quota ? `${Math.round((quota.used / quota.limit) * 100)}%` : "—"} label="Drive used" tone={quota && quota.used / quota.limit >= 0.8 ? "amber" : null}
          sub={quota ? `${gb(quota.used)} of ${gb(quota.limit)}` : "Shows after a Drive check"} />
      </TileRow>

      {leave.items.length > 0 && (
        <Card C={C} title="Originals that can leave Drive">
          <div style={{ fontSize: 14, color: C.text, marginBottom: 10 }}>{leave.items.length} original{leave.items.length === 1 ? "" : "s"} ({gb(leave.bytes)}) {leave.items.length === 1 ? "has" : "have"} a working copy here and a copy on the NAS, and came in over {cleanup.original_days} days ago. The working copies stay, so every clip can still be used.</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <Button C={C} kind="primary" disabled={clearing} onClick={() => { if (window.confirm(`Move ${leave.items.length} original${leave.items.length === 1 ? "" : "s"} (${gb(leave.bytes)}) to Drive's Trash? The NAS keeps them, the working copies stay, and Drive can bring them back for 30 days.`)) clearOriginals(leave.items.map((x) => x.clip_id)); }}>{clearing ? "Moving…" : `Yes, move ${gb(leave.bytes)} out of Drive`}</Button>
            <label style={{ fontSize: 13, color: C.text2, display: "flex", gap: 6, alignItems: "center" }}>Originals leave after
              <input type="number" min={7} max={365} defaultValue={cleanup.original_days} onBlur={(e) => saveDays(e.target.value)} aria-label="Days before an original can leave Drive" style={{ ...field, width: 70, height: 32 }} /> days</label>
          </div>
        </Card>
      )}
      {cleared?.ids?.length > 0 && (
        <Flag C={C} tone="teal" onDismiss={() => setCleared(null)}>{cleared.ids.length} original{cleared.ids.length === 1 ? "" : "s"} moved to Drive's Trash. <button onClick={() => clearOriginals(cleared.ids, true)} disabled={clearing} style={{ font: "inherit", fontWeight: 800, background: "none", border: "none", color: C.text, cursor: "pointer", textDecoration: "underline" }}>Undo</button></Flag>
      )}

      <Card C={C} title="B-roll folder in Drive">
        {folder?.id && !changing ? (
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 14, color: C.text }}>
            <a href={`https://drive.google.com/drive/folders/${folder.id}`} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 800, color: C.text }}>{folder.name} ↗</a>
            <span style={{ color: C.text2 }}>· checked {ago(status?.at)}{status?.state === "ok" && status.message ? ` · ${status.message}` : ""}</span>
            <span style={{ flex: 1 }} />
            <Button C={C} disabled={checking} onClick={check}>{checking ? "Checking Drive…" : "↻ Check Drive"}</Button>
            <Button C={C} onClick={() => setChanging(true)}>Change folder</Button>
          </div>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            <div style={{ fontSize: 14, color: C.text }}>Paste the link of the Drive folder your B-roll goes into. The OS reads it; it never makes or moves a folder.</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://drive.google.com/drive/folders/…" aria-label="Drive folder link" style={{ ...field, flex: "1 1 320px" }} />
              <Button C={C} kind="primary" disabled={checking || !link.trim()} onClick={useFolder}>{checking ? "Checking…" : "Use this folder"}</Button>
              {folder?.id && <Button C={C} onClick={() => { setChanging(false); setLink(""); }}>Cancel</Button>}
            </div>
          </div>
        )}
        <MoreInfo style={{ fontSize: 13, color: C.text2, marginTop: 8 }}>
          One record per clip, wherever its copies are: the original from the phone, a working copy at the reel's size (kept for reuse) and the original on the NAS. A tags.json dropped in the folder brings the NAS's tags in. {onNas > 0 && `${onNas} clips have their original on the NAS. `}
          The NAS setup's drop folder is "TenPlus Inbox" in Dylan's mytenplus.com Drive (pipeline inventory, Nov 18), so that's likely the one. From the iPhone: in Photos pick the clips → Share → Save to Files → Google Drive → this folder (or upload from the Drive app). A folder per video inside it is fine; the OS reads one level down. New clips come in by themselves every hour and when this page opens. They arrive untagged; the tagger on Dylan's Mac, or Claude, writes their tags (scripts/content-footage.mjs).
        </MoreInfo>
        {err && <Flag C={C} tone="rose" onDismiss={() => setErr(null)} style={{ marginTop: 10 }}>{err}</Flag>}
        {!err && status?.state === "error" && <Flag C={C} tone="rose" style={{ marginTop: 10 }}>Last Drive check failed: {status.message}</Flag>}
      </Card>

      <Card C={C} title="Clips" right={<span style={{ fontSize: 12.5, fontWeight: 800, color: C.text2 }}>{list.length} shown</span>}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 14 }}>
          <Segmented C={C} label="Show" options={FILTERS} value={filter} onChange={(v) => { setFilter(v); setShown(PAGE); }} />
          <input value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} placeholder="Search tags, people, places…" aria-label="Search clips" style={{ ...field, width: 260 }} />
        </div>
        {list.length === 0 ? <div style={{ padding: 18, textAlign: "center", color: C.text2, fontSize: 14 }}>{q ? "No clip matches that." : filter === "waiting" ? "Nothing waiting to be tagged." : "No clips yet."}</div> : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 12 }}>
            {list.slice(0, shown).map((c) => <ClipTile key={c.clip_id} C={C} c={c} thumb={thumbs[c.clip_id]} open={open === c.clip_id} onToggle={() => setOpen((o) => (o === c.clip_id ? null : c.clip_id))} />)}
          </div>
        )}
        {list.length > shown && <div style={{ textAlign: "center", marginTop: 12 }}><Button C={C} onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, list.length - shown)} more</Button></div>}
      </Card>
    </div>
  );
}

function ClipTile({ C, c, thumb, open, onToggle }) {
  const [broken, setBroken] = useState(false);
  const d = c.detail || {};
  const tagged = isTagged(c);
  const used = Array.isArray(d.used) && d.used.length > 0;
  return (
    <div style={{ background: C.inset, border: `1px solid ${C.border}`, borderRadius: 12, padding: 8, display: "flex", flexDirection: "column", gap: 6, gridColumn: open ? "span 2" : undefined }}>
      <button onClick={onToggle} aria-expanded={open} style={{ all: "unset", cursor: "pointer", display: "block" }}>
        {thumb && !broken
          ? <img src={thumb} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} style={{ width: "100%", aspectRatio: c.orientation === "horizontal" ? "16 / 9" : "9 / 16", objectFit: "cover", borderRadius: 8, display: "block", background: C.card }} />
          : <div aria-hidden="true" style={{ width: "100%", aspectRatio: "9 / 16", maxHeight: 180, borderRadius: 8, background: C.card, border: `1px solid ${C.border}`, display: "flex", alignItems: "center", justifyContent: "center", color: C.faint, fontSize: 12.5 }}>{secs(c.duration_s) || (c.detail?.kind === "photo" ? "photo" : "clip")}</div>}
      </button>
      <div style={{ fontSize: 13.5, fontWeight: 700, color: C.text, lineHeight: 1.3 }}>{clipTitle(c)}</div>
      <div style={{ fontSize: 12.5, color: C.text2 }}>{[c.detail?.kind === "photo" ? "Photo" : secs(c.duration_s), c.orientation, day(addedAt(c))].filter(Boolean).join(" · ")}</div>
      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
        {!tagged && <Pill C={C} tone="amber">Waiting to be tagged</Pill>}
        {whereItLives(c).original === "nas" && <Pill C={C}>NAS original</Pill>}
        {used && <Pill C={C}>Used</Pill>}
        {c.usable === false && <Pill C={C}>Not usable</Pill>}
        {(c.tags || []).slice(0, open ? 30 : 4).map((t) => <span key={t} style={{ fontSize: 12, color: C.text2, background: C.card, border: `1px solid ${C.border}`, borderRadius: 999, padding: "1px 7px" }}>{t}</span>)}
      </div>
      {open && (
        <div style={{ fontSize: 13.5, color: C.text, display: "grid", gap: 6, borderTop: `1px solid ${C.border}`, paddingTop: 6 }}>
          {d.description && <div>{d.description}</div>}
          {Array.isArray(d.moments) && d.moments.length > 0 && (
            <ul style={{ margin: 0, paddingLeft: 18, color: C.text2 }}>{d.moments.slice(0, 8).map((m, i) => <li key={i}>{secs(m.start)}–{secs(m.end)} {m.note}</li>)}</ul>
          )}
          <div style={{ color: C.text2, fontSize: 12.5 }}>{whereText(c)}</div>
          <div style={{ color: C.text2, fontSize: 12.5, wordBreak: "break-all" }}>{d.nas_path || c.path || c.file}</div>
          {(d.working?.link || (d.drive?.link && !d.drive.trashed_at)) && <a href={d.working?.link || d.drive.link} target="_blank" rel="noopener noreferrer" style={{ color: C.text, fontWeight: 700 }}>Open in Drive ↗</a>}
        </div>
      )}
    </div>
  );
}
