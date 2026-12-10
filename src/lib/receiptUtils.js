import Papa from "papaparse";
import { supabase } from "./supabase";
import { getCards } from "./cardRegistry";
import { cardForNumber } from "./cardNumbers";
import { bucketFromCategory } from "./categories";
import { splitStatement } from "./cashActuals.js";
import { guessByHeaders, NOT_A_DESCRIPTION } from "./csvGuess.js";

export const BRAND = {
  ink:    "#071624",
  rose:   "#D7262B",
  gold:   "#EDFF70",
  bone:   "#FFFFFF",
  teal:   "#3FB86A",
  card:   "#0F2840",
  border: "#1E4562",
  muted:  "#A0A9B2",
  green:  "#3FB86A",
  yellow: "#EDFF70",
  red:    "#FF7A7D",
};

export { CATEGORIES, bucketFromCategory, isKnownCategory } from "./categories";

export const DOC_TYPES = [
  { value: "receipt",  label: "Receipt" },
  { value: "invoice",  label: "Invoice" },
  { value: "contract", label: "Contract" },
  { value: "quote",    label: "Quote" },
  { value: "other",    label: "Other" },
];

const STATIC_PAID_FROM = [
  { value: "business_checking",  label: "Business Checking" },
  { value: "wire",               label: "Wire" },
  { value: "other",              label: "Other" },
];

export const UNPAID = "unpaid";
const UNPAID_OPTION = { value: UNPAID, label: "Unpaid — it's an invoice, book it when paid" };

export function getPaidFromOptions({ withUnpaid = false } = {}) {
  const lead = withUnpaid ? [UNPAID_OPTION] : [];
  try {
    const cards = getCards();
    const cardOpts = cards.map((c) => ({
      value: c.id,
      label: c.last4 ? `${c.label} (${c.last4})` : c.label,
      card: c,
    }));
    return [...lead, ...cardOpts, ...STATIC_PAID_FROM];
  } catch {
    return [...lead, ...STATIC_PAID_FROM];
  }
}

export const PAID_FROM_OPTIONS = STATIC_PAID_FROM;

export const paidFromLabel = (v) => {
  const opts = getPaidFromOptions();
  return opts.find((o) => o.value === v)?.label || v || "";
};

export const SHAREHOLDER_PAID_FROM = ["shareholder_loan", "hendra_personal", "dylan_personal"];
export const shareholderOwner = (paidFrom) =>
  paidFrom === "hendra_personal" ? "Hendra" :
  paidFrom === "dylan_personal" ? "Dylan" :
  paidFrom === "shareholder_loan" ? "Unknown" : null;

export const loadVendors = async () => {
  const { data, error } = await supabase
    .from("vendors")
    .select("id, name, email_domain, category, bucket")
    .order("name");
  if (error) return [];
  return data || [];
};

const normalizeVendorName = (s) =>
  (s || "")
    .toLowerCase()
    .replace(/[.,]/g, " ")
    .replace(/\b(inc|llc|ltd|co|corp|company|corporation|holdings|group)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export const matchVendor = (vendorText, vendors) => {
  if (!vendorText || !Array.isArray(vendors)) return null;
  const needle = normalizeVendorName(vendorText);
  if (!needle) return null;
  const candidates = vendors.map((v) => ({ v, norm: normalizeVendorName(v.name) }));
  const exact = candidates.find((c) => c.norm === needle);
  if (exact) return exact.v;
  const partial = candidates.find((c) => c.norm && (needle.includes(c.norm) || c.norm.includes(needle)));
  return partial?.v || null;
};
export const matchVendorId = (vendorText, vendors) => matchVendor(vendorText, vendors)?.id || null;

export const parsePaymentTermsDays = (terms) => {
  if (!terms || typeof terms !== "string") return null;
  const t = terms.toLowerCase();
  const netMatches = [...t.matchAll(/net\s*(\d+)/g)];
  if (netMatches.length) return parseInt(netMatches[netMatches.length - 1][1], 10);
  if (/\b(due\s+(on|upon)\s+receipt|on\s+receipt|upon\s+receipt|cod|prepay|pre\s*-?\s*paid)\b/.test(t)) return 0;
  const bare = t.match(/(\d+)\s*(?:day|days)\b/);
  if (bare) return parseInt(bare[1], 10);
  return null;
};

export const computeDueDate = (invoiceDateISO, days) => {
  if (!invoiceDateISO || days == null) return null;
  const d = new Date(invoiceDateISO + "T00:00:00");
  if (isNaN(d)) return null;
  d.setDate(d.getDate() + days);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
};

export const MODEL_BASE_YEAR = 2026;
export const getModelMonth = (date) => {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  return (y - MODEL_BASE_YEAR) * 12 + m;
};
export const modelMonthLabel = (n) => {
  if (!n) return "";
  const idx = n - 1;
  const y = MODEL_BASE_YEAR + Math.floor(idx / 12);
  const m = (idx % 12) + 1;
  return new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: "short", year: "numeric" });
};

