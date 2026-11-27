import { useEffect, useRef, useState } from "react";
import { authFetch } from "../../lib/authFetch";
import { getSnapshot } from "../../lib/pageSnapshot";
import MoreInfo from "../MoreInfo";


const LS_HISTORY_KEY = "tenplus_copilot_history_v1";
const MAX_HISTORY = 20;

const SUGGESTIONS_BY_CONTEXT = {
  default: [
    "What needs my attention today?",
    "How much have I spent YTD on Saffron?",
    "Which content pieces are still in backlog for next week?",
  ],
  content: [
    "Which Track A pieces don't have an asset uploaded yet?",
    "Who's been tagged for review on V3?",
    "How many pieces are still in backlog for week 4?",
  ],
  receipts: [
    "Show me all CAD receipts this month.",
    "How much have I paid out of shareholder loan YTD?",
    "Which invoices are overdue?",
  ],
  payables: [
    "What invoices are due this week?",
    "Total amount due across all pending invoices?",
  ],
  budget: [
    "What's our actual vs budget for G&A Software this month?",
    "How much have we spent on COGS so far this year?",
  ],
  vendors: [
    "YTD spend by vendor, top 5.",
    "Which vendors haven't had a receipt in 60 days?",
  ],
};

const POLL_MS = 1200;
const GIVE_UP_MS = 4 * 60 * 1000;
const START_GRACE_MS = 20 * 1000;

async function readJson(r) {
  const raw = await r.text();
  try { return JSON.parse(raw); } catch {
    throw new Error(r.ok
      ? "The Copilot sent back an unreadable reply. Ask again."
      : `The Copilot server is unavailable right now (HTTP ${r.status}). Ask again in a moment.`);
  }
}

const newJobId = () => (globalThis.crypto?.randomUUID
  ? crypto.randomUUID()
  : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
    }));

async function askCopilot(payload) {
  const job_id = newJobId();
  const start = await authFetch("/.netlify/functions/copilot-background", {
    method: "POST",
    body: JSON.stringify({ job_id, ...payload }),
  });
  if (start.status === 401) throw new Error("Your session expired. Sign in again.");
  if (!start.ok) throw new Error(`The Copilot couldn't start (HTTP ${start.status}). Ask again.`);

  const t0 = Date.now();
  for (;;) {
    await new Promise((res) => setTimeout(res, POLL_MS));
    let data;
    try {
      const r = await authFetch(`/.netlify/functions/copilot?job=${job_id}`, { method: "GET" });
      data = await readJson(r);
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
    } catch (e) {
      if (Date.now() - t0 > GIVE_UP_MS) throw e;
      continue;
    }
    if (data.status === "done") return data;
    if (data.status === "error") throw new Error(data.error || "Copilot failed");
    if (data.status === "unknown" && Date.now() - t0 > START_GRACE_MS) {
      throw new Error("The Copilot didn't pick up the question. Ask again.");
    }
    if (Date.now() - t0 > GIVE_UP_MS) throw new Error("The Copilot is taking too long. Try a narrower question.");
  }
}

