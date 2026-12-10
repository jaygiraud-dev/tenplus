import { useEffect, useMemo, useRef, useState } from "react";
import { RAISE_ON } from "../../lib/features";
import { Card, Tile, TileRow, Pill, PageHeader, Segmented, StackBar, Skeleton, tone, DISPLAY, NUM } from "../ui.jsx";
import MoreInfo from "../MoreInfo.jsx";
import { loadDashboard, saveSetting } from "../../lib/dashboardData.js";
import {
  cashSign, raiseSign, run1Sign, buyersSign, contentSign, rosterCounts, creatorsSign, rank, statusSentence,
  seenNow, sinceLastLook, shouldSaveSeen, deckActivity, next30, money, moneyK, seenKey, pinsKey,
  doorsNow, ltvCac, LTV_CAC_TARGET,
} from "../../lib/vitalSigns.js";
import { firstTimeBuyers, pace, TARGET } from "../../lib/scoreboard.js";
import { contentSummary, pastPublishDate } from "../../lib/contentCards.js";
import { targetsOf, decideFlags } from "../../lib/contentPlan.js";
import { planMilestones } from "../../lib/planProgress.js";
import { resolveProductionDate, tentativeNote } from "../../lib/productionDate.js";
import { sourceStatus, STATE_TONE, STATE_LABEL } from "../../lib/dataSources.js";
import { ageOf } from "../../lib/financeStatements.js";
import { openRun1Inbound } from "../ops/Run1InboundSection.jsx";
import { openOutreach } from "../../lib/appNav.js";
import { SERIES } from "../../lib/outreach.js";

const DAY = 86400000;
const STATE = { off: { label: "Off course", tone: "amber" }, watch: { label: "Watching", tone: null }, ok: { label: "In range", tone: "teal" }, na: { label: "No data", tone: null } };
const STAGE_LABEL = { contacted: "Contacted", meeting: "Meeting", diligence: "Diligence", term_sheet: "Term sheet", docs: "Docs · wire", funded: "Funded" };
const INBOUND = [
  { stage: "landed", label: "landed" }, { stage: "moving", label: "on the way" }, { stage: "elsewhere", label: "landed elsewhere" },
  { stage: "waiting", label: "waiting to ship" }, { stage: "not_ordered", label: "not ordered" },
];
const isoLocal = (ms) => { const x = new Date(ms); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
const shortDay = (ms) => new Date(ms).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const when = (iso) => { const d = new Date(iso); return d.toLocaleDateString("en-US", { weekday: "short" }) + " " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); };

