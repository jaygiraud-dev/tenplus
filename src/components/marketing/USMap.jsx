import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { LAYERS, LAYER_KEYS, STATUSES, normPlaces, clusterPlaces, clusterSummary, stateOf, eventsNotOnMap, milesBetween } from "../../lib/mapPlaces";
import MoreInfo from "../MoreInfo";


const US_BOUNDS = [[24.0, -125.5], [49.5, -66.5]];
const LS_LAYERS = "tenplus_usmap_layers", LS_RADIUS = "tenplus_usmap_radius";
const RADII = [50, 100, 150, 250, 400];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const loadLS = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } };
const saveLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

async function geocode(q) {
  const url = "https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=us,ca,mx&q=" + encodeURIComponent(q);
  const r = await fetch(url, { headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error("Geocoder returned " + r.status);
  const hits = await r.json();
  if (!hits?.length) return null;
  return { lat: Number(hits[0].lat), lng: Number(hits[0].lon), display: hits[0].display_name };
}

export default function USMap({ C, supabase }) {
  const isLight = C.bg?.startsWith("#F") || C.bg?.startsWith("#E");
  const [rows, setRows] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(null);
  const [on, setOn] = useState(() => loadLS(LS_LAYERS, Object.fromEntries(LAYER_KEYS.map((k) => [k, true]))));
  const [radius, setRadius] = useState(() => loadLS(LS_RADIUS, 150));
  const [showClusters, setShowClusters] = useState(true);
  const [tab, setTab] = useState("clusters");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState(null);
  const [placing, setPlacing] = useState(null);
  const [draft, setDraft] = useState({ layer: "kava", name: "", address: "", city: "", state: "", notes: "", lat: "", lng: "" });
  const [busy, setBusy] = useState(false);

  const mapEl = useRef(null), map = useRef(null), groups = useRef({}), clusterGroup = useRef(null), markers = useRef({});
  const placingRef = useRef(placing); placingRef.current = placing;

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      const [p, e] = await Promise.all([
        supabase.from("map_places").select("*").order("name"),
        supabase.from("events").select("id,name,event_date,location,audience_type"),
      ]);
      if (p.error) throw p.error;
      setRows(p.data || []); setEvents(e.data || []);
    } catch (e) { setErr(e?.message || "Could not load the map"); }
    setLoading(false);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => saveLS(LS_LAYERS, on), [on]);
  useEffect(() => saveLS(LS_RADIUS, radius), [radius]);

  const places = useMemo(() => normPlaces(rows), [rows]);
  const visible = useMemo(() => places.filter((p) => on[p.layer]), [places, on]);
  const counts = useMemo(() => Object.fromEntries(LAYER_KEYS.map((k) => [k, places.filter((p) => p.layer === k).length])), [places]);
  const clusters = useMemo(() => clusterPlaces(places, { radiusMiles: radius, layers: LAYER_KEYS.filter((k) => on[k]) }), [places, radius, on]);
  const pending = useMemo(() => eventsNotOnMap(events, places), [events, places]);
  const listed = useMemo(() => {
    const s = q.trim().toLowerCase();
    return visible.filter((p) => !s || [p.name, p.city, p.state, p.notes].join(" ").toLowerCase().includes(s))
      .sort((a, b) => a.state.localeCompare(b.state) || a.city.localeCompare(b.city) || a.name.localeCompare(b.name));
  }, [visible, q]);

  const patch = async (id, fields) => {
    setRows((p) => p.map((r) => (r.id === id ? { ...r, ...fields } : r)));
    const { error } = await supabase.from("map_places").update({ ...fields, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) setErr(error.message);
  };
  const remove = async (id) => {
    setRows((p) => p.filter((r) => r.id !== id)); if (selected === id) setSelected(null);
    const { error } = await supabase.from("map_places").delete().eq("id", id);
    if (error) setErr(error.message);
  };
  const insert = async (row) => {
    const { data, error } = await supabase.from("map_places").insert(row).select().single();
    if (error) { setErr(error.message); return null; }
    setRows((p) => [...p, data]); return data;
  };
  const addDraft = async () => {
    let lat = Number(draft.lat), lng = Number(draft.lng);
    if (!draft.name.trim()) { setErr("Give the place a name first."); return; }
    setBusy(true);
    try {
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || draft.lat === "" || draft.lng === "") {
        const hit = await geocode([draft.address, draft.city, draft.state].filter(Boolean).join(", ") || draft.name);
        if (!hit) { setErr("Couldn't find that address — add a city and state, or click the map to place it."); setBusy(false); return; }
        lat = hit.lat; lng = hit.lng;
      }
      const row = await insert({ layer: draft.layer, name: draft.name.trim(), address: draft.address || null, city: draft.city || "", state: draft.state || "", lat, lng, notes: draft.notes || null, source: draft.lat !== "" ? "manual" : "geocode" });
      if (row) { setDraft({ layer: draft.layer, name: "", address: "", city: "", state: "", notes: "", lat: "", lng: "" }); setSelected(row.id); flyTo(row); }
    } catch (e) { setErr(e?.message || "Geocoding failed"); }
    setBusy(false);
  };
  const addFromEvent = async (ev, layer) => {
    setBusy(true);
    try {
      const hit = await geocode(ev.location);
      if (!hit) { setErr(`Couldn't place "${ev.location}" — add it by hand on the Add tab.`); setBusy(false); return; }
      const row = await insert({ layer, name: ev.name, city: ev.location, state: stateOf(ev.location), lat: hit.lat, lng: hit.lng, notes: ev.event_date ? `Event ${ev.event_date}` : null, source: "events", event_id: ev.id });
      if (row) { setSelected(row.id); flyTo(row); }
    } catch (e) { setErr(e?.message || "Geocoding failed"); }
    setBusy(false);
  };

  useEffect(() => {
    if (map.current || !mapEl.current) return;
    const m = L.map(mapEl.current, { zoomControl: true, attributionControl: true, worldCopyJump: false });
    m.fitBounds(US_BOUNDS);
    L.tileLayer("https://{s}.basemaps.cartocdn.com/{style}/{z}/{x}/{y}{r}.png", {
      style: isLight ? "light_all" : "dark_all", subdomains: "abcd", maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
    }).addTo(m);
    for (const k of LAYER_KEYS) groups.current[k] = L.layerGroup().addTo(m);
    clusterGroup.current = L.layerGroup().addTo(m);
    m.on("click", (ev) => {
      const target = placingRef.current; if (!target) return;
      const { lat, lng } = ev.latlng;
      if (target === "new") setDraft((d) => ({ ...d, lat: lat.toFixed(5), lng: lng.toFixed(5) }));
      else patch(target, { lat, lng, source: "manual" });
      setPlacing(null);
    });
    map.current = m;
    return () => { m.remove(); map.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const m = map.current; if (!m) return;
    m.eachLayer((l) => { if (l instanceof L.TileLayer) l.setUrl(`https://{s}.basemaps.cartocdn.com/${isLight ? "light_all" : "dark_all"}/{z}/{x}/{y}{r}.png`); });
  }, [isLight]);

  const popupHtml = (p) => `<div style="font:12px/1.45 Inter,Inter,sans-serif;min-width:180px">
      <div style="font-size:9px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${LAYERS[p.layer].color}">${esc(LAYERS[p.layer].label)} · ${esc(STATUSES[p.status])}</div>
      <div style="font-weight:700;font-size:13px;margin:2px 0">${esc(p.name)}</div>
      <div style="opacity:.75">${esc([p.city, p.state].filter(Boolean).join(", "))}</div>
      ${p.notes ? `<div style="opacity:.75;margin-top:4px">${esc(p.notes)}</div>` : ""}
      ${p.url ? `<div style="margin-top:4px"><a href="${esc(p.url)}" target="_blank" rel="noreferrer">website ↗</a></div>` : ""}
    </div>`;

  useEffect(() => {
    const m = map.current; if (!m) return;
    for (const k of LAYER_KEYS) groups.current[k].clearLayers();
    markers.current = {};
    for (const p of places) {
      if (!on[p.layer]) continue;
      const col = LAYERS[p.layer].color;
      const mk = L.circleMarker([p.lat, p.lng], {
        radius: selected === p.id ? 9 : 6, color: isLight ? "#fff" : "#111", weight: 1.5, fillColor: col,
        fillOpacity: p.status === "skip" ? 0.25 : p.status === "visited" ? 0.55 : 0.9,
      }).bindPopup(popupHtml(p)).on("click", () => setSelected(p.id));
      mk.addTo(groups.current[p.layer]);
      markers.current[p.id] = mk;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, on, selected, isLight]);

  useEffect(() => {
    const g = clusterGroup.current; if (!g) return;
    g.clearLayers();
    if (!showClusters) return;
    clusters.slice(0, 12).forEach((c, i) => {
      L.circle([c.lat, c.lng], { radius: Math.max(c.radiusMiles, 15) * 1609.34, color: C.accent, weight: 1, opacity: 0.6, fillColor: C.accent, fillOpacity: 0.06, interactive: false }).addTo(g);
      L.marker([c.lat, c.lng], { interactive: false, icon: L.divIcon({ className: "", html: `<div style="font:700 10px Inter,Inter,sans-serif;color:${C.accent};text-shadow:0 0 3px ${isLight ? "#fff" : "#000"};white-space:nowrap;transform:translate(-50%,-50%)">#${i + 1} · ${c.members.length}</div>`, iconSize: [0, 0] }) }).addTo(g);
    });
  }, [clusters, showClusters, C.accent, isLight]);

  const flyTo = (p) => { map.current?.flyTo([p.lat, p.lng], Math.max(map.current.getZoom(), 9), { duration: 0.6 }); setTimeout(() => markers.current[p.id]?.openPopup(), 700); };
  const fitCluster = (c) => { map.current?.fitBounds(L.latLngBounds(c.members.map((p) => [p.lat, p.lng])).pad(0.25)); };

  const bP = { padding: "5px 12px", background: C.accent, color: C.bg, border: "none", borderRadius: 4, cursor: "pointer", fontSize: 13, fontWeight: 600 };
  const bG = { padding: "4px 10px", background: "transparent", color: C.muted, border: "1px solid " + C.borderLight, borderRadius: 4, cursor: "pointer", fontSize: 12.5, fontWeight: 600 };
  const iS = { padding: "5px 8px", background: C.inputBg, border: "1px solid " + C.borderLight, borderRadius: 4, color: C.text, fontSize: 13.5, fontFamily: "inherit", outline: "none", boxSizing: "border-box", width: "100%" };
  const lbl = { fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 3 };
  const mono = { fontFamily: "'JetBrains Mono', monospace" };
  const sel = places.find((p) => p.id === selected) || null;

  return (
    <div style={{ padding: "16px 20px 20px", display: "flex", flexDirection: "column", height: "calc(100vh - 70px)", boxSizing: "border-box" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8, flexWrap: "wrap" }}>
        <div style={{ fontSize: 16, fontWeight: 700 }}>US Map</div>
        <div style={{ fontSize: 13, color: C.muted }}>{visible.length} of {places.length} places on · {clusters.length} clusters within {radius} mi</div>
        <div style={{ flex: 1 }} />
        {LAYER_KEYS.map((k) => (
          <button key={k} onClick={() => setOn((p) => ({ ...p, [k]: !p[k] }))} title={LAYERS[k].help}
            style={{ ...bG, display: "flex", alignItems: "center", gap: 6, color: on[k] ? C.text : C.muted, borderColor: on[k] ? LAYERS[k].color : C.borderLight, opacity: on[k] ? 1 : 0.6 }}>
            <span style={{ width: 9, height: 9, borderRadius: 5, background: LAYERS[k].color, opacity: on[k] ? 1 : 0.35, display: "inline-block" }} />
            {LAYERS[k].label} <span style={{ ...mono, fontSize: 12, opacity: 0.7 }}>{counts[k]}</span>
          </button>
        ))}
        <button onClick={load} style={bG}>↻</button>
      </div>

      {err && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 10px", border: "1px solid " + C.red + "66", borderRadius: 6, marginBottom: 8, fontSize: 13.5, color: C.red }}>
          <span style={{ flex: 1 }}>{err}</span>
          <button onClick={() => setErr(null)} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14 }}>✕</button>
        </div>
      )}
      {placing && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 10px", border: "1px solid " + C.accent + "88", borderRadius: 6, marginBottom: 8, fontSize: 13.5 }}>
          <span style={{ flex: 1 }}>Click the map to {placing === "new" ? "place the new entry" : "move " + (sel?.name || "the place")}.</span>
          <button onClick={() => setPlacing(null)} style={bG}>Cancel</button>
        </div>
      )}

      <div style={{ display: "flex", gap: 12, flex: 1, minHeight: 420 }}>
        <div ref={mapEl} style={{ flex: 1, borderRadius: 8, border: "1px solid " + C.border, overflow: "hidden", cursor: placing ? "crosshair" : undefined, background: C.card }} />

        <div style={{ width: 340, display: "flex", flexDirection: "column", background: C.card, border: "1px solid " + C.border, borderRadius: 8, overflow: "hidden" }}>
          <div style={{ display: "flex", borderBottom: "1px solid " + C.border }}>
            {[["clusters", "Clusters"], ["places", `Places · ${listed.length}`], ["add", pending.length ? `Add · ${pending.length} from Events` : "Add"]].map(([k, l]) => (
              <button key={k} onClick={() => setTab(k)} style={{ flex: 1, padding: "8px 6px", background: "none", border: "none", borderBottom: "2px solid " + (tab === k ? C.accent : "transparent"), color: tab === k ? C.text : C.muted, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>{l}</button>
            ))}
          </div>

          <div style={{ flex: 1, overflowY: "auto", padding: 10 }}>
            {loading && <div style={{ fontSize: 13.5, color: C.muted }}>Loading places…</div>}

            {tab === "clusters" && !loading && (<>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
                <span style={lbl}>Within</span>
                {RADII.map((r) => <button key={r} onClick={() => setRadius(r)} style={{ ...bG, padding: "2px 8px", color: radius === r ? C.text : C.muted, borderColor: radius === r ? C.accent : C.borderLight }}>{r} mi</button>)}
                <label style={{ marginLeft: "auto", fontSize: 12.5, color: C.muted, display: "flex", alignItems: "center", gap: 4 }}><input type="checkbox" checked={showClusters} onChange={(e) => setShowClusters(e.target.checked)} /> rings</label>
              </div>
              <MoreInfo style={{ fontSize: 12.5, color: C.muted, lineHeight: 1.5, marginBottom: 8 }}>Areas with the most places across the layers that are on, biggest first. Click one to zoom to it. Turn layers off to see how the ranking changes.</MoreInfo>
              {clusters.length === 0 && <div style={{ fontSize: 13.5, color: C.muted }}>No two places within {radius} miles on the layers that are on.</div>}
              {clusters.map((c, i) => (
                <div key={i} onClick={() => fitCluster(c)} style={{ border: "1px solid " + C.border, borderRadius: 6, padding: "7px 9px", marginBottom: 6, cursor: "pointer", background: C.bg }}>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                    <span style={{ ...mono, fontSize: 12, color: C.accent, fontWeight: 700 }}>#{i + 1}</span>
                    <span style={{ fontWeight: 700, fontSize: 13.5, flex: 1 }}>{c.label}</span>
                    <span style={{ ...mono, fontSize: 13.5, fontWeight: 700 }}>{c.members.length}</span>
                  </div>
                  <div style={{ display: "flex", gap: 6, marginTop: 4, flexWrap: "wrap" }}>
                    {LAYER_KEYS.filter((k) => c.byLayer[k]).map((k) => (
                      <span key={k} style={{ fontSize: 12, color: LAYERS[k].color, fontWeight: 700 }}>{c.byLayer[k]} {LAYERS[k].short}</span>
                    ))}
                    <span style={{ fontSize: 12, color: C.muted, marginLeft: "auto" }}>{c.radiusMiles} mi across · {c.states.join(" / ")}</span>
                  </div>
                </div>
              ))}
            </>)}

            {tab === "places" && !loading && (<>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="search name, city, state, notes" style={{ ...iS, marginBottom: 8 }} />
              {sel && (
                <PlaceEditor p={sel} C={C} iS={iS} lbl={lbl} bG={bG} mono={mono} onPatch={(f) => patch(sel.id, f)} onDelete={() => remove(sel.id)}
                  onPlace={() => setPlacing(sel.id)} onClose={() => setSelected(null)} onFly={() => flyTo(sel)} />
              )}
              {listed.map((p) => (
                <div key={p.id} onClick={() => { setSelected(p.id); flyTo(p); }}
                  style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 6px", borderRadius: 4, cursor: "pointer", background: selected === p.id ? C.bg : "transparent", opacity: p.status === "skip" ? 0.5 : 1 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 4, background: LAYERS[p.layer].color, flexShrink: 0 }} />
                  <span style={{ flex: 1, fontSize: 13.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</span>
                  <span style={{ fontSize: 12, color: C.muted, whiteSpace: "nowrap" }}>{[p.city, p.state].filter(Boolean).join(", ")}</span>
                </div>
              ))}
              {listed.length === 0 && <div style={{ fontSize: 13.5, color: C.muted }}>Nothing on the layers that are on{q ? " matches that" : ""}.</div>}
            </>)}

            {tab === "add" && !loading && (<>
              {pending.length > 0 && (
                <div style={{ marginBottom: 12 }}>
                  <div style={lbl}>From the Events screen · not on the map yet</div>
                  {pending.map((ev) => (
                    <div key={ev.id} style={{ display: "flex", alignItems: "center", gap: 6, padding: "5px 0", borderBottom: "1px solid " + C.border, fontSize: 13 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{ev.name}</div>
                        <div style={{ color: C.muted, fontSize: 12 }}>{ev.event_date} · {ev.location}</div>
                      </div>
                      <button disabled={busy} onClick={() => addFromEvent(ev, /lux/i.test(ev.name) || ev.audience_type === "lifestyle_enm" ? "lux" : "kava")} style={bG} title="Geocode the location and add it">+ {/lux/i.test(ev.name) || ev.audience_type === "lifestyle_enm" ? "Lux" : "Kava"}</button>
                    </div>
                  ))}
                </div>
              )}
              <div style={lbl}>New place</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                <div style={{ gridColumn: "1 / -1" }}>
                  <select value={draft.layer} onChange={(e) => setDraft((d) => ({ ...d, layer: e.target.value }))} style={{ ...iS, color: LAYERS[draft.layer].color, fontWeight: 700 }}>
                    {LAYER_KEYS.map((k) => <option key={k} value={k}>{LAYERS[k].label}</option>)}
                  </select>
                </div>
                <input value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} placeholder="name" style={{ ...iS, gridColumn: "1 / -1" }} />
                <input value={draft.address} onChange={(e) => setDraft((d) => ({ ...d, address: e.target.value }))} placeholder="street address (optional)" style={{ ...iS, gridColumn: "1 / -1" }} />
                <input value={draft.city} onChange={(e) => setDraft((d) => ({ ...d, city: e.target.value }))} placeholder="city" style={iS} />
                <input value={draft.state} onChange={(e) => setDraft((d) => ({ ...d, state: e.target.value.toUpperCase().slice(0, 2) }))} placeholder="ST" style={iS} />
                <input value={draft.lat} onChange={(e) => setDraft((d) => ({ ...d, lat: e.target.value }))} placeholder="lat (or leave blank)" style={{ ...iS, ...mono }} />
                <input value={draft.lng} onChange={(e) => setDraft((d) => ({ ...d, lng: e.target.value }))} placeholder="lng" style={{ ...iS, ...mono }} />
                <input value={draft.notes} onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))} placeholder="notes" style={{ ...iS, gridColumn: "1 / -1" }} />
              </div>
              <div style={{ display: "flex", gap: 6, marginTop: 8, alignItems: "center" }}>
                <button disabled={busy} onClick={addDraft} style={bP}>{busy ? "Working…" : draft.lat !== "" ? "Add" : "Find & add"}</button>
                <button onClick={() => setPlacing("new")} style={bG}>Click map to place</button>
              </div>
              <MoreInfo style={{ fontSize: 12, color: C.muted, marginTop: 8, lineHeight: 1.5 }}>Blank coordinates are looked up from the address, city and state through OpenStreetMap. Or paste a list: one place per line as <span style={mono}>name, city, ST</span>.</MoreInfo>
              <BulkAdd C={C} iS={iS} bG={bG} layer={draft.layer} busy={busy} setBusy={setBusy} setErr={setErr} insert={insert} />
            </>)}
          </div>
        </div>
      </div>
    </div>
  );
}

