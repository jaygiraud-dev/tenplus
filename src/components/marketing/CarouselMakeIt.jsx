import { useEffect, useRef, useState } from "react";
import { DISPLAY } from "../ui";
import { FS, R, btnH, Button } from "./cardSizes";
import { slidesOf, photoState, readyToDraw, lastSlideOf, slideChecks, drawAsked } from "../../lib/carouselLook";
import { slideSets } from "../../lib/contentView";
import { saveSlidePhoto, saveLastSlide, askDraw, uploadSlidePhoto } from "../../lib/contentData";
import { authFetch } from "../../lib/authFetch";

const when = (iso) => { const d = new Date(iso || ""); return Number.isFinite(d.getTime()) ? d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : ""; };
const who = (p) => (p === "hendra" ? "Hendra" : p === "dylan" ? "Dylan" : p || "");

export default function CarouselMakeIt({ C, card, phone, supabase, decide, busy, me, setError, cover }) {
  const slides = slidesOf(card);
  const lastSlide = lastSlideOf(card);
  const ready = readyToDraw(card);
  const set = slideSets(card)[0] || null;
  const asked = drawAsked(card);
  const [sheet, setSheet] = useState(null);
  const by = me || "dylan";
  const h3 = { fontFamily: DISPLAY, fontSize: FS.card, fontWeight: 600, color: C.text, margin: 0 };
  const meta = { fontSize: FS.meta, color: C.text2, margin: 0, lineHeight: 1.45 };
  const box = { background: C.inset, border: "1px solid " + C.border, borderRadius: R.box, padding: phone ? 12 : 16, display: "grid", gap: 8 };
  const tw = phone ? 72 : 66, th = phone ? 96 : 88;
  const frame = { flex: `0 0 ${tw}px`, width: tw, height: th, borderRadius: R.control, boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", fontSize: FS.meta, fontWeight: 700, padding: 6 };
  const inCount = slides.filter((s) => photoState(s, { lastSlide }) === "in").length;
  const needCount = ready.needed.length;

  const take = async (s, photo, label) => {
    if (s.photo && !window.confirm(`Replace the photo on slide ${s.n}?`)) return false;
    return decide(label, () => saveSlidePhoto(supabase, card.id, s.index, photo, card));
  };
  const removePhoto = (s) => { if (window.confirm(`Take the photo off slide ${s.n}?`)) decide("Photo taken off", () => saveSlidePhoto(supabase, card.id, s.index, null, card)); };
  const pickLast = (mode) => { if (mode !== lastSlide) decide(mode === "photo" ? "Last slide: on a photo" : "Last slide: plain Ink", () => saveLastSlide(supabase, card.id, mode, card)); };
  const draw = () => decide(set ? "Asked Claude to draw them again" : "Asked Claude to draw the slides", () => askDraw(supabase, card.id, by, !!set, card));

  const lastPick = (
    <div role="radiogroup" aria-label="The last slide" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      {[["ink", "Plain Ink"], ["photo", "On a photo of you"]].map(([k, label]) => {
        const on = lastSlide === k;
        return (
          <button key={k} type="button" role="radio" aria-checked={on} disabled={busy} onClick={() => pickLast(k)}
            style={{ font: "inherit", fontSize: FS.body, fontWeight: 700, minHeight: btnH(phone), padding: "0 12px", borderRadius: R.control, cursor: "pointer", border: "1px solid " + (on ? C.text : C.border), background: on ? C.text : C.card, color: on ? C.bg : C.text }}>
            {on ? "● " : "○ "}{label}
          </button>
        );
      })}
    </div>
  );

  const row = (s) => {
    const st = photoState(s, { lastSlide });
    const img = st === "in"
      ? <img src={s.photo.path} alt={`Photo for slide ${s.n}`} style={{ ...frame, padding: 0, objectFit: "cover", border: "1px solid " + C.border, display: "block" }} />
      : st === "ink" ? <div aria-hidden="true" style={{ ...frame, background: "#0B1F30", color: "#FFFFFF" }}>Ink</div>
      : st === "plain" && ready.plain.includes(s.n) ? <div aria-hidden="true" style={{ ...frame, background: "#0B1F30", color: "#FFFFFF" }}>Plain</div>
      : <div aria-hidden="true" style={{ ...frame, border: "2px dashed " + C.border, color: C.amber }}>No photo yet</div>;
    const plainOk = st === "plain" && ready.plain.includes(s.n);
    return (
      <li key={s.index} data-photo={s.index} data-photo-state={st} style={{ listStyle: "none", display: "flex", gap: 12, padding: "12px 0", borderTop: "1px solid " + C.border, alignItems: "flex-start" }}>
        {img}
        <div style={{ display: "grid", gap: 6, minWidth: 0, flex: "1 1 auto" }}>
          <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
            <span style={{ fontSize: FS.meta, fontWeight: 800, color: C.acc || C.violet }}>{s.n}</span>
            <span style={{ fontSize: FS.row, fontWeight: 800, color: C.text }}>{s.job}</span>
          </div>
          <div style={{ fontSize: FS.body, color: C.text, lineHeight: 1.4 }}>
            <span style={{ fontWeight: 700, color: C.text2 }}>Photo plan · </span>
            {s.note || (s.idea ? <>{s.idea} <span style={{ fontSize: FS.meta, fontWeight: 700, color: C.text2 }}>· Claude's idea</span></>
              : s.kind === "last" ? "Plain Ink, or a photo of you" : plainOk ? "A plain slide for the number" : <span style={{ color: C.amber, fontWeight: 600 }}>None yet. Add one on Plan the slides, under the slide's words.</span>)}
          </div>
          {!s.title && <div style={{ fontSize: FS.meta, fontWeight: 700, color: C.amber }}>No words on this slide yet (Plan the slides)</div>}
          {s.kind === "last" && lastPick}
          {st === "in" ? (
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <Button C={C} disabled={busy} onClick={() => setSheet(s.index)}>Change</Button>
              <button type="button" disabled={busy} onClick={() => removePhoto(s)} style={{ font: "inherit", fontSize: FS.meta, fontWeight: 700, color: C.text2, background: "none", border: "none", minHeight: btnH(phone), cursor: "pointer", textDecoration: "underline" }}>Take it off</button>
              <span style={{ fontSize: FS.meta, fontWeight: 700, color: C.tealText }}>✓ Photo in{s.photo.by ? ` · ${who(s.photo.by)}` : ""}{s.photo.at ? `, ${when(s.photo.at)}` : ""}</span>
            </div>
          ) : st === "ink" ? null : plainOk ? (
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <span style={meta}>Just a number: no photo needed (one plain slide at most).</span>
              <Button C={C} disabled={busy} onClick={() => setSheet(s.index)}>+ Add a photo instead</Button>
            </div>
          ) : (
            <div><Button C={C} kind="primary" disabled={busy} onClick={() => setSheet(s.index)}>+ Add photo</Button></div>
          )}
        </div>
      </li>
    );
  };

  const photosSec = (
    <section id="cc-photos" style={{ display: "grid", gap: 6, minWidth: 0 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
        <h3 style={h3}>The photos</h3>
        <span data-testid="photo-count" style={{ fontSize: FS.meta, fontWeight: 700, color: needCount ? C.amber : C.tealText }}>{needCount ? `${inCount} in · ${needCount} to go` : "All in"}</span>
      </div>
      <p style={{ ...meta, fontSize: FS.body }}>One photo per slide, from the plan you made on Plan the slides. Your words go on them when Claude draws the slides.</p>
      {slides.length ? <ol style={{ margin: 0, padding: 0 }}>{slides.map(row)}</ol>
        : <p style={{ ...meta, fontSize: FS.body }}>The slides come from your main reference first, on Plan the slides.</p>}
    </section>
  );

  const marks = (sl, i) => {
    const s = slides.find((x) => x.n === (sl.n ?? i + 1));
    const m = s ? slideChecks(s, { lastSlide }).filter((c) => c.state === "warn") : [];
    return m.length ? { ok: false, why: m[0].why } : { ok: true };
  };
  const drawn = set ? (
    <div style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
        <h3 style={h3}>The slides, drawn</h3>
        <span style={meta}>{set.round}{set.at ? ` · ${when(set.at)}` : ""}</span>
      </div>
      <div style={{ display: "flex", gap: 10, overflowX: phone ? "auto" : "visible", flexWrap: phone ? "nowrap" : "wrap", paddingBottom: 4 }}>
        {set.slides.map((sl, i) => {
          const m = marks(sl, i);
          return (
            <figure key={sl.id || i} data-drawn={sl.n ?? i + 1} style={{ margin: 0, flex: "0 0 auto", width: phone ? 120 : 132, display: "grid", gap: 6 }}>
              {sl.src ? <img src={sl.src} alt={`Slide ${sl.n ?? i + 1} as drawn`} style={{ width: "100%", aspectRatio: "3 / 4", objectFit: "cover", borderRadius: R.control, border: "1px solid " + C.border, display: "block" }} />
                : <div style={{ aspectRatio: "3 / 4", borderRadius: R.control, background: C.inset, border: "1px dashed " + C.border }} />}
              <figcaption style={{ fontSize: FS.meta, fontWeight: 700, color: m.ok ? C.tealText : C.amber, lineHeight: 1.35 }}>{m.ok ? `✓ Slide ${sl.n ?? i + 1}` : `! ${m.why}`}</figcaption>
            </figure>
          );
        })}
      </div>
    </div>
  ) : null;

  const drawBox = (
    <section id="cc-draw" style={box}>
      {asked && !set ? (
        <>
          <h3 style={h3}>With Claude</h3>
          <p style={{ ...meta, fontSize: FS.body }}>Claude is putting your words on the photos in the house look (asked {when(card.plan.build.at)}). They show up here and on Approve.</p>
        </>
      ) : (
        <>
          <Button C={C} kind={ready.ready && !set ? "primary" : undefined} disabled={busy || !ready.ready} onClick={draw} style={{ justifySelf: "start" }}>{set ? "Draw them again" : "Draw the slides"}</Button>
          <p style={meta}>{!ready.ready
            ? (ready.words.length ? `Slide ${ready.words.join(", ")} still needs words (Plan the slides). ` : "") + (needCount ? `Opens when every slide has its photo (${needCount} to go).` : "")
            : set ? "After you change a photo, your words or the last slide. Your photos and words stay as they are."
            : "Claude puts your words on each photo in the house look and keeps them off faces."}</p>
        </>
      )}
    </section>
  );

  const body = phone ? (
    <div style={{ display: "grid", gap: 18 }}>{photosSec}{drawn}{drawBox}{cover}</div>
  ) : (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
      <div style={{ flex: "1 1 520px", minWidth: 0, display: "grid", gap: 18 }}>{photosSec}</div>
      <aside aria-label="The slides, drawn" style={{ flex: "1 1 420px", minWidth: 0, display: "grid", gap: 16 }}>{drawn}{drawBox}{cover}</aside>
    </div>
  );

  const sheetSlide = sheet == null ? null : slides.find((s) => s.index === sheet) || null;
  return (
    <>
      {body}
      {sheetSlide && (
        <AddPhotoSheet C={C} phone={phone} slide={sheetSlide} cardId={card.id} supabase={supabase} by={by}
          onClose={() => setSheet(null)} setError={setError}
          onPicked={async (photo, label) => { if (await take(sheetSlide, photo, label)) setSheet(null); }} />
      )}
    </>
  );
}

function AddPhotoSheet({ C, phone, slide, cardId, supabase, by, onClose, onPicked, setError }) {
  const [state, setState] = useState("");
  const [lib, setLib] = useState(null);
  const [q, setQ] = useState("");
  const fileRef = useRef(null);
  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const r = await authFetch("/.netlify/functions/content-footage", { method: "POST", body: JSON.stringify({ action: "photos" }) });
        const j = await r.json().catch(() => ({}));
        if (!off) setLib(r.ok ? { photos: j.photos || [], folder: j.folder || null } : { error: j.error || "Couldn't open the Library" });
      } catch (e) { if (!off) setLib({ error: String(e.message || e) }); }
    })();
    return () => { off = true; };
  }, []);
  useEffect(() => { const k = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  const fromPhone = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setState("uploading");
    try {
      const up = await uploadSlidePhoto(supabase, cardId, slide.index, file);
      if (up.library !== true) setError(`The photo is on slide ${slide.n}, but it didn't go into the Library: ${up.library}`);
      await onPicked({ path: up.url, name: up.name, by }, `Photo added to slide ${slide.n}`);
    } catch (err) { setError(String(err.message || err)); }
    setState("");
  };
  const fromLibrary = async (p) => {
    setState("fetching");
    try {
      const r = await authFetch("/.netlify/functions/content-footage", { method: "POST", body: JSON.stringify({ action: "slide_photo", clip_id: p.clip_id, card_id: cardId, index: slide.index }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.url) throw new Error(j.error || "Couldn't use that photo");
      await onPicked({ path: j.url, clip_id: p.clip_id, name: p.name || null, by }, `Photo added to slide ${slide.n}`);
    } catch (err) { setError(String(err.message || err)); }
    setState("");
  };
  const words = (p) => [p.name, p.title, ...(Array.isArray(p.tags) ? p.tags : typeof p.tags === "string" ? [p.tags] : [])].join(" ").toLowerCase();
  const shown = lib?.photos ? lib.photos.filter((p) => !q.trim() || q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => words(p).includes(w))) : [];
  const meta = { fontSize: FS.meta, color: C.text2, margin: 0, lineHeight: 1.45 };
  return (
    <div role="dialog" aria-modal="true" aria-label={`Add a photo to slide ${slide.n}`} data-testid="add-photo"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 70, background: "rgba(17,17,24,0.45)", display: "flex", alignItems: phone ? "flex-end" : "center", justifyContent: "center" }}>
      <div style={{ width: phone ? "100%" : 520, maxHeight: phone ? "92vh" : "86vh", overflowY: "auto", background: C.bg, borderRadius: phone ? "16px 16px 0 0" : R.card, boxShadow: C.shadow, padding: phone ? "6px 14px calc(20px + env(safe-area-inset-bottom))" : 20, display: "grid", gap: 14, boxSizing: "border-box" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <h2 style={{ margin: 0, fontFamily: DISPLAY, fontSize: FS.card, fontWeight: 600, color: C.text }}>Slide {slide.n} · {slide.job}</h2>
          <button type="button" onClick={onClose} style={{ font: "inherit", fontSize: FS.body, fontWeight: 800, color: C.text, background: "none", border: "none", minHeight: 44, minWidth: 44, cursor: "pointer" }}>Done</button>
        </div>
        <div style={{ background: C.inset, borderRadius: R.box, padding: 12, fontSize: FS.body, color: C.text, lineHeight: 1.4 }}>
          <span style={{ fontWeight: 700, color: C.text2 }}>Photo plan · </span>{slide.note || (slide.idea ? `${slide.idea} (Claude's idea)` : "None written. Any photo that fits the slide.")}
        </div>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={fromPhone} data-testid="photo-file" />
        <Button C={C} kind="primary" disabled={!!state} onClick={() => fileRef.current && fileRef.current.click()} style={{ width: "100%" }}>
          {state === "uploading" ? "Adding your photo…" : phone ? "Take a photo or pick from your phone" : "Upload a photo"}
        </Button>
        <p style={{ ...meta, marginTop: -6 }}>It goes on this slide and into Content › Library, so you can use it again.</p>
        <div style={{ display: "grid", gap: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: FS.row, fontWeight: 800, color: C.text }}>Or pick one already in the Library</h3>
            <span style={meta}>Newest first</span>
          </div>
          <label style={{ display: "grid", gap: 4, fontSize: FS.meta, fontWeight: 700, color: C.text2 }}>
            Search the Library
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="kit, counter, cans…"
              style={{ font: "inherit", fontSize: phone ? FS.field : FS.body, minHeight: 44, padding: "0 12px", borderRadius: R.control, border: "1px solid " + C.border, background: C.card, color: C.text }} />
          </label>
          {lib == null ? <p style={meta}>Opening the Library…</p>
            : lib.error ? <p style={{ ...meta, color: C.amber }}>{lib.error}</p>
            : !lib.photos.length ? <p style={meta}>No photos in the Library yet. Photos you send with ↑ B-roll or add to the Drive B-roll folder show up here.</p>
            : !shown.length ? <p style={meta}>Nothing matches “{q}”.</p>
            : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
                {shown.slice(0, 60).map((p) => (
                  <button key={p.clip_id} type="button" disabled={!!state} onClick={() => fromLibrary(p)} aria-label={`Use ${p.name || "this photo"}`}
                    style={{ padding: 0, border: "1px solid " + C.border, borderRadius: R.control, overflow: "hidden", background: C.inset, aspectRatio: "3 / 4", cursor: "pointer" }}>
                    {p.thumb ? <img src={p.thumb} alt="" referrerPolicy="no-referrer" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                      : <span style={{ fontSize: FS.meta, color: C.text2, padding: 6, display: "block" }}>{p.name || "Photo"}</span>}
                  </button>
                ))}
              </div>
            )}
          {state === "fetching" && <p style={meta}>Getting the photo from the Library…</p>}
        </div>
      </div>
    </div>
  );
}
