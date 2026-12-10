
export const CHANNEL_GROUPS = [
  { key: "kava",    label: "Kava bars & shops",       types: ["kava_bar", "kava_shop"],                         light: "#267A41", dark: "#2F8F4E" },
  { key: "onprem",  label: "Bars, restaurants & clubs", types: ["bar", "hotel_bar", "lifestyle_club", "lifestyle"], light: "#055787", dark: "#5FA8DA" },
  { key: "grocery", label: "Grocery",                 types: ["grocery"],                                       light: "#6F8200", dark: "#E2F74B" },
  { key: "liquor",  label: "Liquor & bottle shops",   types: ["liquor_store", "na_bottle_shop"],                light: "#B35A00", dark: "#C2416F" },
  { key: "smoke",   label: "Smoke, vape & kratom",    types: ["smoke_shop", "vape_shop", "kratom_shop"],        light: "#B8722D", dark: "#E39A4A" },
  { key: "other",   label: "Wellness & other",        types: [],                                                light: "#5E6873", dark: "#86909A" },
];
const BY_TYPE = Object.fromEntries(CHANNEL_GROUPS.flatMap((g) => g.types.map((t) => [t, g.key])));
export const GROUP_BY_KEY = Object.fromEntries(CHANNEL_GROUPS.map((g) => [g.key, g]));

export const channelOf = (accountType) => BY_TYPE[String(accountType || "")] || "other";

export const groupColor = (key, mode) => {
  const g = GROUP_BY_KEY[key] || GROUP_BY_KEY.other;
  return mode === "dark" ? g.dark : g.light;
};

export function channelCounts(accounts = []) {
  const n = {};
  for (const a of accounts || []) { const k = channelOf(a?.account_type); n[k] = (n[k] || 0) + 1; }
  const total = Object.values(n).reduce((s, v) => s + v, 0);
  return CHANNEL_GROUPS.filter((g) => n[g.key])
    .map((g) => ({ key: g.key, label: g.label, n: n[g.key], share: total ? n[g.key] / total : 0 }))
    .sort((a, b) => b.n - a.n || CHANNEL_GROUPS.indexOf(GROUP_BY_KEY[a.key]) - CHANNEL_GROUPS.indexOf(GROUP_BY_KEY[b.key]));
}

export function stateMix(accounts = [], top = 8) {
  const by = {};
  for (const a of accounts || []) {
    const st = String(a?.state || "").trim().toUpperCase();
    if (!st) continue;
    const k = channelOf(a?.account_type);
    (by[st] ||= {})[k] = (by[st][k] || 0) + 1;
  }
  const rows = Object.entries(by).map(([state, m]) => ({
    state,
    total: Object.values(m).reduce((s, v) => s + v, 0),
    parts: CHANNEL_GROUPS.map((g) => ({ key: g.key, n: m[g.key] || 0 })).filter((p) => p.n > 0),
  })).sort((a, b) => b.total - a.total || a.state.localeCompare(b.state));
  return { rows: rows.slice(0, Math.max(0, top)), states: rows.length };
}

export const pct = (x) => `${Math.round((Number(x) || 0) * 100)}%`;
