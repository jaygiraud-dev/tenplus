import { useEffect } from "react";
import { Flag } from "../ui";
import MoreInfo from "../MoreInfo";
import { Sheet } from "../../pages/pwa/kit";
import { LINKEDIN_TEMPLATES } from "../../lib/linkedinTemplates";
import { barCheck } from "../../lib/linkedinPost";

export default function LinkedInPostPicker({ C, phone = false, busy = false, error = "", onPick, onClose, bar = null }) {
  useEffect(() => {
    if (phone) return undefined;
    const onKey = (e) => { if (e.key === "Escape") onClose?.(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phone, onClose]);
  const list = (
    <div style={{ display: "grid", gap: 8 }}>
      {error && <Flag C={C} tone="rose">{error}</Flag>}
      {LINKEDIN_TEMPLATES.map((t) => (
        <button key={t.id} type="button" disabled={busy} onClick={() => onPick(t.id)} data-template={t.id}
          style={{ textAlign: "left", font: "inherit", background: C.inset, border: `1px solid ${C.border}`, borderRadius: 12, padding: phone ? "12px 14px" : "11px 14px", minHeight: phone ? 44 : undefined, color: C.text, cursor: busy ? "default" : "pointer", display: "grid", gap: 2 }}>
          <span style={{ fontSize: 15, fontWeight: 800 }}>{t.title}</span>
          <span style={{ fontSize: 13, color: C.text2 }}>Like {t.reference.creator} · {t.when}</span>
          <span style={{ fontSize: 12.5, color: C.text2 }}>{t.reference.metrics}</span>
          {(() => {
            const chk = barCheck(t.reference, bar);
            const tag = chk.below ? "Below the bar" : t.reference.checked === false ? "Reference not checked here yet" : chk.passes ? "Passes the bar" : "Numbers not checked";
            const ok = !chk.below && t.reference.checked !== false && chk.passes;
            return <span data-template-bar style={{ justifySelf: "start", fontSize: 12.5, fontWeight: 700, borderRadius: 999, padding: "2px 10px", background: ok ? C.tealTint : C.amberTint, color: ok ? C.tealText : C.amber, border: "1px solid " + (ok ? C.tealLine : C.amberLine) }}>{tag}</span>;
          })()}
        </button>
      ))}
      <MoreInfo style={{ fontSize: 13, color: C.text2 }}>Each is the structure of a LinkedIn post that worked for another founder. You get a new card with the parts and a question under each; you only write the copy. Nothing is posted for you. "Not checked here yet": the card on the board has the new reference; this template still has the earlier post's parts.</MoreInfo>
    </div>
  );
  if (phone) return <Sheet C={C} title="New LinkedIn post" onClose={onClose}>{list}</Sheet>;
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", backdropFilter: "blur(2px)", zIndex: 60, display: "flex", justifyContent: "center", alignItems: "flex-start", padding: "48px 16px", overflowY: "auto" }}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label="New LinkedIn post"
        style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 20, boxShadow: C.shadowLoud, width: "100%", maxWidth: 560, padding: 24 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
          <div style={{ fontSize: 22, fontWeight: 800, color: C.text, flex: 1 }}>New LinkedIn post</div>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", color: C.text2, fontSize: 20, cursor: "pointer" }}>✕</button>
        </div>
        {list}
      </div>
    </div>
  );
}
