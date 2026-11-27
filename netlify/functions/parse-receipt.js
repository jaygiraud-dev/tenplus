
const Anthropic = require("@anthropic-ai/sdk");

const { CATEGORIES } = require("../../src/lib/categories.js");
const { resolveCurrency } = require("../../src/lib/currencyRule.js");
const { loadRules, categorize, recordHit } = require("./_lib/category-rules");

const requireAuth = require("./_lib/requireAuth");

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers: corsHeaders(event.headers.origin), body: "" };
  }
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, headers: corsHeaders(event.headers.origin), body: "Method not allowed" };
  }

  const user = await requireAuth(event);
  if (!user) return resp(401, { error: "Unauthorized" });

  let payload;
  try {
    payload = JSON.parse(event.body || "{}");
  } catch {
    return resp(400, { error: "Invalid JSON body" });
  }

  const { imageBase64, mediaType } = payload;
  if (!imageBase64) return resp(400, { error: "Missing imageBase64" });
  if (imageBase64.length > 5.5 * 1024 * 1024) return resp(413, { error: "Image too large — the app should have downscaled it. Reload and try again." });
  if (!process.env.ANTHROPIC_API_KEY) return resp(500, { error: "ANTHROPIC_API_KEY not configured" });

  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

  const isPdf = (mediaType || "").toLowerCase() === "application/pdf";
  const sourceLabel = isPdf ? "document" : "receipt image";

  const prompt = `You are an OCR + bookkeeping assistant for TenPlus, a kava beverage startup.
Extract data from this ${sourceLabel} and return ONLY valid JSON, no markdown, no explanation, in this exact shape:
{
  "document_type": "receipt | invoice | contract | quote | other",
  "vendor": "merchant or company name as it appears, or null",
  "date": "YYYY-MM-DD or null",
  "due_date": "YYYY-MM-DD or null",
  "payment_terms": "string or null",
  "invoice_number": "string or null",
  "amount": 00.00,
  "amount_printed": "the grand-total line EXACTLY as printed, with its currency marker — e.g. \\"CA$152.88\\", \\"$45.10\\", \\"€12,00\\", \\"USD 99.00\\" — or null",
  "currency": "USD | CAD | EUR | GBP | …",
  "category_suggestion": "ONE of: ${CATEGORIES.join(" | ")}",
  "confidence": "high | medium | low",
  "card_last4": "4-digit string or null"
}
Rules:
- amount_printed: copy the characters, do not normalise them. The marker in front of the total ("CA$", "US$", "C$", "€") is read by a rule that overrides your currency field, so it must be exactly what the document shows.
- document_type: pick "receipt" for point-of-sale slips already paid; "invoice" for bills with a payment due date or "amount due"; "contract" / "quote" / "other" only when clearly labeled.
- amount = the FINAL grand total the merchant charged (after tax/tip). For invoices, use the total due / amount payable.
- amount must be a number, not a string.
- currency: DETECT FROM THE DOCUMENT — don't default to USD. Signals:
   • Explicit "USD" / "CAD" / "EUR" / "GBP" code printed → use it directly.
   • "C$", "CDN$", "CA$", "CAD$" → CAD.
   • "US$" → USD.
   • Canadian indicators (use CAD): "GST", "HST", "PST", "QST", Canadian addresses or provinces (BC/AB/ON/QC/NS/MB/SK/PE/NL/NT/YT/NU), Canadian phone area codes shown on receipt header.
   • US indicators (use USD): "Sales Tax" with US state name, US zip codes, US state abbreviations, "$" with no Canadian context.
   • EUR (€), GBP (£), etc. — use the symbol.
   • If the only signal is "$" with no other context, default to USD.
- date: the day the document was PAID or ISSUED ("Paid August 30, 2026", "Date: …", "Invoice date"). NEVER a billing-period or service-period date ("Jul 30–Aug 30, 2026" is a period, not the date). If only a period is printed, use its END date.
- due_date: ONLY fill if the document explicitly prints a calendar due date ("Due by Apr 28, 2026"). Do NOT calculate it from terms — leave null and put the terms in payment_terms instead.
- payment_terms: copy any stated terms verbatim ("Net 10", "Net 30", "Due on receipt", "2/10 Net 30", "Prepay"). Null if none stated.
- invoice_number: only fill for invoices/quotes. Strip prefixes like "Invoice #" but keep the identifier (e.g. "QC-2026-047"). Null otherwise.
- Use null for any unclear field; do not guess.
- Pick the best category_suggestion from the list above. Use "Ignore" if it's clearly personal or a credit card payment. Parking, rideshare, taxi, fuel and transit are "G&A - Transportation & Parking"; flights and hotels are "G&A - Travel & Lodging"; SaaS and AI subscriptions are "G&A - Software"; raw materials, packaging and co-packing for a production run are "Inventory Build" (an asset, not an expense).
- confidence: high if all key fields are unambiguous; medium if minor ambiguity; low otherwise.
- card_last4: if the receipt clearly prints the last 4 digits of the payment card (e.g. "Visa ****4759", "Mastercard ending 3333", "Card: XXXX-1234"), extract exactly those 4 digits as a string. Null if not visible or ambiguous.`;

  const mediaBlock = isPdf
    ? {
        type: "document",
        source: {
          type: "base64",
          media_type: "application/pdf",
          data: imageBase64,
        },
      }
    : {
        type: "image",
        source: {
          type: "base64",
          media_type: mediaType || "image/jpeg",
          data: imageBase64,
        },
      };

  let response;
  try {
    response = await client.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 500,
      messages: [
        {
          role: "user",
          content: [mediaBlock, { type: "text", text: prompt }],
        },
      ],
    });
  } catch (err) {
    return resp(502, { error: "Anthropic API error", detail: err.message || String(err) });
  }

  const text = (response?.content?.[0]?.text || "").trim();
  let parsed;
  try {
    const cleaned = text.replace(/^```json\s*/i, "").replace(/^```\s*/, "").replace(/\s*```$/, "").trim();
    parsed = JSON.parse(cleaned);
  } catch {
    return resp(502, { error: "Could not parse model output", raw: text });
  }

  if (typeof parsed.amount === "string") {
    const n = parseFloat(parsed.amount.replace(/[$,]/g, ""));
    parsed.amount = isFinite(n) ? n : null;
  }

  const resolved = resolveCurrency({ printed: parsed.amount_printed, model: parsed.currency });
  const curr = resolved.currency;
  parsed.currency = curr;
  parsed.currency_source = resolved.source;
  if (parsed.amount != null && parsed.amount >= 0) {
    if (curr === "USD") {
      parsed.amount_usd    = parsed.amount;
      parsed.exchange_rate = 1;
    } else {
      const rate = await usdRate(curr);
      if (rate) {
        parsed.amount_usd    = Math.round(parsed.amount * rate * 100) / 100;
        parsed.exchange_rate = rate;
      }
    }
  }

  parsed.category_source = "ocr";
  if (parsed.category_suggestion && !CATEGORIES.includes(parsed.category_suggestion)) {
    parsed.category_suggestion = null;
  }
  try {
    const rules = await loadRules();
    const hit = categorize([parsed.vendor], rules);
    if (hit) {
      parsed.category_suggestion = hit.category;
      parsed.category_source = "rule";
      parsed.category_rule = hit.keyword;
      recordHit(hit.rule);
    }
  } catch {  }

  return resp(200, parsed);
};

async function usdRate(from) {
  if (!from || from === "USD") return 1;
  try {
    const r = await fetch(`https://api.frankfurter.app/latest?from=${encodeURIComponent(from)}&to=USD`);
    if (!r.ok) return null;
    const j = await r.json();
    return j?.rates?.USD || null;
  } catch {
    return null;
  }
}

const ALLOWED_ORIGIN = process.env.URL || "https://tenplus-gtm.netlify.app";
const corsHeaders = (origin) => {
  const allow = origin && (origin === ALLOWED_ORIGIN || /^http:\/\/localhost(:\d+)?$/.test(origin))
    ? origin : ALLOWED_ORIGIN;
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Content-Type": "application/json",
  };
};

const resp = (statusCode, obj, origin) => ({
  statusCode,
  headers: corsHeaders(origin),
  body: JSON.stringify(obj),
});
