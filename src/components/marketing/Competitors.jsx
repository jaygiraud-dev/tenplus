import { useEffect, useMemo, useState } from "react";
import MoreInfo from "../MoreInfo";
import { Card, Tile, TileRow, Pill, Flag, PageHeader, Skeleton, Button, NUM, accent } from "../ui";
import { useCommitOnClose } from "../../lib/useAutoSave";
import { readLineups, activeLineup, DEFAULT_LINEUPS, DEFAULT_LINEUP_ID } from "../../lib/pricing";
import { loadCompetitors, dismissFact, setActive, addCompetitor, checkNow } from "../../lib/competitorData";
import {
  GROUPS, FLAG_LABEL, NEEDS_DECISION, ourPerCan, priceTable, latestSnapshots, checkedOn, openFlags, headline,
  metaAdLibraryUrl, tiktokAdsUrl, monthLabel,
} from "../../lib/competitorWatch";


const usd = (n) => `$${Number(n).toFixed(2)}`;
const range = (r) => (r ? (r[0] === r[1] ? usd(r[0]) : `${usd(r[0])}–${usd(r[1])}`) : "—");
const fmtDay = (iso) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "—");

function inline(text, C, key) {
  const parts = []; let rest = String(text); let i = 0;
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/;
  while (rest) {
    const m = re.exec(rest);
    if (!m) { parts.push(rest); break; }
    if (m.index) parts.push(rest.slice(0, m.index));
    parts.push(m[1] != null ? <strong key={`${key}-${i++}`}>{m[1]}</strong> : <a key={`${key}-${i++}`} href={m[3]} target="_blank" rel="noreferrer" style={{ color: C.text, textDecorationColor: accent(C).dot }}>{m[2]}</a>);
    rest = rest.slice(m.index + m[0].length);
  }
  return parts;
}
function Summary({ C, body }) {
  const lines = String(body || "").split(/\r?\n/).filter((l) => l.trim());
  return (
    <div style={{ padding: "4px 20px 18px", display: "flex", flexDirection: "column", gap: 7, fontSize: 14.5, lineHeight: 1.5, color: C.text }}>
      {lines.map((l, i) => {
        const h = /^#{1,3}\s+(.*)$/.exec(l);
        if (h) return <div key={i} style={{ fontWeight: 800, fontSize: 15 }}>{inline(h[1], C, i)}</div>;
        const b = /^\s*[-*•]\s+(.*)$/.exec(l);
        if (b) return <div key={i} style={{ paddingLeft: 16, textIndent: -12 }}>• {inline(b[1], C, i)}</div>;
        const arrow = /^\s*(→|->)\s*(.*)$/.exec(l);
        if (arrow) return <div key={i} style={{ paddingLeft: 16, color: C.text2 }}>→ {inline(arrow[2], C, i)}</div>;
        return <div key={i}>{inline(l, C, i)}</div>;
      })}
    </div>
  );
}

