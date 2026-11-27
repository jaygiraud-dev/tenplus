import { useCallback, useEffect, useRef, useState } from "react";
import MailCompose from "../../components/mail/MailCompose";
import { mailCall } from "../../lib/mailApi";
import { authFetch } from "../../lib/authFetch";
import { replyInit } from "../../lib/mailbox";
import { htmlToText } from "../../lib/sanitizeHtml";
import { appendGanttTask, applyGanttOps, patchGanttTask } from "../../lib/ganttPatch";
import { buildTaskList, filterTasks, newGanttTask } from "../../lib/taskList";
import { voiceContext, resolveRecipient, spokenWaiting, spokenAgenda } from "../../lib/voice";
import { Sheet, TAP } from "./kit";

const parseJson = (raw) => { try { return typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return null; } };
const SILENCE_MS = 1800;

export function speak(text) {
  try {
    if (!text || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const u = new window.SpeechSynthesisUtterance(text);
    u.rate = 1.05;
    window.speechSynthesis.speak(u);
  } catch {  }
}
const primeSpeech = () => { try { const u = new window.SpeechSynthesisUtterance(""); u.volume = 0; window.speechSynthesis?.speak(u); } catch {  } };

export function MicButton({ C, onClick }) {
  return (
    <button onClick={onClick} aria-label="Talk — reply, email, add a task" title="Talk"
      style={{ position: "fixed", right: 16, bottom: "calc(max(env(safe-area-inset-bottom), 4px) + 74px)", zIndex: 95, width: 60, height: 60, borderRadius: "50%", border: "none",
        background: C.roseFill, color: "#fff", boxShadow: "0 8px 24px rgba(226,247,75,0.45)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", WebkitTapHighlightColor: "transparent" }}>
      <MicIcon size={28} />
    </button>
  );
}

export default function Voice({ C, supabase, me, onClose, onOpenThread, onOpenTask, onChanged }) {
  const SR = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
  const [phase, setPhase] = useState(SR ? "listening" : "typing");
  const [heard, setHeard] = useState("");
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [compose, setCompose] = useState(null);
  const rec = useRef(null);
  const final = useRef("");
  const latest = useRef("");
  const silence = useRef(null);
  const ctxP = useRef(null);
  const closed = useRef(false);

  const loadCtx = useCallback(() => {
    ctxP.current = Promise.all([
      mailCall("board").then((d) => d.rows || []).catch(() => []),
      supabase.from("tenplus").select("tasks").eq("id", 2).maybeSingle().then(({ data }) => { const d = parseJson(data?.tasks); return Array.isArray(d) ? d : d?.tasks || []; }),
      mailCall("boot").catch(() => null),
    ]).then(([board, gantt, boot]) => ({ board, gantt, boot }));
    return ctxP.current;
  }, [supabase]);

  const run = useCallback(async (transcript) => {
    const said = String(transcript || "").trim();
    if (!said) { setPhase(SR ? "error" : "typing"); setError("I didn't hear anything."); return; }
    setHeard(said);
    setPhase("thinking");
    try {
      const data = await (ctxP.current || loadCtx());
      const context = voiceContext({ board: data.board, gantt: data.gantt, me: me || "hendra" });
      const r = await authFetch("/.netlify/functions/voice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ transcript: said, context }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Voice failed (${r.status})`);
      const out = await carryOut(j.intent, { data, context });
      if (closed.current) return;
      setResult(out);
      setPhase("result");
      speak(out.say);
    } catch (e) {
      if (closed.current) return;
      setError(e.message || "Something went wrong.");
      setPhase("error");
      speak("Sorry, that didn't work.");
    }
  }, [SR, loadCtx, me]);   // eslint-disable-line react-hooks/exhaustive-deps

  const carryOut = async (it, { data, context }) => {
    const mine = [...new Set([...(data.boot?.me?.aliases || []), data.boot?.me?.email].filter(Boolean).map((e) => e.toLowerCase()))];
    const signature = data.boot?.me?.signature || "";
    const bodyHtml = (text) => String(text || "").split("\n").map((l) => `<div>${l.replace(/&/g, "&amp;").replace(/</g, "&lt;") || "<br>"}</div>`).join("");
    const saveDraft = async (init) => {
      const f = { to: init.to || "", cc: init.cc || "", bcc: "", subject: init.subject || "", html: init.html, text: htmlToText(init.html), threadId: init.threadId, inReplyTo: init.inReplyTo, references: init.references, attachments: [] };
      const r = await mailCall("draft_save", f);
      onChanged?.("mail");
      return { ...init, draftId: r.draftId, key: Date.now() };
    };
    const conv = (id) => context.conversations.find((c) => c.id === id);

    if (it.action === "reply") {
      const t = await mailCall("thread", { id: it.thread_id, peek: true });
      const last = t.messages[t.messages.length - 1];
      const draft = await saveDraft(replyInit(last, "reply", { mine, signature, lead: it.body }));
      const c = conv(it.thread_id);
      return { intent: it, title: `Reply to ${c?.person || c?.email || "them"}`, sub: draft.subject, text: it.body, draft,
        say: `${it.say || "Reply drafted."} It's in your drafts — tap Review and send when you're stopped.` };
    }
    if (it.action === "email") {
      const to = resolveRecipient(it.to, context.conversations);
      const sig = signature ? `<div><br></div><div class="gmail_signature">${signature}</div>` : "";
      const draft = await saveDraft({ to, subject: it.subject, html: `${bodyHtml(it.body)}${sig}` });
      return { intent: it, title: `New email${to ? ` to ${to.replace(/\s*<.*/, "")}` : ""}`, sub: it.subject, text: it.body, draft,
        note: to ? null : `Who's it to? I couldn't find “${it.to || "them"}” — add the address before you send.`,
        say: `${it.say || "Email drafted."} It's in your drafts${to ? "" : " — add who it goes to before you send"}.` };
    }
    if (it.action === "task") {
      const t = newGanttTask({ id: crypto.randomUUID(), name: it.task_name, due: it.due || null, owner: it.owner || me || "hendra", subtasks: it.subtasks });
      await appendGanttTask(supabase, t);
      onChanged?.("tasks");
      return { intent: it, title: "Task added", sub: t.name, lines: [it.due ? `Due ${new Date(it.due + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}` : "No date — in the backlog", ...it.subtasks.map((s) => `□ ${s}`)],
        undo: async () => { await applyGanttOps(supabase, { remove: [t.id] }); onChanged?.("tasks"); }, taskKey: "gantt:" + t.id,
        say: it.say || `Added: ${t.name}.` };
    }
    if (it.action === "done") {
      const t = data.gantt.find((x) => x.id === it.task_id);
      return { intent: it, title: "Mark this done?", sub: t?.name || "", confirm: async () => { await patchGanttTask(supabase, it.task_id, (x) => ({ ...x, s: "done" })); onChanged?.("tasks"); },
        say: `${it.say || ""} Tap Mark done to confirm.`.trim() };
    }
    if (it.action === "waiting") {
      const rows = (data.board || []).filter((r) => r.whose_turn === "us" && r.status !== "noise");
      return { intent: it, title: "Waiting on you", list: rows.map((r) => ({ label: `${r.counterpart_name || r.counterpart_email}${r.vendor_name ? ` · ${r.vendor_name}` : ""}`, sub: r.last_said, threadId: r.thread_id })), say: spokenWaiting(data.board) };
    }
    if (it.action === "agenda") {
      const items = filterTasks(buildTaskList({ gantt: data.gantt, board: data.board }), { me: me || "hendra", who: "me" });
      const due = items.filter((i) => i.group === "overdue" || i.group === "today");
      return { intent: it, title: "Overdue and today", list: due.map((i) => ({ label: i.title, sub: i.group === "overdue" ? "Overdue" : "Today", taskKey: i.key })), say: spokenAgenda(items) };
    }
    if (it.action === "open") {
      if (it.thread_id) { onOpenThread?.(it.thread_id); onClose(); }
      else if (it.task_id) { onOpenTask?.("gantt:" + it.task_id); onClose(); }
      return { intent: it, title: "Opening", say: it.say || "Opening it." };
    }
    return { intent: it, title: "Didn't catch that", say: it.say || "Sorry, I didn't get that.", retry: true };
  };

  const stop = () => { clearTimeout(silence.current); try { rec.current?.stop(); } catch {  } };
  const listen = useCallback(() => {
    if (!SR) { setPhase("typing"); return; }
    final.current = ""; latest.current = "";
    setHeard(""); setError(""); setResult(null);
    setPhase("listening");
    try {
      const r = new SR();
      r.lang = "en-US";
      r.interimResults = true;
      r.continuous = true;
      r.onresult = (e) => {
        let fin = "", interim = "";
        for (let i = 0; i < e.results.length; i++) (e.results[i].isFinal ? (fin += e.results[i][0].transcript) : (interim += e.results[i][0].transcript));
        final.current = fin;
        latest.current = (fin + " " + interim).trim();
        setHeard(latest.current);
        clearTimeout(silence.current);
        silence.current = setTimeout(() => { try { r.stop(); } catch {  } }, SILENCE_MS);
      };
      r.onerror = (e) => {
        if (e.error === "not-allowed" || e.error === "service-not-allowed") { setPhase("typing"); setError("The microphone isn't allowed here — use the keyboard's 🎤 instead."); }
      };
      r.onend = () => {
        if (closed.current) return;
        run((final.current || latest.current).trim());
      };
      rec.current = r;
      r.start();
    } catch { setPhase("typing"); }
  }, [SR, run]);

  useEffect(() => {
    primeSpeech();
    loadCtx();
    listen();
    return () => { closed.current = true; clearTimeout(silence.current); try { rec.current?.abort(); } catch {  } try { window.speechSynthesis?.cancel(); } catch {  } };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const again = () => { primeSpeech(); loadCtx(); if (SR) listen(); else { setPhase("typing"); setTyped(""); setResult(null); } };
  const close = () => { closed.current = true; stop(); onClose(); };

  const big = (primary) => ({ flex: 1, minHeight: TAP + 8, border: primary ? "none" : "1px solid " + C.border, background: primary ? C.text : C.inset, color: primary ? C.bg : C.text, borderRadius: 14, font: "inherit", fontSize: 16, fontWeight: 800, cursor: "pointer" });

  if (compose) {
    return <MailCompose key={compose.key} C={C} init={compose} sheet notify={(m) => speak(m)}
      onClose={() => { setCompose(null); onChanged?.("mail"); onClose(); }} onSent={() => { setCompose(null); onChanged?.("mail"); speak("Sent."); onClose(); }} />;
  }

  return (
    <Sheet C={C} title="Talk" label="Voice" onClose={close}>
      {(phase === "listening" || phase === "thinking") && (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 16, padding: "12px 0 8px" }}>
          <div className={phase === "listening" ? "pwa-mic-live" : undefined} style={{ width: 96, height: 96, borderRadius: "50%", background: phase === "listening" ? C.roseFill : C.inset, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>
            {phase === "listening" ? <MicIcon size={42} /> : <span className="tv-skel" style={{ width: 40, height: 40, borderRadius: "50%", display: "block", background: C.border }} />}
          </div>
          <div style={{ fontSize: 15, fontWeight: 800, color: C.text2 }}>{phase === "listening" ? "Listening…" : "Working it out…"}</div>
          <div aria-live="polite" style={{ minHeight: 48, fontSize: 18, lineHeight: 1.4, color: C.text, textAlign: "center", padding: "0 8px" }}>{heard || (phase === "listening" ? "Try: “Reply to Blake, the wire goes out Friday” · “Add a task: call Sully about pallets Thursday” · “What's waiting on me?”" : "")}</div>
          {phase === "listening" && <button onClick={stop} style={{ ...big(true), flex: "none", width: "100%" }}>Done talking</button>}
        </div>
      )}

      {phase === "typing" && (
        <form onSubmit={(e) => { e.preventDefault(); run(typed); }} style={{ display: "flex", flexDirection: "column", gap: 10, paddingTop: 4 }}>
          {error && <div style={{ fontSize: 14, color: C.amber }}>{error}</div>}
          <div style={{ fontSize: 14, color: C.text2 }}>Tap the 🎤 on your keyboard and talk, then Go.</div>
          <textarea autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} rows={3} aria-label="What to do"
            placeholder="Reply to Blake, the wire goes out Friday"
            style={{ width: "100%", boxSizing: "border-box", background: C.inset, border: "1px solid " + C.border, borderRadius: 12, color: C.text, font: "inherit", fontSize: 17, padding: 12, resize: "none" }} />
          <button type="submit" disabled={!typed.trim()} style={{ ...big(true), opacity: typed.trim() ? 1 : 0.5 }}>Go</button>
        </form>
      )}

      {phase === "error" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: "8px 0" }}>
          {heard && <div style={{ fontSize: 14, color: C.faint }}>You said: “{heard}”</div>}
          <div style={{ fontSize: 16, color: C.rose, fontWeight: 700 }}>{error}</div>
          <button onClick={again} style={big(true)}>Try again</button>
        </div>
      )}

      {phase === "result" && result && <Result C={C} r={result} heard={heard} big={big} again={again} close={close}
        onReview={() => setCompose(result.draft)} onOpenThread={(id) => { onOpenThread?.(id); close(); }} onOpenTask={(k) => { onOpenTask?.(k); close(); }} />}
    </Sheet>
  );
}

