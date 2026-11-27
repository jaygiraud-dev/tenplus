export function guessCarrier(num) {
  const n = String(num || "").replace(/\s+/g, "").toUpperCase();
  if (!n) return null;
  if (/^1Z[0-9A-Z]{16}$/.test(n)) return "UPS";
  if (/^9[2-5]\d{18,20}$/.test(n) || /^[A-Z]{2}\d{9}US$/.test(n)) return "USPS";
  if (/^\d{12}$/.test(n) || /^\d{15}$/.test(n) || /^\d{20}$/.test(n) || /^96\d{20}$/.test(n)) return "FedEx";
  if (/^\d{10}$/.test(n)) return "DHL";
  return null;
}

export const carrierOf = (s) => (s && String(s.carrier || "").trim()) || guessCarrier(s && s.tracking_number);
export const isFedex = (s) => /fedex/i.test(carrierOf(s) || "");
export const isUps = (s) => /\bups\b/i.test(carrierOf(s) || "");
export const LIVE_CARRIERS = ["FedEx", "UPS"];
export const liveCarrierOf = (s) => (isFedex(s) ? "FedEx" : isUps(s) ? "UPS" : null);