export default function Competitors({ C, supabase }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [month, setMonth] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const [adding, setAdding] = useState(false);

  const load = () => loadCompetitors(supabase).then(setData).catch((e) => setErr(e.message || String(e)));
  useEffect(() => {
    let alive = true;
    loadCompetitors(supabase).then((d) => alive && setData(d)).catch((e) => alive && setErr(e.message || String(e)));
    return () => { alive = false; };
  }, [supabase]);

  const run = async (fn) => { setErr(null); try { await fn(); } catch (e) { setErr(e.message || String(e)); } await load(); };
  async function check() {
    setBusy(true); setNote(null);
    try { setNote(await checkNow()); } catch (e) { setNote(e.message || String(e)); }
    await load(); setBusy(false);
  }

  const now = new Date().toISOString();
  const n = useMemo(() => {
    if (!data || data.missing) return null;
    const active = data.competitors.filter((c) => c.active);
    const lineups = readLineups(data.lineupGet);
    const lineup = activeLineup(data.lineupGet);
    const ours = ourPerCan((lineups[lineup.id] || DEFAULT_LINEUPS[DEFAULT_LINEUP_ID]).packs);
    const snaps = latestSnapshots(active, data.facts);
    const flags = openFlags(data.facts);
    return { active, ours, snaps, flags, table: priceTable(ours, active, snaps), tiles: headline(ours, snaps, data.facts, now) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const wrap = { margin: "0 auto" };
  const th = { textAlign: "left", fontSize: 12.5, color: C.text2, fontWeight: 700, padding: "10px 20px", borderBottom: "1px solid " + C.border, whiteSpace: "nowrap" };
  const td = { padding: "12px 20px", fontSize: 14, color: C.text, borderBottom: "1px solid " + C.border, ...NUM, verticalAlign: "top" };
  const muted = { padding: "4px 20px 18px", fontSize: 14, color: C.text2 };
  const info = { fontSize: 13, color: C.text2 };
  const link = { color: C.text, fontSize: 13, textDecorationColor: accent(C).dot };

  const header = (right) => (
    <PageHeader C={C} eyebrow="Market" title="Competitors" right={right}
      info={<MoreInfo inline style={info}>Ten brands we keep an eye on, once a month. On the 1st the OS reads each brand's public price list and the news about them; on the 2nd a short summary is written and posted to Dylan. Price per can is the list price divided by the cans in the pack. A flag means a price moved 5% or more, a new pack or drink appeared, a sale ran longer than 14 days, or the news mentions more than 50 doors, Florida, funding or a lawsuit. The first check is the baseline and flags nothing. Ads are checked by hand each month; the links on each brand open the Meta Ad Library and TikTok Creative Center.</MoreInfo>} />
  );

  if (!data) {
    return <div className="tv-enter" style={wrap}>{header(null)}{err ? <div style={{ color: C.rose, fontSize: 14 }}>{err}</div> : <Skeleton C={C} rows={6} />}</div>;
  }
  if (data.missing) {
    return <div className="tv-enter" style={wrap}>{header(null)}<Card C={C}><div style={muted}>Not set up yet. The competitor tables are not in the database (migration not run).</div></Card></div>;
  }

  const { active, ours, snaps, flags, table, tiles } = n;
  const reports = data.reports;
  const shown = reports.find((r) => r.month === month) || reports[0] || null;
  const lastRun = data.status?.at ? fmtDay(data.status.at) : null;

  return (
    <div className="tv-enter" style={wrap}>
      {header(<>
        <Button C={C} onClick={check} disabled={busy}>{busy ? "Checking…" : "↻ Check now"}</Button>
        <Button C={C} kind="primary" onClick={() => setAdding(true)}>+ Competitor</Button>
      </>)}

      {(err || note) && <div style={{ color: err ? C.rose : C.text2, fontSize: 14, marginBottom: 12 }}>{err || note}</div>}

      <TileRow min={210}>
        <Tile C={C} value={range(ours && [ours.low, ours.high])} unit="a can" label="TenPlus price"
          sub={tiles.setRange ? `The set: ${range(tiles.setRange)}` : "No price reads yet"}>
          <MoreInfo inline style={info}>Our pack prices divided by cans (4 · 8 · 12 · 24), from Unit economics. Below it, the lowest and highest per-can price across the brands whose price list we can read.</MoreInfo>
        </Tile>
        <Tile C={C} value={tiles.launches} label="Launches this month" sub="New drinks, lines and pack sizes">
          <MoreInfo inline style={info}>Drinks and pack sizes that appeared on a competitor's store since the last check.</MoreInfo>
        </Tile>
        <Tile C={C} value="By hand" label="Ads" sub="Ad Library links below">
          <MoreInfo inline style={info}>Active ads are not read by a tool. Each month the summary notes what was seen on the Meta Ad Library and TikTok Creative Center, or says ads were not checked.</MoreInfo>
        </Tile>
        <Tile C={C} value={tiles.regulatory} label="Regulatory moves" sub={tiles.regulatory ? "Kava / kratom news to re-verify" : "Nothing new"}>
          <MoreInfo inline style={info}>Kava and kratom headlines about bans, bills, the FDA or the DEA. Each is a proposal to re-verify a state rule, never a change.</MoreInfo>
        </Tile>
        <Tile C={C} value={tiles.decisions} label="Need a decision" loud={tiles.decisions > 0} tone={tiles.decisions > 0 ? "rose" : undefined}
          sub={tiles.flags ? `${tiles.flags} open flag${tiles.flags === 1 ? "" : "s"}` : "No open flags"}>
          <MoreInfo inline style={info}>Open flags about price, a new line, Florida or regulation.</MoreInfo>
        </Tile>
      </TileRow>

      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <Card C={C} flush title={shown ? `Summary · ${monthLabel(shown.month)}` : "Summary"}
          right={reports.length > 1 ? (
            <select aria-label="Month" value={shown.month} onChange={(e) => setMonth(e.target.value)}
              style={{ font: "inherit", fontSize: 13, color: C.text, background: C.inset, border: "1px solid " + C.border, borderRadius: 8, padding: "6px 10px" }}>
              {reports.map((r) => <option key={r.id} value={r.month}>{monthLabel(r.month)}</option>)}
            </select>
          ) : null}>
          {shown ? <Summary C={C} body={shown.body} />
            : <div style={muted}>No summary yet. The first is written on the 2nd of the month, after the first check.</div>}
        </Card>

        {flags.length > 0 && (
          <Card C={C} title="Flags">
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {flags.map((f) => {
                const c = data.competitors.find((x) => x.id === f.competitor_id);
                return (
                  <Flag key={f.id} C={C} tone={NEEDS_DECISION.has(f.flag) ? "rose" : "amber"} onDismiss={() => run(() => dismissFact(supabase, f.id))}>
                    <strong>{c ? c.name : "Category"}</strong> · {FLAG_LABEL[f.flag] || f.flag} · {f.flag_text}
                    {f.source_url && <> · <a href={f.source_url} target="_blank" rel="noreferrer" style={{ color: "inherit" }}>source ›</a></>}
                  </Flag>
                );
              })}
            </div>
          </Card>
        )}

        <Card C={C} flush title="Price per can"
          right={<MoreInfo inline style={info}>{`List price for the pack divided by its cans, from each brand's own store (direct to consumer). Ours first, from Unit economics (${DEFAULT_LINEUP_ID === "4_8_12" ? "4 · 8 · 12 · 24" : "the active lineup"}). A brand whose store blocks us is shown with the reason; check it by hand.`}</MoreInfo>}>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr><th style={th}>Brand</th><th style={th}>Per can</th><th style={th}>By pack</th><th style={th}>Checked on</th></tr></thead>
              <tbody>
                {table.map((r) => (
                  <tr key={r.id || "ours"}>
                    <td style={{ ...td, fontWeight: r.ours ? 800 : 600, whiteSpace: "nowrap" }}>{r.name} {r.ours && <Pill C={C} strong>Ours</Pill>}</td>
                    <td style={{ ...td, whiteSpace: "nowrap" }}>{r.summary ? range([r.summary.low, r.summary.high]) : <span style={{ color: C.text2 }}>—</span>}</td>
                    <td style={{ ...td, minWidth: 230 }}>{r.summary ? r.summary.packs.map((p) => `${p.cans}-pack ${usd(p.per_can)}`).join(" · ") : <span style={{ color: C.text2 }}>{r.blocked ? `Not read: ${r.blocked}` : r.ours ? "" : "Check by hand"}</span>}</td>
                    <td style={{ ...td, whiteSpace: "nowrap", color: C.text2 }}>{r.ours ? "Live" : fmtDay(r.checked)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card C={C} flush title="Brands"
          right={<span style={info}>{lastRun ? `Last check ${lastRun} · ${active.length} brands` : `${active.length} brands · not checked yet`}</span>}>
          <div>
            {["direct", "functional", "glance"].map((g) => {
              const rows = active.filter((c) => c.grp === g);
              if (!rows.length) return null;
              return (
                <div key={g}>
                  <div style={{ padding: "12px 20px 6px", fontSize: 12.5, fontWeight: 700, color: C.text2 }}>{GROUPS[g]}</div>
                  {rows.map((c) => {
                    const fs = data.facts.filter((f) => f.competitor_id === c.id);
                    const news = fs.filter((f) => f.kind === "news" && f.title).slice(0, 4);
                    const products = fs.filter((f) => f.kind === "product" && f.flag).slice(0, 3);
                    const snap = snaps[c.id];
                    return (
                      <div key={c.id} style={{ padding: "12px 20px", borderTop: "1px solid " + C.border }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "baseline" }}>
                          <div style={{ fontSize: 15, fontWeight: 800 }}>
                            {c.website ? <a href={c.website} target="_blank" rel="noreferrer" style={{ color: C.text }}>{c.name}</a> : c.name}
                            <span style={{ fontSize: 12.5, fontWeight: 600, color: C.text2, marginLeft: 10 }}>checked {fmtDay(checkedOn(data.facts, c.id))}</span>
                          </div>
                          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center" }}>
                            <a href={metaAdLibraryUrl(c.name)} target="_blank" rel="noreferrer" style={link}>Meta Ad Library ›</a>
                            <a href={tiktokAdsUrl(c.name)} target="_blank" rel="noreferrer" style={link}>TikTok Creative Center ›</a>
                            <button onClick={() => { if (window.confirm(`Stop watching ${c.name}?`)) run(() => setActive(supabase, c.id, false)); }}
                              aria-label={`Stop watching ${c.name}`} title="Stop watching"
                              style={{ border: "none", background: "transparent", color: C.text2, font: "inherit", fontSize: 14, cursor: "pointer", width: 32, height: 32 }}>✕</button>
                          </div>
                        </div>
                        {c.notes && <div style={{ fontSize: 13.5, color: C.text2, marginTop: 4 }}>{c.notes}</div>}
                        <div style={{ fontSize: 14, marginTop: 6, color: C.text2 }}>
                          {snap?.blockedSince ? "Price list blocked at the last check. " : ""}{!snap && !c.products_url ? "No price list we can read; check by hand." : ""}
                        </div>
                        {products.map((f) => <div key={f.id} style={{ fontSize: 14, marginTop: 4 }}>{f.flag_text}</div>)}
                        {news.map((f) => (
                          <div key={f.id} style={{ fontSize: 14, marginTop: 4 }}>
                            <a href={f.source_url} target="_blank" rel="noreferrer" style={{ color: C.text }}>{f.title}</a>
                            <span style={{ color: C.text2 }}> {f.source ? `· ${f.source} ` : ""}· {fmtDay(f.observed_at)}</span>
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {adding && <AddCompetitor C={C} onClose={() => setAdding(false)} onCommit={(d) => run(() => addCompetitor(supabase, d))} />}
    </div>
  );
}

function AddCompetitor({ C, onClose, onCommit }) {
  const [d, setD] = useState({ name: "", grp: "direct", website: "", products_url: "", news_query: "", instagram: "", tiktok: "", notes: "" });
  useCommitOnClose(d, (v) => (v.name || "").trim(), onCommit);
  useEffect(() => { const h = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [onClose]);
  const set = (k) => (e) => setD((p) => ({ ...p, [k]: e.target.value }));
  const inp = { width: "100%", boxSizing: "border-box", font: "inherit", fontSize: 16, color: C.text, background: C.inset, border: "1px solid " + C.border, borderRadius: 10, padding: "9px 12px", minHeight: 40 };
  const F = (label, child) => <label style={{ display: "block" }}><div style={{ fontSize: 12.5, color: C.text2, marginBottom: 4, fontWeight: 700 }}>{label}</div>{child}</label>;
  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 300 }} />
      <div role="dialog" aria-label="Add a competitor" style={{ position: "fixed", zIndex: 301, left: "50%", top: "50%", transform: "translate(-50%, -50%)", width: "min(520px, calc(100vw - 24px))", maxHeight: "calc(100vh - 24px)", overflowY: "auto", background: C.modalBg || C.card, border: "1px solid " + C.border, borderRadius: 16, padding: "20px 22px", boxSizing: "border-box" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <div style={{ fontSize: 17, fontWeight: 800 }}>Add a competitor</div>
          <button onClick={onClose} aria-label="Close" style={{ border: "none", background: "transparent", color: C.text, fontSize: 18, cursor: "pointer", width: 36, height: 36 }}>✕</button>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {F("Name", <input autoFocus value={d.name} onChange={set("name")} style={inp} placeholder="Brand name" />)}
          {F("Group", <select value={d.grp} onChange={set("grp")} style={inp}>{Object.entries(GROUPS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>)}
          {F("Website", <input value={d.website} onChange={set("website")} style={inp} placeholder="https://" />)}
          {F("Price list (Shopify products.json)", <input value={d.products_url} onChange={set("products_url")} style={inp} placeholder="https://store.com/products.json" />)}
          {F("News search", <input value={d.news_query} onChange={set("news_query")} style={inp} placeholder={'"Brand" kava'} />)}
          <div style={{ display: "flex", gap: 10 }}>
            <div style={{ flex: 1 }}>{F("Instagram", <input value={d.instagram} onChange={set("instagram")} style={inp} placeholder="@handle" />)}</div>
            <div style={{ flex: 1 }}>{F("TikTok", <input value={d.tiktok} onChange={set("tiktok")} style={inp} placeholder="@handle" />)}</div>
          </div>
          {F("Notes", <input value={d.notes} onChange={set("notes")} style={inp} />)}
        </div>
      </div>
    </>
  );
}
