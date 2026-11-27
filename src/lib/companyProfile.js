
export const PROFILE_GROUPS = [
  { key: "company", label: "Company", fields: [
    { key: "legal_name", label: "Legal name" },
    { key: "dba", label: "DBA / brand" },
    { key: "ein", label: "Federal EIN / tax ID" },
    { key: "entity_type", label: "Entity type (corporation, LLC…)" },
    { key: "state_of_incorporation", label: "State / province of incorporation" },
    { key: "year_established", label: "Year established" },
    { key: "duns", label: "DUNS number" },
    { key: "resale_permit", label: "Resale / seller's permit number" },
  ] },
  { key: "address", label: "Address & contact", fields: [
    { key: "address", label: "Street address" },
    { key: "city", label: "City" },
    { key: "state", label: "State" },
    { key: "zip", label: "ZIP" },
    { key: "country", label: "Country" },
    { key: "phone", label: "Phone" },
    { key: "email", label: "Email" },
    { key: "website", label: "Website" },
  ] },
  { key: "shipto", label: "Ship-to (co-packer)", fields: [
    { key: "shipto_name", label: "Ship-to name" },
    { key: "shipto_attn", label: "Attention line" },
    { key: "shipto_address", label: "Street address" },
    { key: "shipto_city", label: "City" },
    { key: "shipto_state", label: "State" },
    { key: "shipto_zip", label: "ZIP" },
    { key: "shipto_country", label: "Country" },
    { key: "shipto_notes", label: "Delivery instructions on POs (one per line)", multiline: true },
  ] },
  { key: "people", label: "Officers & accounts payable", fields: [
    { key: "officer1_name", label: "Officer 1 name" },
    { key: "officer1_title", label: "Officer 1 title" },
    { key: "officer1_email", label: "Officer 1 email" },
    { key: "officer1_phone", label: "Officer 1 phone" },
    { key: "officer2_name", label: "Officer 2 name" },
    { key: "officer2_title", label: "Officer 2 title" },
    { key: "officer2_email", label: "Officer 2 email" },
    { key: "ap_name", label: "Accounts payable contact" },
    { key: "ap_email", label: "Accounts payable email" },
    { key: "ap_phone", label: "Accounts payable phone" },
  ] },
  { key: "bank", label: "Bank", fields: [
    { key: "bank_name", label: "Bank name" },
    { key: "bank_address", label: "Branch address" },
    { key: "bank_contact_name", label: "Bank officer / contact" },
    { key: "bank_contact_email", label: "Bank contact email" },
    { key: "bank_contact_phone", label: "Bank contact phone" },
    { key: "bank_account_name", label: "Account name" },
    { key: "bank_account_type", label: "Account type (checking…)" },
    { key: "bank_account_number", label: "Account number", secret: true },
    { key: "bank_routing_number", label: "Routing (ABA) number", secret: true },
    { key: "bank_swift", label: "SWIFT / BIC" },
  ] },
  { key: "refs", label: "Trade references", fields: [1, 2, 3].flatMap((n) => [
    { key: `ref${n}_name`, label: `Reference ${n} — company` },
    { key: `ref${n}_contact`, label: `Reference ${n} — contact` },
    { key: `ref${n}_phone`, label: `Reference ${n} — phone` },
    { key: `ref${n}_email`, label: `Reference ${n} — email` },
  ]) },
];
export const PROFILE_FIELDS = PROFILE_GROUPS.flatMap((g) => g.fields.map((f) => ({ ...f, group: g.key })));
export const PROFILE_KEYS = PROFILE_FIELDS.map((f) => f.key);
export const SECRET_KEYS = new Set(PROFILE_FIELDS.filter((f) => f.secret).map((f) => f.key));

export const DERIVED = [
  { key: "legal_name_dba", label: "Legal name, DBA brand (one line)", make: (v) => (v.legal_name ? `${v.legal_name}${v.dba ? `, DBA ${v.dba}` : ""}` : "") },
  { key: "city_state_zip", label: "City, State ZIP (one line)", make: (v) => line(v.city, v.state, v.zip) },
  { key: "full_address", label: "Full address (one line)", make: (v) => [v.address, line(v.city, v.state, v.zip)].filter(Boolean).join(", ") },
  { key: "shipto_city_state_zip", label: "Ship-to City, State ZIP (one line)", make: (v) => line(v.shipto_city, v.shipto_state, v.shipto_zip) },
  { key: "shipto_full_address", label: "Ship-to full address (one line)", make: (v) => [v.shipto_address, line(v.shipto_city, v.shipto_state, v.shipto_zip)].filter(Boolean).join(", ") },
  { key: "officer1_name_title", label: "Officer 1 name and title", make: (v) => [v.officer1_name, v.officer1_title].filter(Boolean).join(", ") },
];
function line(city, state, zip) { return [[city, state].filter(Boolean).join(", "), zip].filter(Boolean).join(" "); }

export const FORM_KEYS = [...PROFILE_FIELDS.map((f) => ({ key: f.key, label: f.label })), ...DERIVED.map((d) => ({ key: d.key, label: d.label }))];

export function profileValues(rows) {
  const v = {};
  for (const r of rows || []) if (r && PROFILE_KEYS.includes(r.key)) v[r.key] = String(r.value ?? "").trim();
  for (const d of DERIVED) v[d.key] = d.make(v);
  return v;
}

export const maskValue = (s) => { const t = String(s || "").replace(/\s+/g, ""); return t ? `•••• ${t.slice(-4)}` : ""; };

export function importPatch(current, found) {
  const patch = {};
  for (const k of PROFILE_KEYS) {
    const val = String(found?.[k] ?? "").replace(/\s+/g, " ").trim();
    if (val && !String(current?.[k] ?? "").trim()) patch[k] = val.slice(0, 200);
  }
  return patch;
}
