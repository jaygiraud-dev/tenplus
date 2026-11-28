import { useEffect, useMemo, useState } from "react";
import { RAISE_ON } from "../../lib/features";
import { Card, CardTitle, Tile, TileRow, Pill, Dot, StackBar, PageHeader, NUM, Skeleton } from "../ui";
import { derive } from "../../lib/cashOnHand";
import { normEvents, roundsOf, investorsOf, roundRollup } from "../../lib/financing";
import { pnlModel, pnlBounds, balanceSheet, spendCoverage, ageOf, isoDay } from "../../lib/financeStatements";
import { cashAccountIds, bankRec } from "../../lib/cashActuals";
import { loadLedger } from "../../lib/ledgerData";
import { pnlFrom, balanceSheetFrom } from "../../lib/ledger";
import { financeAlerts, lateFundingEvents } from "../../lib/financeOverview";
import { needsReceipt } from "../../lib/categories";
import { canon } from "../../lib/deckMetrics";
import { invoiceKey } from "../receipts/invoices";


const money = (n) => (n == null || isNaN(n) ? "—" : `${n < 0 ? "−" : ""}$${Math.round(Math.abs(Number(n))).toLocaleString()}`);
const short = (n) => {
  if (n == null || isNaN(n)) return "—";
  const a = Math.abs(n), s = n < 0 ? "−" : "";
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(a >= 1e7 ? 0 : 2)}M`;
  if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(1)}K`;
  return `${s}$${Math.round(a).toLocaleString()}`;
};
const DECK_SECTIONS = [{ key: "unit_economics", label: "Unit economics" }, { key: "growth", label: "Growth engine" }];
const DISMISS_KEY = "tenplus_fin_overview_dismissed";

