import { useEffect, useMemo, useState, useCallback } from "react";
import {
  CYCLE_STATUS, isOpen, newCycle, cycleTitle, bomPrefill, consumptionPlan,
  materialsAtRisk, earliestProduction, proposeRun, overridesForProposal, isoDay, DAY, MAT_BUFFER_DAYS,
} from "../../lib/buildCycles";
import { normFormula, setLine, lineList, formulaImpact, applyReformulation } from "../../lib/formulaGate";
import { buildPriceIndex, computeRunCost, packagingLines, copackerPackaging, readCopacker, COPACKER_SETTING } from "../../lib/runCost";
import { readPackaging } from "../../lib/packaging";
import { pingModelSync } from "../../lib/modelSync";
import { loadBom, mlPerCan, vendorName, isRndSku } from "../../lib/bom";
import RichText from "../RichText";
import InspireSpec from "./InspireSpec";
import LineResearch from "./LineResearch";
import MoreInfo from "../MoreInfo";
import { htmlToText } from "../../lib/sanitizeHtml";


const fmt$ = (n) => (n < 0 ? "-$" : "$") + Math.abs(Math.round(n)).toLocaleString();
const fmtQ = (n) => (Math.round(n * 1000) / 1000).toLocaleString(undefined, { maximumFractionDigits: 3 });
const fmtDate = (ts) => ts == null ? "—" : new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

