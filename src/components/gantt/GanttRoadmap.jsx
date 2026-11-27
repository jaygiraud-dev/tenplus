import { useLayoutEffect, useMemo, useState } from "react";
import { fmtDay, dateOfDay, MONTHS_LONG, monthShort, badgeText, packRows } from "../../lib/ganttDirections";
import { Icon, Avatars, avatarCount, Badge, textWidth, short, useWidth, tipOf, useFolded, FoldChip } from "./gdParts";

const ZOOMS = { "6w": { before: 14, after: 47, min: 1240, monthPx: 46 }, "4m": { before: 33, after: 84, min: 1320, monthPx: 36 } };

export default function GanttRoadmap({ views, doneViews, today, prod, ws, wsOrder, onOpen }) {
  const [zoom, setZoom] = useState("6w");
  const [boxRef, boxW] = useWidth();
  const [folded, toggleFold] = useFolded("acme_roadmap_folded");
  const Z = ZOOMS[zoom];
  const z = { a: today - Z.before, b: today + Z.after };
  const W = Math.max(boxW || 0, Z.min);
  const ppd = (W - 20) / (z.b - z.a);
  const X = (d) => 10 + (d - z.a) * ppd;
  const vis = (v) => v.b >= z.a && v.a < z.b;

  const chart = useMemo(() => {
    const out = { months: [], weeks: [], lanes: [], flags: [], H: 0 };
    let first = true;
    const start = dateOfDay(z.a);
    for (let i = 0; i < 8; i++) {
      const y = start.getUTCFullYear(), m = start.getUTCMonth() + i;
      const md = Math.round(Date.UTC(y, m, 1) / 86400000), nx = Math.round(Date.UTC(y, m + 1, 1) / 86400000);
      if (nx <= z.a) continue;
      if (md >= z.b) break;
      const x = Math.max(X(md), 24), mm = dateOfDay(md).getUTCMonth(), withYear = first || mm === 0;
      const room = Math.min(X(nx), X(z.b)) - x, font = `800 ${Z.monthPx}px Manrope`;
      let label = MONTHS_LONG[mm];
      if (textWidth(label, font) + (withYear ? 60 : 0) + 24 > room) label = monthShort(mm);
      if (textWidth(label, font) + (withYear ? 60 : 0) + 24 > room) continue;
      out.months.push({ x, label, year: withYear ? dateOfDay(md).getUTCFullYear() : null });
      first = false;
    }
    for (let d = z.a; d < z.b; d++) {
      if (dateOfDay(d).getUTCDay() !== 1) continue;
      const x = X(d);
      if (Math.abs(x - X(today + 0.5)) < 64 || x < 30) continue;
      out.weeks.push({ x, label: fmtDay(d) });
    }
    let y = 180, idx = 0;
    for (const key of wsOrder) {
      const ts = views.filter((v) => v.ws === key && !v.ms && vis(v)).sort((p, q) => p.a - q.a || q.b - p.b);
      const gs = doneViews.filter((g) => g.ws === key && !g.ms && vis(g)).sort((p, q) => p.a - q.a);
      if (!ts.length && !gs.length) continue;
      const items = ts.map((v) => {
        const s = Math.max(v.a, z.a), e = Math.max(v.b + 1, v.late ? today + 0.5 : 0), x = X(s);
        const w = Math.max(X(Math.min(e, z.b)) - x, 30);
        const nm = short(v.name, 48), bt = badgeText(v);
        const need = textWidth(nm) + 28 + avatarCount(v.o) * 20 + (bt ? textWidth(bt, "800 12px Manrope") + 38 : 0);
        const inside = w >= need;
        const ext = inside ? w : w + 12 + textWidth(nm) + (bt ? textWidth(bt, "800 12px Manrope") + 44 : 0) + (w < 34 ? avatarCount(v.o) * 20 + 8 : 0);
        return { v, x, w, ext, inside, nm };
      });
      const rows = packRows(items, 10);
      const ghosts = gs.map((g) => {
        const x = X(Math.max(g.a, z.a)), w = Math.max(X(Math.min(g.b + 1, z.b)) - x, 26), nm = short(g.name, 40);
        return { g, x, w, ext: w, nm, fits: w >= textWidth(nm, "700 12px Manrope") + 44 };
      });
      const grows = packRows(ghosts, 8, 2);
      const fold = folded.has(key);
      const top = 72, laneH = fold ? 72 : top + rows.count * 50 + (grows.count ? grows.count * 30 + 10 : 0) + 12;
      const lateN = ts.filter((v) => v.st === "late" || v.st === "block").length;
      out.lanes.push({
        key, y, h: laneH, open: ts.length, done: gs.length, lateN, fold,
        bars: fold ? [] : items.map((it, i) => {
          const planned = Math.max(0, Math.min(X(it.v.b + 1), X(z.b)) - it.x);
          return { ...it, top: top + rows.rows[i] * 50, planned, fillW: it.v.subs ? planned * (it.v.sub / it.v.subs) : 0, i: idx++ };
        }),
        ghosts: fold ? [] : ghosts.map((g, i) => ({ ...g, top: top + rows.count * 50 + 4 + grows.rows[i] * 30 })),
      });
      y += laneH + 14;
    }
    out.H = y + 8;
    const flags = views.filter((v) => v.ms && v.b >= z.a && v.b < z.b).map((v) => ({ d: v.b + 0.5, l: short(v.name, 34), s: v.late ? v.late + "d late" : fmtDay(v.b), c: v.late ? "var(--roseFill)" : "var(--tealDot)", fg: "#fff", id: v.id }));
    if (prod != null && prod - 7 > z.a && prod - 7 < z.b) flags.push({ d: prod - 7 + 0.5, l: "Materials land", s: fmtDay(prod - 7), c: "var(--text2)", fg: "var(--bg)", left: true });
    flags.sort((p, q) => p.d - q.d);
    const finLabel = prod != null ? `Run 1 production · ${fmtDay(prod)}` : "";
    if (prod != null && prod < z.b && prod >= z.a) flags.push({ fin: true, d: prod + 0.5, wd: textWidth(finLabel, "800 14px Manrope") + textWidth(`${prod - today} days`, "700 12px Manrope") + 44 });
    const last = [-1e9, -1e9];
    for (const f of flags) {
      const x = X(f.d), wd = f.wd || textWidth(f.l + " " + f.s, "800 13px Manrope") + 34;
      const x0 = f.fin ? Math.min(x - wd / 2, W - wd - 8) : f.left ? x - wd : x;
      const lv = last[0] < x0 - 14 ? 0 : 1;
      last[lv] = x0 + wd;
      out.flags.push({ ...f, x, x0, top: 100 + lv * 38, finLabel });
    }
    return out;
  }, [views, doneViews, today, prod, zoom, W, wsOrder, folded]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (el && el.clientWidth < W) el.scrollLeft = Math.max(0, X(today + 0.5) - el.clientWidth * 0.22);
  }, [zoom, boxW > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const inView = views.filter(vis);
  const bx = X(today + 0.5);
  return (
    <div className="stage">
      <div className="gd-bar">
        <h3>Roadmap</h3>
        <span className="meta">{inView.length} open · {inView.filter((v) => v.st === "late" || v.st === "block").length} late · {inView.filter((v) => v.st === "wait").length} waiting</span>
        <span className="sp" />
        <div className="legend">
          <span><i className="sw" style={{ background: "color-mix(in srgb,var(--tealDot) 50%,var(--card))" }} />Tasks done</span>
          <span><i className="sw" style={{ background: "repeating-linear-gradient(135deg,var(--roseFill) 0 4px,transparent 4px 8px)" }} />Past its date</span>
          <span><i className="sw" style={{ border: "1.5px dashed var(--text2)" }} />Done</span>
        </div>
        <div className="seg">
          <button className={zoom === "6w" ? "on" : ""} onClick={() => setZoom("6w")}>2 months</button>
          <button className={zoom === "4m" ? "on" : ""} onClick={() => setZoom("4m")}>4 months</button>
        </div>
      </div>
      <div className="aBox" ref={boxRef}>
        <div className="aChart" style={{ width: W, height: chart.H }}>
          {chart.months.map((m) => <div key={"m" + m.x} className="mon" style={{ left: m.x, fontSize: Z.monthPx }}>{m.label}{m.year && <small>{m.year}</small>}</div>)}
          {chart.weeks.map((w) => <div key={"w" + w.x} className="wk" style={{ left: w.x }}>{w.label}</div>)}
          {chart.lanes.map((ln) => (
            <div key={ln.key} className="lane" style={{ "--c": ws[ln.key]?.color || "#888", top: ln.y, height: ln.h }}>
              <div className="lhead">
                <FoldChip folded={ln.fold} onToggle={() => toggleFold(ln.key)}>
                  <div className="li"><Icon k={ln.key} /></div>
                  <div><b>{ws[ln.key]?.label || ln.key}</b><br /><span>{ln.open} open{ln.lateN ? <> · <em>{ln.lateN} late</em></> : null}{ln.done ? ` · ${ln.done} done` : ""}</span></div>
                </FoldChip>
              </div>
              {ln.bars.map((it) => {
                const v = it.v, roomy = it.w >= 34 + (avatarCount(v.o) - 1) * 16;
                return [
                  <div key={v.id} role="button" tabIndex={0} title={tipOf(v, fmtDay)} onClick={() => onOpen(v.id)} onKeyDown={(e) => { if (e.key === "Enter") onOpen(v.id); }}
                    className={"bar" + (v.a < z.a ? " clip" : "") + (v.st === "late" || v.st === "block" ? " late" : "") + (v.event ? " ev" : "")}
                    style={{ "--i": it.i, left: it.x, top: it.top, width: it.w }}>
                    <i className="fill" style={{ width: it.fillW }} />
                    {v.late ? <i className="tail" style={{ left: it.planned }} /> : null}
                    {it.inside ? <><span className="nm">{it.nm}</span><Avatars o={v.o} /><Badge v={v} /></> : roomy ? <><span style={{ flex: 1 }} /><Avatars o={v.o} /></> : null}
                  </div>,
                  !it.inside && <div key={v.id + "_l"} className="olab" style={{ "--i": it.i, left: it.x + it.w + 10, top: it.top }}>{!roomy && <Avatars o={v.o} />}<span className="on">{it.nm}</span><Badge v={v} /></div>,
                ];
              })}
              {ln.ghosts.map((g) => [
                <div key={g.g.id} className="ghost" title={tipOf(g.g, fmtDay)} onClick={() => onOpen(g.g.id)} style={{ left: g.x, top: g.top, width: g.w }}>{g.fits ? g.nm : ""}</div>,
                <i key={g.g.id + "_m"} className="medal" onClick={() => onOpen(g.g.id)} style={{ left: g.x + g.w - 11, top: g.top + 1 }}><Icon k="check" /></i>,
              ])}
            </div>
          ))}
          {chart.flags.map((f) => f.fin
            ? [<div key="fin" className="finish" style={{ left: f.x, top: f.top }} />,
               <div key="finTag" className="finTag" style={{ left: f.x0, top: f.top - 4 }}>{f.finLabel}<small>{prod - today} days</small></div>]
            : [<div key={"p" + f.d + f.l} className="pole" style={{ left: f.x, top: f.top, borderColor: f.c }} />,
               <div key={"f" + f.d + f.l} className={"flag" + (f.left ? " left" : "")} onClick={f.id ? () => onOpen(f.id) : undefined} style={{ left: f.x, top: f.top, background: f.c, color: f.fg }}><Icon k="flag" />{f.l} <small>{f.s}</small></div>])}
          <div className="beam" style={{ left: bx }} />
          <div className="beamTag" style={{ left: bx }}>Today · {fmtDay(today)}</div>
        </div>
      </div>
    </div>
  );
}
