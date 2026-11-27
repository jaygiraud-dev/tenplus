import { useCallback, useEffect, useMemo, useState } from "react";
import { BUCKET_TO_FKEY, FKEY_LABEL } from "../../lib/forecast";
import { spendCoverage } from "../../lib/financeStatements";
import MoreInfo from "../MoreInfo";


const MONO = "JetBrains Mono, monospace";

const SOURCES = [
  { group: "Product & COGS", tone: "#2F8F4E", items: [
    { label: "Ingredients / BOM", where: "Finance → Unit Economics", probe: "bom_items", fKey: "dtcCOGS",
      note: "Quoted per-ingredient at vendor tier prices; drives manufactured cost per can." },
    { label: "Packaging", where: "Finance → Unit Economics", probe: "vendor_prices", fKey: "dtcCOGS",
      note: "Cans, ends, labels, cartons — priced by MOQ tier." },
    { label: "Co-pack / tolling", where: "Finance → Unit Economics", probe: "cogs_tiers", fKey: "dtcCOGS",
      note: "Tolling + line cleaning, amortized across run size." },
    { label: "Production runs (cash)", where: "Finance → Growth Engine", probe: "planned_runs", fKey: "inventoryPO",
      note: "Raw-material cash goes out at order, not at sale — the lumpy draw." },
    { label: "Inbound freight", where: "Ops → Inventory & Freight", probe: "rate_cards", fKey: "inboundFreight" },
    { label: "Outbound shipping", where: "Ops → Inventory & Freight", probe: "pack_formats", fKey: "outboundShipping" },
    { label: "3PL fulfillment", where: "Ops → Inventory & Freight", probe: "rate_cards", fKey: "threePL" },
    { label: "Damage / spoilage", where: "Finance → Growth Engine", probe: null, fKey: "shrinkage",
      note: "Driver: damage/spoilage % of production." },
  ] },
  { group: "Go-to-market", tone: "#D7262B", items: [
    { label: "Paid ads", where: "Finance → Growth Engine", probe: null, fKey: "digitalAds",
      note: "Ad spend ramp + cap. Actuals sync from Meta/Google daily." },
    { label: "Creator seeding", where: "S&M → Influencer", probe: "seeding_campaigns", fKey: "influencerAffiliate" },
    { label: "Events & sampling", where: "S&M → Events", probe: "events", fKey: "events",
      note: "Per-event booth, travel, materials and gifted cans." },
    { label: "Wholesale / trade", where: "S&M → Retail", probe: "crm_accounts", fKey: "retail" },
    { label: "Content production", where: "S&M → Content", probe: "content_cards", fKey: "contentCreative" },
    { label: "PR", where: "S&M → PR Log", probe: null, fKey: "pr" },
  ] },
  { group: "People", tone: "#E2F74B", items: [
    { label: "Payroll & contractors", where: "Finance → Plan → Payroll", probe: "people", fKey: "execPayroll",
      note: "Splits across Exec / Marketing / G&A / Ops payroll lines." },
  ] },
  { group: "Operating", tone: "#7B8CDE", items: [
    { label: "Software (recurring)", where: "Finance → Expenses", probe: null, fKey: "__software",
      note: "Derived from software-category receipts as a forward run-rate." },
    { label: "Insurance", where: "Finance → Expenses", probe: null, fKey: "insurance" },
    { label: "G&A pool", where: "Finance → Expenses", probe: "receipts", fKey: "gaTotal",
      note: "Legal, accounting, office, travel, bank fees." },
    { label: "Fixed opex", where: "Finance → Growth Engine", probe: null, fKey: "fixedOpex" },
    { label: "R&D / formulation", where: "Finance → Budget (manual)", probe: null, fKey: "rd",
      note: "Own line per US GAAP — expensed as incurred, never capitalized into inventory. Entered by hand until formulation and per-lot testing get a driver." },
    { label: "Contingency", where: "Finance → Growth Engine", probe: null, fKey: "contingency",
      note: "Buffer on discretionary spend — not a substitute for modelling a real cost." },
  ] },
  { group: "Payables", tone: "#B8722D", items: [
    { label: "Purchase orders", where: "Ops → Purchasing", probe: "purchase_orders", fKey: "inventoryPO" },
    { label: "Vendor invoices", where: "Finance → Payables", probe: "vendors", fKey: "gaTotal" },
  ] },
];

