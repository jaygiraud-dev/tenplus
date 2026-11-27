import { useEffect, useRef, useState } from "react";
import deckHtml from "../../../deck/template.html?raw";
import { parseDeck, buildDeckWindowDoc } from "../../lib/deckLightTable";
import { render as renderDeck } from "../../lib/deckRender";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "../../lib/supabase";


const MONO = "JetBrains Mono, monospace";
const ORDER_ROW = "live";

const parsed = parseDeck(deckHtml);

export default function DeckOwnerView({ C, supabase, currentUser }) {
  const [saved, setSaved] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(parsed.err);
  const [numbersNote, setNumbersNote] = useState(null);
  const [note, setNote] = useState(null);
  const winRef = useRef(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data, error } = await supabase
        .from("deck_slide_order").select("slide_ids").eq("id", ORDER_ROW).maybeSingle();
      if (!alive) return;
      if (error) setErr(error.message);
      setSaved(Array.isArray(data?.slide_ids) ? data.slide_ids : null);
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [supabase]);

  useEffect(() => {
    function onMessage(e) {
      if (e.origin !== window.location.origin) return;
      if (e.data?.source !== "tenplus-deck-window" || e.data.type !== "changed") return;
      setSaved(Array.isArray(e.data.order) && e.data.order.length ? e.data.order : null);
      setErr(null);
      setNote(e.data.order ? "Slide order saved from the deck window." : "Slide order reset to the deck file.");
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  async function deckNumbers(mode) {
    if (mode === "live") {
      const { data } = await supabase.from("deck_metrics").select("section,data");
      return { data: Object.fromEntries((data || []).map((r) => [r.section, r.data])), label: "live model (unpublished)" };
    }
    const { data } = await supabase.from("deck_snapshots").select("data,published_at,label").eq("is_current", true).order("published_at", { ascending: false }).limit(1);
    const snap = data?.[0];
    if (snap) return { data: snap.data || {}, label: `published ${new Date(snap.published_at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` };
    return { data: {}, label: "template fallback — nothing published yet" };
  }

  function openDeck(mode = "published") {
    if (parsed.err) return;
    const win = window.open("", mode === "live" ? "tenplus-deck-live" : "tenplus-deck", "width=1440,height=900");
    if (!win) { setErr("The browser blocked the deck window — allow pop-ups for this site."); return; }
    winRef.current = win;
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data?.session?.access_token || null;
        const numbers = await deckNumbers(mode);
        const { html: filledDeck, filled, missing } = renderDeck(deckHtml, numbers.data);
        if (missing.length) console.warn(`deck window: ${missing.length} slot(s) fell back to template text:`, missing.join(", "));
        const html = buildDeckWindowDoc(filledDeck, saved, {
          url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY, token, user: currentUser || null,
        });
        setNumbersNote(`Opened with ${numbers.label} · ${filled} numbers bound`);
        win.document.open();
        win.document.write(html);
        win.document.close();
        win.focus();
        setErr(token ? null : "Opened without a sign-in — the deck window won't be able to save an order. Sign in and reopen it.");
        setNote(null);
      } catch (e) {
        setErr(String(e?.message || e));
      }
    })();
  }

  const card = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 16, marginBottom: 14 };
  const btn = {
    padding: "7px 14px", borderRadius: 6, fontSize: 12.5, fontWeight: 600, fontFamily: "inherit",
    cursor: loading ? "default" : "pointer", border: "none", background: C.accent, color: C.accentOn,
    opacity: loading || parsed.err ? 0.45 : 1,
  };

  return (
    <div style={{ ...card, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
      <button onClick={() => openDeck("published")} disabled={loading || !!parsed.err} style={btn} title="The deck exactly as investors see it — the current published snapshot">
        {loading ? "Loading…" : "Open deck ↗"}
      </button>
      <button onClick={() => openDeck("live")} disabled={loading || !!parsed.err} title="The deck with the model's current numbers — what the next publish would show"
        style={{ ...btn, background: "transparent", color: C.text, border: `1px solid ${C.border}` }}>
        Preview live model ↗
      </button>
      {numbersNote && !err && <span style={{ fontFamily: MONO, fontSize: 10.5, color: C.muted }}>{numbersNote}</span>}
      {!loading && saved && <span style={{ fontFamily: MONO, fontSize: 10.5, color: C.muted }}>custom order live</span>}
      <div style={{ flex: 1 }} />
      {err && <div style={{ color: C.red, fontSize: 11.5 }}>{err}</div>}
      {note && !err && <div style={{ color: C.teal, fontSize: 11.5 }}>{note}</div>}
    </div>
  );
}
