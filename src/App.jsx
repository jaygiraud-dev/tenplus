import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import SupplyChain from "./SupplyChain";
import GrowthEngine from "./components/finance/GrowthEngine";
import Copilot from "./components/copilot/Copilot";
import DriveBrowser from "./components/drive/DriveBrowser";
import Resources from "./components/resources/Resources";
import HelpPanel from "./components/HelpPanel";
import PasswordSignIn from "./components/PasswordSignIn";
import TeamAccess from "./components/TeamAccess";
import { canOpen, canManageTeam, firstOpenTab, personFor, normEmail } from "./lib/teamAccess";
import { helpKey } from "./lib/helpContent";
import Mail from "./components/mail/Mail";
import { onOpenApp } from "./lib/appNav";
import { startMailPrefetch, stopMailPrefetch } from "./lib/mailCache";
import ComposeDock from "./components/mail/ComposeDock";
import WhatsNew from "./components/WhatsNew";
import ChangeRequests from "./components/ChangeRequests";
import UserMenu from "./components/UserMenu";
import CompanyProfile from "./components/CompanyProfile";
import UpdatePrompt from "./components/UpdatePrompt";
import MoreInfo from "./components/MoreInfo";
import { GanttIcon, JacuzziIcon, GDriveIcon } from "./components/icons";
import TopNav from "./components/TopNav";
import { DC, LC, sectionAccent, accentTokens } from "./lib/theme";
import { mergeGanttDoc, parseDoc, canon } from "./lib/merge3";
import { useAutoSave, useCommitOnClose, onFocusLeave } from "./lib/useAutoSave";
import { authFetch } from "./lib/authFetch";
import { supplyAttention, supplyRiskCount, plannedMatsDate } from "./lib/supplyDeadlines";
import FormulaGate from "./components/FormulaGate";
import RnDLab from "./components/finance/RnDLab";
import { normFormula, FORMULA_DEFAULT, migrateTask, stampTaskDone, staleLinesFor, taskLines, lineList, wouldCycle } from "./lib/formulaGate";

function BrandDocsPanel({ C, onOpenDriveTab }) {
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    try {
      const r = await authFetch("/.netlify/functions/drive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "recents", limit: 12 }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error([j.error, j.detail].filter(Boolean).join(" — ") || `HTTP ${r.status}`);
      setFiles(j.files || []);
    } catch (e) { setErr(e.message || "Could not load Drive recents"); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const icon = (mime) => {
    if ((mime || "").includes("spreadsheet"))    return "📊";
    if ((mime || "").includes("presentation"))   return "🎬";
    if ((mime || "").includes("document"))       return "📄";
    if ((mime || "").includes("pdf"))            return "📕";
    if ((mime || "").startsWith("image/"))       return "🖼️";
    if ((mime || "").startsWith("video/"))       return "🎞️";
    return "📎";
  };

  const ago = (iso) => {
    if (!iso) return "";
    const diff = (Date.now() - new Date(iso).getTime()) / 1000;
    if (diff < 60)        return "just now";
    if (diff < 3600)      return Math.floor(diff / 60) + "m ago";
    if (diff < 86400)     return Math.floor(diff / 3600) + "h ago";
    if (diff < 86400 * 7) return Math.floor(diff / 86400) + "d ago";
    return new Date(iso).toISOString().slice(0, 10);
  };

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: C.accent }}>Recent in Drive</div>
        <div style={{ display: "flex", gap: 4 }}>
          <button onClick={load} title="Refresh"
            style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13.5, padding: "0 4px" }}>↻</button>
          {onOpenDriveTab && (
            <button onClick={onOpenDriveTab}
              style={{ fontSize: 12, fontWeight: 600, background: C.accent, color: C.bg, border: "none", borderRadius: 3, padding: "2px 8px", cursor: "pointer" }}>
              Open Drive →
            </button>
          )}
        </div>
      </div>
      {err && <div style={{ fontSize: 12, color: "#D7262B", marginBottom: 8, lineHeight: 1.4 }}>{err}</div>}
      {loading
        ? <div style={{ fontSize: 13, color: C.muted }}>Loading…</div>
        : files.length === 0
          ? <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.4 }}>
              No recent Drive activity, or your Google account isn't connected with the Drive scope yet — open your avatar (top-right) → Reconnect.
            </div>
          : files.map((f) => (
              <a key={f.id} href={f.webViewLink} target="_blank" rel="noreferrer"
                title={`${f.name} · ${ago(f.modifiedTime)}${f.owners?.[0]?.displayName ? " · " + f.owners[0].displayName : ""}`}
                style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", borderRadius: 5, background: C.bg, marginBottom: 4, textDecoration: "none" }}>
                <span style={{ fontSize: 14, lineHeight: 1, flexShrink: 0 }}>{icon(f.mimeType)}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</div>
                  <div style={{ fontSize: 12, color: C.muted, marginTop: 1 }}>{ago(f.modifiedTime)}</div>
                </div>
              </a>
            ))}
    </div>
  );
}

const SEED_ROADMAP = [];

function RoadmapPanel({ roadmap, setRoadmap, C }) {
  const list = Array.isArray(roadmap) ? roadmap : [];
  const done = list.filter(r=>r.done).length;
  const toggle = (id)=> setRoadmap(p=>p.map(r=>r.id===id?{...r,done:!r.done}:r));
  const phases=[]; const byPhase={};
  list.forEach(r=>{ if(!byPhase[r.phase]){byPhase[r.phase]=[];phases.push(r.phase);} byPhase[r.phase].push(r); });
  return (
    <div>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10}}>
        <div style={{fontSize:12,fontWeight:700,color:C.accent}}>Automation Roadmap</div>
        <div style={{fontSize:12,fontWeight:600,color:C.muted}}>{done} / {list.length} done</div>
      </div>
      <div style={{height:4,background:C.bg,borderRadius:3,overflow:"hidden",marginBottom:14,border:"1px solid "+C.border}}>
        <div style={{height:"100%",width:(list.length?done/list.length*100:0)+"%",background:C.accent,transition:"width 0.3s"}}/>
      </div>
      {phases.map(ph=>(
        <div key={ph} style={{marginBottom:14}}>
          <div style={{fontSize:12,fontWeight:700,color:C.muted,marginBottom:6}}>{ph}</div>
          {byPhase[ph].map(r=>(
            <div key={r.id} onClick={()=>toggle(r.id)} style={{display:"flex",gap:8,padding:"8px 10px",borderRadius:5,background:C.bg,marginBottom:5,cursor:"pointer",border:"1px solid "+(r.done?C.accent+"55":C.border),alignItems:"flex-start"}}>
              <div style={{width:15,height:15,borderRadius:3,flexShrink:0,marginTop:1,border:"1.5px solid "+(r.done?C.accent:C.muted),background:r.done?C.accent:"transparent",display:"flex",alignItems:"center",justifyContent:"center",color:"#fff",fontSize:12,fontWeight:700}}>{r.done?"✓":""}</div>
              <div style={{flex:1,minWidth:0}}>
                <div style={{fontSize:13,fontWeight:600,color:r.done?C.muted:C.text,textDecoration:r.done?"line-through":"none"}}>{r.label}</div>
                {r.detail&&<MoreInfo style={{fontSize:12,color:C.muted,marginTop:2,lineHeight:1.5}}>{r.detail}</MoreInfo>}
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function BrandLinksPanel({ supabase, C }) {
  const [links, setLinks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [err, setErr] = useState("");

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("brand_links")
      .select("*")
      .order("created_at", { ascending: false });
    if (!error) setLinks(data || []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const normalizeUrl = (raw) => {
    const v = (raw || "").trim();
    if (!v) return "";
    if (/^[a-z]+:\/\//i.test(v) || v.startsWith("mailto:")) return v;
    return "https://" + v;
  };

  const onSave = async () => {
    setErr("");
    const t = title.trim();
    const u = normalizeUrl(url);
    if (!t || !u) { setErr("Name and URL are required"); return; }
    try {
      const { data, error } = await supabase.from("brand_links").insert({
        title: t,
        url: u,
        created_by: (typeof window !== "undefined" && localStorage.getItem("tenplus_user")) || null,
      }).select().single();
      if (error) throw error;
      setLinks((prev) => [data, ...prev]);
      setTitle(""); setUrl(""); setAdding(false);
    } catch (e) {
      setErr(e.message || "Save failed");
    }
  };

  const onRename = async (link) => {
    const next = prompt("Rename link", link.title);
    if (!next || next === link.title) return;
    setLinks((prev) => prev.map((l) => l.id === link.id ? { ...l, title: next } : l));
    await supabase.from("brand_links").update({ title: next }).eq("id", link.id);
  };

  const onEditUrl = async (link) => {
    const next = prompt("Edit URL", link.url);
    if (!next) return;
    const normalized = normalizeUrl(next);
    if (normalized === link.url) return;
    setLinks((prev) => prev.map((l) => l.id === link.id ? { ...l, url: normalized } : l));
    await supabase.from("brand_links").update({ url: normalized }).eq("id", link.id);
  };

  const onDelete = async (link) => {
    if (!confirm(`Delete "${link.title}"?`)) return;
    setLinks((prev) => prev.filter((l) => l.id !== link.id));
    await supabase.from("brand_links").delete().eq("id", link.id);
  };

  const inputStyle = { width: "100%", boxSizing: "border-box", background: C.bg, border: "1px solid " + C.borderLight, borderRadius: 4, color: C.text, fontSize: 13, padding: "5px 8px", outline: "none", fontFamily: "inherit", marginBottom: 6 };

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: C.accent }}>Links</div>
        <button onClick={() => { setAdding((v) => !v); setErr(""); }}
          style={{ fontSize: 12, fontWeight: 600, background: C.accent, color: C.bg, border: "none", borderRadius: 3, padding: "2px 8px", cursor: "pointer" }}>
          {adding ? "Cancel" : "+ Add Link"}
        </button>
      </div>
      {adding && (
        <div style={{ marginBottom: 10, padding: 8, background: C.bg, borderRadius: 5, border: "1px solid " + C.borderLight }}
          onBlur={(e) => onFocusLeave(e, () => { if (title.trim() && normalizeUrl(url)) onSave(); })}>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Name (e.g. Brand Notion)" style={inputStyle} autoFocus
            onKeyDown={(e) => { if (e.key === "Enter") onSave(); }} />
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" style={{ ...inputStyle, marginBottom: 4 }}
            onKeyDown={(e) => { if (e.key === "Enter") onSave(); }} />
          <MoreInfo style={{ fontSize: 12, color: C.muted }}>Enter, or click away, to save</MoreInfo>
        </div>
      )}
      {err && <div style={{ fontSize: 13, color: "#D7262B", marginBottom: 8 }}>{err}</div>}
      {loading
        ? <div style={{ fontSize: 13, color: C.muted }}>Loading…</div>
        : links.length === 0
          ? <div style={{ fontSize: 13, color: C.muted }}>No links yet — hit + Add Link to bookmark Notion, Figma, dashboards, etc.</div>
          : links.map((l) => (
              <div key={l.id} style={{ display: "flex", alignItems: "center", gap: 6, padding: "7px 10px", borderRadius: 5, background: C.bg, marginBottom: 5 }}>
                <a href={l.url} target="_blank" rel="noopener noreferrer" title={l.url}
                  style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 600, color: C.text, textDecoration: "none", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  ↗ {l.title}
                </a>
                <button onClick={() => onEditUrl(l)} title="Edit URL" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13, opacity: 0.5, padding: "0 2px" }}>🔗</button>
                <button onClick={() => onRename(l)} title="Rename" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13, opacity: 0.5, padding: "0 2px" }}>✎</button>
                <button onClick={() => onDelete(l)} title="Delete" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14.5, opacity: 0.4, padding: "0 2px" }}>✕</button>
              </div>
            ))}
    </div>
  );
}

