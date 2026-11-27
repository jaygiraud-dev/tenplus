import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { Segmented } from "../ui";
import Outreach from "../outreach/Outreach";
import { openApp, OUTREACH_AUDIENCE_KEY } from "../../lib/appNav";

export const OUTREACH_AUDIENCES = [
  { value: "raise", label: "Investors" },
  { value: "retail", label: "Retailers" },
  { value: "vendor", label: "Vendors" },
  { value: "press", label: "Press" },
  { value: "creator", label: "Creators" },
];

const saved = () => {
  try { const v = localStorage.getItem(OUTREACH_AUDIENCE_KEY); return OUTREACH_AUDIENCES.some((a) => a.value === v) ? v : "raise"; } catch { return "raise"; }
};

export default function MailOutreach({ C }) {
  const [audience, setAudience] = useState(saved);
  useEffect(() => { try { localStorage.setItem(OUTREACH_AUDIENCE_KEY, audience); } catch {} }, [audience]);
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "flex-start", marginBottom: 4 }}>
        <Segmented C={C} label="Audience" value={audience} onChange={setAudience} options={OUTREACH_AUDIENCES} />
      </div>
      <Outreach key={audience} C={C} supabase={supabase} audience={audience}
        onOpenRaiseSettings={() => openApp({ tab: "powerman", jacuzzi: { layer: "financial", financialSub: "raise" } })} />
    </div>
  );
}
