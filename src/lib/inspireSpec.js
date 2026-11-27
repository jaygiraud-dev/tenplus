import { mlPerCan } from "./bom.js";

export const DECISIONS = [
  { key: "panel", label: "Panel type" },
  { key: "counsel", label: "Kratom regulatory counsel before the label is locked" },
  { key: "reverify_owner", label: "Who re-verifies the state rules each quarter" },
];
export const openDecisions = (decisions = {}) =>
  DECISIONS.filter((d) => decisions?.[d.key] == null || decisions[d.key] === "");

export function mitragynineChecks(spec, { skus = [], bom = [] } = {}) {
  const m = spec?.mitragynine;
  if (!m?.cost_code) return [];
  const pct = Number(m.extract_pct) || 0;
  const max = Number(m.max_mg_per_can) || null;
  return skus.map((s) => {
    const rows = bom.filter((r) => r.sku_id === s.id && r.cost_code === m.cost_code);
    if (!rows.length) return { sku: s, mg: null, max, tone: "amber", text: `No ${m.cost_code} in ${s.name}'s BOM` };
    const g = rows.reduce((t, r) => t + (Number(r.grams_per_100g) || 0) * mlPerCan(s), 0);
    const mg = Math.round(g * 1000 * (pct / 100) * 10) / 10;
    const over = max != null && mg > max + 0.05;
    return {
      sku: s, mg, max, tone: over ? "rose" : "teal",
      text: over ? `${mg} mg a can — over the ${max} mg ceiling; review before it goes further` : `${mg} mg a can${max != null ? ` (ceiling ${max} mg)` : ""}`,
    };
  });
}
