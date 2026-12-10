
export function generateForecast() {
  const data = {};
  for (let m = 1; m <= 36; m++) {
    const launched = m >= 6;
    const ramp = launched ? Math.min((m - 5) / 12, 1) : 0;
    const seasonal = 1 + 0.15 * Math.sin((m - 1) * Math.PI / 6);
    const base = ramp * seasonal;

    data[m] = {
      grossRevenue: 0,
      discounts: 0,
      netRevenue: 0,
      paidOrders: 0,
      organicOrders: 0,
      referralOrders: 0,
      totalDTCOrders: 0,
      wholesaleOrders: 0,
      dtcCOGS: 0,
      wholesaleCOGS: 0,
      outboundShipping: 0,
      inboundFreight: 0,
      totalCOGS: 0,
      grossMarginDollar: 0,
      grossMarginPct: 0,
      digitalAds: m >= 4 ? Math.round(2000 + ramp * 6000) : 0,
      contentCreative: m >= 3 ? Math.round(1500 + ramp * 3500) : 0,
      influencerAffiliate: m >= 5 ? Math.round(500 + ramp * 4500) : 0,
      events: m >= 5 ? Math.round(ramp * 5000 * (m % 3 === 0 ? 2.5 : 1)) : 0,
      pr: m >= 3 ? Math.round(500 + ramp * 1500) : 0,
      retail: m >= 10 ? Math.round(ramp * 2000) : 0,
      swim: m >= 6 ? Math.round(ramp * 1500) : 0,
      totalGTM: 0,
      execPayroll: 8000,
      marketingPayroll: m >= 4 ? 4500 : 0,
      gaPayroll: 2000,
      opsPayroll: m >= 6 ? 3000 : 0,
      gaTotal: Math.round(3500 + ramp * 2000),
      rd: 0,
      threePL: m >= 5 ? Math.round(1200 + ramp * 4800) : 0,
      totalOPEX: 0,
      contributionMargin: 0,
      endingCash: 0,
      roas: 0,
      cac: 0,
      ltvCacRatio: 0,
      gmPct: 0,
    };

    const r = data[m];
    r.totalGTM = r.digitalAds + r.contentCreative + r.influencerAffiliate + r.events + r.pr + r.retail + r.swim;
    const totalPayroll = r.execPayroll + r.marketingPayroll + r.gaPayroll + r.opsPayroll;
    r.totalOPEX = r.totalGTM + totalPayroll + r.gaTotal + r.threePL + (r.rd || 0);
    r.contributionMargin = r.grossMarginDollar - r.totalOPEX;
    r.gmPct = r.grossMarginPct;
  }

  let cash = 750000;
  for (let m = 1; m <= 36; m++) {
    cash += data[m].contributionMargin;
    data[m].endingCash = Math.round(cash);
  }
  return data;
}

export const FORECAST = generateForecast();