function PlaceEditor({ p, C, iS, lbl, bG, mono, onPatch, onDelete, onPlace, onClose, onFly }) {
  const [d, setD] = useState(p);
  useEffect(() => { setD(p); }, [p.id, p.lat, p.lng]);
  const field = (k, extra = {}) => ({ value: d[k] ?? "", onChange: (e) => setD((x) => ({ ...x, [k]: e.target.value })), onBlur: () => { if ((d[k] ?? "") !== (p[k] ?? "")) onPatch({ [k]: d[k] === "" ? null : d[k] }); }, style: { ...iS, ...extra } });
  return (
    <div style={{ border: "1px solid " + LAYERS[p.layer].color + "88", borderRadius: 6, padding: 10, marginBottom: 10, background: C.bg }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
        <select value={d.layer} onChange={(e) => { setD((x) => ({ ...x, layer: e.target.value })); onPatch({ layer: e.target.value }); }} style={{ ...iS, width: "auto", color: LAYERS[d.layer].color, fontWeight: 700 }}>
          {LAYER_KEYS.map((k) => <option key={k} value={k}>{LAYERS[k].label}</option>)}
        </select>
        <select value={d.status} onChange={(e) => { setD((x) => ({ ...x, status: e.target.value })); onPatch({ status: e.target.value }); }} style={{ ...iS, width: "auto" }}>
          {Object.entries(STATUSES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <div style={{ flex: 1 }} />
        <button onClick={onClose} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14.5 }}>✕</button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
        <input {...field("name", { gridColumn: "1 / -1", fontWeight: 700 })} placeholder="name" />
        <input {...field("city")} placeholder="city" />
        <input {...field("state")} placeholder="ST" />
        <input {...field("address", { gridColumn: "1 / -1" })} placeholder="address" />
        <input {...field("url", { gridColumn: "1 / -1" })} placeholder="website" />
        <textarea {...field("notes", { gridColumn: "1 / -1", resize: "vertical" })} rows={2} placeholder="notes" />
      </div>
      <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 8, fontSize: 12, color: C.muted }}>
        <span style={mono}>{Number(p.lat).toFixed(3)}, {Number(p.lng).toFixed(3)}</span>
        <span>· {p.source}</span>
        <div style={{ flex: 1 }} />
        <button onClick={onFly} style={bG}>Go to</button>
        <button onClick={onPlace} style={bG} title="Then click the map where it really is">Move</button>
        <button onClick={() => { if (window.confirm(`Delete ${p.name}?`)) onDelete(); }} style={{ ...bG, color: C.red, borderColor: C.red + "66" }}>Delete</button>
      </div>
    </div>
  );
}

