import { useEffect, useMemo, useState } from "react";
import { authFetch } from "../../lib/authFetch";
import { addedAt, clipTitle, takeGroups } from "../../lib/footage";
import { FS, R, Button } from "./cardSizes";

const day = (iso) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
const secs = (s) => (s ? `${Math.round(s)} s` : null);

export default function TakesPicker({ C, supabase, phone, card, onClose, onApprove }) {
  const [clips, setClips] = useState(null);
  const [thumbs, setThumbs] = useState({});
  const [picked, setPicked] = useState(() => new Set());
  const [more, setMore] = useState(false);
  const [older, setOlder] = useState(false);
  const [playing, setPlaying] = useState(null);
  const [note, setNote] = useState("");

  useEffect(() => {
    let off = false;
    const cols = "clip_id,file,tags,detail,created_at,duration_s,orientation,source";
    const takeIds = (Array.isArray(card?.plan?.build?.takes) ? card.plan.build.takes : []).map((t) => (t && typeof t === "object" ? t.clip_id : t)).filter(Boolean);
    Promise.all([
      supabase.from("content_footage").select(cols).filter("detail->>for_card", "eq", card.id),
      supabase.from("content_footage").select(cols).contains("detail", { for_cards: [card.id] }),
      takeIds.length ? supabase.from("content_footage").select(cols).in("clip_id", takeIds) : Promise.resolve({ data: [] }),
      supabase.from("content_footage").select(cols).order("created_at", { ascending: false }).limit(400),
    ]).then((rs) => { if (!off) setClips(rs.flatMap((r) => r.data || [])); }, () => { if (!off) setClips([]); });
    return () => { off = true; };
  }, [supabase, card?.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const g = useMemo(() => (clips ? takeGroups(clips, card, { days: older ? 3650 : 21 }) : null), [clips, card, older]);
  useEffect(() => { if (g) setPicked((p) => (p.size ? p : new Set(g.picked))); }, [g?.picked.join(",")]);   // eslint-disable-line react-hooks/exhaustive-deps

  const shownIds = useMemo(() => (!g ? [] : [...g.own, ...(more || !g.own.length ? g.rest.slice(0, 40) : [])].map((c) => c.clip_id)), [g, more]);
  useEffect(() => {
    const want = shownIds.filter((id) => !(id in thumbs));
    if (!want.length) return undefined;
    let off = false;
    authFetch("/.netlify/functions/content-footage", { method: "POST", body: JSON.stringify({ action: "thumbs", clip_ids: want }) })
      .then((r) => r.json()).then((j) => { if (!off) setThumbs((t) => ({ ...Object.fromEntries(want.map((id) => [id, null])), ...t, ...(j.thumbs || {}) })); })
      .catch(() => { if (!off) setThumbs((t) => ({ ...Object.fromEntries(want.map((id) => [id, null])), ...t })); });
    return () => { off = true; };
  }, [shownIds.join(",")]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const k = (e) => { if (e.key === "Escape") (playing ? setPlaying(null) : onClose()); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose, playing]);

  const toggle = (id) => setPicked((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const all = clips || [];
  const approve = () => onApprove(all.filter((c) => picked.has(c.clip_id)).map((c) => ({ clip_id: c.clip_id, file: c.file || null, drive_id: c.detail?.drive?.id || null })), note.trim());
  const sheetUrl = (c) => (c.detail?.sheet?.path ? supabase.storage.from("content-assets").getPublicUrl(c.detail.sheet.path)?.data?.publicUrl : null);
  const cols = phone ? "repeat(2, minmax(0, 1fr))" : "repeat(auto-fill, minmax(150px, 1fr))";
  const grid = (list) => (
    <div style={{ display: "grid", gridTemplateColumns: cols, gap: 10 }}>
      {list.map((c) => <ClipTile key={c.clip_id} C={C} c={c} phone={phone} on={picked.has(c.clip_id)} thumb={thumbs[c.clip_id]} sheet={sheetUrl(c)} onToggle={() => toggle(c.clip_id)} onPlay={() => setPlaying(c)} />)}
    </div>
  );

  const known = g ? g.own : [];
  const head = !g ? null
    : g.own.length ? { title: `${g.own.length === 1 ? "This is the clip" : `These are the ${g.own.length} clips`} you uploaded for this post`, sub: g.own.length === 1 ? "It's ticked. Press ▶ Play to check it, then build." : "They're ticked. Press ▶ Play to check one, untick anything that's not a take, then build." }
    : { title: "No clips were uploaded on this post", sub: "Upload them in step 1 (they'll be picked here for you), or tick them from the library below." };
  const changed = g && (picked.size !== g.picked.length || g.picked.some((id) => !picked.has(id)));

  return (
    <div onClick={onClose} className="tv-fade" style={{ position: "fixed", inset: 0, background: "rgba(17,17,24,0.55)", display: "grid", placeItems: phone ? "stretch" : "center", zIndex: 1600, padding: phone ? 0 : 16 }}>
      <div role="dialog" aria-label="Approve & build" onClick={(e) => e.stopPropagation()} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: phone ? 0 : R.box, padding: "18px 20px", width: "100%", maxWidth: phone ? "none" : 760, maxHeight: phone ? "100%" : "88vh", display: "flex", flexDirection: "column", gap: 12, boxSizing: "border-box" }}>
        <div style={{ fontSize: FS.card, fontWeight: 800, color: C.text }}>Approve &amp; build</div>
        <div style={{ overflowY: "auto", display: "grid", gap: 14, minHeight: 120 }}>
          {!g ? <span style={{ fontSize: FS.body, color: C.text2 }}>Loading your clips…</span> : (
            <>
              <div data-testid="takes-head" style={{ display: "grid", gap: 4 }}>
                <b style={{ fontSize: FS.row, color: C.text }}>{head.title}</b>
                <span style={{ fontSize: FS.body, color: C.text2 }}>{head.sub}</span>
              </div>
              {known.length > 0 && grid(known)}
              {known.length > 0 ? (
                <details open={more} onToggle={(e) => setMore(e.currentTarget.open)}>
                  <summary style={{ fontSize: FS.body, fontWeight: 700, color: C.text, cursor: "pointer", minHeight: phone ? 44 : 32, display: "flex", alignItems: "center" }}>
                    Add another clip from the library ({g.rest.length})
                  </summary>
                  <div style={{ paddingTop: 8 }}>{more && (g.rest.length ? grid(g.rest.slice(0, 40)) : <span style={{ fontSize: FS.body, color: C.text2 }}>No other clips in the last 21 days.</span>)}</div>
                </details>
              ) : g.rest.length ? grid(g.rest.slice(0, 40))
                : <span style={{ fontSize: FS.body, color: C.text2 }}>No clips came in over the last 21 days. Close this, press ↑ Upload clips in step 1, then come back.</span>}
              {(more || !known.length) && !older && <button onClick={() => setOlder(true)} style={{ font: "inherit", fontSize: FS.body, fontWeight: 700, color: C.text2, background: "none", border: "none", cursor: "pointer", padding: 6, justifySelf: "start", minHeight: phone ? 44 : undefined }}>Show older clips</button>}
            </>
          )}
        </div>
        <textarea aria-label="A note for the editor" value={note} rows={2} onChange={(e) => setNote(e.target.value)} placeholder="Anything for the editor? (optional)"
          style={{ font: "inherit", fontSize: phone ? 16 : FS.body, color: C.text, background: C.inset, border: `1px solid ${C.border}`, borderRadius: R.control, padding: "6px 8px", resize: "vertical" }} />
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontSize: FS.meta, color: C.text2, marginRight: "auto" }}>{picked.size} clip{picked.size === 1 ? "" : "s"} ticked</span>
          <Button C={C} onClick={onClose}>Not yet</Button>
          <Button C={C} kind="primary" disabled={!picked.size} onClick={approve}>{known?.length && !changed ? "Yes, build with these" : "Approve & build"}</Button>
        </div>
      </div>
      {playing && <Player C={C} c={playing} phone={phone} onClose={() => setPlaying(null)} />}
    </div>
  );
}