export default function Copilot({ open, onClose, context, C }) {
  const [history, setHistory] = useState(() => {
    try { return JSON.parse(localStorage.getItem(LS_HISTORY_KEY) || "[]"); } catch { return []; }
  });
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [pendingFiles, setPendingFiles] = useState([]);
  const [dragOver, setDragOver] = useState(false);
  const threadRef = useRef(null);
  const inputRef = useRef(null);

  const onFilesDropped = async (fileList) => {
    const arr = Array.from(fileList || []);
    if (!arr.length) return;
    const newOnes = [];
    for (const f of arr) {
      const b64 = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result.split(",")[1]);
        r.onerror = reject;
        r.readAsDataURL(f);
      });
      newOnes.push({ id: `f_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, name: f.name, type: f.type || "application/octet-stream", size: f.size, b64, status: "pending" });
    }
    setPendingFiles((prev) => [...prev, ...newOnes]);
  };

  const fileAtIndex = (idx) => pendingFiles.filter((f) => f.status !== "done")[idx];

  const executeProposedUploads = async (toolCalls) => {
    const proposals = (toolCalls || []).filter((t) => t.name === "propose_vendor_upload" && t.ok && t.result?.folder_id);
    for (const p of proposals) {
      const idx = p.input?.attachment_index;
      const target = fileAtIndex(idx);
      if (!target) continue;
      setPendingFiles((prev) => prev.map((f) => f.id === target.id ? { ...f, status: "uploading", detail: `→ ${p.result.vendor_name}` } : f));
      try {
        const r = await authFetch("/.netlify/functions/drive", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "upload",
            filename: target.name,
            mime: target.type,
            data_b64: target.b64,
            parent: p.result.folder_id,
          }),
        });
        const j = await r.json();
        if (!r.ok) throw new Error([j.error, j.detail].filter(Boolean).join(" — "));
        setPendingFiles((prev) => prev.map((f) => f.id === target.id ? { ...f, status: "done", detail: `✓ uploaded to ${p.result.vendor_name}`, webViewLink: j.file?.webViewLink } : f));
      } catch (e) {
        setPendingFiles((prev) => prev.map((f) => f.id === target.id ? { ...f, status: "error", detail: e.message } : f));
      }
    }
  };

  const removePendingFile = (id) => setPendingFiles((prev) => prev.filter((f) => f.id !== id));
  const clearDoneFiles = () => setPendingFiles((prev) => prev.filter((f) => f.status === "pending" || f.status === "uploading"));

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 50);
  }, [open]);

  useEffect(() => {
    if (threadRef.current) threadRef.current.scrollTop = threadRef.current.scrollHeight;
  }, [history, pending]);

  useEffect(() => {
    try { localStorage.setItem(LS_HISTORY_KEY, JSON.stringify(history.slice(-MAX_HISTORY))); } catch {}
  }, [history]);

  const suggestionKey = context?.sub_tab === "receipts" ? "receipts"
                     : context?.sub_tab === "payables" ? "payables"
                     : context?.sub_tab === "budget"   ? "budget"
                     : context?.sub_tab === "content"  ? "content"
                     : context?.sub_tab === "vendors"  ? "vendors"
                     : "default";
  const suggestions = SUGGESTIONS_BY_CONTEXT[suggestionKey];

  const send = async (text) => {
    const q = (text ?? input).trim();
    if (!q || pending) return;
    setError("");
    setInput("");

    const newUserTurn = { role: "user", content: q };
    const optimistic = [...history, newUserTurn, { role: "assistant", content: "…", pending: true }];
    setHistory(optimistic);
    setPending(true);

    try {
      const recent = optimistic.filter((m) => !m.pending).slice(-10).map((m) => ({
        role: m.role,
        content: m.content,
      }));
      const undelivered = pendingFiles.filter((f) => f.status !== "done");
      const attMeta = undelivered.map((f) => ({ name: f.name, type: f.type, size: f.size }));
      const page_snapshot = getSnapshot();
      const fullContext = { ...context, page_snapshot };
      const data = await askCopilot({ messages: recent, context: fullContext, attachments: attMeta });
      setHistory((prev) => {
        const next = prev.filter((m) => !m.pending);
        return [...next, { role: "assistant", content: data.text || "(no response)", tool_calls: data.tool_calls }];
      });
      if (Array.isArray(data.tool_calls)) executeProposedUploads(data.tool_calls);
    } catch (e) {
      setError(e.message || "Copilot failed");
      setHistory((prev) => {
        const next = prev.filter((m) => !m.pending);
        const last = next[next.length - 1];
        return last && last.role === "user" && last.content === q ? next.slice(0, -1) : next;
      });
      setInput((cur) => cur || q);
    } finally {
      setPending(false);
    }
  };

  const clearThread = () => {
    if (history.length && !confirm("Clear the conversation?")) return;
    setHistory([]);
  };

  if (!open) return null;

  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)", zIndex: 1500 }} />
      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={(e) => { if (e.currentTarget === e.target) setDragOver(false); }}
        onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setDragOver(false); onFilesDropped(e.dataTransfer.files); }}
        style={{
        position: "fixed", right: 0, top: 0, bottom: 0, width: 400, maxWidth: "100vw",
        background: C.modalBg || C.card,
        borderLeft: `1px solid ${C.border}`,
        zIndex: 1501,
        display: "flex", flexDirection: "column",
        boxShadow: "-16px 0 60px rgba(0,0,0,0.5)",
        outline: dragOver ? `2px dashed ${C.accent}` : "none",
        outlineOffset: -6,
      }}>
        {}
        <div style={{ padding: "14px 18px", borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <div style={{ fontFamily: "inherit", fontSize: 16, fontWeight: 800, color: C.text, letterSpacing: "-0.005em" }}>Ask TenPlus</div>
            {context?.label && (
              <div style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 12, color: C.muted, marginTop: 2 }}>
                on {context.label}
              </div>
            )}
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            {history.length > 0 && (
              <button onClick={clearThread} title="Clear conversation" style={iconBtn(C)}>↺</button>
            )}
            <button onClick={onClose} title="Close (Esc)" style={{ ...iconBtn(C), fontSize: 18 }}>×</button>
          </div>
        </div>

        {}
        <div ref={threadRef} style={{ flex: 1, overflowY: "auto", padding: "14px 18px", display: "flex", flexDirection: "column", gap: 14 }}>
          {history.length === 0 && (
            <MoreInfo style={{ fontSize: 13.5, color: C.muted, lineHeight: 1.7 }}>
              Ask about receipts, transactions, vendors, content, payables, or notifications — or have me move pieces, mark invoices paid, request reviews, ping the other founder. Drop files in here to file them under the right vendor in Drive.
            </MoreInfo>
          )}
          {history.map((m, i) => (
            <Message key={i} m={m} C={C} />
          ))}
          {pending && <PendingDots C={C} />}
        </div>

        {}
        {history.length === 0 && !pending && (
          <div style={{ padding: "8px 18px 0", display: "flex", flexDirection: "column", gap: 4 }}>
            {suggestions.map((s) => (
              <button key={s} onClick={() => send(s)}
                style={{ textAlign: "left", padding: "8px 12px", background: C.bg, border: `1px solid ${C.borderLight}`, borderRadius: 6, color: C.text, fontSize: 13.5, cursor: "pointer", lineHeight: 1.4 }}>
                {s}
              </button>
            ))}
          </div>
        )}

        {}
        {error && (
          <div style={{ padding: "8px 18px", color: "#D7262B", fontSize: 13.5 }}>{error}</div>
        )}

        {}
        {pendingFiles.length > 0 && (
          <div style={{ padding: "8px 18px", borderTop: `1px solid ${C.border}`, display: "flex", flexDirection: "column", gap: 5 }}>
            {pendingFiles.map((f) => {
              const fmt = (n) => n < 1024 ? `${n} B` : n < 1024*1024 ? `${(n/1024).toFixed(1)} KB` : `${(n/1024/1024).toFixed(1)} MB`;
              const color = f.status === "done" ? "#4ECDC4" : f.status === "error" ? "#FF6B6B" : f.status === "uploading" ? "#FFB347" : C.muted;
              return (
                <div key={f.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 8px", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 4, fontSize: 13 }}>
                  <span style={{ fontSize: 14.5, flexShrink: 0 }}>📎</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ color: C.text, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {f.webViewLink ? <a href={f.webViewLink} target="_blank" rel="noreferrer" style={{ color: C.text, textDecoration: "none" }}>{f.name}</a> : f.name}
                    </div>
                    <div style={{ fontSize: 12, color, marginTop: 1 }}>
                      {fmt(f.size)}{f.detail ? ` · ${f.detail}` : f.status === "pending" ? " · waiting for AI to route" : ""}
                    </div>
                  </div>
                  <button onClick={() => removePendingFile(f.id)} title="Remove" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13.5, opacity: 0.6 }}>×</button>
                </div>
              );
            })}
            {pendingFiles.some((f) => f.status === "done") && (
              <button onClick={clearDoneFiles} style={{ alignSelf: "flex-end", background: "none", border: "none", color: C.muted, fontSize: 12, cursor: "pointer", padding: 0 }}>Clear uploaded</button>
            )}
          </div>
        )}

        {}
        <div style={{ padding: "12px 18px", borderTop: `1px solid ${C.border}` }}>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
                if (e.key === "Escape") onClose();
              }}
              placeholder="Ask anything about TenPlus's data…"
              disabled={pending}
              style={{
                flex: 1,
                background: C.inputBg || C.bg,
                border: `1px solid ${C.borderLight}`,
                color: C.text,
                fontSize: 14.5,
                padding: "10px 12px",
                borderRadius: 6,
                outline: "none",
                fontFamily: "inherit",
                opacity: pending ? 0.6 : 1,
              }}
            />
            <button onClick={() => send()} disabled={pending || !input.trim()}
              style={{ background: "#D7262B", color: "#fff", border: "none", borderRadius: 6, padding: "0 14px", fontSize: 13.5, fontWeight: 700, cursor: (pending || !input.trim()) ? "default" : "pointer", opacity: (pending || !input.trim()) ? 0.5 : 1 }}>
              {pending ? "…" : "ASK"}
            </button>
          </div>
          <MoreInfo style={{ fontSize: 12, color: C.muted, marginTop: 8, fontFamily: "JetBrains Mono, monospace" }}>
            ⌘K to toggle · ESC to close · drop files to file in Drive
          </MoreInfo>
        </div>
      </div>
    </>
  );
}

function Message({ m, C }) {
  if (m.role === "user") {
    return (
      <div style={{ alignSelf: "flex-end", maxWidth: "85%", background: "#D7262B", color: "#fff", padding: "8px 12px", borderRadius: "10px 10px 2px 10px", fontSize: 14.5, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>
        {m.content}
      </div>
    );
  }
  return (
    <div style={{ alignSelf: "flex-start", maxWidth: "95%" }}>
      <div style={{ background: C.bg, color: C.text, padding: "10px 12px", borderRadius: "10px 10px 10px 2px", fontSize: 14.5, lineHeight: 1.55, whiteSpace: "pre-wrap", border: `1px solid ${C.border}` }}>
        {m.content}
      </div>
      {m.tool_calls && m.tool_calls.length > 0 && (
        <details style={{ marginTop: 4, fontSize: 12, color: C.muted }}>
          <summary style={{ cursor: "pointer" }}>{m.tool_calls.length} tool call{m.tool_calls.length === 1 ? "" : "s"}</summary>
          <div style={{ paddingTop: 4, fontFamily: "JetBrains Mono, monospace", lineHeight: 1.5 }}>
            {m.tool_calls.map((t, i) => (
              <div key={i} style={{ color: t.ok ? C.muted : "#D7262B" }}>· {t.name}({Object.keys(t.input || {}).join(", ")})</div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function PendingDots({ C }) {
  return (
    <div style={{ alignSelf: "flex-start", padding: "10px 14px", background: C.bg, border: `1px solid ${C.border}`, borderRadius: "10px 10px 10px 2px", fontSize: 14, color: C.muted }}>
      <span style={{ animation: "tenpluscop 1.2s infinite" }}>· · ·</span>
      <style>{`@keyframes tenpluscop { 0%, 100% { opacity: 0.3 } 50% { opacity: 1 } }`}</style>
    </div>
  );
}

function iconBtn(C) {
  return {
    background: "transparent",
    border: `1px solid ${C.borderLight}`,
    color: C.muted,
    borderRadius: 4,
    width: 26,
    height: 26,
    cursor: "pointer",
    fontSize: 14.5,
    lineHeight: 1,
    padding: 0,
  };
}
