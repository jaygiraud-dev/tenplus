import { useState } from "react";
import { btsOf } from "../../lib/btsPhotos";
import { saveBts } from "../../lib/contentData";
import { FS, Button, btnH } from "./cardSizes";

const WHO = { dylan: "Dylan", hendra: "Hendra" };
const day = (iso) => { try { return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }); } catch { return ""; } };

export default function BtsTick({ C, card, phone, supabase, onPatched, me }) {
  const b = btsOf(card);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = async (state) => {
    setBusy(true); setErr("");
    const res = await saveBts(supabase, card.id, state, me || null, card);
    setBusy(false);
    if (res?.error) setErr(res.error.message || "Could not save"); else onPatched?.(card.id, res.patch);
  };
  const tap = { minHeight: btnH(phone), padding: "0 14px" };
  const link = { background: "none", border: 0, padding: 0, font: "inherit", fontSize: FS.meta, fontWeight: 700, color: C.tealText, cursor: "pointer", minHeight: phone ? 44 : undefined };
  return (
    <div data-testid="bts-tick" style={{ display: "grid", gap: 8 }}>
      {b ? (
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <b style={{ fontSize: FS.body, color: b.state === "done" ? C.tealText : C.text2 }}>
            {b.state === "done" ? "✓ BTS photos taken" : "Skipped this time"}
            <span style={{ fontWeight: 500, color: C.text2 }}>{[WHO[b.by], day(b.at)].filter(Boolean).length ? " · " + [WHO[b.by], day(b.at)].filter(Boolean).join(", ") : ""}</span>
          </b>
          <button type="button" data-testid="bts-change" disabled={busy} onClick={() => set("")} style={link}>Change</button>
        </div>
      ) : (
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <Button C={C} kind="primary" data-testid="bts-done" disabled={busy} style={tap} onClick={() => set("done")}>✓ I took them</Button>
          <button type="button" data-testid="bts-skip" disabled={busy} onClick={() => set("skip")} style={link}>Skip this time</button>
        </div>
      )}
      {err && <span style={{ fontSize: FS.meta, color: C.rose }}>{err}</span>}
    </div>
  );
}