function ClipTile({ C, c, phone, on, thumb, sheet, onToggle, onPlay }) {
  const [broken, setBroken] = useState(false);
  const img = !broken && (thumb || sheet);
  const wide = c.orientation === "horizontal";
  return (
    <div data-testid="take-tile" data-clip={c.clip_id} data-on={on ? "1" : "0"} style={{ display: "grid", gap: 6, padding: 6, borderRadius: 12, border: `2px solid ${on ? (C.accSolid || C.text) : C.border}`, background: C.inset }}>
      <button type="button" onClick={onToggle} aria-pressed={on} aria-label={`${on ? "Untick" : "Tick"} ${clipTitle(c)}`}
        style={{ position: "relative", padding: 0, border: "none", borderRadius: 8, overflow: "hidden", cursor: "pointer", background: C.card, aspectRatio: wide ? "16 / 9" : "9 / 16", display: "block", width: "100%" }}>
        {img
          ? <img src={img} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} style={{ width: "100%", height: "100%", objectFit: thumb && !broken ? "cover" : "contain", display: "block" }} />
          : <span style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", fontSize: FS.meta, color: C.text2, padding: 8, textAlign: "center" }}>{thumb === undefined ? "Loading…" : "No preview yet: press ▶ Play"}</span>}
        <span aria-hidden="true" style={{ position: "absolute", top: 6, left: 6, width: 26, height: 26, borderRadius: 13, display: "grid", placeItems: "center", fontSize: 15, fontWeight: 800, background: on ? (C.accSolid || C.text) : "rgba(17,17,24,0.55)", color: on ? (C.accOn || C.bg) : "#F5F0EB", border: "2px solid #F5F0EB" }}>{on ? "✓" : ""}</span>
      </button>
      <div style={{ display: "flex", gap: 6, alignItems: "center", minWidth: 0 }}>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: "block", fontSize: FS.meta, fontWeight: 700, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{clipTitle(c)}</span>
          <span style={{ fontSize: FS.meta, color: C.text2 }}>{[day(addedAt(c)), secs(c.duration_s)].filter(Boolean).join(" · ")}</span>
        </span>
        {c.detail?.drive?.id && <button type="button" onClick={onPlay} aria-label={`Play ${clipTitle(c)}`} style={{ font: "inherit", fontSize: FS.meta, fontWeight: 800, color: C.text, background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: "4px 8px", cursor: "pointer", minHeight: phone ? 44 : 30, flex: "none" }}>▶ Play</button>}
      </div>
    </div>
  );
}

