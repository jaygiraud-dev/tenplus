const NAMES = { hendra: "Hendra", dylan: "Dylan" };

export default function SubOwnerToggle({ C, who, text, onPick, small = false }) {
  const line = C.border || C.borderLight;
  return (
    <span role="group" aria-label={`Owner of “${text}”`} style={{ display: "inline-flex", border: "1px solid " + line, borderRadius: 999, overflow: "hidden", flexShrink: 0 }}>
      {["hendra", "dylan"].map((p) => {
        const on = who === p;
        return (
          <button key={p} type="button" aria-pressed={on} title={on ? `Take ${NAMES[p]} off` : `Give it to ${NAMES[p]}`}
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); onPick(on ? null : p); }}
            onMouseDown={(e) => e.stopPropagation()}
            style={{ border: "none", padding: small ? "2px 8px" : "3px 10px", font: "inherit", fontSize: 12.5, fontWeight: on ? 700 : 400, cursor: "pointer",
              background: on ? (C.accSolid || C.text) : "transparent", color: on ? (C.accOn || C.bg) : (C.text2 || C.muted) }}>
            {NAMES[p]}
          </button>
        );
      })}
    </span>
  );
}
