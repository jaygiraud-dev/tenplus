import { Card, CardTitle, Pill, Flag, DISPLAY, NUM } from "../ui";
import MoreInfo from "../MoreInfo";


const STATUS = { on: ["teal", "On track"], behind: ["amber", "Behind"], waiting: [null, "Waiting"] };

export function TestHeader({ C, test, phase, pace, goal, phone }) {
  const pctDone = Math.round((phase.progress || 0) * 100);
  return (
    <Card C={C} style={{ padding: phone ? 16 : 20 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0, fontFamily: DISPLAY, fontSize: phone ? 22 : 30, fontWeight: 600, color: C.text, lineHeight: 1.15 }}>{test.name}</h2>
        <Pill C={C} tone={phase.phase === "during" ? "teal" : phase.phase === "review" ? "amber" : null} strong={phase.phase === "during"}>{phase.text}</Pill>
      </div>
      <div style={{ fontSize: 15, color: C.text, marginTop: 8, lineHeight: 1.5 }}>
        {test.videos} short videos on @dylan, 3 a week: mostly fitness jabs, 2 drink hooks. Then we keep what worked.
      </div>
      <div aria-hidden style={{ height: 8, background: C.inset, borderRadius: 99, marginTop: 14, overflow: "hidden" }}>
        <div style={{ width: pctDone + "%", height: "100%", background: C.accSolid || C.text, borderRadius: 99, transition: "width 400ms" }} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: phone ? "1fr 1fr" : "repeat(4, minmax(0, 1fr))", gap: 12, marginTop: 14 }}>
        <Stat C={C} label="Dates" value={`${short(test.start)} to ${short(test.end)}`} />
        <Stat C={C} label="Posted" value={pace.text} warn={pace.behind} sub={pace.behind ? `${pace.due} should be out by today` : null} />
        <Stat C={C} label="On the board" value={`${pace.jabs} jabs · ${pace.hooks} hooks`} sub={`of ${test.videos} planned`} />
        <Stat C={C} label="Review" value={`${weekday(test.review)} ${short(test.review)}`} sub="Keep, change or drop" />
      </div>
      {goal && <div style={{ fontSize: 13, color: C.text2, marginTop: 12 }}>Why: {goal}</div>}
    </Card>
  );
}
function Stat({ C, label, value, sub, warn }) {
  return (
    <div>
      <div style={{ fontSize: 12.5, color: C.text2, fontWeight: 700 }}>{label}</div>
      <div style={{ fontSize: 15, fontWeight: 800, color: warn ? C.amber : C.text, ...NUM }}>{value}</div>
      {sub && <div style={{ fontSize: 12.5, color: C.text2 }}>{sub}</div>}
    </div>
  );
}

export function YourMove({ C, moves, onGo, onOpen, phone }) {
  return (
    <Card C={C} flush title={<CardTitle C={C} dot={C.roseFill || C.rose}>Your move</CardTitle>}
      right={<MoreInfo style={{ fontSize: 12.5, color: C.text2 }}>What's waiting on you for the next two weeks, worked out from the posts on the board. It updates as you go.</MoreInfo>}>
      {moves.length === 0 && <div style={{ padding: "6px 20px 18px", fontSize: 15, color: C.text2 }}>Nothing waiting on you right now.</div>}
      {moves.map((m, i) => (
        <div key={m.key} style={{ padding: "14px 20px", borderTop: i === 0 ? "none" : "1px solid " + C.border }}>
          <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: 12.5, fontWeight: 800, color: C.text2, minWidth: phone ? 0 : 110 }}>{m.verb}</span>
            <span style={{ fontSize: 15, fontWeight: 700, color: C.text, flex: 1, minWidth: 180 }}>{m.text}</span>
            {m.go && onGo && (
              <button onClick={() => onGo(m.go)} style={{ font: "inherit", fontSize: 14, fontWeight: 800, minHeight: phone ? 44 : 36, padding: "0 14px", borderRadius: 10, cursor: "pointer", border: "none", background: i === 0 ? (C.roseFill || C.text) : C.inset, color: i === 0 ? "#fff" : C.text }}>
                {m.go === "ideas" ? "Open Ideas" : m.go === "week" ? "Open This week" : "Open the Board"} ›
              </button>
            )}
          </div>
          {m.items.length > 0 && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8, paddingLeft: phone ? 0 : 122 }}>
              {m.items.slice(0, 4).map((it) => (
                <button key={it.id} onClick={() => onOpen && onOpen(it)} style={{ font: "inherit", fontSize: 13, color: C.text, background: C.inset, border: "1px solid " + C.border, borderRadius: 8, padding: "5px 10px", cursor: onOpen ? "pointer" : "default", minHeight: phone ? 44 : 32, textAlign: "left" }}>
                  {it.when && <span style={{ color: C.text2, marginRight: 6 }}>{it.when}</span>}{it.title}
                </button>
              ))}
              {m.items.length > 4 && <span style={{ fontSize: 13, color: C.text2, alignSelf: "center" }}>+{m.items.length - 4} more</span>}
            </div>
          )}
        </div>
      ))}
    </Card>
  );
}

export function IsItWorking({ C, out, fresh, phone }) {
  const on = out.rows.filter((r) => r.status === "on").length, have = out.rows.filter((r) => r.status !== "waiting").length;
  const verdict = have === 0 ? "No numbers yet" : `${on} of ${have} on track`;
  return (
    <Card C={C} flush title={<CardTitle C={C} dot={C.teal}>Is it working?</CardTitle>}
      right={<span style={{ fontSize: 13, fontWeight: 800, color: have && on === have ? C.tealText : have ? C.amber : C.text2 }}>{verdict}</span>}>
      <div style={{ padding: "0 20px 10px", fontSize: 13, color: C.text2 }}>{out.window.label} · {fresh.text}</div>
      {fresh.stale && (
        <div style={{ padding: "0 16px 10px" }}>
          <Flag C={C} tone="amber">{fresh.newest ? "The Friday numbers pull is overdue, so these are out of date." : "No numbers have been pulled yet."} Claude pulls them every Friday in the content review.</Flag>
        </div>
      )}
      {out.rows.map((r, i) => {
        const [tone, word] = STATUS[r.status];
        return (
          <div key={r.key} style={{ padding: "12px 20px", borderTop: "1px solid " + C.border, display: "grid", gridTemplateColumns: phone ? "1fr auto" : "minmax(0, 1fr) 150px 120px 96px", gap: phone ? 4 : 12, alignItems: "center" }}>
            <div style={{ fontSize: 14.5, fontWeight: 700, color: C.text }}>
              {r.label} <MoreInfo inline style={{ fontSize: 12.5, color: C.text2, fontWeight: 400 }}>{r.how}</MoreInfo>
            </div>
            {phone ? <Pill C={C} tone={tone}>{word}</Pill> : null}
            <div style={{ fontSize: 15, fontWeight: 800, color: r.status === "waiting" ? C.text2 : C.text, ...NUM }}>{r.text}</div>
            <div style={{ fontSize: 13, color: C.text2, ...NUM }}>Target {Number(r.target).toLocaleString("en-US")}{r.unit || ""}</div>
            {!phone && <div><Pill C={C} tone={tone}>{word}</Pill></div>}
          </div>
        );
      })}
    </Card>
  );
}

const short = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const weekday = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