function Player({ C, c, phone, onClose }) {
  const id = c.detail?.drive?.id;
  return (
    <div onClick={(e) => { e.stopPropagation(); onClose(); }} style={{ position: "fixed", inset: 0, zIndex: 1700, background: "rgba(17,17,24,0.8)", display: "grid", placeItems: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ display: "grid", gap: 8, width: phone ? "100%" : 380, maxWidth: "100%" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <b style={{ flex: 1, minWidth: 0, color: "#F5F0EB", fontSize: FS.body, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{clipTitle(c)}</b>
          {c.detail?.drive?.link && <a href={c.detail.drive.link} target="_blank" rel="noreferrer" style={{ color: "#F5F0EB", fontSize: FS.meta, fontWeight: 700 }}>Open in Drive ↗</a>}
          <button type="button" onClick={onClose} aria-label="Close" style={{ font: "inherit", fontSize: FS.body, fontWeight: 800, color: "#F5F0EB", background: "none", border: "none", cursor: "pointer", minWidth: 44, minHeight: 44 }}>✕</button>
        </div>
        <iframe title={`Play ${clipTitle(c)}`} src={`https://drive.google.com/file/d/${id}/preview`} allow="autoplay" style={{ width: "100%", aspectRatio: c.orientation === "horizontal" ? "16 / 9" : "9 / 16", maxHeight: "78vh", border: "none", borderRadius: 12, background: C.card }} />
      </div>
    </div>
  );
}