export const BUCKET_TO_FKEY = {
  "COGS - Ingredients":          "dtcCOGS",
  "COGS - Packaging":            "dtcCOGS",
  "COGS - Co-packing":           "dtcCOGS",
  "COGS - Damages & Returns":    "dtcCOGS",
  "COGS - Sample Inventory":     "dtcCOGS",
  "COGS - Product":              "dtcCOGS",
  "COGS - Inbound Freight":      "inboundFreight",
  "COGS - Freight":              "inboundFreight",
  "COGS - Outbound Shipping":    "outboundShipping",
  "COGS - Shipping":             "outboundShipping",
  "COGS - 3PL Fulfillment":      "threePL",
  "3PL":                         "threePL",
  "GTM - Digital Ads - Meta":    "digitalAds",
  "GTM - Digital Ads - Google":  "digitalAds",
  "GTM - Digital Ads - TikTok":  "digitalAds",
  "GTM - Digital Ads":           "digitalAds",
  "GTM":                         "contentCreative",
  "GTM - Content Production":    "contentCreative",
  "GTM - Content":               "contentCreative",
  "GTM - Email & SMS Platform":  "contentCreative",
  "GTM - Influencer / Affiliate":"influencerAffiliate",
  "GTM - Influencer":            "influencerAffiliate",
  "GTM - PR / Earned Media":     "pr",
  "GTM - PR":                    "pr",
  "GTM - Events / Sampling":     "events",
  "GTM - Events":                "events",
  "GTM - Trade / Retail Slotting": "retail",
  "GTM - Retail":                "retail",
  "GTM - Swim / Sponsorships":   "swim",
  "GTM - Swim":                  "swim",
  "GTM - Promo / Discounts":     "contentCreative",
  "R&D":                         "rd",
  "R&D - Formulation":           "rd",
  "R&D - Compliance Testing":    "rd",
  "R&D - Lab / Testing":         "rd",
  "R&D - Sensory / Consumer Testing": "rd",
  "R&D - New Product Trials":    "rd",
  "People - Founder Comp":       "execPayroll",
  "People - Contractors - Marketing": "marketingPayroll",
  "People - Contractors - Ops":  "opsPayroll",
  "People - Contractors - Tech": "gaPayroll",
  "People - Payroll Taxes & Benefits": "gaPayroll",
  "Research & Development":      "rd",
  "G&A":                         "gaTotal",
  "Contractors":                 "gaTotal",
  "G&A - Software":              "gaTotal",
  "G&A - Legal / IP":            "gaTotal",
  "G&A - Legal":                 "gaTotal",
  "G&A - Accounting":            "gaTotal",
  "G&A - Insurance":             "gaTotal",
  "G&A - Banking & Payment Fees":"gaTotal",
  "G&A - Office / Equipment":    "gaTotal",
  "G&A - Travel & Lodging":      "gaTotal",
  "G&A - Transportation & Parking": "gaTotal",
  "G&A - Meals & Entertainment": "gaTotal",
  "G&A - Conferences / Education":"gaTotal",
  "G&A - Subscriptions - Reference":"gaTotal",
  "G&A - Bank / FX Fees":        "gaTotal",
  "G&A - Other":                 "gaTotal",
  "Computer – Software":         "gaTotal",
  "Computer - Software":         "gaTotal",
  "Advertising & Promotion":     "digitalAds",
  "Professional Fees":           "gaTotal",
  "Travel":                      "gaTotal",
  "Purchases – Food & Beverage": "gaTotal",
  "Purchases - Food & Beverage": "gaTotal",
  "Contractor Payment":          "gaTotal",
  "Uncategorized Expense":       "gaTotal",
};

export const FKEY_LABEL = {
  digitalAds:           "Digital Ads",
  contentCreative:      "Content",
  influencerAffiliate:  "Influencer",
  events:               "Events",
  pr:                   "PR",
  retail:               "Retail",
  swim:                 "Swim",
  dtcCOGS:              "Product COGS",
  outboundShipping:     "Shipping",
  inboundFreight:       "Freight",
  threePL:              "3PL",
  gaTotal:              "G&A",
  rd:                   "R&D",
};

export function currentModelMonth(d = new Date()) {
  return (d.getFullYear() - 2026) * 12 + d.getMonth() + 1;
}

export function spentForBucket(transactions, bucket, modelMonth) {
  const fkey = BUCKET_TO_FKEY[bucket];
  if (!fkey) return 0;
  return (transactions || [])
    .filter((t) => t.status === "confirmed" && t.month === modelMonth)
    .filter((t) => BUCKET_TO_FKEY[t.bucket] === fkey)
    .reduce((a, t) => a + (parseFloat(t.amount_usd ?? t.amount) || 0), 0);
}

export function budgetSnapshot(transactions, bucket, modelMonth = currentModelMonth()) {
  const fkey = BUCKET_TO_FKEY[bucket];
  if (!fkey) return null;
  const budget = FORECAST[modelMonth]?.[fkey] || 0;
  const spent  = spentForBucket(transactions, bucket, modelMonth);
  const remaining = budget - spent;
  const pct = budget > 0 ? Math.round((spent / budget) * 100) : null;
  return { fkey, label: FKEY_LABEL[fkey] || fkey, budget, spent, remaining, pct };
}