export default function RnDLab({ C, supabase, tasks = [], setTasks, formula: rawFormula, setFormula }) {
  const formula = normFormula(rawFormula);
  const lines = lineList(formula);
  const [activeKey, setActiveKey] = useState(() => {
    try { return localStorage.getItem("tenplus_rnd_line") || "hydration"; } catch { return "hydration"; }
  });
  const line = formula.lines[activeKey] || lines[0];
  const pickLine = (k) => { setActiveKey(k); try { localStorage.setItem("tenplus_rnd_line", k); } catch {  } };
  const cycles = line.cycles || [];

  const [skus, setSkus] = useState([]);
  const [bom, setBom] = useState([]);
  const [prices, setPrices] = useState([]);
  const [tiers, setTiers] = useState([]);
  const [invRows, setInvRows] = useState([]);
  const [leads, setLeads] = useState({});
  const [mix, setMix] = useState({});
  const [pkgPrice, setPkgPrice] = useState(() => readPackaging([]));
  const [copacker, setCopacker] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(null);
  const [openCycle, setOpenCycle] = useState(null);
  const [confirmClose, setConfirmClose] = useState(null);
  const [showRisk, setShowRisk] = useState(true);
  const [approved, setApproved] = useState(null);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      const [sb, p, t, iv, ld, fs, sc] = await Promise.all([
        loadBom(supabase),
        supabase.from("vendor_prices").select("vendor_id,product_code,label,unit,min_qty,price_per_unit,cans_per_unit,sort_order"),
        supabase.from("cogs_tiers").select("*"),
        supabase.from("raw_inventory").select("code,vendor_id,ingredient,unit,on_hand"),
        supabase.from("vendor_lead_times").select("vendor_id,lead_days"),
        supabase.from("finance_settings").select("key,txt,num"),
        supabase.from("tenplus").select("tasks").eq("id", 3).maybeSingle(),
      ]);
      if (sb.error) throw sb.error;
      setSkus(sb.skus.filter((x) => x.active !== false));
      setBom(sb.bom); setPrices(p.data || []); setTiers(t.data || []);
      setInvRows(iv.data || []);
      setLeads(Object.fromEntries((ld.data || []).map((r) => [r.vendor_id, Number(r.lead_days)])));
      const fmap = Object.fromEntries((fs.data || []).map((r) => [r.key, r]));
      setCopacker(readCopacker(fmap[COPACKER_SETTING]?.txt));
      try { const raw = sc?.data?.tasks; const doc = raw ? (typeof raw === "string" ? JSON.parse(raw) : raw) : null; setPkgPrice(readPackaging(doc?.suppliers)); } catch {  }
      if (fmap.production_mix?.txt) { try { setMix(JSON.parse(fmap.production_mix.txt) || {}); } catch {  } }
    } catch (e) { setErr(e?.message || "Could not load R&D data"); }
    setLoading(false);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  const lineSkus = useMemo(
    () => skus.filter((s) => (s.name || "").toLowerCase().includes(line.name.toLowerCase())),
    [skus, line.name]);
  const lineBom = useMemo(() => {
    const ids = new Set(lineSkus.map((s) => s.id));
    return bom.filter((r) => ids.has(r.sku_id));
  }, [bom, lineSkus]);

  const invByCode = useMemo(() => Object.fromEntries(invRows.map((r) => [r.code, Number(r.on_hand) || 0])), [invRows]);
  const priceIndex = useMemo(() => buildPriceIndex(prices), [prices]);
  const priceOf = useCallback((row) => {
    const list = prices
      .filter((p) => p.product_code === row.code)
      .map((p) => Number(p.price_per_unit))
      .filter((n) => Number.isFinite(n) && n > 0);
    return list.length ? Math.min(...list) : 0;
  }, [prices]);

  const setF = (fn) => setFormula((prev) => {
    const base = normFormula(prev);
    return typeof fn === "function" ? fn(base) : { ...base, ...fn };
  });
  const patchLine = (patch) => setF((base) => setLine(base, line.key, patch));
  const setCycles = (next) => patchLine((cur) => ({
    cycles: typeof next === "function" ? next(cur.cycles || []) : next,
  }));
  const patchCycle = (id, patch) => setCycles((cs) => cs.map((c) => c.id === id ? { ...c, ...patch } : c));

  const addCycle = () => {
    const round = line.nextRound;
    const c = newCycle({ round, line: line.key, rev: line.rev, skus: lineSkus.map((s) => s.id) });
    patchLine((cur) => ({ cycles: [c, ...(cur.cycles || [])], nextRound: round + 1 }));
    setOpenCycle(c.id);
  };

  const setRound = (id, round) => setCycles((cs) => cs.map((c) => c.id === id ? { ...c, round } : c));
  const setRoundAndCatchUp = (id, round) => patchLine((cur) => ({
    cycles: (cur.cycles || []).map((c) => c.id === id ? { ...c, round } : c),
    nextRound: Math.max(cur.nextRound || 1, round + 1),
  }));

  const prefill = (c) => patchCycle(c.id, {
    materials: bomPrefill({ skus: lineSkus, bom: lineBom, skuIds: c.skus?.length ? c.skus : lineSkus.map((s) => s.id), batchCans: Number(c.batchCans) || 24 }),
  });

  const deduct = async (c) => {
    const plan = consumptionPlan(c, invByCode);
    if (!plan.length) return;
    setBusy(c.id); setErr(null);
    try {
      for (const l of plan) {
        const { error } = await supabase.from("raw_inventory")
          .update({ on_hand: Math.max(0, l.to), updated_at: new Date().toISOString() }).eq("code", l.code);
        if (error) throw error;
      }
      patchCycle(c.id, { consumed: true, consumedAt: isoDay(Date.now()) });
      await load();
      pingModelSync();
    } catch (e) { setErr(e?.message || "Could not write the inventory ledger"); }
    setBusy(null);
  };

  const undeduct = async (c) => {
    setBusy(c.id); setErr(null);
    try {
      for (const m of c.materials || []) {
        const cur = Number(invByCode[m.code] || 0);
        const { error } = await supabase.from("raw_inventory")
          .update({ on_hand: cur + (Number(m.qty) || 0), updated_at: new Date().toISOString() }).eq("code", m.code);
        if (error) throw error;
      }
      patchCycle(c.id, { consumed: false, consumedAt: null });
      await load();
      pingModelSync();
    } catch (e) { setErr(e?.message || "Could not write the inventory ledger"); }
    setBusy(null);
  };

  const reviseImpact = useMemo(
    () => formulaImpact(tasks, { line: line.key, newRev: line.rev + 1, from: Date.now() }),
    [tasks, line.key, line.rev]);

  const closeRevise = (c) => {
    const newRev = line.rev + 1;
    const impact = formulaImpact(tasks, { line: line.key, newRev, from: Date.now() });
    setTasks((p) => applyReformulation(p, impact, { newRev, reason: htmlToText(c.changed) || cycleTitle(c), lineName: line.name }));
    const nextRound = (c.round || 1) + 1;
    const next = newCycle({ round: nextRound, line: line.key, rev: newRev, skus: c.skus, batchCans: c.batchCans });
    const at = isoDay(Date.now());
    setF((base) => setLine(base, line.key, (cur) => ({
      rev: newRev,
      nextRound: Math.max(cur.nextRound || 1, nextRound + 1),
      cycles: [next, ...(cur.cycles || []).map((x) => x.id === c.id
        ? { ...x, status: "revise", tastedOn: x.tastedOn || at, outcome: { rev: newRev, at } } : x)],
      revisions: [{
        id: "rev_" + Date.now(), rev: newRev, date: at,
        changed: htmlToText(c.changed), reason: cycleTitle(c) + " — " + (htmlToText(c.verdict) || "revise"),
        reopened: impact.redo.length, pushed: impact.pushed.length,
        reworkDays: impact.reworkDays, slipDays: impact.slipDays,
        taskNames: impact.redo.map((t) => t.name), cycleId: c.id,
      }, ...(cur.revisions || [])],
    })));
    setConfirmClose(null); setOpenCycle(next.id);
  };

  const closeReady = (c) => {
    patchCycle(c.id, { status: "ready", tastedOn: c.tastedOn || isoDay(Date.now()), outcome: { rev: line.rev, at: isoDay(Date.now()) } });
    setConfirmClose(null);
  };

  const readyCycle = cycles.find((c) => c.status === "ready" && !c.approvedAt);
  const runCost = useMemo(() => {
    if (!lineSkus.length || !lineBom.length) return null;
    const ids = lineSkus.map((s) => s.id);
    const fromSettings = Object.fromEntries(ids.filter((id) => Number(mix[id]) > 0).map((id) => [id, Number(mix[id])]));
    const runMix = Object.keys(fromSettings).length ? fromSettings : Object.fromEntries(ids.map((id) => [id, 12500]));
    try {
      return computeRunCost({ skus: lineSkus, bom: lineBom, priceIndex, tiers, packaging: packagingLines(pkgPrice, copackerPackaging(prices, copacker)), availInv: invByCode, runMix, copackerId: copacker });
    } catch { return null; }
  }, [lineSkus, lineBom, priceIndex, prices, tiers, pkgPrice, invByCode, mix, copacker]);

  const orderVendors = useMemo(() => {
    if (!runCost) return [];
    return Object.entries(runCost.groups)
      .filter(([, rows]) => rows.some((r) => (r.orderU || 0) > 0))
      .map(([v]) => v);
  }, [runCost]);

  const earliest = useMemo(() => earliestProduction({ tasks, formula, line: line.key, from: Date.now() }), [tasks, formula, line.key]);
  const proposal = useMemo(
    () => proposeRun({ productionDate: earliest.date, orderVendors, leads, from: Date.now(), copackerId: copacker }),
    [earliest.date, orderVendors, leads, copacker]);
  const risk = useMemo(() => materialsAtRisk({ invRows, bom, priceOf }), [invRows, bom, priceOf]);

  const approve = async (c) => {
    setBusy("approve"); setErr(null);
    try {
      const { data: fsRows } = await supabase.from("finance_settings").select("key,txt").eq("key", "production_run_overrides").maybeSingle();
      let prev = {}; try { prev = JSON.parse(fsRows?.txt || "{}") || {}; } catch {  }
      const nextOv = overridesForProposal(prev, proposal);
      const stamp = new Date().toISOString();
      const w = await Promise.all([
        supabase.from("finance_settings").upsert({ key: "production_target_date", txt: isoDay(proposal.productionDate), updated_at: stamp }, { onConflict: "key" }),
        supabase.from("finance_settings").upsert({ key: "production_run_overrides", txt: JSON.stringify(nextOv), updated_at: stamp }, { onConflict: "key" }),
      ]);
      const bad = w.find((x) => x.error);
      if (bad) throw bad.error;
      await supabase.from("production_runs").insert({
        cans: runCost?.runTotal || 0, production_date: isoDay(proposal.productionDate),
        status: "planned", notes: line.name + " " + cycleTitle(c) + " → Rev " + line.rev,
      });
      patchCycle(c.id, { approvedAt: isoDay(Date.now()), approvedDate: isoDay(proposal.productionDate) });
      pingModelSync();
      setApproved({ date: proposal.productionDate });
    } catch (e) { setErr(e?.message || "Could not write the production plan"); }
    setBusy(null);
  };

  const bP = { padding: "6px 14px", background: C.accent, color: C.bg, border: "none", borderRadius: 4, cursor: "pointer", fontSize: 13.5, fontWeight: 600 };
  const bG = { padding: "5px 12px", background: "transparent", color: C.muted, border: "1px solid " + C.borderLight, borderRadius: 4, cursor: "pointer", fontSize: 13, fontWeight: 600 };
  const iS = { padding: "5px 8px", background: C.inputBg, border: "1px solid " + C.borderLight, borderRadius: 4, color: C.text, fontSize: 13.5, fontFamily: "inherit", outline: "none", boxSizing: "border-box" };
  const card = { background: C.card, border: "1px solid " + C.border, borderRadius: 16, boxShadow: C.shadow, padding: 18, marginBottom: 14 };
  const lbl = { fontSize: 12.5, fontWeight: 700, color: C.text2, marginBottom: 4 };
  const head = (t, c) => ({ fontSize: 12, fontWeight: 700, color: c || C.muted, marginBottom: 8 });

  const Stat = ({ label, value, color, hint }) => (
    <div style={{ flex: 1, minWidth: 130, background: C.bg, border: "1px solid " + C.border, borderRadius: 6, padding: "9px 11px" }}>
      <div style={{ fontSize: 16, fontWeight: 700, color: color || C.text, fontFamily: "'JetBrains Mono',monospace" }}>{value}</div>
      <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>{label}</div>
      {hint && <div style={{ fontSize: 12, color: C.muted, marginTop: 3, lineHeight: 1.4 }}>{hint}</div>}
    </div>
  );

  return (
    <div style={{ padding: "16px 20px 60px", overflowY: "auto" }}>
      <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 10 }}>R&amp;D / Formulation</div>

      {}
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        {lines.map((l) => {
          const on = l.key === line.key;
          const openRounds = (l.cycles || []).filter((c) => !["revise", "ready", "shelved"].includes(c.status)).length;
          return (
            <button key={l.key} onClick={() => pickLine(l.key)}
              style={{ display: "flex", alignItems: "center", gap: 7, padding: "6px 13px", borderRadius: 8, cursor: "pointer",
                background: on ? l.color + "22" : "transparent", border: "1px solid " + (on ? l.color : C.borderLight),
                color: on ? C.text : C.muted, fontSize: 13.5, fontWeight: 700, fontFamily: "inherit" }}>
              <span style={{ width: 7, height: 7, borderRadius: 2, background: l.color, display: "inline-block" }} />
              {l.name}
              <span style={{ fontSize: 12, fontWeight: 600, color: C.muted }}>Rev {l.rev}</span>
              {openRounds > 0 && <span style={{ fontSize: 12, fontWeight: 700, color: C.bg, background: l.color, borderRadius: 999, padding: "1px 6px" }}>{openRounds}</span>}
            </button>
          );
        })}
        <div style={{ flex: 1 }} />
        <button onClick={load} style={bG}>↻ Refresh</button>
        <button onClick={addCycle} style={bP}>+ Round {line.nextRound} for {line.name}</button>
      </div>

      <MoreInfo style={{ fontSize: 13.5, color: C.muted, lineHeight: 1.6, marginBottom: 18, maxWidth: 820 }}>
        Each round of samples for <b style={{ color: C.text }}>{line.name}</b> is a build cycle. Log what it was trying to fix and what it burned, then close it: <b style={{ color: C.text }}>Revise</b> bumps {line.name}'s revision and reopens the work that reformulation invalidates, <b style={{ color: C.text }}>Ready for production</b> freezes it and proposes a run for you to approve. The other lines are untouched either way.
        {lineSkus.length === 0 && <> No SKUs carry the {line.name} name yet, so there’s no BOM to prefill from — list this round’s materials by hand and they’ll still come off the inventory ledger.</>}
      </MoreInfo>

      {}
      {lineSkus.length > 0 && (
        <div style={card}>
          <div style={head("", C.muted)}>{line.name} formula · Rev {line.rev} · ingredients by SKU</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 16 }}>
            {lineSkus.map((s) => {
              const rows = lineBom.filter((r) => r.sku_id === s.id)
                .map((r) => ({ ...r, gCan: (Number(r.grams_per_100g) || 0) * mlPerCan(s) }))
                .sort((a, b) => b.gCan - a.gCan);
              const total = rows.reduce((t, r) => t + r.gCan, 0);
              const mono = { fontFamily: "'JetBrains Mono',monospace" };
              return (
                <div key={s.id}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: C.text, marginBottom: s.formula_note || s.ph != null ? 2 : 6 }}>
                    {s.name}
                    <span style={{ fontSize: 12, color: C.muted, fontWeight: 600, marginLeft: 8 }}>{rows.length} ingredient{rows.length === 1 ? "" : "s"} · {fmtQ(total)} g/can{isRndSku(s) ? " · R&D formula — not in production" : ""}{s.active === false ? " · inactive SKU" : ""}</span>
                  </div>
                  {}
                  {(s.formula_note || s.ph != null) && (
                    <div style={{ fontSize: 12, color: C.muted, marginBottom: 6, lineHeight: 1.5 }}>
                      {[s.ph != null && `pH ${s.ph}`, s.brix != null && `Brix ${s.brix}`, s.density_g_ml != null && `density ${s.density_g_ml} g/mL`].filter(Boolean).join(" · ")}
                      {s.formula_note && <div>{s.formula_note}</div>}
                    </div>
                  )}
                  {rows.length === 0
                    ? <div style={{ fontSize: 13, color: C.muted }}>No BOM lines for this SKU yet.</div>
                    : <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                        <thead><tr style={{ color: C.muted, fontSize: 12 }}>
                          <th style={{ textAlign: "left", padding: "3px 6px 3px 0", fontWeight: 700 }}>Ingredient</th>
                          <th style={{ textAlign: "left", padding: "3px 6px", fontWeight: 700 }}>Vendor</th>
                          <th style={{ textAlign: "right", padding: "3px 6px", fontWeight: 700 }}>g / 100 g</th>
                          <th style={{ textAlign: "right", padding: "3px 0 3px 6px", fontWeight: 700 }}>g / can</th>
                        </tr></thead>
                        <tbody>{rows.map((r) => (
                          <tr key={(r.cost_code || "") + r.ingredient} style={{ borderTop: "1px solid " + C.border }}>
                            <td style={{ padding: "4px 6px 4px 0", color: C.text }}>{r.ingredient}{r.cost_code && <span style={{ ...mono, fontSize: 12, color: C.muted, marginLeft: 6 }}>{r.cost_code}</span>}</td>
                            <td style={{ padding: "4px 6px", color: C.muted, whiteSpace: "nowrap" }}>{r.vendor_id ? vendorName(r.vendor_id) : "—"}</td>
                            <td style={{ ...mono, padding: "4px 6px", textAlign: "right", color: C.muted }}>{fmtQ(r.grams_per_100g)}</td>
                            <td style={{ ...mono, padding: "4px 0 4px 6px", textAlign: "right", color: C.text }}>{fmtQ(r.gCan)}</td>
                          </tr>))}</tbody>
                      </table>}
                </div>
              );
            })}
          </div>
          <MoreInfo style={{ fontSize: 12.5, color: C.muted, marginTop: 12, lineHeight: 1.5 }}>
            Read from the live BOM. g / can = g / 100 g × can ml ÷ label basis — the same arithmetic a round's material prefill and the run cost use. Change the recipe in the BOM and this list follows; a Revise here is what bumps the revision.
          </MoreInfo>
        </div>
      )}

      {}
      {supabase && <LineResearch C={C} supabase={supabase} line={line} lines={lines} card={card} head={head} />}

      {}
      {line.key === "inspire" && supabase && <InspireSpec C={C} supabase={supabase} skus={lineSkus} bom={lineBom} card={card} head={head} />}

      {err && (
        <div style={{ ...card, borderColor: C.red + "66", display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ flex: 1, fontSize: 13.5, color: C.red }}>{err}</span>
          <button onClick={() => setErr(null)} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14, opacity: 0.6 }}>✕</button>
        </div>
      )}
      {approved && (
        <div style={{ ...card, borderColor: C.green + "66", display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ flex: 1, fontSize: 13.5, color: C.green }}>
            Production set to {fmtDate(approved.date)} — Purchasing, the Growth Engine, the Dashboard and the Risks view are all measuring off it now.
          </span>
          <button onClick={() => setApproved(null)} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14, opacity: 0.6 }}>✕</button>
        </div>
      )}

      {}
      {readyCycle && (
        <div style={{ ...card, borderColor: C.teal + "66" }}>
          <div style={head("", C.teal)}>Proposed production run · {line.name} {cycleTitle(readyCycle)} @ Rev {line.rev}</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
            <Stat label="Earliest production" value={fmtDate(proposal.productionDate)} color={C.teal}
              hint={proposal.bound === "materials"
                ? "set by lead time: order today, " + (proposal.critical[0]?.name || "materials") + " " + proposal.leadDays + "d + " + MAT_BUFFER_DAYS + "d freight"
                  + (earliest.blockedByCount ? " · open tasks finish " + fmtDate(earliest.date) : "")
                : proposal.bound === "copack"
                ? "set by the co-packer's " + proposal.runLeadDays + "d booking lead"
                  + (earliest.blockedByCount ? " · open tasks finish " + fmtDate(earliest.date) : "")
                : earliest.blockedByCount ? earliest.blockedByCount + " formula-dependent task" + (earliest.blockedByCount > 1 ? "s" : "") + " still open" : "nothing formula-dependent outstanding"} />
            <Stat label="Order by" value={fmtDate(proposal.orderBy)} color={proposal.slackDays <= 0 ? C.red : C.text}
              hint={(proposal.slackDays <= 0 ? "order today — every day later moves production a day" : proposal.slackDays + "d of slack")
                + (proposal.critical[0] ? " · longest lead: " + proposal.critical[0].name + " " + proposal.critical[0].days + "d" : "")} />
            <Stat label="Run cash" value={runCost ? fmt$(runCost.cash) : "—"}
              hint={runCost ? runCost.runTotal.toLocaleString() + " cans" : "set a mix on Purchasing"} />
          </div>
          {risk.total > 0 && (
            <div style={{ fontSize: 13.5, color: C.muted, lineHeight: 1.6, marginBottom: 12 }}>
              <b style={{ color: C.red }}>{fmt$(risk.total)}</b> of raw material on hand is not in any live formula — bought for a recipe that no longer exists.{" "}
              <button onClick={() => setShowRisk((v) => !v)} style={{ ...bG, padding: "2px 8px", fontSize: 12 }}>{showRisk ? "Hide" : "Show"} {risk.lines.length}</button>
            </div>
          )}
          {risk.total > 0 && showRisk && (
            <div style={{ marginBottom: 12 }}>
              {risk.lines.map((l) => (
                <div key={l.code} style={{ display: "flex", gap: 10, alignItems: "center", padding: "4px 10px", background: C.bg, borderRadius: 4, marginBottom: 3, fontSize: 13 }}>
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.ingredient}</span>
                  <span style={{ fontSize: 12, color: C.muted }}>{l.vendor_id ? vendorName(l.vendor_id) : "—"}</span>
                  <span style={{ fontSize: 12, color: C.muted, fontFamily: "'JetBrains Mono',monospace" }}>{fmtQ(l.on_hand)} {l.unit}</span>
                  <span style={{ fontSize: 13, color: C.red, fontFamily: "'JetBrains Mono',monospace", minWidth: 62, textAlign: "right" }}>{fmt$(l.value)}</span>
                </div>
              ))}
            </div>
          )}
          {earliest.gating.length > 0 && (
            <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.6, marginBottom: 12 }}>
              {proposal.bound === "tasks" ? "Gating this date" : "Still open (finishes " + fmtDate(earliest.date) + ")"}: {earliest.gating.slice(0, 6).map((t) => t.name).join(" · ")}{earliest.gating.length > 6 ? " · +" + (earliest.gating.length - 6) + " more" : ""}
            </div>
          )}
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <button disabled={busy === "approve"} onClick={() => approve(readyCycle)} style={{ ...bP, opacity: busy === "approve" ? 0.5 : 1 }}>
              {busy === "approve" ? "Writing…" : "Approve — set production to " + fmtDate(proposal.productionDate)}
            </button>
            <MoreInfo inline style={{ fontSize: 12.5, color: C.muted, lineHeight: 1.5 }}>
              Writes the target production date and pins run 1's order dates. Nothing has moved yet.
            </MoreInfo>
          </div>
        </div>
      )}

      {}
      <div style={head("", C.muted)}>Build cycles · {cycles.length}</div>
      {loading && <div style={{ fontSize: 13.5, color: C.muted }}>Loading BOM + inventory…</div>}
      {!loading && cycles.length === 0 && (
        <div style={{ ...card, fontSize: 13.5, color: C.muted, lineHeight: 1.6 }}>
          No build cycles yet. Add one for the round of samples you're waiting on — it's what turns "we reformulated again" into a record with a cost attached.
        </div>
      )}

      {cycles.map((c) => {
        const st = CYCLE_STATUS[c.status] || CYCLE_STATUS.planned;
        const open = openCycle === c.id;
        const plan = consumptionPlan(c, invByCode);
        const short = plan.some((l) => l.short);
        return (
          <div key={c.id} style={{ ...card, borderColor: open ? st.color + "66" : C.border }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }} onClick={() => setOpenCycle(open ? null : c.id)}>
              <span style={{ fontSize: 12, opacity: 0.7, transform: open ? "none" : "rotate(-90deg)", display: "inline-block" }}>▼</span>
              <span style={{ fontSize: 13.5, fontWeight: 700, whiteSpace: "nowrap" }}>Round</span>
              <input type="number" min="1" value={c.round ?? 1} title="Which round of samples this is — edit it if the number is wrong"
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setRound(c.id, Math.max(1, parseInt(e.target.value) || 1))}
                onBlur={(e) => setRoundAndCatchUp(c.id, Math.max(1, parseInt(e.target.value) || 1))}
                style={{ ...iS, width: 58, fontWeight: 700, textAlign: "center" }} />
              <input value={c.label || ""} placeholder="label (optional)" onClick={(e) => e.stopPropagation()}
                onChange={(e) => patchCycle(c.id, { label: e.target.value })}
                style={{ ...iS, width: 150, background: "transparent", border: "1px solid " + C.border }} />
              <span style={{ fontSize: 12, fontWeight: 700, color: st.color }}>{st.label}</span>
              <span style={{ fontSize: 12, color: C.muted }}>targets Rev {c.rev}</span>
              <div style={{ flex: 1 }} />
              {c.consumed && <span style={{ fontSize: 12, color: C.yellow }}>materials deducted</span>}
              {c.approvedAt && <span style={{ fontSize: 12, color: C.green }}>approved {c.approvedDate}</span>}
              <span style={{ fontSize: 12, color: C.muted }}>{c.samplesDue ? "samples due " + c.samplesDue : c.started}</span>
              <button onClick={(e) => { e.stopPropagation(); setCycles((cs) => cs.filter((x) => x.id !== c.id)); }}
                title="Delete this cycle" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14.5, opacity: 0.45 }}>✕</button>
            </div>

            {open && (
              <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid " + C.border }}>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
                  <div style={{ minWidth: 130 }}>
                    <div style={lbl}>Samples due</div>
                    <input type="date" value={c.samplesDue || ""} onChange={(e) => patchCycle(c.id, { samplesDue: e.target.value || null })} style={iS} />
                  </div>
                  <div style={{ minWidth: 130 }}>
                    <div style={lbl}>Status</div>
                    <select value={c.status} onChange={(e) => patchCycle(c.id, { status: e.target.value })} style={iS}>
                      {Object.keys(CYCLE_STATUS).map((k) => <option key={k} value={k}>{CYCLE_STATUS[k].label}</option>)}
                    </select>
                  </div>
                </div>

                {}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10, marginBottom: 14 }}>
                  <div>
                    <div style={lbl}>What this round is trying to fix</div>
                    <RichText C={C} value={c.goal || ""} onChange={(v) => patchCycle(c.id, { goal: v })}
                      storageKey="goal" minHeight={92}
                      placeholder="e.g. kill the bitter finish, hold kava at 30 mg — bullets, bold, and drag the corner for more room" />
                  </div>
                  <div>
                    <div style={lbl}>What changed vs the last formula</div>
                    <RichText C={C} value={c.changed || ""} onChange={(v) => patchCycle(c.id, { changed: v })}
                      storageKey="changed" minHeight={92}
                      placeholder="e.g. switched Sol Nutra → Kalani · removed L-theanine · kvl 200 → 150" />
                  </div>
                  <div>
                    <div style={lbl}>Verdict / tasting notes</div>
                    <RichText C={C} value={c.verdict || ""} onChange={(v) => patchCycle(c.id, { verdict: v })}
                      storageKey="verdict" minHeight={92}
                      placeholder="How it came back — and why that's a revise or a go" />
                  </div>
                  <div>
                    <div style={lbl}>Next steps</div>
                    <RichText C={C} value={c.nextSteps || ""} onChange={(v) => patchCycle(c.id, { nextSteps: v })}
                      storageKey="nextSteps" minHeight={92}
                      placeholder="What this round hands to the next one — who owns it and by when" />
                  </div>
                </div>

                {}
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6, flexWrap: "wrap" }}>
                  <div style={head("", C.muted)}>Materials this batch burns</div>
                  <div style={{ flex: 1 }} />
                  <span style={{ fontSize: 12, color: C.muted }}>bench batch</span>
                  <input type="number" min="1" value={c.batchCans ?? 24} onChange={(e) => patchCycle(c.id, { batchCans: Math.max(1, parseInt(e.target.value) || 1) })}
                    style={{ ...iS, width: 70 }} />
                  <span style={{ fontSize: 12, color: C.muted }}>can-equivalents</span>
                  <button disabled={c.consumed} onClick={() => prefill(c)} style={{ ...bG, opacity: c.consumed ? 0.4 : 1 }}>Fill from BOM</button>
                </div>
                {(c.materials || []).length === 0 && (
                  <div style={{ fontSize: 13, color: C.muted, marginBottom: 10, lineHeight: 1.5 }}>
                    Nothing listed. “Fill from BOM” explodes the live formula at bench scale — then edit the quantities to what actually went into the batch.
                  </div>
                )}
                {(c.materials || []).map((m, i) => {
                  const l = plan.find((x) => x.code === m.code);
                  return (
                    <div key={m.code + i} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 10px", background: C.bg, borderRadius: 4, marginBottom: 3, fontSize: 13 }}>
                      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.ingredient}</span>
                      <input type="number" step="0.001" min="0" disabled={c.consumed} value={m.qty}
                        onChange={(e) => patchCycle(c.id, { materials: c.materials.map((x, j) => j === i ? { ...x, qty: Math.max(0, parseFloat(e.target.value) || 0) } : x) })}
                        style={{ ...iS, width: 84, textAlign: "right", opacity: c.consumed ? 0.6 : 1 }} />
                      <span style={{ fontSize: 12, color: C.muted, minWidth: 22 }}>{m.unit}</span>
                      <span style={{ fontSize: 12, color: l?.short ? C.red : C.muted, fontFamily: "'JetBrains Mono',monospace", minWidth: 128, textAlign: "right" }}>
                        on hand {fmtQ(l?.from ?? 0)} → {fmtQ(l?.to ?? 0)}
                      </span>
                      {!c.consumed && (
                        <button onClick={() => patchCycle(c.id, { materials: c.materials.filter((_, j) => j !== i) })}
                          style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13.5, opacity: 0.45 }}>✕</button>
                      )}
                    </div>
                  );
                })}
                {short && !c.consumed && (
                  <div style={{ fontSize: 13, color: C.red, margin: "6px 0", lineHeight: 1.5 }}>
                    Some lines take more than the ledger says is on hand. Deducting will floor those at zero — worth fixing the on-hand figure on Purchasing › Inventory first.
                  </div>
                )}
                {(c.materials || []).length > 0 && (
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8 }}>
                    {!c.consumed
                      ? <button disabled={busy === c.id} onClick={() => deduct(c)} style={{ ...bP, opacity: busy === c.id ? 0.5 : 1 }}>{busy === c.id ? "Writing…" : "Deduct from inventory"}</button>
                      : <button disabled={busy === c.id} onClick={() => undeduct(c)} style={bG}>{busy === c.id ? "Writing…" : "Undo deduction"}</button>}
                    {c.consumed
                      ? <span style={{ fontSize: 12.5, color: C.muted }}>{"Deducted " + c.consumedAt + " — Purchasing nets its next run against what's left."}</span>
                      : <MoreInfo inline style={{ fontSize: 12.5, color: C.muted }}>Writes raw_inventory on-hand down by these quantities.</MoreInfo>}
                  </div>
                )}

                {}
                {isOpen(c) && (
                  <div style={{ marginTop: 16, paddingTop: 12, borderTop: "1px solid " + C.border, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <button onClick={() => setConfirmClose({ cycleId: c.id, exit: "revise" })} style={{ ...bG, color: C.accent, borderColor: C.accent + "66" }}>
                      Revise → {line.name} Rev {line.rev + 1}
                    </button>
                    <button onClick={() => setConfirmClose({ cycleId: c.id, exit: "ready" })} style={{ ...bG, color: C.teal, borderColor: C.teal + "66" }}>
                      Ready for production
                    </button>
                    <MoreInfo inline style={{ fontSize: 12.5, color: C.muted, lineHeight: 1.5 }}>
                      Revise reopens {reviseImpact.redo.length} finished task{reviseImpact.redo.length === 1 ? "" : "s"} and pushes {reviseImpact.pushed.length}. Ready proposes a run.
                    </MoreInfo>
                  </div>
                )}
                {c.status === "ready" && !c.approvedAt && (
                  <div style={{ marginTop: 14, fontSize: 13, color: C.teal, lineHeight: 1.5 }}>
                    Frozen at {line.name} Rev {line.rev}. The proposed run is at the top of this page — nothing downstream moves until you approve it.
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}

      {}
      {confirmClose && (() => {
        const c = cycles.find((x) => x.id === confirmClose.cycleId);
        if (!c) return null;
        const revise = confirmClose.exit === "revise";
        return (
          <div onClick={() => setConfirmClose(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 200, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
            <div onClick={(e) => e.stopPropagation()} style={{ background: C.modalBg, border: "1px solid " + C.borderLight, borderRadius: 10, width: 580, maxWidth: "100%", maxHeight: "86vh", overflowY: "auto", padding: 20 }}>
              <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>
                {revise ? `${line.name} ${cycleTitle(c)} → Revise (Rev ${line.rev + 1})` : `${cycleTitle(c)} → Ready for production`}
              </div>
              {revise ? (
                <>
                  <div style={{ fontSize: 13.5, color: C.muted, lineHeight: 1.6, marginBottom: 14 }}>
                    This round changed the formula. Everything formula-dependent finished against {line.name} Rev {line.rev} or earlier is reopened and re-dated from today; work behind it just moves. Round {(c.round || 1) + 1} opens automatically.
                  </div>
                  <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
                    <Stat label="Reopened" value={reviseImpact.redo.length} color={C.accent} />
                    <Stat label="Pushed" value={reviseImpact.pushed.length} color={C.yellow} />
                    <Stat label="Rework days" value={reviseImpact.reworkDays} />
                    <Stat label="Latest finish slips" value={reviseImpact.slipDays + "d"} color={reviseImpact.slipDays > 0 ? C.red : C.green} />
                  </div>
                  {reviseImpact.redo.length > 0 && (
                    <div style={{ marginBottom: 14 }}>
                      <div style={head("Reopened — has to be redone", C.accent)} />
                      {reviseImpact.redo.map((t) => (
                        <div key={t.id} style={{ fontSize: 13, padding: "4px 10px", background: C.card, borderRadius: 4, marginBottom: 3 }}>{t.name}</div>
                      ))}
                    </div>
                  )}
                  {reviseImpact.redo.length === 0 && (
                    <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.5, marginBottom: 14, padding: "10px 12px", background: C.card, borderRadius: 6 }}>
                      Nothing is tracked as formula-dependent yet, so this reopens nothing. Tick the work that gets redone under Timeline › ⚗ Formula and the next revise will catch it.
                    </div>
                  )}
                </>
              ) : (
                <div style={{ fontSize: 13.5, color: C.muted, lineHeight: 1.6, marginBottom: 14 }}>
                  Freezes {line.name} at Rev {line.rev} and builds a proposed production run — earliest date both the outstanding formula-dependent work and the vendor lead times allow, the order date that implies, run cash, and the raw material this recipe no longer uses. It proposes; you approve.
                </div>
              )}
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button onClick={() => setConfirmClose(null)} style={bG}>Cancel</button>
                <button onClick={() => revise ? closeRevise(c) : closeReady(c)} style={bP}>
                  {revise ? "Commit " + line.name + " Rev " + (line.rev + 1) : "Freeze + propose a run"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
