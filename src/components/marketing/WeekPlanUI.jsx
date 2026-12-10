import { useState } from "react";
import { Card, Pill } from "../ui";
import { PILLARS, pillarInfo, pillarOf, guessPillar, readWeek, weekFit, weekStartOf, openingWeek, addDays, DAYS, DAY_LABEL, dateOfSlot, accountsText, dayKeyOf } from "../../lib/weekPlan";
import { shownDate, weekStatus } from "../../lib/contentView";
import { needsApproval, approvalOf } from "../../lib/contentIdeas";
import { typeTag } from "../../lib/contentTypes";

const short = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function PillarChip({ C, card, pillar }) {
  const key = pillar || pillarOf(card), p = pillarInfo(key);
  return p ? <Pill C={C} tone={p.tone}>{p.label}</Pill> : null;
}

export function PillarPicker({ C, card, onPick, phone, show = "both" }) {
  const key = pillarOf(card), guess = key ? "" : guessPillar(card), g = pillarInfo(guess);
  if (show === "guess" && !(!key && g)) return null;
  return (
    <span style={{ display: "inline-flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
      {show !== "select" && !key && g && (
        <button onClick={() => onPick(guess)} aria-label={`Set pillar to ${g.label}`}
          style={{ font: "inherit", fontSize: 12.5, fontWeight: 700, color: C.text2, background: "transparent", border: `1px dashed ${C.border}`, borderRadius: 999, padding: phone ? "7px 12px" : "2px 10px", cursor: "pointer", minHeight: phone ? 44 : undefined }}>
          Pillar? {g.label} ›
        </button>
      )}
      {show !== "guess" && <select aria-label="Pillar" value={key} onChange={(e) => onPick(e.target.value)}
        style={{ font: "inherit", fontSize: 12.5, fontWeight: 700, color: key ? C.text : C.text2, background: C.inset, border: `1px solid ${C.border}`, borderRadius: 999, padding: phone ? "7px 10px" : "2px 8px", cursor: "pointer", minHeight: phone ? 44 : undefined }}>
        <option value="">{key || !g ? "No pillar" : "Pillar…"}</option>
        {PILLARS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
      </select>}
    </span>
  );
}

const readFolded = () => { try { return localStorage.getItem("tenplus_week_strip_folded") === "1"; } catch { return false; } };

export function WeekStrip({ C, cards, cadenceRow, today, onOpen, phone, onMoveDay, alwaysOpen, startAt }) {
  const week = readWeek(cadenceRow);
  const thisWeek = weekStartOf(today);
  const opening = startAt || openingWeek(today);
  const [start, setStart] = useState(opening);
  const [foldedRaw, setFoldedRaw] = useState(readFolded);
  const folded = alwaysOpen ? false : foldedRaw;
  const setFolded = (v) => { setFoldedRaw(v); try { localStorage.setItem("tenplus_week_strip_folded", v ? "1" : "0"); } catch {  } };
  const live = (cards || []).filter((c) => !["no", "later"].includes(approvalOf(c)?.state));
  const fit = weekFit(live.filter((c) => !needsApproval(c)), start, week, shownDate);
  const ideaFit = weekFit(live.filter(needsApproval), start, week, shownDate);
  const onSun = (l) => dayKeyOf(l.date) === "sun";
  const looseOn = (date) => fit.loose.filter((l) => l.date === date);
  const looseIdeasOn = (date) => ideaFit.loose.filter((l) => l.date === date);
  const sunday = (kind) => fit.loose.filter((l) => l.kind === kind && onSun(l)).map((l) => l.card);
  const ideasLeft = ideaFit.loose.filter(onSun).map((l) => l.card);
  const nav = { font: "inherit", fontSize: 15, fontWeight: 800, height: 32, minWidth: 32, borderRadius: 10, border: `1px solid ${C.border}`, background: C.inset, color: C.text, cursor: "pointer" };
  const label = start === thisWeek ? "This week" : start === addDays(thisWeek, 7) ? "Next week" : start === addDays(thisWeek, -7) ? "Last week" : "Week";
  const range = `${short(start)} – ${short(addDays(start, 5))}`;
  const slotsOn = (d) => fit.slots.filter((s) => s.day === d);
  const weekCards = [...new Map([...fit.slots.flatMap((x) => x.cards), ...fit.loose.map((l) => l.card)].map((c) => [c.id, c])).values()];
  const postedCount = weekCards.filter((c) => weekStatus(c, today).state === "posted").length;
  const [overDay, setOverDay] = useState(null);
  const canDrag = !!onMoveDay && !phone;
  const drag = (c) => (canDrag ? { draggable: true, onDragStart: (e) => { e.dataTransfer.setData("text/plain", c.id); e.dataTransfer.effectAllowed = "move"; } } : {});
  const dropZone = (date) => (canDrag ? {
    onDragOver: (e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (overDay !== date) setOverDay(date); },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOverDay(null); },
    onDrop: (e) => { e.preventDefault(); setOverDay(null); const c = (cards || []).find((x) => x.id === e.dataTransfer.getData("text/plain")); if (c) onMoveDay(c, date); },
  } : {});
  const tag = (c) => {
    const t = typeTag(c), li = t.type === "linkedin";
    return (
      <span data-week-type={t.type} title={t.title}
        style={{ display: "inline-block", fontSize: 12, fontWeight: 800, lineHeight: "16px", padding: "0 6px", marginRight: 6, borderRadius: 6, verticalAlign: "1px",
          border: `1px solid ${li ? C.text : C.border}`, background: li ? C.text : "transparent", color: li ? C.card : C.text2 }}>
        {t.label}
      </span>
    );
  };
  const STATUS_TONE = { posted: C.tealText || C.teal, part: C.tealText || C.teal, scheduled: C.amber, late: C.rose, todo: C.text2 };
  const row = (c) => {
    const st = weekStatus(c, today), done = st.state === "posted";
    const tip = st.left.length ? `${st.label} · still to go: ${st.left.join(", ")}` : st.label;
    return (
      <button key={c.id} onClick={() => onOpen(c)} className="tv-lift" data-week-card={c.id} data-week-status={st.state} title={tip} {...drag(c)}
        style={{ display: "block", width: "100%", textAlign: "left", font: "inherit", fontSize: 13, fontWeight: 700, color: done ? C.text2 : C.text, background: done ? C.inset : C.card, border: `1px solid ${done ? (C.tealText || C.teal) : C.border}`, borderRadius: 8, padding: "5px 8px", cursor: canDrag ? "grab" : "pointer", minWidth: 0, maxWidth: "100%", overflow: "hidden" }}>
        <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tag(c)}{c.title || "Untitled"}</span>
        <span data-week-status-label style={{ display: "block", fontSize: 12, fontWeight: 800, marginTop: 2, color: STATUS_TONE[st.state], overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {done || st.state === "part" ? "✓ " : st.state === "late" ? "! " : "○ "}{st.label}{st.state === "part" ? ` · ${st.left.join(" · ")} to go` : ""}
        </span>
      </button>
    );
  };
  const ideaRow = (c) => (
    <button key={c.id} onClick={() => onOpen(c)} data-week-idea={c.id} title="An idea, waiting for your yes" {...drag(c)}
      style={{ display: "block", width: "100%", textAlign: "left", font: "inherit", fontSize: 13, fontWeight: 600, color: C.text2, background: "transparent", border: `1px dashed ${C.border}`, borderRadius: 8, padding: "5px 8px", cursor: "pointer", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
      {tag(c)}Idea · {c.title || "Untitled"}
    </button>
  );
  const line = (title, list) => list.length > 0 && (
    <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", fontSize: 12.5, color: C.text2 }}>
      <span style={{ fontWeight: 800 }}>{title}</span>
      {list.map((c) => <button key={c.id} onClick={() => onOpen(c)} data-week-chip={c.id} {...drag(c)} style={{ font: "inherit", fontSize: 12.5, fontWeight: 700, color: C.text, background: C.inset, border: `1px solid ${C.border}`, borderRadius: 999, padding: "1px 9px", cursor: "pointer", maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tag(c)}{c.title || "Untitled"}</button>)}
    </div>
  );
  return (
    <div data-week-strip style={{ marginBottom: 16 }}>
      <Card C={C} title={<h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: C.text, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {!alwaysOpen && <button onClick={() => setFolded(!folded)} aria-expanded={!folded} aria-label={folded ? "Open the week" : "Fold the week"} style={{ ...nav, height: 28, minWidth: 28, fontSize: 13 }}>{folded ? "▸" : "▾"}</button>}
          {label} <span style={{ fontWeight: 600, fontSize: 13, color: C.text2 }}>{range}</span>
        </h2>}
        right={<span style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <Pill C={C} tone={fit.filled === fit.total && fit.total ? "teal" : null}>{fit.filled} of {fit.total} planned posts</Pill>
          {weekCards.length > 0 && <Pill C={C} tone={postedCount === weekCards.length ? "teal" : null}><span data-week-posted>{postedCount} of {weekCards.length} posted</span></Pill>}
          {start !== opening && <button onClick={() => setStart(opening)} style={{ ...nav, fontSize: 13, padding: "0 10px" }}>{opening === thisWeek ? "This week" : opening === addDays(thisWeek, 7) ? "Next week" : "Back"}</button>}
          <button onClick={() => setStart(addDays(start, -7))} aria-label="Previous week" style={nav}>‹</button>
          <button onClick={() => setStart(addDays(start, 7))} aria-label="Next week" style={nav}>›</button>
        </span>}
        bodyStyle={folded ? { padding: 0 } : { paddingBottom: 14 }}>
        {!folded && (
          <div style={{ display: "grid", gap: 10 }}>
            <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fit, minmax(${phone ? 140 : 150}px, 1fr))`, gap: 8 }}>
              {DAYS.filter((d) => d !== "sun").map((d) => {
                const here = slotsOn(d), date = dateOfSlot(start, d), isToday = date === today;
                return (
                  <section key={d} aria-label={DAY_LABEL[d]} data-week-day={d} data-date={date} {...dropZone(date)}
                    style={{ background: overDay === date ? (C.accTint || C.card) : C.inset, border: `1px ${overDay === date ? "dashed" : "solid"} ${overDay === date || isToday ? (C.accSolid || C.violet) : C.border}`, boxShadow: isToday ? `0 0 0 1px ${C.accSolid || C.violet}` : "none", borderRadius: 12, padding: "9px 10px", display: "grid", gap: 7, alignContent: "start", minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 800, color: C.text }}>{DAY_LABEL[d]} <span style={{ fontWeight: 600, color: C.text2, fontSize: 12.5 }}>{short(date)}{isToday ? " · today" : ""}</span></div>
                    {!here.length && !looseOn(date).length && !looseIdeasOn(date).length && <div style={{ fontSize: 13, color: C.faint }}>{d === "fri" ? "Off" : "No slot"}</div>}
                    {here.map((s, i) => {
                        const ideas = ideaFit.slots.find((x) => x.day === s.day && x.pillar === s.pillar)?.cards || [];
                        return (
                        <div key={i} data-week-slot={s.pillar} data-status={s.status} style={{ display: "grid", gap: 5, minWidth: 0 }}>
                          <div><Pill C={C} tone={pillarInfo(s.pillar).tone}>{pillarInfo(s.pillar).label}</Pill></div>
                          {s.accounts.length > 0 && <div style={{ fontSize: 12, color: C.text2, lineHeight: 1.3 }}>{accountsText(s)}</div>}
                          {s.cards.map(row)}
                          {ideas.map(ideaRow)}
                          {!s.cards.length && !ideas.length && <div style={{ fontSize: 13, color: C.faint }}>Nothing planned</div>}
                        </div>
                        );
                      })}
                    {(looseOn(date).length > 0 || looseIdeasOn(date).length > 0) && (
                      <div data-week-loose style={{ display: "grid", gap: 5, minWidth: 0 }}>
                        {here.length > 0 && <div style={{ fontSize: 12, fontWeight: 800, color: C.text2 }}>{d === "fri" ? "On your day off" : "Also this day"}</div>}
                        {[...looseOn(date), ...looseIdeasOn(date)].map((l) => {
                          const p = pillarInfo(pillarOf(l.card));
                          const isIdea = needsApproval(l.card);
                          return (
                            <div key={l.card.id} data-week-loose-card={l.card.id} data-kind={l.kind} style={{ display: "grid", gap: 4, minWidth: 0 }}>
                              <div style={{ display: "flex", gap: 5, alignItems: "center", flexWrap: "wrap" }}>
                                {p ? <Pill C={C} tone={p.tone}>{p.label}</Pill> : <span style={{ fontSize: 12, color: C.faint }}>No pillar yet</span>}
                                {l.kind === "off" && <span style={{ fontSize: 12, color: C.text2 }} title="This pillar's planned day is another day">· not its usual day</span>}
                              </div>
                              {isIdea ? ideaRow(l.card) : row(l.card)}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
            <div style={{ display: "grid", gap: 5 }} data-week-extras>
              {line("Sunday · not its day", sunday("off"))}
              {line("Sunday · extra", sunday("extra"))}
              {line("Sunday · no pillar yet", sunday("none"))}
              {line("Sunday · ideas waiting for your yes", ideasLeft)}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

export function WeekTable({ C, cadenceRow }) {
  const week = readWeek(cadenceRow);
  const td = { padding: "8px 12px", borderTop: `1px solid ${C.border}`, fontSize: 14, color: C.text, verticalAlign: "top" };
  const rows = DAYS.filter((d) => d !== "sun").flatMap((d) => {
    const here = week.filter((s) => s.day === d);
    return here.length ? here.map((s) => ({ d, s })) : d === "fri" ? [{ d, s: null }] : [];
  });
  return (
    <Card C={C} title="The week" id="plan-week">
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 320 }}>
          <thead><tr>{["Day", "Pillar", "Accounts"].map((h) => <th key={h} style={{ textAlign: "left", padding: "4px 12px", fontSize: 12.5, fontWeight: 800, color: C.text2 }}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.map(({ d, s }, i) => (
              <tr key={d + i}>
                <td style={{ ...td, fontWeight: 800, width: 70 }}>{DAY_LABEL[d]}</td>
                {s ? <><td style={td}><Pill C={C} tone={pillarInfo(s.pillar).tone}>{pillarInfo(s.pillar).label}</Pill></td><td style={{ ...td, color: C.text2 }}>{accountsText(s) || "—"}</td></>
                  : <td style={{ ...td, color: C.text2 }} colSpan={2}>Off</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 12.5, color: C.text2, marginTop: 8 }}>Extra = anything you add on top. Extras never count against the plan.</div>
    </Card>
  );
}
