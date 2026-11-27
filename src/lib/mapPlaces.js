
export const LAYERS = {
  lux:  { label: "Lux parties",     short: "Lux",   color: "#D94E8F", help: "Lux party locations in 2026. Add from the Events screen or by hand." },
  kava:  { label: "Kava bars & head shops", short: "Kava", color: "#2F8F4E", help: "Doors to sell into. Seeded with the kava bars we know of; head shops are yours to add." },
  track: { label: "Race tracks",      short: "Track",  color: "#E0A030", help: "Road courses that run motorcycle track days." },
  rv:    { label: "RV parks",         short: "RV",     color: "#5B8DEF", help: "Where the TenPlus RV can base for a few nights near a cluster." },
  club:  { label: "Lifestyle clubs",  short: "Club",   color: "#8E5BEF", help: "Clubs to sell into next year." },
};
export const LAYER_KEYS = Object.keys(LAYERS);
export const STATUSES = { target: "Target", visited: "Visited", skip: "Skip" };

const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const R_MILES = 3958.8;
const rad = (d) => (d * Math.PI) / 180;

export function milesBetween(a, b) {
  const dLat = rad(num(b.lat) - num(a.lat)), dLng = rad(num(b.lng) - num(a.lng));
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(num(a.lat))) * Math.cos(rad(num(b.lat))) * Math.sin(dLng / 2) ** 2;
  return 2 * R_MILES * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function normPlace(p) {
  if (!p || typeof p !== "object") return null;
  if (p.lat == null || p.lng == null || p.lat === "" || p.lng === "") return null;
  const lat = Number(p.lat), lng = Number(p.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { ...p, lat, lng, layer: LAYERS[p.layer] ? p.layer : "kava", status: STATUSES[p.status] ? p.status : "target",
    name: p.name || "", city: p.city || "", state: p.state || "", notes: p.notes || "" };
}
export const normPlaces = (rows) => (rows || []).map(normPlace).filter(Boolean);

export function clusterPlaces(places, { radiusMiles = 150, layers = LAYER_KEYS, includeSkipped = false, minSize = 2 } = {}) {
  const on = new Set(layers);
  const pool = normPlaces(places).filter((p) => on.has(p.layer) && (includeSkipped || p.status !== "skip"));
  const n = pool.length;
  const near = pool.map((a) => pool.map((b) => milesBetween(a, b) <= radiusMiles));
  const taken = new Array(n).fill(false);
  const clusters = [];
  for (;;) {
    let best = -1, bestCount = 0;
    for (let i = 0; i < n; i++) {
      if (taken[i]) continue;
      let c = 0; for (let j = 0; j < n; j++) if (!taken[j] && near[i][j]) c++;
      if (c > bestCount) { best = i; bestCount = c; }
    }
    if (best < 0) break;
    const idx = []; for (let j = 0; j < n; j++) if (!taken[j] && near[best][j]) { idx.push(j); taken[j] = true; }
    const members = idx.map((j) => pool[j]);
    clusters.push(buildCluster(members));
  }
  return clusters.filter((c) => c.members.length >= minSize).sort((a, b) => b.members.length - a.members.length || b.layerCount - a.layerCount);
}

function buildCluster(members) {
  const lat = members.reduce((s, p) => s + p.lat, 0) / members.length;
  const lng = members.reduce((s, p) => s + p.lng, 0) / members.length;
  const byLayer = Object.fromEntries(LAYER_KEYS.map((k) => [k, 0]));
  for (const p of members) byLayer[p.layer]++;
  const centre = { lat, lng };
  let span = 0;
  for (const a of members) span = Math.max(span, milesBetween(centre, a));
  const cities = {}; for (const p of members) { const k = [p.city, p.state].filter(Boolean).join(", "); if (k) cities[k] = (cities[k] || 0) + 1; }
  const top = Object.entries(cities).sort((a, b) => b[1] - a[1])[0];
  const states = [...new Set(members.map((p) => p.state).filter(Boolean))];
  return {
    lat, lng, members, byLayer, layerCount: LAYER_KEYS.filter((k) => byLayer[k] > 0).length,
    radiusMiles: Math.round(span), label: top ? top[0] : states.join(" / "), states,
  };
}

export const clusterSummary = (c) => LAYER_KEYS.filter((k) => c.byLayer[k]).map((k) => `${c.byLayer[k]} ${LAYERS[k].short}`).join(" · ");

export const STATE_RE = /\b(A[LKZR]|C[AOT]|D[EC]|FL|GA|HI|I[DLNA]|K[SY]|LA|M[EDAINSOT]|N[EVHJMYCD]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[TA]|W[AVIY])\b/;
export const stateOf = (text) => (STATE_RE.exec(String(text || "").toUpperCase()) || [])[1] || "";

export function eventsNotOnMap(events, places) {
  const byEvent = new Set(places.map((p) => p.event_id).filter(Boolean));
  const byName = new Set(places.map((p) => (p.name || "").toLowerCase()));
  return (events || []).filter((e) => e && e.location && !byEvent.has(e.id) && !byName.has((e.name || "").toLowerCase()));
}
