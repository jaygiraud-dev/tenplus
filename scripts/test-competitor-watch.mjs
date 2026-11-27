import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as W from "../src/lib/competitorWatch.js";
const require = createRequire(import.meta.url);

assert.equal(W.packSize({ title: "12 Pack" }, "Mellow Co"), 12);
assert.equal(W.packSize({ title: "12-pack / Pear" }, "x"), 12);
assert.equal(W.packSize({ title: "Pack of 24" }, "x"), 24);
assert.equal(W.packSize({ title: "Case of 8" }, "x"), 8);
assert.equal(W.packSize({ title: "Default Title" }, "Variety 4 Pack"), 4);
assert.equal(W.packSize({ title: "12 x 2 oz" }, "Free Spirit Co"), 12);
assert.equal(W.packSize({ title: "Single" }, "Tumbo"), 1);
assert.equal(W.packSize({ title: "Default Title" }, "Hat"), null);
assert.equal(W.packSize({ title: "Pear", option1: "Pear", sku: "LEI-6PK" }, "Sampler"), 6);
assert.equal(W.packSize({ title: "Pear", option1: "Pear" }, "Sampler"), null);

const feed = (extra = []) => ({ products: [
  { id: 1, handle: "kava", title: "Kava Seltzer", created_at: "2026-01-01T00:00:00Z", variants: [
    { id: 11, title: "12 Pack", price: "50.00", compare_at_price: null },
    { id: 12, title: "24 Pack", price: "90.00", compare_at_price: "100.00" } ] },
  { id: 2, handle: "tee", title: "Logo Tee", variants: [{ id: 21, title: "L", price: "30.00" }] },
  { id: 3, handle: "gift", title: "Gift Card", variants: [{ id: 31, title: "25 Pack", price: "25.00" }] },
  ...extra ] });
const rows = W.parseProducts(feed());
assert.equal(rows.length, 2);
assert.deepEqual(rows.map((r) => [r.cans, r.price, r.per_can, r.compare_at]), [[12, 50, 4.17, null], [24, 90, 3.75, 100]]);
const sum = W.perCanSummary(rows);
assert.deepEqual([sum.low, sum.high, sum.packs.length], [3.75, 4.17, 2]);

const T0 = "2026-12-01T14:00:00Z", T1 = "2027-01-01T14:00:00Z";
const base = W.diffSnapshot(null, rows, T0);
assert.deepEqual(base.flags, []);
assert.equal(base.rows[1].sale_since, T0);
const quiet = W.diffSnapshot(base.rows, W.parseProducts(feed()), "2026-12-10T00:00:00Z");
assert.deepEqual(quiet.flags, []);
const moved = (price) => W.diffSnapshot(base.rows, W.parseProducts({ products: [{ id: 1, handle: "kava", title: "Kava Seltzer", variants: [{ id: 11, title: "12 Pack", price }] }] }), "2026-12-05T00:00:00Z").flags.map((f) => f.flag);
assert.deepEqual(moved("52.40"), []);
assert.deepEqual(moved("52.50"), ["price_move"]);
assert.deepEqual(moved("47.50"), ["price_move"]);
const next = W.parseProducts(feed([
  { id: 4, handle: "mix", title: "Kava Drink Mix Orange", created_at: "2027-01-01T00:00:00Z", variants: [{ id: 41, title: "6 Pack", price: "30.00" }] },
  { id: 5, handle: "pear", title: "Pear Seltzer", created_at: "2026-12-28T00:00:00Z", variants: [{ id: 51, title: "12 Pack", price: "50.00" }] },
  { id: 6, handle: "old", title: "Old Seltzer", created_at: "2024-01-01T00:00:00Z", variants: [{ id: 61, title: "12 Pack", price: "50.00" }] },
]));
const d = W.diffSnapshot(base.rows, next, T1);
const codes = d.flags.map((f) => f.flag).sort();
assert.ok(codes.includes("sale_long") && codes.includes("new_pack") && codes.includes("new_line") && codes.filter((c) => c === "new_drink").length === 1, codes.join());
assert.ok(!d.flags.some((f) => /Old Seltzer/.test(f.text)));
assert.ok(d.flags.find((f) => f.flag === "new_line").text.includes("Drink Mix"));
assert.equal(d.rows.find((r) => r.variant_id === 12).sale_since, T0);

