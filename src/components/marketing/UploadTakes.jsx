import { useEffect, useRef, useState } from "react";
import { uploadBroll } from "../../lib/brollUpload";
import { FOLDER_SETTING, isUploadable, isCardId, clipTitle, addedAt, forCardsOf } from "../../lib/footage";
import { FS, R, Button } from "./cardSizes";

const DRIVE_PATH = "Google Drive › MARKETING › Content › B-Roll";

export default function UploadTakes({ C, supabase, phone, onUploaded, cardId = null }) {
  const input = useRef(null);
  const [folder, setFolder] = useState(undefined);
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [note, setNote] = useState("");
  const [mine, setMine] = useState([]);
  const loadMine = () => {
    if (!isCardId(cardId)) return Promise.resolve();
    const cols = "clip_id,file,detail,created_at";
    return Promise.all([
      supabase.from("content_footage").select(cols).filter("detail->>for_card", "eq", cardId),
      supabase.from("content_footage").select(cols).contains("detail", { for_cards: [cardId] }),
    ]).then((rs) => {
      const seen = new Set();
      setMine(rs.flatMap((r) => r.data || []).filter((c) => c && !seen.has(c.clip_id) && seen.add(c.clip_id) && forCardsOf(c).includes(cardId) && c?.detail?.status !== "removed")
        .sort((a, b) => String(addedAt(a) || "").localeCompare(String(addedAt(b) || ""))));
    }, () => {});
  };
  useEffect(() => { loadMine(); }, [supabase, cardId]);   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let off = false;
    supabase.from("settings").select("value").eq("key", FOLDER_SETTING).maybeSingle()
      .then(({ data }) => { if (off) return; try { const f = data?.value ? JSON.parse(data.value) : null; setFolder(f?.id ? f : null); } catch { setFolder(null); } },
        () => { if (!off) setFolder(null); });
    return () => { off = true; };
  }, [supabase]);

  const run = async (files, at = null) => {
    setBusy(true);
    let sent = 0;
    for (let k = 0; k < files.length; k++) {
      const i = at ?? k;
      const set = (patch) => setItems((p) => p.map((u, j) => (j === i ? { ...u, ...patch } : u)));
      set({ state: "sending", pct: 0, error: null });
      try {
        const out = await uploadBroll(files[k], (pct) => set({ pct }), { cardId });
        set(out.existing ? { state: "existing", pct: 1, title: out.existing.title } : { state: "done", pct: 1 });
        sent++;
      }
      catch (e) { set({ state: "failed", error: e.message || "Not sent" }); }
    }
    setBusy(false);
    if (sent) { await loadMine(); onUploaded?.(sent); }
  };
  const start = (list) => {
    setNote("");
    const files = [...(list || [])].filter(isUploadable);
    if (!files.length) { if (list?.length) setNote("Only videos and photos can go up here."); return; }
    setItems(files.map((file) => ({ name: file.name, file, pct: 0, state: "waiting", error: null })));
    run(files);
  };
  const done = items.filter((u) => u.state === "done" || u.state === "existing").length;
  const dupes = items.filter((u) => u.state === "existing").length;
  const noFolder = folder === null;

  return (
    <div data-testid="upload-takes"
      onDragOver={phone ? undefined : (e) => { e.preventDefault(); if (!busy && !noFolder) setOver(true); }}
      onDragLeave={phone ? undefined : () => setOver(false)}
      onDrop={phone ? undefined : (e) => { e.preventDefault(); setOver(false); if (!busy && !noFolder) start(e.dataTransfer.files); }}
      style={{ display: "grid", gap: 8, border: `1px ${over ? "solid" : "dashed"} ${over ? C.text : C.border}`, borderRadius: 12, padding: phone ? 12 : 14, background: over ? C.inset : "transparent" }}>
      {mine.length > 0 && (
        <div data-testid="own-clips" style={{ display: "grid", gap: 4 }}>
          <div style={{ fontSize: FS.body, fontWeight: 800, color: C.tealText }}>✓ {mine.length} clip{mine.length === 1 ? "" : "s"} uploaded for this post</div>
          {mine.map((c) => (
            <div key={c.clip_id} style={{ fontSize: FS.meta, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {clipTitle(c)}{c.file && c.detail?.title ? <span style={{ color: C.text2 }}> · {c.file}</span> : null}
            </div>
          ))}
        </div>
      )}
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <Button C={C} kind={mine.length ? undefined : "primary"} disabled={busy || noFolder || folder === undefined} onClick={() => input.current?.click()} style={phone ? { width: "100%" } : null}>
          {busy ? "Uploading…" : mine.length ? "↑ Upload more clips" : "↑ Upload clips"}
        </Button>
        {!phone && !noFolder && <span style={{ fontSize: FS.meta, color: C.text2 }}>or drop the files here</span>}
        <input ref={input} type="file" accept="video/*,image/*" multiple hidden onChange={(e) => { start(e.target.files); e.target.value = ""; }} />
      </div>
      {noFolder
        ? <div style={{ fontSize: FS.body, color: C.rose }}>No B-roll folder is picked yet. Pick it once on Content › Library, then upload here.</div>
        : <div style={{ fontSize: FS.meta, color: C.text2, lineHeight: 1.5 }}>
            They go to <b style={{ color: C.text }}>{DRIVE_PATH}</b>{folder?.name && !/b-?roll/i.test(folder.name) ? ` (${folder.name})` : ""}.
            Already put them in that Drive folder yourself? That works too: they show up within the hour.
          </div>}
      {note && <div style={{ fontSize: FS.meta, color: C.rose }}>{note}</div>}
      {items.length > 0 && (
        <div style={{ display: "grid", gap: 6 }}>
          <div style={{ fontSize: FS.meta, fontWeight: 700, color: busy ? C.text2 : C.tealText }}>
            {busy ? "Keep this page open until it's done." : done === items.length ? `✓ ${done} in Drive${dupes ? ` (${dupes} ${dupes === 1 ? "was" : "were"} already in your Library, so ${dupes === 1 ? "it wasn't" : "they weren't"} sent again)` : ""}. Next: step 2 below.` : `${done} of ${items.length} in Drive.`}
          </div>
          {items.map((u, i) => (
            <div key={i}>
              <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                <span style={{ flex: 1, minWidth: 0, fontSize: FS.meta, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.name}</span>
                <span style={{ fontSize: FS.meta, fontWeight: 700, color: u.state === "failed" ? C.rose : u.state === "done" || u.state === "existing" ? C.tealText : C.text2 }}>
                  {u.state === "existing" ? "✓ Already in your Library, added to this post" : u.state === "done" ? "✓ In Drive" : u.state === "failed" ? "Not sent" : u.state === "waiting" ? "Waiting" : `${Math.round(u.pct * 100)}%`}
                </span>
              </div>
              <div style={{ height: 4, borderRadius: R.control, background: C.inset, marginTop: 4, overflow: "hidden" }}>
                <div style={{ height: "100%", width: `${Math.round((u.state === "done" || u.state === "existing" ? 1 : u.pct) * 100)}%`, background: u.state === "failed" ? C.rose : C.accSolid || C.text, transition: "width 200ms" }} />
              </div>
              {u.state === "failed" && (
                <div style={{ fontSize: FS.meta, color: C.rose, marginTop: 4 }}>{u.error}
                  {!busy && <button onClick={() => run([u.file], i)} style={{ marginLeft: 8, font: "inherit", fontSize: FS.meta, fontWeight: 700, color: C.text, background: C.inset, border: `1px solid ${C.border}`, borderRadius: 8, padding: "4px 10px", cursor: "pointer", minHeight: phone ? 44 : undefined }}>Retry</button>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
