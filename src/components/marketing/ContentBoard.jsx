import { useEffect, useMemo, useRef, useState } from "react";
import { useAutoSave, useCommitOnClose } from "../../lib/useAutoSave";
import { supabase as defaultSupabase } from "../../lib/supabase";
import { authFetch } from "../../lib/authFetch";
import MoreInfo from "../MoreInfo";

const TYPE_LABEL = { reel: "Reel", carousel: "Carousel", static: "Static", written: "Written post" };
const AUDIENCE_FULL_LABEL = { a: "Track A · Kava drinkers", b: "Track B · Sober-curious", both: "Both / All" };


const COLUMNS = [
  { id: "backlog",   title: "Backlog" },
  { id: "filming",   title: "In production" },
  { id: "editing",   title: "Editing / review" },
  { id: "scheduled", title: "Scheduled" },
  { id: "posted",    title: "Posted" },
];

const TYPE_COLOR = {
  reel:     "#D7262B",
  carousel: "#E2F74B",
  static:   "#2F8F4E",
  written:  "#8B5CF6",
};

const AUDIENCE_LABEL = { a: "Track A", b: "Track B", both: "All" };
const AUDIENCE_COLOR = {
  a:    { bg: "rgba(226,247,75,0.10)",  fg: "#D7262B" },
  b:    { bg: "rgba(47,143,78,0.12)", fg: "#2F8F4E" },
  both: { bg: "rgba(226,247,75,0.12)",fg: "#E2F74B" },
};

const TYPE_OPTIONS = [
  { value: "reel",     label: "Reel" },
  { value: "carousel", label: "Carousel" },
  { value: "static",   label: "Static" },
  { value: "written",  label: "Written post" },
];

const WEEK_OPTIONS = [-1, 1, 2, 3, 4, 5, 6, 7, 8];

const REF_CREATIVE = {
  intro: "Write your creative strategy here: what every piece is for, and who it is for.",
  guardrail: "Write the one rule every piece must follow.",
  types: [
    { t: "[Creative type]", f: "[Format and length]", m: "[What it says]", ch: "[Channel]" },
  ],
  hooks: [
    { h: "[Hook angle]", line: "[The opening line]", why: "[Why it works for this audience]" },
  ],
};

const REF_TRACKS = [
  { code: "Track A", name: "[Audience]", color: "#2F8F4E", size: "[How many]", care: "[What they care about]", hook: "[The hook for them]", lines: [], meta: "" },
];

const REF_PRODUCTION = {
  intro: "List the pieces you will make, when, and which audience and stage each one serves.",
  videos: [
    { id: "V1", when: "[Week]", name: "[Piece]", stage: "[Audience · stage]", len: "[Length]", note: "[What it shows]" },
  ],
  statics: [],
};

const FUNNEL_OPTIONS = [
  { value: "",        label: "—" },
  { value: "tof",     label: "TOF · Top of funnel" },
  { value: "mof",     label: "MOF · Mid funnel / retargeting" },
  { value: "bof",     label: "BOF · Bottom / conversion" },
  { value: "organic", label: "Organic" },
];
const funnelLabel = (v) => FUNNEL_OPTIONS.find((o) => o.value === v)?.label.split(" · ")[0] || "";

const PLATFORM_OPTIONS = ["IG", "TikTok", "LinkedIn", "Email"];

const ID_LEGEND = [
  { prefix: "V",  meaning: "Paid Video Ads",            count: "5 pieces (V1–V5)",  color: "#D7262B" },
  { prefix: "S",  meaning: "Paid Static Ads",           count: "3 pieces (S1–S3)",  color: "#2F8F4E" },
  { prefix: "O",  meaning: "Organic posts (any format)",count: "~29 pieces (O1–O28)", color: "#E2F74B" },
  { prefix: "N",  meaning: "New pieces created here",    count: "auto-generated",     color: "#7A7A8A" },
];
const idTooltipFor = (shortId) => {
  if (!shortId) return "";
  const prefix = shortId[0].toUpperCase();
  const entry = ID_LEGEND.find((e) => e.prefix === prefix);
  return entry ? `${entry.prefix} · ${entry.meaning}` : shortId;
};

const EMPTY_DRAFT = {
  short_id: "",
  title: "",
  hook: "",
  type: "reel",
  audience: "both",
  paid: false,
  week: 1,
  status: "backlog",
  owner: "Dylan",
  caption: "",
  asset_url: "",
  scheduled_date: "",
  notes: "",
  funnel_stage: "",
  platform: [],
};

const currentUser = () => (typeof window !== "undefined" && localStorage.getItem("tenplus_user")) || "anon";