function NotificationsBell({ user, supabase, C, onNavigate }) {
  const [notifs, setNotifs] = useState([]);
  const [open, setOpen] = useState(false);
  const target = (user || "").toLowerCase();
  const unread = notifs.filter((n) => !n.read_at).length;

  useEffect(() => {
    if (!target) return;
    let cancelled = false;
    const load = async () => {
      const { data } = await supabase
        .from("notifications")
        .select("*")
        .eq("target_user", target)
        .order("created_at", { ascending: false })
        .limit(15);
      if (!cancelled) setNotifs(data || []);
    };
    load();
    const t = setInterval(load, 60000);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    window.addEventListener(NOTES_READ_EVENT, onFocus);
    return () => { cancelled = true; clearInterval(t); window.removeEventListener("focus", onFocus); window.removeEventListener(NOTES_READ_EVENT, onFocus); };
  }, [target, supabase]);

  const markRead = async (id) => {
    setNotifs((prev) => prev.map((n) => n.id === id ? { ...n, read_at: new Date().toISOString() } : n));
    await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id);
    announceNotesRead();
  };
  const markAllRead = async () => {
    const ids = notifs.filter((n) => !n.read_at).map((n) => n.id);
    if (ids.length === 0) return;
    setNotifs((prev) => prev.map((n) => ids.includes(n.id) ? { ...n, read_at: new Date().toISOString() } : n));
    await supabase.from("notifications").update({ read_at: new Date().toISOString() }).in("id", ids);
    announceNotesRead();
  };

  return (
    <div style={{ position: "relative" }}>
      <button onClick={() => setOpen((o) => !o)} title="Notifications"
        style={{ position: "relative", background: "transparent", border: "none", color: C.muted, cursor: "pointer", padding: "4px 6px", display: "flex", alignItems: "center", lineHeight: 1 }}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/>
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>
        </svg>
        {unread > 0 && (
          <span style={{ position: "absolute", top: -2, right: -2, background: "#D7262B", color: "#fff", borderRadius: 999, fontSize: 12, fontWeight: 700, padding: "1px 5px", minWidth: 14, textAlign: "center", lineHeight: 1.2 }}>{unread > 9 ? "9+" : unread}</span>
        )}
      </button>
      {open && (
        <>
          <div onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 90 }} />
          <div style={{ position: "absolute", top: "calc(100% + 6px)", right: 0, width: 340, maxHeight: 460, overflowY: "auto", background: C.modalBg || C.card, border: `1px solid ${C.border}`, borderRadius: 8, boxShadow: "0 12px 36px rgba(0,0,0,0.45)", zIndex: 100 }}>
            <div style={{ padding: "12px 14px", borderBottom: `1px solid ${C.border}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, color: C.muted }}>Notifications</span>
              {unread > 0 && <button onClick={markAllRead} style={{ background: "transparent", border: "none", color: "#D7262B", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>Mark all read</button>}
            </div>
            {notifs.length === 0 ? (
              <div style={{ padding: 22, textAlign: "center", color: C.muted, fontSize: 13.5, fontStyle: "italic" }}>Nothing yet.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column" }}>
                {notifs.map((n) => {
                  const when = new Date(n.created_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
                  return (
                    <div key={n.id} onClick={() => {
                        if (!n.read_at) markRead(n.id);
                        const pieceId = n.payload?.piece_id;
                        if (pieceId && onNavigate) { setOpen(false); onNavigate({ tab: "powerman", pieceId }); }
                        else if (n.payload?.task_id && onNavigate) { setOpen(false); onNavigate({ tab: "timeline", taskId: n.payload.task_id }); }
                      }}
                      style={{ padding: "10px 14px", borderBottom: `1px solid ${C.border}`, cursor: (n.payload?.piece_id || n.payload?.task_id || !n.read_at) ? "pointer" : "default", background: n.read_at ? "transparent" : "rgba(226,247,75,0.06)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 600, color: C.text }}>{n.title || "Notification"}</div>
                        <div style={{ fontSize: 12, color: C.muted, fontFamily: "JetBrains Mono, monospace", flexShrink: 0 }}>{when}</div>
                      </div>
                      {n.body && <div style={{ fontSize: 13, color: C.muted, marginTop: 3, lineHeight: 1.5 }}>{n.body}</div>}
                      {n.payload?.piece_id && <div style={{ fontSize: 12, color: "#E2F74B", fontFamily: "JetBrains Mono, monospace", marginTop: 4 }}>Open card →</div>}
                      {n.payload?.task_id && <div style={{ fontSize: 12, color: "#E2F74B", fontFamily: "JetBrains Mono, monospace", marginTop: 4 }}>Open task →</div>}
                      {n.source_user && <div style={{ fontSize: 12, color: C.muted, marginTop: 3 }}>from {n.source_user}</div>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

import Jacuzzi from "./Jacuzzi";
import CompanyDashboard from "./components/dashboard/CompanyDashboard.jsx";
import AlarmsBand from "./components/gantt/AlarmsBand.jsx";
import EventTracker from "./components/EventTracker";
import GanttDirections, { GanttStyleSwitch, useGanttStyle } from "./components/gantt/GanttDirections";
import Run1InboundSection, { openRun1Inbound } from "./components/ops/Run1InboundSection";
import { taskView, dayOf } from "./lib/ganttDirections";
import Wordmark from "./components/Wordmark";
import FilterPopover from "./components/FilterPopover";
import { supabase } from "./lib/supabase";
import { PO_ORDERED_STATUSES, isOrdered, poVendorFor, orderedVendorSet } from "./lib/supplyOrders";
import { resolveProductionDate, PRODUCTION_DATE_UNSET_LABEL, tentativeNote } from "./lib/productionDate";
import { useProductionDate } from "./lib/productionDateData";
import { LEAD_RISKS, TRANSIT_DAYS } from "./lib/leadRisks";
import { toggleCheck, stampChanged } from "./lib/ganttPatch";
import { splitDue, withDue, splitSub, joinSub } from "./lib/subtaskDue";
import SubOwnerToggle from "./components/gantt/SubOwnerToggle.jsx";
import HardToggle from "./components/gantt/HardToggle.jsx";
import { taskMetaLine } from "./lib/taskMeta.js";
import WorkThread, { WorkChipText } from "./components/gantt/TaskWorkPanel.jsx";
import { NOTES_READ_EVENT, announceNotesRead } from "./lib/taskWorkData.js";
import { forSub, stillWaiting, subKey, summary as workSummary } from "./lib/taskWork";
import { renameSub } from "./lib/taskWorkData";
import { useTaskWork } from "./components/gantt/useTaskWork.js";
import TaskAgenda from "./components/gantt/TaskAgenda.jsx";
import DoneRecap from "./components/gantt/DoneRecap.jsx";
import { KINDS, guessKind, kindLabel } from "./lib/workKind.js";
import { stampSubDone } from "./lib/doneRecap.js";
import { summaryApi as doneSummaryApi, loadPostedContent } from "./lib/doneSummaryData.js";
import LinkPicker from "./components/gantt/LinkPicker.jsx";
import { SIZES, DEFAULT_SIZE, PEOPLE, CAPACITY_SETTING } from "./lib/workload.js";
import { completeTask, priorityOf, priorityPatch, REPEAT, addDefaults, settleDates, inListFor, withFittedSubtasks, fitDue } from "./lib/taskAgenda.js";
import { eventTasks, isEventTaskId, eventIdOf, eventDatesFromBar } from "./lib/eventBars";
import { pingModelSync } from "./lib/modelSync";
const ALLOWED_EMAILS = { "hendra@gherbal.com": "hendra", "dylan@gherbal.com": "dylan" };
const C={...DC};
const STATUS_DC={todo:{label:"To Do",color:"#7A7A8A",icon:"\u25CB"},in_progress:{label:"In Progress",color:"#E2F74B",icon:"\u25C9"},done:{label:"Done",color:"#2F8F4E",icon:"\u2713"},blocked:{label:"Blocked",color:"#D7262B",icon:"\u2298"},waiting:{label:"Waiting On",color:"#B8722D",icon:"\u25F7"}};
const STATUS_LC={todo:{label:"To Do",color:"#5E6873",icon:"\u25CB"},in_progress:{label:"In Progress",color:"#0B1F30",icon:"\u25C9"},done:{label:"Done",color:"#2F8F4E",icon:"\u2713"},blocked:{label:"Blocked",color:"#D7262B",icon:"\u2298"},waiting:{label:"Waiting On",color:"#B8722D",icon:"\u25F7"}};
let STATUS=STATUS_DC;
const SK=Object.keys(STATUS);
const OW={dylan:{label:"Dylan",short:"D",color:"#FF6B6B"},hendra:{label:"Hendra",short:"H",color:"#2471A3"},both:{label:"Both",short:"D+H",color:"#C77DFF"},"":{label:"Unassigned",short:"\u2013",color:"#8A8A8A"}};
const WS_DC={product:{label:"Product & Supply",color:"#2F8F4E"},brand:{label:"Brand & Content",color:"#D7262B"},tech:{label:"Tech & Store",color:"#7B8CDE"},events:{label:"Events & Activation",color:"#E2F74B"},affiliates:{label:"Affiliates & Influence",color:"#055787"},growth:{label:"Paid & Growth",color:"#B8722D"},finance:{label:"Finance & Ops",color:"#2F8F4E"}};
const WS_LC={product:{label:"Product & Supply",color:"#2F8F4E"},brand:{label:"Brand & Content",color:"#D7262B"},tech:{label:"Tech & Store",color:"#4A5A9E"},events:{label:"Events & Activation",color:"#8B7A3E"},affiliates:{label:"Affiliates & Influence",color:"#055787"},growth:{label:"Paid & Growth",color:"#B8722D"},finance:{label:"Finance & Ops",color:"#2F8F4E"}};
let WS=WS_DC;
const WO=Object.keys(WS);
const PRIORITY={critical:"#FF6B6B",high:"#FFB347",medium:"#D4FF00",low:"#7B8CDE"};
const USERS=[{id:"dylan",name:"Dylan",avatar:"D"},{id:"hendra",name:"Hendra",avatar:"H"}];
const d=(m,dy)=>new Date(2026,m-1,dy).getTime();
const DAY=86400000,WEEK=7*DAY,TS=d(3,16),TE=d(24,31);
const TWK=Math.ceil((TE-TS)/WEEK),CW=36,RH=30,NW=310;
const wk=ts=>Math.floor((ts-TS)/WEEK),ts2wk=w=>TS+w*WEEK;
const fmt=ts=>{const x=new Date(ts);return x.getFullYear()+"-"+String(x.getMonth()+1).padStart(2,"0")+"-"+String(x.getDate()).padStart(2,"0")};
const fmtS=ts=>{const x=new Date(ts);return["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][x.getMonth()]+" "+x.getDate()};
const parse=s=>{const[y,m,dd]=s.split("-").map(Number);return new Date(y,m-1,dd).getTime()};
const uid=()=>"t_"+Date.now()+"_"+Math.random().toString(36).slice(2,6);
const today=Date.now(),todayWk=wk(today),todayPx=Math.round((today-TS)/WEEK*CW);
const months=[];for(let i=0;;i++){const y=2026+Math.floor((i+2)/12),mo=(i+2)%12,mts=new Date(y,mo,1).getTime();if(mts>=TE)break;const name=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][mo];months.push({label:mo===0?`${name} ’${String(y).slice(2)}`:name,week:wk(mts),x:Math.round((mts-TS)/WEEK*CW)})}
const DURATIONS=["15m","30m","45m","1h","1h30m","2h","3h","4h"];
const parseDur=s=>{if(!s)return 0;const h=s.match(/(\d+)h/),m=s.match(/(\d+)m/);return(h?parseInt(h[1])*60:0)+(m?parseInt(m[1]):0)};
const fmtDur=mins=>{if(!mins)return"";const h=Math.floor(mins/60),m=mins%60;return m?(h?h+"h "+m+"m":m+"m"):(h+"h")};
const wsTotalDur=(wsKey,allTasks)=>fmtDur(allTasks.filter(t=>t.ws===wsKey&&t.dur).reduce((s,t)=>s+parseDur(t.dur),0));
const countChecks=n=>{if(!n)return{done:0,total:0};const lines=n.split("\n");let done=0,total=0;lines.forEach(l=>{if(/^[☑✓✅]\s/.test(l.trim())){total++;done++}else if(/^□\s/.test(l.trim())){total++}});return{done,total}};
const taskPct=n=>{const{done,total}=countChecks(n);return total>0?Math.round(done/total*100):0};

const SEED_TARGETS=[];

function LoginScreen(){
  const[email,setEmail]=useState("");const[pw,setPw]=useState("");const[err,setErr]=useState("");const[loading,setLoading]=useState(false);
  const submit=async e=>{e.preventDefault();setErr("");setLoading(true);const{error}=await supabase.auth.signInWithPassword({email,password:pw});if(error)setErr(error.message);setLoading(false);};
  return <div style={{background:DC.bg,minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"'Inter','Inter',system-ui,sans-serif"}}>
    <link href="https://fonts.googleapis.com/css2?family=Inter:opsz,wght@9..144,400;9..144,500;9..144,600;9..144,700;9..144,800&family=JetBrains+Mono:wght@400;500;600&family=Inter:wght@300;400;500;600;700;800&display=swap" rel="stylesheet"/>
    <div style={{width:320,background:DC.card,border:"1px solid "+DC.border,borderRadius:10,padding:28}}>
      <div style={{marginBottom:20,textAlign:"center"}}>
        <Wordmark size={28} color="#E2F74B"/>
        <div style={{fontFamily:"'Inter','Inter',sans-serif",fontSize:13,fontWeight:500,color:DC.muted,marginTop:6}}>Dashboard</div>
      </div>
      <form onSubmit={submit}>
        <div className="field">
          <label className="field-label">Email</label>
          <input type="email" className="field-input" value={email} onChange={e=>setEmail(e.target.value)} autoFocus required/>
        </div>
        <div className="field">
          <label className="field-label">Password</label>
          <input type="password" className="field-input" value={pw} onChange={e=>setPw(e.target.value)} required/>
        </div>
        {err&&<div style={{fontSize:13,color:"var(--rose)",marginBottom:10}}>{err}</div>}
        <button type="submit" disabled={loading} className="btn primary" style={{width:"100%",padding:"10px",fontSize:14.5,opacity:loading?0.6:1}}>
          {loading?"Signing in…":"Sign In"}
        </button>
      </form>
    </div>
  </div>;
}

function EditTargetModal({target,allTargets,onSave,onDelete,onClose,isNew}){
  const[name,setName]=useState(target?.name||"");
  const[ws,setWs]=useState(target?.ws||"product");
  const[dateStr,setDateStr]=useState(target?fmt(target.date):"2026-05-01");
  const iS={width:"100%",padding:"6px 8px",background:C.inputBg,border:"1px solid "+C.borderLight,borderRadius:4,color:C.text,fontSize:13.5,fontFamily:"inherit",outline:"none",boxSizing:"border-box"};
  const draft={ws,name:name.trim(),date:parse(dateStr)};
  const auto=useAutoSave(draft,onSave,{enabled:!isNew&&!!draft.name});
  const discard=useCommitOnClose(draft,d=>isNew&&!!d.name,onSave);
  return <Modal title={isNew?"Add Target Date":"Edit Target Date"} onClose={onClose} hint={isNew?"Saved when you close this window":undefined}>
    <div style={{marginBottom:10}}><div style={{fontSize:12,color:C.muted,fontWeight:600,marginBottom:3}}>Workstream</div>
      <select value={ws} onChange={e=>setWs(e.target.value)} style={iS}>
        {Object.entries(WS).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}
      </select></div>
    <div style={{marginBottom:10}}><div style={{fontSize:12,color:C.muted,fontWeight:600,marginBottom:3}}>Name</div>
      <input value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Production Start" style={iS}/></div>
    <div style={{marginBottom:16}}><div style={{fontSize:12,color:C.muted,fontWeight:600,marginBottom:3}}>Target Date</div>
      <input type="date" value={dateStr} onChange={e=>setDateStr(e.target.value)} style={iS}/></div>
    <div style={{display:"flex",gap:8,justifyContent:"flex-end"}}>
      {!isNew&&<button onClick={()=>{auto.cancel();onDelete();onClose();}} style={{padding:"6px 14px",background:"transparent",color:"#FF6B6B",border:"1px solid #FF6B6B60",borderRadius:4,cursor:"pointer",fontSize:13.5}}>Delete</button>}
      {isNew&&<button onClick={()=>{discard();onClose();}} style={{padding:"6px 14px",background:"transparent",color:"#FF6B6B",border:"1px solid #FF6B6B60",borderRadius:4,cursor:"pointer",fontSize:13.5}}>Discard</button>}
      <button onClick={onClose} style={{padding:"6px 16px",background:C.accent,color:C.bg,border:"none",borderRadius:4,cursor:"pointer",fontSize:13.5,fontWeight:600}}>{isNew&&name.trim()?"Done":"Close"}</button>
    </div>
  </Modal>;
}

function Modal({title,onClose,children,hint="Changes save as you type · click outside or press Esc to close",width=480}){
  useEffect(()=>{const onKey=e=>{if(e.key==="Escape"){e.stopPropagation();onClose&&onClose()}};window.addEventListener("keydown",onKey);return()=>window.removeEventListener("keydown",onKey)},[onClose]);
  return <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:100,display:"flex",alignItems:"center",justifyContent:"center"}} onClick={onClose}><div onClick={e=>e.stopPropagation()} style={{background:C.modalBg,border:"1px solid "+C.border,borderRadius:8,padding:20,width,maxWidth:"94vw",boxSizing:"border-box",maxHeight:"85vh",overflowY:"auto"}}><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:hint?4:14}}><span style={{fontSize:14,fontWeight:700,color:C.text}}>{title}</span><button onClick={onClose} title="Close (saves)" style={{background:"none",border:"none",color:C.muted,cursor:"pointer",fontSize:16,lineHeight:1,padding:"0 2px"}}>×</button></div>{hint&&<MoreInfo style={{fontSize:12,color:C.muted,marginBottom:12}}>{hint}</MoreInfo>}{children}</div></div>}
function Fl({label,children}){return <div style={{marginBottom:10}}><div style={{fontSize:12,color:C.muted,fontWeight:600,marginBottom:3}}>{label}</div>{children}</div>}
function SB({status,size=11}){const s=STATUS[status]||STATUS.todo;return <span style={{fontSize:size,color:s.color,fontWeight:600}}>{s.icon}</span>}
function OB({owner,size=9}){const o=OW[owner]||OW[""];return <span style={{fontSize:size,fontWeight:700,color:o.color,background:o.color+"18",padding:"1px 4px",borderRadius:2,lineHeight:1}}>{o.short}</span>}
function NF({children}){return children}

function ScrumPanel({tasks,onClose,onCopy,copied}){
  const s0=ts2wk(todayWk),e0=s0+WEEK;
  const thisWk=tasks.filter(t=>(t.s||"todo")!=="done"&&t.start<e0&&t.end>=s0);
  const blkd=tasks.filter(t=>(t.s||"todo")==="blocked");
  const crit=tasks.filter(t=>t.crit&&(t.s||"todo")!=="done");
  const cascade=(id,vis=new Set())=>{if(vis.has(id))return[];vis.add(id);return tasks.filter(t=>t.deps.includes(id)).flatMap(t=>[t,...cascade(t.id,new Set(vis))]);};
  return <div style={{borderBottom:"1px solid "+C.border,background:C.card,padding:"10px 16px"}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
      <span style={{fontSize:12,fontWeight:700,color:C.accent}}>Weekly scrum</span>
      <div style={{display:"flex",gap:8,alignItems:"center"}}>
        <button onClick={onCopy} style={{fontSize:12,color:copied?C.green:C.muted,background:"none",border:"1px solid "+(copied?C.green:C.borderLight),padding:"2px 8px",borderRadius:3,cursor:"pointer"}}>
          {copied?"\u2713 Copied!":"Copy Snapshot"}
        </button>
        <button onClick={onClose} style={{background:"none",border:"none",color:C.muted,cursor:"pointer",fontSize:14,lineHeight:1,padding:0}}>×</button>
      </div>
    </div>
    <div style={{display:"flex"}}>
      <div style={{flex:1,paddingRight:12,borderRight:"1px solid "+C.border}}>
        <div style={{fontSize:12,fontWeight:700,color:C.blue,marginBottom:5}}>Due This Week ({thisWk.length})</div>
        {thisWk.length===0&&<div style={{fontSize:12,color:C.muted,fontStyle:"italic"}}>Nothing due</div>}
        {thisWk.slice(0,6).map(t=><div key={t.id} style={{display:"flex",alignItems:"center",gap:4,padding:"1px 0",fontSize:12}}><span style={{color:STATUS[t.s||"todo"].color,flexShrink:0}}>{STATUS[t.s||"todo"].icon}</span><span style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",color:C.text}}>{t.name}</span>{t.crit&&<span style={{color:C.accent,fontSize:12,flexShrink:0,fontWeight:700}}>Crit</span>}</div>)}
        {thisWk.length>6&&<div style={{fontSize:12,color:C.muted,marginTop:2}}>+{thisWk.length-6} more</div>}
      </div>
      <div style={{flex:1,paddingLeft:12,paddingRight:12,borderRight:"1px solid "+C.border}}>
        <div style={{fontSize:12,fontWeight:700,color:"#FF6B6B",marginBottom:5}}>Blocked ({blkd.length})</div>
        {blkd.length===0&&<div style={{fontSize:12,color:C.green,fontStyle:"italic"}}>No blockers</div>}
        {blkd.map(t=>{const cs=cascade(t.id);return <div key={t.id} style={{marginBottom:3}}><div style={{display:"flex",alignItems:"center",gap:4,fontSize:12}}><span style={{color:"#FF6B6B",flexShrink:0}}>⊘</span><span style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",color:"#FF6B6B",fontWeight:600}}>{t.name}</span></div>{cs.length>0&&<div style={{paddingLeft:14,fontSize:12,color:C.muted,lineHeight:1.5}}>↓ blocks {cs.length}: {cs.slice(0,2).map(x=>x.name.split(" ").slice(0,3).join(" ")).join(", ")}{cs.length>2?"...":""}</div>}</div>})}
      </div>
      <div style={{flex:1,paddingLeft:12}}>
        <div style={{fontSize:12,fontWeight:700,color:C.accent,marginBottom:5}}>Critical Path ({crit.length})</div>
        {crit.length===0&&<div style={{fontSize:12,color:C.green,fontStyle:"italic"}}>All clear</div>}
        {crit.slice(0,6).map(t=><div key={t.id} style={{display:"flex",alignItems:"center",gap:4,padding:"1px 0",fontSize:12}}><span style={{color:STATUS[t.s||"todo"].color,flexShrink:0}}>{STATUS[t.s||"todo"].icon}</span><span style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",color:C.text}}>{t.name}</span></div>)}
        {crit.length>6&&<div style={{fontSize:12,color:C.muted,marginTop:2}}>+{crit.length-6} more</div>}
      </div>
    </div>
  </div>;
}

const descLines=(text)=>String(text||"").split("\n").map(l=>l.replace(/\s+$/,"")).filter(l=>l.trim()).map(l=>/^\s*[□☑✓✅☐]/.test(l)?"– "+l.trim():l);
function DescBox({value,onChange,iS}){return <Fl label="Description"><textarea value={value} onChange={e=>onChange(e.target.value)} placeholder="What this project is, the context, links…" rows={Math.min(10,Math.max(3,String(value||"").split("\n").length+1))} aria-label="Description" style={{...iS,resize:"vertical",lineHeight:1.5,fontFamily:"inherit"}}/></Fl>;}
function EM({task,allTasks,allTargets,allContent,formulaLines=[],currentUser,work=[],workMissing=false,onWorkChange,onSave,onDelete,onClose}){
  const iS={width:"100%",padding:"6px 8px",background:C.inputBg,border:"1px solid "+C.borderLight,borderRadius:4,color:C.text,fontSize:13.5,fontFamily:"inherit",outline:"none",boxSizing:"border-box"};
  const bP={padding:"6px 16px",background:C.accent,color:C.bg,border:"none",borderRadius:4,cursor:"pointer",fontSize:13.5,fontWeight:600};
  const bG={padding:"6px 16px",background:"transparent",color:C.muted,border:"1px solid "+C.borderLight,borderRadius:4,cursor:"pointer",fontSize:13.5};
  const parseSubtasks=n=>{if(!n)return[];return n.split("\n").filter(l=>/^[□☑✓✅☐]\s/.test(l.trim())).map(l=>{const t=l.trim();const done=/^[☑✓✅]\s/.test(t);const d=splitSub(t.replace(/^[□☑✓✅☐]\s*/,""));return{text:d.text,due:d.due,owner:d.owner,done}})};
  const rebuildNotes=(subs,headerLines)=>{const hdr=headerLines.length?headerLines.join("\n")+"\n":"";return hdr+subs.map(s=>(s.done?"☑ ":"□ ")+joinSub(s)).join("\n")};
  const getHeaderLines=n=>{if(!n)return[];return n.split("\n").filter(l=>!/^[□☑✓✅☐]\s/.test(l.trim())&&l.trim())};
  const[name,sN]=useState(task.name);const[start,sS]=useState(task.start!=null?fmt(task.start):"");const[end,sE]=useState(task.end!=null?fmt(task.end):"");const[deps,sD]=useState([...task.deps]);const[crit,sC]=useState(task.crit||false);const[pri,sPri]=useState(priorityOf(task));const[rp,sRp]=useState(task.rep||"");const[sz,sSz]=useState(task.size||"");const[kd,sKd]=useState(task.kind||"");const[isMilestone,setIsMilestone]=useState(task.ms||false);const[ws,sW]=useState(task.ws);const[st,sSt]=useState(task.s||"todo");const[bn,sBn]=useState(task.bn||"");const[ow,sO]=useState(task.o||"");const[subs,setSubs]=useState(parseSubtasks(task.n));const[desc,setDesc]=useState(()=>getHeaderLines(task.n).join("\n"));const[newSub,setNewSub]=useState("");const[newDue,setNewDue]=useState("");const newOwnerDefault=["hendra","dylan"].includes(task.o)?task.o:(["hendra","dylan"].includes(currentUser)?currentUser:null);const[newOwner,setNewOwner]=useState(newOwnerDefault);const[aboutReq,setAboutReq]=useState(null);const[hiSub,setHiSub]=useState(null);const[workNote,setWorkNote]=useState("");const[tickHint,setTickHint]=useState(null);const renameFrom=useRef(null);const[dur,sDur]=useState(task.dur||"");const[cd,sCd]=useState(false);const[depQ,sDQ]=useState("");const[milestones,sMilestones]=useState(task.milestone_ids||[]);const[linked,setLinked]=useState(task.linked_content_ids||[]);const[cQ,setCQ]=useState("");const[flines,setFlines]=useState(()=>taskLines(task));const av=allTasks.filter(t=>t.id!==task.id);const depPool=av.filter(t=>((t.s||"todo")!=="done"||deps.includes(t.id))&&(deps.includes(t.id)||!wouldCycle(allTasks,task.id,t.id)));const tog=id=>sD(p=>p.includes(id)?p.filter(x=>x!==id):[...p,id]);const togM=id=>sMilestones(p=>p.includes(id)?p.filter(x=>x!==id):[...p,id]);const togC=id=>setLinked(p=>p.includes(id)?p.filter(x=>x!==id):[...p,id]);
  const fitBase=useRef(null);const fitting=useRef(false);
  useEffect(()=>{if(fitting.current){fitting.current=false;return}fitBase.current=null},[subs]);
  const okDay=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||"")&&+v.slice(0,4)>=2000;
  const moveDates=(ns,ne)=>{const b=fitBase.current||(fitBase.current={start,end,subs});sS(ns);sE(ne);if(!okDay(ns)||!okDay(ne)||!okDay(b.start)||!okDay(b.end))return;const a=parse(ns),z=parse(ne);if(z<a)return;const next=b.subs.map(x=>x.done||!x.due||x.hard?x:{...x,due:fitDue(x.due,parse(b.start),parse(b.end),a,z)});if(next.some((x,i)=>x.due!==subs[i]?.due)||next.length!==subs.length){fitting.current=true;setSubs(next)}};
  const addSub=()=>{if(newSub.trim()){const ns=splitSub(newSub);setSubs(p=>[...p,{text:ns.text,done:false,due:newDue||ns.due||null,owner:ns.owner||newOwner}]);setNewSub("");setNewDue("")}};
  const toggleSub=i=>{const s=subs[i];setTickHint(s&&!s.done&&stillWaiting(forSub(work,task.id,s.text))?s.text:null);setSubs(p=>p.map((s,j)=>j===i?{...s,done:!s.done}:s))};
  const setSubOwner=(i,owner)=>setSubs(p=>p.map((s,j)=>j===i?{...s,owner}:s));
  const renameDone=i=>{const from=renameFrom.current;renameFrom.current=null;const to=subs[i]?.text;if(from!=null&&to&&from!==to)renameSub(supabase,task.id,from,to).then(()=>onWorkChange&&onWorkChange())};
  const tickByKey=text=>setSubs(p=>p.map(s=>subKey(s.text)===subKey(text)?{...s,done:true}:s));
  const askAbout=text=>setAboutReq({text,n:Date.now()});
  const focusSub=text=>{const k=subKey(text);setHiSub(k);setTimeout(()=>setHiSub(null),1600);const el=document.querySelector('[data-sub-row="'+String(k).replace(/"/g,'\\"')+'"]');if(el&&el.scrollIntoView)el.scrollIntoView({block:"nearest",behavior:"smooth"})};
  const removeSub=i=>setSubs(p=>p.filter((_,j)=>j!==i));
  const editSub=(i,text)=>setSubs(p=>p.map((s,j)=>j===i?{...s,text}:s));
  const editDue=(i,due)=>setSubs(p=>p.map((s,j)=>j===i?{...s,due:due||null}:s));
  const allSubs=()=>{if(!newSub.trim())return subs;const ns=splitSub(newSub);return[...subs,{text:ns.text,done:false,due:newDue||ns.due||null,owner:ns.owner||newOwner}]};
  const notesFromSubs=()=>rebuildNotes(allSubs(),descLines(desc));
  const[dragIdx,setDragIdx]=useState(null);const[overIdx,setOverIdx]=useState(null);
  const onDragEnd=()=>{if(dragIdx!==null&&overIdx!==null&&dragIdx!==overIdx){setSubs(p=>{const n=[...p];const[item]=n.splice(dragIdx,1);n.splice(overIdx,0,item);return n})}setDragIdx(null);setOverIdx(null)};
  const hasDates=!!(start&&end);
  const patch={name,start:hasDates?parse(start):null,end:hasDates?parse(end):null,backlog:!hasDates,deps,crit,...priorityPatch(pri),rep:rp||null,size:sz||null,kind:kd||null,ms:isMilestone,ws,s:st,bn:st==="blocked"?(bn.trim()||null):null,s_unblock:st==="blocked"?((task.s||"todo")!=="blocked"?(task.s||"todo"):(task.s_unblock||null)):null,o:ow,n:notesFromSubs(),milestone_ids:milestones,linked_content_ids:linked,flines};
  const auto=useAutoSave(patch,onSave);
  return <Modal title="Edit Project" onClose={onClose} width={700}>
    <Fl label="Project Name"><input value={name} onChange={e=>sN(e.target.value)} style={iS}/>
      <div data-task-meta style={{fontSize:12.5,color:C.muted,marginTop:5}}>{taskMetaLine(task)}</div></Fl>
    <DescBox value={desc} onChange={setDesc} iS={iS}/>
    <div style={{display:"flex",gap:8}}><Fl label="Start"><input type="date" value={start} onChange={e=>moveDates(e.target.value,end)} style={{...iS,width:145}}/></Fl><Fl label="End"><input type="date" value={end} onChange={e=>moveDates(start,e.target.value)} style={{...iS,width:145}}/></Fl></div>
    <div style={{display:"flex",gap:8}}><Fl label="Status"><select value={st} onChange={e=>sSt(e.target.value)} style={{...iS,width:140}}>{SK.map(k=><option key={k} value={k}>{STATUS[k].icon} {STATUS[k].label}</option>)}</select></Fl><Fl label="Blocked?"><button type="button" data-block-toggle aria-pressed={st==="blocked"} onClick={()=>{if(st==="blocked"){sSt(task.s_unblock&&!["blocked","done"].includes(task.s_unblock)?task.s_unblock:"todo");sBn("")}else{sSt("blocked")}}} style={{...iS,width:120,cursor:"pointer",fontWeight:700,background:st==="blocked"?C.red+"30":C.inputBg,color:st==="blocked"?C.red:C.muted,borderColor:st==="blocked"?C.red+"80":C.borderLight}}>{st==="blocked"?"⛔ Blocked":"Mark blocked"}</button></Fl><Fl label="Owner"><select value={ow} onChange={e=>sO(e.target.value)} style={{...iS,width:140}}>{Object.keys(OW).map(k=><option key={k} value={k}>{OW[k].label}</option>)}</select></Fl><Fl label="Workstream"><select value={ws} onChange={e=>sW(e.target.value)} style={{...iS,width:160}}>{WO.map(k=><option key={k} value={k}>{WS[k].label}</option>)}</select></Fl></div>
    {st==="blocked"&&<Fl label="Blocked by what?"><input data-block-note value={bn} list={"tv-bn-"+task.id} onChange={e=>{const v=e.target.value;sBn(v);const hit=depPool.find(x=>x.id!==task.id&&(x.s||"todo")!=="done"&&String(x.name||"").trim().toLowerCase()===v.trim().toLowerCase());if(hit&&!deps.includes(hit.id))sD(p=>[...p,hit.id])}} placeholder="A note (e.g. waiting on TikTok to reply), or pick a project" style={iS}/><datalist id={"tv-bn-"+task.id}>{depPool.filter(x=>x.id!==task.id&&(x.s||"todo")!=="done").map(x=><option key={x.id} value={x.name}/>)}</datalist><div style={{fontSize:12,color:C.muted,marginTop:4}}>Picking a project also adds it under Blocked by, below.</div></Fl>}
    <Fl label={"Tasks ("+subs.filter(s=>s.done).length+"/"+subs.length+")"}>
      <div style={{background:C.inputBg,border:"1px solid "+C.borderLight,borderRadius:4,padding:6,maxHeight:200,overflowY:"auto"}}>
        {subs.map((s,i)=>{const sw=forSub(work,task.id,s.text);const ws_=workSummary(sw);return <div key={i} data-sub-row={subKey(s.text)} style={hiSub&&hiSub===subKey(s.text)?{outline:"2px solid "+C.accent,borderRadius:4}:undefined}><div onDragOver={e=>{e.preventDefault();setOverIdx(i)}} onDragEnd={onDragEnd} style={{display:"flex",alignItems:"center",gap:6,padding:"3px 2px",borderRadius:3,opacity:dragIdx===i?0.4:1,borderTop:overIdx===i&&dragIdx!==null&&dragIdx!==i?"2px solid "+C.accent:"2px solid transparent"}} onMouseEnter={e=>{if(dragIdx===null)e.currentTarget.style.background=C.cardHover}} onMouseLeave={e=>e.currentTarget.style.background="transparent"}>
          <span draggable onDragStart={()=>setDragIdx(i)} onDragEnd={onDragEnd} style={{flexShrink:0,cursor:"grab",color:C.muted,fontSize:12,userSelect:"none",padding:"0 2px"}}>⠿</span>
          <input type="checkbox" checked={s.done} onChange={()=>toggleSub(i)} style={{flexShrink:0,cursor:"pointer"}}/>
          <input value={s.text} onChange={e=>editSub(i,e.target.value)} onFocus={()=>{renameFrom.current=s.text}} onBlur={()=>renameDone(i)} onMouseDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()} style={{flex:1,minWidth:0,fontSize:13,color:s.done?C.muted:C.text,textDecoration:"line-through",textDecorationColor:s.done?C.muted:"transparent",transition:"text-decoration-color 220ms, color 220ms",background:C.inputBg,border:"1px solid "+C.borderLight,outline:"none",padding:"3px 6px",borderRadius:3,fontFamily:"inherit"}}/>
          <SubOwnerToggle C={C} who={s.owner} text={s.text} small onPick={w=>setSubOwner(i,w)}/>
          <HardToggle C={C} on={s.hard} text={s.text} small onPick={h=>setSubs(p=>p.map((x,j)=>j===i?{...x,hard:h}:x))}/>
          <input type="date" value={s.due||""} onChange={e=>editDue(i,e.target.value)} onMouseDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()} aria-label={"Due date for "+s.text} title="Due date — shows it in that week on the Dashboard" style={{...iS,width:132,flexShrink:0,fontSize:12.5,padding:"3px 4px",color:s.due?C.text:C.muted}}/>
          <button type="button" onClick={()=>askAbout(s.text)} title="Comment or attach work on this task" aria-label={"Comment or attach work on "+s.text} style={{background:"none",border:"none",color:ws_.n?C.accent:C.muted,cursor:"pointer",fontSize:13,flexShrink:0,padding:"0 2px"}}>📎{ws_.n>0?ws_.n:""}</button>
          <button onClick={()=>removeSub(i)} style={{background:"none",border:"none",color:C.muted,cursor:"pointer",fontSize:12,opacity:0.4,flexShrink:0,padding:"0 2px"}}>x</button>
        </div>
        {(ws_.n>0||ws_.comments>0)&&<div style={{paddingLeft:50,fontSize:12,display:"flex",gap:8}}><button type="button" onClick={()=>askAbout(s.text)} style={{background:"none",border:"none",padding:0,font:"inherit",cursor:"pointer",display:"flex",gap:8}}><WorkChipText C={C} chip={ws_.chip}/><span style={{color:C.muted}}>{[ws_.n>0&&ws_.n+" attached",ws_.comments>0&&ws_.comments+(ws_.comments===1?" comment":" comments")].filter(Boolean).join(" · ")}</span></button></div>}

        </div>})}
        <div style={{display:"flex",gap:4,marginTop:subs.length?6:0}}>
          <input value={newSub} onChange={e=>setNewSub(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();addSub()}}} placeholder="Add task..." style={{...iS,flex:1,fontSize:13,padding:"4px 6px"}}/>
          <SubOwnerToggle C={C} who={newOwner} text="the new task" small onPick={setNewOwner}/>
          <input type="date" value={newDue} onChange={e=>setNewDue(e.target.value)} aria-label="Due date for the new task" title="Due date (optional)" style={{...iS,width:132,flexShrink:0,fontSize:12.5,padding:"3px 4px",color:newDue?C.text:C.muted}}/>
          <button onClick={addSub} style={{background:C.accent,color:C.bg,border:"none",borderRadius:3,fontSize:12,fontWeight:600,padding:"4px 10px",cursor:"pointer",flexShrink:0}}>Add</button>
        </div>
      </div>
    </Fl>
    {tickHint&&<div role="status" style={{fontSize:12.5,color:"#FFB347",margin:"-6px 0 10px"}}>Work on “{tickHint}” is still waiting on approval.</div>}
    <Fl label="Comments & work">
      {workMissing?<div style={{fontSize:13,color:C.muted}}>Comments and work aren't set up yet.</div>:<div>
        <WorkThread C={C} iS={iS} task={task} subs={subs.map(x=>x.text)} me={currentUser} supabase={supabase} aboutReq={aboutReq} onFocusSub={focusSub} onNotice={setWorkNote} onChanged={onWorkChange} onApproved={tickByKey}/>
        {workNote&&<div role="status" style={{fontSize:12.5,color:C.green,marginTop:6}}>{workNote}</div>}
      </div>}
    </Fl>
    <div style={{display:"flex",gap:16,flexWrap:"wrap"}}><Fl label="Priority"><select value={pri} onChange={e=>{sPri(e.target.value);sC(e.target.value==="high")}} style={{...iS,width:130}}><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select></Fl><Fl label="Size"><select value={sz} onChange={e=>sSz(e.target.value)} title="Rough effort — feeds the workload bar on Gantt › List" style={{...iS,width:170}}><option value="">Not sized (counts as M)</option>{Object.entries(SIZES).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}</select></Fl><Fl label="Kind"><select value={kd} onChange={e=>sKd(e.target.value)} title="Content · OS improvements · Everything else — Gantt › Done splits the time by it" style={{...iS,width:190}}><option value="">{"Auto ("+kindLabel(guessKind(name))+")"}</option>{KINDS.map(k=><option key={k.key} value={k.key}>{k.label}</option>)}</select></Fl><Fl label="Repeats"><select value={rp} onChange={e=>sRp(e.target.value)} style={{...iS,width:160}}>{Object.entries(REPEAT).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></Fl><Fl label="Display"><label style={{fontSize:13,color:C.muted,cursor:"pointer",display:"flex",alignItems:"center",gap:6}}><input type="checkbox" checked={isMilestone} onChange={e=>setIsMilestone(e.target.checked)}/> Show as ◆ milestone diamond</label></Fl></div>
    <Fl label="Redone when the formula changes"><div style={{display:"flex",gap:14,flexWrap:"wrap"}}>{formulaLines.map(l=><label key={l.key} title={"Reformulating "+l.name+" invalidates this work — it gets reopened and re-dated on the Formula screen"} style={{fontSize:13,color:flines.includes(l.key)?C.text:C.muted,cursor:"pointer",display:"flex",alignItems:"center",gap:6}}><input type="checkbox" checked={flines.includes(l.key)} onChange={()=>setFlines(p=>p.includes(l.key)?p.filter(k=>k!==l.key):[...p,l.key])}/><span style={{width:7,height:7,borderRadius:2,background:l.color,display:"inline-block"}}/>{l.name}</label>)}{formulaLines.length===0&&<span style={{fontSize:13,color:C.muted}}>—</span>}</div></Fl>
    <Fl label="Blocked by"><LinkPicker C={C} label="Blocked by" inputStyle={{...iS,fontSize:13}} placeholder="Search projects…" selected={deps} onToggle={tog}
      items={depPool.map(t=>({id:t.id,label:t.name,meta:((t.s||"todo")==="done"?"✓ done · ":"")+(WS[t.ws]?.label||""),dot:WS[t.ws]?.color,search:WS[t.ws]?.label}))}/></Fl>
    <Fl label="Linked milestones"><LinkPicker C={C} label="Linked milestones" inputStyle={{...iS,fontSize:13}} placeholder="Search milestones…" empty="No milestones yet — use + Target to make one" selected={milestones} onToggle={togM}
      items={(allTargets||[]).map(tg=>{const dL=Math.round((tg.date-Date.now())/DAY);return{id:tg.id,label:tg.name,meta:(dL<0?"overdue":dL+"d")+(WS[tg.ws]?" · "+WS[tg.ws].label:""),dot:WS[tg.ws]?.color};})}/></Fl>
    <Fl label={"Linked content"+(linked.length?" · "+(allContent||[]).filter(c=>linked.includes(c.id)&&c.status==="posted").length+" posted":"")}><LinkPicker C={C} label="Linked content" inputStyle={{...iS,fontSize:13}} placeholder="Search content by title or ID…" empty="No content pieces yet" selected={linked} onToggle={togC}
      items={(allContent||[]).map(c=>({id:c.id,label:c.title||"(untitled)",meta:[c.short_id,c.status,c.week?"W"+c.week:null].filter(Boolean).join(" · "),search:c.short_id||""}))}/></Fl>
    <div style={{display:"flex",justifyContent:"space-between",marginTop:14}}><div>{!cd?<button onClick={()=>sCd(true)} style={{...bG,color:C.red,borderColor:C.red+"50"}}>Delete</button>:<div style={{display:"flex",gap:6,alignItems:"center"}}><span style={{fontSize:12,color:C.red}}>Sure?</span><button onClick={()=>{auto.cancel();onDelete()}} style={{...bP,background:C.red,padding:"4px 10px"}}>Yes</button><button onClick={()=>sCd(false)} style={{...bG,padding:"4px 10px"}}>No</button></div>}</div><button onClick={onClose} style={bG}>Close</button></div>
  </Modal>;
}

function AM({wsKey,allTasks,defaultOwner,currentUser,initial=null,formulaLines=[],onAdd,onClose}){
  const iS={width:"100%",padding:"6px 8px",background:C.inputBg,border:"1px solid "+C.borderLight,borderRadius:4,color:C.text,fontSize:13.5,fontFamily:"inherit",outline:"none",boxSizing:"border-box"};
  const bP={padding:"6px 16px",background:C.accent,color:C.bg,border:"none",borderRadius:4,cursor:"pointer",fontSize:13.5,fontWeight:600};
  const bG={padding:"6px 16px",background:"transparent",color:C.muted,border:"1px solid "+C.borderLight,borderRadius:4,cursor:"pointer",fontSize:13.5};
  const[name,sN]=useState("");const[desc,setDesc]=useState("");const init=initial||addDefaults("today");const[start,sS]=useState(init.start!=null?fmt(init.start):"");const[end,sE]=useState(init.end!=null?fmt(init.end):"");const[ws,sW]=useState(wsKey);const[deps,sD]=useState([]);const[crit,sC]=useState(init.pri==="high");const[pri,sPri]=useState(init.pri||"normal");const[sz,sSz]=useState(DEFAULT_SIZE);const[kd,sKd]=useState("");const[rp,sRp]=useState("");const[isMilestone,setIsMilestone]=useState(false);const[st,sSt]=useState("todo");const[ow,sO]=useState(defaultOwner||"dylan");const[subs,setSubs]=useState([]);const[newSub,setNewSub]=useState("");const[newDue,setNewDue]=useState("");const[newOwner,setNewOwner]=useState(["hendra","dylan"].includes(defaultOwner)?defaultOwner:(["hendra","dylan"].includes(currentUser)?currentUser:null));const[dur,sDur]=useState("");const[depQ,sDQ]=useState("");const tog=id=>sD(p=>p.includes(id)?p.filter(x=>x!==id):[...p,id]);const[flines,setFlines]=useState([]);const depPool=allTasks.filter(t=>(t.s||"todo")!=="done"||deps.includes(t.id));
  const addSub=()=>{if(newSub.trim()){const ns=splitSub(newSub);setSubs(p=>[...p,{text:ns.text,done:false,due:newDue||ns.due||null,owner:ns.owner||newOwner}]);setNewSub("");setNewDue("")}};
  const setSubOwner=(i,owner)=>setSubs(p=>p.map((s,j)=>j===i?{...s,owner}:s));
  const toggleSub=i=>setSubs(p=>p.map((s,j)=>j===i?{...s,done:!s.done}:s));
  const removeSub=i=>setSubs(p=>p.filter((_,j)=>j!==i));
  const editSub=(i,text)=>setSubs(p=>p.map((s,j)=>j===i?{...s,text}:s));
  const editDue=(i,due)=>setSubs(p=>p.map((s,j)=>j===i?{...s,due:due||null}:s));
  const allSubs=()=>{if(!newSub.trim())return subs;const ns=splitSub(newSub);return[...subs,{text:ns.text,done:false,due:newDue||ns.due||null,owner:ns.owner||newOwner}]};
  const notesFromSubs=()=>[...descLines(desc),...allSubs().map(s=>(s.done?"☑ ":"□ ")+joinSub(s))].join("\n");
  const[dragIdx,setDragIdx]=useState(null);const[overIdx,setOverIdx]=useState(null);
  const onDragEnd=()=>{if(dragIdx!==null&&overIdx!==null&&dragIdx!==overIdx){setSubs(p=>{const n=[...p];const[item]=n.splice(dragIdx,1);n.splice(overIdx,0,item);return n})}setDragIdx(null);setOverIdx(null)};
  const draft={ws,data:{name,...settleDates(start?parse(start):NaN,end?parse(end):NaN),deps,crit,...priorityPatch(pri),rep:rp||null,size:sz,kind:kd||null,ms:isMilestone,s:st,o:ow,n:notesFromSubs(),flines}};
  const discard=useCommitOnClose(draft,d=>!!d.data.name.trim(),d=>onAdd(d.ws,d.data));
  return <Modal title="Add Project" onClose={onClose} width={700} hint={name.trim()?"Saved when you close this window":"Give it a name and it's saved when you close this window"}>
    <Fl label="Project Name"><input value={name} onChange={e=>sN(e.target.value)} style={iS} autoFocus placeholder="What needs to get done?"/></Fl>
    <DescBox value={desc} onChange={setDesc} iS={iS}/>
    <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><Fl label="Due"><input type="date" value={end} onChange={e=>sE(e.target.value)} aria-label="Due date" style={{...iS,width:150}}/></Fl><Fl label="Owner"><select value={ow} onChange={e=>sO(e.target.value)} style={{...iS,width:140}}>{Object.keys(OW).map(k=><option key={k} value={k}>{OW[k].label}</option>)}</select></Fl><Fl label="Priority"><select value={pri} onChange={e=>{sPri(e.target.value);sC(e.target.value==="high")}} style={{...iS,width:130}}><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select></Fl><Fl label="Size"><select value={sz} onChange={e=>sSz(e.target.value)} title="Rough effort — feeds the workload bar on Gantt › List" style={{...iS,width:170}}>{Object.entries(SIZES).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}</select></Fl><Fl label="Kind"><select value={kd} onChange={e=>sKd(e.target.value)} title="Content · OS improvements · Everything else — Gantt › Done splits the time by it" style={{...iS,width:190}}><option value="">{"Auto ("+kindLabel(guessKind(name))+")"}</option>{KINDS.map(k=><option key={k.key} value={k.key}>{k.label}</option>)}</select></Fl></div>
    <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><Fl label="Start"><input type="date" value={start} onChange={e=>sS(e.target.value)} style={{...iS,width:150}}/></Fl><Fl label="Status"><select value={st} onChange={e=>sSt(e.target.value)} style={{...iS,width:140}}>{SK.map(k=><option key={k} value={k}>{STATUS[k].icon} {STATUS[k].label}</option>)}</select></Fl><Fl label="Workstream"><select value={ws} onChange={e=>sW(e.target.value)} style={{...iS,width:160}}>{WO.map(k=><option key={k} value={k}>{WS[k].label}</option>)}</select></Fl><Fl label="Repeats"><select value={rp} onChange={e=>sRp(e.target.value)} style={{...iS,width:160}}>{Object.entries(REPEAT).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></Fl></div>
    <div style={{fontSize:12.5,color:C.muted,margin:"-2px 0 10px"}}>{!start&&!end?"No dates: it goes to the backlog (List › No date) until you give it a due date.":"On the Gantt from "+(start||"today")+" to "+(end||"a week out")+"; in the List on its due date."}</div>
    <Fl label={"Tasks ("+subs.length+")"}>
      <div style={{background:C.inputBg,border:"1px solid "+C.borderLight,borderRadius:4,padding:6}}>
        {subs.map((s,i)=><div key={i} onDragOver={e=>{e.preventDefault();setOverIdx(i)}} onDragEnd={onDragEnd} style={{display:"flex",alignItems:"center",gap:6,padding:"3px 2px",borderRadius:3,opacity:dragIdx===i?0.4:1,borderTop:overIdx===i&&dragIdx!==null&&dragIdx!==i?"2px solid "+C.accent:"2px solid transparent"}} onMouseEnter={e=>{if(dragIdx===null)e.currentTarget.style.background=C.cardHover}} onMouseLeave={e=>e.currentTarget.style.background="transparent"}>
          <span draggable onDragStart={()=>setDragIdx(i)} onDragEnd={onDragEnd} style={{flexShrink:0,cursor:"grab",color:C.muted,fontSize:12,userSelect:"none",padding:"0 2px"}}>⠿</span>
          <input type="checkbox" checked={s.done} onChange={()=>toggleSub(i)} style={{flexShrink:0,cursor:"pointer"}}/>
          <input value={s.text} onChange={e=>editSub(i,e.target.value)} onMouseDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()} style={{flex:1,minWidth:0,fontSize:13,color:s.done?C.muted:C.text,textDecoration:"line-through",textDecorationColor:s.done?C.muted:"transparent",transition:"text-decoration-color 220ms, color 220ms",background:C.inputBg,border:"1px solid "+C.borderLight,outline:"none",padding:"3px 6px",borderRadius:3,fontFamily:"inherit"}}/>
          <SubOwnerToggle C={C} who={s.owner} text={s.text} small onPick={w=>setSubOwner(i,w)}/>
          <HardToggle C={C} on={s.hard} text={s.text} small onPick={h=>setSubs(p=>p.map((x,j)=>j===i?{...x,hard:h}:x))}/>
          <input type="date" value={s.due||""} onChange={e=>editDue(i,e.target.value)} onMouseDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()} aria-label={"Due date for "+s.text} title="Due date — shows it in that week on the Dashboard" style={{...iS,width:132,flexShrink:0,fontSize:12.5,padding:"3px 4px",color:s.due?C.text:C.muted}}/>
          <button onClick={()=>removeSub(i)} style={{background:"none",border:"none",color:C.muted,cursor:"pointer",fontSize:12,opacity:0.4,flexShrink:0,padding:"0 2px"}}>x</button>
        </div>)}
        <div style={{display:"flex",gap:4,marginTop:subs.length?6:0}}>
          <input value={newSub} onChange={e=>setNewSub(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();addSub()}}} placeholder="Add task..." style={{...iS,flex:1,fontSize:13,padding:"4px 6px"}}/>
          <SubOwnerToggle C={C} who={newOwner} text="the new task" small onPick={setNewOwner}/>
          <input type="date" value={newDue} onChange={e=>setNewDue(e.target.value)} aria-label="Due date for the new task" title="Due date (optional)" style={{...iS,width:132,flexShrink:0,fontSize:12.5,padding:"3px 4px",color:newDue?C.text:C.muted}}/>
          <button onClick={addSub} style={{background:C.accent,color:C.bg,border:"none",borderRadius:3,fontSize:12,fontWeight:600,padding:"4px 10px",cursor:"pointer",flexShrink:0}}>Add</button>
        </div>
      </div>
    </Fl>
    <div style={{display:"flex",gap:16,flexWrap:"wrap"}}><Fl label="Display"><label style={{fontSize:13,color:C.muted,cursor:"pointer",display:"flex",alignItems:"center",gap:6}}><input type="checkbox" checked={isMilestone} onChange={e=>setIsMilestone(e.target.checked)}/> Show as ◆ milestone diamond</label></Fl></div>
    <Fl label="Redone when the formula changes"><div style={{display:"flex",gap:14,flexWrap:"wrap"}}>{formulaLines.map(l=><label key={l.key} title={"Reformulating "+l.name+" invalidates this work — it gets reopened and re-dated on the Formula screen"} style={{fontSize:13,color:flines.includes(l.key)?C.text:C.muted,cursor:"pointer",display:"flex",alignItems:"center",gap:6}}><input type="checkbox" checked={flines.includes(l.key)} onChange={()=>setFlines(p=>p.includes(l.key)?p.filter(k=>k!==l.key):[...p,l.key])}/><span style={{width:7,height:7,borderRadius:2,background:l.color,display:"inline-block"}}/>{l.name}</label>)}{formulaLines.length===0&&<span style={{fontSize:13,color:C.muted}}>—</span>}</div></Fl>
    <Fl label="Blocked by"><LinkPicker C={C} label="Blocked by" inputStyle={{...iS,fontSize:13}} placeholder="Search projects…" selected={deps} onToggle={tog}
      items={depPool.map(t=>({id:t.id,label:t.name,meta:WS[t.ws]?.label||"",dot:WS[t.ws]?.color,search:WS[t.ws]?.label}))}/></Fl>
    <div style={{display:"flex",justifyContent:"flex-end",gap:6,marginTop:14}}><button onClick={()=>{discard();onClose()}} style={{...bG,color:C.red,borderColor:C.red+"50"}}>Discard</button><button onClick={onClose} style={bP}>{name.trim()?"Done":"Close"}</button></div>
  </Modal>;
}

function WeekView({tasks,C,ownerFilter,onEdit,onQuickSchedule}){
  const today2=Date.now();
  const todayW=wk(today2);
  const weekStart=ts2wk(todayW),weekEnd=weekStart+WEEK;
  const cascade=useMemo(()=>{const blocked=new Set(tasks.filter(t=>(t.s||"todo")==="blocked").map(t=>t.id));const cas=new Set();let changed=true;while(changed){changed=false;tasks.forEach(t=>{if(blocked.has(t.id)||cas.has(t.id))return;if((t.deps||[]).some(d=>blocked.has(d)||cas.has(d))){cas.add(t.id);changed=true;}});}return cas;},[tasks]);
  const thisWeek=tasks.filter(t=>(t.s||"todo")!=="done"&&t.start<weekEnd&&t.end>=weekStart&&(ownerFilter==="all"||t.o===ownerFilter||t.o==="both"));
  const blockedTasks=tasks.filter(t=>(t.s||"todo")==="blocked");
  const upcoming=tasks.filter(t=>t.crit&&(t.s||"todo")!=="done"&&t.start>=weekStart&&t.start<=weekStart+5*WEEK);
  const hColors={green:"#4ECDC4",yellow:"#FFB347",red:"#FF6B6B",neutral:"#4A4A4A"};
  const streamHealth=wsK=>{const st=tasks.filter(t=>t.ws===wsK);if(!st.length)return"neutral";const blk=st.filter(t=>(t.s||"todo")==="blocked").length;const od=st.filter(t=>(t.s||"todo")!=="done"&&t.end<today2).length;if(blk>=2||od/st.length>=0.5)return"red";if(blk===1||od>0)return"yellow";return"green";};
  return(
    <div style={{padding:20,height:"calc(100vh - 90px)",overflowY:"auto",fontFamily:"'Inter','Inter',system-ui,sans-serif"}}>
      <div style={{marginBottom:20}}>
        <div style={{fontSize:20,fontWeight:800,color:C.accent}}>WEEK {todayW+1}</div>
        <div style={{color:C.muted,fontSize:13,marginTop:2}}>{fmtS(weekStart)} — {fmtS(weekEnd)}</div>
        <div style={{display:"flex",gap:6,flexWrap:"wrap",marginTop:12}}>
          {WO.map(k=>{const h=streamHealth(k);const hc=hColors[h];const cnt=tasks.filter(t=>t.ws===k&&(t.s||"todo")!=="done").length;if(!cnt)return null;return <div key={k} style={{padding:"4px 10px",borderRadius:20,fontSize:12,background:hc+"18",border:"1px solid "+hc+"44",color:hc,display:"flex",alignItems:"center",gap:5}}><div style={{width:6,height:6,borderRadius:"50%",background:hc}}/>{WS[k].label.split(" ")[0]}</div>;})}
        </div>
      </div>
      {blockedTasks.length>0&&<div style={{background:"#FF6B6B08",border:"1px solid #FF6B6B22",borderRadius:10,padding:16,marginBottom:20}}>
        <div style={{color:"#FF6B6B",fontSize:12,fontWeight:700,marginBottom:12}}>🚨 BLOCKED — {blockedTasks.length} project{blockedTasks.length>1?"s":""} need attention</div>
        {blockedTasks.map(t=>{const affected=tasks.filter(t2=>cascade.has(t2.id)&&(t2.deps||[]).includes(t.id));return <div key={t.id} onClick={()=>onEdit(t.id)} style={{padding:"8px 12px",background:C.card,borderRadius:6,marginBottom:8,borderLeft:"3px solid #FF6B6B",cursor:"pointer"}}><div style={{fontWeight:700,color:C.text,fontSize:13}}>{t.name}</div><div style={{color:C.muted,fontSize:12,marginTop:2}}>{WS[t.ws]?.label}</div>{affected.length>0&&<div style={{color:"#FF6B6B88",fontSize:12,marginTop:3}}>Blocking: {affected.map(a=>a.name).join(", ")}</div>}</div>;})}
      </div>}
      {upcoming.length>0&&<div style={{marginBottom:20}}>
        <div style={{color:C.accent,fontSize:12,fontWeight:700,marginBottom:12}}>◆ Critical — next 5 weeks</div>
        {upcoming.slice(0,6).map(t=>{const weeksAway=Math.round((t.start-weekStart)/WEEK);return <div key={t.id} onClick={()=>onEdit(t.id)} style={{display:"flex",alignItems:"center",gap:10,padding:"8px 12px",background:C.card,borderRadius:6,marginBottom:6,cursor:"pointer"}}>
          <div style={{color:C.accent,fontSize:14}}>◆</div>
          <div style={{flex:1}}><div style={{fontSize:13,fontWeight:700,color:C.text}}>{t.name}</div><div style={{fontSize:12,color:C.muted,marginTop:2}}>{WS[t.ws]?.label} · {fmtS(t.start)}</div></div>
          <div style={{fontSize:12,color:C.accent,flexShrink:0}}>{weeksAway<=0?"This week":weeksAway+" wk"+(weeksAway>1?"s":"")+" away"}</div>
        </div>;})}
      </div>}
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:16}}>
        {USERS.map(u=>{const uTasks=thisWeek.filter(t=>t.o===u.id||t.o==="both").sort((a,b)=>({critical:0,high:1,medium:2,low:3})[a.p||"medium"]-({critical:0,high:1,medium:2,low:3})[b.p||"medium"]);return <div key={u.id} style={{background:C.card,border:"1px solid "+C.border,borderRadius:10,overflow:"hidden"}}>
          <div style={{padding:"12px 16px",borderBottom:"1px solid "+C.border,display:"flex",alignItems:"center",gap:10}}>
            <div style={{width:28,height:28,borderRadius:"50%",background:"linear-gradient(135deg,"+C.accent+",#4ECDC4)",display:"flex",alignItems:"center",justifyContent:"center",fontWeight:700,color:"#0A0A0A",fontSize:13}}>{u.avatar}</div>
            <div><div style={{fontWeight:700,fontSize:13.5,color:C.text}}>{u.name}</div><div style={{fontSize:12,color:C.muted}}>{uTasks.length} project{uTasks.length!==1?"s":""} this week</div></div>
          </div>
          {uTasks.length===0?<div style={{padding:24,textAlign:"center",color:C.muted,fontSize:13}}>Nothing active this week</div>:uTasks.map(t=>{const isBlk=(t.s||"todo")==="blocked";const isCas=cascade.has(t.id);return <div key={t.id} style={{padding:"10px 14px",borderBottom:"1px solid "+C.border,borderLeft:"3px solid "+(isBlk?"#FF6B6B":WS[t.ws]?.color||C.muted),background:isCas?"#FF6B6B06":"transparent"}}>
            <div onClick={()=>onEdit(t.id)} style={{fontWeight:700,fontSize:13,color:C.text,cursor:"pointer"}}>{isBlk?"🚨 ":isCas?"⚠ ":""}{t.name}</div>
            <div style={{display:"flex",gap:5,marginTop:4,alignItems:"center"}}><span style={{fontSize:12,color:C.muted}}>{WS[t.ws]?.label}</span>{t.dur&&<span style={{fontSize:12,color:C.muted,background:C.card,border:"1px solid "+C.borderLight,padding:"2px 7px",borderRadius:3}}>{t.dur}</span>}</div>
          </div>;})}
        </div>;})}
      </div>
    </div>
  );
}



const PAGE={margin:"0 auto",width:"100%",boxSizing:"border-box"};

export default function App(){
const[tasks,setTasks]=useState([]);const[filter,setFilter]=useState("all");const[loaded,setLoaded]=useState(false);const[editId,setEditId]=useState(null);const[adding,setAdding]=useState(null);const[selected,setSelected]=useState(null);const[syncing,setSyncing]=useState(false);const[lightMode,setLightMode]=useState(()=>{try{return localStorage.getItem("tenplus_light")==="1"}catch{return false}});const[copied,setCopied]=useState(false);const[session,setSession]=useState(null);const[authReady,setAuthReady]=useState(false);const[activeTab,setActiveTab]=useState(()=>localStorage.getItem("tenplus_active_tab")||"timeline");const[activeView,setActiveView]=useState(()=>{const v=localStorage.getItem("tenplus_active_view");return v&&v!=="week"&&v!=="risks"?v:"gantt"});useEffect(()=>{try{localStorage.setItem("tenplus_active_tab",activeTab)}catch{}},[activeTab]);useEffect(()=>{try{localStorage.setItem("tenplus_active_view",activeView)}catch{}},[activeView]);const[currentUser,setCurrentUser]=useState(()=>localStorage.getItem("tenplus_user")||null);const[ownerFilter,setOwnerFilter]=useState(()=>{const u=localStorage.getItem("tenplus_user");return u||"all"});const[collapsed,setCollapsed]=useState(new Set());const scrollRef=useRef(null);const namesRef=useRef(null);const saveT=useRef(null);const[targets,setTargets]=useState(SEED_TARGETS);const[editTarget,setEditTarget]=useState(null);const[jacuzziNav,setJacuzziNav]=useState(null);const[menuOpen,setMenuOpen]=useState(false);const[menuTab,setMenuTab]=useState(()=>localStorage.getItem("tenplus_menu_tab")||"notes");useEffect(()=>{try{localStorage.setItem("tenplus_menu_tab",menuTab)}catch{}},[menuTab]);const DEFAULT_COMPANY={legalName:"",name:"",ein:"",address:"",city:"",state:"",zip:"",country:"United States",website:"",email:"",phone:"",copackerName:"",copackerAddress:"",copackerCity:"",copackerState:"",copackerZip:"",copackerCountry:"United States"};const[company,setCompany]=useState(DEFAULT_COMPANY);const[notes,setNotes]=useState([]);const[activeNote,setActiveNote]=useState(null);const[showDone,setShowDone]=useState(()=>{const v=localStorage.getItem("tenplus_show_done");return v==null?true:v==="1"});useEffect(()=>{try{localStorage.setItem("tenplus_show_done",showDone?"1":"0")}catch{}},[showDone]);const[copilotOpen,setCopilotOpen]=useState(false);const[allContent,setAllContent]=useState([]);const[roadmap,setRoadmap]=useState(SEED_ROADMAP);const[orderedVendors,setOrderedVendors]=useState(()=>new Set());const[draftPos,setDraftPos]=useState({});const[prodTargetDate,setProdTargetDate]=useState(null);const[runOverrides,setRunOverrides]=useState({});const[taskCapacity,setTaskCapacity]=useState({});const[formula,setFormula]=useState(FORMULA_DEFAULT);
const formulaRef=useRef(FORMULA_DEFAULT);formulaRef.current=formula;
const prodDateState=useProductionDate(supabase);const prodTentative=!!prodDateState&&!prodDateState.confirmed;const copackerName=prodDateState?.copacker||null;
useEffect(()=>{const onKey=(e)=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="k"){e.preventDefault();setCopilotOpen(o=>!o)}else if(e.key==="Escape"&&copilotOpen){setCopilotOpen(false)}};window.addEventListener("keydown",onKey);return()=>window.removeEventListener("keydown",onKey)},[copilotOpen]);
const toggleCollapse=useCallback(wsKey=>setCollapsed(p=>{const n=new Set(p);n.has(wsKey)?n.delete(wsKey):n.add(wsKey);return n}),[]);

useEffect(()=>{
  supabase.auth.getSession().then(({data:{session}})=>{
    setSession(session);
    setAuthReady(true);
  });
  const{data:{subscription}}=supabase.auth.onAuthStateChange((_,s)=>{
    setSession(s);
    if(!s?.user?.email){setCurrentUser(null);setTeam({state:"none"});localStorage.removeItem("tenplus_user");}
  });
  return()=>subscription.unsubscribe();
},[]);

useEffect(()=>{if(typeof window==="undefined")return;const p=new URLSearchParams(window.location.search);let card=p.get("card");
  if(card){try{localStorage.setItem("tenplus_deeplink_card",card)}catch{}}
  else{try{card=localStorage.getItem("tenplus_deeplink_card")}catch{}}
  if(card)setActiveTab("powerman");},[]);

const taskWork=useTaskWork(supabase,!!session);
const deepTask=useRef((()=>{try{const t=new URLSearchParams(window.location.search).get("task");if(t){localStorage.setItem("tenplus_deeplink_task",t);return t}return localStorage.getItem("tenplus_deeplink_task")}catch{return null}})());
useEffect(()=>{const id=deepTask.current;if(!id||!loaded)return;deepTask.current=null;try{localStorage.removeItem("tenplus_deeplink_task");const u=new URL(window.location.href);if(u.searchParams.has("task")){u.searchParams.delete("task");window.history.replaceState({},"",u.pathname+(u.search||""))}}catch{}if(tasks.some(t=>t.id===id)){setActiveTab("timeline");setActiveView("list");setEditId(id)}},[loaded,tasks]);

Object.assign(C,lightMode?LC:DC);STATUS=lightMode?STATUS_LC:STATUS_DC;WS=lightMode?WS_LC:WS_DC;
useEffect(()=>{document.documentElement.setAttribute("data-theme",lightMode?"light":"dark");try{localStorage.setItem("tenplus_light",lightMode?"1":"0")}catch{}},[lightMode]);

const bP={padding:"8px 14px",background:C.accent,color: C.accentOn,border:"none",borderRadius:8,cursor:"pointer",fontSize:13.5,fontWeight:600,letterSpacing:"0.02em",boxShadow:"0 4px 14px rgba(226,247,75,0.30)"};
const bG={padding:"8px 14px",background:C.card,color:C.muted,border:"1px solid "+C.borderLight,borderRadius:8,cursor:"pointer",fontSize:13.5,fontWeight:600,letterSpacing:"0.02em"};

const WS_REMAP={infra:"product",content:"brand",influencer:"affiliates",ads:"growth",launch:"tech",partners:"events"};
const dbSnapshot=useRef(null);
const baseDoc=useRef(null);
const pendingDeletes=useRef(new Set());
const docRef=useRef(null);
const[saveError,setSaveError]=useState(null);
const retryT=useRef(null);
const savingRef=useRef(false);
const[suppliers,setSuppliers]=useState([]);
const normTasks=useCallback(list=>{
  const kept=(list||[]).map(t=>migrateTask({...t,ws:WS_REMAP[t.ws]||t.ws})).filter(t=>WO.includes(t.ws));
  const live=new Set(kept.map(t=>t.id));
  return kept.map(t=>{const d=t.deps||[];const f=d.filter(id=>live.has(id));return f.length===d.length?t:{...t,deps:f};});
},[]);
const applyDoc=useCallback(doc=>{
  setTasks(normTasks(doc.tasks));
  if(Array.isArray(doc.targets))setTargets(doc.targets);
  if(doc.company&&Object.keys(doc.company).length)setCompany(c=>({...c,...doc.company}));
  if(Array.isArray(doc.notes))setNotes(doc.notes);
  if(doc.roadmap!==undefined)setRoadmap(doc.roadmap);
  if(doc.formula!==undefined)setFormula(normFormula(doc.formula));
},[normTasks]);
useEffect(()=>{
  let alive=true;
  const loadOrdered=()=>Promise.all([
      supabase.from("purchase_orders").select("vendor_id,status,po_number").neq("status","cancelled"),
      supabase.from("supply_order_marks").select("vendor_id"),
    ]).then(([{data},{data:marks}])=>{if(!alive||!Array.isArray(data))return;
      setOrderedVendors(orderedVendorSet(data,marks));
      const marked=new Set((marks||[]).map(m=>m.vendor_id));
      const d={};data.filter(p=>p.status==="draft"&&p.vendor_id&&!marked.has(p.vendor_id)).forEach(p=>{d[p.vendor_id]=p.po_number});setDraftPos(d);});
  const loadProdDate=()=>supabase.from("finance_settings").select("txt").eq("key","production_target_date").maybeSingle()
    .then(({data})=>{if(alive)setProdTargetDate(data?.txt||null)});
  const loadOverrides=()=>supabase.from("finance_settings").select("txt").eq("key","production_run_overrides").maybeSingle()
    .then(({data})=>{if(!alive)return;try{setRunOverrides(JSON.parse(data?.txt||"{}")||{})}catch{setRunOverrides({})}});
  const loadCapacity=()=>supabase.from("settings").select("value").eq("key",CAPACITY_SETTING).maybeSingle()
    .then(({data})=>{if(!alive)return;try{setTaskCapacity(JSON.parse(data?.value||"{}")||{})}catch{setTaskCapacity({})}});
  loadOrdered();loadProdDate();loadOverrides();loadCapacity();
  const ch=supabase.channel("supply_sync")
    .on("postgres_changes",{event:"*",schema:"public",table:"purchase_orders"},loadOrdered)
    .on("postgres_changes",{event:"*",schema:"public",table:"supply_order_marks"},loadOrdered)
    .on("postgres_changes",{event:"*",schema:"public",table:"finance_settings",filter:"key=eq.production_target_date"},loadProdDate)
    .on("postgres_changes",{event:"*",schema:"public",table:"finance_settings",filter:"key=eq.production_run_overrides"},loadOverrides)
    .on("postgres_changes",{event:"*",schema:"public",table:"settings",filter:"key=eq."+CAPACITY_SETTING},loadCapacity)
    .subscribe();
  return()=>{alive=false;supabase.removeChannel(ch)};
},[]);
useEffect(()=>{(async()=>{try{const{data}=await supabase.from("tenplus").select("tasks").eq("id",2).single();if(data?.tasks){const doc=parseDoc(data.tasks);if(doc){applyDoc(doc);baseDoc.current=parseDoc(data.tasks);dbSnapshot.current=data.tasks;}else{dbSnapshot.current="unparseable"}}else{dbSnapshot.current="empty"}}catch{dbSnapshot.current="error"}setLoaded(true)})()},[applyDoc]);
useEffect(()=>{const loadSC=async()=>{try{const{data}=await supabase.from("tenplus").select("tasks").eq("id",3).single();if(data?.tasks){const raw=typeof data.tasks==="string"?JSON.parse(data.tasks):data.tasks;if(Array.isArray(raw.suppliers))setSuppliers(raw.suppliers)}}catch{}};loadSC();const ch=supabase.channel("sc_sync_app").on("postgres_changes",{event:"UPDATE",schema:"public",table:"tenplus",filter:"id=eq.3"},payload=>{if(payload.new?.tasks){const raw=typeof payload.new.tasks==="string"?JSON.parse(payload.new.tasks):payload.new.tasks;if(Array.isArray(raw.suppliers))setSuppliers(raw.suppliers)}}).subscribe();return()=>supabase.removeChannel(ch)},[]);
useEffect(()=>{const load=async()=>{try{const{data}=await supabase.from("content_pieces").select("id, short_id, title, status, week, owner, type, audience").order("week",{ascending:true}).limit(500);if(Array.isArray(data))setAllContent(data);}catch{}};load();const ch=supabase.channel("content_sync_app").on("postgres_changes",{event:"*",schema:"public",table:"content_pieces"},()=>load()).subscribe();return()=>supabase.removeChannel(ch)},[]);
docRef.current={tasks,targets,company,notes,roadmap,formula};

const currentUserRef=useRef(null);useEffect(()=>{currentUserRef.current=currentUser},[currentUser]);
const saveDoc=useCallback(async()=>{
  if(retryT.current){clearTimeout(retryT.current);retryT.current=null}
  if(savingRef.current){retryT.current=setTimeout(()=>{saveDoc()},300);return}
  savingRef.current=true;
  setSyncing(true);
  try{
    let done=false;
    for(let attempt=0;attempt<5&&!done;attempt++){
      const{data,error:readErr}=await supabase.from("tenplus").select("tasks, updated_at").eq("id",2).maybeSingle();
      if(readErr)throw readErr;
      const local=docRef.current;
      let out=local;
      const remoteRaw=data?.tasks||null;
      const remote=remoteRaw?parseDoc(remoteRaw):null;
      if(remote&&remoteRaw!==dbSnapshot.current){
        out=mergeGanttDoc(baseDoc.current,remote,local);applyDoc(out);
      }
      const sentDeletes=[...pendingDeletes.current];
      const present=new Set(out.tasks.map(t=>t.id));
      const tomb=[...new Set([...(remote?.deleted_task_ids||[]),...sentDeletes])].filter(id=>!present.has(id)).slice(-1000);
      const doc={v:2,...out,tasks:stampChanged(remote?remote.tasks:[],out.tasks,Date.now(),currentUserRef.current)};
      if(tomb.length||remote?.deleted_task_ids)doc.deleted_task_ids=tomb;
      const payload=JSON.stringify(doc);
      let identical=false;
      try{identical=!!remoteRaw&&canon(JSON.parse(payload))===canon(JSON.parse(remoteRaw))}catch{}
      if(identical){dbSnapshot.current=remoteRaw;baseDoc.current=parseDoc(remoteRaw);done=true;break}
      if(!data){
        const{error}=await supabase.from("tenplus").upsert({id:2,tasks:payload});
        if(error)throw error;
      }else{
        const{data:rows,error}=await supabase.from("tenplus").update({tasks:payload}).eq("id",2).eq("updated_at",data.updated_at).select("id");
        if(error)throw error;
        if(!rows||!rows.length){
          const{data:again,error:againErr}=await supabase.from("tenplus").select("tasks, updated_at").eq("id",2).maybeSingle();
          if(againErr)throw againErr;
          if(again&&again.updated_at===data.updated_at){
            const stored=parseDoc(again.tasks);
            if(stored){applyDoc(stored);baseDoc.current=parseDoc(again.tasks);dbSnapshot.current=again.tasks}
            sentDeletes.forEach(id=>pendingDeletes.current.delete(id));
            done=true;
          }
          continue;
        }
      }
      sentDeletes.forEach(id=>pendingDeletes.current.delete(id));
      dbSnapshot.current=payload;baseDoc.current=parseDoc(payload);
      done=true;
    }
    if(!done)throw new Error("Someone else is saving the task list — retrying");
    setSaveError(null);
  }catch(e){
    setSaveError(e?.message||"Save failed");
    retryT.current=setTimeout(()=>{saveDoc()},5000);
  }
  savingRef.current=false;
  setSyncing(false);
},[applyDoc]);

const inSyncWithDb=useCallback(()=>{
  const b=baseDoc.current;if(!b)return false;
  const d=docRef.current;
  const noU=ts=>(ts||[]).map(t=>{const{u,...r}=t;return r});
  return canon({tasks:noU(normTasks(b.tasks)),targets:b.targets,company:b.company,notes:b.notes,roadmap:b.roadmap,formula:normFormula(b.formula)})===canon({...d,tasks:noU(d.tasks),formula:normFormula(d.formula)});
},[normTasks]);
useEffect(()=>{if(!loaded)return;if(inSyncWithDb())return;if(saveT.current)clearTimeout(saveT.current);saveT.current=setTimeout(()=>{saveT.current=null;saveDoc()},800)},[tasks,targets,company,notes,roadmap,formula,loaded,saveDoc,inSyncWithDb]);

useEffect(()=>{
  if(!loaded)return;
  const flush=()=>{
    if(inSyncWithDb())return;
    if(saveT.current){clearTimeout(saveT.current);saveT.current=null}
    saveDoc();
  };
  const onHide=()=>{if(document.visibilityState==="hidden")flush()};
  document.addEventListener("visibilitychange",onHide);
  window.addEventListener("pagehide",flush);
  return()=>{document.removeEventListener("visibilitychange",onHide);window.removeEventListener("pagehide",flush)};
},[loaded,saveDoc,inSyncWithDb]);

const refreshDoc=useCallback(async()=>{
  if(savingRef.current)return;
  try{
    const{data,error}=await supabase.from("tenplus").select("tasks").eq("id",2).maybeSingle();
    if(error||!data?.tasks||data.tasks===dbSnapshot.current)return;
    const remote=parseDoc(data.tasks);if(!remote)return;
    const merged=mergeGanttDoc(baseDoc.current,remote,docRef.current);
    applyDoc(merged);
    dbSnapshot.current=data.tasks;baseDoc.current=parseDoc(data.tasks);
  }catch{}
},[applyDoc]);
useEffect(()=>{
  if(!loaded)return;
  const ch=supabase.channel("gantt_sync").on("postgres_changes",{event:"UPDATE",schema:"public",table:"tenplus",filter:"id=eq.2"},()=>refreshDoc()).subscribe();
  const onFocus=()=>{if(document.visibilityState==="visible")refreshDoc()};
  document.addEventListener("visibilitychange",onFocus);window.addEventListener("focus",onFocus);
  const iv=setInterval(refreshDoc,60000);
  return()=>{supabase.removeChannel(ch);document.removeEventListener("visibilitychange",onFocus);window.removeEventListener("focus",onFocus);clearInterval(iv)};
},[loaded,refreshDoc]);
useEffect(()=>{const h=e=>{if(saveError||syncing||saveT.current){e.preventDefault();e.returnValue=""}};window.addEventListener("beforeunload",h);return()=>window.removeEventListener("beforeunload",h)},[saveError,syncing]);
const TODAY_LEAD_PX=CW*4;
const [ganttStyle,setGanttStyle]=useGanttStyle();
const classicGantt=activeTab==="timeline"&&activeView==="gantt"&&ganttStyle==="classic";
const [tlViewW,setTlViewW]=useState(0);
useEffect(()=>{
  const el=scrollRef.current;
  if(!el||!classicGantt)return;
  const measure=()=>setTlViewW(el.clientWidth);
  measure();
  if(typeof ResizeObserver==="undefined")return;
  const ro=new ResizeObserver(measure);ro.observe(el);
  return()=>ro.disconnect();
},[loaded,classicGantt]);
const tlPad=Math.max(0,tlViewW-TODAY_LEAD_PX-(TWK*CW-todayPx));
useEffect(()=>{
  if(!loaded||!classicGantt)return;
  let r1,r2;
  r1=requestAnimationFrame(()=>{r2=requestAnimationFrame(()=>{
    const el=scrollRef.current;if(!el)return;
    const max=Math.max(0,el.scrollWidth-el.clientWidth);
    el.scrollLeft=Math.min(max,Math.max(0,todayPx-TODAY_LEAD_PX));
  })});
  return()=>{cancelAnimationFrame(r1);cancelAnimationFrame(r2)};
},[loaded,classicGantt,tlPad]);

const onScroll=useCallback(()=>{if(namesRef.current&&scrollRef.current&&namesRef.current.scrollTop!==scrollRef.current.scrollTop)namesRef.current.scrollTop=scrollRef.current.scrollTop},[]);
const onNamesScroll=useCallback(()=>{if(namesRef.current&&scrollRef.current&&scrollRef.current.scrollTop!==namesRef.current.scrollTop)scrollRef.current.scrollTop=namesRef.current.scrollTop},[]);
const stampRev=t=>stampTaskDone(t,formulaRef.current);
const updateTask=useCallback((id,patch)=>setTasks(p=>{const {s:ns,...rest0}=patch;const cur=p.find(t=>t.id===id);const rest=cur?withFittedSubtasks(cur,rest0):rest0;let out=p.map(t=>t.id===id?stampRev(rest.n!==undefined?stampSubDone(t,{...t,...rest}):{...t,...rest}):t);if(ns!==undefined){const nid=uid();out=completeTask(out,id,ns,{newId:nid}).map(t=>t.id===id||t.id===nid?stampRev(t):t);}return out;}),[]);
const deleteTask=useCallback(id=>{pendingDeletes.current.add(id);setTasks(p=>p.filter(t=>t.id!==id).map(t=>({...t,deps:t.deps.filter(x=>x!==id)})))},[]);
const addTask=useCallback((wsK,data)=>setTasks(p=>[...p,{id:uid(),ws:wsK,deps:[],crit:false,s:"todo",o:"",n:"",...data}]),[]);
const createBacklogTask=useCallback(({name,ws="product",o="",n="",vendor=""})=>{
  const t={id:uid(),ws,name,start:null,end:null,backlog:true,vendor,deps:[],crit:false,s:"todo",o,n:n||(vendor?"Vendor: "+vendor:"")};
  setTasks(p=>[...p,t]);
  return t;
},[]);
const addSubtaskToTask=useCallback((taskId,text,owner="")=>{
  setTasks(p=>p.map(t=>t.id===taskId?{...t,n:(t.n?t.n+"\n":"")+"□ "+text+(owner?" @"+owner:"")}:t));
},[]);
const cycleStatus=useCallback(id=>{setTasks(p=>{const t=p.find(x=>x.id===id);if(!t)return p;const ord=["todo","in_progress","done","blocked","waiting"];const ns=ord[(ord.indexOf(t.s||"todo")+1)%ord.length];const nid=uid();return completeTask(p,id,ns,{newId:nid}).map(x=>x.id===id||x.id===nid?stampRev(x):x);})},[]);
const addTarget=useCallback((tg)=>setTargets(p=>[...p,{id:"tgt_"+Date.now(),...tg}]),[]);
const updateTarget=useCallback((id,patch)=>setTargets(p=>p.map(t=>t.id===id?{...t,...patch}:t)),[]);
const deleteTarget=useCallback(id=>setTargets(p=>p.filter(t=>t.id!==id)),[]);

const[evRows,setEvRows]=useState([]);const[evDrag,setEvDrag]=useState(null);
useEffect(()=>{let alive=true;let t=null;
  const load=()=>supabase.from("events").select("id,name,status,event_date,end_date,location").eq("status","scheduled").then(({data})=>{if(alive&&data)setEvRows(data)});
  load();
  const ch=supabase.channel("gantt_events").on("postgres_changes",{event:"*",schema:"public",table:"events"},()=>{clearTimeout(t);t=setTimeout(load,300)}).subscribe();
  return()=>{alive=false;clearTimeout(t);supabase.removeChannel(ch)};
},[]);
const eventTaskList=useMemo(()=>eventTasks(evRows,Date.now()).map(t=>evDrag&&evDrag.id===t.id?{...t,start:evDrag.start,end:evDrag.end}:t),[evRows,evDrag]);
useEffect(()=>onOpenApp(({tab,jacuzzi,view})=>{setActiveTab(tab);if(jacuzzi)setJacuzziNav({...jacuzzi,_t:Date.now()});if(tab==="timeline"&&view)setActiveView(view)}),[]);
useEffect(()=>{if(editId&&isEventTaskId(editId)){setEditId(null);setActiveTab("powerman");setJacuzziNav({layer:"marketing",marketingSub:"events",_t:Date.now()})}},[editId]);
const agendaTasks=useMemo(()=>tasks.filter(t=>inListFor(t,ownerFilter)),[tasks,ownerFilter]);
const filtered=useMemo(()=>{
let base=tasks.filter(t=>!t.backlog);
if(ownerFilter==="dylan")base=base.filter(t=>t.o==="dylan"||t.o==="both"||!t.o);
if(ownerFilter==="hendra")base=base.filter(t=>t.o==="hendra"||t.o==="both"||!t.o);
if(filter==="done")return base.filter(t=>(t.s||"todo")==="done");
if(filter==="all")return base.filter(t=>(t.s||"todo")!=="done");
if(filter==="focus")return base.filter(t=>{const s=t.s||"todo";return s!=="done"&&(t.crit||s==="blocked"||t.end<today)});
if(filter==="thisweek"){const s=ts2wk(todayWk),e=s+WEEK;return base.filter(t=>(t.s||"todo")!=="done"&&t.start<e&&t.end>=s)}
if(filter==="critical")return base.filter(t=>t.crit&&(t.s||"todo")!=="done");
if(filter==="in_progress")return base.filter(t=>(t.s||"todo")==="in_progress");
if(filter==="blocked")return base.filter(t=>(t.s||"todo")==="blocked");
if(filter==="overdue")return base.filter(t=>(t.s||"todo")!=="done"&&t.end<today);
if(filter==="dylan")return base.filter(t=>(t.o==="dylan"||t.o==="both")&&(t.s||"todo")!=="done");
if(filter==="hendra")return base.filter(t=>(t.o==="hendra"||t.o==="both")&&(t.s||"todo")!=="done");
return base.filter(t=>t.ws===filter&&(t.s||"todo")!=="done")},[tasks,filter,ownerFilter]);

const ganttFiltered=useMemo(()=>{
let base=tasks.filter(t=>!t.backlog);
if(ownerFilter==="dylan")base=base.filter(t=>t.o==="dylan"||t.o==="both"||!t.o);
if(ownerFilter==="hendra")base=base.filter(t=>t.o==="hendra"||t.o==="both"||!t.o);
if(filter==="all")return showDone?base:base.filter(t=>(t.s||"todo")!=="done"||t.ms);
const active=filtered;
const done=base.filter(t=>(t.s||"todo")==="done"&&(showDone||t.ms));
const ids=new Set(active.map(t=>t.id));
return [...active,...done.filter(t=>!ids.has(t.id))];
},[tasks,filtered,filter,ownerFilter,showDone]);
const ganttRows=useMemo(()=>{const showEv=["all","events","focus","thisweek"].includes(filter);if(!showEv)return ganttFiltered;
  const s0=ts2wk(todayWk),e0=s0+WEEK;
  const ev=eventTaskList.filter(t=>(showDone||t.s!=="done")&&(filter!=="thisweek"||(t.start<e0&&t.end>=s0))&&(filter!=="focus"||t.start-Date.now()<21*DAY));
  return [...ganttFiltered,...ev]},[ganttFiltered,eventTaskList,filter,showDone]);

const gdToday=dayOf(Date.now());
const gdViews=useMemo(()=>ganttRows.filter(t=>(t.s||"todo")!=="done"&&t.start!=null&&t.end!=null).map(t=>taskView(t,gdToday)),[ganttRows,gdToday]);
const gdDone=useMemo(()=>[...tasks.filter(t=>!t.backlog&&(t.s||"todo")==="done"&&t.start!=null&&t.end!=null&&(ownerFilter==="all"||t.o===ownerFilter||t.o==="both"||!t.o)),...eventTaskList.filter(t=>t.s==="done")].map(t=>taskView(t,gdToday)),[tasks,eventTaskList,ownerFilter,gdToday]);
const gdWs=useMemo(()=>Object.fromEntries(WO.map(k=>[k,{...WS[k],short:WS[k].label.split(" ")[0]}])),[lightMode]);
const grouped=useMemo(()=>{const g={};for(const t of ganttRows){if(!g[t.ws])g[t.ws]=[];g[t.ws].push(t)}for(const k in g)g[k].sort((a,b)=>a.start-b.start);return g},[ganttRows]);
const taskLayout=useMemo(()=>{const pos={};let y=22;for(const wsKey of WO){y+=22;if(collapsed.has(wsKey))continue;const wsTasks=grouped[wsKey]||[];for(const t of wsTasks){const sw=wk(t.start),ew=wk(t.end);const cy=y+RH/2;if(t.ms){const cx=sw*CW+CW/2;const r=(RH-14)/2;pos[t.id]={y:cy,startX:cx-r,endX:cx+r,isMs:true}}else{pos[t.id]={y:cy,startX:Math.round((t.start-TS)/WEEK*CW),endX:Math.max(Math.round((t.start-TS)/WEEK*CW)+2,Math.round((t.end-TS)/WEEK*CW)),isMs:false}}y+=RH}}return{pos,totalHeight:y}},[grouped,collapsed]);

const wsHealth=useMemo(()=>{const h={};for(const k of WO){const wt=tasks.filter(t=>t.ws===k&&!t.backlog);if(!wt.length){h[k]=null;continue;}let totalChecks=0,doneChecks=0;wt.forEach(t=>{if((t.s||"todo")==="done"){const c=countChecks(t.n);totalChecks+=Math.max(c.total,1);doneChecks+=Math.max(c.total,1)}else{const c=countChecks(t.n);totalChecks+=Math.max(c.total,1);doneChecks+=c.done}});const hasBlk=wt.some(t=>(t.s||"todo")==="blocked");const hasOD=wt.some(t=>(t.s||"todo")!=="done"&&t.end<today);const pct=totalChecks>0?Math.round(doneChecks/totalChecks*100):0;h[k]={pct,color:hasBlk?"#FF6B6B":hasOD?"#FFB347":"#4ECDC4",label:hasBlk?"blkd":hasOD?"OD":pct+"%"};}return h;},[tasks]);

const doneWorkstreams=useMemo(()=>new Set(WO.filter(k=>{const wt=tasks.filter(t=>t.ws===k&&!t.backlog);return wt.length>0&&wt.every(t=>(t.s||"todo")==="done");})),[tasks]);

const taskYPos=useMemo(()=>{const pos={};let y=22;for(const k of WO){if(doneWorkstreams.has(k)&&!showDone)continue;y+=22;if(!collapsed.has(k)){const wt=grouped[k]||[];wt.forEach((t,i)=>{pos[t.id]=y+i*RH+RH/2;});y+=wt.length*RH;}}return pos;},[grouped,collapsed,doneWorkstreams,showDone]);

const riskCount=useMemo(()=>{
  const prod=resolveProductionDate({targetDate:prodTargetDate,tasks,targets})?.date??null;
  const supMap={};(suppliers||[]).forEach(s=>{supMap[s.id]=s});
  const leadCrit=supplyRiskCount(supplyAttention({leadRisks:LEAD_RISKS,supMap,orderedVendors,tasks,prodStart:prod,matsPlan:plannedMatsDate(runOverrides)}));
  return leadCrit+tasks.filter(t=>(t.s||"todo")==="blocked").length;
},[tasks,suppliers,targets,orderedVendors,prodTargetDate,runOverrides]);

const staleCount=useMemo(()=>tasks.filter(t=>staleLinesFor(t,formula).length>0).length,[tasks,formula]);
const dragEvent=(e,taskId,type)=>{const task=eventTaskList.find(t=>t.id===taskId);if(!task)return;const sx=e.clientX,os=task.start,oe=task.end,DW=CW/7;let cur={id:taskId,start:os,end:oe};
  const onMove=me=>{const dd=Math.round((me.clientX-sx)/DW);let s0=os,e0=oe;if(type==="move"){s0=os+dd*DAY;e0=oe+dd*DAY}else if(type==="end"){e0=Math.max(os+DAY,oe+dd*DAY)}else if(type==="start"){s0=Math.min(os+dd*DAY,oe-DAY)}cur={id:taskId,start:s0,end:e0};setEvDrag(cur)};
  const onUp=async()=>{document.removeEventListener("mousemove",onMove);document.removeEventListener("mouseup",onUp);
    if(cur.start===os&&cur.end===oe){setEvDrag(null);return}
    const patch=eventDatesFromBar(cur.start,cur.end);const id=eventIdOf(taskId);
    setEvRows(p=>p.map(r=>r.id===id?{...r,...patch}:r));setEvDrag(null);
    const{error}=await supabase.from("events").update(patch).eq("id",id);
    if(error){alert("Couldn't move the event: "+error.message);supabase.from("events").select("id,name,status,event_date,end_date,location").eq("status","scheduled").then(({data})=>data&&setEvRows(data))}
    else pingModelSync();};
  document.addEventListener("mousemove",onMove);document.addEventListener("mouseup",onUp)};
const handleDrag=(e,taskId,type)=>{e.preventDefault();e.stopPropagation();if(isEventTaskId(taskId))return dragEvent(e,taskId,type);const sx=e.clientX,task=tasks.find(t=>t.id===taskId),os=task.start,oe=task.end;const onMove=me=>{const dw=Math.round((me.clientX-sx)/CW);if(!dw)return;setTasks(p=>p.map(t=>{if(t.id!==taskId)return t;let pt=null;if(type==="move")pt={start:os+dw*WEEK,end:oe+dw*WEEK};else if(type==="end")pt={end:Math.max(t.start+WEEK,oe+dw*WEEK)};else if(type==="start")pt={start:Math.min(os+dw*WEEK,t.end-WEEK)};if(!pt)return t;return{...t,...withFittedSubtasks(task,pt)}}))};const onUp=()=>{document.removeEventListener("mousemove",onMove);document.removeEventListener("mouseup",onUp)};document.addEventListener("mousemove",onMove);document.addEventListener("mouseup",onUp)};

const sched=tasks.filter(t=>!t.backlog);
const total=sched.length,doneC=sched.filter(t=>(t.s||"todo")==="done").length;
const overdue=sched.filter(t=>(t.s||"todo")!=="done"&&t.end<today).length;
const thisWk=sched.filter(t=>{const s=ts2wk(todayWk),e=s+WEEK;return(t.s||"todo")!=="done"&&t.start<e&&t.end>=s}).length;
const inProg=sched.filter(t=>(t.s||"todo")==="in_progress").length;
const blkdC=sched.filter(t=>(t.s||"todo")==="blocked").length;

const expectedDone=sched.filter(t=>t.end<today).length;
const gap=total>0?Math.max(0,(expectedDone-doneC)/total):0;

const exportSnapshot=useCallback(()=>{
  const s0=ts2wk(todayWk),e0=s0+WEEK;
  const wkT=tasks.filter(t=>(t.s||"todo")!=="done"&&t.start<e0&&t.end>=s0);
  const blk=tasks.filter(t=>(t.s||"todo")==="blocked");
  const crit=tasks.filter(t=>t.crit&&(t.s||"todo")!=="done");
  const dn=tasks.filter(t=>(t.s||"todo")==="done");
  const ds=new Date().toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"});
  const lines=["TenPlus GTM \u2014 Weekly Scrum "+ds,"Progress: "+dn.length+"/"+tasks.length+" done","","DUE THIS WEEK ("+wkT.length+")",...(wkT.length?wkT.map(t=>"  "+STATUS[t.s||"todo"].icon+" "+t.name+(t.crit?" [CRIT]":"")):["  (none)"]),"","BLOCKED ("+blk.length+")",...(blk.length?blk.map(t=>"  \u2298 "+t.name):["  (none)"]),"","CRITICAL PATH REMAINING ("+crit.length+")",...crit.slice(0,8).map(t=>"  "+STATUS[t.s||"todo"].icon+" "+t.name),...(crit.length>8?["  ...+"+(crit.length-8)+" more"]:[])];
  navigator.clipboard.writeText(lines.join("\n")).then(()=>{setCopied(true);setTimeout(()=>setCopied(false),2000)});
},[tasks]);

const editTask=editId?tasks.find(t=>t.id===editId):null;
const filters=[{k:"all",l:"All"},{k:"focus",l:"\u25CE Focus"},{k:"thisweek",l:"This Week ("+thisWk+")"},{k:"in_progress",l:"Active ("+inProg+")"},{k:"critical",l:"Critical"},{k:"overdue",l:overdue>0?"Overdue ("+overdue+")":"Overdue"},{k:"done",l:"Done ("+doneC+")"},{k:"dylan",l:"Dylan"},{k:"hendra",l:"Hendra"},...WO.map(k=>({k,l:WS[k].label.split(" ")[0]}))];

const[headerH,setHeaderH]=useState(110);const headerRef=useRef(null);useEffect(()=>{const el=headerRef.current;if(!el||typeof ResizeObserver==="undefined")return;const ro=new ResizeObserver(()=>setHeaderH(el.offsetHeight));ro.observe(el);return()=>ro.disconnect();},[loaded,session]);
const[pdNav,setPdNav]=useState(()=>{try{const layer=localStorage.getItem("tenplus_pd_layer")||"financial";const sub=localStorage.getItem(layer==="financial"?"tenplus_pd_financial_sub":layer==="marketing"?"tenplus_pd_marketing_sub":"tenplus_pd_supply_sub");return{layer,sub};}catch{return{layer:"financial",sub:"budget"}}});
Object.assign(C,accentTokens(lightMode?"light":"dark",sectionAccent(activeTab,pdNav?.layer)));
// Who's signed in, on the team (app_users) and with what role (app_roles). Before the
// team tables exist, the built-in ALLOWED_EMAILS still lets the founders in.
const[team,setTeam]=useState({state:"loading"});const[teamOpen,setTeamOpen]=useState(false);
const sessionEmailKey=normEmail(session?.user?.email);
const loadTeam=useCallback(async()=>{
  if(!sessionEmailKey){setTeam({state:"none"});return}
  const{data:me,error}=await supabase.from("app_users").select("email,name,person,role").eq("email",sessionEmailKey).maybeSingle();
  if(error&&/app_users|does not exist|schema cache/i.test(error.message||"")){setTeam({state:"no-table"});return}
  if(error){setTeam({state:"error",error:error.message});return}
  if(!me){setTeam({state:"none"});return}
  const{data:role}=await supabase.from("app_roles").select("role,label,sections,can_manage_team").eq("role",me.role).maybeSingle();
  const pid=personFor(me,sessionEmailKey);if(pid&&!OW[pid]){const nm=me.name||pid;OW[pid]={label:nm,short:nm.slice(0,1).toUpperCase(),color:"#86909A"}}
  setTeam({state:"ok",me,role:role||{role:me.role,sections:[]}});
},[sessionEmailKey]);
useEffect(()=>{loadTeam()},[loadTeam]);
useEffect(()=>{
  if(!sessionEmailKey)return;
  const person=team.state==="ok"?personFor(team.me,sessionEmailKey):team.state==="no-table"?ALLOWED_EMAILS[sessionEmailKey]:null;
  if(!person)return;
  if(!OW[person]){const nm=team.me?.name||person;OW[person]={label:nm,short:nm.slice(0,1).toUpperCase(),color:"#86909A"}}
  setCurrentUser(person);setOwnerFilter(f=>person!=="dylan"&&person!=="hendra"?"all":f&&f!=="all"&&f!==person&&OW[f]?f:person);localStorage.setItem("tenplus_user",person);
},[team,sessionEmailKey]);
const myRole=team.state==="ok"?team.role:null;
useEffect(()=>{if(!myRole)return;const layer=activeTab==="powerman"?pdNav?.layer:null;if(canOpen(myRole,activeTab,layer))return;const f=firstOpenTab(myRole);if(!f)return;setActiveTab(f.tab);if(f.layer)setJacuzziNav({layer:f.layer,_t:Date.now()})},[myRole,activeTab,pdNav?.layer]);

const mailWho=session?.user?.email&&(team.state==="ok"||ALLOWED_EMAILS[normEmail(session.user.email)])?session.user.email:null;
useEffect(()=>{if(!mailWho)return;return startMailPrefetch();},[mailWho]);

const signInWithGoogle=()=>supabase.auth.signInWithOAuth({
  provider:"google",
  options:{redirectTo:window.location.origin,queryParams:{prompt:"select_account"}},
});
const signOut=()=>{stopMailPrefetch();supabase.auth.signOut();setCurrentUser(null);localStorage.removeItem("tenplus_user");};

if(!authReady)return(
  <div style={{background:C.bg,color:C.text,minHeight:"100vh",fontFamily:"'Inter','Inter',system-ui,sans-serif",display:"flex",alignItems:"center",justifyContent:"center"}}>
    <div style={{fontSize:14.5,color:C.muted}}>Loading…</div>
  </div>
);

const sessionEmail=session?.user?.email||null;
if(session&&team.state==="loading")return <div style={{background:C.bg,minHeight:"100vh"}}/>;
const isAllowed=!!sessionEmail&&(team.state==="ok"||(team.state==="no-table"&&!!ALLOWED_EMAILS[normEmail(sessionEmail)]));

if(!session||!isAllowed){
  const denied=session&&!isAllowed;
  return(<div style={{background:C.bg,color:C.text,minHeight:"100vh",fontFamily:"'Inter','Inter',system-ui,sans-serif",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:32}}>
    <link href="https://fonts.googleapis.com/css2?family=Inter:opsz,wght@9..144,400;9..144,500;9..144,600;9..144,700;9..144,800&family=JetBrains+Mono:wght@400;500;600&family=Inter:wght@300;400;500;600;700;800&display=swap" rel="stylesheet"/>
    <div style={{textAlign:"center",display:"flex",flexDirection:"column",alignItems:"center",gap:16}}>
      <Wordmark size={36} color={C.mode==="light"?"#044368":"#E2F74B"}/>
      <div style={{fontFamily: "inherit",fontSize:26,fontWeight: 800,letterSpacing:"-0.01em"}}>
        {denied?"Access denied":"Sign in to TenPlus"}
      </div>
      {denied&&<div style={{fontSize:14.5,color:C.muted,maxWidth:280,textAlign:"center",lineHeight:1.5}}>
        {sessionEmail} isn't on the TenPlus team.<br/>Ask Dylan to add it (his initial at the top right › Team &amp; access), or sign in with another email.
      </div>}
    </div>
    {!denied&&<div style={{display:"grid",gap:14,justifyItems:"center",marginTop:-12}}>
      <PasswordSignIn colors={{text:C.text,muted:C.muted,field:C.inputBg||C.card,border:C.border,accent:C.accent,accentOn:C.accentOn,error:C.rose||C.red}}/>
      <div style={{color:C.muted,fontSize:13}}>or</div>
    </div>}
    <button onClick={denied?()=>supabase.auth.signOut().then(signInWithGoogle):signInWithGoogle}
      style={{display:"flex",alignItems:"center",gap:10,padding:"12px 24px",background:"#fff",color:"#1f1f1f",border:"1px solid #ddd",borderRadius:8,cursor:"pointer",fontSize:14,fontWeight:600,boxShadow:"0 1px 4px rgba(0,0,0,0.15)"}}>
      <svg width="18" height="18" viewBox="0 0 18 18"><path d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.717v2.258h2.908c1.702-1.567 2.684-3.875 2.684-6.615z" fill="#4285F4"/><path d="M9 18c2.43 0 4.467-.806 5.956-2.184l-2.908-2.258c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z" fill="#34A853"/><path d="M3.964 10.707A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.707V4.961H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.039l3.007-2.332z" fill="#FBBC05"/><path d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.961L3.964 6.293C4.672 4.166 6.656 3.58 9 3.58z" fill="#EA4335"/></svg>
      {denied?"Try a different account":"Sign in with Google"}
    </button>
  </div>);
}

if(new URLSearchParams(window.location.search).get("popout")==="ge-chart"){
  return(<div style={{background:C.bg,color:C.text,minHeight:"100vh",fontFamily:"'Inter','Inter',system-ui,sans-serif",fontSize:14.5}}>
    <link href="https://fonts.googleapis.com/css2?family=Inter:opsz,wght@9..144,400;9..144,500;9..144,600;9..144,700;9..144,800&family=JetBrains+Mono:wght@400;500;600&family=Inter:wght@300;400;500;600;700;800&display=swap" rel="stylesheet"/>
    <GrowthEngine C={C} supabase={supabase} chartOnly/>
  </div>);
}

return(<div style={{background:C.bg,color:C.text,minHeight:"100vh",fontFamily:"'Inter','Inter',system-ui,sans-serif",fontSize:14.5,display:"flex",flexDirection:"row"}}>
<link href="https://fonts.googleapis.com/css2?family=Inter:opsz,wght@9..144,400;9..144,500;9..144,600;9..144,700;9..144,800&family=JetBrains+Mono:wght@400;500;600&family=Inter:wght@300;400;500;600;700;800&display=swap" rel="stylesheet"/>
<div style={{flex:1,display:"flex",flexDirection:"column",minWidth:0}}>
<div ref={headerRef} className="tn-sticky">
<TopNav C={C} role={myRole} activeTab={activeTab} setActiveTab={setActiveTab} activeView={activeView} setActiveView={setActiveView} pdNav={pdNav} setJacuzziNav={setJacuzziNav}
  subRight={activeTab==="timeline"?<div style={{flex:"none"}}>
    <FilterPopover
      C={C} bG={bG}
      filter={filter} setFilter={setFilter}
      ownerFilter={ownerFilter} setOwnerFilter={setOwnerFilter}
      showDone={showDone} setShowDone={setShowDone}
      hasDoneWorkstreams={doneWorkstreams.size>0}
      workstreams={WS}
      workstreamOrder={WO}
      counts={{thisWk,inProg,overdue}}
    />
  </div>:null}
  right={<>

    {}
    {(()=>{const pd=resolveProductionDate({targetDate:prodTargetDate,tasks,targets})?.date;if(!pd)return null;const days=Math.ceil((pd-Date.now())/DAY);
      return <button onClick={()=>{setActiveTab("timeline");setActiveView("gantt");openRun1Inbound()}} title={`Run 1 production date${prodTentative?` — ${tentativeNote(copackerName)}`:""} — open the Gantt's Run 1 inbound chart`} className="status-pill" style={{cursor:"pointer",font:"inherit"}}>
        <div className="status-dot" style={{background:riskCount>0?"var(--rose)":"var(--green-ok)"}}/>Run 1 · {fmtS(pd)}{prodTentative&&<span style={{color:"var(--amber)",fontWeight:700}}>&nbsp;tentative</span>} · {days>0?`${days} day${days===1?"":"s"}`:days===0?"today":"done"}
      </button>})()}
    {blkdC>0&&<button onClick={()=>{setActiveTab("timeline");setActiveView("list");setFilter("blocked")}} title="Show blocked projects" style={{fontSize:13,fontWeight:700,color:"var(--rose)",background:filter==="blocked"?"rgba(226,247,75,0.20)":"rgba(226,247,75,0.12)",border:"1px solid rgba(226,247,75,0.3)",padding:"4px 10px",borderRadius:999,cursor:"pointer"}}>{blkdC} blocked</button>}
    {staleCount>0&&<button onClick={()=>{setActiveTab("timeline");setActiveView("formula")}} title="Work invalidated by a reformulation" style={{fontSize:13,fontWeight:700,color:"var(--rose)",background:activeView==="formula"?"rgba(226,247,75,0.20)":"rgba(226,247,75,0.12)",border:"1px solid rgba(226,247,75,0.3)",padding:"4px 10px",borderRadius:999,cursor:"pointer"}}>⚗ {staleCount} to redo</button>}
    {riskCount>0&&<button onClick={()=>{setActiveTab("timeline");setActiveView("gantt");openRun1Inbound()}} title="Supply orders that can't land in time — open the Gantt's Run 1 inbound chart" style={{fontSize:13,fontWeight:700,color:"var(--rose)",background:"rgba(226,247,75,0.10)",border:"1px solid rgba(226,247,75,0.45)",padding:"4px 10px",borderRadius:999,cursor:"pointer",animation:"pulse 2s infinite"}}>⚠ {riskCount} risk{riskCount>1?"s":""}</button>}
    {saveError&&<button onClick={()=>saveDoc()} title={"Not saved — "+saveError+" (click to retry)"} style={{fontSize:13,fontWeight:700,color:"#fff",background:"var(--rose)",border:"none",padding:"4px 10px",borderRadius:999,cursor:"pointer"}}>⚠ Not saved</button>}
    {!saveError&&syncing&&<span className="tv-saving" style={{fontSize:12.5,color:"var(--text2, #B8C0C8)"}} title="Saving your Gantt changes">Saving…</span>}
    {!saveError&&!syncing&&loaded&&<span style={{fontSize:12.5,color:"var(--text2, #B8C0C8)",opacity:0.75}} title="Your Gantt changes are saved">✓ Saved</span>}
    {currentUser&&<NotificationsBell user={currentUser} supabase={supabase} C={C} onNavigate={({tab,pieceId,taskId})=>{setActiveTab(tab||"powerman");if(pieceId)setJacuzziNav({layer:"marketing",marketingSub:"content",openCardId:pieceId,_t:Date.now()});if(taskId){setActiveView("list");setEditId(taskId)}}}/>}
    <button onClick={()=>setLightMode(p=>!p)} className="moon-btn" aria-label="theme" title={lightMode?"Switch to dark":"Switch to light"}>
      {lightMode
        ? <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="3" stroke="currentColor" strokeWidth="1.4" fill="currentColor" fillOpacity="0.2"/><g stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.4 1.4M11.6 11.6L13 13M3 13l1.4-1.4M11.6 4.4L13 3"/></g></svg>
        : <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M13 9.5A5.5 5.5 0 1 1 6.5 3a4.5 4.5 0 0 0 6.5 6.5z" stroke="currentColor" strokeWidth="1.3" fill="currentColor" fillOpacity="0.15"/></svg>}
    </button>
    <UserMenu currentUser={currentUser} ownerMap={OW} C={C} onSignOut={signOut} onTeam={canManageTeam(myRole)?()=>setTeamOpen(true):null}/>
    {teamOpen&&<TeamAccess C={C} supabase={supabase} me={team.me} onClose={()=>{setTeamOpen(false);loadTeam()}}/>}
    <button onClick={()=>setMenuOpen(true)} style={{background:"none",border:"none",cursor:"pointer",color:C.muted,padding:"2px 4px",lineHeight:1,display:"flex",flexDirection:"column",gap:3}} title="Menu"><div style={{width:14,height:2,background:C.muted,borderRadius:1}}/><div style={{width:14,height:2,background:C.muted,borderRadius:1}}/><div style={{width:14,height:2,background:C.muted,borderRadius:1}}/></button>
  </>}/>

