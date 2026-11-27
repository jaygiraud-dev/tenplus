import { useEffect, useRef, useState } from "react";
import { Pill, tone } from "../ui";
import MoreInfo from "../MoreInfo";
import { LINE, LEVELS, SAMPLE_LINES, stateFlag } from "../../lib/lineInterest";
import { loadAccountInterest, saveInterest } from "../../lib/lineInterestData";

const who = () => { try { return localStorage.getItem("tenplus_user") || null; } catch { return null; } };

export default function LineInterestBlock({ C, supabase, account, rules }) {
  const [rows, setRows] = useState(null);
  const [missing, setMissing] = useState(false);
  const [err, setErr] = useState(null);
  const id = account?.id;
  useEffect(() => {
    if (!id) return undefined;
    let alive = true;
    loadAccountInterest(supabase, id).then((r) => { if (alive) { setRows(r.rows); setMissing(r.missing); } }, (e) => alive && setErr(e.message));
    return () => { alive = false; };
  }, [supabase, id]);
  if (!id) return null;
  const lines = [...SAMPLE_LINES, ...(rows || []).map((r) => r.line).filter((l) => !SAMPLE_LINES.includes(l) && LINE[l])];
  return (
    <div data-testid="line-interest" style={{ border: `1px solid ${C.borderLight || C.border}`, borderRadius: 12, padding: 12, background: C.inset || C.bg, display: "grid", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 15, fontWeight: 700, color: C.text }}>Interest in other lines</span>
        <MoreInfo inline style={{ fontSize: 12.5, color: C.muted }}>
          What this account said about the INSPIRE (kratom) and UPBEAT (kanna) sample cans. Cases are 24-can cases they said they'd take. It adds up on Operations › R&D / Formulation › Questions, under the second-drink question — retailer interest, not a decision. Press a chosen chip again to clear it.
        </MoreInfo>
      </div>
      {missing && <div style={{ fontSize: 13.5, color: C.text2 || C.muted }}>Not set up yet — the line interest table hasn't been created.</div>}
      {err && <div role="alert" style={{ display: "flex", gap: 8, fontSize: 13.5, color: tone(C, "rose").fg }}><span>{err}</span><button onClick={() => setErr(null)} aria-label="Dismiss" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer" }}>✕</button></div>}
      {rows && !missing && lines.map((line) => (
        <LineRow key={line} C={C} line={line} account={account} rules={rules}
          row={rows.find((r) => r.line === line) || null}
          onSave={async (input, existing) => {
            try {
              const saved = await saveInterest(supabase, { account_id: id, line, ...input }, { by: who(), existing });
              setRows((rs) => [...rs.filter((r) => r.line !== line), ...(saved ? [saved] : [])]);
              return saved;
            } catch (e) { setErr(e.message); return existing; }
          }} />
      ))}
    </div>
  );
}

function LineRow({ C, line, account, rules, row, onSave }) {
  const L = LINE[line];
  const [f, setF] = useState({ cases: row?.cases ?? "", note: row?.note || "", via: row?.via || "" });
  const dirty = useRef(false);
  const rowRef = useRef(row);
  const chain = useRef(Promise.resolve());
  const timer = useRef(null);
  const fRef = useRef(f);
  rowRef.current = row;
  fRef.current = f;
  useEffect(() => { if (!dirty.current) setF({ cases: row?.cases ?? "", note: row?.note || "", via: row?.via || "" }); }, [row?.id, row?.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (patch) => {
    chain.current = chain.current.then(async () => {
      const cur = rowRef.current;
      const next = { level: cur?.level ?? null, cases: cur?.cases ?? null, note: cur?.note ?? null, via: cur?.via ?? null, ...patch };
      const saved = await onSave(next, cur);
      rowRef.current = saved;
    });
    return chain.current;
  };
  const flush = () => {
    clearTimeout(timer.current);
    if (!dirty.current) return;
    dirty.current = false;
    const cur = rowRef.current, f = fRef.current;
    const same = String(cur?.cases ?? "") === String(f.cases ?? "") && (cur?.note || "") === f.note.trim() && (cur?.via || "") === f.via.trim();
    if (!same) save({ cases: f.cases === "" ? null : f.cases, note: f.note, via: f.via });
  };
  useEffect(() => { if (!dirty.current) return undefined; timer.current = setTimeout(flush, 900); return () => clearTimeout(timer.current); }); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => flush(), []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (p) => { dirty.current = true; setF((x) => ({ ...x, ...p })); };

  const level = row?.level || null;
  const flag = level && level !== "not_interested" ? stateFlag(line, account, rules) : { flag: null };
  const input = { width: "100%", padding: "7px 9px", background: C.inputBg || C.card, border: `1px solid ${C.borderLight || C.border}`, borderRadius: 8, color: C.text, fontSize: 14, fontFamily: "inherit", outline: "none", boxSizing: "border-box" };
  const lab = { display: "grid", gap: 4, fontSize: 12.5, fontWeight: 700, color: C.text2 || C.muted };
  return (
    <div data-line={line} style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 14, fontWeight: 700, color: C.text, minWidth: 110 }}>{L.label} <span style={{ fontWeight: 400, color: C.text2 || C.muted }}>· {L.what}</span></span>
        <div role="group" aria-label={`${L.label} interest`} style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
          {LEVELS.map((lv) => {
            const on = level === lv.key;
            const k = tone(C, lv.tone || undefined);
            return (
              <button key={lv.key} aria-pressed={on} title={on ? "Press again to clear" : undefined}
                onClick={() => save({ level: on ? null : lv.key })}
                style={{ font: "inherit", fontSize: 13, fontWeight: on ? 800 : 700, padding: "5px 11px", borderRadius: 999, minHeight: 32, cursor: "pointer",
                  background: on ? (lv.tone ? k.solid : C.text) : "transparent", color: on ? (lv.tone ? k.on : C.bg) : C.text2 || C.muted,
                  border: `1px solid ${on ? "transparent" : C.border}` }}>
                {lv.label}
              </button>
            );
          })}
        </div>
        {flag.flag && <Pill C={C} tone={flag.flag === "blocked" ? "rose" : "amber"}>{flag.flag === "blocked" ? `${flag.label} — not counted` : flag.label}</Pill>}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "90px 1fr 1fr", gap: 8 }} onBlur={flush}>
        <label style={lab}>Cases<input style={input} type="number" min="0" step="0.5" inputMode="decimal" value={f.cases} onChange={(e) => set({ cases: e.target.value })} /></label>
        <label style={lab}>Note<input style={input} value={f.note} onChange={(e) => set({ note: e.target.value })} placeholder="What they said" /></label>
        <label style={lab}>Heard from<input style={input} value={f.via} onChange={(e) => set({ via: e.target.value })} placeholder="Mitch Sullivan, samples" /></label>
      </div>
    </div>
  );
}
