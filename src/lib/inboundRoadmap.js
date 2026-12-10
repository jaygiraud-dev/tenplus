
import { dayOf, fmtDay } from "./ganttDirections.js";
import { MAT_BUFFER_DAYS } from "./poBuild.js";

export const LANES = [
  { key: "not_ordered", label: "Not ordered", color: "#D7262B" },
  { key: "waiting", label: "Waiting to ship", color: "#E39A4A" },
  { key: "moving", label: "On the way", color: "#3FB86A" },
  { key: "elsewhere", label: "Landed elsewhere", color: "#D9822B" },
  { key: "landed", label: "Landed", color: "#2F8F4E" },
];

export const TASK_LANE = { key: "tasks", label: "Run tasks", color: "var(--text2)" };

export function badgeFor(r, deliverBy) {
  const ib = r.inbound || {};
  const arr = dayOf(r.arrival);
  const over = deliverBy != null && ib.stage !== "landed" ? arr - deliverBy : null;
  if (ib.stage === "landed") return { text: ib.landedOn != null ? `Landed ${fmtDay(dayOf(ib.landedOn))}` : "Landed", st: "prog" };
  if (ib.stage === "elsewhere") return { text: `At ${ib.at || "another address"} · to move${ib.site ? ` to ${ib.site}` : ""}`, st: over != null && over > 0 ? "late" : "wait" };
  if (ib.stage === "not_ordered") {
    if (r.daysToOrderBy != null && r.daysToOrderBy < 0) return { text: `${-r.daysToOrderBy} d late to order`, st: "late" };
    return { text: r.orderBy != null ? `Order by ${fmtDay(dayOf(r.orderBy))}` : "Not ordered", st: "late" };
  }
  const eta = r.etaFrom === "shipment"
    ? (r.etaPast ? `ETA ${fmtDay(dayOf(ib.eta))} passed` : `ETA ${fmtDay(arr)}${ib.etaFirm ? "" : " est."}`)
    : `~${fmtDay(arr)} by lead time`;
  if (over != null && over > 0) return { text: `${eta} · ${over} d late`, st: "late" };
  if (r.etaPast || ib.exception) return { text: ib.exception ? `Exception · ${eta}` : eta, st: "late" };
  if (ib.stage === "moving") return { text: [ib.carrier, eta].filter(Boolean).join(" · "), st: "prog" };
  return { text: eta, st: "wait" };
}

export function inboundLanes(tl, taskRows = []) {
  if (!tl) return null;
  const today = dayOf(tl.today);
  const target = tl.target != null ? dayOf(tl.target) : null;
  const production = dayOf(tl.production);
  const run = target ?? production;
  const deliverBy = run - MAT_BUFFER_DAYS;
  const rows = (tl.rows || []).map((r) => {
    const ib = r.inbound || { stage: r.state === "received" ? "landed" : r.state === "ordered" ? "waiting" : "not_ordered" };
    const stage = ib.stage;
    const a = dayOf(r.start);
    const b = Math.max(dayOf(r.arrival), a);
    const badge = badgeFor({ ...r, inbound: ib }, deliverBy);
    return {
      id: r.id, name: r.name, stage, a, b, badge,
      est: stage !== "landed" && (r.etaFrom === "lead" || (r.etaFrom === "shipment" && !ib.etaFirm)),
      lateFrom: stage !== "landed" && b > deliverBy ? deliverBy + 1 : null,
      progress: stage === "moving" ? Math.min(Math.max(today - a, 0), b - a) : 0,
      url: ib.url || null, tracking: ib.tracking || null, carrier: ib.carrier || null,
      scan: ib.scan || null, etaSource: ib.etaSource || null, po: r.po || null, gates: !!r.gates,
      shipStatus: ib.shipStatus || null,
    };
  });
  const lanes = LANES.map((l) => ({ ...l, rows: rows.filter((r) => r.stage === l.key).sort((p, q) => p.b - q.b || p.name.localeCompare(q.name)) }))
    .filter((l) => l.rows.length);
  if (taskRows.length) lanes.push({ ...TASK_LANE, rows: taskRows });
  const counts = Object.fromEntries(LANES.map((l) => [l.key, rows.filter((r) => r.stage === l.key).length]));
  const open = rows.filter((r) => r.stage !== "landed");
  const a = Math.max(Math.min(today - 7, ...open.map((r) => r.a), ...taskRows.map((r) => r.a)), today - 35);
  const b = Math.max(production, target ?? 0, ...rows.map((r) => r.b), ...taskRows.map((r) => r.b + 3)) + 10;
  const flags = [{ kind: "deliver", d: deliverBy, label: `Materials at ${tl.site || "the co-packer"}`, sub: fmtDay(deliverBy) }];
  if (target != null && production > target) flags.push({ kind: "slip", d: production, label: "Earliest production", sub: `${fmtDay(production)} · ${production - target} d late` });
  return { today, target, deliverBy, production, run, a, b, lanes, counts, flags, booking: tl.booking || null, gate: tl.gate || null, slipDays: tl.slipDays };
}

export function countsLine(c) {
  return [
    c.landed ? `${c.landed} landed` : null,
    c.moving ? `${c.moving} on the way` : null,
    c.elsewhere ? `${c.elsewhere} landed elsewhere` : null,
    c.waiting ? `${c.waiting} waiting to ship` : null,
    c.not_ordered ? `${c.not_ordered} not ordered` : null,
  ].filter(Boolean).join(" · ") || "No Run 1 vendors";
}
