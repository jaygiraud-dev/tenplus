import { useMemo, useState } from "react";
import MoreInfo from "../MoreInfo";


const MONO = "JetBrains Mono, monospace";

const L = {
  input:  { c: "#C77F0A", label: "Inputs — what you enter" },
  engine: { c: "#1D9BB0", label: "Engines — where the math happens" },
  output: { c: "#9B5FD0", label: "Outputs — what you read & send" },
  gtm:    { c: "#D7262B", label: "Go-to-market & execution" },
};

const W = 1280, H = 840, CX = 640, CY = 420;
const AREA_X = { left: 430, right: 850 }, LEAF_X = { left: 208, right: 1072 };
const BAND_Y = [168, 420, 672];
const AREA_W = 190, AREA_H = 46, LEAF_W = 196, LEAF_H = 32, LEAF_PITCH = 39;

const AREAS = [
  { id: "vendors", side: "left", band: 0, layer: "input", title: "Vendors & costs", sub: "Operations › Vendors", leaves: [
    { t: "Vendor records · docs · comms", s: "suppliers blob" },
    { t: "Ingredient prices · MOQ tiers", s: "vendor_prices · bom_items" },
    { t: "Lead times · payment terms", s: "vendor_lead_times" },
    { t: "3PL + parcel rates", s: "rate_cards · pack_formats" },
  ] },
  { id: "unit", side: "left", band: 1, layer: "engine", title: "Unit Economics", sub: "Finance › Unit Economics", leaves: [
    { t: "BOM explosion, whole-MOQ", s: "runCost.js" },
    { t: "COGS / can by run size", s: "prod_cogs_per_can ◆" },
    { t: "Pack pricing & contribution", s: "pack_lineups" },
    { t: "Order calculator", s: "buy qty + cash per run" },
  ] },
  { id: "purch", side: "left", band: 2, layer: "engine", title: "Purchasing", sub: "Operations › Purchasing", leaves: [
    { t: "Run schedule · pinned dates", s: "productionSchedule.js ◆" },
    { t: "Cover · Quartz deposit · prod lead", s: "growth_engine_drivers" },
    { t: "Purchase orders → vendors", s: "purchase_orders" },
    { t: "Raw + finished inventory", s: "raw_inventory" },
  ] },
  { id: "gtm", side: "right", band: 0, layer: "gtm", title: "Go-to-market", sub: "Sales & Marketing · Gantt", leaves: [
    { t: "Events · Retail CRM", s: "doors signed" },
    { t: "Content · Influencer · PR", s: "creator seeding" },
    { t: "Meta ads · Channels", s: "spend + price ladder" },
    { t: "Dashboard · Gantt", s: "execution" },
  ] },
  { id: "ge", side: "right", band: 1, layer: "engine", title: "Growth Engine", sub: "Finance › Growth Engine", leaves: [
    { t: "Demand drivers · churn", s: "growth_engine_drivers" },
    { t: "Production cash · terms float", s: "per-vendor timing" },
    { t: "Cash · revenue · inventory", s: "quarterly flags + hover" },
    { t: "Can't-supply flags", s: "shortfallByMonth" },
  ] },
  { id: "books", side: "right", band: 2, layer: "output", title: "Budget & books", sub: "Finance", leaves: [
    { t: "Budget — forecast + actuals", s: "growth_forecast + real spend" },
    { t: "P&L · Balance sheet", s: "GAAP: COGS at sale" },
    { t: "Expenses · Payables", s: "receipts · transactions" },
    { t: "Investor deck", s: "deck_metrics" },
  ] },
];

const FEEDS = [
  { from: "vendors", to: "unit",  label: "prices · MOQ · tiers", bow: 52 },
  { from: "vendors", to: "purch", label: "lead times · terms", bow: 122, lt: 0.8 },
  { from: "unit",  to: "purch", label: "run mix · COGS/can", bow: 52 },
  { from: "unit",  to: "ge",    label: "COGS / can", bow: 128 },
  { from: "purch", to: "ge",    label: "schedule ⇄ demand", bow: 74, both: true },
  { from: "gtm",   to: "ge",    label: "doors · creators · channels", bow: -52 },
  { from: "ge",    to: "books", label: "growth_forecast", bow: -52 },
  { from: "purch", to: "books", label: "PO + run cash", bow: 128 },
];

