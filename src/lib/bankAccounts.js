
export const US_BANK_ID = "us-bank";

export const isUsBankFile = (rawRows = [], filename = "") =>
  /us\s*bank|usbank/i.test(String(filename || "")) ||
  (rawRows || []).slice(0, 20).some((r) => Object.values(r || {}).some((v) => /usbank\.com/i.test(String(v ?? ""))));

