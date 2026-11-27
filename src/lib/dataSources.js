
const DAY = 86400000;
const ms = (d) => Date.parse(d);
const ymd = (d) => String(d || "").slice(0, 10);
export const FRESH_DAYS = { sync: 1, order: 7, spend: 3, daily: 2, weekly: 8 };

const ago = (t, today) => {
  const d = Math.floor((ms(today) - t) / DAY);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
};

function contentCheck(data, today) {
  const r = dailyCheck("contentResults", "contentResultsStatus", "contentResultsMissing", null, FRESH_DAYS.weekly)(data, today);
  if (r.state !== "missing" || /migration/.test(r.detail || "")) return r;
  if (!(data.contentResults || []).length) return { state: "later", detail: "Claude pulls these each week through Metricool" };
  return r;
}

function socialCheck(data, today) {
  const r = dailyCheck("social", null, "socialMissing", null, FRESH_DAYS.weekly)(data, today);
  const days = (data.social || []).map((x) => ymd(x.day)).filter(Boolean).sort();
  const last = days.length ? days[days.length - 1] : null;
  const through = last ? new Date(last + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : null;
  if (r.state === "live") return { state: "live", detail: `Weekly pull (Fridays) · covers through ${through}` };
  if (r.state === "stale") return { state: "stale", detail: `Weekly pull (Fridays) · last covers ${through}` };
  if (r.state === "missing" && /migration/.test(r.detail || "")) return r;
  return { state: "later", detail: "Weekly pull (Fridays): Claude reads Metricool in the content review" };
}

function dailyCheck(rowsKey, statusKey, missingKey, detailLive, fresh = FRESH_DAYS.daily) {
  return (data, today) => {
    const rows = data[rowsKey] || [];
    const days = rows.map((r) => ms(ymd(r.day) + "T00:00:00Z")).filter((t) => !Number.isNaN(t));
    const newest = days.length ? Math.max(...days) : NaN;
    const age = Number.isNaN(newest) ? Infinity : Math.floor((ms(ymd(today) + "T00:00:00Z") - newest) / DAY);
    if (age <= fresh) return { state: "live", detail: `Newest day ${ago(newest, today)}${detailLive ? detailLive(rows) : ""}` };
    if (data[missingKey]) return { state: "missing", detail: "Table not created yet (migration not run)" };
    const st = data[statusKey];
    if (st && (st.state === "not_configured" || st.state === "unavailable")) return { state: "missing", detail: st.message };
    if (st && st.state === "error") return { state: Number.isFinite(age) ? "stale" : "missing", detail: `Last sync failed: ${st.message}` };
    if (Number.isFinite(age)) return { state: "stale", detail: `Newest day ${ago(newest, today)}` };
    return { state: "missing", detail: "Not synced yet" };
  };
}
const listNow = (rows) => {
  const sized = rows.filter((r) => r.list_size != null).sort((a, b) => (ymd(a.day) < ymd(b.day) ? 1 : -1));
  return sized.length ? ` · ${Number(sized[0].list_size).toLocaleString("en-US")} on the list` : "";
};

export const SOURCES = [
  {
    key: "shopify", label: "Shopify orders", feeds: "First-time buyers, repeats, subscriptions, pack mix, cost per first order", headline: false,
    check: (data, today) => {
      const wm = data.shopifySyncedAt ? ms(data.shopifySyncedAt) : NaN;
      if (!Number.isNaN(wm)) {
        return ms(today) - wm <= FRESH_DAYS.sync * DAY ? { state: "live", detail: `Synced ${ago(wm, today)}` } : { state: "stale", detail: `Last sync ${ago(wm, today)}` };
      }
      const times = (data.orders || []).map((o) => ms(o.created_at)).filter((t) => !Number.isNaN(t));
      if (!times.length) return { state: "missing", detail: "Not synced yet" };
      const newest = Math.max(...times);
      return ms(today) - newest <= FRESH_DAYS.order * DAY ? { state: "live", detail: `Newest order ${ago(newest, today)}` } : { state: "stale", detail: `Newest order ${ago(newest, today)}` };
    },
  },
  {
    key: "adspend", label: "Meta + Google ad spend", feeds: "Cost per first order (paid)", headline: false,
    check: (data, today) => {
      const from = ymd(new Date(ms(today) - FRESH_DAYS.spend * DAY).toISOString());
      const recent = (data.spend || []).filter((s) => ymd(s.date) >= from);
      return recent.length ? { state: "live", detail: `${recent.length} spend row${recent.length === 1 ? "" : "s"} in the last 3 days` } : { state: "stale", detail: "No recent spend rows" };
    },
  },
  { key: "tiktok", label: "TikTok ad spend", feeds: "Cost per first order (paid)", headline: false, check: () => ({ state: "missing", detail: "No integration" }) },
  { key: "klaviyo", label: "Klaviyo", feeds: "Email list growth, signup rate", headline: true, blocks: "email list growth", check: dailyCheck("klaviyo", "klaviyoStatus", "klaviyoMissing", listNow) },
  { key: "sessions", label: "Store sessions and QR scans (Shopify analytics)", feeds: "Visits, signup rate, QR scans, traffic by source", headline: false, check: dailyCheck("sessions", "sessionsStatus", "sessionsMissing") },
  { key: "content", label: "Content results (Metricool)", feeds: "Views, reach, saves and shares for posted reels and TikToks", headline: false, check: contentCheck },
  { key: "social", label: "Social (Metricool)", feeds: "Video views, reach, shares, followers by platform", headline: false, check: socialCheck },
  { key: "distributor", label: "Distributor report (Rolling Revenue)", feeds: "Retail first orders and reorders, starter-pack cases", headline: false,
    check: () => ({ state: "later", detail: "Until then, retail comes from Retail › Accounts" }) },
];

export function sourceStatus(data = {}, today = new Date().toISOString()) {
  return SOURCES.map(({ check, ...s }) => ({ ...s, ...check(data, today) }));
}

export const STATE_TONE = { live: "teal", stale: "amber", missing: "amber", later: null };
export const STATE_LABEL = { live: "Live", stale: "Gone quiet", missing: "Missing", later: "Later" };