export default function ContentBoard({ C, supabase = defaultSupabase }) {
  const [pieces, setPieces]   = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState("");
  const [filters, setFilters] = useState({ type: [], audience: [], platform: [], paid: false });
  const [editing, setEditing] = useState(null);
  const [legendOpen, setLegendOpen] = useState(false);
  const [openRef, setOpenRef] = useState(null);
  const [preview, setPreview] = useState(null);
  const deepLinkConsumed = useRef(false);
  const [attachments, setAttachments] = useState([]);
  const [comments, setComments]       = useState([]);
  const [reactions, setReactions]     = useState([]);
  const dragId = useRef(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const [piecesRes, attRes, comRes, reactRes] = await Promise.all([
        supabase.from("content_pieces").select("*").order("week", { ascending: true }).order("short_id", { ascending: true }),
        supabase.from("content_attachments").select("*").order("created_at", { ascending: false }),
        supabase.from("content_comments").select("*").order("created_at", { ascending: true }),
        supabase.from("content_reactions").select("*"),
      ]);
      if (cancelled) return;
      if (piecesRes.error) setError(piecesRes.error.message);
      else setPieces(piecesRes.data || []);
      setAttachments(attRes.data || []);
      setComments(comRes.data || []);
      setReactions(reactRes.data || []);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [supabase]);

  useEffect(() => {
    if (deepLinkConsumed.current) return;
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const cardId = params.get("card");
    const wantsNew = params.get("new") === "1";
    if (wantsNew) {
      setEditing("new");
      deepLinkConsumed.current = true;
      window.history.replaceState({}, "", window.location.pathname);
      return;
    }
    if (!cardId) { deepLinkConsumed.current = true; return; }
    if (pieces.length === 0) return;
    const p = pieces.find((x) => x.id === cardId || (x.short_id || "").toLowerCase() === cardId.toLowerCase());
    if (p) setEditing(p);
    deepLinkConsumed.current = true;
    window.history.replaceState({}, "", window.location.pathname);
  }, [pieces]);

  const attachmentsFor = (pieceId) => attachments.filter((a) => a.piece_id === pieceId);
  const commentsFor    = (pieceId) => comments.filter((c) => c.piece_id === pieceId);
  const reactionsFor   = (pieceId) => reactions.filter((r) => r.piece_id === pieceId);

  const uploadAttachment = async (pieceId, file) => {
    if (file.size > 100 * 1024 * 1024) { setError("File too large (max 100 MB)"); return; }
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `${pieceId}/${Date.now()}_${safeName}`;
    const { error: upErr } = await supabase.storage.from("content-assets").upload(path, file, { contentType: file.type, upsert: false });
    if (upErr) { setError("Upload failed: " + upErr.message); return; }
    const { data: { publicUrl } } = supabase.storage.from("content-assets").getPublicUrl(path);
    const row = {
      piece_id: pieceId,
      filename: file.name,
      content_type: file.type || null,
      size_bytes: file.size,
      file_path: path,
      file_url: publicUrl,
      uploaded_by: currentUser(),
    };
    const { data, error: insErr } = await supabase.from("content_attachments").insert(row).select().single();
    if (insErr) { setError("Couldn't save attachment: " + insErr.message); return; }
    setAttachments((prev) => [data, ...prev]);
  };

  const deleteAttachment = async (att) => {
    if (!confirm(`Delete "${att.filename}"?`)) return;
    setAttachments((prev) => prev.filter((a) => a.id !== att.id));
    if (att.file_path) await supabase.storage.from("content-assets").remove([att.file_path]).catch(() => {});
    await supabase.from("content_attachments").delete().eq("id", att.id);
  };

  const addComment = async (pieceId, body) => {
    const text = body.trim();
    if (!text) return;
    const row = { piece_id: pieceId, author: currentUser(), body: text };
    const { data, error: err } = await supabase.from("content_comments").insert(row).select().single();
    if (err) { setError("Couldn't post: " + err.message); return; }
    setComments((prev) => [...prev, data]);
  };

  const deleteComment = async (id) => {
    setComments((prev) => prev.filter((c) => c.id !== id));
    await supabase.from("content_comments").delete().eq("id", id);
  };

  const requestReview = async (piece, targetUser) => {
    const me = currentUser();
    const shortId = piece.short_id || piece.id.slice(0, 6);
    const targetLabel = targetUser === "both" ? "Dylan + Hendra" : targetUser.charAt(0).toUpperCase() + targetUser.slice(1);

    const nowISO = new Date().toISOString();
    const reviewPatch = { review_requested_from: targetUser, review_requested_by: me, review_requested_at: nowISO };
    setPieces((prev) => prev.map((p) => p.id === piece.id ? { ...p, ...reviewPatch } : p));
    supabase.from("content_pieces").update(reviewPatch).eq("id", piece.id).then(() => {});

    const payload = {
      target_user: targetUser,
      source_user: me,
      type: "review_request",
      title: `Review requested on ${shortId} — ${piece.title}`,
      body: piece.hook || "",
      link: `Dashboard → Marketing Ops → Content → ${shortId}`,
      payload: { piece_id: piece.id, short_id: shortId },
    };
    try {
      const r = await authFetch("/.netlify/functions/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
      setError(`Review requested from ${targetLabel}${data.slack?.ok ? " · Slack ✓" : data.slack?.skipped ? " · Slack not configured" : " · Slack failed"}`);
      setTimeout(() => setError(""), 4000);
    } catch (err) {
      setError("Couldn't send review request: " + err.message);
    }
  };

  const clearReviewRequest = async (pieceId) => {
    const patch = { review_requested_from: null, review_requested_by: null, review_requested_at: null };
    setPieces((prev) => prev.map((p) => p.id === pieceId ? { ...p, ...patch } : p));
    await supabase.from("content_pieces").update(patch).eq("id", pieceId);
  };

  const maybeClearReviewOnReaction = (pieceId, reactingUser) => {
    const piece = pieces.find((p) => p.id === pieceId);
    if (!piece?.review_requested_from) return;
    const target = piece.review_requested_from;
    if (target === reactingUser || target === "both") clearReviewRequest(pieceId);
  };

  const setReaction = async (pieceId, value) => {
    const author = currentUser();
    const existing = reactions.find((r) => r.piece_id === pieceId && r.author === author);
    if (!value || existing?.reaction === value) {
      if (existing) {
        setReactions((prev) => prev.filter((r) => r.id !== existing.id));
        await supabase.from("content_reactions").delete().eq("id", existing.id);
      }
      return;
    }
    if (existing) {
      setReactions((prev) => prev.map((r) => r.id === existing.id ? { ...r, reaction: value } : r));
      await supabase.from("content_reactions").update({ reaction: value }).eq("id", existing.id);
    } else {
      const row = { piece_id: pieceId, author, reaction: value };
      const { data, error: err } = await supabase.from("content_reactions").insert(row).select().single();
      if (err) { setError("Couldn't react: " + err.message); return; }
      setReactions((prev) => [...prev, data]);
    }
    maybeClearReviewOnReaction(pieceId, author);
  };

  const visible = useMemo(() => {
    return pieces.filter((p) => {
      if (filters.type.length && !filters.type.includes(p.type)) return false;
      if (filters.audience.length) {
        if (!filters.audience.includes(p.audience) && p.audience !== "both") return false;
      }
      if (filters.platform.length) {
        const list = Array.isArray(p.platform) ? p.platform : [];
        if (!list.some((pl) => filters.platform.includes(pl))) return false;
      }
      if (filters.paid && !p.paid) return false;
      return true;
    });
  }, [pieces, filters]);

  const byColumn = useMemo(() => {
    const grouped = Object.fromEntries(COLUMNS.map((c) => [c.id, []]));
    for (const p of visible) (grouped[p.status] || grouped.backlog).push(p);
    return grouped;
  }, [visible]);

  const movePiece = async (id, newStatus) => {
    const original = pieces.find((p) => p.id === id);
    if (!original || original.status === newStatus) return;
    setPieces((prev) => prev.map((p) => p.id === id ? { ...p, status: newStatus } : p));
    const patch = { status: newStatus, updated_at: new Date().toISOString() };
    if (newStatus === "posted" && !original.posted_date) patch.posted_date = new Date().toISOString().slice(0, 10);
    const { error: err } = await supabase.from("content_pieces").update(patch).eq("id", id);
    if (err) {
      setError("Couldn't save: " + err.message);
      setPieces((prev) => prev.map((p) => p.id === id ? original : p));
    }
  };

  const savePiece = async (draft) => {
    const isNew = !draft.id;
    const payload = {
      short_id: draft.short_id?.trim() || null,
      title: draft.title?.trim() || "Untitled",
      hook: draft.hook?.trim() || null,
      type: draft.type || "reel",
      audience: draft.audience || "both",
      paid: !!draft.paid,
      week: draft.week != null && draft.week !== "" ? parseInt(draft.week, 10) : null,
      status: draft.status || "backlog",
      owner: draft.owner || "Dylan",
      caption: draft.caption?.trim() || null,
      asset_url: draft.asset_url?.trim() || null,
      scheduled_date: draft.scheduled_date || null,
      notes: draft.notes?.trim() || null,
      funnel_stage: draft.funnel_stage || null,
      platform: Array.isArray(draft.platform) && draft.platform.length ? draft.platform : null,
      updated_at: new Date().toISOString(),
    };

    if (isNew) {
      if (!payload.short_id) {
        const existing = pieces.map((p) => p.short_id).filter((x) => x?.startsWith("N"));
        const max = existing.reduce((m, s) => Math.max(m, parseInt(s.slice(1), 10) || 0), 0);
        payload.short_id = `N${max + 1}`;
      }
      const { data, error: err } = await supabase.from("content_pieces").insert(payload).select().single();
      if (err) { setError(err.message); return false; }
      setPieces((prev) => [...prev, data]);
      return true;
    } else {
      const original = pieces.find((p) => p.id === draft.id);
      setPieces((prev) => prev.map((p) => p.id === draft.id ? { ...p, ...payload } : p));
      const { error: err } = await supabase.from("content_pieces").update(payload).eq("id", draft.id);
      if (err) {
        setError("Couldn't save: " + err.message);
        setPieces((prev) => prev.map((p) => p.id === draft.id ? original : p));
        return false;
      }
      return true;
    }
  };

  const deletePiece = async (id) => {
    if (!confirm("Delete this piece? Cannot be undone.")) return false;
    const original = pieces.find((p) => p.id === id);
    setPieces((prev) => prev.filter((p) => p.id !== id));
    const { error: err } = await supabase.from("content_pieces").delete().eq("id", id);
    if (err) {
      setError("Couldn't delete: " + err.message);
      if (original) setPieces((prev) => [...prev, original]);
      return false;
    }
    return true;
  };

  const toggleFilter = (cat, val) => {
    setFilters((prev) => {
      const next = { ...prev };
      if (cat === "paid") next.paid = !prev.paid;
      else {
        const arr = prev[cat] || [];
        next[cat] = arr.includes(val) ? arr.filter((v) => v !== val) : [...arr, val];
      }
      return next;
    });
  };
  const clearFilters = () => setFilters({ type: [], audience: [], platform: [], paid: false });

  const onDragStart = (e, id) => {
    dragId.current = id;
    e.dataTransfer.setData("text/plain", id);
    e.dataTransfer.effectAllowed = "move";
    e.currentTarget.style.opacity = "0.4";
  };
  const onDragEnd  = (e) => { e.currentTarget.style.opacity = "1"; dragId.current = null; };
  const onDragOver = (e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; };
  const onDrop     = (e, statusId) => {
    e.preventDefault();
    const id = dragId.current || e.dataTransfer.getData("text/plain");
    if (id) movePiece(id, statusId);
  };

  return (
    <div style={{ padding: "0 4px 80px" }}>
      {error && (
        <div onClick={() => setError("")} style={{ padding: "8px 12px", background: "rgba(226,247,75,0.10)", color: "#D7262B", border: "1px solid rgba(226,247,75,0.4)", borderRadius: 4, marginBottom: 12, fontSize: 13.5, cursor: "pointer" }}>
          {error} · click to dismiss
        </div>
      )}

      {}
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 14 }}>
        <ContentFilterDropdown
          C={C}
          filters={filters}
          toggleFilter={toggleFilter}
          clearFilters={clearFilters}
        />
        <div style={{ marginLeft: "auto", display: "flex", gap: 6, alignItems: "center" }}>
          <button onClick={() => setLegendOpen(true)} title="What do the V/S/O/N prefixes mean?"
            style={{ background: "transparent", color: C.muted, border: `1px solid ${C.borderLight}`, borderRadius: "50%", width: 26, height: 26, fontSize: 13.5, cursor: "pointer", lineHeight: 1 }}>?</button>
          <button onClick={() => setEditing("new")} style={{ background: "#D7262B", color: "#fff", border: "none", borderRadius: 4, padding: "7px 12px", fontSize: 13, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}>+ New piece</button>
        </div>
      </div>

      {}
      {(() => {
        const total = pieces.length;
        const byStatus = Object.fromEntries(COLUMNS.map((c) => [c.id, pieces.filter((p) => p.status === c.id).length]));
        const byType = Object.fromEntries(TYPE_OPTIONS.map((t) => [t.value, pieces.filter((p) => p.type === t.value).length]));
        const posted = byStatus.posted || 0;
        return (
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: "12px 16px", marginBottom: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
              <span style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, color: C.muted }}>Production tracker · live</span>
              <span style={{ fontFamily: "inherit", fontWeight: 800, fontSize: 16, color: C.text }}>{posted} <span style={{ color: C.muted, fontSize: 14.5 }}>/ {total} posted</span></span>
            </div>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 10 }}>
              {COLUMNS.map((c) => (
                <span key={c.id} style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 13, color: C.muted }}><b style={{ color: C.text }}>{byStatus[c.id]}</b> {c.title}</span>
              ))}
            </div>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 8, paddingTop: 8, borderTop: `1px solid ${C.border}` }}>
              {TYPE_OPTIONS.map((t) => (
                <span key={t.value} style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 13, color: C.muted }}><b style={{ color: TYPE_COLOR[t.value] }}>{byType[t.value]}</b> {t.label}</span>
              ))}
            </div>
          </div>
        );
      })()}

      {}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: openRef ? 10 : 14 }}>
        {[{ k: "creative", l: "Creative strategy" }, { k: "tracks", l: "Tracks A–D · audiences + hooks" }, { k: "production", l: "Production plan" }].map((r) => (
          <button key={r.k} onClick={() => setOpenRef(openRef === r.k ? null : r.k)}
            style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, color: openRef === r.k ? C.accent : C.muted, background: "transparent", border: `1px solid ${openRef === r.k ? C.accent + "66" : C.borderLight}`, borderRadius: 5, padding: "6px 11px", cursor: "pointer" }}>
            {openRef === r.k ? "▾ " : "▸ "}{r.l}
          </button>
        ))}
      </div>
      {openRef && (
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: "16px 18px", marginBottom: 14 }}>
          {openRef === "creative" && (
            <>
              <div style={{ fontFamily: "inherit", fontWeight: 800, fontSize: 18, color: C.text, marginBottom: 8 }}>Creative strategy — no product, no followers</div>
              <div style={{ fontSize: 14, color: C.text, lineHeight: 1.6, marginBottom: 10 }}>{REF_CREATIVE.intro}</div>
              <div style={{ borderLeft: `2px solid ${C.accent}`, background: "rgba(226,247,75,0.06)", padding: "10px 14px", fontSize: 13.5, color: C.muted, lineHeight: 1.55, marginBottom: 14 }}><b style={{ color: C.accent }}>Guardrail: </b>{REF_CREATIVE.guardrail}</div>
              <div style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, color: C.muted, marginBottom: 6 }}>Creative types</div>
              {REF_CREATIVE.types.map((x, i) => (
                <div key={i} style={{ display: "flex", gap: 12, padding: "8px 0", borderBottom: `1px solid ${C.border}` }}>
                  <div style={{ flex: "0 0 130px" }}><div style={{ fontSize: 13.5, fontWeight: 600, color: C.text }}>{x.t}</div><div style={{ fontSize: 12, color: C.muted }}>{x.f}</div></div>
                  <div style={{ flex: 1, fontSize: 13.5, color: C.text, fontStyle: "italic", lineHeight: 1.5 }}>{x.m}</div>
                  <div style={{ flex: "0 0 120px", fontSize: 12, color: C.muted }}>{x.ch}</div>
                </div>
              ))}
              <div style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, color: C.muted, margin: "14px 0 6px" }}>Hook types</div>
              {REF_CREATIVE.hooks.map((x, i) => (
                <div key={i} style={{ padding: "8px 0", borderBottom: `1px solid ${C.border}` }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: C.accent }}>{x.h}</div>
                  <div style={{ fontSize: 14, color: C.text, fontStyle: "italic", margin: "2px 0" }}>{x.line}</div>
                  <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.5 }}>{x.why}</div>
                </div>
              ))}
            </>
          )}
          {openRef === "tracks" && (
            <>
              <div style={{ fontFamily: "inherit", fontWeight: 800, fontSize: 18, color: C.text, marginBottom: 10 }}>Tracks A–D — audiences + matching hooks</div>
              {REF_TRACKS.map((tr, i) => (
                <div key={i} style={{ borderLeft: `3px solid ${tr.color}`, paddingLeft: 14, marginBottom: 16 }}>
                  <div style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, color: tr.color }}>{tr.code}</div>
                  <div style={{ fontFamily: "inherit", fontWeight: 800, fontSize: 16, color: C.text }}>{tr.name}</div>
                  <div style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, color: C.muted, marginBottom: 6 }}>{tr.size}</div>
                  <div style={{ fontSize: 13.5, color: C.text, lineHeight: 1.55, marginBottom: 4 }}><b style={{ color: C.muted }}>Cares about: </b>{tr.care}</div>
                  <div style={{ fontSize: 13.5, color: C.text, lineHeight: 1.55, marginBottom: 6 }}><b style={{ color: C.muted }}>Hook angle: </b>{tr.hook}</div>
                  {tr.lines.map((l, j) => (
                    <div key={j} style={{ borderLeft: `2px solid ${tr.color}55`, paddingLeft: 10, fontSize: 13.5, color: C.text, fontStyle: "italic", margin: "4px 0", lineHeight: 1.5 }}>{l}</div>
                  ))}
                  <div style={{ marginTop: 6 }}>{tr.meta.map((m, j) => <div key={j} style={{ fontSize: 12.5, color: C.muted }}>→ {m}</div>)}</div>
                </div>
              ))}
            </>
          )}
          {openRef === "production" && (
            <>
              <div style={{ fontFamily: "inherit", fontWeight: 800, fontSize: 18, color: C.text, marginBottom: 6 }}>Creative production plan</div>
              <div style={{ fontSize: 14, color: C.text, lineHeight: 1.6, marginBottom: 12 }}>{REF_PRODUCTION.intro}</div>
              <div style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, color: C.muted, marginBottom: 6 }}>Video — 5 total</div>
              {REF_PRODUCTION.videos.map((v, i) => (
                <div key={i} style={{ display: "flex", gap: 12, padding: "8px 0", borderBottom: `1px solid ${C.border}` }}>
                  <div style={{ flex: "0 0 28px", fontFamily: "JetBrains Mono, monospace", fontSize: 13.5, fontWeight: 700, color: C.accent }}>{v.id}</div>
                  <div style={{ flex: "0 0 140px" }}><div style={{ fontSize: 13.5, fontWeight: 600, color: C.text }}>{v.name}</div><div style={{ fontSize: 12, color: C.muted }}>{v.when} · {v.len}</div><div style={{ fontSize: 12, color: C.muted }}>{v.stage}</div></div>
                  <div style={{ flex: 1, fontSize: 13.5, color: C.text, lineHeight: 1.5 }}>{v.note}</div>
                </div>
              ))}
              <div style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, color: C.muted, margin: "14px 0 6px" }}>Static — 3 total</div>
              {REF_PRODUCTION.statics.map((v, i) => (
                <div key={i} style={{ display: "flex", gap: 12, padding: "8px 0", borderBottom: `1px solid ${C.border}` }}>
                  <div style={{ flex: "0 0 28px", fontFamily: "JetBrains Mono, monospace", fontSize: 13.5, fontWeight: 700, color: "#2F8F4E" }}>{v.id}</div>
                  <div style={{ flex: "0 0 140px", fontSize: 13.5, fontWeight: 600, color: C.text }}>{v.name}</div>
                  <div style={{ flex: 1, fontSize: 13.5, color: C.text, lineHeight: 1.5 }}>{v.note}</div>
                </div>
              ))}
            </>
          )}
          <MoreInfo style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, color: C.muted, marginTop: 14, opacity: 0.7 }}>Reference — from the master plan, translated to the $100 FC model.</MoreInfo>
        </div>
      )}

      {loading
        ? <div style={{ padding: 60, textAlign: "center", color: C.muted }}>Loading board…</div>
        : (
          <div style={{ display: "flex", gap: 12, overflowX: "auto", paddingBottom: 12 }}>
            {COLUMNS.map((col) => {
              const colRows = byColumn[col.id] || [];
              return (
                <div key={col.id}
                  onDragOver={onDragOver}
                  onDrop={(e) => onDrop(e, col.id)}
                  style={{ flex: "0 0 280px", display: "flex", flexDirection: "column", background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, maxHeight: "calc(100vh - 280px)", minHeight: 200 }}>
                  <div style={{ padding: "12px 14px", borderBottom: `1px solid ${C.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", background: C.cardHover || "rgba(255,255,255,0.02)", borderRadius: "6px 6px 0 0" }}>
                    <span style={{ fontFamily: "inherit", fontSize: 14.5, fontWeight: 800, color: C.text, letterSpacing: "-0.005em" }}>{col.title}</span>
                    <span style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 13, color: C.muted, background: C.bg, padding: "3px 9px", borderRadius: 10 }}>{colRows.length}</span>
                  </div>
                  <div style={{ padding: 10, display: "flex", flexDirection: "column", gap: 8, overflowY: "auto", flex: 1, minHeight: 100 }}>
                    {colRows.length === 0
                      ? <div style={{ padding: 22, textAlign: "center", color: C.muted, fontSize: 13, fontStyle: "italic" }}>No pieces here</div>
                      : colRows.map((p) => <Card key={p.id} p={p} C={C}
                          attachments={attachmentsFor(p.id)}
                          comments={commentsFor(p.id)}
                          reactions={reactionsFor(p.id)}
                          onPreview={setPreview}
                          onDragStart={onDragStart} onDragEnd={onDragEnd} onOpen={() => setEditing(p)} />)}
                  </div>
                </div>
              );
            })}
          </div>
        )}

      {editing && (() => {
        const live = editing === "new" ? null : (pieces.find((p) => p.id === editing.id) || editing);
        return (
        <PieceModal
          C={C}
          draft={editing === "new" ? { ...EMPTY_DRAFT } : { platform: [], ...live }}
          livePiece={live}
          isNew={editing === "new"}
          attachments={live ? attachmentsFor(live.id) : []}
          comments={live ? commentsFor(live.id) : []}
          reactions={live ? reactionsFor(live.id) : []}
          onUpload={(file) => live && uploadAttachment(live.id, file)}
          onDeleteAttachment={deleteAttachment}
          onAddComment={(body) => live && addComment(live.id, body)}
          onDeleteComment={deleteComment}
          onReact={(value) => live && setReaction(live.id, value)}
          onRequestReview={(target) => live && requestReview(live, target)}
          onClearReview={() => live && clearReviewRequest(live.id)}
          onPreview={setPreview}
          onSave={(d) => savePiece(d)}
          onDelete={async (id) => { if (await deletePiece(id)) setEditing(null); }}
          onClose={() => setEditing(null)}
        />
      ); })()}
      {legendOpen && <LegendModal C={C} onClose={() => setLegendOpen(false)} />}
      <PreviewOverlay attachment={preview} onClose={() => setPreview(null)} />
    </div>
  );
}

function LegendModal({ C, onClose }) {
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1100, padding: 20 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: C.modalBg || C.card, border: `1px solid ${C.border}`, borderRadius: 8, width: 480, maxWidth: "100%" }}>
        <div style={{ padding: "18px 22px", borderBottom: `1px solid ${C.border}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontFamily: "inherit", fontSize: 20, fontWeight: 800, color: C.text }}>What the IDs mean</div>
          <button onClick={onClose} style={{ background: "none", border: "none", color: C.muted, fontSize: 22, cursor: "pointer", lineHeight: 1 }}>×</button>
        </div>
        <div style={{ padding: "16px 22px", display: "flex", flexDirection: "column", gap: 12 }}>
          {ID_LEGEND.map((item) => (
            <div key={item.prefix} style={{ display: "grid", gridTemplateColumns: "44px 1fr auto", alignItems: "baseline", gap: 12, padding: "8px 0", borderBottom: `1px solid ${C.border}` }}>
              <code style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 18, fontWeight: 700, color: item.color }}>{item.prefix}</code>
              <div style={{ fontSize: 14.5, color: C.text }}>{item.meaning}</div>
              <div style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, color: C.muted }}>{item.count}</div>
            </div>
          ))}
          <MoreInfo style={{ fontSize: 13.5, color: C.muted, lineHeight: 1.55, marginTop: 6 }}>
            IDs are shorthand for quick reference — "did you finish V3?" beats "did you finish the efficacy and taste case video?" Use them in file names, Slack, and asset folders.
          </MoreInfo>
        </div>
        <div style={{ padding: "14px 22px", borderTop: `1px solid ${C.border}`, display: "flex", justifyContent: "flex-end" }}>
          <button onClick={onClose} style={{ background: "#D7262B", color: "#fff", border: "none", borderRadius: 4, padding: "7px 16px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>Got it</button>
        </div>
      </div>
    </div>
  );
}

function Card({ p, C, attachments = [], comments = [], reactions = [], onPreview, onDragStart, onDragEnd, onOpen }) {
  const stripe = TYPE_COLOR[p.type] || C.muted;
  const aud    = AUDIENCE_COLOR[p.audience] || AUDIENCE_COLOR.both;
  const upCount   = reactions.filter((r) => r.reaction === "up").length;
  const downCount = reactions.filter((r) => r.reaction === "down").length;
  const hasCollab = attachments.length || comments.length || upCount || downCount;
  return (
    <div
      draggable
      onDragStart={(e) => onDragStart(e, p.id)}
      onDragEnd={onDragEnd}
      onClick={onOpen}
      style={{
        background: C.bg,
        border: `1px solid ${C.border}`,
        borderLeft: `3px solid ${stripe}`,
        borderRadius: 4,
        padding: "10px 12px",
        cursor: "grab",
        position: "relative",
        transition: "border-color 0.15s, transform 0.15s",
      }}>
      {p.paid && (
        <span title="Paid creative" style={{ position: "absolute", top: 8, right: 10, width: 16, height: 16, background: "#E2F74B", color: "#0B1F30", fontSize: 12, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "50%", fontFamily: "JetBrains Mono, monospace" }}>$</span>
      )}
      {p.short_id && (
        <div title={idTooltipFor(p.short_id)} style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, color: "#E2F74B", marginBottom: 4, cursor: "help", display: "inline-block" }}>{p.short_id}</div>
      )}
      <div style={{ fontFamily: "inherit", fontSize: 14.5, fontWeight: 800, color: C.text, lineHeight: 1.3, marginBottom: 8, letterSpacing: "-0.005em", paddingRight: p.paid ? 14 : 0 }}>{p.title}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
        {p.week != null && (
          <span style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, padding: "2px 6px", borderRadius: 2, fontWeight: 600, background: "rgba(226,247,75,0.12)", color: "#D7262B" }}>W {p.week}</span>
        )}
        <span style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, padding: "2px 6px", borderRadius: 2, fontWeight: 600, background: aud.bg, color: aud.fg }}>
          {AUDIENCE_LABEL[p.audience] || p.audience}
        </span>
        {p.funnel_stage && p.funnel_stage !== "organic" && (
          <span style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, padding: "2px 6px", borderRadius: 2, fontWeight: 600, background: "rgba(139,92,246,0.14)", color: "#8B5CF6" }}>{funnelLabel(p.funnel_stage)}</span>
        )}
        {Array.isArray(p.platform) && p.platform.length > 0 && (
          <span style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, padding: "2px 6px", borderRadius: 2, fontWeight: 600, background: C.bg, color: C.muted, border: `1px solid ${C.borderLight}` }}>{p.platform.join(" · ")}</span>
        )}
        {p.review_requested_from && (
          <span title={`Review requested${p.review_requested_by ? ` by ${p.review_requested_by}` : ""}`}
            style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, padding: "2px 6px", borderRadius: 2, fontWeight: 700, background: "rgba(245,158,11,0.18)", color: "#F59E0B", border: "1px solid rgba(245,158,11,0.3)" }}>
            👁 Waiting on {p.review_requested_from === "both" ? "Dylan + Hendra" : p.review_requested_from.charAt(0).toUpperCase() + p.review_requested_from.slice(1)}
          </span>
        )}
      </div>
      {(() => {
        const imgs = attachments.filter((a) => (a.content_type || "").startsWith("image/")).slice(0, 4);
        if (imgs.length === 0) return null;
        return (
          <div style={{ display: "flex", gap: 4, marginTop: 8 }}>
            {imgs.map((a) => (
              <img key={a.id} src={a.file_url} alt={a.filename}
                onClick={(e) => { if (onPreview) { e.stopPropagation(); onPreview(a); } }}
                title="Click to preview"
                style={{ width: imgs.length === 1 ? "100%" : "calc(25% - 3px)", height: 56, objectFit: "cover", borderRadius: 3, background: "#0a0a14", cursor: onPreview ? "zoom-in" : "default" }} />
            ))}
          </div>
        );
      })()}
      {hasCollab ? (
        <div style={{ display: "flex", gap: 10, marginTop: 8, paddingTop: 8, borderTop: `1px dashed ${C.border}`, fontSize: 12, color: C.muted }}>
          {attachments.length > 0 && <span title={`${attachments.length} file${attachments.length === 1 ? "" : "s"} attached`}>📎 {attachments.length}</span>}
          {comments.length > 0    && <span title={`${comments.length} comment${comments.length === 1 ? "" : "s"}`}>💬 {comments.length}</span>}
          {upCount > 0   && <span title="Thumbs up" style={{ color: "#34d399" }}>👍 {upCount}</span>}
          {downCount > 0 && <span title="Thumbs down" style={{ color: "#D7262B" }}>👎 {downCount}</span>}
        </div>
      ) : null}
    </div>
  );
}