export const formatAmount = (n, currency = "USD") => {
  const v = parseFloat(n);
  if (!isFinite(v)) return "—";
  const code = (currency || "USD").toUpperCase();
  const num = v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const prefix =
    code === "USD" ? "US$" :
    code === "CAD" ? "CA$" :
    code === "EUR" ? "€"   :
    code === "GBP" ? "£"   :
    code === "AUD" ? "A$"  :
    code === "JPY" ? "¥"   :
    `${code} `;
  return `${prefix}${num}`;
};

export const fmtDateShort = (d) => {
  const x = d instanceof Date ? d : new Date(d);
  if (isNaN(x)) return "";
  return x.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "2-digit" });
};

export const todayISO = () => {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
};

export const captureKind = (pathOrUrl) =>
  /\.pdf($|\?)/i.test(pathOrUrl || "") ? "pdf"
  : /\.(html?|txt)($|\?)/i.test(pathOrUrl || "") ? "email"
  : "image";
export const isFramedDoc = (pathOrUrl) => captureKind(pathOrUrl) !== "image";
export const isPdfFile = (file) => (file?.type || "").toLowerCase() === "application/pdf" || /\.pdf$/i.test(file?.name || "");

export const fileToBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.split(",")[1]);
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

export const uploadReceiptImage = async (file, dateISO) => {
  const d = new Date(dateISO || Date.now());
  const year  = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const ext   = (file.name?.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const id    = (crypto?.randomUUID?.() || (Date.now() + "-" + Math.random().toString(36).slice(2, 8)));
  const path  = `${year}/${month}/${id}.${ext}`;
  const { error } = await supabase.storage.from("receipts").upload(path, file, {
    contentType: file.type || "image/jpeg",
    upsert: false,
  });
  if (error) throw error;
  const { data } = supabase.storage.from("receipts").getPublicUrl(path);
  return { path, publicUrl: data?.publicUrl || null };
};

const extractLast4 = (s) => {
  if (!s) return null;
  const m = /\b(\d{4})\b/.exec(String(s));
  return m ? m[1] : null;
};

export { splitStatement };

export const parseBankStatement = (file, cardRegistry = []) => parseBankCSVAll(file, cardRegistry).then(splitStatement);
export const parseBankCSV = (file, cardRegistry = []) => parseBankStatement(file, cardRegistry).then((s) => s.rows);

const parseBankCSVAll = (file, cardRegistry = []) => new Promise((resolve, reject) => {
  Papa.parse(file, {
    header: true,
    skipEmptyLines: true,
    complete: (res) => {
      const rows = (res.data || []).map((r) => {
        const date = r.Date || r.date || r["Posted Date"] || r["Transaction Date"] || "";
        const desc = r.Description || r.description || r["Original Description"] || r.Name || r.Payee || r.Merchant || r.Memo || "";
        const memo = r.Memo || r.memo || "";
        const amtRaw = r.Amount || r.amount || r["Debit"] || r["Credit"] || "0";
        const signed = parseFloat(String(amtRaw).replace(/[$,]/g, ""));
        const amount = Math.abs(signed) || 0;
        const txType = r["Transaction Type"] || r.Transaction || r.Type || "";
        const isoDate = parseDateISO(date);

        const otherAccount =
          r["Other Accounts for this Transaction"] ||
          r["Other accounts for this transaction"] ||
          r["Other Accounts"] ||
          r["Account Name"] ||
          r["Account"] ||
          r["Other Account"] ||
          "";
        const fx = /(\d+(?:\.\d{1,2})?)\s*([A-Z]{3})\s*@\s*(\d+(?:\.\d+)?)/.exec(String(desc || ""));
        const original_amount = fx ? parseFloat(fx[1]) : null;
        const original_currency = fx ? fx[2].toUpperCase() : null;
        const effective_fx_rate = fx ? parseFloat(fx[3]) : null;
        const last4 = extractLast4(otherAccount) || extractLast4(memo) || extractLast4(r.Card || r["Card Number"] || "");
        const matchedCard = (last4 ? cardForNumber(cardRegistry, last4) : null) || cardFromRow(r, cardRegistry, [date && "Date", "Amount", "amount", "Debit", "Credit"].filter(Boolean));
        const booked_currency = matchedCard?.home_currency || matchedCard?.currency || null;
        const source_account_id = matchedCard?.id || null;

        return {
          date: isoDate,
          description: String(desc || "").trim(),
          amount,
          txType: String(txType || "").trim(),
          credit: /^credit$/i.test(String(txType || "").trim()) || (r.Credit != null && r.Credit !== "" && (r.Debit == null || r.Debit === "")),
          booked_currency,
          source_account_id,
          original_amount, original_currency, effective_fx_rate,
          raw: r,
        };
      });
      resolve(rows);
    },
    error: reject,
  });
});

export const parseDateISO = (s) => {
  if (!s) return "";
  const str = String(s).trim();
  let m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(str))) {
    return `${m[1]}-${String(m[2]).padStart(2, "0")}-${String(m[3]).padStart(2, "0")}`;
  }
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(str))) {
    return `${m[3]}-${String(m[1]).padStart(2, "0")}-${String(m[2]).padStart(2, "0")}`;
  }
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{2})$/.exec(str))) {
    const yy = parseInt(m[3], 10);
    const yyyy = yy + (yy >= 70 ? 1900 : 2000);
    return `${yyyy}-${String(m[1]).padStart(2, "0")}-${String(m[2]).padStart(2, "0")}`;
  }
  const d = new Date(str);
  if (!isNaN(d)) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  return "";
};