function BulkAdd({ C, iS, bG, layer, busy, setBusy, setErr, insert }) {
  const [text, setText] = useState("");
  const [log, setLog] = useState([]);
  const run = async () => {
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return;
    setBusy(true); setLog([]);
    for (const line of lines) {
      const [name, city, state] = line.split(",").map((s) => s.trim());
      try {
        const hit = await geocode([name, city, state].filter(Boolean).join(", "));
        const hit2 = hit || (city ? await geocode([city, state].filter(Boolean).join(", ")) : null);
        if (!hit2) { setLog((p) => [...p, `✕ ${name}: not found`]); continue; }
        const row = await insert({ layer, name, city: city || "", state: (state || "").toUpperCase().slice(0, 2), lat: hit2.lat, lng: hit2.lng, source: "geocode", notes: hit ? null : "Placed at the city — move it to the door" });
        setLog((p) => [...p, `${row ? "✓" : "✕"} ${name}${hit ? "" : " (city centre)"}`]);
        await new Promise((r) => setTimeout(r, 1100));
      } catch (e) { setLog((p) => [...p, `✕ ${name}: ${e?.message || "failed"}`]); setErr(e?.message || "Geocoding failed"); }
    }
    setText(""); setBusy(false);
  };
  return (
    <div style={{ marginTop: 8 }}>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder={"Kava Culture, Tallahassee, FL\nThe Rootline Kava Bar, Boulder, CO"} style={{ ...iS, resize: "vertical", fontFamily: "'JetBrains Mono', monospace", fontSize: 12.5 }} />
      <div style={{ display: "flex", gap: 6, marginTop: 6, alignItems: "center" }}>
        <button disabled={busy || !text.trim()} onClick={run} style={bG}>{busy ? "Adding…" : `Add ${text.split("\n").filter((l) => l.trim()).length || ""} to ${LAYERS[layer].short}`}</button>
      </div>
      {log.length > 0 && <div style={{ fontSize: 12, color: C.muted, marginTop: 6, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{log.join("\n")}</div>}
    </div>
  );
}
