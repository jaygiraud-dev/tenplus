import { useCallback, useEffect, useMemo, useState } from "react";
import {
  KINDS, STATUSES, STAGES, STAGE_ORDER, stagePatch, nextStage,
  roundsOf, investorsOf, roundRollup,
  TERM_FIELDS, ACCOUNTS, normEvents, eventAmount, eventMonth,
  financingInflows, debtSchedule, accrual, balanceSheetFromFinancing, financingCashFlow,
  monthLabel, monthOfDate,
} from "../../lib/financing";
import { useAutoSave, onFocusLeave } from "../../lib/useAutoSave";
import { pingModelSync } from "../../lib/modelSync";
import { BOARD_ROUND_KEY } from "../../lib/raise";
import MoreInfo from "../MoreInfo";
import SafeTiers from "./SafeTiers";
import { hasTiers } from "../../lib/safeTiers";
import { useProductionDate } from "../../lib/productionDateData";
import { cashAccountIds } from "../../lib/cashActuals";
import { loadLedger } from "../../lib/ledgerData";
import { balanceSheetFrom } from "../../lib/ledger";


const fmt$ = (n, dp = 0) => (n == null || isNaN(n) ? "—" :
  (n < 0 ? "-$" : "$") + Math.abs(Number(n)).toLocaleString(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp }));
const todayISO = () => new Date().toISOString().slice(0, 10);
const thisMonth = () => monthOfDate(todayISO());

const STATUS_COLOR = { idea: "#7A7A8A", in_discussion: "#E2F74B", committed: "#7B8CDE", closed: "#2F8F4E", lost: "#8A5A5A" };
const STAGE_COLOR = Object.fromEntries(STAGE_ORDER.map((st) => [st, STATUS_COLOR[STAGES[st].status]]));
const daysSince = (iso, today) => (iso ? Math.round((new Date(today + "T00:00:00") - new Date(String(iso).slice(0, 10) + "T00:00:00")) / 86400000) : null);

const TIER_TERMS = ["valuation_cap", "discount_pct", "mfn"];

function founderOwed(sheet) {
  const L = Object.fromEntries((sheet?.liabilities || []).map((x) => [x.acct, Number(x.amount) || 0]));
  const lent = L.due_loans || 0, paid = L.due_expenses || 0, salary = L.deferred_salaries || 0, interest = L.accrued_interest || 0;
  return { lent, paid, salary, interest, total: lent + paid + salary + interest };
}