const looksLikeData = (cells) => cells.some((h) => parseDateISO(String(h || "").trim()) || /^-?\$?\d[\d,]*\.\d{2}$/.test(String(h || "").trim()));
export const syntheticHeaders = (n) => Array.from({ length: n }, (_, i) => `Column ${i + 1}`);
export const guessMapping = (headers, rows) => {
  const sample = rows.slice(0, 5);
  const byName = guessByHeaders(headers);
  if (byName) return byName;
  const score = (h, fn) => sample.filter((r) => fn(String(r[h] ?? "").trim())).length;
  const isAmt = (v) => /^-?\$?\d[\d,]*(\.\d{1,2})?$/.test(v) && !/^\d{4}$/.test(v);
  const date = headers.find((h) => score(h, (v) => !!parseDateISO(v)) >= Math.max(1, sample.length - 1)) || "";
  const amount = headers.filter((h) => h !== date).sort((a, b) => score(b, isAmt) - score(a, isAmt))[0];
  const amtOk = amount && score(amount, isAmt) >= Math.max(1, sample.length - 1);
  const description = headers.filter((h) => h !== date && h !== amount && !NOT_A_DESCRIPTION.test(h))
    .sort((a, b) => score(b, (v) => /[a-z]/i.test(v) && v.length > 6) - score(a, (v) => /[a-z]/i.test(v) && v.length > 6))[0] || "";
  return { date, description, amount: amtOk ? amount : "" };
};