</div>


{activeTab==="powerman"&&<Jacuzzi
  C={C}
  supabase={supabase}
  navTarget={jacuzziNav}
  onNavChange={setPdNav}
  currentUser={currentUser}

  fcStartDate={(targets.find(t=>t.name==="FC Campaign Official Start Date")||{}).date || d(6,15)}
  EventTrackerComponent={<EventTracker C={C} supabase={supabase}/>}
  SupplyChainComponent={<SupplyChain C={C} supabase={supabase} currentUser={currentUser} ganttTasks={tasks} onCreateGanttTask={createBacklogTask} onAddSubtask={addSubtaskToTask} onSetTaskStatus={(id,s)=>updateTask(id,{s})}/>}
  RnDComponent={<RnDLab C={C} supabase={supabase} tasks={tasks} setTasks={setTasks} formula={formula} setFormula={setFormula}/>}
/>}

{activeTab==="mail"&&<div className="tv-enter" style={PAGE}><Mail C={C}/></div>}
<ComposeDock C={C}/>
{activeTab==="drive"&&<div className="tv-enter" style={{...PAGE,padding:"20px 24px"}}><DriveBrowser C={C}/></div>}
{activeTab==="resources"&&<div className="tv-enter" style={{...PAGE,padding:"20px 24px"}}><Resources C={C} currentUser={currentUser}/></div>}
{activeTab==="whatsnew"&&<div className="tv-enter" style={PAGE}><WhatsNew C={C}/></div>}
{activeTab==="changes"&&<div className="tv-enter" style={PAGE}><ChangeRequests C={C} supabase={supabase} currentUser={currentUser}/></div>}
{activeTab==="thisweek"&&<CompanyDashboard C={C} supabase={supabase} currentUser={currentUser} tasks={tasks} targets={targets} prodTargetDate={prodTargetDate} prodTentative={prodTentative} copackerName={copackerName} goTo={(tab,target)=>{setActiveTab(tab);if(tab==="powerman"&&target)setJacuzziNav({...target,_t:Date.now()});if(tab==="timeline"&&target?.view)setActiveView(target.view);if(tab==="timeline"&&target?.task)setEditId(target.task);}}/>}

