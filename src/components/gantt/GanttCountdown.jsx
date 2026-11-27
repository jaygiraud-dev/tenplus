import { useMemo } from "react";
import { fmtDay, dateOfDay, DOW, dueText, run1Line, dayToX, spread } from "../../lib/ganttDirections";
import { Icon, Avatars, Badge, Ring, textWidth, useWidth, tipOf } from "./gdParts";

const MIN_W = 1290;

export default function GanttCountdown({ views, today, prod, prodNote, ws, wsOrder, onOpen }) {
  const [boxRef, boxW] = useWidth();
  const MW = Math.max((boxW || 0) - 48, MIN_W);

  const L = useMemo(() => (prod == null ? null : run1Line(views, { today, prod })), [views, today, prod]);
  const layout = useMemo(() => {
    if (!L) return null;
    const S = L.stations;
    const c = S.map((_, i) => MW * (i + 0.5) / S.length);
    const days = []; S.forEach((s, i) => days.push(i ? Math.max(days[i - 1], s.d) : s.d));
    const segs = S.slice(1).map((s, j) => {
      const i = j + 1, a = c[i - 1], b = c[i];
      const f = s.f.slice().sort((p, q) => p.b - q.b);
      return {
        k: s.k, late: s.late, a, b, gap: s.d - S[i - 1].d,
        beads: f.map((t, n) => ({ t, x: a + 40 + (b - a - 80) * (n + 1) / (f.length + 1) })),
      };
    });
    const others = [];
    for (const key of wsOrder) {
      const ts = views.filter((v) => v.ws === key && !L.ids.has(v.id) && !v.done);
      if (!ts.length) continue;
      const before = ts.filter((v) => v.b <= prod).sort((p, q) => p.b - q.b);
      const xs = spread(before.map((v) => dayToX(Math.max(v.b, today), days, c)), 18);
      const tagW = textWidth(ws[key]?.short || key, "800 12.5px Manrope") + 46;
      const after = ts.length - before.length;
      const lim = after ? MW - textWidth(`+${after} after ${fmtDay(prod)}`, "800 12.5px Manrope") - 30 : MW;
      let end = tagW + 10;
      const beads = before.map((v, i) => {
        const x = xs[i], nx = i + 1 < xs.length ? xs[i + 1] - 14 : lim, room = nx - (x + 12);
        let label = null;
        if (x - 8 >= end) {
          let txt = v.name;
          const font = "700 12.5px Manrope";
          while (txt.length > 8 && textWidth(txt + (txt === v.name ? "" : "…"), font) + 16 > room) txt = txt.slice(0, -1);
          if (txt.length > 8) { label = txt === v.name ? v.name : txt.trimEnd() + "…"; end = x + 11 + textWidth(label, font) + 18; }
        }
        return { v, x, label };
      });
      others.push({ key, beads, after });
    }
    return { c, segs, others };
  }, [L, MW, views, today, prod, ws, wsOrder]);

  if (prod == null || !L) {
    return <div className="stage"><div className="empty">No Run 1 production date yet — set the target in Operations › Purchasing and this view counts down to it.</div></div>;
  }
  const S = L.stations;
  const allLate = views.filter((v) => v.st === "late" || v.st === "block").length;
  const startD = Math.min(today - 30, ...L.line.map((t) => t.a));
  const pct = Math.max(0, Math.min(100, Math.round((today - startD) / Math.max(1, prod - startD) * 100)));
  const days = prod - today;
  return (
    <div className="stage">
      <div className="hero">
        <div className="big">
          <span className="n">{Math.max(days, 0)}</span>
          <span className="u">{days >= 0 ? "days to production" : "days past the production date"}<small>{DOW[dateOfDay(prod).getUTCDay()]} {fmtDay(prod)}{prodNote ? " · " + prodNote : " · Good Spring Bev Co, Lakeside FL"}</small></span>
        </div>
        <div>
          <div className="tiles">
            <div className={"tile" + (L.lateN ? " hot" : "")}><div className="v">{L.lateN}</div><div className="k">late on the Run 1 line</div></div>
            <div className="tile w"><div className="v">{L.waitN}</div><div className="k">waiting on someone</div></div>
            <div className="tile g"><div className="v">{L.line.length}</div><div className="k">open on the line</div></div>
          </div>
          <div className="trip"><i style={{ width: pct + "%" }} /></div>
          <div className="tripL"><span>{fmtDay(startD)} · run planning starts</span><span>{pct}% of the way</span><span>{fmtDay(prod)}</span></div>
        </div>
      </div>

      <div className="bBox" ref={boxRef}>
        <div className="metro" style={{ width: MW }}>
          <div className="track" style={{ left: layout.c[0], width: layout.c[layout.c.length - 1] - layout.c[0] }} />
          {layout.segs.map((g) => [
            g.late ? <div key={g.k + "_late"} className="trackLate" style={{ left: g.a + 28, width: g.b - g.a - 56 }} /> : null,
            <div key={g.k + "_gap"} className="gap" style={{ left: (g.a + g.b) / 2 }}>{g.gap > 0 ? `${g.gap} days` : g.gap === 0 ? "same day" : "overdue"}</div>,
            ...g.beads.map((b) => <i key={g.k + b.t.id} className={"bead " + b.t.st} title={tipOf(b.t, fmtDay)} onClick={() => onOpen(b.t.id)} style={{ left: b.x }} />),
          ])}
          {S.map((s, i) => {
            const cls = s.k === "here" ? "here" : s.k === "prod" ? "fin" : s.late ? "late" : s.wait ? "wait" : "";
            const dd = s.d - today;
            return (
              <div key={s.k} className="st">
                <div className={"dot " + cls}>{s.k === "prod" ? <Icon k="flag" /> : null}</div>
                <div className="sname">{s.n}</div>
                <div className="sdate">
                  {s.k === "here" ? `${DOW[dateOfDay(today).getUTCDay()]} ${fmtDay(today)}`
                    : <>{fmtDay(s.d)} · {s.late ? <em>{s.late} late</em> : dd > 0 ? `in ${dd} days` : dd === 0 ? "today" : `${-dd}d ago`}</>}
                </div>
                <div className="hang" />
                <div className="cards">
                  {s.k === "here" && <div className="empty">{allLate} project{allLate === 1 ? " is" : "s are"} late across all lanes; {L.lateN} of them sit{L.lateN === 1 ? "s" : ""} on this line.</div>}
                  {s.f.map((t, j) => (
                    <button key={t.id} className={"tc " + t.st} style={{ "--i": i * 4 + j }} title={tipOf(t, fmtDay)} onClick={() => onOpen(t.id)}>
                      <div className="tn">{t.name}</div>
                      <Ring v={t} />
                      <div className="tm"><Avatars o={t.o} />{t.st === "todo" || t.st === "prog" ? <span className="due">{dueText(t, today)}</span> : <Badge v={t} />}</div>
                    </button>
                  ))}
                  {s.note && <div className="empty">{s.note}</div>}
                  {!s.f.length && !s.note && s.k !== "here" && <div className="empty">Nothing open here.</div>}
                </div>
              </div>
            );
          })}
        </div>

        <div className="others" style={{ width: MW }}>
          <h4>Other lines through the same weeks</h4>
          <div className="legend" style={{ marginBottom: 14 }}><span>One bead per open project, at its due date</span></div>
          <div className="olines">
            {layout.others.map((o) => (
              <div key={o.key} className="oline" style={{ "--c": ws[o.key]?.color || "#888" }}>
                <div className="rail" />
                <span className="tag"><Icon k={o.key} />{ws[o.key]?.short || o.key}</span>
                {o.beads.map((b) => [
                  <i key={b.v.id} className={"pb " + b.v.st} title={tipOf(b.v, fmtDay)} onClick={() => onOpen(b.v.id)} style={{ left: b.x }} />,
                  b.label ? <span key={b.v.id + "_l"} className="plab" onClick={() => onOpen(b.v.id)} style={{ left: b.x + 11 }}>{b.label}</span> : null,
                ])}
                {o.after ? <span className="after">+{o.after} after {fmtDay(prod)}</span> : null}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
