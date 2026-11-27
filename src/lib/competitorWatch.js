
export const GROUPS = {
  direct: "Direct kava / kratom RTD",
  functional: "Functional NA drinks",
  glance: "Glance only",
};
export const KINDS = ["price", "product", "news", "ad", "social", "reg"];
export const MOVE_PCT = 0.05;
export const SALE_DAYS = 14;
export const DOORS_MIN = 50;
export const NEWS_KEEP_DAYS = 35;
export const SHOPIFY_GAP_MS = 1500;

export const round2 = (n) => Math.round(n * 100) / 100;
export const monthOf = (iso) => String(iso).slice(0, 7);
export const daysBetween = (a, b) => Math.floor((Date.parse(b) - Date.parse(a)) / 86400000);

const PACK_RES = [
  /(?:pack|case|box|carton|bundle)\s+of\s+(\d{1,3})\b/i,
  /\b(\d{1,3})\s*[- ]?\s*(?:pack|pk|ct|count|cans?|bottles?|pouches?|sticks?|shots?|servings?)\b/i,
  /\b(\d{1,3})\s*x\s*\d/i,
];
export function packSize(variant, productTitle) {
  const bits = [variant?.title, variant?.option1, variant?.option2, variant?.option3, variant?.sku]
    .filter((s) => s && !/^default title$/i.test(String(s))).map(String);
  const tries = [...bits, String(productTitle || "")];
  for (const t of tries) {
    if (/\bsingle\b/i.test(t) && !/\d\s*[- ]?\s*(?:pack|can)/i.test(t)) return 1;
    for (const re of PACK_RES) { const m = re.exec(t); if (m) { const n = Number(m[1]); if (n >= 1 && n <= 120) return n; } }
  }
  return null;
}

const MERCH = /\b(gift\s*card|e-?gift|t-?shirt|tee|hoodie|sweatshirt|hat|cap|beanie|sticker|koozie|tote|merch|poster|shipping protection|insurance|glass|mug|shaker|tumbler|candle|socks?)\b/i;
export const isDrink = (p) => !MERCH.test(`${p?.title || ""} ${p?.product_type || ""}`);
const NEW_LINE = /\b(kratom|kanna|shot|shots|powder|drink mix|mix|concentrate|tonic|gummies|capsules?)\b/i;

export function parseProducts(json) {
  const out = [];
  for (const p of json?.products || []) {
    if (!isDrink(p)) continue;
    for (const v of p.variants || []) {
      const price = Number(v.price), cmp = Number(v.compare_at_price);
      const cans = packSize(v, p.title);
      if (!(price > 0) || !cans) continue;
      out.push({
        key: `${p.id}:${v.id}`, product_id: p.id, variant_id: v.id, handle: p.handle, title: p.title,
        variant: v.title && !/^default title$/i.test(v.title) ? v.title : null,
        cans, price: round2(price), compare_at: cmp > price ? round2(cmp) : null,
        per_can: round2(price / cans), created_at: p.created_at || null,
      });
    }
  }
  return out;
}

export function perCanSummary(rows) {
  if (!rows?.length) return null;
  const by = {};
  for (const r of rows) if (!by[r.cans] || r.per_can < by[r.cans].per_can) by[r.cans] = { cans: r.cans, price: r.price, per_can: r.per_can };
  const all = rows.map((r) => r.per_can);
  return { low: Math.min(...all), high: Math.max(...all), packs: Object.values(by).sort((a, b) => a.cans - b.cans) };
}