{activeTab==="timeline"&&activeView==="list"&&<div className="tv-enter" style={PAGE}><AlarmsBand C={C} supabase={supabase} currentUser={currentUser} viewer={ownerFilter} tasks={tasks} targets={targets} prodTargetDate={prodTargetDate} prodTentative={prodTentative} copackerName={copackerName} runOverrides={runOverrides} suppliers={suppliers} orderedVendors={orderedVendors} leadRisks={LEAD_RISKS} goTo={(tab,target)=>{setActiveTab(tab);if(tab==="powerman"&&target)setJacuzziNav({...target,_t:Date.now()});if(tab==="timeline"&&target?.view)setActiveView(target.view);if(tab==="timeline"&&target?.task)setEditId(target.task);}}/><TaskAgenda C={C} ws={WS} me={currentUser} work={taskWork.work} tasks={agendaTasks} viewer={ownerFilter} onEdit={id=>{setEditId(id);setSelected(null)}} onAdd={group=>setAdding({ws:currentUser==="hendra"?"product":"brand",initial:addDefaults(group)})} allTasks={tasks} people={ownerFilter==="dylan"||ownerFilter==="hendra"?[ownerFilter]:PEOPLE} capacity={taskCapacity} onSetCapacity={(who,hours)=>{const next={...taskCapacity};if(hours==null)delete next[who];else next[who]=hours;setTaskCapacity(next);supabase.from("settings").upsert({key:CAPACITY_SETTING,value:JSON.stringify(next)},{onConflict:"key"}).then(({error})=>{if(error)console.error("task_capacity:",error.message)});}} onPatch={(id,patch)=>updateTask(id,patch)} onDelete={id=>deleteTask(id)} onRestore={task=>{pendingDeletes.current.delete(task.id);setTasks(p=>p.some(x=>x.id===task.id)?p.map(x=>x.id===task.id?stampRev(task):x):[...p,stampRev(task)])}} onSetStatus={(id,st)=>updateTask(id,{s:st})} onToggleSubtask={(id,idx)=>updateTask(id,{n:toggleCheck(tasks.find(t=>t.id===id)?.n,idx)})}/></div>}
{activeTab==="timeline"&&activeView==="formula"&&<div className="tv-enter" style={PAGE}><FormulaGate C={C} tasks={tasks} formula={formula} onSetFormula={setFormula} onSetTasks={setTasks} onEditTask={id=>{setEditId(id);setSelected(null)}}/></div>}
{activeTab==="timeline"&&activeView==="done"&&<div className="tv-enter" style={PAGE}><DoneRecap C={C} tasks={tasks} ws={WS} summaryApi={doneSummaryApi} loadPosts={loadPostedContent} currentUser={currentUser} onToggle={(id,idx)=>updateTask(id,{n:toggleCheck(tasks.find(t=>t.id===id)?.n,idx)})} onEdit={id=>{setEditId(id);setSelected(null)}} onOpenList={()=>setActiveView("list")}/></div>}
{activeTab==="timeline"&&activeView==="gantt"&&<Run1InboundSection supabase={supabase}/>}
{activeTab==="timeline"&&activeView==="gantt"&&ganttStyle!=="classic"&&<GanttDirections style={ganttStyle} onChange={setGanttStyle}
  views={gdViews} doneViews={gdDone} today={gdToday} ws={gdWs} wsOrder={WO}
  prod={(()=>{const pd=resolveProductionDate({targetDate:prodTargetDate,tasks,targets})?.date;return pd?dayOf(pd):null})()}
  onOpen={id=>{setSelected(null);setEditId(id)}} onAdd={()=>setAdding("product")}/>}
{classicGantt&&<GanttStyleSwitch style={ganttStyle} onChange={setGanttStyle} compact/>}
{classicGantt&&<div style={{display:"flex",height:"calc(100vh - "+(headerH+52)+"px)"}}>
<div ref={namesRef} onScroll={onNamesScroll} style={{width:NW,flexShrink:0,borderRight:"1px solid "+C.border,overflowY:"auto",scrollbarWidth:"none"}}>
<div style={{height:22,borderBottom:"1px solid "+C.border}}/>
{WO.map(wsKey=>{if(doneWorkstreams.has(wsKey)&&!showDone)return null;const h=wsHealth[wsKey];const isCollapsed=collapsed.has(wsKey);const wsTasks=grouped[wsKey]||[];const cnt=wsTasks.length;return(
<div key={wsKey}>
<div style={{height:22,padding:"0 12px",display:"flex",alignItems:"center",justifyContent:"space-between",fontSize:12,fontWeight:700,color:WS[wsKey].color,background:"rgba(255,255,255,0.015)",borderBottom:"1px solid "+C.border,cursor:"pointer",userSelect:"none"}} onClick={()=>toggleCollapse(wsKey)}>
  <div style={{display:"flex",alignItems:"center",gap:4}}>
    {cnt>0&&<span style={{fontSize:12,opacity:0.7,transition:"transform 0.15s",display:"inline-block",transform:isCollapsed?"rotate(-90deg)":"rotate(0deg)"}}>▼</span>}
    <span>{WS[wsKey].label}</span>
    {isCollapsed&&cnt>0&&<span style={{fontSize:7,fontWeight:600,color:WS[wsKey].color,opacity:0.6}}>({cnt})</span>}
    {!isCollapsed&&(()=>{const tot=wsTotalDur(wsKey,tasks);return tot?<span style={{fontSize:7,fontWeight:600,color:WS[wsKey].color,opacity:0.5,marginLeft:3}}>{tot}</span>:null})()}
  </div>
  <div style={{display:"flex",alignItems:"center",gap:5}}>
    <button onClick={e=>{e.stopPropagation();setAdding(wsKey)}} style={{background:"none",border:"none",color:WS[wsKey].color,cursor:"pointer",fontSize:14.5,padding:0,lineHeight:1}}>+</button>
  </div>
</div>
{!isCollapsed&&wsTasks.map(task=>(
<NF key={task.id} notes={task.n} taskId={task.id} onToggle={(id,idx)=>updateTask(id,{n:toggleCheck(tasks.find(t=>t.id===id)?.n,idx)})}>
<div style={{height:RH,display:"flex",alignItems:"center",padding:"0 4px",gap:4,borderBottom:"1px solid "+C.border,cursor:"pointer",background:selected===task.id?C.cardHover:"transparent"}} onClick={()=>setSelected(selected===task.id?null:task.id)} onDoubleClick={()=>{setEditId(task.id);setSelected(null)}}>
<button onClick={e=>{e.stopPropagation();cycleStatus(task.id)}} title={"Status: "+STATUS[task.s||"todo"].label+" (click to cycle)"} style={{background:"none",border:"none",cursor:"pointer",padding:0,lineHeight:1,flexShrink:0}}><SB status={task.s||"todo"} size={13}/></button>
<OB owner={task.o||""}/>
<span style={{fontSize:12,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",flex:1,color:(task.s||"todo")==="done"?C.muted:(task.crit?C.cream:C.text),opacity:(task.s||"todo")==="done"?0.55:1,fontWeight:task.crit?600:400}}>{task.name}</span>
</div></NF>))}
</div>);})}
</div>

<div ref={scrollRef} onScroll={onScroll} style={{flex:1,overflow:"auto"}}>
<div style={{width:TWK*CW+tlPad,position:"relative"}}>
{}
{months.map(m=><div key={"mg"+m.week} style={{position:"absolute",left:m.x,top:0,bottom:0,width:1,background:C.borderLight,zIndex:0,pointerEvents:"none"}}/>)}
{}
<div style={{position:"absolute",left:todayPx-1,top:0,bottom:0,width:2,background:C.accent,opacity:0.5,zIndex:4,pointerEvents:"none"}}/>
<div style={{height:22,position:"sticky",top:0,background:C.bg,zIndex:5,borderBottom:"1px solid "+C.border}}>
  {months.map((m,i)=>{const nx=i<months.length-1?months[i+1].x:TWK*CW;return <div key={"ml"+m.week} style={{position:"absolute",left:m.x,width:nx-m.x,height:22,display:"flex",alignItems:"center",justifyContent:"center",fontSize:12,fontWeight:700,color:C.muted}}>{m.label.toUpperCase()}</div>})}
  {}
  {months.map(m=><div key={"mt"+m.week} style={{position:"absolute",left:m.x,bottom:0,width:1,height:8,background:C.muted,pointerEvents:"none"}}/>)}
  {}
  <div style={{position:"absolute",left:todayPx,top:4,zIndex:7,pointerEvents:"none",transform:"translateX(-50%)",background:C.accent,color:C.bg,fontSize:12,fontWeight:700,padding:"1px 5px",borderRadius:3,whiteSpace:"nowrap"}}>{fmtS(today)}</div>
</div>
{}
<svg style={{position:"absolute",left:0,top:0,width:TWK*CW,height:taskLayout.totalHeight,pointerEvents:"none",zIndex:6,overflow:"visible"}}>
  <defs>
    <marker id="depArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
      <path d="M0,0 L10,5 L0,10 z" fill={C.muted}/>
    </marker>
  </defs>
  {tasks.flatMap(t=>(t.deps||[]).map(depId=>{const from=taskLayout.pos[depId],to=taskLayout.pos[t.id];if(!from||!to)return null;const fx=from.endX,fy=from.y,tx=to.startX,ty=to.y;const midX=Math.max(fx+8,tx-8);const d=`M${fx},${fy} L${midX},${fy} L${midX},${ty} L${tx-4},${ty}`;return <path key={t.id+"-"+depId} d={d} stroke={C.muted} strokeWidth={1} fill="none" strokeDasharray="3,3" opacity={0.6} markerEnd="url(#depArrow)"/>;}))}
</svg>
{WO.map(wsKey=>{if(doneWorkstreams.has(wsKey)&&!showDone)return null;const wsC=WS[wsKey].color;const isCollapsed=collapsed.has(wsKey);const wsTasks=grouped[wsKey]||[];return <div key={wsKey}>
<div style={{height:22,borderBottom:"1px solid "+C.border,background:C.card+"80",position:"relative",overflow:"visible"}}>
  {targets.filter(tg=>tg.ws===wsKey).map(tg=>{const tx=wk(tg.date)*CW+CW/2;const tc=WS[wsKey].color;const dL=Math.round((tg.date-today)/DAY);const sc=dL<0?"#FF6B6B":dL<=14?"#FFB347":tc;return <div key={tg.id} title={tg.name+" · "+fmtS(tg.date)} onClick={()=>setEditTarget(tg.id)} style={{position:"absolute",left:tx-7,top:3,width:14,height:14,transform:"rotate(45deg)",background:sc,opacity:0.9,cursor:"pointer",zIndex:5,border:"2px solid "+sc+"80"}}><div style={{position:"absolute",top:"50%",left:"50%",transform:"translate(-50%,-50%) rotate(-45deg)",fontSize:7,fontWeight:800,color:"#000",whiteSpace:"nowrap",letterSpacing:"-0.02em"}}>{Math.abs(dL)}d</div></div>;})}
</div>
{!isCollapsed&&wsTasks.map(task=>{const sw=wk(task.start),ew=wk(task.end);const bl=Math.round((task.start-TS)/WEEK*CW);const bw=Math.max(2,Math.round((task.end-task.start)/WEEK*CW));const isDone=(task.s||"todo")==="done",isOD=!isDone&&task.end<today,isBlk=(task.s||"todo")==="blocked",isAct=(task.s||"todo")==="in_progress";const barC=isDone?C.greenDim:isBlk?C.red+"50":isOD?wsC+"70":isAct?wsC+"55":wsC+"30";const borC=isDone?C.green+"60":isBlk?C.red+"70":isOD?wsC+"80":isAct?wsC+"90":wsC+"45";
return <NF key={task.id} notes={task.n} dir="down" taskId={task.id} onToggle={(id,idx)=>updateTask(id,{n:toggleCheck(tasks.find(t=>t.id===id)?.n,idx)})}><div style={{height:RH,position:"relative",borderBottom:"1px solid "+C.border}}>
{task.ms
  ?(()=>{const daysAway=Math.round((task.end-today)/DAY);return <div onDoubleClick={()=>{setEditId(task.id);setSelected(null)}} onClick={()=>setSelected(selected===task.id?null:task.id)} style={{position:"absolute",top:RH/2-(RH-14)/2,left:sw*CW+CW/2-(RH-14)/2,width:RH-14,height:RH-14,transform:"rotate(45deg)",cursor:"pointer",zIndex:3,background:isDone?`linear-gradient(135deg, ${C.greenDim}, ${C.green})`:`linear-gradient(135deg, ${wsC}, ${wsC}cc)`,border:"1.5px solid "+C.cream,boxShadow:`0 2px 8px ${wsC}40`}}><div style={{position:"absolute",top:"50%",left:"50%",transform:"translate(-50%,-50%) rotate(-45deg)",fontSize:7,fontWeight:800,color:"#fff",whiteSpace:"nowrap",letterSpacing:"-0.02em",fontFamily:"'JetBrains Mono', monospace"}}>{daysAway<0?Math.abs(daysAway)+"d":daysAway+"d"}</div></div>})()
  :<div className="tv-bar" data-task={task.id} onMouseDown={e=>handleDrag(e,task.id,"move")} onDoubleClick={()=>{setEditId(task.id);setSelected(null)}} style={{position:"absolute",top:5,height:RH-10,borderRadius:4,left:bl,width:bw,cursor:"grab",zIndex:3,background:barC,boxShadow:"inset 0 0 0 1px "+borC}}>
<div onMouseDown={e=>handleDrag(e,task.id,"start")} style={{position:"absolute",left:0,top:0,bottom:0,width:6,cursor:"ew-resize"}}/>
<div onMouseDown={e=>handleDrag(e,task.id,"end")} style={{position:"absolute",right:0,top:0,bottom:0,width:6,cursor:"ew-resize"}}/>
<div style={{position:"absolute",left:0,top:0,bottom:0,width:3,borderRadius:"3px 0 0 3px",background:wsC,opacity:0.9}}/>
{task.event&&<div style={{position:"absolute",left:bw>90?bw+6:bw+6,top:0,lineHeight:(RH-10)+"px",fontSize:12,color:C.text2,whiteSpace:"nowrap",pointerEvents:"none"}}>{bw>90?"":task.name+" · "}{fmtS(task.start)}{task.end-task.start>DAY?"–"+fmtS(task.end-DAY):""}</div>}
{bw>90&&<div style={{padding:"0 8px 0 10px",fontSize:12,color:"#fff",lineHeight:(RH-12)+"px",overflow:"hidden",whiteSpace:"nowrap",textOverflow:"ellipsis",fontWeight:600,letterSpacing:"0.01em",textShadow:"0 1px 2px rgba(0,0,0,0.4)"}}>{task.name}{(()=>{const p=taskPct(task.n);return p>0&&!isDone?<span style={{marginLeft:5,opacity:0.85,fontFamily:"'JetBrains Mono',monospace",fontSize:12}}>{p}%</span>:null})()}</div>}
{(()=>{const p=isDone?100:taskPct(task.n);return p>0?<div style={{position:"absolute",bottom:0,left:3,right:0,height:4,background:"rgba(0,0,0,0.3)",borderRadius:"0 0 2px 0",zIndex:4}}>
  <div style={{position:"absolute",left:0,top:0,bottom:0,width:p+"%",background:isDone?C.green:wsC,opacity:0.75,borderRadius:"0 0 2px 0",transition:"width 0.2s"}}/>
</div>:null})()}
{(task.milestone_ids||[]).length>0&&(()=>{const lnkd=targets.filter(tg=>(task.milestone_ids||[]).includes(tg.id));if(!lnkd.length)return null;return<div style={{position:"absolute",top:2,right:3,display:"flex",gap:2,zIndex:5,pointerEvents:"none"}}>{lnkd.map(tg=>{const dL=Math.round((tg.date-today)/DAY);const mc=dL<0?"#FF6B6B":dL<=14?"#FFB347":wsC;return<div key={tg.id} title={"→ "+tg.name+(dL<0?" (overdue)":dL===0?" (today)":" · "+dL+"d")} style={{width:7,height:7,transform:"rotate(45deg)",background:mc,opacity:0.95,flexShrink:0,border:"1px solid "+mc+"80"}}/>;})} </div>;})()}
</div>}</div></NF>})}
</div>})}
</div></div></div>}

{classicGantt&&selected&&!editId&&!adding&&(()=>{const task=tasks.find(t=>t.id===selected);if(!task)return null;const ws=WS[task.ws],st=STATUS[task.s||"todo"],ow=OW[task.o||""];const depT=task.deps.map(id=>tasks.find(t=>t.id===id)).filter(Boolean);const blk=tasks.filter(t=>t.deps.includes(task.id));
const cascade=(id,vis=new Set())=>{if(vis.has(id))return[];vis.add(id);return tasks.filter(t=>t.deps.includes(id)).flatMap(t=>[t,...cascade(t.id,new Set(vis))]);};
const cs=(task.s||"todo")==="blocked"?cascade(task.id):[];
return <div style={{position:"fixed",bottom:0,left:0,right:0,background:C.card,borderTop:"2px solid "+ws.color,padding:"10px 16px",zIndex:10,display:"flex",gap:16,alignItems:"flex-start",fontSize:13}}>
<div style={{flex:1,minWidth:0}}>
<div style={{display:"flex",alignItems:"center",gap:6,marginBottom:2}}><SB status={task.s||"todo"} size={13}/><span style={{fontWeight:700,color:ws.color}}>{task.name}</span><OB owner={task.o||""} size={10}/></div>
<div style={{color:C.muted}}>{fmtS(task.start)} → {fmtS(task.end)} · {st.label}{task.crit&&<span style={{color:C.accent,fontWeight:600,marginLeft:6}}>Critical</span>}</div>
{(task.s||"todo")==="blocked"&&<div data-blocked-note style={{marginTop:3,fontSize:12.5,color:"#FF6B6B",fontWeight:700}}>⛔ {task.bn?"Blocked by: "+task.bn:"Blocked"}</div>}
{task.n&&<div style={{color:C.muted,marginTop:3,fontSize:12,lineHeight:1.4,maxWidth:400}}>{(()=>{let ci=0;return task.n.split("\n").map((line,i)=>{const t2=line.trim();const isU=/^□\s/.test(t2),isC=/^[☑✓✅]\s/.test(t2);if(isU||isC){const idx=ci;ci++;const sp=splitSub(t2.replace(/^[□☑✓✅]\s*/,""));const txt=sp.text+(sp.due?" 📅 "+sp.due:"");return <div key={i} style={{display:"flex",alignItems:"flex-start",gap:4,cursor:"pointer"}} onClick={e=>{e.stopPropagation();updateTask(task.id,{n:toggleCheck(task.n,idx)})}}><span style={{color:isC?C.green:"#8A8A8A"}}>{isC?"☑":"☐"}</span><span style={{textDecoration:isC?"line-through":"none"}}>{txt}</span>{sp.owner&&<span style={{fontSize:11.5,fontWeight:700,padding:"0 6px",borderRadius:8,border:"1px solid "+C.borderLight,color:C.text,flexShrink:0}}>{sp.owner==="hendra"?"Hendra":"Dylan"}</span>}</div>}return <div key={i}>{line}</div>})})()}</div>}
{cs.length>0&&<div style={{marginTop:4,fontSize:12,color:"#FF6B6B"}}>↓ Blocking {cs.length} downstream: {cs.slice(0,3).map(x=>x.name.split(" ").slice(0,3).join(" ")).join(" → ")}{cs.length>3?"...":""}</div>}
{(task.linked_content_ids||[]).length>0&&(()=>{const lc=(allContent||[]).filter(c=>(task.linked_content_ids||[]).includes(c.id));if(!lc.length)return null;const posted=lc.filter(c=>c.status==="posted").length;const allDone=posted===lc.length;return <div style={{marginTop:4,fontSize:12,color:allDone?C.green:C.muted}}>{allDone?"\u2713":"\u25cb"} Content: {posted}/{lc.length} posted \u00b7 {lc.slice(0,4).map(c=>(c.short_id||"?")+(c.status==="posted"?"\u2713":"")).join(" ")}{lc.length>4?` +${lc.length-4}`:""}</div>;})()}
</div>
{depT.length>0&&<div style={{flexShrink:0}}><div style={{color:C.muted,fontWeight:600,marginBottom:2}}>Blocked by:</div>{depT.map(dd=><div key={dd.id} style={{color:(dd.s||"todo")==="done"?C.green:C.accent}}>{(dd.s||"todo")==="done"?"\u2713":"\u25CB"} {dd.name}</div>)}</div>}
{blk.length>0&&<div style={{flexShrink:0}}><div style={{color:C.muted,fontWeight:600,marginBottom:2}}>Blocks:</div>{blk.map(dd=><div key={dd.id} style={{color:C.muted}}>{dd.name}</div>)}</div>}
<button onClick={()=>{updateTask(task.id,{ms:!task.ms})}} title={task.ms?"Remove milestone":"Make milestone"} style={{...bG,padding:"4px 10px",flexShrink:0,color:task.ms?C.accent:C.muted,borderColor:task.ms?C.accent:C.borderLight}}>{task.ms?"◆ Milestone":"◇ Milestone"}</button>
<button onClick={()=>{setEditId(task.id);setSelected(null)}} style={{...bG,padding:"4px 10px",flexShrink:0}} title="Edit project">✎</button>
<button onClick={()=>setSelected(null)} style={{background:"none",border:"none",color:C.muted,cursor:"pointer",fontSize:13,flexShrink:0,padding:"4px 8px",border:"1px solid "+C.borderLight,borderRadius:3}}>×</button>
</div>})()}

{editId&&editTask&&<EM task={editTask} currentUser={currentUser} work={taskWork.work} workMissing={taskWork.missing} onWorkChange={taskWork.reload} allTasks={tasks} allTargets={targets} allContent={allContent} formulaLines={lineList(formula)} onSave={patch=>updateTask(editId,patch)} onDelete={()=>{deleteTask(editId);setEditId(null);setSelected(null)}} onClose={()=>setEditId(null)}/>}
{adding&&<AM currentUser={currentUser} wsKey={typeof adding==="string"?adding:adding.ws} initial={typeof adding==="string"?null:adding.initial} allTasks={tasks} defaultOwner={currentUser||"dylan"} formulaLines={lineList(formula)} onAdd={(wsK,data)=>addTask(wsK,data)} onClose={()=>setAdding(null)}/>}
{editTarget&&<EditTargetModal
  target={editTarget==="new"?null:targets.find(t=>t.id===editTarget)}
  isNew={editTarget==="new"}
  onSave={data=>editTarget==="new"?addTarget(data):updateTarget(editTarget,data)}
  onDelete={()=>deleteTarget(editTarget)}
  onClose={()=>setEditTarget(null)}
/>}

{menuOpen&&<>
  <div onClick={()=>setMenuOpen(false)} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.5)",zIndex:200}}/>
  <div style={{position:"fixed",left:0,top:0,bottom:0,width:300,background:C.card,borderRight:"1px solid "+C.border,zIndex:201,overflowY:"auto",padding:24}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:24}}>
      <span style={{fontSize:14.5,fontWeight:700,color:C.text}}>Menu</span>
      <button onClick={()=>setMenuOpen(false)} style={{background:"none",border:"none",color:C.muted,cursor:"pointer",fontSize:18,lineHeight:1}}>×</button>
    </div>
    <CompanyProfile C={C}/>
    <div style={{marginTop:24,paddingTop:20,borderTop:"1px solid "+C.border}}>
      {}
      <div style={{display:"flex",gap:0,background:C.bg,borderRadius:5,padding:2,marginBottom:14,border:"1px solid "+C.border}}>
        {[{k:"roadmap",l:"Automation"},{k:"notes",l:"Notes"},{k:"links",l:"Links"},{k:"recents",l:"Recents"}].map(t=>(
          <button key={t.k} onClick={()=>setMenuTab(t.k)} style={{flex:1,padding:"5px 8px",border:"none",borderRadius:3,cursor:"pointer",background:menuTab===t.k?C.accent:"transparent",color:menuTab===t.k?"#fff":C.muted,fontSize:12,fontWeight:menuTab===t.k?700:500,fontFamily:"inherit"}}>{t.l}</button>
        ))}
      </div>

      {menuTab==="roadmap"&&<RoadmapPanel roadmap={roadmap} setRoadmap={setRoadmap} C={C}/>}

      {menuTab==="notes"&&<div>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10}}>
          <div style={{fontSize:12,fontWeight:700,color:C.accent}}>Notes</div>
          <button onClick={()=>{const n={id:"note_"+Date.now(),title:"Untitled",body:""};setNotes(p=>[n,...p]);setActiveNote(n.id)}} style={{fontSize:12,fontWeight:600,background:C.accent,color:C.bg,border:"none",borderRadius:3,padding:"2px 8px",cursor:"pointer"}}>+ New</button>
        </div>
        {activeNote?(()=>{
          const n=notes.find(x=>x.id===activeNote);if(!n)return null;
          return <div>
            <div style={{display:"flex",alignItems:"center",gap:6,marginBottom:6}}>
              <button onClick={()=>setActiveNote(null)} style={{background:"none",border:"none",color:C.muted,cursor:"pointer",fontSize:16,padding:0,lineHeight:1}}>←</button>
              <input value={n.title} onChange={e=>setNotes(p=>p.map(x=>x.id===activeNote?{...x,title:e.target.value}:x))} style={{flex:1,background:"none",border:"none",borderBottom:"1px solid "+C.borderLight,color:C.text,fontSize:13.5,fontWeight:700,padding:"2px 4px",outline:"none",fontFamily:"inherit"}}/>
            </div>
            <textarea value={n.body} onChange={e=>setNotes(p=>p.map(x=>x.id===activeNote?{...x,body:e.target.value}:x))} placeholder="Write anything…" style={{width:"100%",minHeight:220,background:C.bg,border:"1px solid "+C.borderLight,borderRadius:6,color:C.text,fontSize:13,fontFamily:"inherit",padding:"10px 12px",outline:"none",resize:"vertical",boxSizing:"border-box",lineHeight:1.6}}/>
          </div>;
        })():(
          notes.length===0
            ? <div style={{fontSize:13,color:C.muted}}>No notes yet — hit + New to create one.</div>
            : notes.map(n=><div key={n.id} style={{display:"flex",alignItems:"center",gap:6,padding:"7px 10px",borderRadius:5,background:C.bg,marginBottom:5,cursor:"pointer"}} onClick={()=>setActiveNote(n.id)} onMouseEnter={e=>e.currentTarget.style.background=C.cardHover} onMouseLeave={e=>e.currentTarget.style.background=C.bg}>
                <div style={{flex:1,minWidth:0}}>
                  <div style={{fontSize:13,fontWeight:600,color:C.text,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{n.title||"Untitled"}</div>
                  {n.body&&<div style={{fontSize:12,color:C.muted,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",marginTop:1}}>{n.body.slice(0,60)}</div>}
                </div>
                <button onClick={e=>{e.stopPropagation();setNotes(p=>p.filter(x=>x.id!==n.id));if(activeNote===n.id)setActiveNote(null)}} style={{background:"none",border:"none",color:C.muted,cursor:"pointer",fontSize:14.5,opacity:0.4,flexShrink:0,padding:"0 2px"}} title="Delete note">✕</button>
              </div>)
        )}
      </div>}

      {menuTab==="links"&&<BrandLinksPanel supabase={supabase} C={C}/>}
      {menuTab==="recents"&&<BrandDocsPanel C={C} onOpenDriveTab={()=>{setMenuOpen(false);setActiveTab("drive")}}/>}
    </div>
  </div>
</>}

{}
<UpdatePrompt C={C}/>

{}
<HelpPanel C={C} pageKey={helpKey({activeTab,activeView,pdNav})}/>
{!copilotOpen&&<button onClick={()=>setCopilotOpen(true)} title="Ask TenPlus (⌘K)" style={{position:"fixed",right:18,bottom:18,zIndex:1499,width:48,height:48,borderRadius:"50%",border:"none",cursor:"pointer",background:"radial-gradient(circle at 30% 30%, #2E7DB5 0%, #044368 60%, #0B1F30 100%)",color:"#fff",fontSize:18,fontWeight:700,boxShadow:"0 6px 24px rgba(226,247,75,0.5), inset 0 0 0 1px rgba(255,255,255,0.15)",display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"inherit"}}>✦</button>}
<Copilot open={copilotOpen} onClose={()=>setCopilotOpen(false)} C={C} context={{
  tab: activeTab,
  view: activeView,
  user: currentUser,
  label: activeTab==="timeline" ? `Gantt · ${activeView}` : activeTab==="powerman" ? "TenPlus OS" : activeTab==="mail" ? "Mail" : activeTab==="drive" ? "Files" : activeTab==="resources" ? "Company Resources" : activeTab==="whatsnew" ? "What's New" : activeTab==="changes" ? "Change Requests" : activeTab,
}}/>

</div>
</div>
)}
