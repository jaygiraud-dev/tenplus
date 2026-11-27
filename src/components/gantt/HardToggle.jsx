export const HARD_TIP = "Hard deadline: a fine or penalty if missed. Its date stays put when the project moves.";

export default function HardToggle({ C, on, text, onPick, small = false }) {
  const size = small ? 26 : 30;
  return (
    <button type="button" aria-pressed={!!on} onClick={() => onPick(!on)}
      title={on ? HARD_TIP + " Click to make it a normal date." : "Mark as a hard deadline (a fine or penalty if missed)"}
      aria-label={(on ? "Unmark" : "Mark") + ` “${text}” as a hard deadline`}
      style={{ flexShrink: 0, width: size, height: size, borderRadius: 6, cursor: "pointer", fontSize: small ? 13 : 14, fontWeight: 800, lineHeight: 1,
        border: "1px solid " + (on ? (C.roseFill || C.rose) : C.borderLight || C.border),
        background: on ? (C.roseFill || C.rose) : "transparent", color: on ? "#F5F0EB" : C.faint || C.muted, transition: "background 160ms, color 160ms" }}>!</button>
  );
}

export function HardChip({ C, label = "Hard deadline", onClick, title = HARD_TIP }) {
  const style = { display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 8px", borderRadius: 999, fontSize: 12.5, fontWeight: 800,
    background: C.roseFill || C.rose, color: "#F5F0EB", border: "none", whiteSpace: "nowrap", font: "inherit", fontFamily: "inherit", lineHeight: 1.4 };
  return onClick
    ? <button type="button" onClick={onClick} title={title + " Click to make it a normal date."} style={{ ...style, cursor: "pointer", fontSize: 12.5, fontWeight: 800 }}>! {label}</button>
    : <span title={title} style={style}>! {label}</span>;
}
