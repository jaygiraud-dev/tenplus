import { currencyFromMarker } from "../lib/currencyRule";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { rememberVendorCategory, suggestCategory } from "../lib/categoryRules";
import { matchAfterReceiptSave } from "../lib/reconcileFlow";
import { parseReceipt } from "../lib/ocr";
import { loadCards, findCardByLast4, getCards, rememberVendorCard } from "../lib/cardRegistry";
import { cardForVendor } from "../lib/vendorCard";
import {
  BRAND as BRAND_DARK, CATEGORIES, DOC_TYPES, getPaidFromOptions, formatAmount, fmtDateShort,
  uploadReceiptImage, getModelMonth, todayISO, isPdfFile, isFramedDoc,
  loadVendors, matchVendor, parsePaymentTermsDays, computeDueDate,
} from "../lib/receiptUtils";
import Wordmark from "../components/Wordmark";
import PwaMail from "./pwa/PwaMail";
import PwaTasks from "./pwa/PwaTasks";
import PwaContent from "./pwa/PwaContent";
import PwaCalendar from "./pwa/PwaCalendar";
import { ymd, addDays, soonCount, ownCalendars } from "../lib/calendar";
import { cachedCalBoot, putCalBoot, calEventsCall } from "../lib/mailCache";
import { mailCall } from "../lib/mailApi";
import Voice, { MicButton } from "./pwa/Voice";
import { DC, LC } from "../lib/theme";
import MoreInfo from "../components/MoreInfo";

const FONT_DISPLAY = "'Inter', 'Inter', system-ui, sans-serif";
const FONT_BODY    = "'Inter', 'Inter', system-ui, sans-serif";
const FONT_MONO    = "'JetBrains Mono', ui-monospace, monospace";

const DARK = { ...BRAND_DARK, bg: BRAND_DARK.ink };
const LIGHT = { ink: LC.bg, rose: LC.roseFill, gold: LC.goldText, bone: LC.text, teal: LC.tealDot, card: LC.card, border: LC.border, muted: LC.text2, green: LC.tealDot, yellow: LC.goldText, red: LC.rose, bg: LC.card };
const BRAND = { ...DARK };
const readLight = () => { try { return localStorage.getItem("tenplus_light") === "1"; } catch { return false; } };