export function diffSnapshot(prev, next, nowIso) {
  const was = new Map((prev || []).map((r) => [r.key, r]));
  const rows = next.map((r) => {
    const o = was.get(r.key);
    const sale_since = r.compare_at ? (o?.sale_since || nowIso) : null;
    return { ...r, sale_since };
  });
  if (!prev) return { rows, flags: [] };
  const flags = [];
  const label = (r) => `${r.title}${r.variant ? " · " + r.variant : ""}`;
  for (const r of rows) {
    const o = was.get(r.key);
    if (o) {
      const move = (r.price - o.price) / o.price;
      if (Math.abs(move) >= MOVE_PCT) flags.push({ flag: "price_move", text: `${label(r)}: $${o.price} → $${r.price} (${move > 0 ? "+" : ""}${Math.round(move * 100)}%, $${r.per_can} a can)`, value: { key: r.key, from: o.price, to: r.price, per_can: r.per_can } });
    }
    if (r.sale_since && daysBetween(r.sale_since, nowIso) > SALE_DAYS) flags.push({ flag: "sale_long", text: `${label(r)} on sale ${daysBetween(r.sale_since, nowIso)} days ($${r.price}, was $${r.compare_at})`, value: { key: r.key, since: r.sale_since } });
  }
  const oldPacks = new Set(prev.map((r) => r.cans));
  for (const c of [...new Set(rows.map((r) => r.cans))].sort((a, b) => a - b)) if (!oldPacks.has(c)) {
    const r = rows.find((x) => x.cans === c);
    flags.push({ flag: "new_pack", text: `New pack size: ${c}-pack ($${r.price}, $${r.per_can} a can)`, value: { cans: c } });
  }
  const oldProducts = new Set(prev.map((r) => r.product_id));
  const seen = new Set();
  for (const r of rows) {
    if (oldProducts.has(r.product_id) || seen.has(r.product_id)) continue;
    seen.add(r.product_id);
    const fresh = r.created_at ? daysBetween(r.created_at, nowIso) <= 31 : true;
    if (!fresh) continue;
    const line = NEW_LINE.test(r.title);
    flags.push({ flag: line ? "new_line" : "new_drink", text: `${line ? "New line" : "New drink"}: ${r.title}`, value: { product_id: r.product_id, handle: r.handle, title: r.title } });
  }
  return { rows, flags };
}

export const newsUrl = (q) => `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`;
export const CATEGORY_QUERY = "kava OR kratom (ban OR bill OR FDA OR DEA) when:30d";
export const brandQuery = (name, extra) => `"${name}" ${extra || "kava"} when:30d`;

