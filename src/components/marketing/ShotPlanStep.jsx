import { useEffect, useState } from "react";
import { Pill } from "../ui";
import { saveShots, takeShotProposal, dropShotProposal, approveBuild } from "../../lib/contentData";
import { startJob } from "../../lib/contentJobsData";
import { jobsOf, isOpen } from "../../lib/contentEngine";
import TakesPicker from "./TakesPicker";
import { FS, R, btnH, Button } from "./cardSizes";

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const day = (iso) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");

export default function ShotPlanStep({ C, card, phone, supabase, decide, busy, jobs, setJobs, part = "all", btsNeeded = false }) {
  const plan = isObj(card.plan) ? card.plan : {};
  const built = isObj(plan.build) && plan.build.at;
  const shots = Array.isArray(plan.shots) ? plan.shots.filter(isObj) : [];
  const prop = isObj(plan.shot_proposal) ? plan.shot_proposal : null;
  const [rows, setRows] = useState(shots);
  const [dirty, setDirty] = useState(false);
  const [ask, setAsk] = useState("");
  const [err, setErr] = useState("");
  const [picking, setPicking] = useState(false);
  useEffect(() => { if (!dirty) setRows(shots); }, [JSON.stringify(shots)]);   // eslint-disable-line react-hooks/exhaustive-deps
  const tap = phone ? { minHeight: 44 } : null;
  const field = { font: "inherit", fontSize: FS.body, color: C.text, background: C.inset, border: `1px solid ${C.border}`, borderRadius: R.control, padding: "6px 8px", width: "100%", boxSizing: "border-box" };

  const mine = jobsOf(card.id, jobs);
  const planJob = mine.find((j) => j.kind === "shot_plan");
  const editJob = mine.find((j) => j.kind === "edit");
  const planBusy = planJob && isOpen(planJob);

  const save = async (next) => {
    setDirty(false);
    await decide("Shot plan saved", () => saveShots(supabase, card.id, next, card));
  };
  const set = (i, k, v) => { setDirty(true); setRows((r) => r.map((s, j) => (j === i ? { ...s, [k]: v } : s))); };
  const blur = () => { if (dirty) save(rows); };
  const remove = (i) => { const next = rows.filter((_, j) => j !== i); setRows(next); save(next); };
  const add = () => { setDirty(true); setRows((r) => [...r, { clip: "", text: "", audio: "" }]); };

  const send = async () => {
    setErr("");
    if (dirty) await save(rows);
    const res = await startJob(supabase, card, "shot_plan", { note: ask.trim() || null });
    if (res.error) { setErr(res.error); return; }
    setJobs((js) => [res.job, ...js]); setAsk("");
  };
  const useVersion = () => {
    if (!window.confirm("Replace your shot plan with Claude's version? Yours is kept, and Undo puts it back.")) return;
    decide("Claude's version is the shot plan", () => takeShotProposal(supabase, card.id, card));
  };

  const picker = picking && <TakesPicker C={C} supabase={supabase} phone={phone} card={card} onClose={() => setPicking(false)} onApprove={async (takes, note) => {
    setPicking(false);
    if (dirty) await save(rows);
    const ok = await decide("Approved to build", () => approveBuild(supabase, card.id, { takes, note }, card));
    if (!ok) return;
    const res = await startJob(supabase, card, "edit", { note: note || null });
    if (res.error) setErr(res.error); else setJobs((js) => [res.job, ...js]);
  }} />;
  const approveBtn = (
    <div style={{ display: "grid", gap: 6 }}>
      <div><Button C={C} kind="primary" data-testid="approve-build" disabled={busy || !rows.length || !!btsNeeded} style={tap} onClick={() => setPicking(true)}>Approve &amp; build</Button></div>
      {btsNeeded && <span data-testid="bts-first" style={{ fontSize: FS.meta, color: C.text2 }}>Answer BTS photos (step 1) first.</span>}
    </div>
  );

  const donePart = built ? (
    <div style={{ display: "grid", gap: 6 }}>
      <b style={{ fontSize: FS.body, color: C.tealText }}>✓ Approved to build {day(plan.build.at)} · {plan.build.takes?.length || 0} take{plan.build.takes?.length === 1 ? "" : "s"}</b>
      {editJob && <EditState C={C} job={editJob} />}
    </div>
  ) : part === "done" ? (
    <div style={{ display: "grid", gap: 8 }}>
      {rows.length > 0 ? approveBtn
        : planBusy ? <b style={{ fontSize: FS.body, color: C.amber }}>Claude is writing the shot plan… Approve &amp; build shows here when it's in (about a minute).</b>
        : <div style={{ display: "grid", gap: 8 }}>
            <div style={{ fontSize: FS.body, color: C.text2, lineHeight: 1.5 }}>
              {planJob?.status === "failed" ? `The shot plan didn't come back: ${planJob.note || "no reason given"}` : "Claude needs to write the shot plan first. It takes about a minute."}
            </div>
            <div><Button C={C} kind="primary" style={tap} onClick={send}>{planJob?.status === "failed" ? "Try again" : "Ask Claude for the shot plan"}</Button></div>
          </div>}
      {prop && rows.length > 0 && (
        <div style={{ fontSize: FS.meta, color: C.text2, lineHeight: 1.5 }}>
          Claude also sent a new version of the shot plan: it's open under <b style={{ color: C.text }}>Change the shot plan</b> above (Use this version or Dismiss). You can build without it.
        </div>
      )}
      {err && <span style={{ fontSize: FS.meta, color: C.rose }}>{err}</span>}
      {picker}
    </div>
  ) : null;
  if (part === "done") return donePart;

  if (!shots.length && !rows.length) {
    return (
      <div style={{ display: "grid", gap: 10 }}>
        {planBusy ? <b style={{ fontSize: FS.body, color: C.amber }}>Claude is writing the shot plan…</b>
          : planJob?.status === "failed" ? <span style={{ fontSize: FS.body, color: C.rose }}>The shot plan didn't come back: {planJob.note || "no reason given"}</span>
          : <span style={{ fontSize: FS.body, color: C.text2 }}>{built ? "Approved to build without a shot plan." : plan.script?.final_at ? "Your script is approved. No shot plan yet." : "Claude writes the shot plan once your script is approved."}</span>}
        {plan.script?.final_at && !planBusy && !built && <div><Button C={C} kind="primary" style={tap} onClick={send}>{planJob?.status === "failed" ? "Try again" : "Ask Claude for the shot plan"}</Button></div>}
        {err && <span style={{ fontSize: FS.meta, color: C.rose }}>{err}</span>}
        {part === "all" && donePart}
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: 14 }}>
      {plan.summary && <div style={{ fontSize: FS.body, color: C.text }}>{plan.summary}</div>}
      <ol data-testid="shot-list" style={{ margin: 0, paddingLeft: 0, listStyle: "none", display: "grid", gap: 10 }}>
        {rows.map((s, i) => (
          <li key={i} style={{ background: C.inset, border: `1px solid ${C.border}`, borderRadius: 12, padding: "10px 12px", display: "grid", gap: 6 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <b style={{ fontSize: FS.meta, color: C.text2, flex: "none" }}>{i + 1}</b>
              {built ? <b style={{ fontSize: FS.body, color: C.text }}>{s.clip || `Shot ${i + 1}`}</b>
                : <input aria-label={`Shot ${i + 1} name`} value={s.clip || ""} placeholder="A-roll · face to camera" onChange={(e) => set(i, "clip", e.target.value)} onBlur={blur} style={{ ...field, fontWeight: 700 }} />}
              {!built && <button aria-label={`Remove shot ${i + 1}`} onClick={() => remove(i)} style={{ font: "inherit", background: "none", border: "none", color: C.text2, cursor: "pointer", fontSize: FS.row, minWidth: 32, minHeight: btnH(phone) }}>✕</button>}
            </div>
            {built ? <div style={{ fontSize: FS.body, color: C.text }}>{s.text}</div>
              : <textarea aria-label={`Shot ${i + 1}: what to film`} value={s.text || ""} rows={2} placeholder="What to film" onChange={(e) => set(i, "text", e.target.value)} onBlur={blur} style={{ ...field, resize: "vertical" }} />}
            {built ? (s.audio && <div style={{ fontSize: FS.meta, color: C.text2 }}>Audio: {s.audio}</div>)
              : <input aria-label={`Shot ${i + 1}: audio`} value={s.audio || ""} placeholder="Audio: her line, or no audio" onChange={(e) => set(i, "audio", e.target.value)} onBlur={blur} style={{ ...field, fontSize: FS.meta }} />}
          </li>
        ))}
      </ol>
      {!built && <div><Button C={C} style={tap} onClick={add}>+ Add a shot</Button></div>}

      {prop && !built && (
        <div id="cc-shot-proposal" data-testid="shot-proposal" style={{ border: `1px solid ${C.violet}`, borderRadius: 12, padding: "12px 14px", display: "grid", gap: 8 }}>
          <b style={{ fontSize: FS.row, color: C.text }}>Claude's version{prop.at ? ` · ${day(prop.at)}` : ""}</b>
          {prop.ask && <div style={{ fontSize: FS.meta, color: C.text2 }}>You asked: {prop.ask}</div>}
          {prop.note && <div style={{ fontSize: FS.body, color: C.text }}>{prop.note}</div>}
          <ol style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 4, fontSize: FS.body, color: C.text }}>
            {prop.shots.map((s, i) => <li key={i}><b>{s.clip || `Shot ${i + 1}`}</b> · {s.text}{s.audio ? <span style={{ color: C.text2 }}> · {s.audio}</span> : null}</li>)}
          </ol>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Button C={C} kind="primary" disabled={busy} style={tap} onClick={useVersion}>Use this version</Button>
            <Button C={C} disabled={busy} style={tap} onClick={() => decide("Claude's version dismissed", () => dropShotProposal(supabase, card.id, card))}>Dismiss</Button>
          </div>
        </div>
      )}

      {!built && (
        <div style={{ display: "grid", gap: 8 }}>
          <textarea aria-label="What should change in the shot plan" value={ask} rows={2} onChange={(e) => setAsk(e.target.value)}
            placeholder="What should change? (optional, Claude revises the plan)" style={{ ...field, resize: "vertical" }} />
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            {planBusy ? <b style={{ fontSize: FS.body, color: C.amber }}>Claude is revising the shot plan…</b>
              : <Button C={C} disabled={busy} style={tap} onClick={send}>Send to Claude</Button>}
            {part === "all" && approveBtn}
            {planJob?.status === "failed" && <span style={{ fontSize: FS.meta, color: C.rose }}>Last revision failed: {planJob.note || "no reason given"}</span>}
            {err && <span style={{ fontSize: FS.meta, color: C.rose }}>{err}</span>}
          </div>
        </div>
      )}
      {part === "all" && built && donePart}
      {part === "all" && picker}
    </div>
  );
}

export function EditState({ C, job }) {
  const url = job?.result?.session_url;
  const text = job.status === "queued" ? (url ? "The editing session is starting…" : job.note || "Waiting for the editing session to start")
    : job.status === "running" ? "Claude and Gemini are editing…"
    : job.status === "done" ? `Edit done${job.note ? ": " + job.note : ""}`
    : job.status === "failed" ? `The edit stopped: ${job.note || "no reason given"}` : "Cancelled";
  const tone = job.status === "failed" ? "rose" : job.status === "done" ? "teal" : job.status === "running" ? "violet" : "amber";
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <Pill C={C} tone={tone}>{text}</Pill>
      {url && <a href={url} target="_blank" rel="noreferrer" style={{ fontSize: FS.body, fontWeight: 700, color: C.text }}>Watch the session ↗</a>}
    </div>
  );
}
