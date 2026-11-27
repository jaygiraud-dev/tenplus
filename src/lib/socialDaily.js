export const BRANDS = { instagram: 6462128, tiktok: 6462234, youtube: 6462234 };
export const COLS = ["views", "reach", "interactions", "shares", "saves", "followers", "followers_gained", "followers_lost", "posts"];
const intOrNull = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)));

export function normaliseSocial(input, now = new Date().toISOString()) {
  const list = Array.isArray(input) ? input : Array.isArray(input?.rows) ? input.rows : [];
  const rows = new Map(), errors = [];
  list.forEach((r, i) => {
    const day = String(r?.day || "").slice(0, 10), platform = String(r?.platform || "").toLowerCase();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) return errors.push(`row ${i + 1}: day must be YYYY-MM-DD`);
    if (!BRANDS[platform]) return errors.push(`row ${i + 1}: platform must be instagram, tiktok or youtube`);
    const brand_id = r.brand_id == null ? BRANDS[platform] : Number(r.brand_id);
    if (!Number.isInteger(brand_id)) return errors.push(`row ${i + 1}: brand_id must be a number`);
    const o = { day, brand_id, platform, source: r.source ? String(r.source).slice(0, 40) : "metricool_weekly", updated_at: now };
    for (const c of COLS) o[c] = intOrNull(r[c]);
    rows.set(`${day}|${brand_id}|${platform}`, o);
  });
  return { rows: [...rows.values()], errors };
}
