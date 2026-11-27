import { useEffect, useMemo, useState } from "react";
import MoreInfo from "../MoreInfo";
import { Card, PageHeader, Tile, TileRow, Segmented, Skeleton, NUM } from "../ui";
import { pnlBounds } from "../../lib/financeStatements";
import { loadLedger } from "../../lib/ledgerData";
import { pnlFrom } from "../../lib/ledger";


const money = (n, dp = 0) =>
  n == null || isNaN(n) ? "—" : `${n < 0 ? "-" : ""}$${Math.abs(Number(n)).toLocaleString(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
const iso = (d) => d.toISOString().slice(0, 10);

const PERIODS = [
  { value: "month", label: "This month" },
  { value: "quarter", label: "This quarter" },
  { value: "ytd", label: "Year to date" },
  { value: "t12", label: "Trailing 12" },
  { value: "all", label: "All time" },
];

export default function ProfitAndLoss({ C, supabase }) {
  const [period, setPeriod] = useState("ytd");
  const [led, setLed] = useState(null);
  const [err, setErr] = useState(null);
  const [open, setOpen] = useState({});

  useEffect(() => {
    let alive = true;
    loadLedger(supabase)
      .then((r) => { if (alive) setLed(r); })
      .catch((e) => { if (alive) setErr(e?.message || "Couldn't load the ledger"); });
    return () => { alive = false; };
  }, [supabase]);

  const bounds = useMemo(() => pnlBounds(period), [period]);
  const p = useMemo(() => (led ? pnlFrom(led.journal, { from: iso(bounds.start), to: iso(bounds.end) }) : null), [led, bounds]);

  if (err) return <div style={{ padding: 24, color: C.rose }}>Couldn’t load the P&amp;L: {err}</div>;
  if (!p) return <div style={{ padding: 24 }}><PageHeader C={C} title="Profit & loss" /><Skeleton C={C} rows={8} /></div>;

  const months = Object.keys(p.months).length || 1;
  const cashBurn = p.netIncome + p.salaries + p.interest;

  const Line = ({ k, label, value, sign = -1, indent = 1 }) => {
    const line = k ? p.lines[k] : null;
    const can = line && line.entries.length > 0;
    return (
      <>
        <div onClick={can ? () => setOpen((o) => ({ ...o, [k]: !o[k] })) : undefined}
          style={{ display: "flex", alignItems: "baseline", gap: 10, padding: "10px 20px", paddingLeft: 20 + indent * 14, borderTop: `1px solid ${C.border}`, cursor: can ? "pointer" : "default" }}>
          <span style={{ width: 12, color: C.faint, fontSize: 12 }}>{can ? (open[k] ? "▾" : "▸") : ""}</span>
          <span style={{ flex: 1, fontSize: 15, color: C.text }}>{label}</span>
          <b style={{ ...NUM, fontSize: 15, color: C.text }}>{money(sign * value)}</b>
        </div>
        {can && open[k] && (
          <div style={{ background: C.inset, padding: "4px 20px 8px 60px" }}>
            {line.entries.slice().sort((a, b) => (a.date < b.date ? 1 : -1)).map((e, i) => (
              <div key={i} style={{ display: "flex", gap: 10, fontSize: 13.5, padding: "4px 0", color: C.text2 }}>
                <span style={{ ...NUM, width: 92, flexShrink: 0 }}>{e.date}</span>
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.memo}</span>
                <span style={{ ...NUM, color: C.text }}>{money(e.amount, 2)}</span>
              </div>
            ))}
          </div>
        )}
      </>
    );
  };
  const Total = ({ label, value, strong }) => (
    <div style={{ display: "flex", alignItems: "baseline", gap: 10, padding: "12px 20px", borderTop: `1px solid ${C.border}`, background: strong ? C.inset : "transparent" }}>
      <span style={{ flex: 1, fontSize: 15, fontWeight: 800, color: C.text }}>{label}</span>
      <b style={{ ...NUM, fontSize: 16, color: value < 0 ? C.rose : C.tealText }}>{money(value)}</b>
    </div>
  );

  return (
    <div style={{ padding: "8px 0 60px" }}>
      <PageHeader C={C} title="Profit & loss" right={<Segmented C={C} options={PERIODS} value={period} onChange={setPeriod} />}
        info={<MoreInfo inline>Read from the general ledger, the same journal as the balance sheet. Accrual basis: founder salary (deferred since January 2026, unpaid) and the interest owed to the founders are expenses the month they're earned. Inventory bought is an asset — it becomes cost of goods sold when cans sell. Click a line to see what's in it.</MoreInfo>} />

      <TileRow>
        <Tile C={C} tone={p.netIncome < 0 ? "rose" : "teal"} value={money(p.netIncome)} label="Net income (loss)" sub={`${iso(bounds.start)} → ${iso(bounds.end)}`} />
        <Tile C={C} value={money(-cashBurn)} label="Spent, excluding salary & interest" sub={`About ${money(-cashBurn / months)} a month`} />
        <Tile C={C} value={money(p.salaries + p.interest)} label="Accrued to founders, unpaid" sub="Deferred salary + interest" />
        <Tile C={C} tone="gold" value={money(p.revenue)} label="Revenue" sub={p.revenue ? undefined : "Pre-revenue — sales are recognised when they ship"} />
      </TileRow>

      <Card C={C} title="Statement" flush style={{ marginTop: 20 }}>
        <Line k="revenue" label="Revenue" value={p.revenue} sign={1} indent={0} />
        <Line k="cogs" label="Cost of goods sold" value={p.cogs} indent={0} />
        <Total label="Gross profit" value={p.grossProfit} />
        <Line k="rnd" label="Research & development" value={p.rnd} />
        <Line k="sm" label="Sales & marketing" value={p.sm} />
        <Line k="ga" label="General & administrative" value={p.ga} />
        <Line k="salaries" label="Founder salaries (deferred, unpaid)" value={p.salaries} />
        <Total label="Operating income (loss)" value={p.operatingIncome} />
        {p.otherIncome !== 0 && <Line k="other_income" label="Other income" value={p.otherIncome} sign={1} />}
        <Line k="interest" label="Interest owed to founders" value={p.interest} />
        <Total label="Net income (loss)" value={p.netIncome} strong />
      </Card>
    </div>
  );
}
