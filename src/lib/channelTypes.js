export const CHANNEL_TYPES = [
  { key: "kava_bar",         label: "Kava bars & shops",    margin_pct: 50, retail_margin_pct: 0,  commission_pct: 0, wholesale_per_can: 3.75 },
  { key: "specialty_retail", label: "Specialty retail",     margin_pct: 42, retail_margin_pct: 0,  commission_pct: 0 },
  { key: "gyms",             label: "Gyms",                 margin_pct: 42, retail_margin_pct: 0,  commission_pct: 0 },
  { key: "natural_grocer",   label: "Natural grocer",       margin_pct: 42, retail_margin_pct: 0,  commission_pct: 0 },
  { key: "distributor",      label: "Broker / distributor", margin_pct: 25, retail_margin_pct: 42, commission_pct: 0 },
  { key: "distributor_keytrax", label: "Distributors (via KeyTrax)", margin_pct: 25, retail_margin_pct: 42, commission_pct: 0 },
  { key: "wholesale_marketplace", label: "Wholesale marketplaces (Faire, Airgoods)", margin_pct: 42, retail_margin_pct: 0, commission_pct: 15, wholesale_per_can: 4.34 },
  { key: "cruise_line",      label: "Cruise line",          margin_pct: 42, retail_margin_pct: 0,  commission_pct: 0 },
  { key: "event_venue",      label: "Event venue",          margin_pct: 42, retail_margin_pct: 0,  commission_pct: 0 },
  { key: "amazon",           label: "Amazon",               margin_pct: 42, retail_margin_pct: 0,  commission_pct: 0 },
  { key: "big_box",          label: "Big box",              margin_pct: 42, retail_margin_pct: 0,  commission_pct: 0 },
];
export const CHANNEL_TYPE_LABEL = Object.fromEntries(CHANNEL_TYPES.map((t) => [t.key, t.label]));
export const channelTypeByKey = (key) => CHANNEL_TYPES.find((t) => t.key === key) || null;
