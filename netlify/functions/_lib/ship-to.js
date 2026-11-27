
const DEFAULT_SHIP_TO = {
  shipto_name: "Good Spring Bev Co",
  shipto_attn: "Attn: House of Acme",
  shipto_address: "200 Industrial Way, Unit 100",
  shipto_city: "Lakeside",
  shipto_state: "FL",
  shipto_zip: "33000",
  shipto_country: "United States",
  shipto_notes: [
    "Put the PO number or \"House of Acme\" on the bill of lading.",
    "Receiving Mon–Fri, 9am–3pm, by appointment: Mitch@goodspring.example, 555 010 0100.",
    "No loading dock: liftgate delivery required (forklift at ground level).",
  ].join("\n"),
};

const KEYS = Object.keys(DEFAULT_SHIP_TO);
const clean = (v) => String(v ?? "").trim();

function shipToFrom(profile) {
  const p = profile || {};
  const own = clean(p.shipto_name) && clean(p.shipto_address);
  const v = Object.fromEntries(KEYS.map((k) => [k, clean(own ? p[k] : DEFAULT_SHIP_TO[k])]));
  const cityState = [v.shipto_city, v.shipto_state].filter(Boolean).join(", ");
  const cityLine = [cityState, v.shipto_zip].filter(Boolean).join(" ");
  return {
    name: v.shipto_name,
    lines: [v.shipto_attn, v.shipto_address, cityLine].filter(Boolean),
    cityState,
    notes: v.shipto_notes.split(/\r?\n/).map(clean).filter(Boolean),
  };
}

async function loadShipTo(supabase) {
  try {
    const { data, error } = await supabase.from("company_profile").select("key, value").in("key", KEYS);
    if (error) throw error;
    return shipToFrom(Object.fromEntries((data || []).map((r) => [r.key, r.value])));
  } catch {
    return shipToFrom(null);
  }
}

module.exports = { DEFAULT_SHIP_TO, shipToFrom, loadShipTo };