const rss = `<?xml version="1.0"?><rss><channel>
<item><title>Mellow Co lands in 13 Erewhon stores - BevNET</title><link>https://n.example/a</link><pubDate>Thu, 30 Oct 2026 12:00:00 GMT</pubDate><source url="https://trade-news.example">BevNET</source></item>
<item><title><![CDATA[Lumo &amp; Island Kava: a deal in Florida - Food Desk]]></title><link>https://n.example/b</link><pubDate>Mon, 02 Nov 2026 12:00:00 GMT</pubDate><source url="x">Food Desk</source></item>
<item><title>Old story - X</title><link>https://n.example/c</link><pubDate>Mon, 01 Jan 2024 12:00:00 GMT</pubDate><source>X</source></item>
<item><title>No link</title></item></channel></rss>`;
const items = W.parseRss(rss);
assert.equal(items.length, 3);
assert.deepEqual(items[0], { title: "Mellow Co lands in 13 Erewhon stores", link: "https://n.example/a", source: "BevNET", published_at: "2026-10-30T12:00:00.000Z" });
assert.equal(items[1].title, "Lumo & Island Kava: a deal in Florida");
assert.equal(W.recentNews(items, "2026-11-06T00:00:00Z").length, 2);
assert.equal(W.newsUrl('"Lumo" kava'), "https://news.google.com/rss/search?q=%22Lumo%22%20kava&hl=en-US&gl=US&ceid=US:en");

const nf = (t, o) => W.newsFlag(t, o)?.flag || null;
assert.equal(nf("Lumo now in 700 stores nationwide"), "news_doors");
assert.equal(nf("Lumo now in 40 stores"), null);
assert.equal(nf("Vibe Co launches Tropic Heat in Florida"), "news_florida");
assert.equal(nf("Hiya Co raises $20M from Constellation"), "news_money");
assert.equal(nf("Botanic Co faces class action lawsuit"), "news_lawsuit");
assert.equal(nf("Mellow Co debuts at Erewhon"), "news_doors");
assert.equal(nf("Lumo adds a new flavor"), null);
assert.equal(nf("DEA proposes scheduling 7-OH", { category: true }), "reg");
assert.equal(nf("Kava bar opens downtown", { category: true }), null);
const known = ["https://n.example/a"];
const first = W.newsFacts(items, [], { baseline: true, nowIso: "2026-11-06T00:00:00Z" });
assert.equal(first.length, 2); assert.ok(first.every((f) => !f.flag));
const later = W.newsFacts(items, known, { baseline: false, nowIso: "2026-11-06T00:00:00Z" });
assert.deepEqual(later.map((f) => [f.source_url, f.flag]), [["https://n.example/b", "news_florida"]]);

const ours = W.ourPerCan([{ cans: 4, price: 29.99 }, { cans: 8, price: 49.99 }, { cans: 12, price: 69.99 }, { cans: 24, price: 139.99 }]);
assert.deepEqual([ours.low, ours.high], [5.83, 7.5]);
assert.equal(ours.packs[2].per_can, 5.83);
const table = W.priceTable(ours, [{ id: "a", name: "Lumo", grp: "direct" }, { id: "b", name: "Mitro", grp: "direct" }], { a: { summary: sum, observed_at: T0 }, b: { blocked: true, reason: "redirect" } });
assert.deepEqual(table.map((r) => r.name), ["TenPlus", "Lumo", "Mitro"]);
assert.equal(table[0].ours, true); assert.equal(table[2].blocked, "redirect");
const facts = [{ flag: "price_move", observed_at: T1, created_at: T1 }, { flag: "reg", observed_at: T1, created_at: T1, dismissed_at: T1 }, { flag: "new_drink", observed_at: T1, created_at: T1 }, { flag: null, observed_at: T1, created_at: T1 }];
assert.equal(W.openFlags(facts).length, 2);
const hl = W.headline(ours, { a: { summary: sum } }, facts, T1);
assert.deepEqual([hl.flags, hl.decisions, hl.launches, hl.regulatory], [2, 1, 1, 0]);
assert.deepEqual(hl.setRange, [3.75, 4.17]);
assert.ok(W.metaAdLibraryUrl("Free Spirit Co (Botanic Co)").startsWith("https://www.facebook.com/ads/library/"));
assert.ok(W.tiktokAdsUrl("Lumo").includes("creativecenter"));