export default function Scan() {
  const [light, setLight] = useState(readLight);
  Object.assign(BRAND, light ? LIGHT : DARK);
  S = makeS();
  const T = light ? LC : DC;
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", light ? "light" : "dark");
    document.documentElement.style.colorScheme = light ? "light" : "dark";
    document.body.style.background = BRAND.ink;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", light ? LC.nav : DC.nav);
    try { localStorage.setItem("tenplus_light", light ? "1" : "0"); } catch {  }
  }, [light]);
  const [status, setStatus] = useState("idle");
  const [previewUrl, setPreviewUrl] = useState(null);
  const [pendingFile, setPendingFile] = useState(null);
  const [extracted, setExtracted] = useState(null);
  const [error, setError] = useState(null);
  const [recent, setRecent] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [editReceipt, setEditReceipt] = useState(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [session, setSession] = useState(undefined);
  const [tab, setTab] = useState(() => {
    if (typeof window === "undefined") return "mail";
    const asked = new URLSearchParams(window.location.search).get("tab");
    if (["mail", "calendar", "tasks", "scan", "content"].includes(asked)) return asked;
    const t = localStorage.getItem("tenplus_scan_tab");
    return t === "week" ? "tasks" : ["mail", "calendar", "tasks", "scan", "content"].includes(t) ? t : "mail";
  });
  useEffect(() => {
    if (typeof window !== "undefined") localStorage.setItem("tenplus_scan_tab", tab);
  }, [tab]);
  const [seen, setSeen] = useState(() => new Set([tab]));
  useEffect(() => { setSeen((s) => (s.has(tab) ? s : new Set([...s, tab]))); }, [tab]);
  const [badges, setBadges] = useState({ mail: 0, tasks: 0, calendar: 0 });
  const mailBadge = useCallback((n) => setBadges((b) => (b.mail === n ? b : { ...b, mail: n })), []);
  const tasksBadge = useCallback((n) => setBadges((b) => (b.tasks === n ? b : { ...b, tasks: n })), []);
  const calBadge = useCallback((n) => setBadges((b) => (b.calendar === n ? b : { ...b, calendar: n })), []);
  const [mailThread, setMailThread] = useState(null);
  const [taskKey, setTaskKey] = useState(null);
  const [voice, setVoice] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const me = { "hendra@mytenplus.com": "hendra", "dylan@mytenplus.com": "dylan" }[session?.user?.email] || null;
  const openThread = (id) => { setMailThread(id); setTab("mail"); };
  const openTask = (key) => { setTaskKey(key); setTab("tasks"); };
  const cameraRef = useRef(null);
  const libraryRef = useRef(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data?.session) { setSession(data.session); return; }
      supabase.auth.refreshSession().then(({ data: d }) => setSession(d?.session ?? null));
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    loadRecent();
    loadVendors().then(setVendors);
    loadCards();
  }, []);

  const loadRecent = async () => {
    const { data } = await supabase
      .from("receipts")
      .select("id, date, vendor, amount, currency, category, category_source, paid_from, image_url, image_path, status")
      .order("created_at", { ascending: false })
      .limit(3);
    setRecent(data || []);
  };

  const handleImageSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setPendingFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setStatus("processing");

    try {
      const data = await parseReceipt(file);
      const type = ["receipt", "invoice", "contract", "quote", "other"].includes(data.document_type)
        ? data.document_type : "receipt";

      let detectedCurrency = (data.currency || "USD").toUpperCase();
      let defaultPaidFrom = "";
      if (data.card_last4) {
        const card = findCardByLast4(data.card_last4);
        if (card) {
          if (card.home_currency && !currencyFromMarker(data.amount_printed)) detectedCurrency = card.home_currency;
          defaultPaidFrom = card.id;
        }
      } else if (data.vendor) {
        const hit = await cardForVendor(supabase, data.vendor, { cards: getCards(), validIds: new Set(getPaidFromOptions().map((o) => o.value)) });
        if (hit && (hit.from === "rule" || type === "receipt")) defaultPaidFrom = hit.paidFrom;
      }

      setExtracted({
        type,
        vendor: data.vendor || "",
        date: data.date || todayISO(),
        due_date: data.due_date || "",
        payment_terms: data.payment_terms || "",
        invoice_number: data.invoice_number || "",
        amount: data.amount ?? "",
        currency: detectedCurrency,
        amount_usd:    data.amount_usd ?? null,
        exchange_rate: data.exchange_rate ?? null,
        category: data.category_suggestion || "G&A - Other",
        category_source: data.category_suggestion ? (data.category_source || "ocr") : "default",
        category_rule: data.category_rule || null,
        paid_from: defaultPaidFrom || "",
        confidence: data.confidence || "low",
        card_last4: data.card_last4 || null,
      });
      setStatus("review");
    } catch (err) {
      setError(err.message || "Could not read receipt");
      setStatus("idle");
      setPreviewUrl(null);
      setPendingFile(null);
    }
  };

  const handleSave = async () => {
    if (!pendingFile || !extracted) return;
    setSaving(true);
    setError(null);
    try {
      const { path, publicUrl } = await uploadReceiptImage(pendingFile, extracted.date);
      const month = getModelMonth(extracted.date);
      const vendorText = (extracted.vendor || "").trim();
      const matchedVendor = matchVendor(vendorText, vendors);
      const isInvoice = extracted.type === "invoice" || extracted.type === "quote";

      const termsString = (extracted.payment_terms || "").trim() || matchedVendor?.payment_terms || null;
      let dueDate = (extracted.due_date || "").trim() || null;
      if (!dueDate && isInvoice && termsString) {
        const days = parsePaymentTermsDays(termsString);
        if (days != null) dueDate = computeDueDate(extracted.date, days);
      }

      const row = {
        type: extracted.type || "receipt",
        date: extracted.date,
        due_date: isInvoice ? dueDate : null,
        payment_terms: isInvoice ? termsString : null,
        invoice_number: isInvoice && extracted.invoice_number ? extracted.invoice_number.trim() : null,
        vendor: vendorText || null,
        vendor_id: matchedVendor?.id || null,
        amount: parseFloat(extracted.amount) || 0,
        currency: (extracted.currency || "USD").toUpperCase(),
        amount_usd: extracted.amount_usd ?? (extracted.currency === "USD" ? parseFloat(extracted.amount) || 0 : null),
        exchange_rate: extracted.exchange_rate ?? (extracted.currency === "USD" ? 1 : null),
        category: extracted.category || null,
        category_source: extracted.category_source || null,
        bucket: matchedVendor?.bucket || extracted.category || null,
        image_path: path,
        image_url: publicUrl,
        confidence: extracted.confidence || null,
        month,
        status: isInvoice ? "pending" : "unmatched",
        scanned_from: "scan_pwa",
        paid_from: extracted.paid_from || null,
        card_last4: extracted.card_last4 || null,
      };
      const { data: inserted, error: insertErr } = await supabase.from("receipts").insert(row).select("id").single();
      if (insertErr) throw insertErr;
      rememberVendorCategory(vendorText, row.category);
      if (extracted.paid_by_hand && row.paid_from) rememberVendorCard(vendorText, row.paid_from);
      matchAfterReceiptSave(row.date, inserted?.id).then((o) => {
        if (!o) return;
        setSavedFlash(o.status === "matched" ? `Reconciled ↔ ${o.line?.description || "bank line"}` : "Filed · waiting for its bank line");
        setTimeout(() => setSavedFlash(false), 3500);
      });

      const flashLabel = (DOC_TYPES.find((t) => t.value === extracted.type)?.label) || "Document";
      setSavedFlash(flashLabel);
      setTimeout(() => setSavedFlash(false), 1200);
      resetToIdle();
      loadRecent();
    } catch (err) {
      setError(err.message || "Could not save receipt");
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async () => {
    if (!editReceipt || editSaving) return;
    setEditSaving(true);
    setEditError(null);
    try {
      const { error: err } = await supabase.from("receipts").update({
        vendor: (editReceipt.vendor || "").trim() || null,
        date: editReceipt.date,
        amount: parseFloat(editReceipt.amount) || 0,
        currency: editReceipt.currency || "USD",
        category: editReceipt.category || null,
        category_source: editReceipt.category !== editReceipt._origCategory ? "user" : (editReceipt.category_source ?? null),
        paid_from: editReceipt.paid_from || null,
      }).eq("id", editReceipt.id);
      if (editReceipt.category && editReceipt.category !== editReceipt._origCategory) rememberVendorCategory(editReceipt.vendor, editReceipt.category);
      if (err) throw err;
      setEditReceipt(null);
      loadRecent();
    } catch (e) {
      setEditError(e.message || "Save failed");
    } finally {
      setEditSaving(false);
    }
  };

  const confirmDelete = async (id) => {
    try {
      await supabase.from("receipts").delete().eq("id", id);
      setDeleteConfirm(null);
      loadRecent();
    } catch {  }
  };

  const resetToIdle = () => {
    setStatus("idle");
    setExtracted(null);
    setPendingFile(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    if (cameraRef.current) cameraRef.current.value = "";
    if (libraryRef.current) libraryRef.current.value = "";
  };

  if (session === undefined) {
    return (
      <div style={{ minHeight: "100dvh", background: BRAND.ink, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{ color: BRAND.muted, fontFamily: "JetBrains Mono, monospace", fontSize: 14.5 }}>Loading…</div>
      </div>
    );
  }
  if (session === null) {
    return (
      <div style={{ minHeight: "100dvh", background: BRAND.ink, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 20, padding: 32 }}>
        <link href="https://fonts.googleapis.com/css2?family=Inter:opsz,wght@9..144,400;9..144,600&display=swap" rel="stylesheet" />
        <div style={{ fontFamily: "inherit", fontWeight: 800, fontSize: 28, color: BRAND.bone }}>TenPlus</div>
        <PhonePasswordSignIn />
        <div style={{ color: BRAND.muted, fontSize: 13 }}>or</div>
        <button
          onClick={() => {
            localStorage.setItem("tenplus_scan_login", "1");
            supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin, queryParams: { prompt: "select_account" } } });
          }}
          style={{ background: BRAND.bone, color: BRAND.ink, border: "none", borderRadius: 8, padding: "12px 28px", fontSize: 15, fontWeight: 600, cursor: "pointer" }}>
          Sign in with Google
        </button>
      </div>
    );
  }

  return (
    <div style={tab === "mail" || tab === "tasks" ? { ...S.page, paddingBottom: "calc(max(env(safe-area-inset-bottom), 16px) + 150px)" } : S.page}>
      <style>{`.pwa-chips::-webkit-scrollbar{display:none}
@keyframes pwa-mic{0%{box-shadow:0 0 0 0 rgba(226,247,75,.55)}100%{box-shadow:0 0 0 22px rgba(226,247,75,0)}}
.pwa-mic-live{animation:pwa-mic 1.2s ease-out infinite}
@media (prefers-reduced-motion: reduce){.pwa-mic-live{animation:none}}`}</style>
      <link href="https://fonts.googleapis.com/css2?family=Inter:opsz,wght@9..144,400;9..144,500;9..144,600;9..144,700;9..144,800&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet" />
      {}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleImageSelect}
        style={{ display: "none" }}
      />
      {}
      <input
        ref={libraryRef}
        type="file"
        accept="image/*,application/pdf,.pdf"
        onChange={handleImageSelect}
        style={{ display: "none" }}
      />

      <header style={S.header}>
        <Wordmark size={26} color={BRAND.rose}/>
        <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontFamily: FONT_BODY, fontSize: 12, fontWeight: 500, color: BRAND.muted }}>
            {tab === "content" ? "Content" : tab === "tasks" ? "Tasks" : tab === "mail" ? "Mail" : tab === "calendar" ? "Calendar" : "Scan"}
          </span>
          <a href="/?full=1" title="Open the full OS (desktop screens) in this tab"
            style={{ fontFamily: FONT_BODY, fontSize: 12, fontWeight: 600, color: BRAND.muted, textDecoration: "none", border: `1px solid ${BRAND.border}`, borderRadius: 999, padding: "0 12px", height: 36, display: "flex", alignItems: "center", WebkitTapHighlightColor: "transparent" }}>
            Full OS
          </a>
          <button onClick={() => setLight((v) => !v)} aria-label={light ? "Switch to dark" : "Switch to light"} title={light ? "Dark mode" : "Light mode"}
            style={{ width: 36, height: 36, borderRadius: 999, border: `1px solid ${BRAND.border}`, background: BRAND.card, color: BRAND.muted, fontSize: 16, lineHeight: 1, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", padding: 0, WebkitTapHighlightColor: "transparent" }}>
            {light ? "☾" : "☀"}
          </button>
        </span>
      </header>

      {savedFlash && (
        <div style={S.flash}>{/^Reconciled|^Filed/.test(String(savedFlash)) ? savedFlash : `${savedFlash} saved`}</div>
      )}

      {}
      {status === "processing" && (
        <ProcessingState previewUrl={previewUrl} isPdf={isPdfFile(pendingFile)} filename={pendingFile?.name} />
      )}

      {status === "review" && extracted && (
        <ReviewState
          previewUrl={previewUrl}
          isPdf={isPdfFile(pendingFile)}
          filename={pendingFile?.name}
          extracted={extracted}
          setExtracted={setExtracted}
          vendors={vendors}
          onSave={handleSave}
          onDiscard={resetToIdle}
          saving={saving}
          error={error}
        />
      )}

      {status === "idle" && tab === "scan" && (
        <IdleState
          recent={recent}
          onCamera={() => cameraRef.current?.click()}
          onLibrary={() => libraryRef.current?.click()}
          error={error}
          onEdit={(r) => { setEditReceipt({ ...r, _origCategory: r.category }); setEditError(null); }}
          onDelete={(id) => setDeleteConfirm(id)}
        />
      )}

      {status === "idle" && seen.has("content") && (
        <div style={{ display: tab === "content" ? "block" : "none" }}>
          <PwaContent C={T} supabase={supabase} me={me} active={tab === "content"} refreshSignal={refreshSignal} />
        </div>
      )}

      {status === "idle" && seen.has("mail") && (
        <div style={{ display: tab === "mail" ? "block" : "none" }}>
          <PwaMail C={T} active={tab === "mail"} openThread={mailThread} onOpened={() => setMailThread(null)} onBadge={mailBadge} refreshSignal={refreshSignal} />
        </div>
      )}

      {status === "idle" && seen.has("calendar") && (
        <div style={{ display: tab === "calendar" ? "block" : "none" }}>
          <PwaCalendar C={T} active={tab === "calendar"} />
        </div>
      )}

      {status === "idle" && seen.has("tasks") && (
        <div style={{ display: tab === "tasks" ? "block" : "none" }}>
          <PwaTasks C={T} supabase={supabase} me={me} active={tab === "tasks"} onOpenEmail={openThread} onOpenContent={() => setTab("content")} onBadge={tasksBadge}
            openTask={taskKey} onOpened={() => setTaskKey(null)} refreshSignal={refreshSignal} />
        </div>
      )}

      {}
      {status === "idle" && (tab === "mail" || tab === "tasks") && !voice && <MicButton C={T} onClick={() => setVoice(true)} />}
      {voice && <Voice C={T} supabase={supabase} me={me} onClose={() => setVoice(false)}
        onOpenThread={openThread} onOpenTask={openTask} onChanged={() => setRefreshSignal((n) => n + 1)} />}

      {}
      <CalendarBadge onBadge={calBadge} />

      {}
      {status === "idle" && (
        <BottomTabs tab={tab} setTab={setTab} badges={badges} />
      )}

      {}
      {editReceipt && (
        <div onClick={saveEdit} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", zIndex: 200, display: "flex", alignItems: "flex-end" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: BRAND.card, borderRadius: "12px 12px 0 0", padding: "20px 16px", width: "100%", maxHeight: "80vh", overflowY: "auto", boxSizing: "border-box" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: BRAND.muted }}>Edit receipt</div>
              <button onClick={saveEdit} title="Close (saves)" style={{ background: "none", border: "none", color: BRAND.muted, fontSize: 18, cursor: "pointer", padding: "0 4px" }}>×</button>
            </div>
            <MoreInfo style={{ fontSize: 12, color: BRAND.muted, marginBottom: 14 }}>Saved when you close — tap outside or ×</MoreInfo>
            <Field label="Vendor">
              <input value={editReceipt.vendor || ""} onChange={(e) => setEditReceipt((p) => ({ ...p, vendor: e.target.value }))} style={S.input} />
            </Field>
            <Field label="Date">
              <input type="date" value={editReceipt.date || ""} onChange={(e) => setEditReceipt((p) => ({ ...p, date: e.target.value }))} style={S.input} />
            </Field>
            <Field label="Amount">
              <div style={{ display: "flex", gap: 8 }}>
                <div style={{ position: "relative", flex: 1 }}>
                  <span style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: BRAND.muted, fontFamily: FONT_MONO, fontSize: 14 }}>$</span>
                  <input type="number" step="0.01" inputMode="decimal" value={editReceipt.amount || ""} onChange={(e) => setEditReceipt((p) => ({ ...p, amount: e.target.value }))} style={{ ...S.input, paddingLeft: 24, fontFamily: FONT_MONO }} />
                </div>
                <select value={editReceipt.currency || "USD"} onChange={(e) => setEditReceipt((p) => ({ ...p, currency: e.target.value }))} style={{ ...S.input, width: 90, flexShrink: 0, paddingLeft: 10 }}>
                  {["USD","CAD","EUR","GBP","AUD","MXN"].map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            </Field>
            <Field label="Category">
              <select value={editReceipt.category || ""} onChange={(e) => setEditReceipt((p) => ({ ...p, category: e.target.value }))} style={S.input}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Paid By">
              <select value={editReceipt.paid_from || ""} onChange={(e) => setEditReceipt((p) => ({ ...p, paid_from: e.target.value }))} style={S.input}>
                <option value="">—</option>
                {getPaidFromOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </Field>
            {editError && <div style={S.errorBox}>{editError}</div>}
            <button onClick={saveEdit} disabled={editSaving} style={{ ...S.primaryBtn, opacity: editSaving ? 0.6 : 1, marginTop: 8 }}>
              {editSaving ? "SAVING…" : "CLOSE"}
            </button>
            <button onClick={() => setEditReceipt(null)} disabled={editSaving} style={S.discardBtn}>Discard edits</button>
          </div>
        </div>
      )}

      {}
      {deleteConfirm && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", zIndex: 200, display: "flex", alignItems: "flex-end" }}>
          <div style={{ background: BRAND.card, borderRadius: "12px 12px 0 0", padding: "24px 16px", width: "100%", boxSizing: "border-box" }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: BRAND.bone, marginBottom: 8 }}>Delete this receipt?</div>
            <div style={{ fontSize: 13.5, color: BRAND.muted, marginBottom: 20 }}>This cannot be undone.</div>
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => setDeleteConfirm(null)} style={{ flex: 1, padding: "12px", background: "transparent", color: BRAND.muted, border: `1px solid ${BRAND.border}`, borderRadius: 6, fontSize: 14.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Cancel</button>
              <button onClick={() => confirmDelete(deleteConfirm)} style={{ flex: 1, padding: "12px", background: BRAND.rose, color: "#fff", border: "none", borderRadius: 6, fontSize: 14.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const BADGE_REFRESH = 120000;
function CalendarBadge({ onBadge }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(id); }, []);
  const [boot, setBoot] = useState(cachedCalBoot);
  useEffect(() => { if (!boot) mailCall("cal_boot").then((b) => setBoot(putCalBoot(b))).catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once
  const cals = useMemo(() => ownCalendars(boot?.calendars || [], boot?.groups || []), [boot]);
  const day = ymd(now);
  const [events, setEvents] = useState([]);
  useEffect(() => {
    if (!cals.length) return undefined;
    let live = true;
    const load = () => {
      if (document.visibilityState !== "visible") return;
      calEventsCall([day, addDays(day, 1)], cals).then((d) => { if (live) setEvents(d?.events || []); }).catch(() => {});
    };
    load();
    const id = setInterval(load, BADGE_REFRESH);
    const onShow = () => load();
    document.addEventListener("visibilitychange", onShow);
    return () => { live = false; clearInterval(id); document.removeEventListener("visibilitychange", onShow); };
  }, [cals, day]);
  const n = soonCount(events, { now });
  useEffect(() => {
    onBadge(n);
    try {
      if (n && navigator.setAppBadge) navigator.setAppBadge(n).catch(() => {});
      else if (!n && navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
    } catch {  }
  }, [n, onBadge]);
  return null;
}

function BottomTabs({ tab, setTab, badges = {} }) {
  const Tab = ({ id, label, icon }) => {
    const active = tab === id;
    const n = badges[id];
    return (
      <button
        onClick={() => setTab(id)}
        aria-label={n ? `${label}, ${n}` : label}
        style={{
          position: "relative",
          flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4,
          padding: "8px 6px", background: "transparent", border: "none",
          color: active ? BRAND.rose : BRAND.muted,
          fontFamily: "inherit", fontSize: 12, fontWeight: 700, cursor: "pointer",
          WebkitTapHighlightColor: "transparent",
        }}
      >
        {icon}
        {label}
        {n ? <span aria-hidden="true" style={{ position: "absolute", top: 2, left: "calc(50% + 6px)", minWidth: 18, height: 18, padding: "0 5px", borderRadius: 9, background: BRAND.rose, color: "#fff", fontSize: 11.5, fontWeight: 800, lineHeight: "18px", textAlign: "center", boxSizing: "border-box" }}>{n > 99 ? "99+" : n}</span> : null}
      </button>
    );
  };
  return (
    <nav style={S.bottomNav}>
      <Tab id="mail" label="Mail" icon={<TabMailIcon active={tab === "mail"} />} />
      <Tab id="calendar" label="Calendar" icon={<TabCalendarIcon active={tab === "calendar"} />} />
      <Tab id="tasks" label="Tasks" icon={<TabWeekIcon active={tab === "tasks"} />} />
      <Tab id="scan" label="Scan" icon={<TabCameraIcon active={tab === "scan"} />} />
      <Tab id="content" label="Content" icon={<TabContentIcon active={tab === "content"} />} />
    </nav>
  );
}

function TabCameraIcon({ active }) {
  const c = active ? BRAND.rose : BRAND.muted;
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <path d="M9 4l-2 2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-3l-2-2H9z" stroke={c} strokeWidth="1.6" strokeLinejoin="round"/>
      <circle cx="12" cy="13" r="4" stroke={c} strokeWidth="1.6"/>
    </svg>
  );
}

function TabCalendarIcon({ active }) {
  const c = active ? BRAND.rose : BRAND.muted;
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <rect x="3" y="5" width="18" height="16" rx="2.5" stroke={c} strokeWidth="1.6"/>
      <path d="M3 10h18M8 3v4M16 3v4" stroke={c} strokeWidth="1.6" strokeLinecap="round"/>
      <circle cx="12" cy="15.5" r="1.4" fill={c}/>
    </svg>
  );
}

function TabMailIcon({ active }) {
  const c = active ? BRAND.rose : BRAND.muted;
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <rect x="3" y="5" width="18" height="14" rx="2" stroke={c} strokeWidth="1.6"/>
      <path d="M3.5 6.5l8.5 6.5 8.5-6.5" stroke={c} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  );
}

function TabWeekIcon({ active }) {
  const c = active ? BRAND.rose : BRAND.muted;
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <rect x="3" y="5" width="18" height="16" rx="2" stroke={c} strokeWidth="1.6"/>
      <path d="M3 10h18M8 3v4M16 3v4M8 15l2.5 2.5L16 13" stroke={c} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  );
}

function TabContentIcon({ active }) {
  const c = active ? BRAND.rose : BRAND.muted;
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <rect x="3" y="4" width="18" height="16" rx="2" stroke={c} strokeWidth="1.6"/>
      <path d="M7 9h10M7 13h10M7 17h6" stroke={c} strokeWidth="1.6" strokeLinecap="round"/>
    </svg>
  );
}

function IdleState({ recent, onCamera, onLibrary, error, onEdit, onDelete }) {
  return (
    <div style={S.idleWrap}>
      <button onClick={onCamera} style={S.bigCamera} aria-label="Take a photo of a receipt or invoice">
        <CameraIcon />
      </button>
      <div style={S.tapLabel}>Tap to scan document</div>

      <button onClick={onLibrary} style={S.libraryBtn}>
        <FolderIcon /> Choose from Photos or Files
      </button>

      {error && <div style={S.errorBox}>{error}</div>}

      <div style={S.recentBlock}>
        <div style={S.recentHeader}>Recent</div>
        {recent.length === 0 && (
          <div style={{ fontSize: 13.5, color: BRAND.muted, fontStyle: "italic", padding: "12px 0" }}>
            No receipts yet — tap the camera, or pick a PDF / image from your library.
          </div>
        )}
        {recent.map((r) => <RecentCard key={r.id} r={r} onEdit={onEdit} onDelete={onDelete} />)}
      </div>
    </div>
  );
}

function RecentCard({ r, onEdit, onDelete }) {
  const dot = r.status === "matched" ? BRAND.green : r.status === "ignored" ? BRAND.muted : BRAND.gold;
  const pdf = isFramedDoc(r.image_path) || isFramedDoc(r.image_url);
  return (
    <div style={S.recentCard}>
      {r.image_url && !pdf && <img src={r.image_url} alt="" style={S.recentThumb} />}
      {r.image_url && pdf && (
        <div style={{ ...S.recentThumb, background: BRAND.rose, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: 12, fontWeight: 800 }}>PDF</div>
      )}
      {!r.image_url && (
        <div style={{ ...S.recentThumb, background: BRAND.card, display: "flex", alignItems: "center", justifyContent: "center", color: BRAND.muted, fontSize: 12 }}>—</div>
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 6, height: 6, borderRadius: "50%", background: dot }} />
          <div style={{ fontSize: 14.5, fontWeight: 600, color: BRAND.bone, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {r.vendor || "Unknown vendor"}
          </div>
        </div>
        <div style={{ fontSize: 13, color: BRAND.muted, marginTop: 2 }}>
          {fmtDateShort(r.date)} · {r.category || "Uncategorised"}
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
        <div style={{ fontFamily: FONT_MONO, fontSize: 14, color: BRAND.gold, fontWeight: 500 }}>
          {formatAmount(r.amount, r.currency)}
        </div>
        <button
          onClick={() => onEdit?.(r)}
          style={{ background: "none", border: "none", color: BRAND.muted, fontSize: 16, cursor: "pointer", padding: "4px 6px", lineHeight: 1, WebkitTapHighlightColor: "transparent" }}
          aria-label="Edit"
        >✏</button>
        <button
          onClick={() => onDelete?.(r.id)}
          style={{ background: "none", border: "none", color: BRAND.muted, fontSize: 16, cursor: "pointer", padding: "4px 6px", lineHeight: 1, WebkitTapHighlightColor: "transparent" }}
          aria-label="Delete"
        >✕</button>
      </div>
    </div>
  );
}

function ProcessingState({ previewUrl, isPdf, filename }) {
  return (
    <div style={S.processWrap}>
      {previewUrl && !isPdf && <img src={previewUrl} alt="receipt" style={S.previewDim} />}
      {isPdf && (
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", opacity: 0.35 }}>
          <div style={{ width: 80, height: 100, borderRadius: 6, background: BRAND.rose, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 800 }}>PDF</div>
        </div>
      )}
      <div style={S.processOverlay}>
        <div style={S.spinner} />
        <div style={{ fontSize: 14, color: BRAND.bone, marginTop: 14 }}>Reading {isPdf ? "PDF" : "receipt"}…</div>
        {isPdf && filename && <div style={{ fontSize: 13, color: BRAND.muted, marginTop: 6, maxWidth: 260, textAlign: "center", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{filename}</div>}
      </div>
      <style>{`@keyframes tenplusspin { to { transform: rotate(360deg) } }`}</style>
    </div>
  );
}

function ReviewState({ previewUrl, isPdf, filename, extracted, setExtracted, vendors, onSave, onDiscard, saving, error }) {
  const setF = (k, v) => setExtracted((p) => ({ ...p, [k]: v }));
  const conf = extracted.confidence || "low";
  const confColor = conf === "high" ? BRAND.green : conf === "medium" ? BRAND.gold : BRAND.rose;
  const isInvoice = extracted.type === "invoice" || extracted.type === "quote";

  return (
    <div style={S.reviewWrap}>
      {previewUrl && !isPdf && <img src={previewUrl} alt="receipt" style={S.reviewImg} />}
      {isPdf && (
        <div style={{ ...S.reviewImg, background: BRAND.card, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8 }}>
          <div style={{ width: 56, height: 72, borderRadius: 4, background: BRAND.rose, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 800 }}>PDF</div>
          <div style={{ fontSize: 13, color: BRAND.muted, maxWidth: "80%", textAlign: "center", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{filename || "document.pdf"}</div>
        </div>
      )}
      <div style={S.reviewForm}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.muted }}>Review & save</div>
          <div style={{ fontSize: 12, fontWeight: 700, color: confColor }}>
            {conf} confidence
          </div>
        </div>

        <Field label="Document Type">
          <select value={extracted.type || "receipt"} onChange={(e) => setF("type", e.target.value)} style={S.input}>
            {DOC_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </Field>
        <Field label="Vendor">
          <input
            value={extracted.vendor}
            onChange={(e) => setF("vendor", e.target.value)}
            onBlur={async (e) => {
              if (extracted.category_source === "user") return;
              const hit = await suggestCategory([e.target.value]);
              if (hit) setExtracted((p) => ({ ...p, category: hit.category, category_source: "rule", category_rule: hit.keyword }));
            }}
            list="vendor-options"
            autoComplete="off"
            style={S.input}
          />
          <datalist id="vendor-options">
            {vendors?.map((v) => <option key={v.id} value={v.name} />)}
          </datalist>
        </Field>
        <Field label={isInvoice ? "Invoice Date" : "Date"}>
          <input type="date" value={extracted.date} onChange={(e) => setF("date", e.target.value)} style={S.input} />
        </Field>
        {isInvoice && (
          <>
            <Field label="Payment Terms">
              <input value={extracted.payment_terms || ""} onChange={(e) => setF("payment_terms", e.target.value)} placeholder="Net 30, Due on receipt…" style={S.input} />
            </Field>
            <Field label="Due Date">
              <input type="date" value={extracted.due_date || ""} onChange={(e) => setF("due_date", e.target.value)} style={S.input} />
            </Field>
            <Field label="Invoice #">
              <input value={extracted.invoice_number || ""} onChange={(e) => setF("invoice_number", e.target.value)} style={S.input} />
            </Field>
          </>
        )}
        <Field label="Amount">
          <div style={{ display: "flex", gap: 8 }}>
            <div style={{ position: "relative", flex: 1 }}>
              <span style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: BRAND.muted, fontFamily: FONT_MONO, fontSize: 14 }}>$</span>
              <input
                type="number"
                step="0.01"
                inputMode="decimal"
                value={extracted.amount}
                onChange={(e) => setF("amount", e.target.value)}
                style={{ ...S.input, paddingLeft: 24, fontFamily: FONT_MONO }}
              />
            </div>
            <select
              value={extracted.currency || "USD"}
              onChange={(e) => setF("currency", e.target.value)}
              style={{ ...S.input, width: 90, flexShrink: 0, paddingLeft: 10 }}
            >
              {["USD","CAD","EUR","GBP","AUD","MXN"].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </Field>
        <Field label="Category">
          <select value={extracted.category} onChange={(e) => setExtracted((p) => ({ ...p, category: e.target.value, category_source: "user" }))} style={S.input}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <MoreInfo style={{ fontSize: 12, color: BRAND.muted, marginTop: 4 }}>
            {extracted.category_source === "rule" ? `Auto — matched rule “${extracted.category_rule}”. Change it and the rule learns.`
              : extracted.category_source === "user" ? "Your pick — saved as a rule for this vendor."
              : "Model's guess — saving makes it the rule for this vendor."}
          </MoreInfo>
        </Field>
        <Field label="Paid By">
          <select value={extracted.paid_from || "shareholder_loan"} onChange={(e) => { setF("paid_from", e.target.value); setF("paid_by_hand", true); }} style={S.input}>
            {getPaidFromOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>

        {error && <div style={S.errorBox}>{error}</div>}

        <button onClick={onSave} disabled={saving} style={{ ...S.primaryBtn, opacity: saving ? 0.6 : 1 }}>
          {saving ? "SAVING…" : "SAVE"}
        </button>
        <button onClick={onDiscard} disabled={saving} style={S.discardBtn}>
          Discard
        </button>
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: BRAND.muted, marginBottom: 5 }}>
        {label}
      </div>
      {children}
    </div>
  );
}

function CameraIcon() {
  return (
    <svg width="46" height="46" viewBox="0 0 24 24" fill="none">
      <path d="M9 4l-2 2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-3l-2-2H9z" stroke={BRAND.bone} strokeWidth="1.5" strokeLinejoin="round"/>
      <circle cx="12" cy="13" r="4" stroke={BRAND.bone} strokeWidth="1.5"/>
    </svg>
  );
}

function FolderIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0 }}>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/>
    </svg>
  );
}

