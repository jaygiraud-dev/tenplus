
export const KAVALACTONES = [
  { n: 1, key: "desmethoxyyangonin", label: "Desmethoxyyangonin", short: "DMY" },
  { n: 2, key: "dihydrokavain", label: "Dihydrokavain", short: "DHK" },
  { n: 3, key: "yangonin", label: "Yangonin", short: "Y" },
  { n: 4, key: "kalani", label: "Kalani", short: "K" },
  { n: 5, key: "dihydromethysticin", label: "Dihydromethysticin", short: "DHM" },
  { n: 6, key: "methysticin", label: "Methysticin", short: "M" },
];

const num = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export function chemotypeLabel(code) {
  const digits = String(code || "").replace(/[^1-6]/g, "");
  return digits ? digits.split("").join("-") : "";
}

export function chemotypeFrom(kl) {
  const rows = KAVALACTONES.map((k) => ({ n: k.n, v: num(kl?.[k.key]) })).filter((r) => r.v != null);
  if (rows.length < 3) return "";
  return rows.sort((a, b) => b.v - a.v || a.n - b.n).map((r) => r.n).join("");
}

export function kavalactoneRows(kl) {
  const rows = KAVALACTONES.map((k) => ({ ...k, pct: num(kl?.[k.key]) })).filter((r) => r.pct != null);
  const sum = rows.reduce((s, r) => s + r.pct, 0);
  return rows
    .sort((a, b) => b.pct - a.pct || a.n - b.n)
    .map(({ n, label, short, pct }) => ({ n, label, short, pct, share: sum > 0 ? Math.round((pct / sum) * 1000) / 10 : 0 }));
}

const isNd = (v) => /^\s*(nd|n\/d|not detected|absent)\b/i.test(String(v ?? ""));

export function panelLine(panel) {
  if (!panel || typeof panel !== "object") return "";
  const entries = Object.entries(panel).filter(([k, v]) => !/^spec|^limit/i.test(k) && v != null && typeof v !== "object");
  if (!entries.length) return "";
  if (entries.every(([, v]) => isNd(v))) return "all not detected";
  return entries.map(([k, v]) => `${k.replace(/_/g, " ")} ${v}`).join(" · ");
}

export function coaScope(row) {
  const s = [];
  if (row?.kavalactones || num(row?.total_kavalactones) != null) s.push("Potency");
  if (num(row?.flavokavain_a) != null || num(row?.flavokavain_b) != null) s.push("Flavokavains");
  if (row?.heavy_metals && panelLine(row.heavy_metals)) s.push("Heavy metals");
  if (row?.microbiological && panelLine(row.microbiological)) s.push("Micro");
  return s;
}

const isInhouse = (row) => /^in-?house/i.test(String(row?.source || ""));

export function sourceLabel(row) {
  const src = String(row?.source || "").trim();
  if (!src) return "Lab not stated";
  if (isInhouse(row)) return "Vendor's own COA";
  return src.split(/[,—(]/)[0].trim();
}

export function coaGroups(rows) {
  const byLot = new Map();
  for (const r of rows || []) {
    const lot = r.lot || "(no lot)";
    if (!byLot.has(lot)) byLot.set(lot, { lot, item_code: r.item_code || "", product: r.product || "", latest: "", rows: [] });
    const g = byLot.get(lot);
    g.rows.push(r);
    if (String(r.created_at || "") > g.latest) g.latest = String(r.created_at || "");
  }
  return [...byLot.values()]
    .sort((a, b) => b.latest.localeCompare(a.latest))
    .map(({ latest, ...g }) => ({
      ...g,
      rows: g.rows.sort((a, b) => (isInhouse(b) - isInhouse(a)) || String(a.created_at || "").localeCompare(String(b.created_at || ""))),
    }));
}

export function lotHeadline(group) {
  const codes = (group?.rows || []).map((r) => String(r.chemotype || chemotypeFrom(r.kavalactones) || "").replace(/[^1-6]/g, "")).filter(Boolean);
  const tops = [...new Set(codes.map((c) => c.slice(0, 3)))];
  const totals = (group?.rows || []).map((r) => num(r.total_kavalactones)).filter((v) => v != null);
  return {
    chemotype: tops.length === 1 ? chemotypeLabel(tops[0]) : "",
    agree: tops.length <= 1,
    fullAgree: new Set(codes).size <= 1,
    totals,
  };
}
