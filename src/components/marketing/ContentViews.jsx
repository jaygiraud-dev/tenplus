import { useState } from "react";
import { Card, Pill, Button, Tile, TileRow, Segmented } from "../ui";
import MoreInfo from "../MoreInfo";
import { scheduleDays, postedRows, postedByPost, PLATFORM_NAME, cutCards, dayLabel, timeLabel, whenLabel, isHttp } from "../../lib/contentView";
import { destinationsText } from "../../lib/contentCards";
import { PillarChip } from "./WeekPlanUI";
import { allByDate, allStatus } from "../../lib/contentIdeas";
import { shownDate } from "../../lib/contentView";

const MONO = "'JetBrains Mono', ui-monospace, monospace";

const TAG = { instagram: "IG", tiktok: "TikTok", youtube: "YouTube", linkedin: "LinkedIn" };
const statusText = (e) => (e.state === "posted" ? "✓ posted" : e.state === "queued" ? "queued" : "draft");

export function ScheduleView({ C, cards, today, onOpen }) {
  const { ahead, past, undated } = scheduleDays(cards, today);
  const row = (e, i) => (
    <button key={e.card.id + e.day + i} onClick={() => onOpen(e.card)} className="tv-lift"
      style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", textAlign: "left", font: "inherit", background: C.card, border: "1px solid " + C.border, borderRadius: 12, padding: "10px 14px", cursor: "pointer", color: C.text, flexWrap: "wrap" }}>
      <span style={{ fontFamily: MONO, fontSize: 13, color: e.state === "posted" ? C.tealText : C.text2, width: 70, flex: "none" }}>{e.time ? timeLabel(e.time) : "—"}</span>
      <span style={{ flex: 1, minWidth: 180, fontSize: 15, fontWeight: 700 }}>{e.card.title || "Untitled"}</span>
      <PillarChip C={C} card={e.card} />
      <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {(e.platforms.length ? e.platforms : (e.card.destinations || []).map((d) => d.platform)).map((p) => <Pill key={p} C={C}>{TAG[p] || p}</Pill>)}
      </span>
      <Pill C={C} tone={e.state === "posted" ? "teal" : e.state === "queued" ? "amber" : null}>{statusText(e)}</Pill>
    </button>
  );
  const group = (title, days, empty) => (
    <Card C={C} title={title}>
      {days.length === 0 ? <div style={{ color: C.text2, fontSize: 14 }}>{empty}</div> : (
        <div style={{ display: "grid", gap: 16 }}>
          {days.map(({ day, items }) => (
            <div key={day}>
              <div style={{ fontSize: 14, fontWeight: 800, color: day === today ? C.tealText : C.text, marginBottom: 8 }}>{dayLabel(day)}{day === today ? " · today" : ""} <span style={{ fontWeight: 600, color: C.text2, fontSize: 12.5 }}>· {items.length} post{items.length === 1 ? "" : "s"}</span></div>
              <div style={{ display: "grid", gap: 8 }}>{items.map(row)}</div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
  return (
    <div style={{ display: "grid", gap: 14 }}>
      {group("Coming up", ahead, "Nothing has a date ahead.")}
      {group("Went out in the last 14 days", past, "Nothing went out in the last 14 days.")}
      {undated.length > 0 && <Card C={C} title={`No date yet · ${undated.length}`}><div style={{ display: "grid", gap: 8 }}>{undated.map(row)}</div></Card>}
      <MoreInfo style={{ fontSize: 13, color: C.text2 }}>A post sits on the day it actually went out on your accounts, with the real time. Before that it sits on its scheduled slot, then its target date. Nothing here posts itself: scheduling is reminder mode, your phone buzzes at the slot and you choose.</MoreInfo>
    </div>
  );
}

const readGroup = () => { try { return localStorage.getItem("tenplus_posted_by") || "post"; } catch { return "post"; } };
export function ResultsView({ C, cards, onOpen, now }) {
  const { rows, usual } = postedRows(cards, now);
  const [by, setByRaw] = useState(readGroup);
  const setBy = (v) => { setByRaw(v); try { localStorage.setItem("tenplus_posted_by", v); } catch {  } };
  if (!rows.length) return <Card C={C} title="Posted"><div style={{ color: C.text2, fontSize: 14 }}>Nothing has gone out yet.</div></Card>;
  const weekAgo = new Date(Date.parse(now || new Date().toISOString()) - 7 * 86400000).toISOString().slice(0, 10);
  const thisWeek = rows.filter((r) => (r.day || "") >= weekAgo).length;
  const pending = rows.filter((r) => r.status === "pending").length;
  const fmt = (n) => (n == null ? "—" : n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "K" : String(Math.round(n)));
  const heads = ["Post", "Account", "Posted", "Numbers", "Views", "vs usual", ...rows.find((r) => r.numbers.length)?.numbers.filter((n) => n.key !== "views").map((n) => n.label) || [], ""];
  const td = { padding: "11px 14px", borderBottom: "1px solid " + C.border };
  const statusCell = (r) => r.status === "scored"
    ? <span style={{ color: C.text2, fontSize: 12.5 }}>pulled {r.result.pulled_at ? dayLabel(String(r.result.pulled_at).slice(0, 10)) : ""}</span>
    : r.status === "early" ? <Pill C={C}>Too early · after 24 h</Pill>
      : <Pill C={C} tone="amber">Pending</Pill>;
  const vs = (r) => (r.vsUsual == null ? <span style={{ color: C.faint }}>—</span>
    : <span style={{ fontFamily: MONO, fontWeight: 800, color: r.vsUsual >= 1.5 ? C.tealText : r.vsUsual < 0.6 ? C.rose : C.text }}>{r.vsUsual}×</span>);
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <TileRow min={175}>
        <Tile C={C} value={thisWeek} label="Went out this week" sub="posts × accounts" />
        <Tile C={C} value={pending} label="Numbers pending" tone={pending ? "amber" : "teal"} />
        <Tile C={C} value={fmt(usual.instagram)} label="Usual views · Instagram" sub="median" />
        <Tile C={C} value={fmt(usual.tiktok)} label="Usual views · TikTok" sub="median" />
      </TileRow>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <Segmented C={C} label="Group posts" value={by} onChange={setBy} options={[{ value: "post", label: "By video" }, { value: "account", label: "By account" }]} />
      </div>
      {by === "post" ? <ByVideo C={C} rows={rows} onOpen={onOpen} statusCell={statusCell} vs={vs} /> :
      <Card C={C} title={`Posted · ${rows.length}`} flush>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 1100, fontSize: 14 }}>
            <thead>
              <tr>{heads.map((h, i) => (
                <th key={i} style={{ textAlign: i < 4 ? "left" : "right", padding: "11px 14px", fontSize: 12.5, color: C.text2, fontWeight: 700, background: C.inset, borderTop: "1px solid " + C.border, borderBottom: "1px solid " + C.border, whiteSpace: "nowrap" }}>{h}</th>
              ))}</tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.card.id + r.platform} onClick={() => onOpen(r.card)} style={{ cursor: "pointer" }}>
                  <td style={{ ...td, minWidth: 220 }}><div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{r.card.title || "Untitled"}</div></td>
                  <td style={{ ...td, whiteSpace: "nowrap", color: C.text }}>{r.name}</td>
                  <td style={{ ...td, whiteSpace: "nowrap", color: C.text }}>{r.at ? whenLabel(r.at) : "—"}</td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>{statusCell(r)}</td>
                  <td style={{ ...td, textAlign: "right", fontFamily: MONO, fontWeight: 700, color: r.views != null ? C.goldText : C.faint }}>{r.views != null ? r.views.toLocaleString("en-US") : "—"}</td>
                  <td style={{ ...td, textAlign: "right" }}>{vs(r)}</td>
                  {(rows.find((x) => x.numbers.length)?.numbers || []).filter((n) => n.key !== "views").map((h) => {
                    const n = r.numbers.find((x) => x.key === h.key);
                    return <td key={h.key} style={{ ...td, textAlign: "right", fontFamily: MONO, fontWeight: 700, color: n?.value ? C.goldText : C.faint }}>{n?.value ?? "—"}</td>;
                  })}
                  <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                    {isHttp(r.url) && <a href={r.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} style={{ color: C.tealText, fontWeight: 700 }}>View post ↗</a>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>}
      <MoreInfo style={{ fontSize: 13, color: C.text2 }}>By video: one row per video, a column for each platform it went out on, its total views and where it did best against that platform's usual. By account: a row for each account a post really went out on, read from the accounts themselves. Numbers come in when Claude pulls them from Metricool; until then a post reads Pending (Too early in its first 24 hours). "vs usual" is its views against that platform's median post, once there are three to compare. Teal = 1.5× or better.</MoreInfo>
    </div>
  );
}

function ByVideo({ C, rows, onOpen, statusCell, vs }) {
  const groups = postedByPost(rows);
  const plats = ["instagram", "tiktok", "youtube", "linkedin"].filter((p) => rows.some((r) => r.platform === p));
  const td = { padding: "11px 14px", borderBottom: "1px solid " + C.border, verticalAlign: "top" };
  const th = (i) => ({ textAlign: i < 2 ? "left" : "right", padding: "11px 14px", fontSize: 12.5, color: C.text2, fontWeight: 700, background: C.inset, borderTop: "1px solid " + C.border, borderBottom: "1px solid " + C.border, whiteSpace: "nowrap" });
  const cell = (r) => {
    if (!r) return <span style={{ color: C.faint }}>—</span>;
    if (r.status !== "scored") return statusCell(r);
    return (
      <div style={{ display: "grid", justifyItems: "end", gap: 2 }}>
        <span style={{ fontFamily: MONO, fontWeight: 700, color: C.goldText }}>{r.views.toLocaleString("en-US")}</span>
        <span style={{ fontSize: 12.5 }}>{vs(r)}{isHttp(r.url) && <> · <a href={r.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} style={{ color: C.tealText, fontWeight: 700 }}>↗</a></>}</span>
      </div>
    );
  };
  return (
    <Card C={C} title={`Posted · ${groups.length} video${groups.length === 1 ? "" : "s"}`} flush>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 820, fontSize: 14 }}>
          <thead><tr>{["Video", "First out", ...plats.map((p) => PLATFORM_NAME[p]), "Total views", "Best on"].map((h, i) => <th key={h} style={th(i)}>{h}</th>)}</tr></thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.card.id} onClick={() => onOpen(g.card)} style={{ cursor: "pointer" }}>
                <td style={{ ...td, minWidth: 220 }}><div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{g.card.title || "Untitled"}</div></td>
                <td style={{ ...td, whiteSpace: "nowrap", color: C.text }}>{g.day ? dayLabel(g.day) : "—"}</td>
                {plats.map((p) => <td key={p} style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>{cell(g.cells[p])}</td>)}
                <td style={{ ...td, textAlign: "right", fontFamily: MONO, fontWeight: 800, color: g.total != null ? C.goldText : C.faint }}>{g.total != null ? g.total.toLocaleString("en-US") : "—"}</td>
                <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap", color: C.text }}>{g.best ? `${g.best.name} · ${g.best.vsUsual}×` : <span style={{ color: C.faint }}>—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export function CutView({ C, cards, onOpen, onRestore }) {
  const list = cutCards(cards);
  if (!list.length) return <Card C={C} title="Cut"><div style={{ color: C.text2, fontSize: 14 }}>Nothing has been cut.</div></Card>;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {list.map((c) => {
        const rev = c.review || {};
        return (
          <Card key={c.id} C={C}>
            <div style={{ display: "flex", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 220 }}>
                <button onClick={() => onOpen(c)} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontSize: 15, fontWeight: 700, color: C.text, cursor: "pointer", textAlign: "left" }}>{c.title || "Untitled"}</button>
                <div style={{ fontSize: 12.5, color: C.text2, marginTop: 2 }}>{destinationsText(c)}{rev.at ? " · cut " + whenLabel(String(rev.at).slice(0, 10)) : ""}</div>
                {rev.note && <p style={{ fontSize: 14, color: C.text, margin: "8px 0 0", lineHeight: 1.5 }}>{rev.note}</p>}
                {(rev.asks || []).map((a, i) => <div key={i} style={{ fontSize: 14, color: C.text2 }}>· {a}</div>)}
              </div>
              <Button C={C} onClick={() => onRestore(c)}>Undo</Button>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

export function AllView({ C, cards, today, onOpen }) {
  const groups = allByDate(cards, today);
  const [showPast, setShowPast] = useState(false);
  const past = groups.filter((g) => g.past), rest = groups.filter((g) => !g.past);
  const row = (c) => {
    const st = allStatus(c), d = shownDate(c);
    return (
      <button key={c.id} data-card-id={c.id} onClick={() => onOpen(c)} className="tv-lift"
        style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", font: "inherit", background: C.card, border: "1px solid " + C.border, borderRadius: 10, padding: "7px 12px", cursor: "pointer", color: C.text, flexWrap: "wrap" }}>
        <span style={{ fontFamily: MONO, fontSize: 12.5, color: C.text2, width: 92, flex: "none" }}>{d ? dayLabel(d) : "—"}</span>
        <span style={{ flex: 1, minWidth: 180, fontSize: 14.5, fontWeight: 700 }}>{c.title || "Untitled"}</span>
        <PillarChip C={C} card={c} />
        <span style={{ fontSize: 12.5, color: C.text2 }}>{destinationsText(c) || ""}</span>
        <Pill C={C} tone={st.tone}>{st.label}</Pill>
      </button>
    );
  };
  const week = (g) => (
    <Card key={g.key} C={C} title={`${g.label}${g.range ? " · " + g.range : ""} · ${g.cards.length}`}>
      <div style={{ display: "grid", gap: 6 }}>{g.cards.map(row)}</div>
    </Card>
  );
  return (
    <div data-all style={{ display: "grid", gap: 12 }}>
      {past.length > 0 && <button onClick={() => setShowPast((v) => !v)} style={{ font: "inherit", fontSize: 14, fontWeight: 800, color: C.text, background: C.card, border: "1px solid " + C.border, borderRadius: 10, padding: "8px 12px", textAlign: "left", cursor: "pointer" }}>{showPast ? "▾" : "▸"} Earlier weeks ({past.reduce((n, g) => n + g.cards.length, 0)})</button>}
      {showPast && past.map(week)}
      {rest.map(week)}
    </div>
  );
}
