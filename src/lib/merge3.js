
import { normFormula } from "./formulaGate.js";

export function canon(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
  return "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}";
}

const same = (a, b) => canon(a) === canon(b);
const isPlainObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const byId = (arr, key) => { const m = new Map(); for (const x of arr || []) if (x && x[key] != null) m.set(x[key], x); return m; };
const idSet = (...lists) => { const s = new Set(); for (const l of lists) for (const x of l || []) s.add(x); return s; };

const CHECK = /^[□☐☑✓✅]\s/;
const lineKey = l => l.trim().replace(/^[□☐☑✓✅]\s*/, "").trim().toLowerCase();

export function mergeNotes(base, remote, local) {
  if (remote === local) return local;
  if (base === local) return remote;
  if (base === remote) return local;

  const split = s => (s || "").split("\n");
  const index = lines => { const m = new Map(); lines.forEach(l => { if (CHECK.test(l.trim())) m.set(lineKey(l), l); }); return m; };

  const bL = split(base), rL = split(remote), lL = split(local);
  const bI = index(bL), rI = index(rL), lI = index(lL);
  const out = [];
  const taken = new Set();

  for (const line of rL) {
    if (!CHECK.test(line.trim())) {
      if (lL.some(x => x.trim() === line.trim()) || !bL.some(x => x.trim() === line.trim())) out.push(line);
      continue;
    }
    const k = lineKey(line);
    taken.add(k);
    if (lI.has(k)) {
      const b = bI.get(k), l = lI.get(k);
      out.push(b != null && l.trim() === b.trim() ? line : l);
    } else if (!bI.has(k)) {
      out.push(line);
    }
  }

  for (const line of lL) {
    if (!CHECK.test(line.trim())) {
      if (!out.some(x => x.trim() === line.trim()) && !bL.some(x => x.trim() === line.trim())) out.push(line);
      continue;
    }
    const k = lineKey(line);
    if (taken.has(k)) continue;
    if (!bI.has(k)) out.push(line);
  }

  return out.join("\n");
}

export function mergeRecord(base, remote, local, nested = {}) {
  const out = { ...remote };
  for (const k of new Set([...Object.keys(remote || {}), ...Object.keys(local || {})])) {
    const b = base ? base[k] : undefined, r = remote ? remote[k] : undefined, l = local ? local[k] : undefined;
    if (same(l, r)) { out[k] = r; continue; }
    if (k === "n" && typeof l === "string" && typeof r === "string") { out[k] = mergeNotes(base ? base.n : "", r, l); continue; }
    if (nested[k] && Array.isArray(r) && Array.isArray(l)) { out[k] = mergeList(b, r, l, nested[k]); continue; }
    if (isPlainObj(r) && isPlainObj(l)) { out[k] = mergeRecord(isPlainObj(b) ? b : undefined, r, l); continue; }
    out[k] = same(l, b) ? r : l;
  }
  for (const k of Object.keys(out)) {
    const inR = remote && k in remote, inL = local && k in local;
    if (!inR && !inL) delete out[k];
  }
  return out;
}

export function mergeList(base, remote, local, key = "id", nested = {}) {
  const bM = byId(base, key), rM = byId(remote, key), lM = byId(local, key);
  const out = [];
  const emitted = new Set();

  const resolve = id => {
    const b = bM.get(id), r = rM.get(id), l = lM.get(id);
    if (l && r) return same(l, r) ? r : (!b ? l : same(l, b) ? r : same(r, b) ? l : mergeRecord(b, r, l, nested));
    if (l) return b && same(l, b) ? null : l;
    if (r) return b && same(r, b) ? null : r;
    return null;
  };

  const ids = (arr) => (arr || []).map((x) => x && x[key]).filter((v) => v != null);
  const seqIn = (arr, keep) => ids(arr).filter((id) => keep.has(id));
  const reordered = (side) => {
    const shared = new Set(ids(side).filter((id) => bM.has(id)));
    return seqIn(base, shared).join("\u0001") !== seqIn(side, shared).join("\u0001");
  };
  const useLocal = !!base && reordered(local) && !reordered(remote);
  const primary = useLocal ? local : remote, secondary = useLocal ? remote : local;

  for (const x of primary || []) {
    const id = x && x[key]; if (id == null || emitted.has(id)) continue;
    emitted.add(id);
    const m = resolve(id); if (m) out.push(m);
  }
  let prev = null;
  for (const x of secondary || []) {
    const id = x && x[key]; if (id == null) continue;
    if (emitted.has(id)) { prev = id; continue; }
    emitted.add(id);
    const m = resolve(id);
    if (m) {
      const at = prev == null ? 0 : out.findIndex((r) => r && r[key] === prev) + 1;
      out.splice(at, 0, m);
      prev = id;
    }
  }
  return out;
}

