import { useEffect, useState } from "react";
import { Pill } from "../ui";
import MoreInfo from "../MoreInfo";
import { researchByLine, comparison, fmtAsOf } from "../../lib/lineResearch";

export default function LineResearch({ C, supabase, line, lines = [], card, head }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState(null);

  useEffect(() => {
    let alive = true;
    supabase.from("formulation_specs").select("line,spec").then(({ data, error }) => {
      if (!alive) return;
      if (error) setErr(error.message);
      setRows(data || []);
    });
    return () => { alive = false; };
  }, [supabase]);

  if (err) return <div style={{ ...card, color: C.red, fontSize: 13.5 }}>Regulatory research: {err} <button onClick={() => setErr(null)} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer" }}>✕</button></div>;
  if (!rows) return null;
  const byLine = researchByLine(rows);
  const r = byLine[line.key];
  const all = byLine.portfolio;
  const cmp = comparison(byLine, lines, line.key);
  if (!r && !all) return null;

  const li = { fontSize: 13, color: C.text, lineHeight: 1.5 };
  const list = (items) => <ul style={{ margin: 0, paddingLeft: 18 }}>{items.map((t) => <li key={t} style={li}>{t}</li>)}</ul>;
  const sub = (t) => <div style={{ ...head(t, C.muted), marginTop: 12 }}>{t}</div>;
  const stamp = (x) => [x.as_of && `as of ${fmtAsOf(x.as_of)}`, "desk research, not legal advice"].filter(Boolean).join(" · ");

  return (
    <>
      {r && (
        <div style={card} data-testid="line-research">
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
            <div style={{ ...head("", C.text), fontSize: 15, marginBottom: 0 }}>{line.name} · regulatory status{r.subject && r.subject !== line.name ? ` — ${r.subject}` : ""}</div>
            {r.verdict && <Pill C={C} tone={r.verdict.tone}>{r.verdict.label}</Pill>}
            <span style={{ fontSize: 12.5, color: C.muted }}>{stamp(r)}</span>
            {r.source && <MoreInfo inline style={{ fontSize: 12.5, color: C.muted }}>{r.source} Get counsel sign-off before formulation spend.</MoreInfo>}
          </div>
          {r.bottom_line && <div style={{ fontSize: 13.5, color: C.text, lineHeight: 1.55, marginBottom: 4 }}>{r.bottom_line}</div>}

          {r.sections.length > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "10px 18px", marginTop: 10 }}>
              {r.sections.map((s) => (
                <div key={s.title}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: C.text, marginBottom: 2 }}>{s.title}</div>
                  {list(s.items)}
                </div>
              ))}
            </div>
          )}

          {r.actions.length > 0 && <>{sub("Next actions")}{list(r.actions)}</>}
          {r.questions.length > 0 && <>{sub("Open questions")}{list(r.questions)}</>}
          {r.sources.length > 0 && (
            <MoreInfo style={{ fontSize: 12.5, color: C.muted, marginTop: 10, lineHeight: 1.5 }}>
              Sources: {r.sources.join(" · ")}
            </MoreInfo>
          )}
        </div>
      )}

      {(all || cmp) && (
        <div style={card} data-testid="line-research-portfolio">
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
            <div style={{ ...head("", C.text), fontSize: 15, marginBottom: 0 }}>{all?.subject || "Across the lines"}</div>
            {all && <span style={{ fontSize: 12.5, color: C.muted }}>{stamp(all)}</span>}
          </div>
          {all?.bottom_line && <div style={{ fontSize: 13.5, color: C.text, lineHeight: 1.55, marginBottom: 8 }}>{all.bottom_line}</div>}

          {cmp && (
            <div style={{ overflowX: "auto", marginBottom: 4 }}>
              <table data-testid="line-research-compare" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead><tr>
                  <th style={{ textAlign: "left", padding: "4px 8px 4px 0" }} />
                  {cmp.cols.map((c) => (
                    <th key={c.key} style={{ textAlign: "left", padding: "4px 8px", fontSize: 12.5, fontWeight: 700, color: c.current ? C.text : C.muted,
                      borderBottom: "2px solid " + (c.current ? (line.color || C.text) : C.border) }}>
                      {c.subject}{c.subject !== c.name && <span style={{ fontWeight: 600, color: C.muted }}> · {c.name}</span>}
                    </th>
                  ))}
                </tr></thead>
                <tbody>{cmp.rows.map((row) => (
                  <tr key={row.key} style={{ borderTop: "1px solid " + C.border }}>
                    <td style={{ padding: "5px 8px 5px 0", color: C.muted, fontWeight: 600, whiteSpace: "nowrap", verticalAlign: "top" }}>{row.label}</td>
                    {row.cells.map((t, i) => (
                      <td key={cmp.cols[i].key} style={{ padding: "5px 8px", verticalAlign: "top", color: cmp.cols[i].current ? C.text : C.text2 || C.text, fontWeight: cmp.cols[i].current ? 600 : 400 }}>{t}</td>
                    ))}
                  </tr>))}</tbody>
              </table>
            </div>
          )}

          {all?.sections.length > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "10px 18px", marginTop: 10 }}>
              {all.sections.map((s) => (
                <div key={s.title}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: C.text, marginBottom: 2 }}>{s.title}</div>
                  {list(s.items)}
                </div>
              ))}
            </div>
          )}
          {all?.actions.length > 0 && <>{sub("For every line")}{list(all.actions)}</>}
          {all?.questions.length > 0 && <>{sub("Open questions")}{list(all.questions)}</>}
          {all?.sources.length > 0 && (
            <MoreInfo style={{ fontSize: 12.5, color: C.muted, marginTop: 10, lineHeight: 1.5 }}>
              Sources: {all.sources.join(" · ")}
            </MoreInfo>
          )}
        </div>
      )}
    </>
  );
}
