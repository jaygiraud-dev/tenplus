import { useEffect, useState } from "react";
import { Sheet } from "./kit";

const DAY = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ""));
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" }) : "";
};
const STATUS = { consideration: "Consideration", planned: "Planned", scheduled: "Budgeted", confirmed: "Confirmed", completed: "Completed", cancelled: "Cancelled" };

export default function PwaEvent({ C, supabase, eventId, onClose }) {
  const [ev, setEv] = useState(undefined);
  useEffect(() => {
    let alive = true;
    supabase.from("events").select("*").eq("id", eventId).maybeSingle()
      .then(({ data }) => { if (alive) setEv(data || null); }, () => { if (alive) setEv(null); });
    return () => { alive = false; };
  }, [supabase, eventId]);
  const row = (label, value) => value ? (
    <div style={{ display: "flex", gap: 12, padding: "8px 0", fontSize: 15, borderBottom: "1px solid " + C.border }}>
      <span style={{ width: 84, flex: "none", color: C.text2, fontWeight: 600 }}>{label}</span>
      <span style={{ flex: 1, color: C.text }}>{value}</span>
    </div>
  ) : null;
  const end = ev?.end_date && ev.end_date !== ev.event_date ? ` to ${DAY(ev.end_date)}` : "";
  return (
    <Sheet C={C} title={ev?.name || "Event"} label="Event" onClose={onClose}>
      {ev === undefined && <div style={{ color: C.text2, fontSize: 15 }}>Loading…</div>}
      {ev === null && <div style={{ color: C.text2, fontSize: 15 }}>This event is no longer on Events.</div>}
      {ev && <>
        {row("When", DAY(ev.event_date) + end)}
        {row("Where", ev.location)}
        {row("Status", STATUS[ev.status] || ev.status || "Consideration")}
        <div style={{ marginTop: 14, fontSize: 13.5, color: C.text2 }}>Costs and status are changed on Events, on a computer.</div>
      </>}
    </Sheet>
  );
}
