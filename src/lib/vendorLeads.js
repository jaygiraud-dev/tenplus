export const LEAD_FALLBACK = {};

export const VENDOR_NAME = { supplier_tbd: "Vendor to be decided", packaging: "Can & packaging" };

export const UNKNOWN_LEAD_DAYS = 30;
export const leadDaysFor = (vendorId, leads = {}) =>
  Number(leads[vendorId]) || LEAD_FALLBACK[vendorId] || UNKNOWN_LEAD_DAYS;