export default function ModelMap({ C }) {
  const [focus, setFocus] = useState(null);

  const { areaPos, leafPos } = useMemo(() => {
    const areaPos = {}, leafPos = {};
    AREAS.forEach((a) => {
      const y = BAND_Y[a.band];
      areaPos[a.id] = { x: AREA_X[a.side], y };
      const n = a.leaves.length, top = y - ((n - 1) * LEAF_PITCH) / 2;
      a.leaves.forEach((_, i) => { leafPos[`${a.id}-${i}`] = { x: LEAF_X[a.side], y: top + i * LEAF_PITCH }; });
    });
    return { areaPos, leafPos };
  }, []);

  const lit = (id) => {
    if (!focus) return true;
    if (id === focus) return true;
    const areaOf = (k) => (k.includes("-") ? k.split("-")[0] : k);
    const fa = areaOf(focus), ia = areaOf(id);
    if (focus === "hub" || id === "hub") return true;
    if (fa === ia) return true;
    return FEEDS.some((f) => (f.from === fa && f.to === ia) || (f.to === fa && f.from === ia));
  };
  const dim = (id) => (lit(id) ? 1 : 0.18);

  const edgeX = (p, w, towardX) => p.x + (towardX > p.x ? w / 2 : -w / 2);
  const branch = (a) => {
    const p = areaPos[a.id];
    const x1 = CX + (a.side === "left" ? -75 : 75), y1 = CY;
    const x2 = edgeX(p, AREA_W, CX);
    return `M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${p.y} ${x2},${p.y}`;
  };
  const twig = (a, i) => {
    const p = areaPos[a.id], q = leafPos[`${a.id}-${i}`];
    const x1 = edgeX(p, AREA_W, q.x), x2 = edgeX(q, LEAF_W, p.x);
    return `M${x1},${p.y} C${(x1 + x2) / 2},${p.y} ${(x1 + x2) / 2},${q.y} ${x2},${q.y}`;
  };
  const feedGeom = (f) => {
    const a = areaPos[f.from], b = areaPos[f.to];
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
    const bow = f.bow || 0;
    const mx = (a.x + b.x) / 2 + (-dy / len) * bow;
    const my = (a.y + b.y) / 2 + (dx / len) * bow;
    const t = f.lt ?? 0.5, u = 1 - t;
    return { d: `M${a.x},${a.y} Q${mx},${my} ${b.x},${b.y}`, lx: u * u * a.x + 2 * u * t * mx + t * t * b.x, ly: u * u * a.y + 2 * u * t * my + t * t * b.y };
  };

  const Pill = ({ id, x, y, w, h, tone, title, sub, big }) => (
    <g opacity={dim(id)} onMouseEnter={() => setFocus(id)} onMouseLeave={() => setFocus(null)} style={{ cursor: "default" }}>
      <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={h / 2}
        fill={C.card} stroke={tone} strokeWidth={focus === id ? 2 : 1.25} strokeOpacity={focus === id ? 1 : 0.75} />
      <text x={x} y={sub ? y - 1 : y + 4} textAnchor="middle" style={{ fontSize: big ? 12.5 : 10.5, fontWeight: 700, fill: C.text }}>{title}</text>
      {sub && <text x={x} y={y + 11} textAnchor="middle" style={{ fontSize: 8, fill: tone, fontFamily: MONO }}>{sub}</text>}
    </g>
  );

  return (
    <div style={{ padding: "18px 20px 60px", margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 14, flexWrap: "wrap" }}>
        <h1 style={{ fontSize: 22, fontWeight: 800, color: C.text, margin: 0 }}>Model Map</h1>
        <span style={{ fontSize: 12, color: C.muted }}>the whole OS, and what feeds what</span>
      </div>
      <MoreInfo style={{ fontSize: 12, color: C.muted, margin: "5px 0 14px", maxWidth: 760, lineHeight: 1.6 }}>
        Solid lines are <b style={{ color: C.text }}>containment</b> — an area and its screens. Dashed lines are <b style={{ color: C.text }}>dependencies</b>, labelled with what travels down them. ◆ marks a single source of truth. Hover any box to isolate what it touches.
      </MoreInfo>

      {}
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 10 }}>
        {Object.values(L).map((l) => (
          <span key={l.label} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 10.5, color: C.muted }}>
            <span style={{ width: 18, height: 10, borderRadius: 5, border: `1.5px solid ${l.c}`, display: "inline-block" }} />{l.label}
          </span>
        ))}
      </div>

      <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: "8px 6px" }}>
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: "block" }}>
          {}
          {AREAS.map((a) => (
            <g key={`b${a.id}`} opacity={dim(a.id)}>
              <path d={branch(a)} fill="none" stroke={L[a.layer].c} strokeOpacity="0.5" strokeWidth="1.5" />
              {a.leaves.map((_, i) => (
                <path key={i} d={twig(a, i)} fill="none" stroke={L[a.layer].c} strokeOpacity="0.28" strokeWidth="1" />
              ))}
            </g>
          ))}

          {}
          {FEEDS.map((f, k) => {
            const g = feedGeom(f);
            const w = f.label.length * 4.7 + 12;
            return (
              <g key={`f${k}`} opacity={focus ? (focus === f.from || focus === f.to ? 1 : 0.12) : 0.85}>
                <path d={g.d} fill="none" stroke={C.muted} strokeOpacity="0.55" strokeWidth="1.25" strokeDasharray="4 4" markerEnd="url(#mm-arrow)" markerStart={f.both ? "url(#mm-arrow-b)" : undefined} />
                <rect x={g.lx - w / 2} y={g.ly - 8} width={w} height={15} rx="3" fill={C.card} stroke={C.border} strokeOpacity="0.8" />
                <text x={g.lx} y={g.ly + 3} textAnchor="middle" style={{ fontSize: 8.5, fill: C.muted, fontFamily: MONO }}>{f.label}</text>
              </g>
            );
          })}
          <defs>
            <marker id="mm-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M0,1 L7,4 L0,7 z" fill={C.muted} fillOpacity="0.75" />
            </marker>
            <marker id="mm-arrow-b" viewBox="0 0 8 8" refX="1" refY="4" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M8,1 L1,4 L8,7 z" fill={C.muted} fillOpacity="0.75" />
            </marker>
          </defs>

          {}
          {AREAS.map((a) => a.leaves.map((lf, i) => {
            const p = leafPos[`${a.id}-${i}`];
            return <Pill key={`${a.id}-${i}`} id={`${a.id}-${i}`} x={p.x} y={p.y} w={LEAF_W} h={LEAF_H} tone={L[a.layer].c} title={lf.t} sub={lf.s} />;
          }))}
          {AREAS.map((a) => {
            const p = areaPos[a.id];
            return <Pill key={a.id} id={a.id} x={p.x} y={p.y} w={AREA_W} h={AREA_H} tone={L[a.layer].c} title={a.title} sub={a.sub} big />;
          })}
          <Pill id="hub" x={CX} y={CY} w={150} h={52} tone={C.text} title="TenPlus OS" sub="one model, one source each" big />
        </svg>
      </div>

      <MoreInfo style={{ fontSize: 11, color: C.muted, marginTop: 10, lineHeight: 1.65, maxWidth: 900 }}>
        <b style={{ color: C.text }}>The spine, in words:</b> vendor prices and MOQ tiers explode into a BOM, which sets COGS per can.
        That cost plus the run mix drives the production schedule — which buys materials ahead of each run and pays each vendor on its own terms.
        Demand drivers (doors, creators, channels) set what has to be made; the schedule answers with runs, cash and inventory, and flags any month it can't supply.
        All of it lands in <b style={{ color: C.text }}>growth_forecast</b>, which the Budget reads as its forecast column alongside real receipts.
      </MoreInfo>
    </div>
  );
}
