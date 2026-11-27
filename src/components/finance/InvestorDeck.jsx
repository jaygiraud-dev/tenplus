import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { canon } from "../../lib/deckMetrics";
import { mintToken } from "../../lib/deckLinks";
import MoreInfo from "../MoreInfo";

const DeckOwnerView = lazy(() => import("./DeckOwnerView"));
const GrowthEngine = lazy(() => import("./GrowthEngine"));
const UnitEconomics = lazy(() => import("./UnitEconomics"));


const MONO = "JetBrains Mono, monospace";

const SECTIONS = [
  { key: "unit_economics", label: "Unit economics", screen: "Finance → Unit Economics", slides: "07 · 10 · 13 · 19 · 20 · 21", auto: true },
  { key: "growth",         label: "Growth engine",  screen: "Finance → Growth Engine", slides: "09 · 10 · 14 · 16 · 20", auto: true },
];

const ago = (iso) => {
  if (!iso) return "never";
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
};
const stamp = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—");

export default function InvestorDeck({ C, supabase, currentUser }) {
  const [metrics, setMetrics] = useState([]);
  const [snapshots, setSnapshots] = useState([]);
  const [links, setLinks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [label, setLabel] = useState("");
  const [recipient, setRecipient] = useState("");
  const [copied, setCopied] = useState(null);
  const [openedAt] = useState(() => new Date().toISOString());

  const origin = typeof window !== "undefined" ? window.location.origin : "";

  const load = useCallback(async () => {
    setLoading(true);
    const [m, s, l] = await Promise.all([
      supabase.from("deck_metrics").select("section,updated_at,data"),
      supabase.from("deck_snapshots").select("id,label,published_by,published_at,is_current,data").order("published_at", { ascending: false }).limit(10),
      supabase.from("deck_links").select("*").order("created_at", { ascending: false }),
    ]);
    const e = m.error || s.error || l.error;
    if (e) setErr(e.message);
    else { setErr(null); setMetrics(m.data || []); setSnapshots(s.data || []); setLinks(l.data || []); }
    setLoading(false);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const t = setTimeout(load, 4500); return () => clearTimeout(t); }, [load]);

  const AUTO = SECTIONS.filter((s) => s.auto).map((s) => s.key);
  const waitFresh = async () => {
    const elapsed = Date.now() - new Date(openedAt).getTime();
    if (elapsed < 3500) await new Promise((r) => setTimeout(r, 3500 - elapsed));
    const { data } = await supabase.from("deck_metrics").select("section").in("section", AUTO);
    return AUTO.filter((k) => !(data || []).some((r) => r.section === k));
  };

  const metricBy = useMemo(() => Object.fromEntries(metrics.map((r) => [r.section, r])), [metrics]);
  const current = snapshots.find((s) => s.is_current) || null;

  const changedVsPublished = (key) => {
    const m = metricBy[key];
    if (!m || !current) return false;
    const pub = current.data?.[key];
    return pub == null ? true : canon(m.data) !== canon(pub);
  };
  const staleVsPublished = useMemo(
    () => SECTIONS.filter((s) => changedVsPublished(s.key)).map((s) => s.label),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [metricBy, current],
  );

  const missing = SECTIONS.filter((s) => !metricBy[s.key]);

  async function publish() {
    setBusy(true);
    const stale = await waitFresh();
    if (stale.length) setErr(`${stale.join(" and ")} did not refresh in time — published what those screens last wrote. Reload this screen and publish again if the numbers look stale.`);
    const { data, error } = await supabase.from("deck_metrics").select("section,data");
    if (error) { setErr(error.message); setBusy(false); return; }
    const merged = Object.fromEntries((data || []).map((r) => [r.section, r.data]));
    const { error: pErr } = await supabase.from("deck_snapshots").insert({
      label: label.trim() || `Published ${new Date().toISOString().slice(0, 10)}`,
      data: merged,
      published_by: currentUser || null,
      is_current: true,
    });
    if (pErr) setErr(pErr.message);
    else setLabel("");
    setBusy(false);
    load();
  }

  async function addLink() {
    const who = recipient.trim();
    if (!who) return;
    setBusy(true);
    const { error } = await supabase.from("deck_links").insert({ token: mintToken(), recipient: who });
    if (error) setErr(error.message); else setRecipient("");
    setBusy(false);
    load();
  }

  async function setRevoked(id, revoked) {
    await supabase.from("deck_links").update({ revoked }).eq("id", id);
    load();
  }

  const copy = (token) => {
    navigator.clipboard?.writeText(`${origin}/deck/${token}`);
    setCopied(token);
    setTimeout(() => setCopied((t) => (t === token ? null : t)), 1600);
  };

  const card = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 16 };
  const input = { background: C.inputBg, color: C.text, border: `1px solid ${C.border}`, borderRadius: 6, padding: "7px 10px", fontSize: 14, fontFamily: "inherit", outline: "none" };
  const btn = (primary) => ({
    padding: "7px 14px", borderRadius: 6, fontSize: 14, fontWeight: 600, cursor: busy ? "default" : "pointer",
    border: primary ? "none" : `1px solid ${C.borderLight}`, background: primary ? C.accent : "transparent",
    color: primary ? "#fff" : C.muted, fontFamily: "inherit", opacity: busy ? 0.6 : 1,
  });
  const lbl = { fontSize: 12, fontWeight: 700, color: C.muted };

  if (loading) return <div style={{ padding: 40, color: C.muted }}>Loading deck…</div>;

  return (
    <div style={{ padding: "18px 20px 60px", margin: "0 auto" }}>
      <h1 style={{ fontSize: 22, fontWeight: 800, color: C.text, margin: "0 0 4px" }}>Investor Deck</h1>
      <MoreInfo style={{ fontSize: 13.5, color: C.muted, marginBottom: 18 }}>
        Every number on the finance slides — price, business model, TAM/SAM/SOM, financial summary, the ask and the
        unit-economics appendix — is bound to this model. Everything else in the deck is fixed copy.
        Investors read a <b style={{ color: C.text }}>published snapshot</b>, never your working model.
      </MoreInfo>
      {err && <div style={{ color: C.red, fontSize: 13.5, marginBottom: 12 }}>{err}</div>}

      {}
      {}
      <Suspense fallback={<div style={{ ...card, marginBottom: 14, color: C.muted, fontSize: 13.5 }}>Loading deck…</div>}>
        <DeckOwnerView C={C} supabase={supabase} currentUser={currentUser} />
      </Suspense>
      {}
      <Suspense fallback={null}><GrowthEngine C={C} supabase={supabase} headless /><UnitEconomics C={C} supabase={supabase} headless /></Suspense>

      {}
      <div style={{ ...card, marginBottom: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
          <div style={lbl}>Live snapshot</div>
          <div style={{ fontSize: 13, color: C.muted }}>
            {current ? <>Published {stamp(current.published_at)}{current.published_by ? ` by ${current.published_by}` : ""}</> : "Nothing published yet — investors would see the deck's fallback numbers."}
          </div>
        </div>

        <div style={{ display: "grid", gap: 8, marginBottom: 12 }}>
          {SECTIONS.map((s) => {
            const m = metricBy[s.key];
            const newer = changedVsPublished(s.key);
            return (
              <div key={s.key} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13.5, flexWrap: "wrap" }}>
                <span style={{ width: 7, height: 7, borderRadius: "50%", flexShrink: 0, background: !m ? C.red : newer ? C.gold : C.teal }} />
                <span style={{ color: C.text, minWidth: 118, fontWeight: 600 }}>{s.label}</span>
                <span style={{ fontFamily: MONO, fontSize: 12.5, color: C.muted, minWidth: 78 }}>slides {s.slides}</span>
                <span style={{ color: !m ? C.red : newer ? C.gold : C.muted, fontSize: 13.5 }}>
                  {!m ? `never written — open ${s.screen}` : newer ? `changed ${ago(m.updated_at)} · not published yet` : `published · matches the live deck`}
                  {s.auto && <MoreInfo inline style={{ color: C.muted }}>· recomputed when this screen opens</MoreInfo>}
                </span>
              </div>
            );
          })}
        </div>

        {missing.length > 0 && (
          <div style={{ fontSize: 13.5, color: C.orange, marginBottom: 10, lineHeight: 1.5 }}>
            {missing.length} section{missing.length === 1 ? "" : "s"} never written. Those slots fall back to the deck's
            hand-typed numbers rather than breaking — but they are not live. Open the screen listed above once and it fills in.
          </div>
        )}

        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label — e.g. Seed round, Aug 2026" style={{ ...input, flex: "1 1 240px" }} />
          <button onClick={publish} disabled={busy} style={btn(true)}>
            {busy ? "Publishing…" : staleVsPublished.length ? `Publish ${staleVsPublished.length} change${staleVsPublished.length === 1 ? "" : "s"} →` : "Publish to deck →"}
          </button>
        </div>
        {staleVsPublished.length > 0 && (
          <div style={{ fontSize: 13.5, color: C.gold, marginTop: 8 }}>
            {staleVsPublished.join(", ")} changed since the last publish. Investors still see the older numbers until you publish.
          </div>
        )}
      </div>

      {}
      <div style={{ ...card, marginBottom: 14 }}>
        <div style={{ ...lbl, marginBottom: 12 }}>Investor links</div>

        <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
          <input value={recipient} onChange={(e) => setRecipient(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") addLink(); }}
            placeholder="Who is this for? e.g. TenPlus Ventures — Dana" style={{ ...input, flex: "1 1 260px" }} />
          <button onClick={addLink} disabled={busy || !recipient.trim()} style={btn(false)}>+ Create link</button>
        </div>

        {links.length === 0 && <div style={{ fontSize: 13.5, color: C.muted, fontStyle: "italic" }}>No links yet.</div>}

        {links.map((l) => (
          <div key={l.id} style={{
            display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
            padding: "9px 0", borderTop: `1px solid ${C.border}`, opacity: l.revoked ? 0.45 : 1,
          }}>
            <span style={{ fontSize: 14, fontWeight: 600, color: C.text, minWidth: 170 }}>{l.recipient}</span>
            <code style={{ fontFamily: MONO, fontSize: 12.5, color: C.muted, flex: "1 1 200px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              /deck/{l.token}
            </code>
            <span style={{ fontFamily: MONO, fontSize: 12.5, color: l.view_count ? C.teal : C.muted, minWidth: 130 }}>
              {l.revoked ? "revoked" : l.view_count
                ? `${l.view_count} view${l.view_count === 1 ? "" : "s"} · ${ago(l.last_viewed_at)}`
                : "not opened yet"}
            </span>
            {!l.revoked && (
              <button onClick={() => copy(l.token)} style={{ ...btn(false), padding: "4px 10px", fontSize: 13 }}>
                {copied === l.token ? "Copied" : "Copy"}
              </button>
            )}
            <button onClick={() => setRevoked(l.id, !l.revoked)} style={{ ...btn(false), padding: "4px 10px", fontSize: 13, color: l.revoked ? C.muted : C.red, borderColor: l.revoked ? C.borderLight : `${C.red}55` }}>
              {l.revoked ? "Restore" : "Revoke"}
            </button>
          </div>
        ))}
      </div>

      {}
      {snapshots.length > 0 && (
        <div style={card}>
          <div style={{ ...lbl, marginBottom: 10 }}>Publish history</div>
          {snapshots.map((s) => (
            <div key={s.id} style={{ display: "flex", gap: 10, alignItems: "center", padding: "6px 0", borderTop: `1px solid ${C.border}`, fontSize: 13.5 }}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: s.is_current ? C.teal : C.border, flexShrink: 0 }} />
              <span style={{ color: C.text, flex: 1 }}>{s.label}</span>
              {s.is_current && <span style={{ fontFamily: MONO, fontSize: 12, color: C.teal }}>Live</span>}
              <span style={{ fontFamily: MONO, fontSize: 12.5, color: C.muted }}>{stamp(s.published_at)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