export function mergeGanttDoc(base, remote, local) {
  const b = base || {};
  return {
    tasks:   mergeList(b.tasks,   remote.tasks,   local.tasks),
    targets: mergeList(b.targets, remote.targets, local.targets),
    notes:   mergeList(b.notes,   remote.notes,   local.notes),
    roadmap: Array.isArray(local.roadmap) || Array.isArray(remote.roadmap)
      ? mergeList(b.roadmap, remote.roadmap, local.roadmap)
      : mergeRecord(b.roadmap, remote.roadmap, local.roadmap),
    company: mergeRecord(b.company, remote.company, local.company),
    formula: (() => {
      if (!remote.formula && !local.formula) return undefined;
      const bf = normFormula(b.formula), rf = normFormula(remote.formula), lf = normFormula(local.formula);
      const lines = {};
      for (const k of rf.order) {
        const bl = bf.lines[k] || {}, rl = rf.lines[k], ll = lf.lines[k];
        lines[k] = {
          ...rl,
          rev: Math.max(rl.rev || 1, ll.rev || 1),
          nextRound: Math.max(rl.nextRound || 1, ll.nextRound || 1),
          revisions: mergeList(bl.revisions, rl.revisions, ll.revisions),
          blockers: mergeList(bl.blockers, rl.blockers, ll.blockers),
          cycles: mergeList(bl.cycles, rl.cycles, ll.cycles),
        };
      }
      return { v: 2, order: rf.order, lines };
    })(),
  };
}

export function parseDoc(raw) {
  if (!raw) return null;
  try {
    const p = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (Array.isArray(p)) return { tasks: p };
    return {
      tasks: Array.isArray(p.tasks) ? p.tasks : [],
      targets: Array.isArray(p.targets) ? p.targets : undefined,
      company: p.company && typeof p.company === "object" ? p.company : undefined,
      notes: Array.isArray(p.notes) ? p.notes : undefined,
      roadmap: p.roadmap,
      formula: p.formula && typeof p.formula === "object" && !Array.isArray(p.formula) ? p.formula : undefined,
      deleted_task_ids: Array.isArray(p.deleted_task_ids) ? p.deleted_task_ids.filter(x => typeof x === "string") : undefined,
    };
  } catch { return null; }
}

export function mergeSupplyDoc(base, remote, local) {
  const b = base || {};
  const delSup = idSet(remote.deleted_supplier_ids, local.deleted_supplier_ids);
  const delDoc = idSet(remote.deleted_document_ids, local.deleted_document_ids);
  return {
    suppliers: mergeList(b.suppliers, remote.suppliers, local.suppliers, "id", { products: "code" })
      .filter(s => !delSup.has(s.id)),
    documents: mergeList(b.documents, remote.documents, local.documents)
      .filter(d => !delDoc.has(d.id)),
    flags: mergeList(b.flags, remote.flags, local.flags),
    pending_actions: mergeList(b.pending_actions, remote.pending_actions, local.pending_actions),
    vendor_types: mergeList(b.vendor_types, remote.vendor_types, local.vendor_types, "key"),
    deleted_supplier_ids: [...delSup],
    deleted_document_ids: [...delDoc],
  };
}

export function parseSupplyDoc(raw) {
  if (!raw) return null;
  try {
    const p = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!p || typeof p !== "object" || Array.isArray(p)) return null;
    const arr = v => (Array.isArray(v) ? v : []);
    return {
      suppliers: arr(p.suppliers),
      documents: arr(p.documents),
      flags: arr(p.flags),
      pending_actions: arr(p.pending_actions),
      vendor_types: arr(p.vendor_types),
      deleted_supplier_ids: arr(p.deleted_supplier_ids),
      deleted_document_ids: arr(p.deleted_document_ids),
    };
  } catch { return null; }
}