const nfact = W.normFact({ id: 1, competitor_id: "a", kind: "price", observed_at: T1, value: { snapshot: true, summary: sum, rows: [] } });
assert.deepEqual(nfact.summary, sum);
assert.equal(W.normFact({ id: 2, kind: "news", summary: null, title: "Hi", source: "S" }).title, "Hi");
const f1 = W.normFact({ id: 3, competitor_id: "a", kind: "price", observed_at: T0, value: { snapshot: true, summary: sum } });
const f2 = W.normFact({ id: 4, competitor_id: "a", kind: "price", observed_at: T1, value: { blocked: true, reason: "HTTP 430" } });
const f3 = W.normFact({ id: 5, competitor_id: "b", kind: "price", observed_at: T1, value: { blocked: true, reason: "redirect" } });
const snaps = W.latestSnapshots([{ id: "a" }, { id: "b" }, { id: "c" }], [f1, f2, f3]);
assert.deepEqual([snaps.a.observed_at, snaps.a.blockedSince, snaps.b.blocked, snaps.c], [T0, T1, true, undefined]);
assert.equal(W.checkedOn([f1, f2, f3], "a"), T1);
assert.equal(W.slugOf("Free Spirit Co (Botanic Co)"), "free-spirit-co-botanic-co");
assert.equal(W.monthLabel("2026-12"), "December 2026");
assert.equal(W.briefLine({ month: "2026-12", created_at: "2026-12-02T16:00:00Z" }, "2026-12-05T00:00:00Z"), "Competitor watch · December 2026 is ready › Sales & Marketing › Market › Competitors");
assert.equal(W.briefLine({ month: "2026-12", created_at: "2026-12-02T16:00:00Z" }, "2026-12-12T00:00:00Z"), null);
assert.equal(W.briefLine(null, T1), null);

assert.deepEqual(W.reportProblems("Competitor watch · December 2026\nHeadline: quiet month."), []);
assert.equal(W.reportProblems("A dose of calm").length, 1);
assert.equal(W.reportProblems("the alcohol alternative").length, 1);
assert.equal(W.reportProblems(Array.from({ length: 26 }, (_, i) => "line " + i).join("\n")).length, 1);
assert.equal(W.reportProblems("").length, 1);