const makeS = () => ({
  page: {
    minHeight: "100vh",
    background: BRAND.ink,
    color: BRAND.bone,
    fontFamily: FONT_BODY,
    paddingTop: "max(env(safe-area-inset-top), 16px)",
    paddingBottom: "calc(max(env(safe-area-inset-bottom), 16px) + 70px)",
    paddingLeft: 16,
    paddingRight: 16,
    maxWidth: 420,
    margin: "0 auto",
    boxSizing: "border-box",
  },
  bottomNav: {
    position: "fixed",
    left: 0,
    right: 0,
    bottom: 0,
    display: "flex",
    background: BRAND.ink,
    borderTop: `1px solid ${BRAND.border}`,
    paddingBottom: "max(env(safe-area-inset-bottom), 4px)",
    paddingTop: 4,
    zIndex: 90,
  },
  contentTabWrap: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    paddingTop: 12,
    gap: 4,
  },
  contentTabIntro: {
    width: "100%",
    maxWidth: 380,
    padding: "4px 2px 14px",
  },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "12px 0 18px",
  },
  flash: {
    position: "fixed",
    top: 16,
    left: "50%",
    transform: "translateX(-50%)",
    background: BRAND.green,
    color: BRAND.ink,
    padding: "6px 14px",
    borderRadius: 4,
    fontSize: 13.5,
    fontWeight: 700,
    zIndex: 100,
  },
  idleWrap: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    paddingTop: 40,
  },
  bigCamera: {
    width: 168,
    height: 168,
    borderRadius: "50%",
    background: "transparent",
    border: `2px solid ${BRAND.teal}`,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    transition: "transform 0.15s, border-color 0.15s",
    WebkitTapHighlightColor: "transparent",
    boxShadow: `inset 0 0 0 6px ${BRAND.ink}, 0 0 0 1px ${BRAND.teal}33`,
  },
  tapLabel: {
    marginTop: 24,
    fontSize: 13,
    fontWeight: 700,
    color: BRAND.bone,
  },
  libraryBtn: {
    marginTop: 18,
    padding: "10px 18px",
    background: "transparent",
    color: BRAND.gold,
    border: `1px solid ${BRAND.gold}55`,
    borderRadius: 24,
    fontSize: 13.5,
    fontWeight: 600,
    cursor: "pointer",
    fontFamily: "inherit",
    display: "flex",
    alignItems: "center",
    gap: 8,
    WebkitTapHighlightColor: "transparent",
  },
  recentBlock: {
    width: "100%",
    marginTop: 44,
  },
  recentHeader: {
    fontSize: 12,
    fontWeight: 700,
    color: BRAND.muted,
    marginBottom: 10,
  },
  recentCard: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "10px 12px",
    background: BRAND.card,
    border: `1px solid ${BRAND.border}`,
    borderRadius: 8,
    marginBottom: 8,
  },
  recentThumb: {
    width: 44,
    height: 44,
    borderRadius: 5,
    objectFit: "cover",
    flexShrink: 0,
  },
  errorBox: {
    background: "rgba(226,247,75,0.12)",
    border: `1px solid ${BRAND.rose}55`,
    color: BRAND.rose,
    padding: "8px 12px",
    borderRadius: 6,
    fontSize: 13.5,
    marginTop: 14,
    width: "100%",
  },
  processWrap: {
    position: "relative",
    minHeight: "70vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  previewDim: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    objectFit: "contain",
    opacity: 0.35,
  },
  processOverlay: {
    position: "relative",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    zIndex: 2,
  },
  spinner: {
    width: 40,
    height: 40,
    borderRadius: "50%",
    border: `3px solid ${BRAND.bone}22`,
    borderTopColor: BRAND.bone,
    animation: "tenplusspin 0.9s linear infinite",
  },
  reviewWrap: {
    paddingBottom: 28,
  },
  reviewImg: {
    width: "100%",
    height: 180,
    objectFit: "cover",
    borderRadius: 8,
    border: `1px solid ${BRAND.border}`,
    marginBottom: 16,
  },
  reviewForm: {},
  input: {
    width: "100%",
    padding: "11px 12px",
    background: BRAND.card,
    border: `1px solid ${BRAND.border}`,
    borderRadius: 6,
    color: BRAND.bone,
    fontSize: 15,
    fontFamily: "inherit",
    outline: "none",
    boxSizing: "border-box",
    appearance: "none",
    WebkitAppearance: "none",
  },
  primaryBtn: {
    width: "100%",
    marginTop: 10,
    padding: "14px",
    background: BRAND.rose,
    color: "#fff",
    border: "none",
    borderRadius: 6,
    fontSize: 14.5,
    fontWeight: 700,
    cursor: "pointer",
    fontFamily: "inherit",
  },
  discardBtn: {
    width: "100%",
    marginTop: 8,
    padding: "10px",
    background: "transparent",
    color: BRAND.muted,
    border: "none",
    fontSize: 13.5,
    cursor: "pointer",
    fontFamily: "inherit",
  },
});
let S = makeS();

// Email + password, for before Google sign-in is set up.
function PhonePasswordSignIn() {
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setErr(""); setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password: pw });
    if (error) setErr(error.message);
    setBusy(false);
  };
  const field = { width: "100%", boxSizing: "border-box", padding: "12px 14px", borderRadius: 8, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.06)", color: "#FFFFFF", font: "inherit", fontSize: 16 };
  return (
    <form onSubmit={submit} style={{ display: "grid", gap: 10, width: "100%", maxWidth: 300 }}>
      <input type="email" placeholder="Email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required style={field} />
      <input type="password" placeholder="Password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required style={field} />
      {err && <div style={{ color: "#FF7A7D", fontSize: 13 }}>{err}</div>}
      <button type="submit" disabled={busy} style={{ padding: "12px 16px", minHeight: 44, borderRadius: 8, border: "none", background: "#E2F74B", color: "#0B1F30", font: "inherit", fontSize: 15, fontWeight: 700, cursor: "pointer" }}>{busy ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}