const GAPS = [
  { label: "Marketing materials & collateral", severity: "high",
    detail: "Sell sheets, banners, tents, POS displays, branded swag, sample cups. Event materials are costed per-event, but everything used outside an event has no driver — it lands in G&A actuals if it lands anywhere." },
  { label: "R&D / formulation", severity: "medium",
    detail: "Flavor development, bench trials, stability testing. Now has its own Budget line and recorded spend maps to it — but there is still no DRIVER, so it forecasts as whatever you type rather than scaling with production." },
  { label: "Compliance & lab testing", severity: "high",
    detail: "COA testing per lot, kavalactone assays, label review. Recurs per production run, so it should scale with run count — currently rolled into the manual R&D line." },
  { label: "Licensing, permits & registrations", severity: "medium",
    detail: "State beverage licences, facility registrations, annual renewals, foreign qualification." },
  { label: "Trademark & IP", severity: "medium",
    detail: "Filings and renewals across classes. Lumpy, and legal actuals currently absorb it into the G&A pool." },
  { label: "Photography & brand assets", severity: "medium",
    detail: "Shoots, retouching, licensing. Distinct from content production and usually front-loaded before launch." },
  { label: "Storage / warehousing", severity: "medium",
    detail: "Pallet storage between production and 3PL. Scales with run size, so it grows exactly when cash is tightest." },
  { label: "Returns, chargebacks & samples", severity: "medium",
    detail: "There is a Returns/Refunds budget line, but no driver feeding it." },
  { label: "Taxes — franchise, state, excise", severity: "medium",
    detail: "Registered-agent fees, annual franchise tax, any state excise on the category." },
  { label: "Merchant & FX fees", severity: "low",
    detail: "Platform fees are modelled per channel; card processing and FX on foreign vendor payments are not separately driven." },
];

const money = (n) => "$" + Math.round(Number(n) || 0).toLocaleString();

