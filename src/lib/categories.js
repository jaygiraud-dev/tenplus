export const CATEGORIES = [
  "COGS - Ingredients",
  "COGS - Packaging",
  "COGS - Co-packing",
  "COGS - Inbound Freight",
  "COGS - Outbound Shipping",
  "COGS - 3PL Fulfillment",
  "COGS - Damages & Returns",
  "COGS - Sample Inventory",
  "COGS - Product",
  "COGS - Shipping",
  "COGS - Freight",
  "3PL",
  "GTM - Digital Ads - Meta",
  "GTM - Digital Ads - Google",
  "GTM - Digital Ads - TikTok",
  "GTM - Digital Ads",
  "GTM - Content Production",
  "GTM - Content",
  "GTM - Influencer / Affiliate",
  "GTM - Influencer",
  "GTM - PR / Earned Media",
  "GTM - PR",
  "GTM - Events / Sampling",
  "GTM - Events",
  "GTM - Email & SMS Platform",
  "GTM - Trade / Retail Slotting",
  "GTM - Retail",
  "GTM - Swim / Sponsorships",
  "GTM - Swim",
  "GTM - Promo / Discounts",
  "G&A - Software",
  "G&A - Legal / IP",
  "G&A - Legal",
  "G&A - Accounting",
  "G&A - Insurance",
  "G&A - Banking & Payment Fees",
  "G&A - Office / Equipment",
  "G&A - Travel & Lodging",
  "G&A - Transportation & Parking",
  "G&A - Meals & Entertainment",
  "G&A - Conferences / Education",
  "G&A - Subscriptions - Reference",
  "G&A - Bank / FX Fees",
  "G&A - Other",
  "People - Founder Comp",
  "People - Contractors - Marketing",
  "People - Contractors - Ops",
  "People - Contractors - Tech",
  "People - Payroll Taxes & Benefits",
  "Contractors",
  "Payroll",
  "R&D - Formulation",
  "R&D - Sensory / Consumer Testing",
  "R&D - New Product Trials",
  "R&D - Compliance Testing",
  "R&D",
  "CapEx - Equipment",
  "Inventory Build",
  "Founder Loan Repayment",
  "Transfer",
  "Personal",
  "Net Revenue",
  "Ignore",
];

export const isKnownCategory = (c) => CATEGORIES.includes(c);

export const OFF_PNL_CATEGORIES = ["Inventory Build", "CapEx - Equipment", "Founder Loan Repayment", "Transfer", "Personal", "Ignore"];
const squash = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const OFF_PNL_KEYS = new Set(OFF_PNL_CATEGORIES.map(squash));
export const isOffPnl = (category, bucket) => OFF_PNL_KEYS.has(squash(category)) || OFF_PNL_KEYS.has(squash(bucket));

export const NO_RECEIPT_CATEGORIES = ["G&A - Banking & Payment Fees", "G&A - Bank / FX Fees", "Ignore", "Transfer", "Founder Loan Repayment"];
export const needsReceipt = (tx) => !tx.receipt_id && !NO_RECEIPT_CATEGORIES.includes(tx.category) && tx.bucket !== "Ignore";

export const bucketFromCategory = (cat) => {
  if (!cat) return "";
  if (cat.startsWith("GTM")) return "GTM";
  if (cat.startsWith("COGS")) return "COGS";
  if (cat.startsWith("G&A")) return "G&A";
  if (cat === "3PL") return "COGS";
  if (cat === "Contractors") return "G&A";
  if (cat === "Payroll") return "G&A";
  if (cat === "R&D" || cat.startsWith("R&D -") || cat.startsWith("R&D–")) return "R&D";
  if (cat === "Net Revenue") return "Revenue";
  if (cat === "Ignore") return "Ignore";
  return cat;
};