function PieceModal({ C, draft, livePiece, isNew, attachments = [], comments = [], reactions = [], onUpload, onDeleteAttachment, onAddComment, onDeleteComment, onReact, onRequestReview, onClearReview, onPreview, onSave, onDelete, onClose }) {
  const [d, setD] = useState(draft);
  const set = (k, v) => setD((prev) => ({ ...prev, [k]: v }));
  const auto = useAutoSave(d, onSave, { delay: 700, enabled: !isNew });
  const discard = useCommitOnClose(d, (v) => isNew && !!(v.title || "").trim(), onSave);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1100, padding: 20 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: C.modalBg || C.card, border: `1px solid ${C.border}`, borderRadius: 8, width: 560, maxWidth: "100%", maxHeight: "88vh", overflowY: "auto" }}>
        <div style={{ padding: "18px 22px", borderBottom: `1px solid ${C.border}`, display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, color: "#E2F74B", marginBottom: 4 }}>{d.short_id || "NEW"}</div>
            <div style={{ fontFamily: "inherit", fontSize: 20, fontWeight: 800, color: C.text, lineHeight: 1.25 }}>{d.title || "New content piece"}</div>
            <MoreInfo style={{ fontSize: 12, color: C.muted, marginTop: 4 }}>{isNew ? ((d.title || "").trim() ? "Saved when you close this window" : "Give it a title and it's saved when you close this window") : "Changes save as you type · click outside or press Esc to close"}</MoreInfo>
          </div>
          <button onClick={onClose} title="Close (saves)" style={{ background: "none", border: "none", color: C.muted, fontSize: 22, cursor: "pointer", lineHeight: 1 }}>×</button>
        </div>

        <div style={{ padding: "16px 22px", display: "flex", flexDirection: "column", gap: 14 }}>
          <ModalField C={C} label="Title">
            <input value={d.title} onChange={(e) => set("title", e.target.value)} style={inputStyle(C)} />
          </ModalField>
          <ModalField C={C} label="Hook / opening line">
            <textarea value={d.hook || ""} onChange={(e) => set("hook", e.target.value)} rows={2} style={{ ...inputStyle(C), resize: "vertical", minHeight: 50, lineHeight: 1.5 }} />
          </ModalField>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <ModalField C={C} label="Type">
              <select value={d.type} onChange={(e) => set("type", e.target.value)} style={inputStyle(C)}>
                {TYPE_OPTIONS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </ModalField>
            <ModalField C={C} label="Week">
              <select value={d.week ?? 1} onChange={(e) => set("week", parseInt(e.target.value, 10))} style={inputStyle(C)}>
                {WEEK_OPTIONS.map((w) => <option key={w} value={w}>{w === -1 ? "Week −1" : `Week ${w}`}</option>)}
              </select>
            </ModalField>
          </div>
          <ModalField C={C} label="Audience">
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {[{ v: "a", l: "Track A · Kava drinkers" }, { v: "b", l: "Track B · Sober-curious" }, { v: "both", l: "Both / All" }].map((opt) => (
                <TagToggle key={opt.v} active={d.audience === opt.v} color="#D7262B" onClick={() => set("audience", opt.v)} C={C}>{opt.l}</TagToggle>
              ))}
            </div>
          </ModalField>
          <ModalField C={C} label="Paid ad asset">
            <div style={{ display: "flex", gap: 6 }}>
              <TagToggle active={d.paid} color="#E2F74B" onClick={() => set("paid", true)} C={C}>Yes — paid creative</TagToggle>
              <TagToggle active={!d.paid} color="#2F8F4E" onClick={() => set("paid", false)} C={C}>No — organic only</TagToggle>
            </div>
          </ModalField>
          <ModalField C={C} label="Funnel stage">
            <select value={d.funnel_stage || ""} onChange={(e) => set("funnel_stage", e.target.value)} style={inputStyle(C)}>
              {FUNNEL_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </ModalField>
          <ModalField C={C} label="Platforms">
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {PLATFORM_OPTIONS.map((opt) => {
                const list = Array.isArray(d.platform) ? d.platform : [];
                const active = list.includes(opt);
                return (
                  <TagToggle key={opt} active={active} color="#2F8F4E"
                    onClick={() => set("platform", active ? list.filter((x) => x !== opt) : [...list, opt])}
                    C={C}>{opt}</TagToggle>
                );
              })}
            </div>
          </ModalField>
          <ModalField C={C} label="Caption draft">
            <textarea value={d.caption || ""} onChange={(e) => set("caption", e.target.value)} rows={3} style={{ ...inputStyle(C), resize: "vertical", minHeight: 60, lineHeight: 1.5 }} />
          </ModalField>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <ModalField C={C} label="Owner">
              <select value={d.owner || "Dylan"} onChange={(e) => set("owner", e.target.value)} style={inputStyle(C)}>
                <option>Dylan</option>
                <option>Hendra</option>
                <option>Both</option>
              </select>
            </ModalField>
            <ModalField C={C} label="Scheduled date">
              <input type="date" value={d.scheduled_date || ""} onChange={(e) => set("scheduled_date", e.target.value)} style={inputStyle(C)} />
            </ModalField>
          </div>
          <ModalField C={C} label="Asset URL (Dropbox / Drive / Frame.io)">
            <input value={d.asset_url || ""} onChange={(e) => set("asset_url", e.target.value)} placeholder="https://…" style={inputStyle(C)} />
          </ModalField>
          <ModalField C={C} label="Notes">
            <textarea value={d.notes || ""} onChange={(e) => set("notes", e.target.value)} rows={2} style={{ ...inputStyle(C), resize: "vertical", minHeight: 50, lineHeight: 1.5 }} />
          </ModalField>

          {!isNew && (
            <CollabPanel
              C={C}
              livePiece={livePiece}
              attachments={attachments}
              comments={comments}
              reactions={reactions}
              onUpload={onUpload}
              onDeleteAttachment={onDeleteAttachment}
              onAddComment={onAddComment}
              onDeleteComment={onDeleteComment}
              onReact={onReact}
              onRequestReview={onRequestReview}
              onClearReview={onClearReview}
              onPreview={onPreview}
            />
          )}
        </div>

        <div style={{ padding: "14px 22px", borderTop: `1px solid ${C.border}`, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, background: C.cardHover || "rgba(255,255,255,0.02)" }}>
          {!isNew
            ? <button onClick={() => { auto.cancel(); onDelete(d.id); }} style={{ background: "transparent", color: "#D7262B", border: "1px solid rgba(226,247,75,0.3)", borderRadius: 4, padding: "7px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Delete</button>
            : <button onClick={() => { discard(); onClose(); }} style={{ background: "transparent", color: "#D7262B", border: "1px solid rgba(226,247,75,0.3)", borderRadius: 4, padding: "7px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Discard</button>}
          <button onClick={onClose} style={{ background: "#D7262B", color: "#fff", border: "none", borderRadius: 4, padding: "7px 16px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>{isNew && (d.title || "").trim() ? "Done" : "Close"}</button>
        </div>
      </div>
    </div>
  );
}

function ModalField({ C, label, children }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
      <span style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, color: C.muted }}>{label}</span>
      {children}
    </div>
  );
}

function inputStyle(C) {
  return { background: C.inputBg || C.bg, border: `1px solid ${C.borderLight}`, color: C.text, fontFamily: "inherit", fontSize: 14.5, padding: "8px 11px", borderRadius: 3, width: "100%", outline: "none", boxSizing: "border-box" };
}

function ContentFilterDropdown({ C, filters, toggleFilter, clearFilters }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const btnRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e) => {
      if (ref.current?.contains(e.target) || btnRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const active =
    filters.type.length +
    filters.audience.length +
    filters.platform.length +
    (filters.paid ? 1 : 0);

  const chips = [];
  filters.type.forEach((v) => chips.push({
    label: TYPE_LABEL[v] || v,
    color: TYPE_COLOR[v],
    onClear: () => toggleFilter("type", v),
  }));
  filters.audience.forEach((v) => chips.push({
    label: v === "both" ? "Both" : v === "a" ? "Track A" : "Track B",
    color: v === "a" ? "#D7262B" : v === "b" ? "#2F8F4E" : "#E2F74B",
    onClear: () => toggleFilter("audience", v),
  }));
  filters.platform.forEach((v) => chips.push({
    label: v,
    color: "#2F8F4E",
    onClear: () => toggleFilter("platform", v),
  }));
  if (filters.paid) chips.push({
    label: "Paid only",
    color: "#E2F74B",
    onClear: () => toggleFilter("paid"),
  });

  const chipBase = {
    fontSize: 12,
    fontWeight: 600,
    padding: "3px 8px",
    borderRadius: 3,
    background: C.card,
    border: `1px solid ${C.borderLight}`,
    color: C.text,
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    whiteSpace: "nowrap",
  };

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, position: "relative", flexWrap: "wrap" }}>
      <button
        ref={btnRef}
        onClick={() => setOpen((p) => !p)}
        aria-label="Open filters"
        style={{
          padding: "4px 10px",
          fontSize: 12,
          fontWeight: 600,
          color: active > 0 ? "#D7262B" : C.muted,
          background: "transparent",
          border: `1px solid ${active > 0 ? "#D7262B" : C.borderLight}`,
          borderRadius: 3,
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          cursor: "pointer",
          fontFamily: "inherit",
        }}
      >
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0 }}>
          <path d="M4 5h16l-6 8v6l-4-2v-4L4 5z" stroke={active > 0 ? "#D7262B" : C.muted} strokeWidth="2" strokeLinejoin="round"/>
        </svg>
        Filter
        {active > 0 && (
          <span style={{ background: "#D7262B", color: "#fff", fontSize: 12, fontWeight: 800, padding: "1px 5px", borderRadius: 8, lineHeight: 1.2 }}>{active}</span>
        )}
      </button>

      {chips.map((c, i) => (
        <span key={i} style={{ ...chipBase, ...(c.color ? { color: c.color, borderColor: c.color + "55" } : null) }}>
          {c.label}
          <button onClick={c.onClear} title="Remove this filter" style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", fontSize: 13, padding: 0, lineHeight: 1, opacity: 0.7 }}>×</button>
        </span>
      ))}
      {chips.length > 1 && (
        <button onClick={clearFilters} style={{ ...chipBase, color: C.muted, background: "transparent", borderStyle: "dashed", cursor: "pointer" }}>Clear all</button>
      )}

      {open && (
        <div
          ref={ref}
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            left: 0,
            background: C.modalBg || C.card,
            border: `1px solid ${C.border}`,
            borderRadius: 6,
            padding: 12,
            width: 300,
            boxShadow: "0 8px 24px rgba(0,0,0,0.35)",
            zIndex: 50,
          }}
        >
          <FilterSection C={C} title="Type">
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              {TYPE_OPTIONS.map((t) => (
                <FilterPill key={t.value} active={filters.type.includes(t.value)} color={TYPE_COLOR[t.value]} onClick={() => toggleFilter("type", t.value)} C={C}>{t.label}</FilterPill>
              ))}
            </div>
          </FilterSection>

          <FilterSection C={C} title="Audience">
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              <FilterPill active={filters.audience.includes("a")}    color="#D7262B" onClick={() => toggleFilter("audience", "a")}    C={C}>{AUDIENCE_FULL_LABEL.a}</FilterPill>
              <FilterPill active={filters.audience.includes("b")}    color="#2F8F4E" onClick={() => toggleFilter("audience", "b")}    C={C}>{AUDIENCE_FULL_LABEL.b}</FilterPill>
              <FilterPill active={filters.audience.includes("both")} color="#E2F74B" onClick={() => toggleFilter("audience", "both")} C={C}>{AUDIENCE_FULL_LABEL.both}</FilterPill>
            </div>
          </FilterSection>

          <FilterSection C={C} title="Platform">
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              {PLATFORM_OPTIONS.map((pl) => (
                <FilterPill key={pl} active={filters.platform.includes(pl)} color="#2F8F4E" onClick={() => toggleFilter("platform", pl)} C={C}>{pl}</FilterPill>
              ))}
            </div>
          </FilterSection>

          <FilterSection C={C} title="Other">
            <FilterPill active={filters.paid} color="#E2F74B" onClick={() => toggleFilter("paid")} C={C}>Paid only</FilterPill>
          </FilterSection>

          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4, paddingTop: 10, borderTop: `1px solid ${C.border}` }}>
            <button
              onClick={clearFilters}
              disabled={active === 0}
              style={{ background: "none", border: "none", color: active === 0 ? C.muted : "#D7262B", cursor: active === 0 ? "default" : "pointer", fontSize: 13, fontWeight: 600, padding: 0, opacity: active === 0 ? 0.5 : 1 }}
            >
              Clear all
            </button>
            <button
              onClick={() => setOpen(false)}
              style={{ padding: "4px 12px", background: "#D7262B", color: "#fff", border: "none", borderRadius: 3, cursor: "pointer", fontSize: 13, fontWeight: 700 }}
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function FilterSection({ C, title, children }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 6 }}>
        {title}
      </div>
      {children}
    </div>
  );
}

