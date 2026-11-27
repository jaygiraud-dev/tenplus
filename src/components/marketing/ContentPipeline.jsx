import { useEffect, useMemo, useRef, useState } from "react";
import { Pill } from "../ui";
import MoreInfo from "../MoreInfo";
import { pipelineJobs, pipelineSummary } from "../../lib/contentPipeline";
import { FOLDER_SETTING, pageAll } from "../../lib/footage";

const DISMISSED = "content_pipeline_dismissed";
const parse = (v) => { if (typeof v !== "string") return v; try { return JSON.parse(v); } catch { return null; } };

export default function ContentPipeline({ C, supabase, cards, onOpenLibrary }) {
  const [data, setData] = useState(null);
  const [dismissed, setDismissed] = useState({});
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  useEffect(() => {
    let off = false;
    (async () => {
      const safe = async (p) => { try { return await p; } catch { return { data: null }; } };
      const [f, s, r, d, q] = await Promise.all([
        safe(pageAll((a, b) => supabase.from("content_footage").select("clip_id,tags,detail,created_at").order("clip_id").range(a, b))),
        safe(supabase.from("settings").select("key,value").in("key", [FOLDER_SETTING, DISMISSED])),
        safe(supabase.from("content_results").select("pulled_at").order("pulled_at", { ascending: false }).limit(1)),
        safe(supabase.from("social_daily").select("day").order("day", { ascending: false }).limit(1)),
        safe(supabase.from("content_jobs").select("id,card_id,kind,status,runs,created_at").in("status", ["queued", "running"]).limit(500)),
      ]);
      if (off) return;
      const byKey = Object.fromEntries((s.data || []).map((x) => [x.key, parse(x.value)]));
      setDismissed(byKey[DISMISSED] && typeof byKey[DISMISSED] === "object" ? byKey[DISMISSED] : {});
      setData({ footage: f.data || [], folder: byKey[FOLDER_SETTING] || null, resultsAt: r.data?.[0]?.pulled_at || null, socialDay: d.data?.[0]?.day || null, engineJobs: q.error || !Array.isArray(q.data) ? null : q.data });
    })();
    return () => { off = true; };
  }, [supabase]);

  const jobs = useMemo(() => (data ? pipelineJobs({ cards, ...data }) : []), [data, cards]);
  const sum = useMemo(() => pipelineSummary(jobs, dismissed), [jobs, dismissed]);
  if (!data) return null;

  const dismiss = async (fact) => {
    const next = { ...dismissed, [fact]: new Date().toISOString() };
    setDismissed(next);
    try { await supabase.from("settings").upsert({ key: DISMISSED, value: JSON.stringify(next), updated_at: new Date().toISOString() }, { onConflict: "key" }); } catch {  }
  };
  const n = sum.problems.length;
  return (
    <section ref={box} aria-label="Behind the scenes" style={{ position: "relative" }}>
      <button onClick={() => setOpen(!open)} aria-expanded={open} title="Jobs the OS runs on its own for content"
        style={{ font: "inherit", display: "inline-flex", gap: 8, alignItems: "center", height: 32, padding: "0 12px", borderRadius: 999, cursor: "pointer",
          border: `1px solid ${n ? C.amber : C.border}`, background: "transparent", color: C.text, fontSize: 13, fontWeight: 700 }}>
        <span>Behind the scenes</span>
        <span style={{ color: n ? C.amber : C.tealText || C.teal }}>{n ? `${n} stopped` : "all running"}</span>
        <span aria-hidden="true" style={{ color: C.text2 }}>{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div role="dialog" aria-label="Behind the scenes jobs" style={{ position: "absolute", top: 38, left: 0, zIndex: 40, width: "min(520px, calc(100vw - 32px))", maxHeight: "60vh", overflowY: "auto",
          background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, boxShadow: C.shadow, padding: "12px 14px", display: "grid", gap: 6 }}>
          <div style={{ fontSize: 14, color: C.text2 }}>Jobs the OS runs on its own for content: B-roll coming in from Drive, Gemini checking each cut, pulling post numbers. A ! means one has stopped; {sum.ok} of {sum.total} are on track.</div>
          {jobs.map((j) => {
            const hidden = j.state !== "ok" && dismissed[j.fact];
            if (hidden) return null;
            const tone = j.state === "ok" ? C.tealText || C.teal : j.state === "off" ? C.text2 : C.amber;
            return (
              <div key={j.key} style={{ display: "flex", gap: 10, alignItems: "baseline", padding: "6px 0", borderTop: `1px solid ${C.border}`, fontSize: 14 }}>
                <span aria-hidden="true" style={{ color: tone, fontWeight: 800, width: 14 }}>{j.state === "ok" ? "✓" : j.state === "off" ? "–" : "!"}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ color: C.text, fontWeight: 700 }}>{j.label}</div>
                  <div style={{ color: j.state === "ok" ? C.text2 : C.text }}>{j.detail}{j.state !== "ok" && <span style={{ color: C.text2 }}> · Fix: {j.fix}</span>}</div>
                </div>
                {j.fix === "Library" && j.state !== "ok" && onOpenLibrary && <button onClick={onOpenLibrary} style={{ font: "inherit", fontSize: 13, fontWeight: 700, background: C.inset, color: C.text, border: `1px solid ${C.border}`, borderRadius: 8, padding: "4px 10px", cursor: "pointer" }}>Library ›</button>}
                {j.state !== "ok" && <button onClick={() => dismiss(j.fact)} aria-label={`Hide: ${j.label}`} style={{ font: "inherit", fontSize: 14, background: "none", border: "none", color: C.text2, cursor: "pointer", padding: "2px 6px" }}>✕</button>}
              </div>
            );
          })}
          <MoreInfo style={{ fontSize: 13, color: C.text2 }}>Each job is read from what it leaves in the OS: clips in the library, cuts and Gemini checks on the cards, YouTube slots, pulled results. A ✕ hides a row until its fact changes. Facebook bookings aren't written to the cards, so they can't be checked here yet.</MoreInfo>
        </div>
      )}
    </section>
  );
}
