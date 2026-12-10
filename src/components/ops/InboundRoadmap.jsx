import { useLayoutEffect, useMemo } from "react";
import "../../styles/gantt-directions.css";
import { fmtDay, dateOfDay, MONTHS_LONG, monthShort, packRows } from "../../lib/ganttDirections";
import { inboundLanes, countsLine } from "../../lib/inboundRoadmap";
import { ETA_SOURCE_LABEL } from "../../lib/inbound";
import { TENTATIVE, tentativeNote } from "../../lib/productionDate";
import { Icon, textWidth, short, useWidth, useFolded, FoldChip } from "../gantt/gdParts";

const MIN_PPD = 17, PITCH = 48, TOP = 68, MONTH_PX = 40;
const NO_ROWS = [];

function tipOf(r) {
  if (r.task) return [r.name, r.badge.text, "Click to open the task"].join("\n");
  return [
    r.name,
    r.po ? `${r.po.po_number || "PO"} · ${r.po.status}${r.po.order_date ? ` ${fmtDay(Math.round(new Date(r.po.order_date + "T00:00:00Z").getTime() / 864e5))}` : ""}` : r.stage === "not_ordered" ? "No PO out yet" : "Ordered without a PO",
    r.badge.text,
    r.shipStatus ? `Shipment: ${r.shipStatus}` : "",
    r.carrier || r.tracking ? `${r.carrier || "Carrier ?"} ${r.tracking || "— no tracking yet"}` : "",
    r.scan ? `Last scan: ${r.scan}` : "",
    r.etaSource ? `ETA from: ${ETA_SOURCE_LABEL[r.etaSource] || r.etaSource}` : r.stage !== "landed" ? "ETA from: PO date + lead time" : "",
    r.url ? "Click to track ↗" : "",
  ].filter(Boolean).join("\n");
}

