import { useEffect, useState } from "react";
import { Pill } from "../ui";
import { JOBS, jobsOf, isOpen } from "../../lib/contentEngine";
import { loadJobs, startJob, retryJob, cancelJob } from "../../lib/contentJobsData";
import { FS, Button } from "./cardSizes";

export function useCardJobs(supabase, cardId) {
  const [jobs, setJobs] = useState([]);
  useEffect(() => {
    if (!supabase || !cardId) return undefined;
    let off = false;
    const load = () => loadJobs(supabase).then((js) => { if (!off) setJobs(jobsOf(cardId, js)); });
    load();
    const ch = supabase.channel("ccjobs_" + cardId)
      .on("postgres_changes", { event: "*", schema: "public", table: "content_jobs", filter: `card_id=eq.${cardId}` }, load)
      .subscribe();
    return () => { off = true; supabase.removeChannel(ch); };
  }, [supabase, cardId]);
  return [jobs, setJobs];
}

export default function EngineJob({ C, supabase, card, kind, label, jobs, setJobs, versionId = null, phone }) {
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const mine = (jobs || []).filter((j) => j.kind === kind && (!versionId || !j.version_id || j.version_id === versionId));
  const j = mine[0] || null;
  const tap = phone ? { minHeight: 44 } : null;
  const start = async () => {
    setBusy(true); setErr("");
    const res = await startJob(supabase, card, kind, { versionId });
    setBusy(false);
    if (res.error) { setErr(res.error); return; }
    setJobs((js) => [res.job, ...js]);
  };
  if (j && isOpen(j)) {
    return (
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <Pill C={C} tone={j.status === "running" ? "violet" : "amber"}>{j.status === "running" ? `${JOBS[kind].label}: running…` : j.runs === "worker" ? (j.result?.session_url ? `${JOBS[kind].label}: starting…` : j.note || `${JOBS[kind].label}: waiting for the worker`) : `${JOBS[kind].label}: starting…`}</Pill>
        {j.result?.session_url && <a href={j.result.session_url} target="_blank" rel="noreferrer" style={{ fontSize: FS.body, fontWeight: 700, color: C.text }}>Watch the session ↗</a>}
        {j.status === "queued" && !j.result?.session_url && <Button C={C} style={tap} onClick={() => retryJob(j)}>Nudge it</Button>}
        {j.status === "queued" && <Button C={C} style={tap} onClick={async () => { const r = await cancelJob(supabase, j); if (r.error) setErr(r.error); }}>Cancel</Button>}
        {err && <span style={{ fontSize: FS.meta, color: C.rose }}>{err}</span>}
      </div>
    );
  }
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <Button C={C} kind="primary" disabled={busy} style={tap} onClick={start}>{j?.status === "failed" ? "Try again" : label}</Button>
      {j?.status === "failed" && <span style={{ fontSize: FS.meta, color: C.rose }}>Last try failed: {j.note || "no reason given"}</span>}
      {err && <span style={{ fontSize: FS.meta, color: C.rose }}>{err}</span>}
    </div>
  );
}
