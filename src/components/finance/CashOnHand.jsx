import { useCallback, useEffect, useMemo, useState } from "react";
import {
  derive, planDrift, impliedBurn, monthLabel, firstOfMonth, monthOfDate,
} from "../../lib/cashOnHand";
import { normEvents, reconcile, financingCashFlow } from "../../lib/financing";
import { syncCash } from "../../lib/cashSync";
import { pingModelSync } from "../../lib/modelSync";
import { onFocusLeave } from "../../lib/useAutoSave";
import MoreInfo from "../MoreInfo";
import { ageOf } from "../../lib/financeStatements";
import { isCashAccount, cashAccountIds, bankRec } from "../../lib/cashActuals";


const fmt$ = (n, dp = 0) => (n == null || isNaN(n) ? "—" :
  (n < 0 ? "-$" : "$") + Math.abs(Number(n)).toLocaleString(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp }));
const todayISO = () => new Date().toISOString().slice(0, 10);

export default function CashOnHand({ C, supabase, cashNow = null }) {
  const [rows, setRows] = useState([]);
  const [drivers, setDrivers] = useState(null);
  const [downstream, setDownstream] = useState({ anchors: [], cash: null, fs: {} });
  const [finEvents, setFinEvents] = useState([]);
  const [txns, setTxns] = useState([]);
  const [booked, setBooked] = useState([]);
  const [stmtLines, setStmtLines] = useState([]);
  const [credits, setCredits] = useState([]);
  const [cashIds, setCashIds] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(null);
  const [dismissDrift, setDismissDrift] = useState(false);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState(null);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      const [cr, ca, cp, fs, fe, tx, bk, cards, sl, bc] = await Promise.all([
        supabase.from("cash_readings").select("*").order("model_month"),
        supabase.from("cash_anchors").select("model_month,balance"),
        supabase.from("cash_position").select("*").limit(1).maybeSingle(),
        supabase.from("finance_settings").select("key,num,txt"),
        supabase.from("financing_events").select("*"),
        supabase.from("transactions").select("date,amount,amount_usd,status,source_account_id").eq("status", "confirmed"),
        supabase.from("transactions").select("id,date,month,vendor,description,amount,source,source_account_id,cleared_by_reading").eq("status", "confirmed").in("source", ["receipt", "invoice"]).order("date"),
        supabase.from("card_registry").select("id,in_cash_now"),
        supabase.from("transactions").select("id,date,amount,amount_usd,status,source,bucket,source_account_id,cleared_by_reading,vendor,description").in("status", ["confirmed", "imported"]),
        supabase.from("bank_credits").select("*").order("date"),
      ]);
      const cash = cards.error ? new Set(["default-1"]) : cashAccountIds(cards.data);
      const ours = (t) => isCashAccount(t.source_account_id, cash);
      setBooked((bk.data || []).filter(ours));
      setCashIds(cash);
      setStmtLines((sl.data || []).filter(ours));
      setCredits(bc.error ? [] : (bc.data || []));
      if (cr.error) throw cr.error;
      setRows(cr.data || []);
      setFinEvents(normEvents(fe.data || []));
      setTxns((tx.data || []).filter(ours));
      const fmap = Object.fromEntries((fs.data || []).map((r) => [r.key, r]));
      setDownstream({ anchors: ca.data || [], cash: cp.data || null, fs: fmap });
      try { setDrivers(JSON.parse(fmap.growth_engine_drivers?.txt || "null")); } catch { setDrivers(null); }
    } catch (e) { setErr(e?.message || "Could not load the cash readings"); }
    setLoading(false);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  const d = useMemo(() => derive(rows), [rows]);
  const burn = useMemo(() => impliedBurn(rows), [rows]);
  const rec = useMemo(() => {
    const r = d.readings;
    if (r.length < 2) return null;
    return reconcile({ prevReading: r[r.length - 2], reading: r[r.length - 1], events: finEvents, transactions: txns });
  }, [d.readings, finEvents, txns]);
  const finTotal = useMemo(() => financingCashFlow(finEvents).reduce((s, r) => s + Object.values(r.inflows).reduce((a, b) => a + b, 0), 0), [finEvents]);
  const drift = useMemo(() => planDrift({
    readings: rows, startCash: drivers?.startCash ?? null, startMonth: drivers?.startMonth ?? null,
  }), [rows, drivers]);

  const persist = useCallback(async (nextRows) => {
    setBusy(true); setErr(null);
    try {
      await syncCash(supabase, nextRows, {
        existingAnchors: downstream.anchors || [],
        cashPositionId: downstream.cash?.id || 1,
      });
      await load();
      pingModelSync();
      setSaved(Date.now());
    } catch (e) { setErr(e?.message || "Could not sync the cash figures"); }
    setBusy(false);
  }, [supabase, downstream, load]);

  const setInReading = async (t, asOf) => {
    const v = asOf || null;
    setBooked((p) => p.map((x) => (x.id === t.id ? { ...x, cleared_by_reading: v } : x)));
    const { error } = await supabase.from("transactions").update({ cleared_by_reading: v }).eq("id", t.id);
    if (error) { setErr(error.message); load(); return; }
    pingModelSync();
  };

  const saveReading = async (r) => {
    setBusy(true); setErr(null);
    try {
      const payload = {
        model_month: r.model_month,
        as_of: r.as_of || firstOfMonth(r.model_month),
        amount: Number(r.amount) || 0,
        note: r.note || null,
        updated_at: new Date().toISOString(),
      };
      const { error } = await supabase.from("cash_readings").upsert(payload, { onConflict: "model_month" });
      if (error) throw error;
      const next = [...rows.filter((x) => x.model_month !== payload.model_month), payload];
      setRows(next);
      setAdding(false); setDraft(null);
      await persist(next);
    } catch (e) { setErr(e?.message || "Could not save the reading"); setBusy(false); }
  };

  const removeReading = async (month) => {
    setBusy(true); setErr(null);
    try {
      const { error } = await supabase.from("cash_readings").delete().eq("model_month", month);
      if (error) throw error;
      const next = rows.filter((x) => x.model_month !== month);
      setRows(next);
      await persist(next);
    } catch (e) { setErr(e?.message || "Could not delete the reading"); setBusy(false); }
  };

  const matchPlanToBank = async () => {
    if (!drift?.basis || !drivers) return;
    setBusy(true); setErr(null);
    try {
      const next = { ...drivers, startCash: Math.round(drift.basis.amount), startMonth: drift.basis.model_month };
      const { error } = await supabase.from("finance_settings")
        .upsert({ key: "growth_engine_drivers", txt: JSON.stringify(next), updated_at: new Date().toISOString() }, { onConflict: "key" });
      if (error) throw error;
      setDrivers(next);
      pingModelSync();
      setSaved(Date.now());
    } catch (e) { setErr(e?.message || "Could not update the Growth Engine driver"); }
    setBusy(false);
  };

  const bP = { padding: "6px 14px", background: C.accent, color: C.bg, border: "none", borderRadius: 4, cursor: "pointer", fontSize: 13.5, fontWeight: 600 };
  const bG = { padding: "5px 12px", background: "transparent", color: C.muted, border: "1px solid " + C.borderLight, borderRadius: 4, cursor: "pointer", fontSize: 13, fontWeight: 600 };
  const iS = { padding: "5px 8px", background: C.inputBg, border: "1px solid " + C.borderLight, borderRadius: 4, color: C.text, fontSize: 13.5, fontFamily: "inherit", outline: "none", boxSizing: "border-box" };
  const mono = { fontFamily: "'JetBrains Mono', monospace" };
  const card = { background: C.card, border: "1px solid " + C.border, borderRadius: 16, boxShadow: C.shadow, padding: 18, marginBottom: 16 };
  const lbl = { fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 3 };
  const th = { fontSize: 12, fontWeight: 700, color: C.muted, textAlign: "left", padding: "0 8px 6px" };
  const td = { padding: "6px 8px", fontSize: 13.5, borderTop: "1px solid " + C.border, verticalAlign: "middle" };

  const Tile = ({ label, value, color, sub }) => (
    <div style={{ flex: 1, minWidth: 160, background: C.card, border: "1px solid " + C.border, borderRadius: 16, boxShadow: C.shadow, padding: "18px 20px" }}>
      <div style={{ fontSize: 34, fontWeight: 800, lineHeight: 1.05, color: color || C.text, fontVariantNumeric: "tabular-nums", letterSpacing: "-0.01em" }}>{value}</div>
      <div style={{ fontSize: 15.5, fontWeight: 800, color: C.text, marginTop: 6 }}>{label}</div>
      {sub && <div style={{ fontSize: 13.5, color: C.text2, marginTop: 4, lineHeight: 1.45 }}>{sub}</div>}
    </div>
  );

  if (loading) return <div style={{ padding: 40, color: C.muted }}>Loading cash readings…</div>;

  const editing = draft || (adding ? { model_month: monthOfDate(todayISO()), as_of: todayISO(), amount: "", note: "" } : null);

  return (
    <div style={{ padding: "16px 20px 60px", overflowY: "auto", margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 6, flexWrap: "wrap" }}>
        <h1 style={{ margin: 0, fontSize: 30, fontWeight: 800, letterSpacing: "-0.02em" }}>Cash on Hand</h1>
        <div style={{ flex: 1 }} />
        {busy && <span style={{ fontSize: 13, color: C.muted }}>Saving…</span>}
        {!busy && saved && <span style={{ fontSize: 13, color: C.green }}>Synced</span>}
        <button onClick={load} style={bG}>↻ Refresh</button>
        <button onClick={() => { setAdding(true); setDraft(null); }} style={bP}>+ Record a reading</button>
      </div>
      <MoreInfo style={{ fontSize: 13.5, color: C.muted, lineHeight: 1.6, marginBottom: 16, maxWidth: 780 }}>
        Bank readings — what the statement says, by month. Saving one writes the Budget's cash anchor and the Balance Sheet's cash line together. Money coming <i>in</i> from investors, loans or founders is not recorded here: that's a <b style={{ color: C.text }}>Financing</b> event with its own account. This screen reconciles the bank against those events and the ledger, and shows where the Growth Engine's plan has drifted from the money.
      </MoreInfo>

      {err && (
        <div style={{ ...card, borderColor: C.red + "66", display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ flex: 1, fontSize: 13.5, color: C.red }}>{err}</span>
          <button onClick={() => setErr(null)} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14, opacity: 0.6 }}>✕</button>
        </div>
      )}

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
        {}
        {(() => {
          const age = ageOf(d.latest?.as_of);
          return <Tile label="Last bank reading" value={fmt$(d.cash)} color={C.goldText || C.text}
            sub={d.latest ? <>
              <span style={{ display: "inline-block", fontWeight: 800, color: age?.stale ? C.amber : C.tealText, background: age?.stale ? C.amberTint : C.tealTint, padding: "2px 9px", borderRadius: 999, marginBottom: 4 }}>
                {d.latest.as_of} · {age?.days} day{age?.days === 1 ? "" : "s"} old</span>
              {cashNow != null && <div>Cash now, rolled forward: <b style={{ color: C.text }}>{fmt$(cashNow)}</b></div>}
            </> : "no readings yet"} />;
        })()}
        <Tile label="Financing in, to date" value={fmt$(finTotal)}
          sub={<MoreInfo inline style={{ marginLeft: 0 }}>closed events on Finance › Financing — the cash they brought in</MoreInfo>} />
        <Tile label="Bank vs ledger" value={rec ? fmt$(rec.gap) : "—"} color={rec && Math.abs(rec.gap) > 1 ? C.yellow : C.green}
          sub={rec ? `${monthLabel(rec.fromMonth)} → ${monthLabel(rec.toMonth)}: opening ${fmt$(rec.opening)} + financing ${fmt$(rec.financingIn)} − ledger spend ${fmt$(rec.ledgerSpend)} = ${fmt$(rec.expected)} expected; bank says ${fmt$(rec.bank)}` : "needs two readings"} />
        <Tile label="Implied burn" value={burn ? fmt$(burn.perMonth) + "/mo" : "—"}
          color={burn && burn.perMonth < 0 ? C.red : C.text}
          sub={burn ? `bank-to-bank, ${monthLabel(burn.from.model_month)} → ${monthLabel(burn.to.model_month)}, net of funding` : "needs two readings"} />
      </div>

      {}
      {d.latest && (() => {
        const rs = d.readings.filter((r) => r.as_of);
        const two = rs.length >= 2 && rs[rs.length - 1].as_of !== rs[rs.length - 2].as_of;
        const from = two ? rs[rs.length - 2] : d.latest;
        const to = two ? d.latest : null;
        const br = bankRec({ from, to, lines: stmtLines, credits, cashAccounts: cashIds });
        if (!br) return null;
        const ok = br.difference != null && Math.abs(br.difference) < 0.005;
        const row = (label, v, opts = {}) => (
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, padding: "6px 0", borderTop: opts.rule ? "1px solid " + C.border : "none", fontSize: 14 }}>
            <span style={{ flex: 1, color: opts.strong ? C.text : C.muted, fontWeight: opts.strong ? 700 : 400 }}>{label}</span>
            <b style={{ color: opts.color || C.text, fontVariantNumeric: "tabular-nums" }}>{v}</b>
          </div>
        );
        const kinds = { financing: "Money in from shareholders / investors", refund: "Refund", returned_payment: "Payment that came back", revenue: "Sales payout", transfer: "Transfer between our accounts", other: "Other" };
        const inList = credits.filter((c) => cashIds.size === 0 || isCashAccount(c.source_account_id, cashIds)).filter((c) => String(c.date) > String(from.as_of) && (!to || String(c.date) <= String(to.as_of)));
        return (
          <div style={{ ...card }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginBottom: 6 }}>
              <b style={{ fontSize: 17, color: C.text }}>Bank reconciliation</b>
              <span style={{ fontSize: 13, color: C.muted }}>{from.as_of} → {to ? to.as_of : "today"} · US Bank and its cards</span>
            </div>
            {row(`Opening balance, reading of ${from.as_of}`, fmt$(br.opening, 2))}
            {row(`+ Money in (${br.creditLines} credit${br.creditLines === 1 ? "" : "s"} on the statement)`, fmt$(br.credits, 2), { color: C.tealText })}
            {row(`− Paid out (${br.debitLines} statement line${br.debitLines === 1 ? "" : "s"})`, fmt$(-br.debits, 2))}
            {row("= What the statement lines say the bank holds", fmt$(br.statement, 2), { rule: true, strong: true })}
            {to && row(`Bank balance, reading of ${to.as_of}`, fmt$(br.closing, 2), { strong: true })}
            {to && row(ok ? "Reconciled to the penny" : (br.difference > 0 ? "The bank holds more than the OS can see — a credit (money in) not imported" : "The bank holds less than the OS can see — a debit not imported"),
              ok ? "✓ $0.00" : fmt$(br.difference, 2), { rule: true, strong: true, color: ok ? C.tealText : C.red })}
            {br.outstanding > 0 && row(`Booked here, not on the statement yet (${br.outstandingLines.length})`, fmt$(-br.outstanding, 2), { color: C.amber })}
            {!to && <div style={{ fontSize: 13, color: C.muted, marginTop: 6 }}>Record today's balance (+ Record a reading) to check it against the bank to the penny.</div>}
            {!credits.length && <div style={{ fontSize: 13, color: C.amber, marginTop: 6 }}>No credits imported yet — re-import the US Bank CSV for these months and its deposits, refunds and returned payments come in (lines already here are skipped).</div>}
            {inList.length > 0 && (
              <div style={{ marginTop: 8 }}>
                {inList.map((c) => (
                  <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0", borderTop: "1px solid " + C.border, fontSize: 13.5 }}>
                    <span style={{ flex: 1, minWidth: 0, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.description} <span style={{ color: C.muted, fontSize: 12.5 }}>· {c.date}</span></span>
                    <select value={c.kind || "other"} onChange={async (e) => {
                      const kind = e.target.value;
                      setCredits((p) => p.map((x) => (x.id === c.id ? { ...x, kind } : x)));
                      const { error } = await supabase.from("bank_credits").update({ kind }).eq("id", c.id);
                      if (error) setErr(error.message);
                    }} style={{ background: C.inputBg || C.inset, color: C.text, border: "1px solid " + C.border, borderRadius: 4, padding: "3px 6px", fontSize: 12.5, fontFamily: "inherit" }}>
                      {Object.entries(kinds).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                    <b style={{ color: C.tealText, fontVariantNumeric: "tabular-nums", width: 110, textAlign: "right" }}>{fmt$(Number(c.amount) || 0, 2)}</b>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {}
      {d.latest && (() => {
        const from = String(d.latest.as_of || firstOfMonth(d.latest.model_month)).slice(0, 7) + "-01";
        const list = booked.filter((t) => String(t.date) >= from || t.cleared_by_reading);
        if (!list.length) return null;
        const asOf = String(d.latest.as_of || "").slice(0, 10);
        const outN = list.filter((t) => !t.cleared_by_reading).reduce((n, t) => n + (Number(t.amount) || 0), 0);
        return (
          <div style={{ ...card }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
              <b style={{ fontSize: 15, color: C.text }}>Booked here, not on a bank statement yet</b>
              <span style={{ fontSize: 13, color: C.muted }}>{fmt$(outN, 2)} still to come off · tick what the {asOf} balance already includes</span>
            </div>
            {list.map((t) => {
              const on = !!t.cleared_by_reading;
              return (
                <label key={t.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 0", borderTop: "1px solid " + C.border, fontSize: 14, cursor: "pointer" }}>
                  <input type="checkbox" checked={on} onChange={() => setInReading(t, on ? null : asOf)} />
                  <span style={{ flex: 1, minWidth: 0, color: C.text }}>{t.vendor || t.description} <span style={{ color: C.muted, fontSize: 12.5 }}>· {t.date} · {t.source === "invoice" ? "invoice paid" : "receipt"}</span></span>
                  <b style={{ color: on ? C.muted : C.text, fontVariantNumeric: "tabular-nums" }}>{fmt$(Number(t.amount) || 0, 2)}</b>
                  <span style={{ fontSize: 12.5, color: on ? C.tealText : C.amber, width: 150, textAlign: "right" }}>{on ? `In the ${asOf} balance` : "Not in the bank yet"}</span>
                </label>
              );
            })}
          </div>
        );
      })()}

      {}
      {drift?.drifted && !dismissDrift && (
        <div style={{ ...card, borderColor: C.yellow + "77" }}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
            <div style={{ flex: 1, fontSize: 13.5, lineHeight: 1.6 }}>
              <b style={{ color: C.yellow }}>The Growth Engine plan doesn't match the bank.</b>{" "}
              It starts at <b style={mono}>{fmt$(drift.startCash)}</b> in {monthLabel(drift.startMonth)}, but the {monthLabel(drift.basis.model_month)} reading is <b style={mono}>{fmt$(drift.basis.amount)}</b> — the forecast is carrying <b style={{ color: C.red, ...mono }}>{fmt$(Math.abs(drift.delta))}</b> {drift.direction === "optimistic" ? "more" : "less"} cash than you had.
              {drift.direction === "optimistic" && finTotal > 0 && (
                <> Usually this means a raise was typed into the plan's starting cash instead of recorded as a Financing event in the month it landed — the engine now takes committed financing from Finance › Financing in its own month.</>
              )}
            </div>
            <button onClick={() => setDismissDrift(true)} title="Dismiss"
              style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14, opacity: 0.6 }}>✕</button>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 10, alignItems: "center", flexWrap: "wrap" }}>
            <button disabled={busy} onClick={matchPlanToBank} style={{ ...bP, opacity: busy ? 0.5 : 1 }}>
              Match the plan to the bank — {fmt$(drift.basis.amount)} from {monthLabel(drift.basis.model_month)}
            </button>
            <span style={{ fontSize: 12.5, color: C.muted }}>Only this button touches the Growth Engine driver.</span>
          </div>
        </div>
      )}

      {}
      <div style={{ ...card, padding: "12px 14px" }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 10 }}>
          Readings · {d.readings.length}
        </div>
        {d.readings.length === 0 && !editing && (
          <div style={{ fontSize: 13.5, color: C.muted, lineHeight: 1.5 }}>
            No readings yet. Record one from your bank statement and every cash figure in the app lines up behind it.
          </div>
        )}
        {(d.readings.length > 0 || editing) && (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr>
              <th style={th}>Month</th><th style={th}>Statement date</th>
              <th style={{ ...th, textAlign: "right" }}>Bank balance</th>
              <th style={th}>Note</th><th style={th} />
            </tr></thead>
            <tbody>
              {d.readings.map((r) => {
                return (
                  <tr key={r.model_month}>
                    <td style={{ ...td, fontWeight: 700, whiteSpace: "nowrap" }}>{monthLabel(r.model_month)}</td>
                    <td style={{ ...td, color: C.muted, ...mono, fontSize: 12.5 }}>{r.as_of || "—"}</td>
                    <td style={{ ...td, textAlign: "right", ...mono, fontWeight: 700 }}>{fmt$(r.amount, 2)}</td>
                    <td style={{ ...td, color: C.muted, fontSize: 12.5 }}>{r.note || ""}</td>
                    <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                      <button onClick={() => { setAdding(false); setDraft({ ...r }); }} style={{ ...bG, padding: "2px 8px", fontSize: 12 }}>Edit</button>
                      <button onClick={() => removeReading(r.model_month)} title="Delete this reading"
                        style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14.5, opacity: 0.45, marginLeft: 4 }}>✕</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {editing && (
          <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid " + C.border }}
            onBlur={(e) => onFocusLeave(e, () => { if (busy) return; if (editing.amount !== "" && editing.amount != null) saveReading(editing); else { setAdding(false); setDraft(null); } })}>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
              <div>
                <div style={lbl}>Statement date</div>
                <input type="date" value={editing.as_of || ""} style={{ ...iS, width: 145 }}
                  onChange={(e) => setDraft({ ...editing, as_of: e.target.value, model_month: monthOfDate(e.target.value) || editing.model_month })} />
                <div style={{ fontSize: 12, color: C.muted, marginTop: 3 }}>{monthLabel(editing.model_month)}</div>
              </div>
              <div>
                <div style={lbl}>Bank balance</div>
                <input type="number" step="0.01" value={editing.amount} placeholder="0.00" autoFocus
                  onChange={(e) => setDraft({ ...editing, amount: e.target.value })}
                  style={{ ...iS, width: 130, textAlign: "right", ...mono }} />
              </div>
              <div style={{ flex: 1, minWidth: 180 }}>
                <div style={lbl}>Note</div>
                <input value={editing.note || ""} placeholder="e.g. US Bank, September statement"
                  onChange={(e) => setDraft({ ...editing, note: e.target.value })} style={{ ...iS, width: "100%" }} />
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 10, alignItems: "center" }}>
              <span style={{ fontSize: 12.5, color: C.muted, flex: 1 }}>
                {busy && "Saving…"}<MoreInfo inline style={{ marginLeft: busy ? 6 : 0 }}>Saved when you click away · one reading per month — this replaces {monthLabel(editing.model_month)}'s.</MoreInfo>
              </span>
              <button onMouseDown={(e) => e.preventDefault()} onClick={() => { setAdding(false); setDraft(null); }} style={{ ...bG, color: C.red, borderColor: C.red + "55" }}>Discard</button>
            </div>
          </div>
        )}
      </div>

      {}
      <div style={{ ...card }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 10 }}>
          Written to
        </div>
        {[
          { where: "Budget › Cash on Hand", what: d.readings.length + " month anchor" + (d.readings.length === 1 ? "" : "s"),
            live: (downstream.anchors || []).filter((a) => a.balance != null).length + " set",
            ok: (downstream.anchors || []).filter((a) => a.balance != null).length === d.readings.length },
          { where: "Balance Sheet › Cash", what: fmt$(d.cash),
            live: fmt$(Number(downstream.cash?.amount || 0)), ok: Math.round(Number(downstream.cash?.amount || 0)) === Math.round(d.cash) },
        ].map((r) => (
          <div key={r.where} style={{ display: "flex", alignItems: "center", gap: 10, padding: "5px 0", fontSize: 13.5 }}>
            <span style={{ color: r.ok ? C.green : C.yellow, width: 14 }}>{r.ok ? "✓" : "!"}</span>
            <span style={{ flex: 1, minWidth: 0 }}>{r.where}</span>
            <span style={{ ...mono, fontSize: 13 }}>{r.what}</span>
            {!r.ok && <span style={{ fontSize: 12.5, color: C.yellow }}>live: {r.live}</span>}
          </div>
        ))}
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10 }}>
          <button disabled={busy} onClick={() => persist(rows)} style={{ ...bG, opacity: busy ? 0.5 : 1 }}>Re-sync now</button>
          <MoreInfo inline style={{ fontSize: 12.5, color: C.muted }}>
            Runs automatically on every save — this is here for a screen someone edited directly.
          </MoreInfo>
        </div>
      </div>
    </div>
  );
}
