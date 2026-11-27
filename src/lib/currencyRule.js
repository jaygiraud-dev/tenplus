
const MARKERS = [
  [/(?:^|[^A-Z])(?:CA|C|CDN|CAD)\s?\$|\$\s?(?:CAD|CA)\b|\bCAD\b/i, "CAD"],
  [/(?:^|[^A-Z])US\s?\$|\$\s?USD\b|\bUSD\b/i, "USD"],
  [/€|\bEUR\b/i, "EUR"],
  [/£|\bGBP\b/i, "GBP"],
  [/(?:^|[^A-Z])(?:AU|AUD)\s?\$|\bAUD\b/i, "AUD"],
  [/(?:^|[^A-Z])(?:MX|MXN)\s?\$|\bMXN\b/i, "MXN"],
];

export function currencyFromMarker(text) {
  const t = String(text || "");
  if (!t) return null;
  for (const [re, code] of MARKERS) if (re.test(t)) return code;
  return null;
}

export function markerBeforeAmount(text, amount) {
  const n = Number(amount);
  if (!isFinite(n) || n <= 0) return null;
  const [int, dec] = n.toFixed(2).split(".");
  const amountRe = int.replace(/\B(?=(\d{3})+(?!\d))/g, "[,.]?") + "[.,]" + dec;
  const re = new RegExp(`((?:CA|CDN|CAD|US|AU|MX|C)?\\s?\\$|€|£|\\b(?:CAD|USD|EUR|GBP|AUD|MXN)\\b)\\s?${amountRe}(?!\\d)|${amountRe}\\s?\\b(CAD|USD|EUR|GBP|AUD|MXN)\\b`, "i");
  const m = re.exec(String(text || ""));
  if (!m) return null;
  return currencyFromMarker(m[1] || m[2] || "");
}

export const CAD_TAX_RE = /\b(GST|HST|PST|QST)\b|Goods\s+and\s+Services\s+Tax|Provincial\s+Sales\s+Tax/i;

export function resolveCurrency({ printed, context, card, model } = {}) {
  const marked = currencyFromMarker(printed);
  if (marked) return { currency: marked, source: "printed" };
  const ctx = String(context || "");
  if (ctx && (CAD_TAX_RE.test(ctx) || currencyFromMarker(ctx) === "CAD")) return { currency: "CAD", source: "context" };
  if (card) return { currency: String(card).toUpperCase(), source: "card" };
  return { currency: String(model || "USD").toUpperCase(), source: "model" };
}
