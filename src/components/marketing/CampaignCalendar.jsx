import { useEffect, useMemo, useState } from "react";
import { PageHeader, Card, Pill, Button, Skeleton } from "../ui.jsx";
import MoreInfo from "../MoreInfo.jsx";
import { CALLS, STATUSES, MONTH_NAMES, whenText, visibleMoments, yearStrip, byMonth, sortMoments,
  planDataOf, planActions, planPreviewText, applyPlanToDoc, tasksOfDoc, postRows, answerPatch, vancouverToday } from "../../lib/campaignCalendar.js";
import { changeGanttDoc } from "../../lib/ganttPatch.js";

const SKIP_KEY = "tenplus_calendar_skipped";
const readSkip = () => { try { return localStorage.getItem(SKIP_KEY) === "1"; } catch { return false; } };
const saveSkip = (v) => { try { localStorage.setItem(SKIP_KEY, v ? "1" : "0"); } catch {  } };
const short = (iso) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");

function CallPill({ C, call }) {
  const c = CALLS[call] || CALLS.light;
  return <Pill C={C} tone={c.tone === "neutral" ? null : c.tone}>{c.label}</Pill>;
}
function StatusPill({ C, status }) {
  const s = STATUSES[status] || STATUSES.not_started;
  return <Pill C={C} tone={s.tone === "neutral" ? null : s.tone} strong={status === "waiting"}>{s.label}</Pill>;
}

function YearStrip({ C, rows, year, onPick }) {
  const marks = useMemo(() => yearStrip(rows, year), [rows, year]);
  const now = new Date(), y0 = Date.UTC(year, 0, 1), y1 = Date.UTC(year + 1, 0, 1);
  const t = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const today = t >= y0 && t < y1 ? (t - y0) / (y1 - y0) : null;
  const bars = marks.filter((m) => m.call === "big"), dots = marks.filter((m) => m.call !== "big");
  const col = (call) => (call === "big" ? C.roseFill : call === "light" ? C.teal : C.faint);
  return (
    <div style={{ padding: "6px 20px 18px" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(12, 1fr)", fontSize: 12, color: C.faint, marginBottom: 6 }}>
        {MONTH_NAMES.map((m) => <span key={m}>{m}</span>)}
      </div>
      <div style={{ position: "relative", height: 58, background: C.inset, borderRadius: 10 }}>
        {Array.from({ length: 11 }, (_, i) => <span key={i} aria-hidden="true" style={{ position: "absolute", top: 0, bottom: 0, left: `${((i + 1) / 12) * 100}%`, width: 1, background: C.border }} />)}
        {bars.map((b) => (
          <button key={b.id} title={b.name} onClick={() => onPick(b.id)} data-bar={b.id}
            style={{ position: "absolute", top: 8, height: 20, left: `${b.left * 100}%`, width: `${b.width * 100}%`, minWidth: 8, background: col("big"), border: "none", borderRadius: 6, cursor: "pointer", padding: 0 }} />
        ))}
        {dots.map((d) => (
          <button key={d.id} title={d.name} onClick={() => onPick(d.id)} data-dot={d.id}
            style={{ position: "absolute", top: 36, left: `calc(${d.left * 100}% - 5px)`, width: 10, height: 10, borderRadius: "50%", background: col(d.call), border: "none", cursor: "pointer", padding: 0 }} />
        ))}
        {today != null && <span title="Today" aria-hidden="true" style={{ position: "absolute", top: -3, bottom: -3, left: `${today * 100}%`, width: 2, background: C.text, borderRadius: 1 }} />}
      </div>
      <div style={{ display: "flex", gap: 16, marginTop: 8, fontSize: 12.5, color: C.faint, flexWrap: "wrap" }}>
        <span><span style={{ display: "inline-block", width: 14, height: 8, borderRadius: 3, background: C.roseFill, marginRight: 6 }} />Big push</span>
        <span><span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: C.teal, marginRight: 6 }} />Light touch</span>
      </div>
    </div>
  );
}

const PEOPLE = { "dylan@gherbal.com": "dylan", "hendra@gherbal.com": "hendra" };
const POST_STATUS = { queued: "Waiting for its Friday", released: "On your Ideas board", dropped: "Dropped" };