export const detectCSVFormat = (file) => new Promise((resolve, reject) => {
  Papa.parse(file, {
    header: true,
    skipEmptyLines: true,
    preview: 5,
    complete: (res) => {
      let headers = res.meta?.fields || [];
      if (looksLikeData(headers)) {
        Papa.parse(file, {
          header: false, skipEmptyLines: true, preview: 5,
          complete: (r2) => {
            const arrs = r2.data || [];
            const hs = syntheticHeaders(Math.max(...arrs.map((a) => a.length), 0));
            const rawRows = arrs.map((a) => Object.fromEntries(hs.map((h, i) => [h, a[i] ?? ""])));
            resolve({ known: false, headerless: true, headers: hs, rawRows, guess: guessMapping(hs, rawRows) });
          },
          error: reject,
        });
        return;
      }
      const KNOWN_DATE = ["Date", "date", "Posted Date", "Transaction Date"];
      const KNOWN_DESC = ["Description", "description", "Original Description", "Name", "Payee", "Merchant", "Memo"];
      const KNOWN_AMT  = ["Amount", "amount", "Debit", "Credit"];
      const hasDate = headers.some(h => KNOWN_DATE.includes(h));
      const hasDesc = headers.some(h => KNOWN_DESC.includes(h));
      const hasAmt  = headers.some(h => KNOWN_AMT.includes(h));
      if (hasDate && hasDesc && hasAmt) {
        resolve({ known: true, headers, rawRows: res.data });
      } else {
        resolve({ known: false, headers, rawRows: res.data, guess: guessMapping(headers, res.data || []) });
      }
    },
    error: reject,
  });
});

export const cardFromRow = (r, cardRegistry = [], skipKeys = []) => {
  if (!cardRegistry?.length) return null;
  for (const [k, v] of Object.entries(r || {})) {
    if (skipKeys.includes(k)) continue;
    const s = String(v ?? "");
    const m = /(?:\.{2,}|\u2026|ending(?: in)?|x{2,}|\*{2,}|#|card|\.)\s*(\d{4})\b/i.exec(s) || (/^\d{4}$/.test(s.trim()) ? [null, s.trim()] : null);
    if (!m) continue;
    const card = cardForNumber(cardRegistry, m[1]);
    if (card) return card;
  }
  return null;
};

export const parseCSVWithMapping = (rawRows, mapping, cardRegistry = []) => {
  return rawRows.map((r) => {
    const date = parseDateISO(String(r[mapping.date] || "").trim());
    const desc = String(r[mapping.description] || "").trim();
    const card = cardFromRow(r, cardRegistry, [mapping.date, mapping.amount, mapping.debit, mapping.credit].filter(Boolean));
    let amount = 0, isCredit = false;
    if (mapping.debit && mapping.credit) {
      const debit  = Math.abs(parseFloat(String(r[mapping.debit]  || "0").replace(/[$,]/g, "")) || 0);
      const credit = Math.abs(parseFloat(String(r[mapping.credit] || "0").replace(/[$,]/g, "")) || 0);
      amount = debit || credit;
      isCredit = !debit && credit > 0;
    } else {
      amount = Math.abs(parseFloat(String(r[mapping.amount] || "0").replace(/[$,]/g, "")) || 0);
    }
    const fx = /(\d+(?:\.\d{1,2})?)\s*([A-Z]{3})\s*@\s*(\d+(?:\.\d+)?)/.exec(desc);
    const merchant_category = mapping.category ? String(r[mapping.category] ?? "").trim() || null : null;
    return { date, description: desc, amount, txType: "", credit: isCredit, raw: r, merchant_category,
      source_account_id: card?.id || null, booked_currency: card?.home_currency || card?.currency || null,
      original_amount: fx ? parseFloat(fx[1]) : null, original_currency: fx ? fx[2].toUpperCase() : null, effective_fx_rate: fx ? parseFloat(fx[3]) : null };
  }).filter(t => t.date && t.amount > 0);
};

export const exportTransactionLogCSV = (rows) => {
  const header = ["Date", "Description", "Vendor", "Amount", "Category", "Bucket"];
  const csvRows = [header.join(",")];
  for (const r of rows) {
    const cat = r.category || "";
    const bucket = bucketFromCategory(cat);
    const fields = [
      r.date || "",
      escapeCSV(r.description || ""),
      escapeCSV(r.vendor || ""),
      r.amount ?? "",
      escapeCSV(cat),
      escapeCSV(bucket),
    ];
    csvRows.push(fields.join(","));
  }
  return csvRows.join("\n");
};

const escapeCSV = (s) => {
  const v = String(s ?? "");
  if (/[",\n]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
  return v;
};

export const downloadCSV = (csv, filename) => {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};
