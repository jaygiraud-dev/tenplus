import { useEffect, useMemo, useState } from "react";
import { changeGanttDoc } from "../../lib/ganttPatch";
import { addCampaignSteps, stepsIn } from "../../lib/campaignParent";
import { CAMPAIGN_DATES, CAMPAIGN_STEPS, defaultSteps, campaignTasks, alreadyPlanned } from "../../lib/campaignTemplate";
import MoreInfo from "../MoreInfo";
import { Button, Pill } from "../ui";


const WS_LABEL = { brand: "Brand & Content", events: "Events & Activation", affiliates: "Affiliates & Influence", growth: "Paid & Growth" };
const fmt = (ms) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export default function PlanCampaign({ C, supabase, campaigns = [], initial, onClose }) {
  const [campaign, setCampaign] = useState(initial || campaigns[0]?.value || "");
  const opt = campaigns.find((c) => c.value === campaign);
  const [launch, setLaunch] = useState("");
  const [close, setClose] = useState("");
  const [off, setOff] = useState(() => new Set());
  const [ganttTasks, setGanttTasks] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [err, setErr] = useState(null);

  useEffect(() => {
    const d = CAMPAIGN_DATES[campaign];
    setLaunch(d?.launch || ""); setClose(d?.close || ""); setDone(null); setErr(null);
    const keep = new Set(defaultSteps(campaign));
    setOff(new Set(CAMPAIGN_STEPS.filter((x) => !keep.has(x.key)).map((x) => x.key)));
  }, [campaign]);

  const loadGantt = () => supabase.from("tenplus").select("tasks").eq("id", 2).maybeSingle().then(({ data }) => {
    const doc = data?.tasks ? (typeof data.tasks === "string" ? JSON.parse(data.tasks) : data.tasks) : null;
    setGanttTasks(Array.isArray(doc) ? doc : doc?.tasks || []);
  });
  useEffect(() => { loadGantt(); /* eslint-disable-next-line */ }, []);

  useEffect(() => {
    const h = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  const rows = useMemo(() => campaignTasks({ campaign, label: opt?.label, launch, close: close || launch, steps: CAMPAIGN_STEPS.map((x) => x.key) }), [campaign, opt, launch, close]);
  const have = useMemo(() => {
    const old = alreadyPlanned(ganttTasks, rows);
    const keys = stepsIn(ganttTasks, campaign);
    rows.forEach((r) => { if (old.has(r.row.id)) keys.add(r.step.key); });
    return keys;
  }, [ganttTasks, rows, campaign]);
  const toAdd = rows.filter((r) => !have.has(r.step.key) && !off.has(r.step.key));

  async function add() {
    setBusy(true); setErr(null);
    try {
      await changeGanttDoc(supabase, (raw) => {
        const doc = typeof raw === "string" ? JSON.parse(raw) : raw;
        const list = Array.isArray(doc) ? doc : doc?.tasks || [];
        const res = addCampaignSteps(list, { campaign, label: opt?.label, launch, close: close || launch, steps: toAdd.map((r) => r.step.key), owner: "dylan" });
        if (!res.added.length && !res.created) return null;
        return JSON.stringify(Array.isArray(doc) ? res.tasks : { ...doc, tasks: res.tasks });
      });
      setDone(toAdd.length);
      await loadGantt();
    } catch (e) { setErr(e.message || String(e)); }
    setBusy(false);
  }

  const field = { background: C.inset, border: `1px solid ${C.border}`, borderRadius: 10, padding: "8px 12px", color: C.text, fontSize: 14, fontFamily: "inherit", minHeight: 38, boxSizing: "border-box" };
  const label = { fontSize: 12.5, color: C.text2, fontWeight: 700, marginBottom: 4 };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", backdropFilter: "blur(2px)", zIndex: 60, display: "flex", justifyContent: "center", alignItems: "flex-start", padding: "24px 16px", overflowY: "auto" }}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Plan a campaign"
        style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 20, boxShadow: C.shadowLoud, width: "100%", maxWidth: 720, padding: 24 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
          <div style={{ fontSize: 22, fontWeight: 800, color: C.text, flex: 1 }}>
            Plan a campaign
            <MoreInfo inline style={{ marginLeft: 8 }}>Each step is dated back from the launch date by its lead time. The campaign is one task on the Gantt, owned by Dylan; the ticked steps go inside it as subtasks, each dated by when it's due. A step whose lead time has already passed is due no earlier than today. Adding a step that's already in the campaign adds nothing.</MoreInfo>
          </div>
          <button onClick={onClose} aria-label="Close" style={{ background: C.inset, border: `1px solid ${C.border}`, color: C.text2, cursor: "pointer", fontSize: 16, width: 36, height: 36, borderRadius: 10 }}>✕</button>
        </div>

        {campaigns.length === 0 ? (
          <div style={{ fontSize: 14, color: C.text2 }}>No campaigns yet — add one in a piece's Campaign field first.</div>
        ) : (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: 10, marginBottom: 16 }}>
              <div><div style={label}>Campaign</div>
                <select value={campaign} onChange={(e) => setCampaign(e.target.value)} style={{ ...field, width: "100%" }} aria-label="Campaign">
                  {campaigns.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </div>
              <div><div style={label}>Launch</div>
                <input type="date" value={launch} onChange={(e) => setLaunch(e.target.value)} style={{ ...field, width: "100%" }} aria-label="Launch date" />
              </div>
              <div><div style={label}>Last day</div>
                <input type="date" value={close} min={launch || undefined} onChange={(e) => setClose(e.target.value)} style={{ ...field, width: "100%" }} aria-label="Last day" />
              </div>
            </div>

            {!launch ? (
              <div style={{ fontSize: 14, color: C.text2, marginBottom: 16 }}>Pick a launch date to see the task list.</div>
            ) : (
              <div style={{ border: `1px solid ${C.border}`, borderRadius: 14, background: C.inset, marginBottom: 16 }}>
                {rows.map(({ step, row }, i) => {
                  const on = have.has(step.key);
                  return (
                    <label key={step.key} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderTop: i ? `1px solid ${C.border}` : "none", cursor: on ? "default" : "pointer" }}>
                      <input type="checkbox" disabled={on} checked={on || !off.has(step.key)}
                        onChange={() => setOff((s) => { const n = new Set(s); n.has(step.key) ? n.delete(step.key) : n.add(step.key); return n; })} />
                      <span style={{ flex: 1, fontSize: 15, color: C.text }}>{step.name}
                        <span style={{ fontSize: 12.5, color: C.text2, marginLeft: 8 }}>{WS_LABEL[step.ws] || step.ws}</span>
                      </span>
                      <span style={{ fontSize: 13.5, color: C.text2, fontVariantNumeric: "tabular-nums" }}>{row.start === row.end ? fmt(row.end) : `${fmt(row.start)} → ${fmt(row.end)}`}</span>
                      {on && <Pill C={C} tone="teal">In the campaign</Pill>}
                    </label>
                  );
                })}
              </div>
            )}

            {err && <div style={{ fontSize: 14, color: C.rose, marginBottom: 10 }}>{err}</div>}
            {done != null && <div style={{ fontSize: 14, color: C.tealText, marginBottom: 10 }}>Added {done} step{done === 1 ? "" : "s"} to the campaign's task on the Gantt.</div>}

            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <Button C={C} kind="primary" disabled={busy || !launch || toAdd.length === 0 || ganttTasks == null} onClick={add}
                style={{ opacity: busy || !launch || toAdd.length === 0 ? 0.5 : 1 }}>
                {busy ? "Adding…" : toAdd.length ? `Add ${toAdd.length} step${toAdd.length === 1 ? "" : "s"} to the campaign` : "Nothing to add"}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