export default function InboundRoadmap({ tl, taskRows = NO_ROWS, onOpenTask, onOpen, open = true, onToggle, production = null }) {
  const L = useMemo(() => inboundLanes(tl, taskRows), [tl, taskRows]);
  const [boxRef, boxW] = useWidth();
  const [folded, toggleFold] = useFolded("tenplus_inbound_folded");
  const span = L ? L.b - L.a : 1;
  const W = Math.max(boxW || 0, 20 + span * MIN_PPD, 980);
  const ppd = (W - 20) / span;
  const X = (d) => 10 + (d - (L?.a ?? 0)) * ppd;

  const chart = useMemo(() => {
    if (!L) return null;
    const out = { months: [], weeks: [], lanes: [], flags: [], H: 0 };
    const start = dateOfDay(L.a);
    let first = true;
    for (let i = 0; i < 6; i++) {
      const y = start.getUTCFullYear(), m = start.getUTCMonth() + i;
      const md = Math.round(Date.UTC(y, m, 1) / 864e5), nx = Math.round(Date.UTC(y, m + 1, 1) / 864e5);
      if (nx <= L.a) continue;
      if (md >= L.b) break;
      const x = Math.max(X(md), 24), mm = dateOfDay(md).getUTCMonth(), withYear = first || mm === 0;
      const room = Math.min(X(nx), X(L.b)) - x, font = `800 ${MONTH_PX}px Inter`;
      let label = MONTHS_LONG[mm];
      if (textWidth(label, font) + (withYear ? 60 : 0) + 24 > room) label = monthShort(mm);
      if (textWidth(label, font) + (withYear ? 60 : 0) + 24 > room) continue;
      out.months.push({ x, label, year: withYear ? dateOfDay(md).getUTCFullYear() : null });
      first = false;
    }
    for (let d = L.a; d < L.b; d++) {
      if (dateOfDay(d).getUTCDay() !== 1) continue;
      const x = X(d);
      if (Math.abs(x - X(L.today + 0.5)) < 64 || x < 30) continue;
      out.weeks.push({ x, label: fmtDay(d) });
    }
    let y = 150, idx = 0;
    for (const ln of L.lanes) {
      const landedLane = ln.key === "landed", taskLane = ln.key === "tasks";
      const items = ln.rows.map((r) => {
        const landed = landedLane || !!r.done;
        const x = X(Math.max(r.a, L.a)), w = Math.max(X(r.b + 1) - x, landed ? 26 : 34);
        const nm = short(r.name, 30);
        const need = textWidth(nm) + 44 + textWidth(r.badge.text, "800 12px Inter") + 52;
        const inside = !landed && w >= need;
        const ext = landed ? w + 16 + textWidth(nm + "  " + r.badge.text, "700 12px Inter") : inside ? w : w + 12 + textWidth(nm) + textWidth(r.badge.text, "800 12px Inter") + 44;
        return { r, x, w, ext, inside, nm };
      });
      const packed = taskLane ? { rows: items.map((_, i) => i), count: items.length } : packRows(items, 10);
      const pitch = landedLane ? 32 : PITCH;
      const fold = folded.has(ln.key);
      const h = fold ? TOP : TOP + packed.count * pitch + 10;
      out.lanes.push({ ...ln, y, h, fold, bars: fold ? [] : items.map((it, i) => ({ ...it, top: TOP + packed.rows[i] * pitch, i: idx++ })) });
      y += h + 14;
    }
    out.H = y + 8;
    const last = [-1e9, -1e9];
    for (const f of L.flags) {
      if (f.d < L.a || f.d >= L.b) continue;
      const x = X(f.d + 0.5), wd = textWidth(f.label + " " + f.sub, "800 13px Inter") + 34;
      const left = f.kind === "deliver";
      const x0 = left ? x - wd : x;
      const lv = last[0] < x0 - 14 ? 0 : 1;
      last[lv] = x0 + wd;
      out.flags.push({ ...f, x, left, top: 92 + lv * 30 });
    }
    return out;
  }, [L, W, folded]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (el && L && el.clientWidth < W) el.scrollLeft = Math.max(0, X(L.today + 0.5) - el.clientWidth * 0.22);
  }, [boxW > 0, L?.a, open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!L || !chart) return null;
  const bx = X(L.today + 0.5);
  const fin = L.run;
  const tentative = !!production?.tentative;
  const finLabel = `Run 1 production · ${fmtDay(fin)}${tentative ? ` · ${TENTATIVE}` : ""}`;
  const finX = X(fin + 0.5);
  const finW = textWidth(finLabel, "800 14px Inter") + textWidth(`${fin - L.today} days`, "700 12px Inter") + 44;
  const bk = L.booking;
  const click = (r) => { if (r.task) onOpenTask?.(r.id); else if (r.url) window.open(r.url, "_blank", "noopener"); else if (onOpen) onOpen(r.id); };
  return (
    <div className="gd" style={{ margin: "0 0 16px" }}>
      <div className="stage">
        <div className="gd-bar" style={open ? undefined : { marginBottom: 0 }}>
          {onToggle
            ? <button className="foldBtn" aria-expanded={open} onClick={onToggle} title={open ? "Fold this section" : "Show this section"}><span className="caret">{open ? "▾" : "▸"}</span><h3>Run 1 inbound</h3></button>
            : <h3>Run 1 inbound</h3>}
          <span className="meta">{countsLine(L.counts)}{bk ? ` · Co-packer ${bk.booked ? "booked" : `takes ${bk.lead} d to book`}` : ""}{L.slipDays != null ? (L.slipDays > 0 ? ` · ${L.slipDays} d past the target` : ` · ${-L.slipDays} d of slack`) : ""}{tentative && <span style={{ color: "var(--amber)", fontWeight: 700 }}> · Production date {tentativeNote(production.copacker)}</span>}</span>
          <span className="sp" />
          {open && <div className="legend">
            <span><i className="sw" style={{ background: "color-mix(in srgb,#3FB86A 40%,var(--card))" }} />Firm ETA</span>
            <span><i className="sw" style={{ border: "1.5px dashed var(--text2)" }} />Estimate</span>
            <span><i className="sw" style={{ background: "repeating-linear-gradient(135deg,var(--roseFill) 0 4px,transparent 4px 8px)" }} />After deliver-by</span>
          </div>}
        </div>
        <div className="aBox" ref={boxRef} style={open ? undefined : { display: "none" }}>
          <div className="aChart" style={{ width: W, height: chart.H }}>
            {chart.months.map((m) => <div key={"m" + m.x} className="mon" style={{ left: m.x, fontSize: MONTH_PX }}>{m.label}{m.year && <small>{m.year}</small>}</div>)}
            {chart.weeks.map((w) => <div key={"w" + w.x} className="wk" style={{ left: w.x }}>{w.label}</div>)}
            {chart.lanes.map((ln) => (
              <div key={ln.key} className="lane" style={{ "--c": ln.color, top: ln.y, height: ln.h }}>
                <div className="lhead">
                  <FoldChip folded={ln.fold} onToggle={() => toggleFold(ln.key)}>
                    <div className="li"><Icon k={ln.key === "landed" ? "check" : ln.key === "not_ordered" ? "flag" : "dot"} /></div>
                    <div><b>{ln.label}</b><br /><span>{ln.rows.length} {ln.key === "tasks" ? "task" : "vendor"}{ln.rows.length === 1 ? "" : "s"}{ln.key !== "landed" && ln.rows.some((r) => r.badge.st === "late") ? <> · <em>{ln.rows.filter((r) => r.badge.st === "late").length} late</em></> : null}</span></div>
                  </FoldChip>
                </div>
                {ln.bars.map((it) => {
                  const r = it.r;
                  if (ln.key === "landed" || r.done) return [
                    <div key={r.id} className="ghost" title={tipOf(r)} onClick={() => click(r)} style={{ left: it.x, top: it.top, width: it.w }} />,
                    <i key={r.id + "_m"} className="medal" title={tipOf(r)} onClick={() => click(r)} style={{ left: it.x + it.w - 11, top: it.top + 1 }}><Icon k="check" /></i>,
                    <div key={r.id + "_l"} className="ibLanded" style={{ left: it.x + it.w + 16, top: it.top }}><b>{it.nm}</b> {r.badge.text}</div>,
                  ];
                  const planned = it.w;
                  const tailL = r.lateFrom != null ? Math.max(0, X(r.lateFrom) - it.x) : null;
                  return [
                    <div key={r.id} role="button" tabIndex={0} title={tipOf(r)} onClick={() => click(r)} onKeyDown={(e) => { if (e.key === "Enter") click(r); }}
                      className={"bar" + (r.a < L.a ? " clip" : "") + (r.badge.st === "late" ? " late" : "") + (r.est ? " est" : "")}
                      style={{ "--i": it.i, left: it.x, top: it.top, width: it.w, height: 38 }}>
                      {r.progress > 0 && <i className="fill" style={{ width: Math.min(planned, r.progress * ppd) }} />}
                      {tailL != null && tailL < planned && <i className="tail" style={{ left: tailL }} />}
                      {it.inside && <><span className="nm">{it.nm}{r.tracking ? " ↗" : ""}</span><span className={"badge " + r.badge.st}>{r.badge.text}</span></>}
                    </div>,
                    !it.inside && <div key={r.id + "_l"} className="olab" style={{ "--i": it.i, left: it.x + it.w + 10, top: it.top, height: 38 }}><span className="on">{it.nm}</span><span className={"badge " + r.badge.st}>{r.badge.text}</span></div>,
                  ];
                })}
              </div>
            ))}
            {chart.flags.map((f) => [
              <div key={"p" + f.kind} className="pole" style={{ left: f.x, top: f.top, borderColor: f.kind === "slip" ? "var(--roseFill)" : "var(--text2)" }} />,
              <div key={"f" + f.kind} className={"flag" + (f.left ? " left" : "")} style={{ left: f.x, top: f.top, background: f.kind === "slip" ? "var(--roseFill)" : "var(--text2)", color: f.kind === "slip" ? "#fff" : "var(--bg)", cursor: "default" }}><Icon k="flag" />{f.label} <small>{f.sub}</small></div>,
            ])}
            {fin >= L.a && fin < L.b && [
              <div key="fin" className="finish" style={{ left: finX, top: 140 }} />,
              <div key="finTag" className="finTag" style={{ left: Math.min(finX - finW / 2, W - finW - 8), top: 52 }}>{finLabel}<small>{fin - L.today} days</small></div>,
            ]}
            <div className="beam" style={{ left: bx }} />
            <div className="beamTag" style={{ left: bx }}>Today · {fmtDay(L.today)}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
