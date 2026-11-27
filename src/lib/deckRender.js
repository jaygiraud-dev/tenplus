
export const SECTIONS = { ue: "unit_economics", ch: "channels", gr: "growth" };

const money = (n, dp = 2) =>
  "$" + Number(n).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
const commas = (n) => Math.round(Number(n)).toLocaleString("en-US");

export const FORMATS = [
  ["$/100mg", (v) => `${money(v)} / 100mg`],
  ["#kcans", (v) => `${Math.round(v / 1000)}K cans`],
  ["#k", (v) => `${Math.round(v / 1000)}K`],
  ["#ord", (v) => `${Number(v).toFixed(2)} ord`],
  ["#2", (v) => Number(v).toFixed(2)],
  ["#1", (v) => Number(v).toFixed(1)],
  ["#,", (v) => commas(v)],
  ["×", (v) => `${Number(v).toFixed(1)}×`],
  ["$/can", (v) => `${money(v)}/can`],
  ["%vol", (v) => `${Math.round(v)}% vol`],
  ["~$k", (v) => `~$${Math.round(v / 1000)}K`],
  ["$pk", (v) => `12-pk $${Math.round(v)}`],
  ["~%", (v) => `~${Math.round(v)}%`],
  ["$-", (v) => `–${money(v)}`],
  ["$,", (v) => "$" + commas(v)],
  ["$k", (v) => `$${Math.round(v / 1000)}K`],
  ["$m", (v) => `$${(v / 1e6).toFixed(v >= 1e6 && v % 1e6 === 0 ? 0 : 2).replace(/\.00$/, "")}M`],
  ["$", (v) => money(v)],
  ["%", (v) => `${Math.round(v)}%`],
  ["@mon", (v) => { const m = Math.round(v); return `${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][(m - 1) % 12]} '${String(26 + Math.floor((m - 1) / 12))}`; }],
  ["#", (v) => String(v)],
];

export function splitKey(raw) {
  for (const [tok, fn] of FORMATS) {
    if (raw.endsWith(tok)) return { path: raw.slice(0, -tok.length), fmt: fn };
  }
  return { path: raw, fmt: (v) => String(v) };
}

export function resolve(data, path) {
  const [abbr, ...rest] = path.split(".");
  const section = data[SECTIONS[abbr] || abbr];
  if (!section) return undefined;
  const year = rest[0] && rest[0].match(/^revenue_(\d{4})$/);
  if (year) return section.revenue_by_year?.[year[1]];
  let cur = section;
  for (const k of rest) {
    if (cur == null) return undefined;
    cur = cur[k];
  }
  return cur;
}

export function composite(key, data) {
  if (key.startsWith("ue.p4_")) {
    const p = pack4(data.unit_economics);
    if (!p) return undefined;
    const f = { p4_revenue$: money(p.rev), "p4_cogs$-": `–${money(p.cogs)}`, "p4_fee$-": `–${money(p.fee)}`, p4_contribution$: money(p.contrib), "p4_margin%": `${Math.round(p.pct)}%`, p4_per_can$: money(p.contrib / 4) };
    return f[key.slice(3)];
  }
  if (key === "ch.wholesale_summary") {
    const c = data.channels;
    if (!c || c.wholesale_per_can == null || c.margin_pct == null) return undefined;
    return `${money(c.wholesale_per_can)} · ~${Math.round(c.margin_pct)}%`;
  }
  return undefined;
}

function pack4(u) {
  if (!u || u.mfg_cogs_at_scale == null) return null;
  const rev = u.entry_pack_cans === 4 && u.entry_pack_total ? Number(u.entry_pack_total) : u.price_4pack_per_can != null ? 4 * Number(u.price_4pack_per_can) : null;
  if (!rev) return null;
  const cogs = 4 * Number(u.mfg_cogs_at_scale), fee = rev * (Number(u.fee_pct ?? 3) / 100), contrib = rev - cogs - fee;
  return { rev, cogs, fee, contrib, pct: (contrib / rev) * 100 };
}

export function reconcile(data) {
  const u = data?.unit_economics, g = data?.growth;
  if (!u || !g || u.mfg_cogs_at_scale == null || g.cogs_at_scale == null) return data;
  const delta = Number(u.mfg_cogs_at_scale) - Number(g.cogs_at_scale);
  const ws = g.ws_contribution_at_scale != null ? Math.round((g.ws_contribution_at_scale - delta) * 100) / 100 : null;
  return {
    ...data,
    growth: {
      ...g,
      cogs_at_scale: u.mfg_cogs_at_scale,
      run_size_at_scale: u.scale_run_size ?? g.run_size_at_scale,
      ws_contribution_at_scale: ws,
      ws_margin_at_scale_pct: ws != null && g.ws_realized_per_can ? Math.round((ws / g.ws_realized_per_can) * 100) : g.ws_margin_at_scale_pct,
    },
  };
}

const escapeHtml = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function render(template, data) {
  const d = reconcile(data || {});
  let filled = 0;
  const missing = [];
  const html = template.replace(
    /(<([a-z]+)\s+data-live="([^"]+)"[^>]*>)([\s\S]*?)(<\/\2>)/g,
    (m, open, _tag, key, inner, close) => {
      let out = composite(key, d);
      if (out === undefined) {
        const { path, fmt } = splitKey(key);
        const v = resolve(d, path);
        if (v == null || v === "" || Number.isNaN(v)) { missing.push(key); return m; }
        out = fmt(v);
      }
      filled++;
      return open + escapeHtml(out) + close;
    }
  );
  return { html, filled, missing };
}
