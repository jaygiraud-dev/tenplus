import { useEffect, useState } from "react";
import CardRegistryPanel from "./CardRegistryPanel";
import CsvUploadsPanel from "./CsvUploadsPanel";
import CategoryRulesPanel from "./CategoryRulesPanel";
import GmailScanPanel from "./GmailScanPanel";
import { panelStyle } from "./setupKit";
import { Tile, TileRow } from "../ui";
import { loadCards } from "../../lib/cardRegistry";
import { loadCategoryRules } from "../../lib/categoryRules";
import { listImportBatches } from "../../lib/reconcileFlow";
import { fmtDateShort } from "../../lib/receiptUtils";

const STALE_DAYS = 35;

export default function SetupPanel({ C, refreshKey, onChanged, onUploadCsv }) {
  const [head, setHead] = useState(null);
  useEffect(() => {
    let alive = true;
    Promise.all([loadCards(), loadCategoryRules({ fresh: true }), listImportBatches()]).then(([cards, rules, batches]) => {
      if (!alive) return;
      const last = (batches || []).find((b) => !b.undone_at) || null;
      setHead({
        cards: cards || [],
        cash: (cards || []).filter((c) => c.in_cash_now),
        rules: rules || [],
        last,
        days: last ? Math.floor((Date.now() - new Date(last.created_at).getTime()) / 86400000) : null,
      });
    }).catch(() => alive && setHead({ cards: [], cash: [], rules: [], last: null, days: null }));
    return () => { alive = false; };
  }, [refreshKey]);

  const stale = head && (head.days == null || head.days > STALE_DAYS);
  const cashNames = head?.cash.map((c) => (c.last4 ? `····${c.last4}` : c.label)).join(", ");
  return (
    <div className="tv-enter" style={{ display: "flex", flexDirection: "column", gap: 16, padding: "14px 16px 24px 16px" }}>
      <TileRow min={220} style={{ marginBottom: 0 }}>
        <Tile C={C} tone={stale ? "amber" : "teal"} loud={!!stale}
          value={!head ? "…" : head.days == null ? "None" : head.days === 0 ? "Today" : `${head.days}d`}
          label="Last bank CSV"
          sub={!head ? null : head.last ? `${fmtDateShort(head.last.created_at)} · ${head.last.label || "several cards"}` : "Nothing imported yet"}
          onClick={onUploadCsv} />
        <Tile C={C} value={!head ? "…" : head.cards.length} label="Cards & accounts"
          sub={!head ? null : head.cash.length ? `${cashNames} lower${head.cash.length === 1 ? "s" : ""} Cash now; the rest are shareholder-paid` : "None lowers Cash now — tick the company account"} />
        <Tile C={C} tone="gold" value={!head ? "…" : head.rules.length} label="Auto-categorise rules"
          sub={!head ? null : `${head.rules.filter((r) => r.source === "learned").length} learned from your edits`} />
      </TileRow>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 460px), 1fr))", gap: 16, alignItems: "start" }}>
        {}
        <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
          <div style={{ ...panelStyle(C), padding: 0, gap: 0 }}>
            <CardRegistryPanel C={C} />
          </div>
          <GmailScanPanel C={C} onChanged={onChanged} />
        </div>
        <CsvUploadsPanel C={C} refreshKey={refreshKey} onChanged={onChanged} onUpload={onUploadCsv} />
      </div>
      <div style={{ ...panelStyle(C), padding: 0, gap: 0 }}>
        <CategoryRulesPanel C={C} />
      </div>
    </div>
  );
}