const { runSync } = require("../netlify/functions/_lib/competitor-watch.js");
function fakeDb(seed) {
  const tables = { competitors: seed, competitor_facts: [] };
  const q = (table) => {
    const st = { f: [], order: null, limit: null };
    const api = new Proxy({}, { get: (_t, prop) => {
      if (prop === "then") return (res) => res({ data: tables[table].filter((r) => st.f.every((fn) => fn(r))).sort(st.order || (() => 0)).slice(0, st.limit || 1e9), error: null });
      if (prop === "select") return () => api;
      if (prop === "eq") return (k, v) => { st.f.push((r) => r[k] === v); return api; };
      if (prop === "is") return (k, v) => { st.f.push((r) => (r[k] ?? null) === v); return api; };
      if (prop === "order") return (k) => { st.order = (a, b) => String(b[k]).localeCompare(String(a[k])); return api; };
      if (prop === "limit") return (n) => { st.limit = n; return api; };
      if (prop === "insert") return async (rows) => { tables[table].push(...[].concat(rows).map((r) => ({ competitor_id: null, ...r }))); return { error: null }; };
      return () => api;
    } });
    return api;
  };
  return { from: q, tables };
}
const comps = [
  { id: "c1", slug: "mellow-co", name: "Mellow Co", grp: "direct", website: "https://mellow-co.example", products_url: "https://mellow-co.example/products.json", news_query: '"Mellow Co" kava', sort: 1, active: true },
  { id: "c2", slug: "mitra7", name: "Mitro", grp: "direct", website: "https://m9.example", products_url: null, news_query: null, sort: 2, active: true },
  { id: "c3", slug: "vibes", name: "Vibe Co", grp: "direct", website: "https://v.example", products_url: "https://v.example/products.json", news_query: null, sort: 3, active: true },
];
let price = "50.00"; const calls = []; let at = 0;
const fetchImpl = async (url) => {
  const u = String(url); calls.push({ u, at: Date.now() });
  if (u.startsWith("https://mellow-co.example")) return { ok: true, status: 200, text: async () => JSON.stringify({ products: [{ id: 1, handle: "k", title: "Kava", variants: [{ id: 11, title: "12 Pack", price }] }] }) };
  if (u.startsWith("https://v.example")) return { ok: true, status: 200, text: async () => "<html>bot wall</html>" };
  if (u.startsWith("https://news.google.com")) return { ok: true, status: 200, text: async () => rss };
  throw new Error("unexpected " + u);
};
const db = fakeDb(comps);
const sleeps = [];
const r1 = await runSync(db, { fetchImpl, now: "2026-12-01T14:00:00Z", gap: 1500, wait: async (ms) => { sleeps.push(ms); } });
assert.equal(r1.checked, 3);
assert.equal(r1.flags, 0);
assert.equal(db.tables.competitor_facts.filter((f) => f.flag).length, 0);
const snap = db.tables.competitor_facts.find((f) => f.competitor_id === "c1" && f.kind === "price");
assert.equal(snap.value.baseline, true); assert.equal(snap.value.summary.packs[0].per_can, 4.17);
const blocked = db.tables.competitor_facts.find((f) => f.competitor_id === "c3" && f.kind === "price");
assert.equal(blocked.value.blocked, true);
assert.ok(!db.tables.competitor_facts.some((f) => f.competitor_id === "c2" && f.kind === "price"));
assert.equal(calls.filter((c) => c.u.includes("products.json")).length, 2);
assert.ok(db.tables.competitor_facts.some((f) => f.kind === "reg" && f.value.checked));
price = "55.00";
const rss2 = rss.replace("</channel>", `<item><title>Mellow Co raises $5M</title><link>https://n.example/z</link><pubDate>Mon, 14 Dec 2026 12:00:00 GMT</pubDate><source>S</source></item></channel>`);
const fetch2 = async (url, o) => String(url).startsWith("https://news.google.com") ? { ok: true, status: 200, text: async () => rss2 } : fetchImpl(url, o);
const r2 = await runSync(db, { fetchImpl: fetch2, now: "2027-01-01T14:00:00Z", wait: async () => {} });
const flagged = db.tables.competitor_facts.filter((f) => f.flag && f.period === "2027-01");
assert.ok(flagged.some((f) => f.flag === "price_move" && f.competitor_id === "c1"), flagged.map((f) => f.flag).join());
assert.ok(flagged.some((f) => f.flag === "news_money"));
assert.ok(r2.flags >= 2);
const r3 = await runSync(fakeDb(comps), { fetchImpl: async () => { throw new Error("offline"); }, now: "2027-02-01T00:00:00Z", wait: async () => {} });
assert.equal(r3.checked, 3);
assert.ok(r3.brands.every((b) => !b.price || b.price === "blocked" || b.price === "no feed"));

console.log("competitor-watch: all passed");
