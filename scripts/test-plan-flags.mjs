import assert from "node:assert/strict";
import { isoWeek, overFlags, funnelSeries, brokeFlags, stockFlags, moreFlags, planFlags, dailyInputs } from "../src/lib/planFlags.js";
import { bannedWords } from "../src/lib/planV2.js";

assert.equal(isoWeek("2026-12-01T12:00:00Z"), "2026-W49");
assert.equal(isoWeek("2027-01-03T12:00:00Z"), "2026-W53");
assert.equal(isoWeek("2027-01-04T12:00:00Z"), "2027-W01");

const T = "2026-12-14T12:00:00Z";
const over = overFlags([
  { channel: "events", label: "Events", paid: 0, cans: 400, travel: 800, other: 100, total: 1300, firstOrders: 10, cpo: 130, over: true },
  { channel: "paid", label: "Paid support", paid: 25, cans: 0, travel: 0, other: 0, total: 25, firstOrders: 0, cpo: null, over: true },
  { channel: "creators", label: "Creators", paid: 0, cans: 400, travel: 0, other: 300, total: 700, firstOrders: 40, cpo: 17.5, over: false },
], T);
assert.deepEqual(over.map((f) => f.key), ["over20:events:2026-W51", "over20:paid:2026-W51"]);
assert.match(over[0].title, /^Events: \$130 per first order — over the \$20 line$/);
assert.match(over[0].detail, /most of it is travel/);
assert.match(over[1].title, /\$25 spent, no first orders yet/);
assert.match(over[1].detail, /most of it is ad spend/);

const ord = (d, extra = {}) => ({ created_at: d, charged: true, is_first_order: true, customer_key: "c", ...extra });
const steady = [];
for (let w = 1; w <= 4; w++) for (let i = 0; i < 6; i++) steady.push(ord(new Date(Date.parse(T) - (w * 7 + 1 + i % 5) * 86400000).toISOString()));
const thisWeek = [ord(new Date(Date.parse(T) - 2 * 86400000).toISOString())];
const series = funnelSeries([...steady, ...thisWeek], T);
const first = series.find((s) => s.key === "first");
assert.deepEqual([first.now, first.avg, first.broke], [1, 6, true]);
assert.deepEqual(brokeFlags([...steady, ...thisWeek], T).map((f) => f.key), ["broke:first:2026-W51"]);
assert.deepEqual(brokeFlags([ord("2026-12-01T00:00:00Z"), ord("2026-12-02T00:00:00Z")], T), []);
const normal = [...steady, ...Array.from({ length: 5 }, () => ord(new Date(Date.parse(T) - 86400000).toISOString()))];
assert.deepEqual(brokeFlags(normal, T), []);

const dayStr = (back) => new Date(Date.parse(T) - back * 86400000).toISOString().slice(0, 10);
const daily = (n, weeks) => Array.from({ length: 35 }, (_, i) => ({ day: dayStr(i + 1), n: i < 7 ? n : weeks }));
const sessRows = (nowN, before) => daily(nowN, before).map((d) => ({ day: d.day, landing_path: "", sessions: d.n }));
const klRows = (nowN, before) => daily(nowN, before).map((d) => ({ day: d.day, new_subscribers: d.n }));
const di = dailyInputs({ sessions: sessRows(10, 100), klaviyo: klRows(1, 5) }, T);
assert.deepEqual(Object.keys(di).sort(), ["signups", "visits"]);
const withDaily = funnelSeries([], T, di);
assert.deepEqual(withDaily.map((s) => s.key), ["first", "repeat", "subscription", "visits", "signups"]);
const vis = withDaily.find((s) => s.key === "visits"), sig = withDaily.find((s) => s.key === "signups");
assert.deepEqual([vis.now, vis.avg, vis.broke], [70, 700, true]);
assert.deepEqual([sig.now, sig.avg, sig.broke], [7, 35, true]);
const dflags = brokeFlags([], T, di);
assert.deepEqual(dflags.map((f) => f.key), ["broke:visits:2026-W51", "broke:signups:2026-W51"]);
assert.match(dflags[0].title, /^Something broke: store visits fell to 70 this week$/);
assert.equal(dflags[0].detail, "Against 700 a week over the four weeks before.");
assert.deepEqual(brokeFlags([], T, dailyInputs({ sessions: sessRows(100, 100), klaviyo: klRows(5, 5) }, T)), []);
const withToday = [...sessRows(100, 100), { day: dayStr(0), landing_path: "", sessions: 1 }];
assert.deepEqual(funnelSeries([], T, dailyInputs({ sessions: withToday }, T)).find((s) => s.key === "visits").now, 700);
assert.equal(dailyInputs({ sessions: [{ day: dayStr(1), landing_path: "", sessions: 9 }, { day: dayStr(1), landing_path: "/qr-x", sessions: 5 }] }, T).visits.length, 1);
assert.deepEqual(dailyInputs({ sessions: sessRows(10, 100).filter((r) => r.day < dayStr(4)), klaviyo: [] }, T), {});
assert.deepEqual(dailyInputs({}, T), {});