export default function Financing({ C, supabase, onOpenRaise }) {
  const [rows, setRows] = useState([]);
  const production = useProductionDate(supabase);
  const [receipts, setReceipts] = useState([]);
  const [prime, setPrime] = useState(7.5);
  const [cashAccounts, setCashAccounts] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(null);
  const [open, setOpen] = useState(null);
  const [owed, setOwed] = useState(null);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      const [ev, rc, cards, fs] = await Promise.all([
        supabase.from("financing_events").select("*").order("created_at"),
        supabase.from("receipts").select("type,paid_from,amount,amount_usd,date,status,paid_date"),
        supabase.from("card_registry").select("id,in_cash_now"),
        supabase.from("finance_settings").select("num").eq("key", "prime_rate_pct").maybeSingle(),
      ]);
      if (ev.error) throw ev.error;
      setRows(ev.data || []); setReceipts(rc.data || []);
      if (!cards.error) setCashAccounts(cashAccountIds(cards.data));
      if (fs.data?.num != null) setPrime(Number(fs.data.num));
      try {
        const asOf = todayISO();
        const { journal } = await loadLedger(supabase, { asOf });
        setOwed(founderOwed(balanceSheetFrom(journal, asOf)));
      } catch { setOwed(null); }
    } catch (e) { setErr(e?.message || "Could not load financing"); }
    setLoading(false);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  const events = useMemo(() => normEvents(rows), [rows]);
  const rounds = useMemo(() => roundsOf(events), [events]);
  const rawById = useMemo(() => Object.fromEntries(rows.map((r) => [r.id, r])), [rows]);
  const asOfM = thisMonth();
  const today = todayISO();
  const bs = useMemo(() => balanceSheetFromFinancing(events, { receipts, asOfMonth: asOfM, primePct: prime, cashAccounts }), [events, receipts, asOfM, prime, cashAccounts]);
  const committed = useMemo(() => Object.values(financingInflows(events, { mode: "committed" })).reduce((a, b) => a + b, 0), [events]);
  const pipeline = useMemo(() => Object.values(financingInflows(events, { mode: "all" })).reduce((a, b) => a + b, 0) - committed, [events, committed]);
  const raised = useMemo(() => events.filter((e) => !e.isRound && e.status === "closed" && KINDS[e.kind].cash).reduce((s, e) => s + eventAmount(e), 0), [events]);
  const cf = useMemo(() => financingCashFlow(events), [events]);

  const persist = async (e) => {
    const { id, created_at, isRound, round_label, tier_name, ...rest } = e;
    if (rest.parent_id) { delete rest.kind; delete rest.terms; if (rest.expected_date === rawById[rest.parent_id]?.expected_date && !rawById[id]?.expected_date) rest.expected_date = null; }
    const payload = { ...rest, id, updated_at: new Date().toISOString() };
    const { error } = await supabase.from("financing_events").upsert(payload, { onConflict: "id" });
    if (error) { setErr(error.message); return; }
    setRows((p) => p.map((r) => (r.id === id ? { ...r, ...payload } : r)));
    pingModelSync();
  };
  const add = async (kind = "priced_equity") => {
    const e = { kind, label: "", counterparty: "", status: "idea", stage: "target", stage_changed_at: todayISO(), expected_date: todayISO(), expected_amount: null, probability_pct: 0, terms: {}, notes: "" };
    const { data, error } = await supabase.from("financing_events").insert(e).select().single();
    if (error) { setErr(error.message); return; }
    setRows((p) => [...p, data]); setOpen(data.id);
  };
  const openInRaise = (roundId) => {
    try { localStorage.setItem(BOARD_ROUND_KEY, roundId); } catch {}
    onOpenRaise?.();
  };
  const remove = async (id) => {
    const kids = rows.filter((r) => r.parent_id === id).length;
    if (kids && !window.confirm(`Delete this round and its ${kids} investor${kids === 1 ? "" : "s"}?\n\nTheir investor rows go; their profiles on Raise stay, out of any round.`)) return;
    const { error } = await supabase.from("financing_events").delete().eq("id", id);
    if (error) { setErr(error.message); return; }
    setRows((p) => p.filter((r) => r.id !== id && r.parent_id !== id)); if (open === id) setOpen(null);
    pingModelSync();
  };
  const savePrime = async (v) => {
    const n = Number(v); if (!Number.isFinite(n)) return;
    setPrime(n);
    await supabase.from("finance_settings").upsert({ key: "prime_rate_pct", num: n, updated_at: new Date().toISOString() }, { onConflict: "key" });
    pingModelSync();
  };

  const bP = { padding: "6px 14px", background: C.accent, color: C.bg, border: "none", borderRadius: 4, cursor: "pointer", fontSize: 13.5, fontWeight: 600 };
  const bG = { padding: "5px 12px", background: "transparent", color: C.muted, border: "1px solid " + C.borderLight, borderRadius: 4, cursor: "pointer", fontSize: 13, fontWeight: 600 };
  const iS = { padding: "5px 8px", background: C.inputBg, border: "1px solid " + C.borderLight, borderRadius: 4, color: C.text, fontSize: 13.5, fontFamily: "inherit", outline: "none", boxSizing: "border-box" };
  const mono = { fontFamily: "'JetBrains Mono', monospace" };
  const card = { background: C.card, border: "1px solid " + C.border, borderRadius: 16, boxShadow: C.shadow, padding: 18, marginBottom: 16 };
  const head = (c) => ({ fontSize: 12, fontWeight: 700, color: c || C.muted, marginBottom: 10 });
  const lbl = { fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 3 };

  const Tile = ({ label, value, color, sub }) => (
    <div style={{ flex: 1, minWidth: 170, background: C.card, border: "1px solid " + C.border, borderRadius: 16, boxShadow: C.shadow, padding: "18px 20px" }}>
      <div style={{ fontSize: 34, fontWeight: 800, lineHeight: 1.05, color: color || C.text, fontVariantNumeric: "tabular-nums", letterSpacing: "-0.01em" }}>{value}</div>
      <div style={{ fontSize: 15.5, fontWeight: 800, color: C.text, marginTop: 6 }}>{label}</div>
      {sub && <div style={{ fontSize: 13.5, color: C.text2, marginTop: 4, lineHeight: 1.45 }}>{sub}</div>}
    </div>
  );

  if (loading) return <div style={{ padding: 40, color: C.muted }}>Loading financing…</div>;

  const owedToFounders = owed ? owed.total : bs.due_to_shareholders + bs.deferred_salaries + bs.accrued_interest;
  const debt = bs.notes_payable + bs.convertible_notes + bs.safe_notes;

  return (
    <div style={{ padding: "16px 20px 60px", overflowY: "auto", margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 6, flexWrap: "wrap" }}>
        <h1 style={{ margin: 0, fontSize: 30, fontWeight: 800, letterSpacing: "-0.02em" }}>Financing</h1>
        <div style={{ flex: 1 }} />
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, color: C.muted }}>
          Prime rate %
          <input type="number" step="0.05" defaultValue={prime} onBlur={(e) => savePrime(e.target.value)}
            title="The year's average prime — deferred salaries and shareholder loans accrue at prime + their spread"
            style={{ ...iS, width: 70, textAlign: "right", ...mono }} />
        </label>
        <button onClick={load} style={bG}>↻ Refresh</button>
        <button onClick={() => add()} style={bP}>+ Round / loan</button>
      </div>
      <MoreInfo style={{ fontSize: 13.5, color: C.muted, lineHeight: 1.6, marginBottom: 16, maxWidth: 820 }}>
        A <b style={{ color: C.text }}>round</b> is the instrument and its terms — a SAFE at a cap, a loan at a rate — with a target and an expected close. The <b style={{ color: C.text }}>investors</b> in it are managed on <b style={{ color: C.text }}>Finance › Raise</b>: the stage board, each investor's amount and next step, and <b style={{ color: C.text }}>Mark funded</b>, which is the journal entry — their money lands on the round's balance-sheet account and shows under Financing on the cash flow statement in its own month. Each round here lists its investors read-only. Only <b style={{ color: C.text }}>docs &amp; wire</b> counts in the base-case forecast the Growth Engine and the Budget read; earlier stages weight in by probability. Nothing here is a bank reading; those are on Cash on Hand and reconcile against this.
      </MoreInfo>

      {err && (
        <div style={{ ...card, borderColor: C.red + "66", display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ flex: 1, fontSize: 13.5, color: C.red }}>{err}</span>
          <button onClick={() => setErr(null)} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14, opacity: 0.6 }}>✕</button>
        </div>
      )}

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
        <Tile label="Raised to date" value={fmt$(raised)} color={C.green} sub="closed events that brought cash in" />
        <Tile label="Committed, not yet closed" value={fmt$(committed)} color="#7B8CDE" sub={pipeline > 0 ? "+ " + fmt$(pipeline) + " pipeline, probability-weighted" : "no pipeline beyond this"} />
        <Tile label="Owed to founders" value={fmt$(owedToFounders)} color={C.yellow}
          sub={owed
            ? `${fmt$(owed.lent)} lent in cash · ${fmt$(owed.paid)} paid personally · ${fmt$(owed.salary)} deferred salary · ${fmt$(owed.interest)} interest`
            : `${fmt$(bs.deferred_salaries)} deferred salary · ${fmt$(bs.accrued_interest)} interest · ${fmt$(bs.due_to_shareholders)} spend on ${bs.founderFundedCount} receipt${bs.founderFundedCount === 1 ? "" : "s"}`} />
        <Tile label="Debt outstanding" value={fmt$(debt)} color={debt ? C.red : C.text}
          sub={debt ? `${fmt$(bs.notes_payable)} loans · ${fmt$(bs.convertible_notes)} convertible · ${fmt$(bs.safe_notes)} SAFE` : "no notes, loans or SAFEs on the books"} />
      </div>

      {}
      <div style={{ ...card, borderColor: C.yellow + "66" }}>
        <div style={head(C.yellow)}>{bs.founderFundedUntil ? "Outside capital since " + bs.founderFundedUntil : "Founder-funded"}</div>
        <div style={{ fontSize: 13.5, lineHeight: 1.6 }}>
          {bs.founderFundedUntil
            ? <>Outside money closed on <b>{bs.founderFundedUntil}</b>. Spend from that date is the company's own; only receipts a founder still pays personally add to what they're owed.</>
            : owed
              ? <>No outside capital has closed. The founders have lent the company <b style={{ ...mono, color: C.yellow }}>{fmt$(owed.lent)}</b> in cash and paid <b style={{ ...mono, color: C.yellow }}>{fmt$(owed.paid)}</b> of its expenses personally; what the company bought with the cash they lent isn't owed a second time. Closing a priced round, SAFE, note, loan or grant here is what stops the clock.</>
              : <>No outside capital has closed. Closing a priced round, SAFE, note, loan or grant here is what stops the clock.</>}
        </div>
      </div>

      {}
      <div style={card}>
        <div style={head()}>Rounds · {rounds.length}</div>
        {rounds.length === 0 && <div style={{ fontSize: 13.5, color: C.muted }}>Nothing yet. Add the round you're raising, or the loan you took.</div>}
        {rounds.map((e) => (
          <EventRow key={e.id} e={e} investors={investorsOf(events, e.id)} C={C} iS={iS} bG={bG} bP={bP} lbl={lbl} mono={mono} prime={prime} asOfM={asOfM} today={today} production={production}
            open={open === e.id} onToggle={() => setOpen(open === e.id ? null : e.id)} onSave={persist} onDelete={() => remove(e.id)}
            onOpenRaise={() => openInRaise(e.id)} />
        ))}
      </div>

      {}
      <div style={card}>
        <div style={head()}>Cash flow statement · financing activities</div>
        {cf.length === 0 ? <div style={{ fontSize: 13.5, color: C.muted }}>No financing cash has moved yet.</div> : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
            <thead><tr>
              {["Month", "Inflows", "By instrument", "Principal repaid", "Interest (operating)", "Net financing"].map((h, i) => (
                <th key={h} style={{ fontSize: 12, fontWeight: 700, color: C.muted, textAlign: i === 0 || i === 2 ? "left" : "right", padding: "0 8px 6px" }}>{h}</th>
              ))}
            </tr></thead>
            <tbody>
              {cf.map((r) => {
                const inflow = Object.values(r.inflows).reduce((a, b) => a + b, 0);
                return (
                  <tr key={r.m}>
                    <td style={{ padding: "5px 8px", borderTop: "1px solid " + C.border, fontWeight: 700 }}>{monthLabel(r.m)}</td>
                    <td style={{ padding: "5px 8px", borderTop: "1px solid " + C.border, textAlign: "right", ...mono, color: inflow ? C.green : C.muted }}>{inflow ? fmt$(inflow) : "—"}</td>
                    <td style={{ padding: "5px 8px", borderTop: "1px solid " + C.border, color: C.muted, fontSize: 12.5 }}>{Object.entries(r.inflows).map(([k, v]) => `${KINDS[k]?.label || k} ${fmt$(v)}`).join(" · ") || "—"}</td>
                    <td style={{ padding: "5px 8px", borderTop: "1px solid " + C.border, textAlign: "right", ...mono, color: r.outflows.principal ? C.red : C.muted }}>{r.outflows.principal ? fmt$(r.outflows.principal) : "—"}</td>
                    <td style={{ padding: "5px 8px", borderTop: "1px solid " + C.border, textAlign: "right", ...mono, color: C.muted }}>{r.outflows.interest ? fmt$(r.outflows.interest) : "—"}</td>
                    <td style={{ padding: "5px 8px", borderTop: "1px solid " + C.border, textAlign: "right", ...mono, fontWeight: 700, color: r.net >= 0 ? C.text : C.red }}>{fmt$(r.net)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <MoreInfo style={{ fontSize: 12, color: C.muted, marginTop: 8, lineHeight: 1.5 }}>
          ASC 230: proceeds from equity and debt, and principal repayments, are financing activities. Interest is an operating outflow and is shown here for the schedule only. Deferred salaries never appear — no cash moved.
        </MoreInfo>
      </div>

      {}
      <div style={card}>
        <div style={head()}>On the balance sheet · as of {monthLabel(asOfM)}</div>
        {Object.entries(ACCOUNTS).map(([k, a]) => (
          <div key={k} style={{ display: "flex", alignItems: "center", gap: 10, padding: "4px 0", fontSize: 13.5 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: a.side === "equity" ? C.green : a.side === "income" ? C.teal : C.yellow, width: 60 }}>{a.side}</span>
            <span style={{ flex: 1 }}>{a.label}</span>
            <span style={{ ...mono, color: bs[k] ? C.text : C.muted }}>{fmt$(bs[k])}</span>
          </div>
        ))}
        <MoreInfo style={{ fontSize: 12, color: C.muted, marginTop: 8, lineHeight: 1.5 }}>
          Computed from the events above and from receipts a founder paid personally — nothing here is typed. The Balance Sheet reads the same numbers.
        </MoreInfo>
      </div>
    </div>
  );
}

function EventRow({ e, investors, C, iS, bG, bP, lbl, mono, prime, asOfM, today, production, open, onToggle, onSave, onDelete, onOpenRaise }) {
  const [d, setD] = useState(e);
  useEffect(() => { setD(e); }, [e.id]);
  useEffect(() => {
    setD((p) => (p.stage === e.stage ? p : { ...p, stage: e.stage, status: e.status, probability_pct: e.probability_pct, stage_changed_at: e.stage_changed_at, closed_date: e.closed_date, actual_amount: e.actual_amount }));
  }, [e.stage]);
  const auto = useAutoSave(d, onSave, { delay: 600 });
  const k = KINDS[d.kind];
  const set = (patch) => setD((p) => ({ ...p, ...patch }));
  const setTerm = (key, v) => set({ terms: { ...(d.terms || {}), [key]: v } });
  const acc = accrual(d, { asOfMonth: asOfM, primePct: prime });
  const sched = debtSchedule(d);
  const amt = eventAmount(d);
  const m = eventMonth(d);

  const tiered = d.kind === "safe" && hasTiers(d);
  const isRound = e.isRound;
  const canHoldInvestors = !k.recurring && k.cash && k.account !== "due_to_shareholders";
  const ru = isRound ? roundRollup(d, investors) : null;
  const staged = !isRound && !!d.stage && !!STAGES[d.stage];
  const stage = staged ? STAGES[d.stage] : null;
  const setStage = (st) => set(stagePatch(d, st, today));
  const markClosed = () => (staged ? setStage("funded") : set({ status: "closed", closed_date: d.closed_date || todayISO(), actual_amount: d.actual_amount ?? d.expected_amount }));
  const lost = d.status === "lost";
  const inStage = daysSince(d.stage_changed_at, today);
  const nextDue = daysSince(d.next_step_date, today);
  const pillColor = isRound ? (ru.funded ? STATUS_COLOR.closed : ru.committedAmount ? STATUS_COLOR.committed : ru.live ? STATUS_COLOR.in_discussion : STATUS_COLOR.idea) : staged ? STAGE_COLOR[d.stage] : STATUS_COLOR[d.status];

  return (
    <div id={"fin-ev-" + e.id} style={{ border: "1px solid " + (open ? pillColor + "88" : C.border), borderRadius: 6, marginBottom: 6, background: C.bg, opacity: lost ? 0.6 : 1 }}>
      <div onClick={onToggle} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", cursor: "pointer" }}>
        <span style={{ fontSize: 12, opacity: 0.7, transform: open ? "none" : "rotate(-90deg)", display: "inline-block" }}>▼</span>
        <span style={{ fontSize: 12, fontWeight: 700, color: pillColor, minWidth: 92 }}>{isRound ? `Round · ${ru.count}` : staged ? stage.label : STATUSES[d.status].label}</span>
        <span style={{ fontWeight: 700, fontSize: 13.5 }}>{d.label || k.label}</span>
        <span style={{ fontSize: 12.5, color: C.muted }}>{k.label}{d.counterparty ? " · " + d.counterparty : ""}</span>
        {staged && !lost && d.status !== "closed" && d.next_step && (
          <span title={d.next_step} style={{ fontSize: 12, color: nextDue != null && nextDue >= 0 ? C.red : C.muted, maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            → {d.next_step}{d.next_step_date ? ` · ${d.next_step_date}` : ""}
          </span>
        )}
        <div style={{ flex: 1 }} />
        {isRound
          ? <span style={{ fontSize: 13, ...mono, color: ru.fundedAmount ? C.green : C.text }}>{fmt$(ru.fundedAmount)} <span style={{ color: C.muted, fontSize: 12 }}>funded of {fmt$(ru.target)} · {fmt$(ru.committedAmount)} committed · {fmt$(ru.weighted)} weighted</span></span>
          : k.recurring
          ? <span style={{ fontSize: 13, ...mono }}>{fmt$(acc.balance)} <span style={{ color: C.muted, fontSize: 12 }}>owed · {acc.months} mo · {acc.ratePct}%</span></span>
          : <span style={{ fontSize: 13, ...mono, color: d.status === "closed" ? C.green : C.text }}>{fmt$(amt)} <span style={{ color: C.muted, fontSize: 12 }}>{m ? monthLabel(m) : ""}{d.status !== "closed" && d.status !== "committed" ? ` · ${d.probability_pct}%` : ""}</span></span>}
        <button onClick={(ev) => { ev.stopPropagation(); auto.cancel(); onDelete(); }} title="Delete" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14.5, opacity: 0.45 }}>✕</button>
      </div>

      {open && (
        <div style={{ padding: "0 12px 12px", borderTop: "1px solid " + C.border }}>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 10 }}>
            <div style={{ minWidth: 220 }}>
              <div style={lbl}>Instrument</div>
              <select value={d.kind} onChange={(ev) => set({ kind: ev.target.value, terms: {} })} style={{ ...iS, width: "100%" }}>
                {Object.entries(KINDS).map(([kk, v]) => <option key={kk} value={kk}>{v.label}</option>)}
              </select>
            </div>
            <div style={{ flex: 1, minWidth: 180 }}><div style={lbl}>{canHoldInvestors ? "Round" : "Label"}</div><input value={d.label || ""} onChange={(ev) => set({ label: ev.target.value })} placeholder={canHoldInvestors ? "Seed round, Bridge, Bank loan…" : k.label} style={{ ...iS, width: "100%" }} /></div>
            <div style={{ flex: 1, minWidth: 160 }}><div style={lbl}>{canHoldInvestors ? "Lead / counterparty" : "Counterparty"}</div><input value={d.counterparty || ""} onChange={(ev) => set({ counterparty: ev.target.value })} placeholder={isRound ? "lead investor, if any" : "who"} style={{ ...iS, width: "100%" }} /></div>
            {staged ? (
              <div style={{ minWidth: 150 }}>
                <div style={lbl}>Stage</div>
                <select value={d.stage} onChange={(ev) => setStage(ev.target.value)} style={{ ...iS, width: "100%", color: pillColor, fontWeight: 700 }}>
                  {STAGE_ORDER.map((st) => <option key={st} value={st}>{STAGES[st].label}</option>)}
                </select>
              </div>
            ) : !k.recurring && !isRound && (
              <div style={{ minWidth: 150 }}>
                <div style={lbl}>Status</div>
                <select value={d.status} onChange={(ev) => set({ status: ev.target.value })} style={{ ...iS, width: "100%" }}>
                  {Object.entries(STATUSES).filter(([s]) => s !== "lost").map(([s, v]) => <option key={s} value={s}>{v.label}</option>)}
                </select>
              </div>
            )}
          </div>
          <div style={{ fontSize: 12.5, color: C.muted, marginTop: 6, lineHeight: 1.5 }}>
            {staged && <><b style={{ color: pillColor }}>{stage.label}:</b>{inStage != null && d.status !== "closed" ? ` In this stage ${inStage} day${inStage === 1 ? "" : "s"}.` : ""}</>}
            <MoreInfo inline>
              {k.help}{staged && <> {stage.help}</>}
              {isRound && <> This round's money is its investors' — their stage, amount and funding date are managed on Finance › Raise.</>}
            </MoreInfo>
          </div>

          {staged && (
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 10 }}>
              <div style={{ flex: 1, minWidth: 160 }}><div style={lbl}>Source / intro</div><input value={d.source || ""} onChange={(ev) => set({ source: ev.target.value })} placeholder="who introduced them" style={{ ...iS, width: "100%" }} /></div>
              <div><div style={lbl}>Last contact</div><input type="date" value={d.last_contact || ""} onChange={(ev) => set({ last_contact: ev.target.value || null })} style={iS} /></div>
              {!lost && d.status !== "closed" && (<>
                <div style={{ flex: 2, minWidth: 200 }}><div style={lbl}>Next step</div><input value={d.next_step || ""} onChange={(ev) => set({ next_step: ev.target.value })} placeholder="send the deck, follow up on the data room…" style={{ ...iS, width: "100%" }} /></div>
                <div><div style={lbl}>By</div><input type="date" value={d.next_step_date || ""} onChange={(ev) => set({ next_step_date: ev.target.value || null })} style={{ ...iS, ...(nextDue != null && nextDue >= 0 ? { borderColor: C.red + "99", color: C.red } : {}) }} /></div>
              </>)}
              {lost && (
                <div style={{ flex: 2, minWidth: 220 }}><div style={lbl}>{d.stage === "passed" ? "Why they passed" : "Why we dropped it"}</div><input value={d.pass_reason || ""} onChange={(ev) => set({ pass_reason: ev.target.value })} placeholder="too early, wrong category, no response…" style={{ ...iS, width: "100%" }} /></div>
              )}
            </div>
          )}

          {!k.recurring && (
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 10 }}>
              <div><div style={lbl}>{canHoldInvestors ? "Expected close" : "Expected date"}</div><input type="date" value={d.expected_date || ""} onChange={(ev) => set({ expected_date: ev.target.value || null })} style={iS} /></div>
              <div><div style={lbl}>{canHoldInvestors ? "Target $" : "Expected amount $"}</div><input type="number" value={d.expected_amount ?? ""} onChange={(ev) => set({ expected_amount: ev.target.value === "" ? null : Number(ev.target.value) })} style={{ ...iS, width: 130, textAlign: "right", ...mono }} /></div>
              {!isRound && d.status !== "closed" && d.status !== "committed" && !lost && (
                <div><div style={lbl}>Probability %</div><input type="number" min="0" max="100" value={d.probability_pct ?? 100} onChange={(ev) => set({ probability_pct: Number(ev.target.value) })} style={{ ...iS, width: 80, textAlign: "right", ...mono }} /></div>
              )}
              {!isRound && d.status === "closed" && (<>
                <div><div style={lbl}>Closed on</div><input type="date" value={d.closed_date || ""} onChange={(ev) => set({ closed_date: ev.target.value || null })} style={iS} /></div>
                <div><div style={lbl}>Actual amount $</div><input type="number" value={d.actual_amount ?? ""} onChange={(ev) => set({ actual_amount: ev.target.value === "" ? null : Number(ev.target.value) })} style={{ ...iS, width: 130, textAlign: "right", ...mono }} /></div>
              </>)}
            </div>
          )}

          {k.terms.length > 0 && (
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 10 }}>
              {k.terms.filter((t) => !(tiered && TIER_TERMS.includes(t))).map((t) => {
                const f = TERM_FIELDS[t]; const v = d.terms?.[t];
                if (f.type === "boolean") return (
                  <label key={t} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: C.muted, alignSelf: "flex-end", paddingBottom: 6 }}>
                    <input type="checkbox" checked={!!v} onChange={(ev) => setTerm(t, ev.target.checked)} /> {f.label}
                  </label>
                );
                return (
                  <div key={t}><div style={lbl}>{f.label}</div>
                    <input type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"} value={v ?? ""}
                      onChange={(ev) => setTerm(t, f.type === "number" ? (ev.target.value === "" ? null : Number(ev.target.value)) : ev.target.value)}
                      placeholder={f.type === "month" ? "2026-01" : ""} style={{ ...iS, width: f.type === "text" ? 260 : 140, ...(f.type === "number" ? { textAlign: "right", ...mono } : {}) }} />
                  </div>
                );
              })}
            </div>
          )}
          {d.kind === "safe" && !e.parent_id && (
            <SafeTiers S={{ C, iS, lbl, mono, bG }} round={d} investors={isRound ? investors : []} today={today} production={production} onChange={(tiers) => setTerm("tiers", tiers.length ? tiers : undefined)} />
          )}

          {k.recurring && (
            <div style={{ marginTop: 10, fontSize: 13.5, lineHeight: 1.6, color: C.muted }}>
              <b style={{ color: C.text }}>{acc.months} months</b> earned through {monthLabel(asOfM)} · principal <b style={{ ...mono, color: C.text }}>{fmt$(acc.principal)}</b> · interest at {acc.ratePct}% (prime {prime} + {d.terms?.rate_spread_pct ?? 0}) <b style={{ ...mono, color: C.text }}>{fmt$(acc.interest)}</b> · owed <b style={{ ...mono, color: C.yellow }}>{fmt$(acc.balance)}</b>.<MoreInfo inline>Each month's salary is a P&amp;L expense the month it's earned; no cash moves until it's paid out.</MoreInfo>
            </div>
          )}

          {sched.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div style={lbl}>Repayment schedule</div>
              <div style={{ maxHeight: 180, overflowY: "auto", border: "1px solid " + C.border, borderRadius: 4 }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                  <thead><tr>{["Month", "Payment", "Interest", "Principal", "Balance"].map((h, i) => <th key={h} style={{ textAlign: i ? "right" : "left", padding: "4px 8px", color: C.muted, fontSize: 12, fontWeight: 700, position: "sticky", top: 0, background: C.card }}>{h}</th>)}</tr></thead>
                  <tbody>{sched.map((r) => (
                    <tr key={r.m}>
                      <td style={{ padding: "3px 8px", borderTop: "1px solid " + C.border }}>{monthLabel(r.m)}</td>
                      <td style={{ padding: "3px 8px", borderTop: "1px solid " + C.border, textAlign: "right", ...mono }}>{fmt$(r.payment, 2)}</td>
                      <td style={{ padding: "3px 8px", borderTop: "1px solid " + C.border, textAlign: "right", ...mono, color: C.muted }}>{fmt$(r.interest, 2)}</td>
                      <td style={{ padding: "3px 8px", borderTop: "1px solid " + C.border, textAlign: "right", ...mono }}>{fmt$(r.principal, 2)}</td>
                      <td style={{ padding: "3px 8px", borderTop: "1px solid " + C.border, textAlign: "right", ...mono }}>{fmt$(r.balance, 2)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </div>
          )}

          {canHoldInvestors && (
            <div style={{ marginTop: 14, border: "1px solid " + C.border, borderRadius: 6, padding: 10, background: C.card }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                <div style={{ ...lbl, marginBottom: 0 }}>Investors · {investors.length}</div>
                {isRound && <div style={{ fontSize: 12, color: C.muted }}>{ru.live} live · {ru.funded} funded · {ru.lost} lost{Object.entries(ru.byStage).filter(([st, n]) => n && !STAGES[st].lost && st !== "funded").map(([st, n]) => ` · ${n} ${STAGES[st].label.toLowerCase()}`).join("")}</div>}
                <div style={{ flex: 1 }} />
                {onOpenRaise && <button onClick={onOpenRaise} style={bG} title="Investors — their stage, amount, Mark funded and the person — are managed on Finance › Raise">{investors.length ? "Manage on Raise ›" : "Add investors on Raise ›"}</button>}
              </div>
              {investors.length === 0 && (
                <div style={{ fontSize: 12.5, color: C.muted, lineHeight: 1.5 }}>No investors yet.<MoreInfo inline>Until there are, the round carries its own stage above. Add each person or fund on Finance › Raise › Board; they inherit this round's instrument and terms and move through the stages there.</MoreInfo></div>
              )}
              {investors.map((inv) => {
                const st = STAGES[inv.stage] || STAGES.target;
                const lostInv = st.lost, fundedInv = inv.status === "closed";
                return (
                  <div key={inv.id} id={"fin-inv-" + inv.id} style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr 110px 120px 1.4fr", gap: 8, alignItems: "center", fontSize: 13, padding: "4px 4px", borderTop: "1px solid " + C.border, opacity: lostInv ? 0.6 : 1 }}>
                    <span style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{inv.counterparty || "—"}</span>
                    <span style={{ color: C.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{inv.label || ""}</span>
                    <span style={{ fontSize: 12, fontWeight: 700, color: STAGE_COLOR[inv.stage] || STATUS_COLOR.idea }}>{st.label}</span>
                    <span style={{ ...mono, textAlign: "right", color: fundedInv ? C.green : C.text }}>{fmt$(eventAmount(inv))}{!lostInv && !fundedInv && inv.status !== "committed" ? <span style={{ color: C.muted, fontSize: 12 }}> · {inv.probability_pct}%</span> : null}</span>
                    <span style={{ color: C.muted, fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{lostInv ? inv.pass_reason || "" : fundedInv ? `Funded ${inv.closed_date || ""}` : inv.next_step ? `→ ${inv.next_step}${inv.next_step_date ? " · " + inv.next_step_date : ""}` : ""}</span>
                  </div>
                );
              })}
            </div>
          )}

          <div style={{ marginTop: 10 }}>
            <div style={lbl}>Notes</div>
            <textarea value={d.notes || ""} onChange={(ev) => set({ notes: ev.target.value })} rows={2} style={{ ...iS, width: "100%", resize: "vertical" }} />
          </div>

          <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12 }}>
            {!isRound && !k.recurring && d.status !== "closed" && !lost && (
              <button onClick={markClosed} style={bP} title="The cash landed. This is the journal entry — it posts to the balance sheet and the cash flow statement.">
                {staged ? "Mark funded — cash landed" : "Mark closed — cash landed"}
              </button>
            )}
            {staged && !lost && d.status !== "closed" && nextStage(d.stage) && nextStage(d.stage) !== "funded" && (
              <button onClick={() => setStage(nextStage(d.stage))} style={bG}>Move to {STAGES[nextStage(d.stage)].label} ›</button>
            )}
            <MoreInfo inline style={{ fontSize: 12, color: C.muted }}>Changes save as you type. {isRound ? "Each investor is marked funded on Raise › Board — that's the accounting entry." : `Marking ${staged ? "funded" : "closed"} is deliberate — it's the accounting entry.`}</MoreInfo>
          </div>
        </div>
      )}
    </div>
  );
}
