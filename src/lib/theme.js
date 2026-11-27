export const DC={mode:"dark",bg:"#0B1F30",cream:"#FFFFFF",accent:"#E2F74B",accentLight:"#EDFF70",accentOn:"#0B1F30",card:"#11304A",cardHover:"#163A57",border:"#1E4562",borderLight:"#275170",text:"#FFFFFF",text2:"#B8C0C8",muted:"#A0A9B2",faint:"#86909A",green:"#4ea876",greenDim:"#3FB86A",blue:"#7B8CDE",purple:"#055787",orange:"#B8722D",pink:"#D7262B",yellow:"#E2F74B",teal:"#2F8F4E",red:"#D7262B",gold:"#EDFF70",inputBg:"#0D2639",modalBg:"#11304A",inset:"#0D2639",nav:"#0A1C2C",shadow:"0 1px 0 rgba(255,255,255,0.03) inset, 0 10px 28px rgba(0,0,0,0.35)",shadowLoud:"0 12px 32px rgba(0,0,0,0.5)",rose:"#FF7A7D",roseFill:"#D7262B",roseTint:"#3A1416",roseLine:"#6E2326",roseSoft:"#F0B7B9",amber:"#F2C08A",amberDot:"#E39A4A",amberTint:"#33240F",amberLine:"#5A3E1A",tealText:"#6FD49A",tealDot:"#3FB86A",tealTint:"#12301F",tealLine:"#22573A",goldText:"#EDFF70",goldTint:"#26300C",violet:"#7FC1EE",violetDot:"#5FA8DA",violetTint:"#0E2E47"};
export const LC={mode:"light",bg:"#F2F4F6",cream:"#0B1F30",accent:"#044368",accentLight:"#055787",accentOn:"#FFFFFF",card:"#FFFFFF",cardHover:"#F7F8F9",border:"#DFDFDF",borderLight:"#CCCCCC",text:"#0B1F30",text2:"#3F4A55",muted:"#3F4A55",faint:"#5E6873",green:"#2f7d52",greenDim:"#267A41",blue:"#4A5A9E",purple:"#055787",orange:"#B8722D",pink:"#C21F24",yellow:"#5E6E00",teal:"#267A41",red:"#C21F24",gold:"#6F8200",inputBg:"#F7F8F9",modalBg:"#FFFFFF",inset:"#F7F8F9",nav:"#FFFFFF",shadow:"0 1px 2px rgba(11,31,48,0.06), 0 10px 24px rgba(11,31,48,0.06)",shadowLoud:"0 12px 28px rgba(4,67,104,0.25)",rose:"#A81C21",roseFill:"#C21F24",roseTint:"#FDE8E8",roseLine:"#F6BDBE",roseSoft:"#7A1013",amber:"#8A4F0E",amberDot:"#C77A1E",amberTint:"#FDF1E1",amberLine:"#F3D3A6",tealText:"#267A41",tealDot:"#2F8F4E",tealTint:"#E2F3E7",tealLine:"#B5E0C2",goldText:"#4F5E00",goldTint:"#F7FCD8",violet:"#044368",violetDot:"#055787",violetTint:"#E3EFF8"};

export const ACCENTS = {
  light: {
    gold:     { acc: "#4F5E00", accDot: "#E2F74B", accTint: "#F5FBD0", accLine: "#D7EA62", accSolid: "#E2F74B", accOn: "#0B1F30" },
    violet:   { acc: "#044368", accDot: "#055787", accTint: "#DCEAF4", accLine: "#A9CBE3", accSolid: "#055787", accOn: "#FFFFFF" },
    teal:     { acc: "#267A41", accDot: "#2F8F4E", accTint: "#DDEFE2", accLine: "#A8D9B6", accSolid: "#267A41", accOn: "#FFFFFF" },
    hibiscus: { acc: "#B35A00", accDot: "#B35A00", accTint: "#FCE8D3", accLine: "#F5C08A", accSolid: "#B35A00", accOn: "#FFFFFF" },
    ink:      { acc: "#0B1F30", accDot: "#0B1F30", accTint: "#EBEDEF", accLine: "#CCCCCC", accSolid: "#0B1F30", accOn: "#FFFFFF" },
  },
  dark: {
    gold:     { acc: "#EDFF70", accDot: "#E2F74B", accTint: "#26300C", accLine: "#56661A", accSolid: "#E2F74B", accOn: "#0B1F30" },
    violet:   { acc: "#7FC1EE", accDot: "#2E7DB5", accTint: "#0E2E47", accLine: "#1F5A84", accSolid: "#055787", accOn: "#FFFFFF" },
    teal:     { acc: "#6FD49A", accDot: "#2F8F4E", accTint: "#12301F", accLine: "#22573A", accSolid: "#267A41", accOn: "#FFFFFF" },
    hibiscus: { acc: "#F7B267", accDot: "#F38B1C", accTint: "#33230F", accLine: "#6B4318", accSolid: "#B35A00", accOn: "#FFFFFF" },
    ink:      { acc: "#FFFFFF", accDot: "#FFFFFF", accTint: "#11304A", accLine: "#275170", accSolid: "#FFFFFF", accOn: "#0B1F30" },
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