export default function CompanyDashboard({ C, supabase, currentUser, tasks = [], targets = [], prodTargetDate = null, prodTentative = false, copackerName = null, goTo }) {
  const [d, setD] = useState(null);
  const [pins, setPins] = useState([]);
  const now = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  const account = currentUser || "hendra";

  useEffect(() => {
    let alive = true;
    loadDashboard(supabase, { account }).then((x) => { if (alive) { setD(x); setPins(x.pins); } });
    return () => { alive = false; };
  }, [supabase, account]);

  const go = (tab, target) => goTo && goTo(tab, target);
  const fin = (sub) => go("powerman", { layer: "financial", financialSub: sub });
  const mkt = (sub) => go("powerman", { layer: "marketing", marketingSub: sub });
  const openRun1 = () => { go("timeline", { view: "gantt" }); openRun1Inbound(); };

  const v = useMemo(() => {
    if (!d) return null;
    const R = d.ranges;
    const prod = resolveProductionDate({ targetDate: prodTargetDate, tasks, targets });
    const tl = d.run1 && !d.run1.error ? d.run1.tl : null;
    const sales = d.sales && !d.sales.error ? d.sales : null;
    const ftb = sales ? firstTimeBuyers(sales) : null;
    const pc = ftb ? pace(ftb.total, today) : null;
    const cards = d.content && !d.content.error ? d.content.cards || [] : [];
    const summary = d.content && !d.content.error ? contentSummary(cards, new Date(), d.content.cadence) : null;
    const late = pastPublishDate(cards);
    const planT = d.plan && !d.plan.error ? targetsOf(d.plan.sections || []) : null;
    const verdicts = d.plan && !d.plan.error ? decideFlags(d.plan.experiments || [], today).length : 0;
    const rc = rosterCounts(d.roster, R, now);
    const raise = d.raise && !d.raise.error ? d.raise : null;
    const deck = deckActivity(raise?.links || [], raise?.investors || [], now);
    const counts = Object.fromEntries(INBOUND.map((x) => [x.stage, (tl?.rows || []).filter((r) => r.inbound?.stage === x.stage).length]));
    const signs = [
      cashSign(d.pulse, R, now),
      raiseSign(raise, now),
      run1Sign(tl, R, now, { tentative: prodTentative, copacker: copackerName }),
      buyersSign(ftb, pc),
      contentSign({ late: late.length, posted: summary ? summary.posted.length : 0, target: planT?.posts_per_week ?? null, verdicts }, R, now),
      creatorsSign(rc),
    ];
    const prodMs = prod?.date ?? tl?.target ?? null;
    const prodIso = prodMs ? isoLocal(prodMs) : null;
    const coming = next30({ milestones: planMilestones({ targets, tasks, events: d.events, productionDate: prodIso, productionTentative: prodTentative }, now), invoices: d.invoices }, now);
    const sources = sales ? sourceStatus(sales, today) : [];
    const cur = seenNow({ cash: d.pulse?.cash_now ?? null, raised: raise?.raised ?? null, landed: counts.landed, buyers: ftb?.total ?? null, posted: summary ? summary.posted.length : null, deckViews: deck.views }, now);
    const doors = doorsNow(sales?.accounts || [], d.growth);
    const lc = ltvCac(d.unitEcon);
    return { R, prod, prodMs, tl, ftb, pc, summary, late, planT, verdicts, rc, raise, deck, counts, signs, coming, sources, cur, doors, lc };
  }, [d, prodTargetDate, prodTentative, copackerName, tasks, targets]); // eslint-disable-line react-hooks/exhaustive-deps

  const since = useMemo(() => (d && v ? sinceLastLook(d.seen, v.cur) : null), [d, v]);
  const saved = useRef(false);
  useEffect(() => {
    if (!d || !v || saved.current || !shouldSaveSeen(d.seen)) return;
    const t = setTimeout(() => { saved.current = true; saveSetting(supabase, seenKey(account), v.cur); }, 10000);
    return () => clearTimeout(t);
  }, [d, v, supabase, account]);

  const togglePin = (key) => {
    const next = pins.includes(key) ? pins.filter((k) => k !== key) : [...pins, key];
    setPins(next);
    saveSetting(supabase, pinsKey(account), next);
  };

  const dateLine = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  if (!d || !v) return (
    <div style={{ padding: "28px 20px 80px" }}>
      <PageHeader C={C} eyebrow={dateLine} title="How TenPlus is doing" />
      <Skeleton C={C} rows={6} />
    </div>
  );

  const signs = v.signs.filter((s) => RAISE_ON || s.key !== "raise");
  const sign = (k) => v.signs.find((s) => s.key === k);
  const tiers = rank(signs.filter((s) => s.key !== "cash"), pins);
  const sentence = statusSentence(signs);
  const pulse = d.pulse;
  const raiseS = sign("raise"), run1S = sign("run1"), buyS = sign("buyers"), cashS = sign("cash");
  const toneOf = (s) => (s.state === "off" ? "amber" : undefined);
  const cashAge = d.pulseAt ? ageOf(d.pulseAt.slice(0, 10), new Date()) : null;
  const readingAge = d.reading?.as_of ? ageOf(d.reading.as_of, new Date()) : null;

  const renderArea = (s, big) => {
    const st = STATE[s.state] || STATE.na;
    const pinned = pins.includes(s.key);
    const open = { raise: () => fin("raise"), run1: openRun1, buyers: () => mkt("scoreboard"), content: () => mkt("content"), creators: () => mkt("influencer") }[s.key];
    return (
      <Card key={s.key} C={C} tone={s.state === "off" ? "amber" : undefined} style={{ display: "flex", flexDirection: "column" }}
        title={<span style={{ display: "flex", alignItems: "center", gap: 10 }}><span style={{ fontFamily: DISPLAY, fontSize: big ? 20 : 18, fontWeight: 600, color: C.text }}>{AREA_TITLE[s.key] || s.label}</span><Pill C={C} tone={st.tone}>{st.label}</Pill></span>}
        right={<span style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <button onClick={() => togglePin(s.key)} aria-pressed={pinned} aria-label={(pinned ? "Unpin " : "Pin ") + s.label} title={pinned ? "Unpin" : "Pin to the top"}
            style={{ border: "1px solid " + C.border, background: pinned ? C.inset : "transparent", color: pinned ? C.text : C.faint, borderRadius: 8, font: "inherit", fontSize: 12.5, fontWeight: 700, padding: "4px 9px", cursor: "pointer" }}>{pinned ? "Pinned" : "Pin"}</button>
          {open && <button onClick={open} style={linkBtn(C)}>Open ›</button>}
        </span>}>
        {AREA_BODY[s.key]?.(s)}
        {s.why && <div style={{ fontSize: 13.5, fontWeight: 700, color: s.state === "off" ? C.amber : C.text2, marginTop: 12 }}>{s.why}</div>}
      </Card>
    );
  };
  const AREA_TITLE = { raise: "Investors", run1: "Production", buyers: "Sales", content: "Content", creators: "Creators & PR" };
  const AREA_BODY = {
    raise: () => {
      const r = v.raise;
      if (!r) return <Empty C={C}>{d.raise?.error ? "Couldn't load the round." : "No round set in Raise › Settings."}</Empty>;
      if (!r.round) return <Empty C={C}>No round set in Raise › Settings.</Empty>;
      const by = r.rollup.byStage || {};
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {Object.keys(STAGE_LABEL).map((k) => (
              <div key={k} style={{ flex: "1 1 76px", textAlign: "center", padding: "8px 4px", borderRadius: 10, background: k === "funded" ? C.tealTint : k === "docs" ? C.amberTint : C.inset }}>
                <div style={{ fontSize: 19, fontWeight: 800, color: C.text, ...NUM }}>{by[k] || 0}</div>
                <div style={{ fontSize: 12, fontWeight: 700, color: C.text2 }}>{STAGE_LABEL[k]}</div>
              </div>
            ))}
          </div>
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 800, color: C.text2, marginBottom: 6 }}>Warming up: opened the deck this week</div>
            {v.deck.warming.length ? v.deck.warming.slice(0, 3).map((w) => (
              <div key={w.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 14, padding: "3px 0" }}>
                <span style={{ color: C.text }}>{w.name}</span><span style={{ color: C.text2, ...NUM }}>{w.views} view{w.views === 1 ? "" : "s"} · {new Date(w.last).toLocaleDateString("en-US", { weekday: "short" })}</span>
              </div>
            )) : <div style={{ fontSize: 14, color: C.text2 }}>Nobody this week.</div>}
          </div>
          <div style={{ fontSize: 13.5, color: C.text2, borderTop: "1px solid " + C.border, paddingTop: 10 }}>
            {v.deck.opened} of {v.deck.links} decks opened · {v.deck.views} views · {moneyK(r.raised)} of {moneyK(r.rollup.target)} in
          </div>
        </div>
      );
    },
    run1: () => {
      if (!v.tl) return <Empty C={C}>{d.run1?.error ? "Couldn't load Run 1." : "No production date set."}</Empty>;
      const spare = v.tl.slipDays == null ? null : -v.tl.slipDays;
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <Big C={C} value={shortDay(v.tl.target)} sub={[prodTentative ? tentativeNote(copackerName) : "", spare == null ? "" : spare < 0 ? `${-spare} days behind` : `${spare} day${spare === 1 ? "" : "s"} to spare`].filter(Boolean).join(" · ")} />
          <StackBar C={C} parts={[{ n: v.counts.landed, color: C.tealDot }, { n: v.counts.moving, color: C.tealLine }, { n: v.counts.elsewhere, color: C.amberDot }, { n: v.counts.waiting, color: C.goldText }, { n: v.counts.not_ordered, color: C.border }]} />
          <div style={{ fontSize: 13.5, color: C.text2 }}>{INBOUND.filter((x) => v.counts[x.stage]).map((x) => `${v.counts[x.stage]} ${x.label}`).join(" · ") || "No suppliers yet"}</div>
        </div>
      );
    },
    buyers: () => (
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <Big C={C} value={`${v.ftb?.total ?? 0} / ${TARGET.buyers}`} sub={`first-time buyers by ${new Date(TARGET.by + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })}`} />
        <div style={{ fontSize: 13.5, color: C.text2 }}>Online {v.ftb?.online ?? 0} · retail {v.ftb?.retail ?? 0}{v.pc?.started ? ` · should be about ${Math.round(v.pc.expected)} today` : " · pace starts Dec 1"}</div>
      </div>
    ),
    content: () => {
      const s = v.summary;
      if (!s) return <Empty C={C}>Couldn't load content.</Empty>;
      const target = v.planT?.posts_per_week;
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <Big C={C} value={String(v.late.length)} sub="cards past their publish date" />
          {target ? <Bar C={C} label="Posts out this week vs the plan" right={`${s.posted.length} of ${target}`} pct={Math.min(100, (100 * s.posted.length) / target)} color={C.violetDot} /> : null}
          <Pairs C={C} rows={[["Your move", s.yours.length], ["Going out soon", s.going.length], ["Experiments needing a verdict", v.verdicts]]} />
        </div>
      );
    },
    creators: () => (
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <Big C={C} value={String(v.rc.active)} sub="active creators" />
        <Pairs C={C} rows={[["Quiet for " + v.R.creator_quiet_days + "+ days", v.rc.quiet], ["Press to pitch · pitched · replied", `${v.rc.toPitch} · ${v.rc.pitched} · ${v.rc.responded}`], ["Coverage ran", v.rc.coverage]]} />
      </div>
    ),
  };

  const months = pulse?.months || [];
  const chart = flightPath(C, months, pulse, v.R.cash_floor);

  return (
    <div style={{ padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 22 }}>
      <PageHeader C={C} eyebrow={dateLine} title="How TenPlus is doing" style={{ marginBottom: 0 }}
        info={<MoreInfo inline style={{ fontSize: 13, color: C.text2 }}>Company performance in one place, quiet unless something is off course. Each area has a normal range (settings dashboard_ranges); it moves up when it leaves the range, and the most consequential and soonest goes first. Pin an area to keep it at the top. What needs you lives in the Gantt › List.</MoreInfo>}
        right={<button onClick={() => go("timeline", { view: "list" })} style={linkBtn(C)}>What needs you: Gantt › List ›</button>} />

      {sentence.length > 0 && (
        <p style={{ margin: 0, fontSize: 18.5, lineHeight: 1.5, color: C.text2 }}>
          {sentence.map((p, i) => <span key={i} style={{ color: p.tone === "rose" ? C.amber : C.text2, fontWeight: p.tone === "rose" ? 700 : 400 }}>{p.text} </span>)}
        </p>
      )}
      {since && since.changes.length > 0 && (
        <div style={{ fontSize: 13.5, color: C.text2, marginTop: -10 }}><b style={{ color: C.text }}>Since you last looked</b> ({when(since.at)}): {since.changes.join(" · ")}</div>
      )}

      <TileRow min={230} style={{ marginBottom: 0 }}>
        <Tile C={C} tone={cashS.state === "off" ? "amber" : "gold"} value={pulse?.cash_now != null ? money(pulse.cash_now) : "—"} label="Cash now" onClick={() => fin("overview")}
          sub={pulse ? `${pulse.runway_months == null ? "Lasts past the forecast" : pulse.runway_months + " months runway"}${readingAge ? ` · bank reading ${readingAge.days}d old` : ""}` : "Open Finance once to load cash"} />
        {RAISE_ON && (<Tile C={C} tone={raiseS.state === "off" ? "amber" : "gold"} value={v.raise?.round ? moneyK(v.raise.raised) : "—"} unit={v.raise?.round ? `of ${moneyK(v.raise.rollup.target)}` : undefined} label="Raised" onClick={() => fin("raise")}
          sub={v.raise?.openTier ? `${v.raise.openTier.name || "Tier"}: ${moneyK(v.raise.openTier.committed)} of ${moneyK(v.raise.openTier.size)}${raiseS.expected != null ? ` · should be ~${moneyK(raiseS.expected)}` : ""}` : null}>
          {v.raise?.openTier && <PaceBar C={C} pct={(100 * v.raise.openTier.committed) / (v.raise.openTier.size || 1)} mark={raiseS.expected != null ? (100 * raiseS.expected) / (v.raise.openTier.size || 1) : null} color={raiseS.state === "off" ? C.amberDot : C.goldText} />}
        </Tile>)}
        <Tile C={C} tone={toneOf(run1S) || "teal"} value={v.prodMs ? new Date(v.prodMs).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "—"} unit={v.prodMs ? (v.prodMs < now - DAY ? "· passed" : `${prodTentative ? "· tentative " : ""}· ${Math.max(0, Math.ceil((v.prodMs - now) / DAY))} days`) : undefined} label="Run 1 production" onClick={openRun1}
          sub={run1S.state === "na" ? (v.prod ? `From the ${v.prod.sourceLabel}${prodTentative ? ` · ${tentativeNote(copackerName)}` : ""}` : "No production date set") : run1S.why || (v.tl?.slipDays != null ? `On course · ${-v.tl.slipDays} days to spare` : "On course")} />
        <Tile C={C} tone={toneOf(buyS) || "violet"} value={`${v.ftb?.total ?? 0}`} unit={`/ ${TARGET.buyers}`} label="First-time buyers" onClick={() => mkt("scoreboard")}
          sub={`Online ${v.ftb?.online ?? 0} · retail ${v.ftb?.retail ?? 0}${v.pc?.started ? "" : " · pace starts Dec 1"}`}>
          <PaceBar C={C} pct={v.ftb?.total ?? 0} mark={v.pc?.started ? v.pc.expected : null} color={C.violetDot} />
        </Tile>
        <Tile C={C} tone="teal" value={`${v.doors.now}`} unit={v.doors.plan != null ? `/ ${v.doors.plan.toLocaleString("en-US")} by ${v.doors.by}` : undefined} label="Doors" onClick={() => mkt("crm")}
          sub={v.doors.plan != null ? "Stocked now · the plan is the Forecast's" : "Stocked now · open the Forecast once for the plan"}>
          {v.doors.plan > 0 && <PaceBar C={C} pct={(100 * v.doors.now) / v.doors.plan} color={C.tealDot || C.acc} />}
        </Tile>
        <Tile C={C} tone={v.lc ? (v.lc.ok ? "teal" : "amber") : "grey"} value={v.lc ? `${v.lc.ratio.toFixed(1)}×` : "—"} label="LTV:CAC" onClick={() => fin("unit_econ")}
          sub={v.lc ? `LTV ${money(v.lc.ltv)} · CAC ${money(v.lc.cac)}${v.lc.aov ? ` · AOV ${money(v.lc.aov)}` : ""} · aim ${LTV_CAC_TARGET}×+${(ageOf(d.unitEconAt, new Date())?.days ?? 0) > 1 ? ` · ${ageOf(d.unitEconAt, new Date()).days}d old` : ""}` : "Open Unit economics once to load it"} />
      </TileRow>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 20, alignItems: "stretch" }}>
        <Card C={C} title="Flight path · cash, next 6 months" style={{ flex: "999 1 620px" }}
          right={<button onClick={() => fin("budget")} style={linkBtn(C)}>Budget ›</button>}>
          {chart || <Empty C={C}>Open Finance once — it saves the cash forecast for this chart.</Empty>}
          {pulse && (
            <div style={{ display: "flex", gap: 18, flexWrap: "wrap", fontSize: 13, color: C.text2, marginTop: 8 }}>
              {pulse.low && <span><b style={{ color: pulse.low.cash < v.R.cash_floor ? C.amber : C.text }}>Lowest month-end {money(pulse.low.cash)}</b> · {pulse.low.label}</span>}
              <span>Safety floor {money(v.R.cash_floor)}</span>
              {cashAge && <span style={{ color: cashAge.stale ? C.amber : C.text2 }}>Finance's figures last changed {cashAge.days === 0 ? "today" : cashAge.days + "d ago"}</span>}
            </div>
          )}
        </Card>
        <Card C={C} title="Next 30 days" style={{ flex: "1 1 320px" }} right={<button onClick={() => mkt("plan_progress")} style={linkBtn(C)}>Milestones ›</button>}>
          {v.coming.length ? v.coming.slice(0, 9).map((x, i) => (
            <div key={x.key} style={{ display: "grid", gridTemplateColumns: "92px minmax(0,1fr)", gap: 10, padding: "9px 0", borderTop: i ? "1px solid " + C.border : "none", fontSize: 14, alignItems: "baseline" }}>
              <b style={{ fontSize: 13, color: x.kind === "launch" ? C.rose : x.late ? C.amber : x.kind === "production" ? C.tealText : C.text, ...NUM }}>{shortDay(x.date)}</b>
              <span style={{ color: C.text, fontWeight: x.kind === "launch" ? 800 : 400 }}>{x.name}</span>
            </div>
          )) : <Empty C={C}>Nothing in the next 30 days.</Empty>}
        </Card>
      </div>

      <CampaignsCard C={C} campaigns={d.campaigns || []} />

      {tiers.pinned.length > 0 && <Tier C={C} label="Pinned" dot={C.text}><Grid big>{tiers.pinned.map((s) => renderArea(s, true))}</Grid></Tier>}
      {tiers.off.length > 0 && <Tier C={C} label="Off course" dot={C.amberDot}><Grid big>{tiers.off.map((s) => renderArea(s, true))}</Grid></Tier>}
      {tiers.watch.length > 0 && <Tier C={C} label="Watching" dot={C.faint}><Grid>{tiers.watch.map((s) => renderArea(s, false))}</Grid></Tier>}
      {tiers.ok.length > 0 && (
        <Tier C={C} label="In range" dot={C.tealDot}>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            {tiers.ok.map((s) => (
              <button key={s.key} onClick={() => togglePin(s.key)} title="Pin to the top" style={{ display: "inline-flex", gap: 8, alignItems: "baseline", font: "inherit", fontSize: 14, color: C.text2, background: C.inset, border: "1px solid " + C.border, borderRadius: 999, padding: "6px 14px", cursor: "pointer" }}>
                <b style={{ color: C.text }}>{AREA_TITLE[s.key] || s.label}</b>{s.state === "na" ? (s.why || "no data") : quietLine(s, v)}
              </button>
            ))}
          </div>
        </Tier>
      )}

      {v.sources.length > 0 && (
        <div style={{ display: "flex", gap: 18, flexWrap: "wrap", alignItems: "center", padding: "12px 18px", border: "1px solid " + C.border, borderRadius: 14, background: C.inset, fontSize: 12.5, color: C.text2 }}>
          <b style={{ color: C.text }}>Data</b>
          {v.sources.filter((s) => s.state !== "later").map((s) => (
            <span key={s.key} style={{ display: "inline-flex", alignItems: "center", gap: 6 }} title={s.detail || ""}>
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: tone(C, STATE_TONE[s.state]).dot }} />{s.label} · {STATE_LABEL[s.state]}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

const sendTime = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: SERIES.tz }) : "");
function CampaignsCard({ C, campaigns }) {
  const live = campaigns.filter((c) => c.running > 0);
  return (
    <Card C={C} title="Outreach campaigns" right={<button onClick={() => openOutreach()} style={linkBtn(C)}>Outreach ›</button>}>
      {campaigns.length ? campaigns.map((c, i) => {
        const people = c.running + c.done + c.stopped;
        const stops = Object.entries(c.stops);
        return (
          <button key={c.key} onClick={() => openOutreach(c.audience)}
            style={{ display: "grid", gridTemplateColumns: "minmax(0,1.3fr) minmax(0,1fr) minmax(0,1.4fr)", gap: 14, alignItems: "center", width: "100%", textAlign: "left", font: "inherit", color: C.text, background: "none", border: "none", borderTop: i ? "1px solid " + C.border : "none", padding: "12px 0", cursor: "pointer" }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 800 }}>{c.label}</div>
              <div style={{ fontSize: 12.5, color: C.text2 }}>{c.running} running · {c.done} finished{c.stopped ? ` · ${c.stopped} stopped` : ""}</div>
            </div>
            <div>
              <StackBar C={C} parts={[{ n: c.sentEmails, color: C.tealDot }, { n: Math.max(0, people * c.steps - c.sentEmails), color: C.border }]} />
              <div style={{ fontSize: 12.5, color: C.text2, marginTop: 4, ...NUM }}>{c.sentEmails} of {people * c.steps} emails sent</div>
            </div>
            <div style={{ fontSize: 13.5, color: C.text }}>
              {c.next && <div><b>Next: {sendTime(c.next)}</b><span style={{ color: C.text2 }}> · {c.nextCount} email{c.nextCount === 1 ? "" : "s"} in Dylan's Drafts</span></div>}
              {c.handDrafts > 0 && <div><b>{c.handDrafts} draft{c.handDrafts === 1 ? "" : "s"}{c.handSteps.length ? ` of email ${c.handSteps.join(" / ")}` : ""} waiting to be sent</b><span style={{ color: C.text2 }}> · not scheduled, sent by hand</span></div>}
              {!c.next && !c.handDrafts && <span style={{ color: C.text2 }}>{c.running ? "Next email not drafted yet" : "Nothing waiting to send"}</span>}
              {stops.length > 0 && <div style={{ fontSize: 12.5, color: C.amber }}>{stops.map(([k, n]) => `${k} ${n}`).join(" · ")}</div>}
            </div>
          </button>
        );
      }) : <Empty C={C}>No campaign running. Start one on Mail › Outreach — Vendors, or Investors with Rapport email 1.</Empty>}
      {campaigns.length > 0 && !live.length && <div style={{ fontSize: 12.5, color: C.faint, paddingTop: 6 }}>Every campaign has finished or stopped.</div>}
    </Card>
  );
}

function quietLine(s, v) {
  if (s.key === "creators") return `${v.rc.active} active · ${v.rc.pitched} pitched`;
  if (s.key === "content") return `${v.summary ? v.summary.posted.length : 0} out this week`;
  if (s.key === "buyers") return `${v.ftb?.total ?? 0} of 100`;
  if (s.key === "run1") return "on course";
  if (s.key === "raise") return "on pace";
  return "";
}

const linkBtn = (C) => ({ background: "none", border: "none", color: C.tealText, font: "inherit", fontSize: 13.5, fontWeight: 800, cursor: "pointer", padding: "4px 2px" });
function Empty({ C, children }) { return <div style={{ fontSize: 14, color: C.text2, padding: "6px 0" }}>{children}</div>; }
function Big({ C, value, sub }) {
  return <div style={{ fontSize: 30, fontWeight: 800, color: C.text, lineHeight: 1.1, ...NUM }}>{value} {sub && <span style={{ fontSize: 15, color: C.text2, fontWeight: 700 }}>{sub}</span>}</div>;
}
function Pairs({ C, rows }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: "6px 12px", fontSize: 14 }}>
      {rows.map(([k, val]) => [<span key={k + "k"} style={{ color: C.text2 }}>{k}</span>, <b key={k + "v"} style={{ color: C.text, ...NUM }}>{val}</b>])}
    </div>
  );
}
function Bar({ C, label, right, pct, color }) {
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 6 }}><b style={{ color: C.text }}>{label}</b><span style={{ color: C.text2 }}>{right}</span></div>
      <div style={{ height: 10, borderRadius: 5, background: C.inset, overflow: "hidden" }}><div className="tv-fill" style={{ width: Math.max(0, Math.min(100, pct)) + "%", height: "100%", background: color }} /></div>
    </div>
  );
}
function PaceBar({ C, pct, mark, color }) {
  return (
    <div style={{ position: "relative", height: 10, borderRadius: 5, background: C.inset, margin: "4px 0 2px" }}>
      <div className="tv-fill" style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: Math.max(0, Math.min(100, pct)) + "%", borderRadius: 5, background: color }} />
      {mark != null && <div aria-hidden="true" title="Where it should be today" style={{ position: "absolute", top: -4, left: `calc(${Math.max(0, Math.min(100, mark))}% - 1px)`, width: 2, height: 18, background: C.text }} />}
    </div>
  );
}
function Tier({ C, label, dot, children }) {
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 800, color: C.text2 }}><span style={{ width: 8, height: 8, borderRadius: "50%", background: dot }} />{label}</div>
      {children}
    </section>
  );
}
function Grid({ big, children }) {
  return <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fit, minmax(${big ? 420 : 300}px, 1fr))`, gap: 20 }}>{children}</div>;
}

function flightPath(C, months, pulse, floor) {
  if (!months.length) return null;
  const pts = months.map((m) => ({ ...m, v: m.actual ?? m.plan })).filter((m) => m.v != null);
  if (pts.length < 2) return null;
  const W = 900, H = 250, L = 64, Rr = 16, T = 18, B = 36;
  const vals = [...pts.map((p) => p.v), floor, 0];
  const lo = Math.min(...vals), hi = Math.max(...vals) * 1.08 || 1;
  const x = (i) => L + (i * (W - L - Rr)) / (months.length - 1);
  const y = (val) => T + ((hi - val) * (H - T - B)) / (hi - lo || 1);
  const idx = (m) => months.findIndex((q) => q.m === m);
  const line = (arr) => arr.map((p, i) => `${i ? "L" : "M"}${x(idx(p.m)).toFixed(1)} ${y(p.v).toFixed(1)}`).join(" ");
  const actual = pts.filter((p) => p.actual != null);
  const ahead = pts.filter((p) => p.plan != null);
  const join = actual.length && ahead.length ? [actual[actual.length - 1], ...ahead] : ahead;
  const nowX = x(Math.max(0, idx(pulse.now_month)));
  const low = pulse.low && idx(pulse.low.m) >= 0 ? pulse.low : null;
  const ticks = [hi, (hi + lo) / 2, lo].map((t) => Math.round(t / 1000) * 1000);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Month-end cash: actual to now, then the Budget's forecast.${low ? ` Lowest ${money(low.cash)} in ${low.label}.` : ""}`} style={{ width: "100%", height: "auto", display: "block" }}>
      <rect x={L} y={y(floor)} width={W - L - Rr} height={Math.max(0, y(lo) - y(floor))} fill={C.roseTint} />
      <line x1={L} x2={W - Rr} y1={y(floor)} y2={y(floor)} stroke={C.roseLine} strokeWidth="1.5" />
      <text x={L + 6} y={y(floor) + 15} fontSize="12" fill={C.rose} fontWeight="700">safety floor {money(floor)}</text>
      {ticks.map((t, i) => <text key={i} x={L - 8} y={y(t) + 4} fontSize="11.5" fill={C.faint} textAnchor="end">{moneyK(t)}</text>)}
      {lo < 0 && <line x1={L} x2={W - Rr} y1={y(0)} y2={y(0)} stroke={C.border} />}
      {months.map((m, i) => <text key={m.m} x={x(i)} y={H - 12} fontSize="12" fill={m.m === pulse.now_month ? C.text : C.faint} fontWeight={m.m === pulse.now_month ? 800 : 400} textAnchor="middle">{m.label.slice(0, 3)}</text>)}
      <line x1={nowX} x2={nowX} y1={T} y2={H - B} stroke={C.text} strokeDasharray="2 4" />
      <text x={nowX + 6} y={T + 10} fontSize="12" fill={C.text} fontWeight="800">now</text>
      {actual.length > 1 && <path d={line(actual)} fill="none" stroke={C.text} strokeWidth="3" />}
      {join.length > 1 && <path d={line(join)} fill="none" stroke={C.text} strokeWidth="3" strokeDasharray="7 6" />}
      {low && <>
        <circle cx={x(idx(low.m))} cy={y(low.cash)} r="6" fill={low.cash < floor ? C.roseFill : C.amberDot} />
        <text x={Math.min(W - 200, x(idx(low.m)) + 10)} y={y(low.cash) + 22} fontSize="12.5" fill={low.cash < floor ? C.rose : C.amber} fontWeight="800">low {money(low.cash)} · {low.label}</text>
      </>}
    </svg>
  );
}
