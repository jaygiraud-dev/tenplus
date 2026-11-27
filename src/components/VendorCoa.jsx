import { useEffect, useState } from "react";
import MoreInfo from "./MoreInfo";
import { coaGroups, lotHeadline, kavalactoneRows, panelLine, coaScope, sourceLabel, chemotypeLabel, chemotypeFrom } from "../lib/vendorCoa";

const TEAL = "#0A8B8F";
const AMBER = "#C98A1E";

export function useVendorCoa(supabase, vendorId) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    let live = true;
    if (!supabase || !vendorId) { setRows([]); return undefined; }
    supabase.from("vendor_coa").select("*").eq("vendor_id", vendorId).order("created_at", { ascending: false })
      .then(({ data, error }) => { if (live) setRows(error ? [] : (data || [])); });
    return () => { live = false; };
  }, [supabase, vendorId]);
  return rows;
}

const fmtPct = (v) => (v == null || v === "" ? "—" : `${Number(v)}%`);

function Chip({ children, color, C }) {
  return (
    <span style={{ fontSize: 12, fontWeight: 600, padding: "1px 7px", borderRadius: 10, border: "1px solid " + (color || C.borderLight), color: color || C.muted, whiteSpace: "nowrap" }}>
      {children}
    </span>
  );
}

function Certificate({ row, C }) {
  const kl = kavalactoneRows(row.kavalactones);
  const metals = panelLine(row.heavy_metals);
  const micro = panelLine(row.microbiological);
  const fkA = row.flavokavain_a, fkB = row.flavokavain_b;
  const chemo = chemotypeLabel(row.chemotype || chemotypeFrom(row.kavalactones));
  const more = [row.noble_assessment, row.note, row.doc_name ? `File: ${row.doc_name}` : "", row.source ? `Source: ${row.source}` : ""].filter(Boolean).join("\n\n");
  return (
    <div data-coa-cert style={{ background: C.inputBg, borderRadius: 4, padding: "7px 9px", display: "grid", gap: 5 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "baseline" }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: C.text }}>{sourceLabel(row)}</span>
        <span style={{ fontSize: 13, color: C.text }}>
          {chemo && <>Chemotype <b>{chemo}</b> · </>}
          Total <b>{fmtPct(row.total_kavalactones)}</b>
        </span>
      </div>
      {kl.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "2px 10px", fontSize: 12.5, color: C.muted }}>
          {kl.map((k) => (
            <span key={k.short} title={`${k.label} (${k.n}) · ${k.share}% of the six`}>
              <span style={{ color: C.text, fontWeight: 600 }}>{k.short}</span> {k.pct}%
            </span>
          ))}
        </div>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
        {(fkA != null || fkB != null) && (
          <Chip C={C} color={Number(fkA) || Number(fkB) ? AMBER : TEAL}>
            Flavokavains {Number(fkA) || Number(fkB) ? `A ${fmtPct(fkA)} · B ${fmtPct(fkB)}` : "not detected"}
          </Chip>
        )}
        {metals && <Chip C={C} color={metals === "all not detected" ? TEAL : AMBER}>Heavy metals {metals}</Chip>}
        {micro && <Chip C={C} color={micro === "all not detected" ? TEAL : AMBER}>Micro {micro}</Chip>}
        {coaScope(row).length === 1 && coaScope(row)[0] === "Potency" && <Chip C={C}>Potency only</Chip>}
      </div>
      {more && <MoreInfo style={{ fontSize: 12.5, color: C.muted, whiteSpace: "pre-wrap", lineHeight: 1.45 }}>{more}</MoreInfo>}
    </div>
  );
}

export default function VendorCoa({ rows, C }) {
  const groups = coaGroups(rows);
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {groups.map((g) => {
        const head = lotHeadline(g);
        return (
          <div key={g.lot} data-coa-lot={g.lot} style={{ display: "grid", gap: 6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "baseline" }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: C.accent }}>Lot {g.lot}</span>
              {head.chemotype && g.rows.length > 1 && (
                <span style={{ fontSize: 12.5, color: head.agree ? TEAL : AMBER }}>
                  {g.rows.length} labs agree: {head.chemotype}
                </span>
              )}
              {!head.agree && <span style={{ fontSize: 12.5, color: AMBER }}>Labs disagree on the chemotype</span>}
            </div>
            {g.product && <div style={{ fontSize: 12.5, color: C.muted }}>{g.item_code ? `${g.item_code} · ` : ""}{g.product}</div>}
            {g.rows.map((r) => <Certificate key={r.id} row={r} C={C} />)}
          </div>
        );
      })}
    </div>
  );
}
