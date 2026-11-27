import { useMemo, useState } from "react";
import { Card, Pill, Button, Tile, TileRow } from "../ui";
import MoreInfo from "../MoreInfo";
import { shootPlan, dayLabel } from "../../lib/contentView";
import { destinationsText } from "../../lib/contentCards";
import { tickShot, saveCoverShot, filmDone, cutIt, undo } from "../../lib/contentData";

const addDay = (day, n) => { const d = new Date(day + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysUntil = (day, today) => Math.round((Date.parse(day + "T12:00:00Z") - Date.parse(today + "T12:00:00Z")) / 86400000);
const whenText = (day, today) => {
  const n = daysUntil(day, today);
  return n < 0 ? `${-n}d late` : n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`;
};

export default function ContentShoot({ C, supabase, cards, today, onOpen, onPatched, notify, phone }) {
  const plan = useMemo(() => shootPlan(cards, today), [cards, today]);
  const [busy, setBusy] = useState(null);
  const body = { fontSize: phone ? 15 : 14.5, color: C.text, lineHeight: 1.5 };
  const lbl = { fontSize: 12.5, fontWeight: 800, color: C.text2, margin: "12px 0 6px" };
  const tap = phone ? { minHeight: 44 } : null;

  const tick = async (it, s) => {
    const done = !s.done;
    const ticks = { ...(it.card.plan?.shot_ticks || {}), [s.text]: done };
    onPatched(it.card.id, { plan: { ...(it.card.plan || {}), shot_ticks: ticks } });
    const r = await tickShot(supabase, it.card.id, s.text, done, it.card);
    if (r.error) { onPatched(it.card.id, { plan: it.card.plan }); notify("Could not save that tick"); }
  };
  const tickCover = async (it) => {
    const done = !it.cover.done;
    const before = it.card.plan;
    onPatched(it.card.id, { plan: { ...(before || {}), cover_shot: { ...(before?.cover_shot || {}), done } } });
    const r = await saveCoverShot(supabase, it.card.id, "done", done, it.card);
    if (r.error) { onPatched(it.card.id, { plan: before }); notify("Could not save that tick"); }
    else onPatched(it.card.id, r.patch);
  };
  const filmed = async (it) => {
    setBusy(it.card.id);
    const r = await filmDone(supabase, it.card.id, it.card);
    setBusy(null);
    if (r.error) { notify("Could not save"); return; }
    onPatched(it.card.id, r.patch);
    notify(`${it.card.title} · filmed, over to Claude`, { label: "Undo", run: async () => { onPatched(it.card.id, r.prev); await undo(supabase, it.card.id, r.prev); } });
  };

  const remove = async (it) => {
    setBusy(it.card.id);
    const r = await cutIt(supabase, it.card.id, "Removed from Shoot.", it.card);
    setBusy(null);
    if (r.error) { notify("Could not remove it"); return; }
    onPatched(it.card.id, r.patch);
    notify(`${it.card.title || "Idea"} · removed`, { label: "Undo", run: async () => { onPatched(it.card.id, r.prev); await undo(supabase, it.card.id, r.prev); } });
  };
  const removeBtn = (it, small) => (
    <button type="button" aria-label={`Remove ${it.card.title || "this idea"}`} disabled={busy === it.card.id} onClick={() => remove(it)}
      style={{ background: "none", border: "none", padding: small ? "0 4px" : "0 8px", font: "inherit", fontSize: small ? 13 : 14, fontWeight: 700, color: C.text2, cursor: "pointer", minHeight: phone ? 44 : undefined }}>
      ✕ Remove
    </button>
  );

  const writeItem = (it) => (
    <div key={it.card.id} style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 14, padding: phone ? 14 : 16 }}>
      <button onClick={() => onOpen(it.card)} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontSize: 16, fontWeight: 800, color: C.text, cursor: "pointer", textAlign: "left" }}>{it.card.title || "Untitled"} ›</button>
      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginTop: 6 }}>
        <Pill C={C} tone={it.late ? "rose" : daysUntil(it.day, today) <= 2 ? "amber" : null}>Posts {dayLabel(it.day)} · {whenText(it.day, today)}</Pill>
        <span style={{ fontSize: 12.5, color: C.text2 }}>{it.started ? "Started, not approved yet" : "Not started"}</span>
      </div>
      <div style={{ ...body, color: C.text2, marginTop: 8 }}>Open the post › Write. It leaves this list when you press ✓ Approve post.</div>
      <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
        <Button C={C} kind="primary" style={tap} onClick={() => onOpen(it.card)}>Write it</Button>
        {removeBtn(it)}
      </div>
    </div>
  );

  const item = (it) => {
    if (it.kind === "write") return writeItem(it);
    const left = it.shots.filter((s) => !s.done).length;
    return (
      <div key={it.card.id} style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 14, padding: phone ? 14 : 16 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
          <button onClick={() => onOpen(it.card)} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontSize: 16, fontWeight: 800, color: C.text, cursor: "pointer", textAlign: "left" }}>{it.card.title || "Untitled"} ›</button>
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginTop: 6 }}>
          <Pill C={C} tone={it.late ? "rose" : daysUntil(it.day, today) <= 2 ? "amber" : null}>Posts {dayLabel(it.day)} · {whenText(it.day, today)}</Pill>
          <span style={{ fontSize: 12.5, color: C.text2 }}>{destinationsText(it.card)}</span>
          {it.needsHendra && <Pill C={C}>Needs Hendra</Pill>}
        </div>

        {it.questions.length > 0 && (
          <div style={{ marginTop: 12, borderLeft: "3px solid " + C.amber, padding: "4px 0 4px 12px" }}>
            <div style={{ fontSize: 12.5, fontWeight: 800, color: C.amber, marginBottom: 4 }}>Answer first</div>
            {it.questions.map((q, i) => <div key={i} style={body}>{q}</div>)}
            <MoreInfo style={{ fontSize: 13, color: C.text2 }}>Tell Claude in a chat, or say it at the start of your clip or voice memo. Claude never fills these in for you.</MoreInfo>
          </div>
        )}

        {it.script.length > 0 && (
          <>
            <div style={lbl}>Say this</div>
            <div style={{ display: "grid", gap: 6 }}>
              {it.sayBeats
                ? it.sayBeats.map((b) => <div key={b.n} style={{ ...body, background: C.card, border: "1px solid " + C.border, borderRadius: 10, padding: "8px 12px" }}><span style={{ display: "block", fontSize: 12.5, fontWeight: 700, color: C.text2 }}>{b.n} · {b.beat}</span>{b.line}{b.broll && <span style={{ display: "block", fontSize: 13, color: C.text2, marginTop: 4 }}><b>B-roll:</b> {b.broll}</span>}</div>)
                : it.script.map((l, i) => <div key={i} style={{ ...body, background: C.card, border: "1px solid " + C.border, borderRadius: 10, padding: "8px 12px" }}>{l}</div>)}
            </div>
          </>
        )}

        {it.yours.length > 0 && (
          <>
            <div style={lbl}>You</div>
            <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>{it.yours.map((l, i) => <li key={i} style={body}>{l}</li>)}</ul>
          </>
        )}
        {it.hendra.length > 0 && (
          <>
            <div style={lbl}>Hendra{it.hendraOptional ? " (optional)" : ""}</div>
            <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>{it.hendra.map((l, i) => <li key={i} style={body}>{l}</li>)}</ul>
          </>
        )}

        {it.shots.length > 0 && (
          <>
            <div style={lbl}>Shots · {left ? `${left} to go` : "all done"}</div>
            <div style={{ display: "grid", gap: 4 }}>
              {it.shots.map((s) => (
                <label key={s.text} style={{ display: "flex", gap: 10, alignItems: "center", cursor: "pointer", minHeight: phone ? 44 : 32 }}>
                  <input type="checkbox" checked={s.done} onChange={() => tick(it, s)} style={{ width: 20, height: 20, accentColor: C.tealDot || C.tealText, flex: "none" }} />
                  <span style={{ ...body, color: s.done ? C.text2 : C.text, textDecoration: s.done ? "line-through" : "none" }}>{s.text}</span>
                </label>
              ))}
            </div>
          </>
        )}

        {it.kind === "photos" && (
          <>
            <div style={lbl}>Photos to take{it.slides.length ? ` · ${it.slides.length} slides` : ""}</div>
            {it.slides.some((sl) => sl.photo)
              ? <div style={{ display: "grid", gap: 6 }}>
                  {it.slides.map((sl) => (
                    <div key={sl.n} style={{ ...body, background: C.card, border: "1px solid " + C.border, borderRadius: 10, padding: "8px 12px" }}>
                      <span style={{ display: "block", fontSize: 12.5, fontWeight: 700, color: C.text2 }}>Slide {sl.n} · {sl.job}</span>
                      {sl.photo || <span style={{ color: C.text2 }}>No photo written for this slide yet</span>}
                      {sl.suggested && <span style={{ fontSize: 12, color: C.text2 }}> · Claude's idea, change it on the post</span>}
                      {sl.words && <span style={{ display: "block", fontSize: 13, color: C.text2, marginTop: 4 }}><b>Words:</b> {sl.words}</span>}
                    </div>
                  ))}
                </div>
              : <div style={{ ...body, color: C.text2 }}>The photo for each slide isn't written yet. Open the post › Plan the slides.</div>}
          </>
        )}

        {it.cover && (
          <>
            <div style={lbl}>Cover shot · {it.cover.done ? "taken" : "still to take"}</div>
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer", minHeight: phone ? 44 : 32 }}>
              <input type="checkbox" checked={it.cover.done} onChange={() => tickCover(it)} style={{ width: 20, height: 20, accentColor: C.tealDot || C.tealText, flex: "none", marginTop: 2 }} />
              <span style={{ ...body, color: it.cover.done ? C.text2 : C.text }}>
                {it.cover.title && <b>“{it.cover.title}”</b>}{it.cover.title && it.cover.shot ? " · " : ""}{it.cover.shot}
                <span style={{ display: "block", fontSize: 13, color: C.text2 }}>{it.cover.framing}. {it.cover.light}.</span>
              </span>
            </label>
          </>
        )}

        <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
          <Button C={C} kind="primary" style={tap} disabled={busy === it.card.id} onClick={() => filmed(it)}>{it.kind === "voice" ? "Recorded it ✓" : it.kind === "photos" ? "Photos taken ✓" : "Filmed it ✓"}</Button>
          <Button C={C} style={tap} onClick={() => onOpen(it.card)}>Open the post</Button>
          {removeBtn(it)}
        </div>
      </div>
    );
  };

  const group = (title, list) => (
    <Card C={C} title={`${title} · ${list.length}`}>
      <div style={{ display: "grid", gap: 12 }}>{list.map(item)}</div>
    </Card>
  );
  const short = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const span = (mon) => `${short(mon)} – ${short(addDay(mon, 6))}`;
  const KINDS = [["voice", "Voice-overs"], ["camera", "On camera"], ["photos", "Carousel photos"], ["write", "LinkedIn posts to write"]];
  const week = (key, title) => {
    const lists = KINDS.map(([k, label]) => [label, plan[k].filter((it) => it.week === key)]).filter(([, l]) => l.length);
    return (
      <section aria-label={title} style={{ display: "grid", gap: 12 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "baseline", marginTop: 6 }}>
          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: C.text }}>{title}</h3>
          <span style={{ fontSize: 13, color: C.text2 }}>{span(plan.weeks[key])}</span>
        </div>
        {lists.length ? lists.map(([label, l]) => <div key={label}>{group(label, l)}</div>)
          : <Card C={C}><div style={{ color: C.text2, fontSize: 14 }}>Nothing to film, photograph or write {key === "this" ? "this week" : "next week"}.</div></Card>}
      </section>
    );
  };

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <TileRow min={phone ? 140 : 175}>
        <Tile C={C} value={plan.thisWeek} label="To do this week" tone={plan.thisWeek ? "rose" : "teal"} loud={plan.thisWeek > 0} sub={`Film, photograph or write · ${span(plan.weeks.this)}`} />
        <Tile C={C} value={plan.nextWeek} label="To do next week" sub={span(plan.weeks.next)} />
        <Tile C={C} value={plan.questions} label="Questions first" tone={plan.questions ? "amber" : null} />
      </TileRow>
      {plan.collect.length > 0 && (
        <Card C={C} title="Get it all in one go · this week">
          <div style={{ fontSize: 13.5, color: C.text2, marginBottom: 10 }}>Everything to film or photograph this week, grouped by where you'll be. Tick them off on each post below.</div>
          <div style={{ display: "grid", gap: 14 }}>
            {plan.collect.map((g) => (
              <section key={g.place} aria-label={g.place}>
                <div style={{ fontSize: 14, fontWeight: 800, color: C.text, marginBottom: 6 }}>{g.place} · {g.list.length}</div>
                <div style={{ display: "grid", gap: 6 }}>
                  {g.list.map((x, i) => (
                    <div key={i} style={{ ...body, background: C.inset, border: "1px solid " + C.border, borderRadius: 10, padding: "8px 12px" }}>
                      {x.text}
                      <span style={{ display: "block", fontSize: 12.5, color: C.text2, marginTop: 2 }}>
                        <button onClick={() => onOpen(x.card)} style={{ background: "none", border: "none", padding: 0, font: "inherit", color: C.text2, cursor: "pointer", textDecoration: "underline" }}>{x.card.title}</button> · {x.what} · {dayLabel(x.day)}{x.hendra ? " · with Hendra" : ""}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </Card>
      )}
      {week("this", "This week")}
      {week("next", "Next week")}
      {plan.later.length > 0 && (
        <Card C={C} title={`Shot list not written yet · ${plan.later.length}`}>
          <div style={{ display: "grid", gap: 10 }}>
            {plan.later.map((it) => (
              <div key={it.card.id} style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
                <button onClick={() => onOpen(it.card)} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontSize: 15, fontWeight: 700, color: C.text, cursor: "pointer", textAlign: "left" }}>{it.card.title} ›</button>
                <span style={{ fontSize: 12.5, color: C.text2 }}>{dayLabel(it.day)} · {whenText(it.day, today)}</span>
                {removeBtn(it, true)}
                {it.questions.map((q, i) => <div key={i} style={{ width: "100%", fontSize: 14, color: C.amber }}>Answer first: {q}</div>)}
              </div>
            ))}
          </div>
          <MoreInfo style={{ fontSize: 13, color: C.text2, marginTop: 8 }}>Claude (or Gemini) writes these shot lists about two weeks ahead. Nothing to film until it lands here.</MoreInfo>
        </Card>
      )}
      {plan.filmed.length > 0 && (
        <Card C={C} title={`Filmed, with Claude · ${plan.filmed.length}`}>
          <div style={{ display: "grid", gap: 6 }}>
            {plan.filmed.map((it) => <button key={it.card.id} onClick={() => onOpen(it.card)} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontSize: 14.5, color: C.text2, cursor: "pointer", textAlign: "left" }}>✓ {it.card.title}</button>)}
          </div>
        </Card>
      )}
      <MoreInfo style={{ fontSize: 13, color: C.text2 }}>Every post going out this week or next (or late) that has no cut yet, read from its brief, reels and carousels alike. A carousel's photos are the "Photo for this slide" lines on its Plan the slides tab. Say the post's name at the start of each clip or voice memo so Claude can match the files. "Filmed it" hands the post to Claude to cut; Undo takes it back.</MoreInfo>
    </div>
  );
}
