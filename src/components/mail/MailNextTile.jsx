import { useEffect, useMemo, useState } from "react";
import { Tile } from "../ui";
import useCalendar from "./useCalendar";
import { timeOf } from "./MailCalendar";
import { ymd, weekDays, upcoming } from "../../lib/calendar";

const HOURS = 3;
const SHOW = 3;

export default function MailNextTile({ C, notify, onOpen }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(id); }, []);
  const day = ymd(now);
  const days = useMemo(() => weekDays(day), [day]);
  const { bootErr, data, loadErr, all } = useCalendar({ C, days, notify });
  const rows = upcoming(all, { now, hours: HOURS });
  const first = rows[0];
  const urgent = !!first && first.state !== "later";
  const when = (r) => (r.state === "now" ? "Now" : r.state === "soon" ? (r.mins <= 1 ? "Starting" : `In ${r.mins} min`) : timeOf(r.ev.start));

  return (
    <Tile C={C} tone={urgent ? "rose" : "teal"} loud={urgent} onClick={onOpen}
      value={!data ? "–" : first ? when(first) : "Free"}
      label={`Next ${HOURS} hours`}
      sub={bootErr || loadErr ? "Calendar didn't load" : data && !first ? "Nothing on your calendar" : rows.length > SHOW ? `+${rows.length - SHOW} more` : null}>
      {rows.slice(0, SHOW).map((r) => (
        <div key={r.ev.calendarId + r.ev.id} style={{ display: "flex", gap: 6, fontSize: 13.5, minWidth: 0, lineHeight: 1.35 }}>
          <span style={{ flex: "none", fontWeight: 800, color: r.state === "later" ? C.text2 : C.rose }}>{r.state === "now" ? "Now" : timeOf(r.ev.start)}</span>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.ev.title}</span>
        </div>
      ))}
    </Tile>
  );
}
