
const CHANGELOG = [
  {
    date: "Release 1",
    tag: "New",
    title: "Your operating system",
    items: [
      "Finance, operations, sales and marketing, mail and the task Gantt in one place. Add a new entry at the top of this list whenever you ship a change people will notice.",
    ],
  },
];

const TAG_COLOR = {
  New:        "#22C55E",
  Production: "#B8722D",
  Content:    "#2F8F4E",
  Fix:        "#D7262B",
  Finance:    "#7B61FF",
};

export default function WhatsNew({ C }) {
  return (
    <div style={{ padding: "20px 24px 80px", margin: "0 auto" }}>
      <div style={{ marginBottom: 20 }}>
        <div style={{ fontFamily: "inherit", fontWeight: 800, fontSize: 24, color: C.text }}>What's New</div>
        <div style={{ fontSize: 14, color: C.muted, marginTop: 4 }}>Recent updates to the TenPlus app.</div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {CHANGELOG.map((entry, i) => {
          const tagColor = TAG_COLOR[entry.tag] || C.muted;
          return (
            <div key={i} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: "16px 18px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8, flexWrap: "wrap" }}>
                <span style={{ background: tagColor + "22", color: tagColor, border: `1px solid ${tagColor}55`, borderRadius: 4, padding: "2px 9px", fontSize: 12, fontWeight: 700 }}>
                  {entry.tag}
                </span>
                <span style={{ fontFamily: "inherit", fontWeight: 800, fontSize: 16, color: C.text }}>{entry.title}</span>
                <span style={{ marginLeft: "auto", fontFamily: "JetBrains Mono, monospace", fontSize: 12.5, color: C.muted }}>{entry.date}</span>
              </div>
              <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 5 }}>
                {entry.items.map((it, j) => (
                  <li key={j} style={{ fontSize: 14.5, color: C.text, lineHeight: 1.55 }}>{it}</li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}
