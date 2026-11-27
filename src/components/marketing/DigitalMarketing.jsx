import { useEffect, useMemo, useState } from "react";
import MoreInfo from "../MoreInfo";
import { Card, Tile, TileRow, Pill, Row, PageHeader, Skeleton, StackBar, Button, Segmented, NUM } from "../ui";
import { loadDigital } from "../../lib/digitalData";
import { syncSources } from "../../lib/scoreboardData";
import { sourceStatus, STATE_TONE, STATE_LABEL } from "../../lib/dataSources";
import { pct, pct1, UNATTRIBUTED, TRAFFIC_WINDOWS } from "../../lib/scoreboard";
import { headline, funnel, firstOrdersThisWeek, emailNow, signupRateWow, sourcesWow, qrWow, socialSummary, bestPosts, topLandingPages, PLATFORM_LABEL } from "../../lib/digital";
import { openApp } from "../../lib/appNav";


const n0 = (v) => (v == null ? "—" : Number(v).toLocaleString("en-US"));
const fmtDay = (d) => (d ? new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
const toScoreboard = () => openApp({ tab: "powerman", jacuzzi: { layer: "marketing", marketingSub: "scoreboard" } });
const toCard = (id) => openApp({ tab: "powerman", jacuzzi: { layer: "marketing", marketingSub: "content", openCardId: id } });
const SOURCE_KEYS = ["sessions", "klaviyo", "social"];

function changeText(c, what = "the 7 before") {
  if (c == null) return null;
  const r = Math.round(Math.abs(c) * 100);
  return r === 0 ? `Level with ${what}` : `${c > 0 ? "Up" : "Down"} ${r}% on ${what}`;
}

export default function DigitalMarketing({ C, supabase }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [days, setDays] = useState(7);
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState(null);

  const load = () => loadDigital(supabase).then(setData).catch((e) => setErr(e.message || String(e)));
  useEffect(() => {
    let alive = true;
    loadDigital(supabase).then((d) => alive && setData(d)).catch((e) => alive && setErr(e.message || String(e)));
    return () => { alive = false; };
  }, [supabase]);

  async function syncNow() {
    setSyncing(true); setSyncNote(null);
    try { setSyncNote((await syncSources()).join(" · ")); } catch (e) { setSyncNote(e.message || String(e)); }
    await load();
    setSyncing(false);
  }

  const today = new Date().toISOString();
  const n = useMemo(() => {
    if (!data) return null;
    const d = data;
    return {
      tiles: headline({ sessions: d.sessions, klaviyo: d.klaviyo, social: d.social, today }),
      funnel: funnel({ sessions: d.sessions, today }),
      firstOrders: firstOrdersThisWeek(d.orders, today),
      email: emailNow({ klaviyo: d.klaviyo, today }),
      signup: signupRateWow({ klaviyo: d.klaviyo, sessions: d.sessions, today }),
      sources: Object.fromEntries(TRAFFIC_WINDOWS.map((w) => [w, sourcesWow({ traffic: d.traffic, orders: d.orders, today, days: w })])),
      qr: qrWow({ sessions: d.sessions, orders: d.orders, today, days: 28 }),
      social: socialSummary(d.social, { today }),
      best: bestPosts(d.results, { today, cards: d.cards }),
      pages: topLandingPages(d.sessions, { today }),
      status: sourceStatus({ ...d, sessions: d.sessions }, today).filter((s) => SOURCE_KEYS.includes(s.key)),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const wrap = { margin: "0 auto" };
  const th = { textAlign: "left", fontSize: 12.5, color: C.text2, fontWeight: 700, padding: "10px 20px", borderBottom: "1px solid " + C.border, whiteSpace: "nowrap" };
  const td = { padding: "12px 20px", fontSize: 14, color: C.text, borderBottom: "1px solid " + C.border, ...NUM };
  const muted = { padding: "4px 20px 18px", fontSize: 14, color: C.text2 };
  const info = { fontSize: 13, color: C.text2 };
  const Chg = ({ c }) => (c == null ? <span style={{ color: C.text2 }}>—</span> : <Pill C={C} tone={c > 0.02 ? "teal" : null}>{c > 0 ? "▲" : c < 0 ? "▼" : "="} {Math.round(Math.abs(c) * 100)}%</Pill>);

  if (!n) {
    return (
      <div className="tv-enter" style={wrap}>
        <PageHeader C={C} eyebrow="Launch Plan" title="Digital marketing" />
        {err ? <div style={{ color: C.rose, fontSize: 14 }}>{err}</div> : <Skeleton C={C} rows={6} />}
      </div>
    );
  }

  const { tiles, funnel: fn, email, signup, social, best, pages, status } = n;
  const by = Object.fromEntries(status.map((s) => [s.key, s]));
  const sessionsLive = by.sessions?.state === "live";
  const sources = n.sources[days];
  const T = Object.fromEntries(tiles.map((t) => [t.key, t]));
  const waitShopify = "Waiting for Shopify analytics";

  const tileSub = {
    visits: T.visits.waiting ? waitShopify : changeText(T.visits.change) || "Last 7 days",
    conversion: T.conversion.waiting ? waitShopify : `${changeText(T.conversion.change) || "Last 7 days"}`,
    signup: T.signup.waiting ? "Needs Klaviyo and store visits" : [changeText(T.signup.change), T.signup.formRate != null ? `forms ${pct1(T.signup.formRate)}` : null].filter(Boolean).join(" · ") || "Last 7 days",
    list: T.list.waiting ? (by.klaviyo?.state === "stale" ? "Klaviyo has gone quiet" : "Klaviyo isn't connected yet") : `+${T.list.thisWeek} this week · +${T.list.lastWeek} the week before`,
    video: T.video.waiting ? "Waiting for the first Friday pull" : [changeText(T.video.change), T.video.through ? `to ${fmtDay(T.video.through)}` : null].filter(Boolean).join(" · "),
  };
  const val = (t, f = n0) => (t.waiting || t.value == null ? "—" : f(t.value));
  const defs = {
    visits: "Visits to acme.example from Shopify analytics: the last 7 whole days (to yesterday) against the 7 before.",
    conversion: "Visits that completed checkout, divided by visits (Shopify's conversion rate), last 7 days. A pre-order that Shopify counts as a completed checkout counts, charged or not. It reads Pre-order rate until launch day (Nov 27) and Conversion rate from then on. Same number. Littledata's median across 438 Shopify stores is 1.3% (top 20% above 2.7%); food and beverage runs higher in Triple Whale's data. Nobody publishes a pre-order benchmark; expect it below the launch rate.",
    signup: "New email subscribers (Klaviyo) divided by store visits, last 7 days; below it, form submits divided by form views. Klaviyo's general benchmark for a form is 3% of views, a good first-visit popup 3 to 8%. Divided by all visits it is lower, because not every visitor sees the form.",
    list: "People on the signup lists now (Klaviyo), and new subscribers in the last 7 days against the 7 before.",
    video: "Views on Instagram, TikTok and YouTube (Shorts included), last 7 days to the newest day the Friday pull covers, against the 7 before. Instagram's figure counts all formats. Your own medians are the bar: about 669 views a reel on @itsannsworld_, 739 on @houseofacme and 239 a TikTok (Oct 2026).",
  };
  const tileProps = (t, extra = {}) => ({ C, value: val(t, extra.f), label: t.label, sub: tileSub[t.key], loud: t.loud, tone: t.loud ? "rose" : undefined });

  return (
    <div className="tv-enter" style={wrap}>
      <PageHeader C={C} eyebrow="Launch Plan" title="Digital marketing"
        info={<MoreInfo inline style={info}>Everything up to the first order: who comes to the store, from where, whether they sign up or start to buy, and what the videos do. The Scoreboard has everything from the first order on, and no number is on both. A week is the last 7 whole days (to yesterday); a month is the last 28. Each is compared with the same number of days just before. Social numbers are pulled once a week, on Fridays.</MoreInfo>} />

      {err && <div style={{ color: C.rose, fontSize: 14, marginBottom: 12 }}>{err}</div>}

      <TileRow min={210}>
        <Tile {...tileProps(T.visits)}><MoreInfo inline style={info}>{defs.visits}</MoreInfo></Tile>
        <Tile {...tileProps(T.conversion, { f: pct1 })}><MoreInfo inline style={info}>{defs.conversion}</MoreInfo></Tile>
        <Tile {...tileProps(T.signup, { f: pct1 })}><MoreInfo inline style={info}>{defs.signup}</MoreInfo></Tile>
        <Tile {...tileProps(T.list)} unit={T.list.waiting ? null : "on the list"}><MoreInfo inline style={info}>{defs.list}</MoreInfo></Tile>
        <Tile {...tileProps(T.video)}><MoreInfo inline style={info}>{defs.video}</MoreInfo></Tile>
      </TileRow>

      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <Card C={C} flush title="Traffic by source"
          right={<MoreInfo inline style={info}>{`Store visits by where they came from (Shopify analytics), over the last ${days} days, against the ${days} before, and the first orders from that source. Visit to first order is first orders divided by visits. A first order counts under a source only when its buyer's link or "How did you hear about us?" answer says so; orders from a discount code, QR page, event or creator, or with no signal at all, are listed as ${UNATTRIBUTED}, with no visits to divide by.`}</MoreInfo>}>
          {data.trafficMissing ? <div style={muted}>Not connected yet. Table not created yet (migration not run).</div>
            : !sessionsLive ? <div style={muted}>Not connected yet. {by.sessions?.detail}.</div> : (
            <div>
              <div style={{ padding: "0 20px 12px" }}>
                <Segmented C={C} label="Traffic window" value={days} onChange={setDays} options={TRAFFIC_WINDOWS.map((d) => ({ value: d, label: `${d} days` }))} />
              </div>
              {sources.length === 0 ? <div style={muted}>No visits in the last {days} days.</div> : (
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead><tr><th style={th}>Source</th><th style={th}>Visits</th><th style={th}>Share</th><th style={th}>Change</th><th style={th}>First orders</th><th style={th}>Visit to first order</th></tr></thead>
                    <tbody>
                      {sources.map((r) => (
                        <tr key={r.label}>
                          <td style={{ ...td, fontWeight: 700 }}>{r.label}{r.referrers.length > 0 && <span style={{ fontSize: 12.5, color: C.text2, marginLeft: 8, fontWeight: 400 }}>{r.referrers.map((x) => x.name).join(", ")}</span>}</td>
                          <td style={td}>{r.label === UNATTRIBUTED ? "—" : n0(r.sessions)}</td>
                          <td style={{ ...td, minWidth: 140 }}>
                            {r.share == null ? "—" : <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                              <span style={{ flex: 1, minWidth: 60 }}><StackBar C={C} height={8} parts={[{ n: r.share, color: C.violetDot }, { n: 1 - r.share, color: "transparent" }]} /></span>
                              <span>{pct(r.share)}</span></span>}
                          </td>
                          <td style={td}>{r.label === UNATTRIBUTED ? "—" : <Chg c={r.change} />}</td>
                          <td style={td}>{r.firstOrders}</td>
                          <td style={td}>{r.rate == null ? <span style={{ color: C.text2 }}>—</span> : <Pill C={C} tone={r.firstOrders ? "teal" : null}>{pct1(r.rate)}</Pill>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </Card>

        <Card C={C} flush title="Store funnel"
          right={<MoreInfo inline style={info}>Visits, then the visits that added to cart, reached checkout and completed checkout, last 7 days against the 7 before (Shopify analytics). Each step is also shown as a share of visits. A pre-order counts as a completed checkout whether or not the card was charged. Rough benchmarks: add to cart is 6.5 to 7.5% of visits across stores, 9.7 to 13% for food and beverage (Triple Whale).</MoreInfo>}>
          {fn.state === "waiting" ? (
            <div style={muted}>{waitShopify}.{fn.visits != null ? ` ${n0(fn.visits)} visits so far this week; the cart and checkout steps fill in once Shopify's funnel numbers are syncing.` : ""}</div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={th}>Step</th><th style={th}>Visits</th><th style={th}>Of all visits</th><th style={th}>Change</th></tr></thead>
                <tbody>
                  <tr><td style={{ ...td, fontWeight: 700 }}>Visited the store</td><td style={td}>{n0(fn.visits)}</td><td style={td}>100%</td><td style={td}><Chg c={fn.visitsChange} /></td></tr>
                  {fn.steps.map((s) => (
                    <tr key={s.key}>
                      <td style={{ ...td, fontWeight: 700 }}>{s.label}</td>
                      <td style={td}>{n0(s.count)}</td>
                      <td style={{ ...td, minWidth: 160 }}>
                        {s.share == null ? "—" : <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <span style={{ flex: 1, minWidth: 60 }}><StackBar C={C} height={8} parts={[{ n: Math.min(1, s.share), color: C.violetDot }, { n: Math.max(0, 1 - s.share), color: "transparent" }]} /></span>
                          <span>{pct1(s.share)}</span></span>}
                      </td>
                      <td style={td}><Chg c={s.change} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div style={{ padding: "12px 20px 16px", fontSize: 14, color: C.text2, borderTop: fn.state === "waiting" ? "none" : "1px solid " + C.border }}>
            {n.firstOrders} first {n.firstOrders === 1 ? "order" : "orders"} this week ·{" "}
            <button onClick={toScoreboard} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontWeight: 700, color: C.text, cursor: "pointer", textDecoration: "underline" }}>Scoreboard ›</button>
          </div>
        </Card>

        <Card C={C} flush title="Email"
          right={<MoreInfo inline style={info}>From Klaviyo, last 7 days against the 7 before. Email Subscribers and Pre-Launch are counted together, each person once; Klaviyo's daily numbers are stored for the two lists as one, so they are not split here.</MoreInfo>}>
          {by.klaviyo?.state !== "live" ? <div style={muted}>Not counted yet. {by.klaviyo?.detail}.</div> : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={th}>Lists</th><th style={th}>On the list</th><th style={th}>New this week</th><th style={th}>The week before</th><th style={th}>Signup rate</th><th style={th}>Forms</th></tr></thead>
                <tbody>
                  <tr>
                    <td style={{ ...td, fontWeight: 700 }}>Email Subscribers + Pre-Launch</td>
                    <td style={td}>{n0(email.listSize)}</td>
                    <td style={td}>{n0(email.thisWeek)}</td>
                    <td style={td}>{n0(email.lastWeek)}</td>
                    <td style={td}>{signup.rate == null ? "—" : pct1(signup.rate)}</td>
                    <td style={td}>{signup.formRate == null ? "—" : `${pct1(signup.formRate)} · ${n0(signup.formSubmits)} of ${n0(signup.formViews)} views`}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card C={C} flush title="Social by platform"
          right={<MoreInfo inline style={info}>{`Last 7 days to ${social.through ? fmtDay(social.through) : "the newest day pulled"}, against the 7 before. Pulled from Metricool once a week, on Fridays. Views, reach, shares and saves are the platform's own account totals; posts are the videos published. A dash is a number the platform doesn't give. Instagram's views count all formats. Your own medians are the bar: 669 views a reel on @itsannsworld_, 739 on @houseofacme, 239 a TikTok.`}</MoreInfo>}>
          {social.platforms.length === 0 ? <div style={muted}>Waiting for the first Friday pull. {by.social?.detail}.</div> : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={th}>Platform</th><th style={th}>Views</th><th style={th}>Change</th><th style={th}>Reach</th><th style={th}>Shares</th><th style={th}>Saves</th><th style={th}>Followers</th><th style={th}>Gained</th><th style={th}>Posts</th></tr></thead>
                <tbody>
                  {social.platforms.map((p) => (
                    <tr key={p.platform}>
                      <td style={{ ...td, fontWeight: 700 }}>{p.label}</td>
                      <td style={td}>{n0(p.views.now)}</td>
                      <td style={td}><Chg c={p.views.change} /></td>
                      <td style={td}>{n0(p.reach.now)}</td>
                      <td style={td}>{n0(p.shares.now)}</td>
                      <td style={td}>{n0(p.saves.now)}</td>
                      <td style={td}>{n0(p.followers)}</td>
                      <td style={td}>{p.followers_gained.now == null ? "—" : `+${n0(p.followers_gained.now)}`}</td>
                      <td style={td}>{n0(p.posts.now)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card C={C} flush title="Best posts, last 28 days"
          right={<MoreInfo inline style={info}>Posts from the last 28 days, newest numbers from Metricool. Left: views against that platform's median post (needs three posts to have a median). Right: shares divided by reach. The numbers per post stay on its Content card.</MoreInfo>}>
          {best.byViews.length === 0 && best.byShares.length === 0 ? <div style={muted}>No posts with numbers in the last 28 days yet.</div> : (
            <div style={{ display: "flex", flexWrap: "wrap" }}>
              {[["By views against usual", best.byViews, (x) => `${(Math.round(x.vsUsual * 10) / 10).toLocaleString("en-US")}× usual`, (x) => `${n0(x.views)} views`],
                ["By shares per reach", best.byShares, (x) => pct1(x.shareRate), (x) => `${n0(x.shares)} shares on ${n0(x.reach)} reach`]].map(([title, list, big, small]) => (
                <div key={title} style={{ flex: "1 1 340px", minWidth: 0 }}>
                  <div style={{ padding: "4px 20px 6px", fontSize: 13, fontWeight: 700, color: C.text2 }}>{title}</div>
                  {list.length === 0 ? <div style={muted}>Nothing to rank yet.</div> : list.map((x, i) => (
                    <Row key={x.key} C={C} first={i === 0}
                      title={x.card ? <button onClick={() => toCard(x.card.id)} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontWeight: 700, color: C.text, cursor: "pointer", textAlign: "left" }}>{x.card.title}</button>
                        : <a href={x.url} target="_blank" rel="noreferrer" style={{ color: C.text, fontWeight: 700 }}>{PLATFORM_LABEL[x.platform] || x.platform} post</a>}
                      sub={`${PLATFORM_LABEL[x.platform] || x.platform} · ${fmtDay(x.posted_on)} · ${small(x)}`}
                      action={<Pill C={C} tone="violet">{big(x)}</Pill>} />
                  ))}
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card C={C} flush title="QR scans"
          right={<MoreInfo inline style={info}>Visits that landed on a QR page (/qr-… or /pages/qr-…), from Shopify analytics, over the last 28 days against the 28 before. First orders are the ones attributed to that QR; scan to order is first orders divided by scans.</MoreInfo>}>
          {!sessionsLive ? <div style={muted}>Not counted yet. {by.sessions?.detail}.</div>
            : n.qr.length === 0 ? <div style={muted}>No QR scans in the last 28 days.</div> : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={th}>QR page</th><th style={th}>Scans</th><th style={th}>Change</th><th style={th}>First orders</th><th style={th}>Scan to order</th></tr></thead>
                <tbody>
                  {n.qr.map((r) => (
                    <tr key={r.ref}>
                      <td style={{ ...td, fontWeight: 700 }}>{r.ref}{r.path && <span style={{ fontSize: 12.5, color: C.text2, marginLeft: 8, fontWeight: 400 }}>{r.path}</span>}</td>
                      <td style={td}>{n0(r.scans)}</td>
                      <td style={td}><Chg c={r.change} /></td>
                      <td style={td}>{r.firstOrders}</td>
                      <td style={td}>{r.rate == null ? <span style={{ color: C.text2 }}>—</span> : <Pill C={C} tone={r.firstOrders ? "teal" : null}>{pct1(r.rate)}</Pill>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card C={C} flush title="Top landing pages"
          right={<MoreInfo inline style={info}>The pages people land on most, last 7 days against the 7 before (QR pages are above). The sync keeps each day's top 10 pages, so a page that only just missed a day's top 10 is undercounted.</MoreInfo>}>
          {!sessionsLive ? <div style={muted}>Not counted yet. {by.sessions?.detail}.</div>
            : pages.rows.length === 0 ? <div style={muted}>No landing pages on record for the last 7 days yet.</div> : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={th}>Page</th><th style={th}>Visits</th><th style={th}>Of all visits</th><th style={th}>Change</th></tr></thead>
                <tbody>
                  {pages.rows.map((r) => (
                    <tr key={r.path}>
                      <td style={{ ...td, fontWeight: 700 }}>{r.path}</td>
                      <td style={td}>{n0(r.sessions)}</td>
                      <td style={td}>{r.share == null ? "—" : pct1(r.share)}</td>
                      <td style={td}><Chg c={r.change} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card C={C} flush title="Data sources"
          right={<span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
            {syncNote && <span style={{ fontSize: 13, color: C.text2 }}>{syncNote}</span>}
            <Button C={C} onClick={syncNow} disabled={syncing}>{syncing ? "Syncing…" : "↻ Sync now"}</Button>
            <MoreInfo inline style={info}>Where each number on this page comes from and whether it is feeding in. Sync now reads Klaviyo and Shopify analytics again. Social is pulled by hand each Friday during the content review.</MoreInfo>
          </span>}>
          {status.map((r, i) => (
            <Row key={r.key} C={C} first={i === 0} title={r.label} sub={r.feeds}
              meta={<span style={{ fontSize: 13, color: C.text2 }}>{r.detail}</span>}
              action={<Pill C={C} tone={STATE_TONE[r.state]}>{STATE_LABEL[r.state]}</Pill>} />
          ))}
        </Card>
      </div>
    </div>
  );
}
