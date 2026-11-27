export const DC={mode:"dark",bg:"#111118",cream:"#F5F0EB",accent:"#E8175D",accentLight:"#f0568b",card:"#1C1C26",cardHover:"#22222E",border:"#2A2A36",borderLight:"#33333F",text:"#F5F0EB",text2:"#B9B3AD",muted:"#A8A29C",faint:"#8A857F",green:"#4ea876",greenDim:"#2db8bd",blue:"#7B8CDE",purple:"#7B3FA0",orange:"#B8722D",pink:"#E8175D",yellow:"#C9A96E",teal:"#0A8B8F",red:"#E8175D",gold:"#E8D5A3",inputBg:"#17171F",modalBg:"#1C1C26",inset:"#17171F",nav:"#14141B",shadow:"0 1px 0 rgba(255,255,255,0.03) inset, 0 10px 28px rgba(0,0,0,0.35)",shadowLoud:"0 12px 32px rgba(0,0,0,0.5)",rose:"#FF6B9A",roseFill:"#E8175D",roseTint:"#3A1424",roseLine:"#6E2042",roseSoft:"#E2B8C7",amber:"#F2C08A",annDot:"#E39A4A",annTint:"#33240F",annLine:"#5A3E1A",tealText:"#5FD3D7",tealDot:"#2DB8BD",tealTint:"#0F2E30",tealLine:"#1D5558",goldText:"#E0C48A",goldTint:"#2E2615",violet:"#C9A6EE",violetDot:"#B48AE0",violetTint:"#261C33"};
export const LC={mode:"light",bg:"#E8E1D7",cream:"#111118",accent:"#D11050",accentLight:"#a30d3f",card:"#F5F0EB",cardHover:"#EFE9E1",border:"#DDD4C8",borderLight:"#CFC6BA",text:"#111118",text2:"#4E4842",muted:"#4E4842",faint:"#6E675F",green:"#2f7d52",greenDim:"#08767a",blue:"#4A5A9E",purple:"#7B3FA0",orange:"#B8722D",pink:"#D11050",yellow:"#8a6f3f",teal:"#08767a",red:"#D11050",gold:"#a98850",inputBg:"#EFE9E1",modalBg:"#F5F0EB",inset:"#EFE9E1",nav:"#F5F0EB",shadow:"0 1px 2px rgba(17,17,24,0.06), 0 10px 24px rgba(17,17,24,0.06)",shadowLoud:"0 12px 28px rgba(200,16,79,0.25)",rose:"#B00D45",roseFill:"#C8104F",roseTint:"#FDE7EF",roseLine:"#F6B8CE",roseSoft:"#7A0A31",amber:"#8A4F0E",annDot:"#C77A1E",annTint:"#FDF1E1",annLine:"#F3D3A6",tealText:"#08767A",tealDot:"#0A8B8F",tealTint:"#E0F2F2",tealLine:"#B5DEDF",goldText:"#7A5A1E",goldTint:"#F7EFDD",violet:"#6B3FA0",violetDot:"#7B3FA0",violetTint:"#F0E8F8"};

export const ACCENTS = {
  light: {
    gold:     { acc: "#7A5A1E", accDot: "#C9A96E", accTint: "#ECE2CC", accLine: "#D9C49A", accSolid: "#C9A96E", accOn: "#111118" },
    violet:   { acc: "#6B3FA0", accDot: "#7B3FA0", accTint: "#E6DCE2", accLine: "#CDB6DE", accSolid: "#7B3FA0", accOn: "#F5F0EB" },
    teal:     { acc: "#08767A", accDot: "#0A8B8F", accTint: "#DCE5DF", accLine: "#A9CFCB", accSolid: "#08767A", accOn: "#F5F0EB" },
    hibiscus: { acc: "#8C1D4A", accDot: "#8C1D4A", accTint: "#EBD9D8", accLine: "#D9AEBB", accSolid: "#8C1D4A", accOn: "#F5F0EB" },
    ink:      { acc: "#111118", accDot: "#111118", accTint: "#E6DFD5", accLine: "#CFC6BA", accSolid: "#111118", accOn: "#F5F0EB" },
  },
  dark: {
    gold:     { acc: "#E0C48A", accDot: "#C9A96E", accTint: "#2A2316", accLine: "#5A4A26", accSolid: "#C9A96E", accOn: "#111118" },
    violet:   { acc: "#C9A6EE", accDot: "#9F6FD0", accTint: "#231A2E", accLine: "#45325E", accSolid: "#7B3FA0", accOn: "#F5F0EB" },
    teal:     { acc: "#5FD3D7", accDot: "#0A8B8F", accTint: "#0F2A2B", accLine: "#1D5558", accSolid: "#08767A", accOn: "#F5F0EB" },
    hibiscus: { acc: "#E58AA8", accDot: "#B4366A", accTint: "#2A1520", accLine: "#5A2238", accSolid: "#8C1D4A", accOn: "#F5F0EB" },
    ink:      { acc: "#F5F0EB", accDot: "#F5F0EB", accTint: "#1D1D27", accLine: "#33333F", accSolid: "#F5F0EB", accOn: "#111118" },
  },
};

export function sectionAccent(tab, layer) {
  if (tab === "powerman") return layer === "marketing" ? "violet" : layer === "supply" ? "teal" : "gold";
  if (tab === "mail") return "hibiscus";
  return "ink";
}

export function accentTokens(mode, key) {
  return { accKey: key, ...(ACCENTS[mode === "light" ? "light" : "dark"][key] || ACCENTS.dark.ink) };
}
