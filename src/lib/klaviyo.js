
export const REVISION = "2026-10-15";
export const SUBSCRIBED_METRIC = "Subscribed to List";
export const BACKFILL_DAYS = 60;
export const SYNC_DAYS = 7;

const DAY = 86400000;
export const ymd = (d) => String(d || "").slice(0, 10);
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };

export function lastDays(today, n) {
  const t = Date.parse(ymd(today) + "T00:00:00Z");
  return Array.from({ length: n }, (_, i) => new Date(t - (n - 1 - i) * DAY).toISOString().slice(0, 10));
}
export function rangeOf(days) {
  const last = Date.parse(days[days.length - 1] + "T00:00:00Z");
  return { start: `${days[0]}T00:00:00Z`, end: new Date(last + DAY).toISOString().replace(".000Z", "Z") };
}

export function pickList(lists = [], wantedId = "") {
  const rows = lists.map((l) => ({ id: l.id, name: l.attributes?.name ?? l.name ?? null, size: num(l.attributes?.profile_count ?? l.profile_count) }));
  if (wantedId) return rows.find((r) => r.id === wantedId) || { id: wantedId, name: null, size: null };
  return rows.filter((r) => r.size != null).sort((a, b) => b.size - a.size)[0] || null;
}

export function listIds(value = "") {
  return [...new Set(String(value || "").split(/[\s,]+/).map((x) => x.trim()).filter(Boolean))];
}

export function combineLists(rows = [], uniqueSize = null) {
  const got = rows.filter(Boolean);
  if (!got.length) return null;
  if (got.length === 1 && uniqueSize == null) return got[0];
  const sizes = got.map((r) => r.size);
  const sum = sizes.every((x) => x != null) ? sizes.reduce((a, b) => a + b, 0) : null;
  return { id: got.map((r) => r.id).join(","), name: got.map((r) => r.name || r.id).join(" + "), ids: got.map((r) => r.id), names: got.map((r) => r.name).filter(Boolean), size: uniqueSize ?? sum };
}

export function findMetricId(metrics = [], name = SUBSCRIBED_METRIC) {
  const m = metrics.find((x) => String(x.attributes?.name ?? x.name ?? "").toLowerCase() === name.toLowerCase());
  return m ? m.id : null;
}

export function aggregateBody(metricId, days) {
  const { start, end } = rangeOf(days);
  return {
    data: {
      type: "metric-aggregate",
      attributes: {
        metric_id: metricId, measurements: ["count"], interval: "day", page_size: 500, timezone: "UTC",
        filter: [`greater-or-equal(datetime,${start})`, `less-than(datetime,${end})`],
        by: ["List"],
      },
    },
  };
}

export function parseAggregate(json, list = {}) {
  const a = json?.data?.attributes || {};
  const dates = a.dates || [];
  const groups = a.data || [];
  const key = (s) => String(s ?? "").trim().toLowerCase();
  const want = [list.id, list.name, ...(list.ids || []), ...(list.names || [])].filter(Boolean).map(key);
  const hit = groups.filter((g) => (g.dimensions || []).some((d) => want.includes(key(d))));
  const use = hit.length ? hit : groups;
  const out = {};
  dates.forEach((d, i) => {
    out[ymd(d)] = use.reduce((s, g) => s + (num((g.measurements?.count || [])[i]) || 0), 0);
  });
  return out;
}

export function formSeriesBody(days) {
  const { start, end } = rangeOf(days);
  return {
    data: {
      type: "form-series-report",
      attributes: { statistics: ["viewed_form", "submits"], interval: "daily", timeframe: { start, end } },
    },
  };
}

export function parseFormSeries(json) {
  const a = json?.data?.attributes || {};
  const times = (a.date_times || []).map(ymd);
  const out = {};
  const add = (day, field, v) => { const n = num(v); if (n == null) return; (out[day] ||= { views: 0, submits: 0 })[field] += n; };
  for (const r of a.results || []) {
    for (const [stat, field] of [["viewed_form", "views"], ["submits", "submits"]]) {
      const s = r.statistics?.[stat];
      if (Array.isArray(s)) s.forEach((v, i) => times[i] && add(times[i], field, v));
      else if (s && typeof s === "object") for (const [d, v] of Object.entries(s)) add(ymd(d), field, v);
    }
  }
  return out;
}

export function dayRows({ days, list, listSize, subs = {}, forms = null, today, syncedAt }) {
  return days.map((day) => ({
    day, list_id: list?.id || null,
    list_size: day === ymd(today) ? listSize : null,
    new_subscribers: subs[day] ?? 0,
    form_views: forms ? (forms[day]?.views ?? 0) : null,
    form_submits: forms ? (forms[day]?.submits ?? 0) : null,
    synced_at: syncedAt,
  }));
}

export const statusRow = (state, message, at) => ({ state, message: String(message || "").slice(0, 300), at });
export const NOT_SET = "Klaviyo key not set (KLAVIYO_API_KEY in Netlify)";

export const WRITE_NOT_SET = "Klaviyo write key not set (KLAVIYO_WRITE_KEY in Netlify)";
export function profileUpsertBody({ email, first_name } = {}) {
  const attributes = { email: String(email || "").trim().toLowerCase() };
  if (first_name) attributes.first_name = String(first_name).trim();
  return { data: { type: "profile", attributes } };
}
export const profileIdFrom = (json) => (json && json.data && json.data.id) || null;
export const listAddBody = (ids = []) => ({ data: ids.filter(Boolean).map((id) => ({ type: "profile", id })) });
export const flowStatusFrom = (json) => (json && json.data && json.data.attributes && json.data.attributes.status) || null;
export const flowIsLive = (status) => String(status || "").toLowerCase() === "live";
