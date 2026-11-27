const W = require("../../../src/lib/competitorWatch.js");

const UA = "Mozilla/5.0 (compatible; TenPlus-competitor-watch/1.0; +https://mytenplus.com)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(fetchImpl, url, ms = 7000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetchImpl(url, { headers: { "User-Agent": UA, Accept: "application/json, application/rss+xml, text/xml, */*" }, signal: ctl.signal }); }
  finally { clearTimeout(t); }
}

async function readProducts(fetchImpl, base, gap, wait) {
  const products = [];
  for (let page = 1; page <= 4; page++) {
    if (page > 1) await wait(gap);
    const res = await get(fetchImpl, `${base}${base.includes("?") ? "&" : "?"}limit=250&page=${page}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { throw new Error("not a product feed (the store sent a web page)"); }
    const list = json.products || [];
    products.push(...list);
    if (list.length < 250) break;
  }
  return { products };
}

async function priceStep(db, c, { fetchImpl, now, gap, wait }) {
  if (!c.products_url) return { price: "no feed" };
  const period = W.monthOf(now);
  const { data: prior } = await db.from("competitor_facts").select("value").eq("competitor_id", c.id).eq("kind", "price").order("observed_at", { ascending: false }).limit(6);
  const last = (prior || []).find((f) => f.value && f.value.snapshot);
  let rows;
  try {
    const { products } = await readProducts(fetchImpl, c.products_url, gap, wait);
    rows = W.parseProducts({ products });
    if (!rows.length) throw new Error("no priced drinks found in the feed");
  } catch (e) {
    await db.from("competitor_facts").insert({ competitor_id: c.id, kind: "price", period, observed_at: now, source_url: c.products_url, value: { blocked: true, reason: String(e.message || e).slice(0, 200) } });
    return { price: "blocked" };
  }
  const { rows: kept, flags } = W.diffSnapshot(last ? last.value.rows : null, rows, now);
  const inserts = [{ competitor_id: c.id, kind: "price", period, observed_at: now, source_url: c.products_url, value: { snapshot: true, baseline: !last, rows: kept, summary: W.perCanSummary(kept) } }];
  for (const f of flags) inserts.push({ competitor_id: c.id, kind: f.flag === "new_drink" || f.flag === "new_line" ? "product" : "price", period, observed_at: now, source_url: c.website, value: f.value, flag: f.flag, flag_text: f.text });
  const { error } = await db.from("competitor_facts").insert(inserts);
  if (error) throw new Error("write: " + error.message);
  return { price: last ? "ok" : "baseline", flags: flags.length };
}

async function newsStep(db, c, query, category, { fetchImpl, now }) {
  const period = W.monthOf(now), kind = category ? "reg" : "news";
  let q = db.from("competitor_facts").select("source_url, value").eq("kind", kind).order("observed_at", { ascending: false }).limit(400);
  q = category ? q.is("competitor_id", null) : q.eq("competitor_id", c.id);
  const { data: prior } = await q;
  const baseline = !(prior || []).some((f) => f.value && f.value.checked);
  const known = (prior || []).map((f) => f.source_url).filter(Boolean);
  let items;
  try {
    const res = await get(fetchImpl, W.newsUrl(query));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    items = W.parseRss(await res.text());
  } catch (e) {
    return { news: "blocked: " + String(e.message || e).slice(0, 80) };
  }
  const facts = W.newsFacts(items, known, { baseline, category, nowIso: now }).map((f) => ({ ...f, competitor_id: category ? null : c.id, period }));
  facts.push({ competitor_id: category ? null : c.id, kind, period, observed_at: now, value: { checked: true, items: items.length } });
  const { error } = await db.from("competitor_facts").insert(facts);
  if (error) throw new Error("write: " + error.message);
  return { news: baseline ? "baseline" : "ok", added: facts.length - 1, flags: facts.filter((f) => f.flag).length };
}

async function runSync(db, { fetchImpl = globalThis.fetch, now = new Date().toISOString(), gap = W.SHOPIFY_GAP_MS, wait = sleep } = {}) {
  const { data: comps, error } = await db.from("competitors").select("*").eq("active", true).order("sort");
  if (error) throw new Error("competitors: " + error.message);
  const ctx = { fetchImpl, now, gap, wait };
  const out = await Promise.all((comps || []).map(async (c) => {
    const r = { slug: c.slug };
    try { Object.assign(r, await priceStep(db, c, ctx)); } catch (e) { r.price = "error: " + String(e.message || e).slice(0, 100); }
    try { Object.assign(r, await newsStep(db, c, c.news_query || W.brandQuery(c.name), false, ctx)); } catch (e) { r.news = "error: " + String(e.message || e).slice(0, 100); }
    return r;
  }));
  let category;
  try { category = await newsStep(db, null, W.CATEGORY_QUERY, true, ctx); } catch (e) { category = { news: "error: " + String(e.message || e).slice(0, 100) }; }
  const flags = out.reduce((n, r) => n + (r.flags || 0), 0) + (category.flags || 0);
  return { checked: out.length, flags, brands: out, category };
}

module.exports = { runSync };