export default function CostMap({ C, supabase }) {
  const [buckets, setBuckets] = useState([]);
  const [counts, setCounts] = useState({});
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(null);
  const [openGap, setOpenGap] = useState(null);

  const probes = useMemo(
    () => [...new Set(SOURCES.flatMap((g) => g.items.map((i) => i.probe)).filter(Boolean))],
    []
  );

  const load = useCallback(async () => {
    setLoading(true);
    const [r, t, ...probeRes] = await Promise.all([
      supabase.from("receipts").select("bucket,amount,amount_usd"),
      supabase.from("transactions").select("bucket,amount"),
      ...probes.map((p) => supabase.from(p).select("*", { count: "exact", head: true })),
    ]);
    if (r.error || t.error) { setErr((r.error || t.error).message); setLoading(false); return; }

    setBuckets(spendCoverage(r.data || [], t.data || []).buckets);
    setCounts(Object.fromEntries(probes.map((p, i) => [p, probeRes[i]?.count ?? null])));
    setErr(null);
    setLoading(false);
  }, [supabase, probes]);
  useEffect(() => { load(); }, [load]);

  const orphans = useMemo(() => buckets.filter((b) => !BUCKET_TO_FKEY[b.bucket]), [buckets]);
  const orphanTotal = orphans.reduce((a, b) => a + b.total, 0);
  const mappedTotal = buckets.reduce((a, b) => a + b.total, 0) - orphanTotal;

  const card = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 16 };
  const lbl = { fontSize: 12, fontWeight: 700, color: C.muted };
  const sevColor = { high: C.red, medium: C.orange || "#B8722D", low: C.muted };

  if (loading) return <div style={{ padding: 40, color: C.muted }}>Auditing cost coverage…</div>;

  return (
    <div style={{ padding: "18px 20px 60px", margin: "0 auto" }}>
      <h1 style={{ fontSize: 22, fontWeight: 800, color: C.text, margin: "0 0 4px" }}>Cost Map</h1>
      <MoreInfo style={{ fontSize: 13.5, color: C.muted, marginBottom: 16, maxWidth: 760, lineHeight: 1.6 }}>
        Every place a cost enters this OS, and whether it reaches the Budget. A spreadsheet shows you every driver in a
        column; here the drivers live behind screens and only their output consolidates. That is faster to operate and
        fails in one specific way — <b style={{ color: C.text }}>a cost nobody built a screen for is simply absent</b>, and
        absence looks identical to zero. This screen is the check against that.
      </MoreInfo>
      {err && <div style={{ color: C.red, fontSize: 13.5, marginBottom: 12 }}>{err}</div>}

      {}
      <div style={{ ...card, marginBottom: 16, borderColor: orphanTotal > 0 ? `${C.red}55` : C.border }}>
        <div style={{ display: "flex", gap: 26, flexWrap: "wrap", alignItems: "baseline" }}>
          <div>
            <div style={lbl}>Recorded spend reaching the Budget</div>
            <div style={{ fontFamily: MONO, fontSize: 22, fontWeight: 700, color: C.teal, marginTop: 4 }}>{money(mappedTotal)}</div>
          </div>
          <div>
            <div style={lbl}>Recorded spend that does NOT</div>
            <div style={{ fontFamily: MONO, fontSize: 22, fontWeight: 700, color: orphanTotal > 0 ? C.red : C.muted, marginTop: 4 }}>{money(orphanTotal)}</div>
          </div>
          <div style={{ flex: 1, minWidth: 260, fontSize: 13.5, color: C.muted, lineHeight: 1.6 }}>
            {orphanTotal > 0 ? (
              <>
                <b style={{ color: C.red }}>{orphans.length} bucket{orphans.length === 1 ? "" : "s"}</b> carry real money but
                match no Budget line, so that spend never appears in the actuals column. Either map the bucket in
                <code style={{ fontFamily: MONO, fontSize: 13 }}> src/lib/forecast.js</code> or re-tag the receipts.
              </>
            ) : "Every bucket in use maps to a Budget line."}
          </div>
        </div>

        {orphans.length > 0 && (
          <div style={{ marginTop: 14, borderTop: `1px solid ${C.border}`, paddingTop: 12 }}>
            {orphans.map((b) => (
              <div key={b.bucket} style={{ display: "flex", alignItems: "center", gap: 10, padding: "5px 0", fontSize: 14, flexWrap: "wrap" }}>
                <span style={{ color: C.red }}>✗</span>
                <code style={{ fontFamily: MONO, fontSize: 13.5, color: C.text, minWidth: 210 }}>{b.bucket}</code>
                <span style={{ fontFamily: MONO, fontSize: 13.5, color: C.text }}>{money(b.total)}</span>
                <span style={{ fontSize: 13, color: C.muted }}>{b.n} item{b.n === 1 ? "" : "s"} · no Budget line</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {}
      <div style={{ ...lbl, marginBottom: 8 }}>Where costs enter — and where they land</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(330px,1fr))", gap: 12, marginBottom: 18 }}>
        {SOURCES.map((g) => (
          <div key={g.group} style={{ ...card, borderTop: `2px solid ${g.tone}` }}>
            <div style={{ ...lbl, color: g.tone, marginBottom: 10 }}>{g.group}</div>
            {g.items.map((it) => {
              const n = it.probe ? counts[it.probe] : null;
              const empty = it.probe && (n === 0 || n == null);
              return (
                <div key={it.label} style={{ padding: "7px 0", borderTop: `1px solid ${C.border}` }}>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ width: 6, height: 6, borderRadius: "50%", flexShrink: 0, background: empty ? C.orange || "#B8722D" : C.teal }} />
                    <span style={{ fontSize: 14, fontWeight: 600, color: C.text }}>{it.label}</span>
                    <span style={{ fontFamily: MONO, fontSize: 12, color: C.muted }}>
                      → {FKEY_LABEL[it.fKey] || it.fKey}
                    </span>
                  </div>
                  <div style={{ fontSize: 13, color: C.muted, marginLeft: 14, marginTop: 2 }}>
                    {it.where}
                    {it.probe && <span style={{ fontFamily: MONO }}> · {n == null ? "—" : n} row{n === 1 ? "" : "s"}</span>}
                    {empty && <span style={{ color: C.orange || "#B8722D" }}> · nothing entered yet</span>}
                  </div>
                  {it.note && <MoreInfo style={{ fontSize: 13, color: C.muted, marginLeft: 14, marginTop: 3, opacity: 0.8, lineHeight: 1.5 }}>{it.note}</MoreInfo>}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {}
      <div style={{ ...card, borderColor: `${C.red}44` }}>
        <div style={{ ...lbl, marginBottom: 4 }}>Costs with no driver in this OS</div>
        <MoreInfo style={{ fontSize: 13.5, color: C.muted, marginBottom: 12, lineHeight: 1.6, maxWidth: 720 }}>
          A hand-kept list, because no query can surface a cost you never recorded — that is precisely the blind spot.
          These can still be paid and captured as actuals; what they lack is a <b style={{ color: C.text }}>forecast driver</b>,
          so the plan under-states burn by whatever they turn out to be. Click one for the detail.
        </MoreInfo>
        {GAPS.map((g) => (
          <div key={g.label} onClick={() => setOpenGap(openGap === g.label ? null : g.label)}
            style={{ padding: "8px 0", borderTop: `1px solid ${C.border}`, cursor: "pointer" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 9, flexWrap: "wrap" }}>
              <span style={{ fontFamily: MONO, fontSize: 12, color: sevColor[g.severity], border: `1px solid ${sevColor[g.severity]}44`, borderRadius: 3, padding: "1px 5px" }}>{g.severity}</span>
              <span style={{ fontSize: 14, fontWeight: 600, color: C.text, flex: 1 }}>{g.label}</span>
              <span style={{ fontSize: 12, color: C.muted }}>{openGap === g.label ? "−" : "+"}</span>
            </div>
            {openGap === g.label && (
              <div style={{ fontSize: 13.5, color: C.muted, marginTop: 6, lineHeight: 1.6, paddingLeft: 4 }}>{g.detail}</div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