const unesc = (s) => String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&").trim();
const tag = (block, name) => { const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i").exec(block); return m ? unesc(m[1]) : ""; };
export function parseRss(xml) {
  const items = [];
  for (const m of String(xml || "").matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    const b = m[1];
    const source = tag(b, "source");
    let title = tag(b, "title");
    if (source && title.endsWith(" - " + source)) title = title.slice(0, -(source.length + 3));
    const link = tag(b, "link"), pub = tag(b, "pubDate");
    const t = Date.parse(pub);
    if (!title || !link) continue;
    items.push({ title, link, source: source || null, published_at: Number.isNaN(t) ? null : new Date(t).toISOString() });
  }
  return items;
}
export const recentNews = (items, nowIso, days = NEWS_KEEP_DAYS) => items.filter((i) => !i.published_at || daysBetween(i.published_at, nowIso) <= days);

export function newsFlag(title, { category = false } = {}) {
  const t = String(title || "");
  if (category) return /\b(ban|bans|banned|bill|DEA|FDA|schedul\w*|emergency order|7-?OH|prohibit\w*|legislat\w*|law)\b/i.test(t) ? { flag: "reg", text: `Regulatory: ${t}` } : null;
  const doors = /(\d[\d,]*)\s*\+?\s*(?:stores|locations|retailers|doors|retail locations|bars)/i.exec(t);
  if (doors && Number(doors[1].replace(/,/g, "")) > DOORS_MIN) return { flag: "news_doors", text: `${doors[1]} doors: ${t}` };
  if (/\b(florida|\bFL\b|miami|tampa|orlando|jacksonville|fort myers)\b/i.test(t)) return { flag: "news_florida", text: `Florida: ${t}` };
  if (/\b(raises?|raised|funding|acquires?|acquired|acquisition|stake|investment|series [a-d]|merger|buys)\b/i.test(t)) return { flag: "news_money", text: `Funding / deal: ${t}` };
  if (/\b(lawsuit|sues|sued|class action|recall|warning letter|litigation)\b/i.test(t)) return { flag: "news_lawsuit", text: `Lawsuit: ${t}` };
  if (/\b(erewhon|walmart|target|costco|kroger|whole foods|7-?eleven|raley'?s|bevmo|gopuff)\b/i.test(t)) return { flag: "news_doors", text: `New retailer: ${t}` };
  return null;
}

export function newsFacts(items, knownLinks, { baseline, category = false, nowIso }) {
  const known = new Set(knownLinks || []);
  return recentNews(items, nowIso).filter((i) => !known.has(i.link)).map((i) => {
    const f = baseline ? null : newsFlag(i.title, { category });
    return { kind: category ? "reg" : "news", observed_at: i.published_at || nowIso, source_url: i.link, value: { title: i.title, source: i.source }, flag: f?.flag || null, flag_text: f?.text || null };
  });
}

export const openFlags = (facts) => (facts || []).filter((f) => f.flag && !f.dismissed_at);
export const FLAG_LABEL = { price_move: "Price moved", sale_long: "Long sale", new_pack: "New pack", new_drink: "New drink", new_line: "New line", news_doors: "More doors", news_florida: "Florida", news_money: "Funding / deal", news_lawsuit: "Lawsuit", reg: "Regulatory" };
export const NEEDS_DECISION = new Set(["price_move", "new_line", "reg", "news_florida"]);

export function ourPerCan(packs) {
  const rows = (packs || []).filter((p) => p.cans > 0 && p.price > 0).map((p) => ({ cans: p.cans, price: p.price, per_can: round2(p.price / p.cans) }));
  if (!rows.length) return null;
  const all = rows.map((r) => r.per_can);
  return { low: Math.min(...all), high: Math.max(...all), packs: rows.sort((a, b) => a.cans - b.cans) };
}

export function priceTable(ours, competitors, snapshots) {
  const rows = [{ name: "TenPlus", ours: true, summary: ours, checked: null, blocked: null }];
  for (const c of competitors) {
    const s = snapshots?.[c.id];
    rows.push({ id: c.id, name: c.name, group: c.grp, ours: false, summary: s?.summary || null, checked: s?.observed_at || null, blocked: s?.blocked ? s.reason || "blocked" : null });
  }
  return rows;
}

export const metaAdLibraryUrl = (name) => `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=US&q=${encodeURIComponent(name)}&search_type=keyword_unordered`;
export const tiktokAdsUrl = (name) => `https://ads.tiktok.com/business/creativecenter/inspiration/topads/pc/en?region=US&keyword=${encodeURIComponent(name)}`;

export function headline(ours, snapshots, facts, nowIso) {
  const month = monthOf(nowIso);
  const lows = Object.values(snapshots || {}).filter((s) => s?.summary).map((s) => s.summary);
  const monthFacts = (facts || []).filter((f) => monthOf(f.observed_at || "") === month || monthOf(f.created_at || "") === month);
  const open = openFlags(facts);
  return {
    ourRange: ours ? [ours.low, ours.high] : null,
    setRange: lows.length ? [Math.min(...lows.map((l) => l.low)), Math.max(...lows.map((l) => l.high))] : null,
    launches: monthFacts.filter((f) => f.flag === "new_drink" || f.flag === "new_line" || f.flag === "new_pack").length,
    regulatory: open.filter((f) => f.flag === "reg").length,
    flags: open.length,
    decisions: open.filter((f) => NEEDS_DECISION.has(f.flag)).length,
  };
}

export const REPORT_MAX_LINES = 25;
const REPORT_BANNED = [
  [/\bdoses?\b/i, 'the word "dose"'],
  [/alcohol[- ]alternative/i, '"alcohol alternative"'],
];
export function reportProblems(md) {
  const text = String(md || "").trim();
  if (!text) return ["The report is empty."];
  const out = [];
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length > REPORT_MAX_LINES) out.push(`${lines.length} lines; the limit is ${REPORT_MAX_LINES}.`);
  for (const [re, what] of REPORT_BANNED) if (re.test(text)) out.push(`Uses ${what} (brand words rule).`);
  return out;
}

export function factsDigest(competitors, facts, month) {
  const by = {};
  for (const f of facts) (by[f.competitor_id || "_cat"] ||= []).push(f);
  const lines = [];
  for (const c of competitors) {
    const fs = (by[c.id] || []).sort((a, b) => String(b.observed_at).localeCompare(String(a.observed_at)));
    const snap = fs.find((f) => f.kind === "price" && f.value?.snapshot);
    const blocked = fs.find((f) => f.kind === "price" && f.value?.blocked);
    const head = snap
      ? "per can: " + snap.value.summary.packs.map((p) => `${p.cans}-pack $${p.per_can}`).join(" · ") + (snap.value.baseline ? " (baseline)" : "")
      : blocked ? `price feed blocked (${blocked.value.reason})` : c.products_url ? "no price read this month" : "no price feed (check by hand)";
    lines.push(`## ${c.name} [${c.grp}] ${c.website || ""}`, head);
    for (const f of fs.filter((x) => x.flag)) lines.push(`  FLAG ${f.flag}${f.dismissed_at ? " (dismissed)" : ""}: ${f.flag_text}${f.source_url ? " " + f.source_url : ""}`);
    for (const f of fs.filter((x) => x.kind === "news" && x.value?.title && !x.flag).slice(0, 6)) lines.push(`  news: ${f.value.title}${f.value.source ? " (" + f.value.source + ")" : ""} ${f.source_url || ""}`);
  }
  const cat = (by._cat || []).filter((f) => f.value?.title);
  if (cat.length) { lines.push("## Category / regulatory"); for (const f of cat.slice(0, 15)) lines.push(`  ${f.flag ? "FLAG " : ""}${f.value.title}${f.value.source ? " (" + f.value.source + ")" : ""} ${f.source_url || ""}`); }
  return `Competitor facts for ${month}\n` + lines.join("\n");
}

export function normFact(f) {
  const v = f.value || {};
  const pick = (k) => (f[k] !== undefined && f[k] !== null ? f[k] : v[k]);
  return { id: f.id, competitor_id: f.competitor_id || null, kind: f.kind, period: f.period, observed_at: f.observed_at, created_at: f.created_at, source_url: f.source_url || null,
    flag: f.flag || null, flag_text: f.flag_text || null, dismissed_at: f.dismissed_at || null,
    summary: pick("summary") || null, baseline: !!pick("baseline"), blocked: !!pick("blocked"), reason: pick("reason") || null, checked: !!pick("checked"),
    title: pick("title") || null, source: pick("source") || null };
}
export function latestSnapshots(competitors, facts) {
  const out = {};
  for (const c of competitors) {
    const fs = facts.filter((f) => f.competitor_id === c.id && f.kind === "price").sort((a, b) => String(b.observed_at).localeCompare(String(a.observed_at)));
    const good = fs.find((f) => f.summary);
    const first = fs[0];
    if (good) out[c.id] = { summary: good.summary, observed_at: good.observed_at, blockedSince: first && first.blocked ? first.observed_at : null };
    else if (first && first.blocked) out[c.id] = { blocked: true, reason: first.reason, observed_at: first.observed_at };
  }
  return out;
}
export function checkedOn(facts, competitorId) {
  const ts = facts.filter((f) => f.competitor_id === competitorId).map((f) => f.observed_at).sort();
  return ts.length ? ts[ts.length - 1] : null;
}
export const slugOf = (name) => String(name || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
export const monthLabel = (m) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
export function briefLine(report, nowIso) {
  if (!report?.created_at || daysBetween(report.created_at, nowIso) > 6) return null;
  return `Competitor watch · ${monthLabel(report.month)} is ready › Sales & Marketing › Market › Competitors`;
}
