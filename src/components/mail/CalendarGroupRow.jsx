import { useState } from "react";
import { loadPref, keepPref } from "./useCalendar";

const OPEN_KEY = "tenplus_cal_open_groups";

export default function CalendarGroupRow({ C, group, members, isShown, toggle, toggleGroup, addToGroup, removeFromGroup, phone = false }) {
  const [open, setOpen] = useState(() => !!loadPref(OPEN_KEY, {})[group.name]);
  const [adding, setAdding] = useState("");
  const fold = () => { const next = !open; setOpen(next); keepPref(OPEN_KEY, { ...loadPref(OPEN_KEY, {}), [group.name]: next }); };
  const color = group.color || C.tealDot;
  const tap = phone ? 44 : 34;
  const box = (c) => (phone ? { width: 22, height: 22, accentColor: c, flex: "none", margin: 0 } : { accentColor: c });
  const btn = { border: "none", background: "none", color: C.faint, cursor: "pointer", width: phone ? 44 : 26, height: phone ? 44 : 26, font: "inherit", fontSize: phone ? 15 : 13, flex: "none" };
  const on = members.filter((m) => isShown(m)).length;
  return (
    <div data-cal-group={group.name}>
      <div style={{ display: "flex", alignItems: "center", gap: phone ? 4 : 8, minHeight: tap }}>
        <label style={{ display: "flex", alignItems: "center", gap: phone ? 12 : 8, flex: 1, minWidth: 0, cursor: "pointer", fontSize: phone ? 15.5 : 14, color: C.text }}>
          <input type="checkbox" checked={!!group.shown} onChange={(e) => toggleGroup(group.name, e.target.checked)} style={box(color)} aria-label={`Show ${group.name}'s calendars`} />
          <span style={{ width: phone ? 12 : 10, height: phone ? 12 : 10, borderRadius: phone ? 4 : 3, background: color, flex: "none" }} />
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: phone ? 700 : 600 }} title={members.map((m) => m.id).join("\n")}>{group.name}</span>
          <span style={{ color: C.text2, fontSize: 12.5, flex: "none" }}>{group.shown && on < members.length ? `${on} of ${members.length}` : members.length}</span>
        </label>
        <button onClick={fold} aria-expanded={open} aria-label={`${open ? "Fold" : "Unfold"} ${group.name}'s calendars`} style={btn}>{open ? "▾" : "▸"}</button>
      </div>
      {open && (
        <div style={{ paddingLeft: phone ? 34 : 22, display: "flex", flexDirection: "column" }}>
          {members.map((m) => (
            <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 6, minHeight: phone ? 40 : 28 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, flex: 1, minWidth: 0, cursor: "pointer", fontSize: phone ? 14.5 : 13, color: group.shown ? C.text : C.faint }}>
                <input type="checkbox" checked={isShown({ ...m, group: null, shown: true })} disabled={!group.shown} onChange={(e) => toggle(m.id, e.target.checked)} style={box(color)} aria-label={`Show ${m.name}`} />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={m.id}>{m.name}</span>
              </label>
              <button onClick={() => removeFromGroup(group, m.id)} aria-label={`Take ${m.name} out of ${group.name}`} title={`Take out of ${group.name}`} style={btn}>✕</button>
            </div>
          ))}
          <form onSubmit={async (e) => { e.preventDefault(); if (await addToGroup(group, adding)) setAdding(""); }}>
            <input value={adding} onChange={(e) => setAdding(e.target.value)} placeholder={`+ Add to ${group.name} (email)`} aria-label={`Add a calendar to ${group.name} by its address`} type="email" inputMode="email" autoCapitalize="off"
              style={{ width: "100%", boxSizing: "border-box", background: "transparent", border: "none", borderBottom: "1px solid " + C.border, color: C.text, font: "inherit", fontSize: phone ? 16 : 13, padding: phone ? "10px 0" : "5px 0" }} />
          </form>
        </div>
      )}
    </div>
  );
}
