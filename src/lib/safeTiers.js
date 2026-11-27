
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

export const SEED_TIERS = [
  { name: "Tier 1", size: 250000, valuation_cap: 5000000, discount_pct: 20, mfn: true, close_by: null, opens: "First money in" },
  { name: "Tier 2", size: 250000, valuation_cap: 6000000, discount_pct: 15, mfn: false, close_by: null, opens: "After the first milestone" },
  { name: "Tier 3", size: 500000, valuation_cap: 8000000, discount_pct: 10, mfn: false, close_by: null, opens: "After the second milestone" },
];

const ENDS_AT_PRODUCTION = /ends when run 1 is (filled|made|produced)/i;
export function tracksProduction(tier, productionDate = null) {
  if (!tier) return false;
  return (!!productionDate && !!tier.close_by && String(tier.close_by).slice(0, 10) === String(productionDate).slice(0, 10))
    || ENDS_AT_PRODUCTION.test(String(tier.opens || ""));
}
export const closeByTentative = (tier, production) => !!production?.tentative && !!tier?.close_by && tracksProduction(tier, production.date);

const TERM_KEYS = ["valuation_cap", "discount_pct", "mfn"];

export function roundTiers(round) {
  const raw = round?.terms?.tiers;
  if (!Array.isArray(raw)) return [];
  let from = 0;
  return raw.filter((t) => t && typeof t === "object").map((t, i) => {
    const size = Math.max(0, num(t.size));
    const tier = {
      n: i + 1, name: String(t.name || `Tier ${i + 1}`), size,
      valuation_cap: t.valuation_cap == null || t.valuation_cap === "" ? null : num(t.valuation_cap),
      discount_pct: t.discount_pct == null || t.discount_pct === "" ? null : num(t.discount_pct),
      mfn: !!t.mfn, close_by: t.close_by || null, opens: t.opens || "",
      from, to: from + size,
    };
    from += size;
    return tier;
  });
}
export const hasTiers = (round) => roundTiers(round).length > 0;

export function tierOf(inv, tiers) {
  const n = Math.round(num(inv?.tier, 0));
  return n >= 1 ? tiers.find((t) => t.n === n) || null : null;
}

export function tieredTerms(parentTerms, tier, own) {
  const { tiers, ...base } = parentTerms && typeof parentTerms === "object" ? parentTerms : {};
  const out = { ...base };
  if (tier) for (const k of TERM_KEYS) if (tier[k] != null) out[k] = tier[k];
  return { ...out, ...(own && typeof own === "object" ? own : {}) };
}

const committedAmt = (i) => (i.status === "closed" ? num(i.actual_amount ?? i.expected_amount) : i.status === "committed" ? num(i.expected_amount) : 0);
const pipelineAmt = (i) => (["idea", "in_discussion"].includes(i.status) ? num(i.expected_amount) : 0);

export function tierFill(tiers, investors) {
  const out = tiers.map((t) => ({ ...t, committed: 0, pipeline: 0, count: 0 }));
  let loose = 0;
  for (const i of investors || []) {
    const t = tierOf(i, tiers);
    const c = committedAmt(i);
    if (t) {
      const o = out[t.n - 1];
      o.committed += c; o.pipeline += pipelineAmt(i);
      if (c || pipelineAmt(i)) o.count += 1;
    } else loose += c;
  }
  for (const o of out) {
    if (loose <= 0) break;
    const room = Math.max(0, o.size - o.committed);
    const take = Math.min(room, loose);
    o.committed += take; loose -= take;
  }
  if (loose > 0 && out.length) out[out.length - 1].committed += loose;
  return out.map((o) => ({ ...o, full: o.size > 0 && o.committed >= o.size }));
}

export function openTier(tiers, investors, today) {
  const filled = tierFill(tiers, investors);
  return filled.find((t) => !t.full && !(t.close_by && today && t.close_by < today)) || null;
}

export function tierDilution(tiers, flatCap) {
  const capped = tiers.filter((t) => t.valuation_cap > 0 && t.size > 0);
  const raised = capped.reduce((s, t) => s + t.size, 0);
  const pct = capped.reduce((s, t) => s + t.size / t.valuation_cap, 0) * 100;
  return {
    raised, pct,
    blendedCap: pct > 0 ? raised / (pct / 100) : null,
    flatPct: flatCap > 0 ? (raised / flatCap) * 100 : null,
  };
}