function Detail({ C, supabase, m, inside, posts, viewer, flash }) {
  const hist = Array.isArray(m.status_history) ? m.status_history : [];
  const pd = planDataOf(m);
  const hasPlanData = pd.tasks.length + pd.close.length + pd.posts.length + pd.remove_notes.length > 0;
  const [tasks, setTasks] = useState(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState(null);
  const [note, setNote] = useState("");
  const waiting = m.call === "big" && m.status === "waiting";
  useEffect(() => {
    if (!hasPlanData || m.applied_at) return;
    let alive = true;
    supabase.from("tenplus").select("tasks").eq("id", 2).maybeSingle().then(({ data }) => { if (alive) setTasks(tasksOfDoc(data?.tasks)); });
    return () => { alive = false; };
  }, [supabase, hasPlanData, m.applied_at, m.updated_at]);
  const actions = tasks && hasPlanData ? planActions(tasks, m, { today: vancouverToday() }) : null;
  const isDylan = viewer === "dylan";

  const save = async (patch) => {
    const { data, error } = await supabase.from("campaign_moments").update({ ...patch, updated_by: viewer || "the OS" }).eq("id", m.id).eq("updated_at", m.updated_at).select("id");
    if (error) throw error;
    if (!data?.length) throw new Error("The plan changed while you were reading it. Open it again.");
  };
  const yes = async () => {
    setBusy(true);
    try {
      let parentId = null;
      if (hasPlanData) {
        await changeGanttDoc(supabase, (raw) => { const r = applyPlanToDoc(raw, m, { today: vancouverToday(), by: viewer }); parentId = r.result?.parentId || parentId; return r.raw; });
        const rows = postRows(m);
        if (rows.length) { const { error } = await supabase.from("campaign_posts").upsert(rows, { onConflict: "moment_id,week_of,title", ignoreDuplicates: true }); if (error) throw error; }
      }
      await save({ ...answerPatch("yes", { by: viewer }), ...(parentId ? { gantt_task_id: parentId } : {}) });
      flash("Approved. " + (hasPlanData ? "The project is updated and the posts are queued." : "Nothing on the Gantt to change."));
    } catch (e) { flash("Not saved: " + e.message, true); }
    setBusy(false);
  };
  const change = async () => {
    if (!note.trim()) return;
    setBusy(true);
    try { await save(answerPatch("change", { by: viewer, note: note.trim() })); setMode(null); setNote(""); flash("Sent back to Claude with your note. The planner rewrites it on its next Friday run."); }
    catch (e) { flash("Not saved: " + e.message, true); }
    setBusy(false);
  };
  const skip = async () => {
    if (!window.confirm(`Skip ${m.name} this year? Nothing is added to the Gantt or the posts.`)) return;
    setBusy(true);
    try { await save(answerPatch("skip", { by: viewer })); flash("Skipped this year."); }
    catch (e) { flash("Not saved: " + e.message, true); }
    setBusy(false);
  };

  return (
    <div style={{ padding: "4px 20px 16px 20px", background: C.inset, borderTop: "1px solid " + C.border, fontSize: 14, color: C.text, display: "flex", flexDirection: "column", gap: 10 }}>
      {m.why && <div><b>Why: </b>{m.why}</div>}
      {m.date_note && <div style={{ color: C.text2 }}>{m.date_note}</div>}
      {inside.length > 0 && <div><b>Inside it: </b>{inside.map((x) => `${x.name} (${whenText(x)})`).join(" · ")}</div>}
      {m.call === "big" && (
        <div>
          <b>The plan: </b>
          {m.plan_text ? <div data-plan-text style={{ whiteSpace: "pre-wrap", marginTop: 6, maxHeight: 420, overflow: "auto", background: C.card, border: "1px solid " + C.border, borderRadius: 10, padding: 12 }}>{m.plan_text}</div>
            : m.plan_doc ? <span>in the TenPlus project doc <code>{m.plan_doc}</code></span>
            : <span style={{ color: C.text2 }}>Not written yet. The planner starts it 8 weeks before.</span>}
          {m.plan_text && m.plan_doc && <div style={{ fontSize: 12.5, color: C.text2, marginTop: 4 }}>Full plan in the TenPlus project doc <code>{m.plan_doc}</code></div>}
        </div>
      )}
      {m.answer === "change" && m.answer_note && m.status === "researching" && <div style={{ color: C.amber }}><b>You asked for: </b>{m.answer_note}</div>}
      {hasPlanData && !m.applied_at && (
        <div data-yes-does>
          <b>What Yes does</b>
          <div style={{ marginTop: 6, background: C.card, border: "1px solid " + C.border, borderRadius: 10, padding: 12, whiteSpace: "pre-wrap", fontSize: 13.5 }}>
            {actions ? planPreviewText(actions).join("\n") : "Reading the Gantt…"}
          </div>
        </div>
      )}
      {waiting && (
        <div data-answer style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {isDylan ? (
            <>
              <Button C={C} kind="primary" disabled={busy || (hasPlanData && !actions)} onClick={yes}>Yes</Button>
              <Button C={C} kind="quiet" disabled={busy} onClick={() => setMode(mode === "change" ? null : "change")}>Change</Button>
              <Button C={C} kind="quiet" disabled={busy} onClick={skip}>Skip this year</Button>
            </>
          ) : <span style={{ color: C.text2 }}>Waiting for Dylan's yes.</span>}
        </div>
      )}
      {waiting && mode === "change" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="What should change?" style={{ font: "inherit", fontSize: 15, padding: 10, borderRadius: 10, border: "1px solid " + C.border, background: C.card, color: C.text }} />
          <div><Button C={C} kind="primary" disabled={busy || !note.trim()} onClick={change}>Send to Claude</Button></div>
        </div>
      )}
      {m.applied_at && <div style={{ fontSize: 13, color: C.text2 }}>Yes on {short(m.applied_at)}{m.applied_by ? ` by ${m.applied_by === "dylan" ? "Dylan" : m.applied_by === "hendra" ? "Hendra" : m.applied_by}` : ""}{m.gantt_task_id ? " · its Gantt project is updated" : ""}.</div>}
      {posts.length > 0 && (
        <div data-posts>
          <b>Posts in this plan</b>
          {posts.map((p) => (
            <div key={p.id} style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: 13.5, padding: "4px 0" }}>
              <span style={{ width: 110, color: C.text2 }}>Week of {short(p.week_of + "T12:00:00")}</span>
              <span style={{ flex: "1 1 220px" }}>{p.title}{p.account ? ` · ${p.account}` : ""}</span>
              <span style={{ color: p.status === "released" ? C.tealText : C.text2 }}>{POST_STATUS[p.status] || p.status}</span>
            </div>
          ))}
        </div>
      )}
      {m.result && <div><b>Result: </b><span style={{ whiteSpace: "pre-wrap" }}>{m.result}</span></div>}
      {m.call === "big" && hist.length > 0 && (
        <div style={{ fontSize: 12.5, color: C.text2 }}>
          {hist.map((h, i) => <div key={i}>{short(h.at)} · {STATUSES[h.to]?.label || h.to}{h.by ? ` · ${h.by}` : ""}{h.why ? ` · ${h.why}` : ""}</div>)}
        </div>
      )}
    </div>
  );
}