export default function FinanceOverview({ C, supabase, budget, go }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [dismissed, setDismissed] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem(DISMISS_KEY) || "[]")); } catch { return new Set(); } });
  const [leaving, setLeaving] = useState(null);
  const dismiss = (key) => { setLeaving(key); setTimeout(() => { setLeaving(null); setDismissed((p) => { const n = new Set(p); n.add(key); try { localStorage.setItem(DISMISS_KEY, JSON.stringify([...n])); } catch {  } return n; }); }, 170); };

  useEffect(() => {
    let alive = true;
    (async () => {
      const q = (t, cols) => supabase.from(t).select(cols);
      const res = await Promise.all([
        q("cash_readings", "*"),
        q("financing_events", "*"),
        q("receipts", "id,type,status,vendor,amount,amount_usd,currency,due_date,paid_date,paid_from,date,bucket,invoice_number"),
        q("transactions", "id,date,amount,amount_usd,category,bucket,status,source,receipt_id,source_account_id,cleared_by_reading"),
        q("people", "monthly_cost,start_date,end_date,active,payroll_key"),
        q("raw_inventory", "code,vendor_id,unit,on_hand"),
        q("vendor_prices", "vendor_id,product_code,min_qty,price_per_unit"),
        q("production_runs", "sku_id,cans,status"),
        supabase.from("unit_economics").select("sku_id,mfg_cogs_per_can").limit(1000),
        supabase.from("cash_position").select("*").limit(1).maybeSingle(),
        q("finance_settings", "*"),
        q("deck_metrics", "section,data"),
        supabase.from("deck_snapshots").select("data,is_current").eq("is_current", true).limit(1).maybeSingle(),
        q("card_registry", "id,in_cash_now"),
      ]);
      const bc = await supabase.from("bank_credits").select("date,amount,source_account_id");
      let ledger = null;
      try { ledger = await loadLedger(supabase); } catch { ledger = null; }
      if (!alive) return;
      const bad = res.find((r) => r.error);
      if (bad) setErr(bad.error.message);
      const [cr, fe, rc, tx, pe, iv, vp, ru, ue, cp, fs, dm, ds, cards] = res.map((r) => r.data);
      const fmap = {}; (fs || []).forEach((x) => { fmap[x.key] = x; });
      setD({ readings: cr || [], events: normEvents(fe || []), receipts: rc || [], txns: tx || [], people: pe || [], inv: iv || [], prices: vp || [],
        runs: ru || [], econ: ue || [], cashRow: cp || null, fs: fmap, deckMetrics: dm || [], deckCurrent: ds || null, cashAccounts: cards ? cashAccountIds(cards) : null, credits: bc.error ? [] : (bc.data || []), ledger });
    })();
    return () => { alive = false; };
  }, [supabase]);

  const today = useMemo(() => new Date(), []);
  const m = useMemo(() => {
    if (!d) return null;
    const cash = derive(d.readings);
    const reading = cash.latest;
    const confirmed = d.txns.filter((t) => t.status === "confirmed");
    const ytd = pnlBounds("ytd", today);
    const pnl = d.ledger ? pnlFrom(d.ledger.journal, { from: isoDay(ytd.start), to: isoDay(ytd.end) })
      : pnlModel({ txns: confirmed, people: d.people, bounds: ytd });
    const lbs = d.ledger ? balanceSheetFrom(d.ledger.journal, isoDay(today)) : null;
    const bs = balanceSheet({ txns: confirmed, receipts: d.receipts, people: d.people, inv: d.inv, prices: d.prices, runs: d.runs, econ: d.econ,
      cashRow: d.cashRow, fs: d.fs, finEvents: d.events, asOf: isoDay(today), cashAccounts: d.cashAccounts });
    const coverage = spendCoverage(d.receipts, d.txns);

    const paidKeys = new Set(d.receipts.filter((r) => (r.type === "invoice" || r.type === "quote") && r.status === "paid").map(invoiceKey).filter(Boolean));
    const seen = new Set();
    const invoices = d.receipts.filter((r) => {
      if (!(r.type === "invoice" || r.type === "quote") || r.status !== "pending") return false;
      const k = invoiceKey(r);
      if (k && (paidKeys.has(k) || seen.has(k))) return false;
      if (k) seen.add(k);
      return true;
    });
    const needsBankLine = d.receipts.filter((r) => ["unmatched", "booked"].includes(r.status) && ["receipt", "other", "contract"].includes(r.type)).length;
    const bankNoReceipt = d.txns.filter((t) => t.source === "csv" && !t.receipt_id && (t.status === "imported" || (t.status === "confirmed" && needsReceipt(t)))).length;
    const deckChanged = d.deckCurrent ? DECK_SECTIONS.filter((s) => {
      const row = d.deckMetrics.find((x) => x.section === s.key);
      if (!row) return false;
      const pub = d.deckCurrent.data?.[s.key];
      return pub == null || canon(row.data) !== canon(pub);
    }).map((s) => s.label) : [];
    const lateFunding = lateFundingEvents(d.events, today);

    const rounds = roundsOf(d.events).filter((r) => r.status !== "closed" && r.status !== "lost")
      .map((r) => ({ r, inv: investorsOf(d.events, r.id) })).filter((x) => x.inv.length)
      .sort((a, b) => (Number(b.r.expected_amount) || 0) - (Number(a.r.expected_amount) || 0));
    const raise = rounds[0] ? { round: rounds[0].r, ...roundRollup(rounds[0].r, rounds[0].inv) } : null;

    const rs = derive(d.readings).readings.filter((r) => r.as_of);
    const [rFrom, rTo] = rs.slice(-2);
    const rec = rs.length >= 2 && rFrom.as_of !== rTo.as_of
      ? bankRec({ from: rFrom, to: rTo, lines: d.txns.filter((t) => t.status === "confirmed" || t.status === "imported"), credits: d.credits, cashAccounts: d.cashAccounts || new Set() })
      : null;
    const bankGap = rec ? { from: rFrom.as_of, to: rTo.as_of, difference: rec.difference } : null;
    const toExplain = lbs ? Math.round(((lbs.equity.find((e) => e.acct === "opening")?.amount || 0) + lbs.suspense) * 100) / 100 : null;
    const alerts = financeAlerts({ today, signals: budget.signals, reading, invoices, coverage, bsGap: lbs ? null : bs.gap, toExplain, needsBankLine, bankNoReceipt, deckChanged, lateFunding, bankGap });
    return { reading, pnl, bs, lbs, alerts, raise, lateFunding, invoices };
  }, [d, budget.signals, today]);

  if (err && !m) return <div style={{ padding: 24, color: C.rose }}>Couldn't load Finance: {err}</div>;
  if (!m) return <div style={{ padding: 24 }}><Skeleton C={C} rows={6} /></div>;

  const { reading, pnl, bs, lbs, raise } = m;
  const age = ageOf(reading?.as_of, today);
  const bookedSince = budget.cashNow != null && reading ? budget.cashNow - reading.amount : null;
  const committedIn = m.lateFunding.reduce((s, e) => s + (Number(e.expected_amount) || 0), 0);
  const runway = budget.runwayMonths;
  const runwayTone = runway == null ? "teal" : runway < 3 ? "rose" : runway < 6 ? "amber" : "teal";
  const alerts = m.alerts.filter((a) => !dismissed.has(a.key));
  const urgent = alerts.filter((a) => a.tone === "rose").length;
  const link = (target, label) => (
    <button onClick={() => go(target)} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontSize: 14, fontWeight: 700, color: C.tealText, cursor: "pointer", whiteSpace: "nowrap" }}>{label} ›</button>
  );

  const owe = (acct) => lbs?.liabilities.find((l) => l.acct === acct)?.amount || 0;
  const f = lbs ? {
    due_to_shareholders: owe("due_loans") + owe("due_expenses"), deferred_salaries: owe("deferred_salaries"), accrued_interest: owe("accrued_interest"),
    safe_notes: owe("safe_notes"), convertible_notes: owe("convertible_notes"), notes_payable: owe("notes_payable"),
  } : bs.fin;
  const apNow = lbs ? owe("ap") : bs.ap;
  const toFounders = (f.due_to_shareholders || 0) + (f.deferred_salaries || 0) + (f.accrued_interest || 0);

  return (
    <div style={{ margin: "0 auto", padding: "8px 0 60px" }}>
      <PageHeader C={C} eyebrow={`${budget.monthLabel} · as of ${today.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}`} title="Finance" />

      <TileRow>
        <Tile C={C} tone="gold" value={money(budget.cashNow)} label="Cash now" onClick={() => go("cash")}>
          <div style={{ display: "flex" }}>
            {reading
              ? <Pill C={C} tone={age?.stale ? "amber" : "teal"} strong>Bank reading {new Date(reading.as_of + "T00:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" })} · {age?.days} day{age?.days === 1 ? "" : "s"} old</Pill>
              : <Pill C={C} tone="amber" strong>No bank reading</Pill>}
          </div>
          <div style={{ fontSize: 13.5, color: C.text2, lineHeight: 1.5 }}>
            {reading && <>Reading {money(reading.amount)}{bookedSince != null && Math.round(bookedSince) !== 0 ? ` ${bookedSince < 0 ? "−" : "+"} ${money(Math.abs(bookedSince))} booked since` : ""}</>}
            {committedIn > 0 && <><br />+ {money(committedIn)} committed, not yet received</>}
          </div>
        </Tile>
        <Tile C={C} loud={runwayTone !== "teal"} tone={runwayTone} value={runway != null ? runway.toFixed(1) : "36+"} unit="mo" label="Runway"
          sub={runway == null ? "Survives the 36-month horizon without sales" : "At planned spend, before sales"} onClick={() => go("budget")} />
        <Tile C={C} value={budget.hasBurnData ? short(budget.monthlyBurn) : "—"} label="Net burn / month" sub={budget.hasBurnData ? "Trailing 3 active months" : "No actuals yet"} onClick={() => go("budget")} />
        {RAISE_ON && (<Tile C={C} value={raise ? short(raise.fundedAmount) : "—"} unit={raise?.target ? `of ${short(raise.target)}` : null}
          label={raise ? `${raise.round.label || "Round"} raised${raise.round.expected_date ? ` · close ${new Date(raise.round.expected_date + "T00:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : ""}` : "No open round"}
          onClick={() => go("raise")}>
          {raise && raise.target > 0 && <StackBar C={C} height={8} parts={[{ n: raise.fundedAmount, color: C.goldText }, { n: raise.committedAmount, color: C.amberDot }, { n: Math.max(0, raise.target - raise.fundedAmount - raise.committedAmount), color: "transparent" }]} />}
          {raise && <div style={{ fontSize: 13.5, color: C.text2 }}>{raise.count} investor{raise.count === 1 ? "" : "s"} in the round · {raise.count - (raise.byStage.target || 0)} past Target</div>}
        </Tile>)}
      </TileRow>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 20, alignItems: "flex-start" }}>
        <Card C={C} flush style={{ flex: "999 1 560px" }} title="Needs attention"
          right={alerts.length ? <Pill C={C} tone={urgent ? "rose" : "amber"} strong>{urgent ? `${urgent} urgent · ` : ""}{alerts.length - urgent} to tidy</Pill> : null}>
          {alerts.length === 0 && <div style={{ padding: "0 20px 18px", fontSize: 14.5, color: C.text2 }}>Nothing in Finance needs you.</div>}
          {alerts.map((a) => (
            <div key={a.key} className={leaving === a.key ? "tv-out" : undefined} style={{ display: "flex", gap: 14, alignItems: "center", padding: "13px 12px 13px 20px", borderTop: "1px solid " + C.border, flexWrap: "wrap" }}>
              <Dot color={a.tone === "rose" ? C.roseFill : a.tone === "amber" ? C.amberDot : C.faint} size={11} />
              <div style={{ flex: "1 1 260px", minWidth: 0 }}>
                <div style={{ fontSize: 15.5, fontWeight: 700, color: C.text }}>{a.title}</div>
                {a.sub && <div style={{ fontSize: 13.5, color: a.tone === "rose" ? C.rose : C.text2 }}>{a.sub}</div>}
              </div>
              <span style={{ fontSize: 12.5, color: C.faint, whiteSpace: "nowrap" }}>{a.where}</span>
              {link(a.target, "Open")}
              <button onClick={() => dismiss(a.key)} aria-label="Dismiss" title="Dismiss — it comes back if the numbers change"
                style={{ border: "none", background: "transparent", color: C.faint, font: "inherit", fontSize: 15, fontWeight: 700, width: 32, height: 32, borderRadius: 8, cursor: "pointer" }}>✕</button>
            </div>
          ))}
        </Card>

        <aside style={{ flex: "1 1 320px", minWidth: 0, display: "flex", flexDirection: "column", gap: 20 }}>
          <Card C={C} title={<CardTitle C={C}>Year to date</CardTitle>} right={link("pnl", "P&L")}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 28, fontWeight: 800, color: pnl.netIncome < 0 ? C.rose : C.tealText, ...NUM }}>{money(pnl.netIncome)}</span>
              <span style={{ fontSize: 14, color: C.text2 }}>net · {money(pnl.revenue)} revenue</span>
            </div>
            <div style={{ margin: "12px 0" }}>
              <StackBar C={C} height={12} parts={[{ n: pnl.salaries || 0, color: C.amberDot }, { n: pnl.ga, color: C.faint }, { n: pnl.rnd, color: C.tealDot }, { n: pnl.sm, color: C.violetDot }, { n: pnl.cogs, color: C.goldText }]} />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "auto 1fr auto", gap: "6px 10px", fontSize: 14, alignItems: "center" }}>
              {[...(pnl.salaries ? [["Founder salaries (deferred)", pnl.salaries, C.amberDot]] : []), ["G&A", pnl.ga, C.faint], ["R&D", pnl.rnd, C.tealDot], ["Sales & marketing", pnl.sm, C.violetDot], ...(pnl.cogs ? [["COGS", pnl.cogs, C.goldText]] : []), ...(pnl.interest ? [["Interest to founders", pnl.interest, C.faint]] : [])].map(([l, v, c]) => (
                <div key={l} style={{ display: "contents" }}><Dot color={c} size={8} /><span style={{ color: C.text2 }}>{l}</span><b style={NUM}>{money(v)}</b></div>
              ))}
            </div>
          </Card>
          <Card C={C} title={<CardTitle C={C}>What we owe</CardTitle>} right={link("balance", "Balance sheet")}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "8px 12px", fontSize: 14.5 }}>
              <span>To founders</span><b style={NUM}>{money(toFounders)}</b>
              <span style={{ gridColumn: "1 / -1", marginTop: -4, fontSize: 13, color: C.faint }}>
                {[f.deferred_salaries ? `${money(f.deferred_salaries)} deferred salary` : null, f.due_to_shareholders ? `${money(f.due_to_shareholders)} lent & paid personally` : null, f.accrued_interest ? `${money(f.accrued_interest)} interest` : null].filter(Boolean).join(" · ") || "Nothing owed"}
              </span>
              <span>Vendors (open invoices)</span><b style={NUM}>{money(apNow)}</b>
              {(f.safe_notes || f.convertible_notes || f.notes_payable) ? <><span>Investors &amp; lenders</span><b style={NUM}>{money((f.safe_notes || 0) + (f.convertible_notes || 0) + (f.notes_payable || 0))}</b></> : null}
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}

