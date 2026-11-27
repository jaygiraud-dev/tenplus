
const PROCESSOR_PREFIXES = /\b(SQ|TST|PAYPAL|PP|SP|PY|DD|AMZN|WWW|APL|GOOGLE\s*\*|IC|IN)\s*\*\s*/gi;
const BANK_PREFIXES = /\b(recurring debit purchase|debit purchase\s*-?\s*visa|debit purchase|web authorized pmt|electronic withdrawal|ach debit|pos purchase|card purchase|purchase authorized on \d+\/\d+)\b/g;
const CORP_SUFFIXES = /\b(inc|llc|ltd|pllc|plc|pbc|corp|corporation|co|company|pte|pty|s\.?r\.?o|gmbh|holdings|group|limited|incorporated)\b\.?/g;
const NOISE_WORDS = /\b(approved|purchase|payment|shopping|grocery|business|recurring|autopay|subscription|invoice|receipt|order|ref|pos|visa|mastercard|debit|credit|card|usd|cad|the|of|and)\b/g;

export function normalizeText(s) {
  return String(s || "")
    .toLowerCase()
    .replace(PROCESSOR_PREFIXES, " ")
    .replace(BANK_PREFIXES, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\bwww\./g, " ")
    .replace(/\.(com|ca|org|net|io|co|ai|app|dev|law)\b/g, " ")
    .replace(/:\s*approved\b.*/g, " ")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9&+]+/g, " ")
    .replace(/([a-z])(\d)/g, "$1 $2").replace(/(\d)([a-z])/g, "$1 $2")
    .replace(/\b\d+\b/g, " ")
    .replace(CORP_SUFFIXES, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function vendorKeyword(vendorText) {
  return normalizeText(vendorText).replace(NOISE_WORDS, " ").replace(/\s+/g, " ").trim();
}

export function bankKeyword(description) {
  const words = vendorKeyword(description).split(" ").filter((w) => w.length >= 2);
  return words.slice(0, 3).join(" ");
}

const cache = new WeakMap();

function prepare(rules) {
  if (!Array.isArray(rules)) return [];
  let prepped = cache.get(rules);
  if (prepped) return prepped;
  prepped = rules
    .map((r) => ({ rule: r, key: normalizeText(r.keyword), category: r.category }))
    .filter((r) => r.key && r.category)
    .sort((a, b) => b.key.length - a.key.length);
  cache.set(rules, prepped);
  return prepped;
}

function containsPhrase(haystack, phrase) {
  let i = haystack.indexOf(phrase);
  while (i !== -1) {
    const before = i === 0 || haystack[i - 1] === " ";
    const afterIdx = i + phrase.length;
    const after = afterIdx === haystack.length || haystack[afterIdx] === " ";
    if (before && after) return true;
    i = haystack.indexOf(phrase, i + 1);
  }
  if (phrase.length >= 8) {
    const words = haystack.split(" ");
    for (let s = 0; s < words.length; s++) {
      let run = "";
      for (let e = s; e < words.length; e++) {
        run = run ? run + " " + words[e] : words[e];
        if (!phrase.startsWith(run)) break;
        if (run.length >= 8 && run.includes(" ") && run.length < phrase.length) return true;
      }
    }
  }
  return false;
}

export function matchRule(text, rules) {
  const hay = normalizeText(text);
  if (!hay) return null;
  for (const p of prepare(rules)) {
    if (containsPhrase(hay, p.key)) return { category: p.category, keyword: p.rule.keyword, rule: p.rule };
  }
  return null;
}

export function categorize(texts, rules) {
  for (const t of Array.isArray(texts) ? texts : [texts]) {
    const m = matchRule(t, rules);
    if (m) return m;
  }
  return null;
}

export const SEED_RULES = [
  ...kw("G&A - Transportation & Parking", [
    "parklink", "precise parklink", "passport parking", "passport labs", "paybyphone", "pay by phone",
    "impark", "easypark", "easy park", "hangtag", "parkn fly", "park n fly", "t2 systems", "honk mobile", "dominion self park", "zipby",
    "parkmobile", "spothero", "diamond parking", "westpark", "parking", "parkade", "city of vancouver parking",
    "lyft", "uber", "taxi", "yellow cab", "black top cabs", "evo car share", "modo", "translink", "compass card",
    "bc ferries", "chevron", "shell", "petro canada", "esso", "husky", "mobil", "arco", "gas station", "crazy dazy gas",
    "skytrain", "car2go", "turo",
  ]),
  ...kw("G&A - Travel & Lodging", [
    "hotel", "motel", "marriott", "hilton", "hyatt", "fairmont", "expedia", "hotels com", "booking com", "vrbo",
    "amtrak", "via rail", "westjet", "alaska airlines", "united airlines", "delta air", "american airlines",
    "southwest airlines", "porter airlines", "flair airlines", "airlines",
  ]),
  ...kw("G&A - Meals & Entertainment", [
    "anatoli souvlaki", "dae bak bon ga", "oak+cru", "oak cru", "cora", "uber eats", "doordash", "skip the dishes",
    "skipthedishes", "starbucks", "tim hortons", "jj bean", "restaurant", "cafe", "bistro", "kitchen", "brewpub",
    "sushi", "ramen", "pizza",
  ]),
  ...kw("G&A - Software", [
    "anthropic", "claude ai", "openai", "chatgpt", "perplexity", "midjourney", "higgsfield", "eleven labs", "elevenlabs",
    "fal features & labels", "fal ai", "lovable", "cursor", "replit", "github", "vercel", "netlify", "supabase",
    "cloudflare", "amazon web services", "aws", "google llc", "google play", "google workspace", "google cloud",
    "google one", "google storage", "apple", "itunes", "microsoft", "adobe", "figma", "canva", "notion", "slack", "zoom",
    "dropbox", "backblaze", "1password", "lastpass", "apify", "zapier", "make com", "airtable", "linear", "webflow",
    "squarespace", "wix", "godaddy", "namecheap", "shopify", "wave financial", "wave apps", "quickbooks", "xero",
    "stan studio", "stan store", "artlist", "epidemic sound", "descript", "runway", "capcut", "bytedance", "loom",
    "calendly", "docusign", "grammarly", "twilio", "resend", "postmark", "sendgrid", "mailgun", "later com", "buffer",
    "hootsuite", "vimeo", "otter ai", "gamma", "typeform", "tally", "plaid", "teller", "x ai", "gemini", "metricool",
  ]),
  ...kw("GTM - Email & SMS Platform", ["klaviyo", "mailchimp", "attentive", "postscript", "omnisend", "sendlane"]),
  ...kw("GTM - Digital Ads - Meta",   ["facebook ads", "facebk", "meta platforms", "meta ads", "instagram ads"]),
  ...kw("GTM - Digital Ads - Google", ["google ads", "google adwords", "adwords"]),
  ...kw("GTM - Digital Ads - TikTok", ["tiktok ads", "tiktok for business", "tiktok shop ads"]),
  ...kw("GTM - Content Production", ["its all happening", "it s all happening"]),
  ...kw("GTM - Events / Sampling",  ["wovvo", "eventbrite", "luma", "farmers market", "eventbrite"]),
  ...kw("G&A - Legal / IP", [
    "barron quinn blackwood", "grossman llp", "grossman", "bread & butter law", "bread and butter law",
    "trademark factory", "uspto", "cipo", "clerky", "legalzoom", "stripe atlas", "law firm", "law group", "legal",
    "attorney", "attorneys", "trademark",
  ]),
  ...kw("G&A - Accounting", ["bench accounting", "pilot com", "accounting", "bookkeeping", "cpa", "tax services"]),
  ...kw("G&A - Banking & Payment Fees", ["stripe", "paypal fee", "wire fee", "interac fee", "service charge", "monthly fee", "fx fee", "international processing fee", "foreign transaction fee", "intl processing fee", "overdraft fee", "nsf fee"]),
  ...kw("G&A - Office / Equipment", ["hp instant ink", "instant ink", "staples", "office depot", "best buy", "ikea"]),
  ...kw("G&A - Insurance", ["insurance", "insurer", "hiscox", "next insurance", "zensurance", "nextinsurance"]),
  ...kw("People - Contractors - Marketing", ["upwork", "fiverr"]),
  ...kw("R&D - Compliance Testing",   ["dexter", "dexter laboratories", "ally consulting", "eurofins", "sgs", "intertek", "laboratories", "laboratory", "lab testing"]),
  ...kw("R&D - Formulation",          ["flavorman", "imbibe", "sovereign flavors"]),
  ...kw("R&D - New Product Trials",   ["native development", "cansupply", "terminal brewing co"]),
  ...kw("Inventory Build", [
    "kalani", "quartz canning", "smurfit westrock", "smurfit", "ball corporation", "crown holdings", "dorfler", "dörfler",
    "gilmore", "nv nutra", "evergreen elixirs",
  ]),
  ...kw("COGS - 3PL Fulfillment", ["metro logistics", "metrologistics", "shipbob", "shiphero"]),
  ...kw("Ignore", ["payment thank you", "credit card payment", "online banking payment", "internet banking payment"]),
];

function kw(category, keywords) {
  const seen = new Set();
  return keywords.filter((k) => { const n = normalizeText(k); if (!n || seen.has(n)) return false; seen.add(n); return true; })
    .map((keyword) => ({ keyword, category }));
}