function FilterPill({ active, color, onClick, C, children, title }) {
  return (
    <button onClick={onClick} title={title} style={{
      padding: "4px 11px",
      border: `1px solid ${active ? color : C.borderLight}`,
      borderRadius: 14,
      background: active ? color : "transparent",
      fontSize: 13,
      color: active ? "#fff" : C.muted,
      cursor: "pointer",
      fontFamily: "inherit",
    }}>{children}</button>
  );
}

function TagToggle({ active, color, onClick, C, children }) {
  return (
    <span onClick={onClick} style={{
      padding: "5px 11px",
      border: `1px solid ${active ? color : C.borderLight}`,
      borderRadius: 14,
      background: active ? color : "transparent",
      fontSize: 13,
      color: active ? "#fff" : C.muted,
      cursor: "pointer",
      userSelect: "none",
    }}>{children}</span>
  );
}

function CollabPanel({ C, livePiece, attachments, comments, reactions, onUpload, onDeleteAttachment, onAddComment, onDeleteComment, onReact, onRequestReview, onClearReview, onPreview }) {
  const fileRef = useRef(null);
  const [newComment, setNewComment] = useState("");
  const [reviewPickerOpen, setReviewPickerOpen] = useState(false);
  const me = currentUser();
  const reviewFrom = livePiece?.review_requested_from;
  const reviewBy   = livePiece?.review_requested_by;
  const reviewAt   = livePiece?.review_requested_at;
  const reviewLabel = reviewFrom === "both" ? "Dylan + Hendra" : reviewFrom ? reviewFrom.charAt(0).toUpperCase() + reviewFrom.slice(1) : "";
  const myReaction = reactions.find((r) => r.author === me)?.reaction || null;
  const upCount   = reactions.filter((r) => r.reaction === "up").length;
  const downCount = reactions.filter((r) => r.reaction === "down").length;

  const handleFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) onUpload(file);
  };
  const submitComment = () => {
    if (!newComment.trim()) return;
    onAddComment(newComment);
    setNewComment("");
  };

  return (
    <div style={{ marginTop: 18, paddingTop: 16, borderTop: `1px dashed ${C.border}`, display: "flex", flexDirection: "column", gap: 16 }}>
      {}
      {reviewFrom && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", background: "rgba(245,158,11,0.10)", border: "1px solid rgba(245,158,11,0.35)", borderRadius: 6 }}>
          <span style={{ fontSize: 16 }}>👁</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: "#F59E0B", letterSpacing: "0.02em" }}>Waiting on {reviewLabel}</div>
            <div style={{ fontSize: 13, color: C.muted, marginTop: 2 }}>
              Requested{reviewBy ? ` by ${reviewBy}` : ""}{reviewAt ? ` · ${new Date(reviewAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""}
            </div>
          </div>
          {onClearReview && (
            <button onClick={onClearReview} title="Clear review request"
              style={{ background: "transparent", border: "1px solid rgba(245,158,11,0.35)", color: "#F59E0B", borderRadius: 4, padding: "5px 10px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
              CLEAR
            </button>
          )}
        </div>
      )}

      {}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <ModalSubLabel C={C}>Team review</ModalSubLabel>
        <button onClick={() => onReact("up")}
          style={{ padding: "5px 12px", border: `1px solid ${myReaction === "up" ? "#34d399" : C.borderLight}`, background: myReaction === "up" ? "rgba(52,211,153,0.18)" : "transparent", color: myReaction === "up" ? "#34d399" : C.muted, borderRadius: 999, fontSize: 13.5, fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}>
          👍 <span>{upCount}</span>
        </button>
        <button onClick={() => onReact("down")}
          style={{ padding: "5px 12px", border: `1px solid ${myReaction === "down" ? "#D7262B" : C.borderLight}`, background: myReaction === "down" ? "rgba(226,247,75,0.18)" : "transparent", color: myReaction === "down" ? "#D7262B" : C.muted, borderRadius: 999, fontSize: 13.5, fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}>
          👎 <span>{downCount}</span>
        </button>
        {onRequestReview && (
          <div style={{ position: "relative" }}>
            <button onClick={() => setReviewPickerOpen((o) => !o)}
              style={{ padding: "5px 12px", border: `1px solid ${reviewPickerOpen ? "#D7262B" : C.borderLight}`, background: reviewPickerOpen ? "rgba(226,247,75,0.12)" : "transparent", color: reviewPickerOpen ? "#D7262B" : C.text, borderRadius: 999, fontSize: 13.5, fontWeight: 600, cursor: "pointer" }}>
              👁 Request review
            </button>
            {reviewPickerOpen && (
              <div style={{ position: "absolute", top: "calc(100% + 4px)", left: 0, background: C.modalBg || C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 6, display: "flex", flexDirection: "column", gap: 2, minWidth: 140, zIndex: 1200, boxShadow: "0 6px 24px rgba(0,0,0,0.4)" }}>
                {["dylan", "hendra", "both"].map((t) => (
                  <button key={t}
                    onClick={() => { setReviewPickerOpen(false); onRequestReview(t); }}
                    style={{ background: "transparent", border: "none", color: C.text, textAlign: "left", padding: "7px 10px", borderRadius: 4, fontSize: 13.5, cursor: "pointer" }}
                    onMouseEnter={(e) => e.currentTarget.style.background = C.cardHover || "rgba(255,255,255,0.04)"}
                    onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}>
                    {t === "both" ? "Both" : t.charAt(0).toUpperCase() + t.slice(1)}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <span style={{ marginLeft: "auto", fontSize: 12, color: C.muted, fontFamily: "JetBrains Mono, monospace" }}>posting as <strong style={{ color: C.text }}>{me}</strong></span>
      </div>

      {}
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <ModalSubLabel C={C}>Attachments</ModalSubLabel>
          <input ref={fileRef} type="file" onChange={handleFile} style={{ display: "none" }} />
          <button onClick={() => fileRef.current?.click()}
            style={{ background: "transparent", border: `1px solid ${C.borderLight}`, color: C.muted, borderRadius: 4, padding: "4px 10px", fontSize: 12, cursor: "pointer", fontWeight: 600 }}>+ Upload file</button>
        </div>
        {attachments.length === 0 ? (
          <div style={{ fontSize: 13, color: C.muted, fontStyle: "italic", padding: "6px 0" }}>
            No files attached.<MoreInfo inline style={{ marginLeft: 4 }}>Upload finished cuts, exported carousels, or static creative for review.</MoreInfo>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {attachments.map((a) => <AttachmentRow key={a.id} a={a} C={C} onPreview={() => onPreview?.(a)} onDelete={() => onDeleteAttachment(a)} />)}
          </div>
        )}
      </div>

      {}
      <div>
        <ModalSubLabel C={C} style={{ marginBottom: 8 }}>Comments</ModalSubLabel>
        {comments.length === 0 ? (
          <div style={{ fontSize: 13, color: C.muted, fontStyle: "italic", padding: "4px 0 8px" }}>No comments yet.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 10 }}>
            {comments.map((c) => <CommentRow key={c.id} c={c} C={C} canDelete={c.author === me} onDelete={() => onDeleteComment(c.id)} />)}
          </div>
        )}
        <div style={{ display: "flex", gap: 6 }}>
          <input
            value={newComment}
            onChange={(e) => setNewComment(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submitComment(); } }}
            placeholder="Add a comment…"
            style={{ ...inputStyle(C), flex: 1 }}
          />
          <button onClick={submitComment} disabled={!newComment.trim()}
            style={{ background: "#D7262B", color: "#fff", border: "none", borderRadius: 4, padding: "0 14px", fontSize: 13, fontWeight: 700, cursor: newComment.trim() ? "pointer" : "default", opacity: newComment.trim() ? 1 : 0.5 }}>
            POST
          </button>
        </div>
      </div>

    </div>
  );
}

function AttachmentRow({ a, C, onPreview, onDelete }) {
  const isImg   = (a.content_type || "").startsWith("image/");
  const isVid   = (a.content_type || "").startsWith("video/");
  const isPdf   = (a.content_type || "").includes("pdf");
  const canPreview = isImg || isVid || isPdf;
  const sizeKB = a.size_bytes ? (a.size_bytes / 1024).toFixed(0) : null;
  const sizeMB = a.size_bytes ? (a.size_bytes / 1048576).toFixed(1) : null;
  const size = a.size_bytes >= 1048576 ? `${sizeMB} MB` : sizeKB ? `${sizeKB} KB` : "";
  const handle = canPreview ? onPreview : undefined;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 10px", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 4 }}>
      {isImg
        ? <img src={a.file_url} alt="" onClick={handle} title={canPreview ? "Click to preview" : ""} style={{ width: 34, height: 34, objectFit: "cover", borderRadius: 3, flexShrink: 0, cursor: canPreview ? "zoom-in" : "default" }} />
        : <div onClick={handle} title={canPreview ? "Click to preview" : ""} style={{ width: 34, height: 34, background: "#0F2840", borderRadius: 3, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, color: "#E2F74B", flexShrink: 0, cursor: canPreview ? "zoom-in" : "default" }}>{isVid ? "▶" : ((a.content_type || "").split("/").pop() || "FILE").slice(0, 4).toUpperCase()}</div>}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div onClick={handle} title={canPreview ? "Click to preview" : ""} style={{ fontSize: 13.5, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", cursor: canPreview ? "pointer" : "default" }}>{a.filename}</div>
        <div style={{ fontSize: 12, color: C.muted, fontFamily: "JetBrains Mono, monospace", marginTop: 1 }}>
          {a.uploaded_by || "anon"} {size && `· ${size}`}
        </div>
      </div>
      <a href={a.file_url} download={a.filename} target="_blank" rel="noreferrer"
        style={{ fontSize: 12, fontWeight: 700, color: C.muted, textDecoration: "none", border: `1px solid ${C.borderLight}`, borderRadius: 3, padding: "3px 8px", flexShrink: 0 }}>
        DOWNLOAD
      </a>
      <button onClick={onDelete} title="Delete attachment"
        style={{ background: "transparent", border: `1px solid ${C.borderLight}`, color: C.muted, borderRadius: 3, padding: "3px 7px", fontSize: 13, cursor: "pointer", lineHeight: 1, flexShrink: 0 }}>×</button>
    </div>
  );
}

function PreviewOverlay({ attachment, onClose }) {
  if (!attachment) return null;
  const isImg = (attachment.content_type || "").startsWith("image/");
  const isVid = (attachment.content_type || "").startsWith("video/");
  const isPdf = (attachment.content_type || "").includes("pdf");
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.92)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 2000, padding: 32, flexDirection: "column", gap: 12 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ maxWidth: "94vw", maxHeight: "84vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
        {isImg && <img src={attachment.file_url} alt={attachment.filename} style={{ maxWidth: "94vw", maxHeight: "84vh", objectFit: "contain", borderRadius: 4, boxShadow: "0 16px 48px rgba(0,0,0,0.6)" }} />}
        {isVid && <video src={attachment.file_url} controls autoPlay style={{ maxWidth: "94vw", maxHeight: "84vh", borderRadius: 4, background: "#000", boxShadow: "0 16px 48px rgba(0,0,0,0.6)" }} />}
        {isPdf && <iframe src={attachment.file_url} title={attachment.filename} style={{ width: "min(1000px, 94vw)", height: "84vh", border: "none", borderRadius: 4, background: "#fff", boxShadow: "0 16px 48px rgba(0,0,0,0.6)" }} />}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 14, color: "#FFFFFF" }}>
        <span style={{ fontSize: 13.5, fontFamily: "Inter, sans-serif" }}>{attachment.filename}</span>
        <a href={attachment.file_url} download={attachment.filename} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
          style={{ fontSize: 12, fontWeight: 700, color: "#FFFFFF", textDecoration: "none", border: "1px solid rgba(255,255,255,0.3)", borderRadius: 3, padding: "5px 12px" }}>
          DOWNLOAD
        </a>
        <button onClick={onClose}
          style={{ background: "transparent", border: "1px solid rgba(255,255,255,0.3)", color: "#FFFFFF", borderRadius: 3, padding: "5px 12px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
          CLOSE
        </button>
      </div>
    </div>
  );
}

function CommentRow({ c, C, canDelete, onDelete }) {
  const when = new Date(c.created_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <div style={{ padding: "8px 10px", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 4 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 3 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: C.text }}>{c.author || "anon"}</span>
        <span style={{ fontSize: 12, color: C.muted, fontFamily: "JetBrains Mono, monospace" }}>{when}</span>
        {canDelete && (
          <button onClick={onDelete} title="Delete your comment"
            style={{ marginLeft: "auto", background: "transparent", border: "none", color: C.muted, cursor: "pointer", fontSize: 13, padding: 0 }}>×</button>
        )}
      </div>
      <div style={{ fontSize: 14.5, color: C.text, whiteSpace: "pre-wrap", lineHeight: 1.45 }}>{c.body}</div>
    </div>
  );
}

function ModalSubLabel({ C, children, style }) {
  return (
    <span style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, color: C.muted, ...(style || {}) }}>{children}</span>
  );
}
