import { useEffect, useMemo, useState } from "react";
import MoreInfo from "../MoreInfo";
import { Card, PageHeader, Tile, TileRow, Pill, Skeleton, NUM } from "../ui";
import { loadLedger } from "../../lib/ledgerData";
import { balanceSheetFrom, suspenseItems, trialBalance, accountEntries } from "../../lib/ledger";


const money = (n, dp = 2) =>
  n == null || isNaN(n) ? "—" : `${n < 0 ? "-" : ""}$${Math.abs(Number(n)).toLocaleString(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
const iso = (d) => d.toISOString().slice(0, 10);

export default function BalanceSheet({ C, supabase }) {
  const [asOf, setAsOf] = useState(() => iso(new Date()));
  const [led, setLed] = useState(null);
  const [err, setErr] = useState(null);
  const [open, setOpen] = useState({});

  useEffect(() => {
    let alive = true;
    loadLedger(supabase, { asOf })
      .then((r) => { if (alive) { setLed(r); setErr(null); } })
      .catch((e) => { if (alive) setErr(e?.message || "Couldn't load the ledger"); });
    return () => { alive = false; };
  }, [supabase, asOf]);

  const bs = useMemo(() => (led ? balanceSheetFrom(led.journal, asOf) : null), [led, asOf]);
  const susp = useMemo(() => (led ? suspenseItems(led.journal, asOf) : []), [led, asOf]);
  const tb = led ? trialBalance(led.journal, { to: asOf }) : 0;

  const dateIn = (
    <label style={{ fontSize: 14, color: C.text2, display: "flex", alignItems: "center", gap: 8 }}>as of
      <input type="date" value={asOf} onChange={(e) => e.target.value && setAsOf(e.target.value)}
        style={{ background: C.inset, border: `1px solid ${C.border}`, borderRadius: 8, color: C.text, padding: "6px 9px", font: "inherit", fontSize: 14, colorScheme: C.mode === "light" ? "light" : "dark" }} />
    </label>
  );

  if (err) return <div style={{ padding: 24, color: C.rose }}>Couldn’t load the balance sheet: {err}</div>;
  if (!bs) return <div style={{ padding: 24 }}><PageHeader C={C} title="Balance sheet" right={dateIn} /><Skeleton C={C} rows={8} /></div>;

  const unexplained = bs.equity.find((e) => e.acct === "opening")?.amount || 0;
  const suspTotal = bs.suspense;
  const ties = Math.abs(bs.difference) < 0.005 && tb === 0;

  const Section = ({ title, rows, total, totalLabel }) => (
    <Card C={C} title={title} flush style={{ marginBottom: 16 }}>
      {rows.filter((r) => Math.abs(r.amount) >= 0.005).map((r) => {
        const can = r.acct !== "retained";
        const isOpen = can && open[r.acct];
        return (
          <div key={r.acct}>
            <div onClick={can ? () => setOpen((o) => ({ ...o, [r.acct]: !o[r.acct] })) : undefined}
              style={{ display: "flex", alignItems: "baseline", gap: 12, padding: "10px 20px", borderTop: `1px solid ${C.border}`, cursor: can ? "pointer" : "default" }}>
              <span style={{ width: 12, color: C.faint, fontSize: 12 }}>{can ? (isOpen ? "▾" : "▸") : ""}</span>
              <span style={{ fontSize: 12.5, color: C.faint, width: 40, ...NUM }}>{r.no}</span>
              <span style={{ flex: 1, fontSize: 15, color: C.text }}>{r.name}</span>
              <b style={{ ...NUM, fontSize: 15, color: r.amount < 0 ? C.rose : C.text }}>{money(r.amount)}</b>
            </div>
            {isOpen && (
              <div style={{ background: C.inset, padding: "4px 20px 8px 84px" }}>
                {accountEntries(led.journal, r.acct, asOf).map((e, i) => (
                  <div key={i} style={{ display: "flex", gap: 10, fontSize: 13.5, padding: "4px 0", color: C.text2 }}>
                    <span style={{ ...NUM, width: 92, flexShrink: 0 }}>{e.date}</span>
                    <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.memo}</span>
                    <span style={{ ...NUM, color: C.text }}>{money(e.amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
      <div style={{ display: "flex", alignItems: "baseline", gap: 12, padding: "12px 20px", borderTop: `1px solid ${C.border}`, background: C.inset }}>
        <span style={{ flex: 1, fontSize: 15, fontWeight: 800, color: C.text }}>{totalLabel}</span>
        <b style={{ ...NUM, fontSize: 16, color: total < 0 ? C.rose : C.text }}>{money(total)}</b>
      </div>
    </Card>
  );

  return (
    <div style={{ padding: "8px 0 60px" }}>
      <PageHeader C={C} title="Balance sheet" right={dateIn}
        info={<MoreInfo inline>Read from the general ledger: every bank line, card line, founder deposit, deferred salary, interest accrual and open invoice is posted as a balanced debit and credit, so assets always equal liabilities + equity. Inventory is what was paid for materials, packaging and co-packing, at cost. Money the founders put in, and expenses they paid personally, are loans to the company. Founder salary is deferred from January 2026 and booked as each month ends.</MoreInfo>} />

      <TileRow>
        <Tile C={C} tone={ties ? "teal" : "rose"} loud={!ties} value={ties ? "Balanced" : money(bs.difference)} label={ties ? "Assets = liabilities + equity, to the cent" : "Out of balance"} />
        <Tile C={C} tone="gold" value={money(bs.totalAssets, 0)} label="Total assets" />
        <Tile C={C} value={money(bs.dueToShareholders, 0)} label="Owed to founders (lent + paid personally)" />
        <Tile C={C} tone={Math.abs(unexplained) >= 0.005 || Math.abs(suspTotal) >= 0.005 ? "amber" : "teal"}
          value={money(unexplained + suspTotal)} label="Still to explain"
          sub={Math.abs(unexplained) >= 0.005 || Math.abs(suspTotal) >= 0.005 ? "Bank money not on record + suspense" : "Nothing — every line is placed"} />
      </TileRow>

      <div style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "flex-start", marginTop: 20 }}>
        <div style={{ flex: "1 1 480px", minWidth: 0 }}>
          <Section title="Assets" rows={bs.assets} total={bs.totalAssets} totalLabel="Total assets" />
        </div>
        <div style={{ flex: "1 1 480px", minWidth: 0 }}>
          <Section title="Liabilities" rows={bs.liabilities} total={bs.totalLiabilities} totalLabel="Total liabilities" />
          <Section title="Equity" rows={bs.equity} total={bs.totalEquity} totalLabel="Total equity" />
          <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 20px", fontSize: 15, fontWeight: 800, color: C.text }}>
            <span>Liabilities + equity</span><span style={NUM}>{money(bs.totalLiabilities + bs.totalEquity)}</span>
          </div>
        </div>
      </div>

      {(Math.abs(unexplained) >= 0.005 || susp.length > 0) && (
        <Card C={C} title="Still to explain" tone="amber" flush style={{ marginTop: 16 }}>
          {Math.abs(unexplained) >= 0.005 && (
            <div style={{ padding: "10px 20px", borderTop: `1px solid ${C.border}`, display: "flex", gap: 12, alignItems: "baseline", flexWrap: "wrap" }}>
              <span style={{ flex: 1, fontSize: 15, color: C.text }}>
                The bank reading{led.reading ? ` of ${led.reading.as_of}` : ""} holds {money(Math.abs(unexplained))} {unexplained > 0 ? "more" : "less"} than every statement line explains.
                {" "}{unexplained > 0 ? "An opening deposit or a credit the CSV didn't carry." : "A debit the CSV didn't carry."}
              </span>
              <Pill C={C} tone="amber">Cash › Bank</Pill>
            </div>
          )}
          {susp.map((s, i) => (
            <div key={i} style={{ display: "flex", gap: 12, alignItems: "baseline", padding: "8px 20px", borderTop: `1px solid ${C.border}`, fontSize: 14 }}>
              <span style={{ ...NUM, color: C.faint, width: 92 }}>{s.date}</span>
              <span style={{ flex: 1, minWidth: 0, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.memo}</span>
              <b style={{ ...NUM, color: C.text }}>{money(s.amount)}</b>
            </div>
          ))}
          {susp.length > 0 && Math.abs(suspTotal) < 0.005 && (
            <div style={{ padding: "8px 20px 12px", fontSize: 13, color: C.text2, borderTop: `1px solid ${C.border}` }}>These net to $0.00 — payments that went out and came back.</div>
          )}
        </Card>
      )}
    </div>
  );
}