const funRows = (nowDone, beforeDone, withCols = true) => daily(nowDone, beforeDone).map((d) => ({ day: d.day, landing_path: "", sessions: 100, ...(withCols ? { cart_sessions: 20, checkout_sessions: 10, completed_sessions: d.n } : {}) }));
const dc = dailyInputs({ sessions: funRows(1, 4) }, T);
assert.deepEqual(Object.keys(dc).sort(), ["conversion", "visits"]);
const cs = funnelSeries([], T, dc).find((x) => x.key === "conversion");
assert.deepEqual([cs.label, cs.now, cs.avg, cs.broke], ["Conversion rate", 0.01, 0.04, true]);
const cf = brokeFlags([], T, dc).find((f) => f.key.startsWith("broke:conversion"));
assert.match(cf.title, /^Something broke: conversion rate fell to 1% this week$/);
assert.equal(cf.detail, "Against 4% on average over the four weeks before.");
assert.deepEqual(cf.open, { marketingSub: "digital" });
assert.equal(funnelSeries([], T, dailyInputs({ sessions: funRows(4, 4) }, T)).find((x) => x.key === "conversion").broke, false);
assert.equal(funnelSeries([], T, dailyInputs({ sessions: funRows(0, 0.05) }, T)).find((x) => x.key === "conversion").broke, false);
assert.equal("conversion" in dailyInputs({ sessions: funRows(1, 4, false) }, T), false);
assert.equal(funnelSeries([], T, dailyInputs({ sessions: funRows(1, 4, false) }, T)).some((x) => x.key === "conversion"), false);
assert.deepEqual(brokeFlags([], T, dailyInputs({ klaviyo: klRows(0, 0.3) }, T)), []);
for (const f of dflags) assert.deepEqual(bannedWords(f.title + " " + f.detail), [], f.title);

assert.deepEqual(stockFlags({ weeks: null, flag: false }), []);
const st = stockFlags({ weeks: 9.6, onHand: 4800, perWeek: 500, flag: true });
assert.deepEqual([st[0].key, st[0].tone], ["stock:9", "amber"]);
assert.match(st[0].title, /about 9 weeks of stock left/);
assert.equal(stockFlags({ weeks: 8.2, onHand: 4100, perWeek: 500, flag: true })[0].key, "stock:8");

const fo = (ref, channel = "creators") => ({ is_first_order: true, channel, attributed_ref: ref, charged: true });
const more = moreFlags([fo("Maya"), fo("Maya"), fo("Maya"), fo("Maya"), fo("Sam"), fo("Sam"), fo("AltBev", "events")], T);
assert.deepEqual(more.map((f) => f.key), ["more:creators:Maya:2026-W51"]);
assert.match(more[0].title, /Give them more: Maya brought 4 first orders/);
assert.deepEqual(moreFlags([fo("Maya"), fo("Maya"), fo("Maya"), fo("Sam"), fo("Sam")], T), []);
assert.equal(moreFlags([fo("BevNET", "events"), fo("BevNET", "events"), fo("BevNET", "events")], T)[0].key, "more:events:BevNET:2026-W51");

const data = {
  orders: [fo("Maya"), fo("Maya"), fo("Maya")].map((o, i) => ({ ...o, created_at: `2026-12-0${i + 2}T00:00:00Z`, customer_key: `c${i}` })),
  spend: [{ date: "2026-12-02", amount: 90 }],
  ledger: [{ code: "FG-pear-green-tea", qty: 1000, occurred_on: "2026-12-01" }],
  events: [], waves: [], accounts: [], activities: [],
};
const all = planFlags(data, T);
assert.deepEqual(all.map((f) => f.kind), ["over20", "more", "source"]);
const dismissed = planFlags(data, T, new Set([all[0].key]));
assert.deepEqual(dismissed.map((f) => f.kind), ["more", "source"]);
const live = planFlags({ ...data, sessions: sessRows(10, 100), klaviyo: klRows(1, 5) }, T);
assert.ok(live.some((f) => f.key === "broke:visits:2026-W51"));
assert.ok(!live.some((f) => f.kind === "source"));
assert.match(all[2].title, /^Klaviyo isn.t connected: email list growth can.t be counted$/);
assert.ok(!st[0].detail.includes("Metro Logistics"));
for (const f of [...over, ...st, ...more, ...brokeFlags([...steady, ...thisWeek], T)]) assert.deepEqual(bannedWords(f.title + " " + f.detail), [], f.title);

console.log("plan-flags: all checks passed");
