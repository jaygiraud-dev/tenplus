import assert from "node:assert/strict";
import { render, splitKey, reconcile } from "../src/lib/deckRender.js";
import { cogsSplitPayload, unitEconomicsPayload } from "../src/lib/deckMetrics.js";

const data = {
  growth: { ws_vol_pct: 78.4, ws_rev_pct: 72, horizon_cans: 433398, horizon_revenue: 1757551, revenue_by_year: { 2027: 1745682 }, wholesale_doors: 466, trough_month: 21, max_cash_draw: 437052 },
  unit_economics: { msrp_per_can: 5.83, ltv_cac_base: 3.27, aov_cans: 7.4, cogs_by_tier: { 10000: 1.51 } },
  channels: { wholesale_per_can: 3.38, margin_pct: 63.2 },
};
const tpl = [
  '<span data-live="gr.ws_vol_pct%vol">79% vol</span>',
  '<b data-live="gr.ws_rev_pct%">70%</b>',
  '<i data-live="gr.horizon_cans#kcans">209K cans</i>',
  '<i data-live="gr.horizon_revenue$,">$1</i>',
  '<i data-live="gr.revenue_2027$m">$1.35M</i>',
  '<i data-live="gr.wholesale_doors#">200+</i>',
  '<i data-live="gr.trough_month@mon">Jan \'26</i>',
  '<i data-live="gr.max_cash_draw~$k">~$530K</i>',
  '<i data-live="ue.ltv_cac_base×">6.5×</i>',
  '<i data-live="ue.aov_cans#1">6</i>',
  '<i data-live="ue.cogs_by_tier.10000$">$1.00</i>',
  '<i data-live="ch.wholesale_summary">x</i>',
  '<i data-live="gr.nope$">fallback</i>',
].join("");
const { html, filled, missing } = render(tpl, data);
assert.equal(filled, 12);
assert.deepEqual(missing, ["gr.nope$"]);
for (const t of ["78% vol", ">72%<", "433K cans", "$1,757,551", "$1.75M", ">466<", "Sep '27", "~$437K", "3.3×", ">7.4<", "$1.51", "$3.38 · ~63%", ">fallback<"]) assert.ok(html.includes(t), t);
assert.equal(splitKey("gr.ws_vol_pct%vol").path, "gr.ws_vol_pct");
assert.equal(splitKey("ue.price_per_100mg$/100mg").path, "ue.price_per_100mg");
{
  const d = { unit_economics: { mfg_cogs_at_scale: 1.33, scale_run_size: 213334, entry_pack_cans: 4, entry_pack_total: 29.99, fee_pct: 3 },
              growth: { cogs_at_scale: 1.29, run_size_at_scale: 193350, ws_realized_per_can: 3.72, ws_contribution_at_scale: 2.3 } };
  const r = reconcile(d).growth;
  assert.equal(r.cogs_at_scale, 1.33); assert.equal(r.run_size_at_scale, 213334);
  assert.equal(r.ws_contribution_at_scale, 2.26); assert.equal(r.ws_margin_at_scale_pct, 61);
  const t = ["ue.p4_revenue$", "ue.p4_cogs$-", "ue.p4_fee$-", "ue.p4_contribution$", "ue.p4_margin%", "ue.p4_per_can$"].map((k) => `<i data-live="${k}">x</i>`).join("");
  const out = render(t, d).html;
  for (const v of [">$29.99<", ">–$5.32<", ">–$0.90<", ">$23.77<", ">79%<", ">$5.94<"]) assert.ok(out.includes(v), v);
}
{
  const sp = cogsSplitPayload({ ingredients: 0.8312, packaging: 0.3555, copack: 0.2971 });
  assert.deepEqual([sp.ingredients, sp.packaging, sp.copack], [0.831, 0.356, 0.297]);
  assert.equal(sp.ingredients_pct + sp.packaging_pct + sp.copack_pct, 100);
  assert.equal(cogsSplitPayload(null), null);
  const ue = unitEconomicsPayload({ packs: [], mfgPerCan: 1.65, msrpPerCan: 7.5, cogsByTier: { 24000: 1.59, 213334: 1.40 }, cogsSplitAtScale: { ingredients: 0.83, packaging: 0.36, copack: 0.29 } });
  assert.equal(ue.scale_run_size, 213334);
  const out = render('<i data-live="ue.cogs_split_at_scale.copack$">x</i> <i data-live="ue.scale_run_size#k">x</i> <i data-live="ue.cogs_by_tier.213334$">x</i>', { unit_economics: ue }).html;
  for (const v of [">$0.29<", ">213K<", ">$1.40<"]) assert.ok(out.includes(v), v);
}
console.log("deck-render: all tests passed");