function Result({ C, r, heard, big, again, close, onReview, onOpenThread, onOpenTask }) {
  const [state, setState] = useState("");
  const [err, setErr] = useState("");
  const doIt = async (fn, next, say) => { setState("working"); setErr(""); try { await fn(); setState(next); speak(say); } catch (e) { setState(""); setErr(e.message || "That didn't work."); speak("That didn't work."); } };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, paddingTop: 4 }}>
      <div style={{ fontSize: 13.5, color: C.faint }}>You said: “{heard}”</div>
      <div style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 14, padding: "12px 14px" }}>
        <div style={{ fontSize: 17, fontWeight: 800, color: C.text }}>{r.title}</div>
        {r.sub && <div style={{ fontSize: 14.5, color: C.text2, marginTop: 2 }}>{r.sub}</div>}
        {r.text && <div style={{ fontSize: 15.5, lineHeight: 1.5, color: C.text, marginTop: 10, whiteSpace: "pre-wrap" }}>{r.text}</div>}
        {(r.lines || []).map((l, i) => <div key={i} style={{ fontSize: 14.5, color: C.text2, marginTop: 6 }}>{l}</div>)}
        {r.note && <div style={{ fontSize: 14, color: C.amber, marginTop: 10, fontWeight: 700 }}>{r.note}</div>}
        {(r.intent?.warnings || []).map((w, i) => <div key={i} style={{ fontSize: 14, color: C.amber, marginTop: 8, fontWeight: 700 }}>{w}</div>)}
        {r.list && (r.list.length
          ? r.list.map((x, i) => (
            <button key={i} onClick={() => (x.threadId ? onOpenThread(x.threadId) : onOpenTask(x.taskKey))}
              style={{ display: "block", width: "100%", textAlign: "left", border: "none", borderTop: "1px solid " + C.border, background: "none", padding: "10px 0", font: "inherit", color: C.text, cursor: "pointer", marginTop: i ? 0 : 8 }}>
              <div style={{ fontSize: 15, fontWeight: 700 }}>{x.label}</div>
              {x.sub && <div style={{ fontSize: 13.5, color: C.text2 }}>{x.sub}</div>}
            </button>))
          : <div style={{ fontSize: 14.5, color: C.text2, marginTop: 8 }}>Nothing.</div>)}
        {err && <div role="alert" style={{ fontSize: 14, color: C.rose, marginTop: 10, fontWeight: 700 }}>{err}</div>}
        {state === "done" && <div style={{ fontSize: 14.5, color: C.tealText, fontWeight: 800, marginTop: 10 }}>✓ Done</div>}
        {state === "undone" && <div style={{ fontSize: 14.5, color: C.text2, fontWeight: 800, marginTop: 10 }}>Undone</div>}
        {state === "discarded" && <div style={{ fontSize: 14.5, color: C.text2, fontWeight: 800, marginTop: 10 }}>Draft discarded</div>}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        {r.draft && state !== "discarded" && <>
          <button onClick={() => doIt(() => mailCall("draft_discard", { draftId: r.draft.draftId }), "discarded", "Draft discarded.")} style={big()}>Discard</button>
          <button onClick={onReview} style={big(true)}>Review & send</button>
        </>}
        {r.undo && state === "" && <><button onClick={() => doIt(r.undo, "undone", "Removed.")} style={big()}>Undo</button><button onClick={() => onOpenTask(r.taskKey)} style={big(true)}>Open task</button></>}
        {r.confirm && state === "" && <><button onClick={close} style={big()}>Cancel</button><button onClick={() => doIt(r.confirm, "done", "Marked done.")} style={big(true)}>Mark done</button></>}
        {(r.retry || state === "discarded" || state === "done" || state === "undone" || r.list) && <button onClick={again} style={big(!r.list)}>🎤 Again</button>}
      </div>
    </div>
  );
}

export function MicIcon({ size = 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6" />
    </svg>
  );
}
