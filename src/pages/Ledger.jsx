import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import ReceiptLog from "../components/receipts/ReceiptLog";
import TodoPanel from "../components/receipts/TodoPanel";
import SetupPanel from "../components/receipts/SetupPanel";
import ReceiptUploadModal from "../components/receipts/ReceiptUploadModal";
import BulkReceiptUploadModal from "../components/receipts/BulkReceiptUploadModal";
import CsvUploadModal from "../components/receipts/CsvUploadModal";
import ReceiptOutcome from "../components/receipts/ReceiptOutcome";
import MoreInfo from "../components/MoreInfo";

export default function Ledger({ C, currentUser }) {
  const [refreshKey, setRefreshKey] = useState(0);
  const [pendingFile, setPendingFile] = useState(null);
  const [pendingFiles, setPendingFiles] = useState(null);
  const [csvFiles, setCsvFiles] = useState(null);
  const [dragActive, setDragActive] = useState(false);
  const [activeTab, setActiveTab] = useState("todo");
  const [todoCount, setTodoCount] = useState(0);
  const [ledgerStatus, setLedgerStatus] = useState("all");
  const [outcome, setOutcome] = useState(null);
  const onReceiptSaved = useCallback((o) => { setRefreshKey((k) => k + 1); if (o) setOutcome({ ...o, at: Date.now() }); }, []);
  const receiptRef = useRef(null);
  const csvRef = useRef(null);
  const dragDepth = useRef(0);
  const bump = () => setRefreshKey((k) => k + 1);
  useEffect(() => {
    let t = null;
    const later = () => { clearTimeout(t); t = setTimeout(() => setRefreshKey((k) => k + 1), 700); };
    const ch = supabase.channel("expenses_sync")
      .on("postgres_changes", { event: "*", schema: "public", table: "receipts" }, later)
      .on("postgres_changes", { event: "*", schema: "public", table: "transactions" }, later)
      .on("postgres_changes", { event: "*", schema: "public", table: "import_batches" }, later)
      .subscribe();
    return () => { clearTimeout(t); supabase.removeChannel(ch); };
  }, []);
  const onCount = useCallback((n) => setTodoCount(n), []);

  const fileKind = (file) => {
    if (!file) return null;
    const t = (file.type || "").toLowerCase();
    const n = (file.name || "").toLowerCase();
    if (t === "text/csv" || /\.csv$/i.test(n)) return "csv";
    if (t.includes("pdf") || /\.pdf$/i.test(n)) return "receipt";
    if (t.startsWith("image/") || /\.(png|jpe?g|webp|heic|heif)$/i.test(n)) return "receipt";
    return null;
  };
  const route = (files) => {
    const all = Array.from(files || []);
    const receipts = all.filter((f) => fileKind(f) === "receipt");
    const csvs = all.filter((f) => fileKind(f) === "csv");
    const other = all.filter((f) => !fileKind(f));
    if (receipts.length > 1) setPendingFiles(receipts);
    else if (receipts.length === 1) setPendingFile(receipts[0]);
    if (csvs.length) setCsvFiles(csvs);
    if (other.length) alert(`${other.map((f) => `"${f.name}"`).join(", ")} isn't supported. Drop a PDF/image (receipt) or CSV (bank export).`);
  };
  const onReceiptPicked = (e) => { route(e.target.files); e.target.value = ""; };
  const onCsvPicked = (e) => { route(e.target.files); e.target.value = ""; };

  const onDragEnter = (e) => { if (!e.dataTransfer?.types?.includes("Files")) return; e.preventDefault(); dragDepth.current += 1; setDragActive(true); };
  const onDragOver = (e) => { if (!e.dataTransfer?.types?.includes("Files")) return; e.preventDefault(); };
  const onDragLeave = (e) => { if (!e.dataTransfer?.types?.includes("Files")) return; e.preventDefault(); dragDepth.current = Math.max(0, dragDepth.current - 1); if (dragDepth.current === 0) setDragActive(false); };
  const onDrop = (e) => { if (!e.dataTransfer?.types?.includes("Files")) return; e.preventDefault(); dragDepth.current = 0; setDragActive(false); route(e.dataTransfer.files); };

  const tabBtn = (id, label, badge) => (
    <button onClick={() => { if (id === "ledger") setLedgerStatus("all"); setActiveTab(id); }}
      style={{ padding: "7px 16px", minHeight: 36, background: activeTab === id ? (C.accSolid || C.text) : "transparent", color: activeTab === id ? (C.accOn || C.bg) : C.text2, border: "none", borderRadius: 9, cursor: "pointer", fontSize: 14, fontWeight: activeTab === id ? 800 : 700, display: "inline-flex", alignItems: "center", gap: 7, fontFamily: "inherit" }}>
      {label}
      {badge > 0 && (
        <span style={{ background: C.roseFill, color: "#fff", borderRadius: 999, fontSize: 12, fontWeight: 800, padding: "1px 7px", minWidth: 14, textAlign: "center" }}>{badge}</span>
      )}
    </button>
  );
  const btn = (bg, color, border) => ({ padding: "9px 16px", minHeight: 40, background: bg, color, border: border ? "1px solid " + border : "none", borderRadius: 10, cursor: "pointer", fontSize: 14, fontWeight: 800, display: "flex", alignItems: "center", gap: 6, fontFamily: "inherit", whiteSpace: "nowrap" });

  return (
    <div onDragEnter={onDragEnter} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}
      style={{ background: C.bg, color: C.text, position: "relative", display: "flex", flexDirection: "column", height: "calc(100vh - 131px)", margin: "-20px -24px" }}>
      <input ref={receiptRef} type="file" accept="image/*,application/pdf,.pdf" multiple onChange={onReceiptPicked} style={{ display: "none" }} />
      <input ref={csvRef} type="file" accept=".csv,text/csv" multiple onChange={onCsvPicked} style={{ display: "none" }} />

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 16px 4px", gap: 12, flexShrink: 0, flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: 4, background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: 4 }}>
          {tabBtn("todo", "To do", todoCount)}
          {tabBtn("ledger", "Ledger")}
          {tabBtn("setup", "Setup")}
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <MoreInfo inline style={{ fontSize: 12.5, color: C.muted }}>Drop a PDF, image or bank CSV anywhere on this screen</MoreInfo>
          <button onClick={() => receiptRef.current?.click()} style={btn(C.text, C.bg)}><span style={{ fontSize: 14.5 }}>＋</span> Upload receipt</button>
          <button onClick={() => csvRef.current?.click()} style={btn(C.inset, C.text, C.border)}><span style={{ fontSize: 14.5 }}>＋</span> Upload bank CSV</button>
        </div>
      </div>

      <div style={{ flex: 1, overflowY: "auto", minHeight: 0 }}>
        {activeTab === "todo" && <TodoPanel C={C} refreshKey={refreshKey} onChanged={bump} onCount={onCount} currentUser={currentUser} onShowReconciled={() => { setLedgerStatus("matched"); setActiveTab("ledger"); }} />}
        {activeTab === "ledger" && <ReceiptLog C={C} refreshKey={refreshKey} onChanged={bump} initialStatus={ledgerStatus} />}
        {activeTab === "setup" && <SetupPanel C={C} refreshKey={refreshKey} onChanged={bump} onUploadCsv={() => csvRef.current?.click()} />}
      </div>

      {pendingFile && <ReceiptUploadModal C={C} file={pendingFile} currentUser={currentUser} onClose={() => setPendingFile(null)} onSaved={onReceiptSaved} />}
      {pendingFiles && <BulkReceiptUploadModal C={C} files={pendingFiles} currentUser={currentUser} onClose={() => setPendingFiles(null)} onSaved={onReceiptSaved} />}
      {outcome && <ReceiptOutcome key={outcome.at} outcome={outcome} C={C} onClose={() => setOutcome(null)} onShowReconciled={() => { setOutcome(null); setLedgerStatus("matched"); setActiveTab("ledger"); }} />}
      {csvFiles && <CsvUploadModal C={C} files={csvFiles} onDone={bump} onClose={() => setCsvFiles(null)} />}

      {dragActive && (
        <div style={{ position: "absolute", inset: 0, background: "rgba(226,247,75,0.10)", border: "2px dashed #D7262B", zIndex: 50, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none" }}>
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: "14px 22px", fontSize: 13.5, fontWeight: 700, color: C.text }}>DROP TO IMPORT · receipts (PDF / image) or bank CSV</div>
        </div>
      )}
    </div>
  );
}
