
import MoreInfo from "../MoreInfo";
import { driverMin } from "../../lib/growthDrivers";

const MONO = "JetBrains Mono, monospace";
const D2C = "#D7262B", WHSL = "#17A88F", GOLD = "#E2F74B";

const tint = (hex, aa) => hex + aa;
const strongBorder = (C) => (C.muted || "#888888") + "66";

function Arrow({ label, C }) {
  const bd = strongBorder(C);
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 7, padding: "0 8px", minWidth: 78 }}>
      <div style={{ fontFamily: MONO, fontSize: 12, letterSpacing: "0.03em", color: C.muted, textAlign: "center", lineHeight: 1.3, whiteSpace: "pre-line" }}>{label}</div>
      <div style={{ width: "100%", height: 1.5, background: bd, position: "relative" }}>
        <span style={{ position: "absolute", right: -1, top: -3.5, width: 0, height: 0, borderLeft: `7px solid ${bd}`, borderTop: "4px solid transparent", borderBottom: "4px solid transparent" }} />
      </div>
    </div>
  );
}

export default function EngineDiagram({ C, money, d, drivers, onChange, monShort }) {
  const moneyK = (n) => (Math.abs(n) >= 1000 ? (n < 0 ? "-$" : "$") + Math.round(Math.abs(n) / 1000) + "k" : money(n));
  const bd = strongBorder(C);
  const card = { background: C.card, border: `1px solid ${bd}`, borderRadius: 14, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 14, flex: 1, minWidth: 0 };
  const cap = { fontFamily: MONO, fontSize: 12, color: C.muted };
  const num = { fontFamily: MONO, fontVariantNumeric: "tabular-nums", fontWeight: 700 };
  const h = { fontSize: 14.5, fontWeight: 600, color: C.text };
  const sub = { fontSize: 13.5, color: C.muted };
  const hdRow = { display: "flex", alignItems: "center", gap: 9, paddingBottom: 11, borderBottom: `1px solid ${bd}` };
  const out = (color) => ({ marginTop: "auto", paddingTop: 11, borderTop: `1px solid ${bd}`, fontFamily: MONO, fontSize: 13.5, color });
  const pill = (accent) => ({ display: "flex", justifyContent: "space-between", alignItems: "center", background: tint(accent, "12"), border: `1px solid ${tint(accent, "44")}`, borderRadius: 9, padding: "10px 13px" });
  const editable = !!(drivers && onChange);
  const drv = ({ k, accent, unit, width = 54, strong }) => editable ? (
    <span style={{ display: "inline-flex", alignItems: "baseline", gap: 4 }}>
      <input type="number" min={driverMin(k)} value={drivers[k] ?? ""} onChange={(e) => onChange(k, e.target.value)}
        style={{ width, background: C.bg, border: `1px solid ${tint(accent, "66")}`, borderRadius: 5, color: strong ? accent : C.text, padding: "3px 6px", outline: "none", fontFamily: MONO, fontSize: strong ? 13 : 11.5, fontWeight: strong ? 700 : 500, textAlign: "right", boxSizing: "border-box" }} />
      {unit && <span style={{ fontSize: 12.5, color: C.muted }}>{unit}</span>}
    </span>
  ) : (
    <span style={strong ? { ...num, fontSize: 14.5, color: accent } : sub}>{drivers?.[k] ?? "—"}{unit ? (unit === "%" ? "%" : ` ${unit}`) : ""}</span>
  );
  const detail = (accent) => ({ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 10px", fontSize: 12.5, color: C.muted, padding: "0 13px 6px" });
  const startLbl = (k) => editable && monShort && Number(drivers[k]) > 0 ? ` (${monShort(Number(drivers[k]))})` : "";

  const Stat = ({ n, l, color }) => (
    <div style={{ flex: "1 1 150px", padding: "14px 18px", borderLeft: `1px solid ${bd}` }}>
      <div style={{ ...num, fontSize: 24, letterSpacing: "-0.02em", color: color || C.text }}>{n}</div>
      <div style={{ fontSize: 12.5, color: C.muted, marginTop: 5 }}>{l}</div>
    </div>
  );

  return (
    <div style={{ background: C.card, border: `1px solid ${bd}`, borderRadius: 12, padding: "16px 18px", marginBottom: 16, display: "flex", flexDirection: "column", gap: 22 }}>
      {}
      <div style={{ display: "flex", flexWrap: "wrap", borderTop: `1px solid ${bd}`, borderBottom: `1px solid ${bd}` }}>
        <div style={{ flex: "1 1 150px", padding: "14px 18px 14px 0" }}>
          <div style={{ ...num, fontSize: 24, letterSpacing: "-0.02em", color: C.text }}>{d.dtcPct} / {d.wsPct}</div>
          <div style={{ fontSize: 12.5, color: C.muted, marginTop: 5 }}>DTC / Wholesale rev</div>
        </div>
        <Stat n={money(d.cac)} l="Blended D2C CAC" color={D2C} />
        <Stat n={d.channelsLive} l="Channels live" color={WHSL} />
        <Stat n={moneyK(d.horizonRev)} l="Modeled horizon rev" color={GOLD} />
      </div>

      {}
      <div style={{ display: "flex", gap: 0, alignItems: "stretch", flexWrap: "wrap" }}>
        {}
        <div style={{ flex: "1 1 260px", minWidth: 240, display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ ...cap, marginBottom: -6 }}>Demand engines</div>
          <div style={card}>
            <div style={hdRow}><span style={{ width: 7, height: 7, borderRadius: "50%", background: D2C }} /><span style={{ fontSize: 14, fontWeight: 700, color: D2C }}>D2C growth engine</span></div>
            <div><div style={h}>Paid acquisition</div><div style={sub}>CAC {money(d.cac)} · ramps {d.adGrowthPct}%/mo → {moneyK(d.adSpendCap)} cap</div></div>
            <div><div style={h}>Creator seeding</div><div style={sub}>{d.creators} creators/mo × {d.hitPct}% hit × {d.custWin} cust/win</div><div style={sub}>4-pack gifts · TikTok affiliate {d.affiliate}%</div>{d.affStay > 0 && <div style={sub}>{d.affStay}% keep posting × {d.custAff} cust/mo{d.restock > 0 ? ` · ${d.restock}-can restock` : ""}</div>}</div>
            <div><div style={h}>Organic · referral</div><div style={sub}>{d.organic}%/mo of the base compounds — no CAC</div></div>
            <div style={out(D2C)}>→ new &amp; repeat D2C customers</div>
          </div>
          <div style={card}>
            <div style={hdRow}><span style={{ width: 7, height: 7, borderRadius: "50%", background: WHSL }} /><span style={{ fontSize: 14, fontWeight: 700, color: WHSL }}>Wholesale engine</span></div>
            <div><div style={h}>CRM pipeline</div><div style={sub}>Prospect → Sample → Won</div><div style={sub}>+{d.bars} kava bars/mo · +{d.clubs} clubs/mo · retail</div></div>
            <div style={out(WHSL)}>→ recurring bulk accounts</div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-around", padding: "24px 0" }}>
          <Arrow label="acquire" C={C} />
          <Arrow label={"close &\nonboard"} C={C} />
        </div>

        {}
        <div style={{ flex: "1 1 220px", minWidth: 200, display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ ...cap, marginBottom: -6 }}>Channels</div>
          <div style={{ ...card, gap: 10 }}>
            <div style={{ ...cap, fontSize: 12 }}>D2C · % of orders{editable && d.d2cMixOff ? <span style={{ color: "#E8A217", marginLeft: 8, letterSpacing: 0, textTransform: "none" }}>sums to {d.d2cMixSum}% — not 100</span> : null}</div>
            {[["Shopify", "chShopifyPct", "chShopifyDiscPct", "chShopifyFeePct", "chShopifyStart", d.shopify],
              ["TikTok Shop", "chTiktokPct", "chTiktokDiscPct", "chTiktokFeePct", "chTiktokStart", d.tiktok],
              ["Amazon", "chAmazonPct", "chAmazonDiscPct", "chAmazonFeePct", "chAmazonStart", d.amazon]].map(([name, pctK, discK, feeK, startK, val]) => (
              <div key={name} style={{ display: "flex", flexDirection: "column", background: tint(D2C, "12"), border: `1px solid ${tint(D2C, "44")}`, borderRadius: 9 }}>
                <div style={{ ...pill(D2C), background: "none", border: "none" }}>
                  <span style={h}>{name}</span>
                  {editable ? drv({ k: pctK, accent: D2C, unit: "%", strong: true }) : <span style={{ ...num, fontSize: 14.5, color: D2C }}>{val}%</span>}
                </div>
                {editable && (
                  <div style={detail(D2C)} title="Discount off MSRP the channel sells at · the channel's fee on each order · the model month it opens (1 = Jan 2026)">
                    <span>disc {drv({ k: discK, accent: D2C, unit: "%", width: 46 })}</span>
                    <span>fee {drv({ k: feeK, accent: D2C, unit: "%", width: 46 })}</span>
                    <span>from mo {drv({ k: startK, accent: D2C, width: 42 })}{startLbl(startK)}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
          <div style={{ ...card, gap: 10 }}>
            <div style={{ ...cap, fontSize: 12 }}>Wholesale · bulk POs</div>
            <div style={{ display: "flex", flexDirection: "column", background: tint(WHSL, "12"), border: `1px solid ${tint(WHSL, "44")}`, borderRadius: 9 }}>
              <div style={{ ...pill(WHSL), background: "none", border: "none" }}>
                <span style={h}>Kava bars</span>
                <span style={sub}>{d.cansBar} cans/mo <span style={{ opacity: 0.7 }}>per bar</span></span>
              </div>
              {editable && (
                <div style={detail(WHSL)} title="Cans one bar pulls each month: poured on premise, plus off-sales (cans sold to go)">
                  <span>on-premise {drv({ k: "onPremiseCansPerBar", accent: WHSL, width: 52 })}</span>
                  <span>off-sales {drv({ k: "offSalesCansPerBar", accent: WHSL, width: 52 })}</span>
                </div>
              )}
            </div>
            <div style={{ display: "flex", flexDirection: "column", background: tint(WHSL, "12"), border: `1px solid ${tint(WHSL, "44")}`, borderRadius: 9 }}>
              <div style={{ ...pill(WHSL), background: "none", border: "none" }}>
                <span style={h}>Premium clubs</span>
                {editable ? drv({ k: "cansPerClub", accent: WHSL, unit: "cans/mo", width: 58 }) : <span style={sub}>{d.cansClub} cans/mo</span>}
              </div>
            </div>
            <div style={pill(WHSL)} title="Retail is priced on the margin ladder in Unit Economics; door counts aren't modeled yet"><span style={h}>Retail partners</span><span style={sub}>margin ladder</span></div>
            {editable && <MoreInfo style={{ fontSize: 12.5, color: C.muted, lineHeight: 1.4 }}>New doors/mo, ramp, churn and start months are under the Wholesale slider.</MoreInfo>}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-around", padding: "24px 0" }}>
          <Arrow label="orders" C={C} />
          <Arrow label={"bulk POs\n· net-90"} C={C} />
        </div>

        {}
        <div style={{ flex: "1 1 250px", minWidth: 230, display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ ...cap, marginBottom: -6 }}>Revenue → cash</div>
          <div style={{ ...card, background: tint(GOLD, "10"), borderColor: tint(GOLD, "55") }}>
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
              <span style={{ fontSize: 14, fontWeight: 700, color: GOLD }}>Revenue</span>
              <span style={{ ...num, fontSize: 19, color: C.text }}>{moneyK(d.horizonRev)}</span>
            </div>
            <div style={{ fontSize: 13, color: C.muted, marginTop: -8 }}>modeled horizon (Sep ’26 →)</div>
            <div style={{ display: "flex", height: 26, borderRadius: 7, overflow: "hidden", border: `1px solid ${bd}` }}>
              <div style={{ flex: Math.max(1, d.dtcPct), background: D2C, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontFamily: MONO, fontSize: 13, fontWeight: 700 }}>DTC {d.dtcPct}%</div>
              <div style={{ flex: Math.max(1, d.wsPct), background: WHSL, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontFamily: MONO, fontSize: 13, fontWeight: 700 }}>Whsl {d.wsPct}%</div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 5, paddingTop: 12, borderTop: `1px solid ${bd}` }}>
              <div style={h}>→ Operating cash</div>
              <div style={sub}>DTC collects at sale · shipping pass-through</div>
              <div style={sub}>Wholesale on net-90 → 3-mo A/R lag</div>
            </div>
            <div style={out(C.muted)}>contribution funds the next production run ↓</div>
          </div>
        </div>
      </div>

      {}
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={cap}>Compounding loops</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
          {[["Repeat purchase", `${d.repeat}% / mo · revenue back into D2C`], ["Creator halo", `Seeding lifts Amazon orders +${d.halo}%`], ["Wholesale reorders", "Recurring POs from won accounts"]].map(([t, s2]) => (
            <div key={t} style={{ background: C.card, border: `1px dashed ${bd}`, borderRadius: 12, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 4 }}>
              <div style={h}>{t}</div><div style={sub}>{s2}</div>
            </div>
          ))}
        </div>
      </div>

      {}
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={cap}>Made-to-demand supply spine · Riverton</div>
        <div style={{ display: "flex", alignItems: "stretch", flexWrap: "wrap", gap: 0 }}>
          {[["Quartz Canning", "Co-pack · 12oz cans", "runs snapped to cost tiers"],
            ["MetroLogistics 3PL", "Finished-goods inventory", "local drayage · no LTL"],
            ["Uni Uni fulfillment", "Pick · pack · parcel", "$1.25/order · ship at cost"]].map(([t, a, b], i) => (
            <div key={t} style={{ display: "flex", alignItems: "stretch", flex: "1 1 200px", minWidth: 180 }}>
              <div style={{ ...card, gap: 4, padding: "14px 16px" }}>
                <div style={{ fontSize: 14.5, fontWeight: 700, color: C.text }}>{t}</div>
                <div style={sub}>{a}</div><div style={sub}>{b}</div>
              </div>
              <Arrow label={["stock", "ship", "deliver"][i]} C={C} />
            </div>
          ))}
          <div style={{ ...card, gap: 4, padding: "14px 16px", flex: "0 1 150px", background: tint(D2C, "10"), borderColor: tint(D2C, "44") }}>
            <div style={{ fontSize: 14.5, fontWeight: 700, color: D2C }}>Customer</div>
            <div style={sub}>&amp; wholesale account</div>
          </div>
        </div>
      </div>
    </div>
  );
}