export default function CampaignCalendar({ C, supabase }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState(null);
  const [showSkipped, setShowSkipped] = useState(readSkip);
  const [open, setOpen] = useState(null);
  const [posts, setPosts] = useState([]);
  const [viewer, setViewer] = useState(null);
  const [toast, setToast] = useState(null);
  const flash = (text, bad = false) => { setToast({ text, bad }); setTimeout(() => setToast(null), 6000); };
  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(({ data }) => { if (alive) setViewer(PEOPLE[String(data?.session?.user?.email || "").toLowerCase()] || null); }).catch(() => {});
    const loadPosts = () => supabase.from("campaign_posts").select("*").order("week_of").then(({ data }) => { if (alive) setPosts(data || []); }, () => {});
    loadPosts();
    const ch = supabase.channel("campaign_posts").on("postgres_changes", { event: "*", schema: "public", table: "campaign_posts" }, loadPosts).subscribe();
    return () => { alive = false; supabase.removeChannel(ch); };
  }, [supabase]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const { data, error } = await supabase.from("campaign_moments").select("*").order("starts", { ascending: true, nullsFirst: false }).order("id");
      if (!alive) return;
      if (error) setErr(/does not exist|schema cache/i.test(error.message) ? "The calendar table isn't in the database yet." : error.message);
      else { setErr(null); setRows(data || []); }
    };
    load();
    const ch = supabase.channel("campaign_moments").on("postgres_changes", { event: "*", schema: "public", table: "campaign_moments" }, load).subscribe();
    return () => { alive = false; supabase.removeChannel(ch); };
  }, [supabase]);

  const years = useMemo(() => [...new Set((rows || []).map((r) => r.year))].sort(), [rows]);
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(null);
  const shownYear = year ?? (years.find((y) => y >= thisYear) || years.at(-1) || thisYear + 1);
  const inYear = useMemo(() => (rows || []).filter((r) => r.year === shownYear), [rows, shownYear]);
  const list = useMemo(() => visibleMoments(inYear, { showSkipped }), [inYear, showSkipped]);
  const months = useMemo(() => byMonth(list), [list]);
  const skipped = inYear.filter((r) => r.call === "skip").length;
  const big = sortMoments(inYear.filter((r) => r.call === "big"));
  const waiting = big.filter((r) => r.status === "waiting");
  const pick = (id) => { setOpen(id); setTimeout(() => document.querySelector(`[data-moment="${id}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 0); };

  return (
    <div style={{ margin: "0 auto", padding: "8px 20px 60px" }}>
      <PageHeader C={C} eyebrow="Launch plan" title={`Campaign calendar ${shownYear}`}
        info={<MoreInfo inline style={{ fontSize: 13, fontFamily: "inherit", fontWeight: 400 }}>The US moments for the year and what we do for each. Big push = a full plan, brought to you for a yes, about one every two months. Light = one post or one email line, no project. Skip = nothing, with the reason. The scheduled task "TenPlus campaign planner" checks this every Friday, 10 weeks ahead, and writes a big push's plan 8 weeks before. Content chats plan from it too.</MoreInfo>}
        right={years.length > 1 ? (
          <span style={{ display: "flex", gap: 6 }}>{years.map((y) => <Button key={y} C={C} kind={y === shownYear ? "primary" : "quiet"} onClick={() => setYear(y)}>{y}</Button>)}</span>
        ) : null} />

      {err && <Card C={C}><div style={{ color: C.rose, fontSize: 14 }}>Couldn't read the calendar — {err}</div></Card>}
      {!rows && !err && <Card C={C}><Skeleton C={C} rows={4} /></Card>}

      {toast && <div role="status" style={{ position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)", zIndex: 50, background: C.text, color: C.bg, padding: "12px 18px", borderRadius: 12, fontSize: 14, boxShadow: C.shadow, border: toast.bad ? "2px solid " + C.rose : "none" }}>{toast.text}</div>}
      {rows && (
        <>
          {waiting.length > 0 && (
            <Card C={C} tone="rose" title="Waiting for your yes">
              <div style={{ padding: "0 20px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
                {waiting.map((w) => <button key={w.id} onClick={() => pick(w.id)} style={{ background: "none", border: "none", padding: 0, textAlign: "left", font: "inherit", fontSize: 15, fontWeight: 700, color: C.text, cursor: "pointer" }}>{w.name} · {whenText(w)} ›</button>)}
              </div>
            </Card>
          )}
          {waiting.length > 0 && <div style={{ height: 20 }} />}

          <Card C={C} flush title="The year" right={<span style={{ fontSize: 12.5, color: C.faint }}>{big.length} big pushes</span>}>
            <YearStrip C={C} rows={list} year={shownYear} onPick={pick} />
          </Card>

          <div style={{ height: 20 }} />
          <Card C={C} flush title="Every moment"
            right={skipped > 0 ? (
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, color: C.text2, cursor: "pointer" }}>
                <input type="checkbox" checked={showSkipped} onChange={(e) => { setShowSkipped(e.target.checked); saveSkip(e.target.checked); }} />
                Show skipped ({skipped})
              </label>
            ) : null}>
            {months.length === 0 && <div style={{ padding: "4px 20px 18px", fontSize: 14, color: C.text2 }}>Nothing on the calendar for {shownYear}.</div>}
            {months.map((g) => (
              <div key={g.key}>
                <div style={{ padding: "10px 20px 6px", fontSize: 12.5, fontWeight: 800, color: C.faint, textTransform: "uppercase", letterSpacing: "0.04em", borderTop: "1px solid " + C.border }}>{g.label}</div>
                {g.rows.map((m) => {
                  const isOpen = open === m.id;
                  const inside = inYear.filter((x) => x.inside_of === m.id);
                  return (
                    <div key={m.id} data-moment={m.id}>
                      <button onClick={() => setOpen(isOpen ? null : m.id)} aria-expanded={isOpen}
                        style={{ display: "flex", width: "100%", alignItems: "center", gap: 12, flexWrap: "wrap", padding: "11px 20px", paddingLeft: m.call === "inside" ? 40 : 20, border: "none", background: isOpen ? C.inset : "none", textAlign: "left", font: "inherit", cursor: "pointer", opacity: m.call === "skip" ? 0.65 : 1 }}>
                        <span style={{ width: 120, fontSize: 13.5, color: C.text2, fontVariantNumeric: "tabular-nums" }}>{whenText(m)}</span>
                        <span style={{ flex: "1 1 240px", minWidth: 0, fontSize: 15, fontWeight: m.call === "big" ? 800 : 600, color: C.text }}>{m.name}</span>
                        <CallPill C={C} call={m.call} />
                        {m.call === "big" && <StatusPill C={C} status={m.status} />}
                      </button>
                      {isOpen && <Detail C={C} supabase={supabase} m={m} inside={inside} posts={posts.filter((p) => p.moment_id === m.id)} viewer={viewer} flash={flash} />}
                    </div>
                  );
                })}
              </div>
            ))}
          </Card>
        </>
      )}
    </div>
  );
}
