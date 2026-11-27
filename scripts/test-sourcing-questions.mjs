#!/usr/bin/env node
import * as S from "../src/lib/sourcingQuestions.js";
import { answerRow } from "../src/lib/sourcingQuestionsData.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};
const r = (x, n = 4) => Math.round(x * 10 ** n) / 10 ** n;

eq("per lb → per kg", r(S.perKg(1, "lb")), 2.2046);
eq("per kg / per g", [S.perKg(10, "kg"), S.perKg(0.05, "g")], [10, 50]);
eq("a volume or a pail is no mass → null", [S.perKg(36.6, "gal"), S.perKg(20, "pail"), S.perKg(0, "kg")], [null, null, null]);
eq("the line's own purchase unit converts through its grams", r(S.perKg(36.6, "gal", { purchase_unit: "gal", unit_grams: 5096 }), 2), 7.18);

const pear = { sku_id: "pear", sku_name: "Pear HYDRATION", cost_code: "213601", vendor_id: "nwn", purchase_unit: "kg", unit_grams: 1000, grams_per_can: 11.537, grams_per_100g: 3.25, cost_per_100g: 0.02 };
const masker = { sku_id: "pear", sku_name: "Pear HYDRATION", cost_code: "QR51", vendor_id: "vd", purchase_unit: "lb", unit_grams: 453.592, grams_per_can: 0.71, grams_per_100g: 0.2, cost_per_100g: 0 };
const lime = { ...masker, sku_id: "lime", sku_name: "Lime HYDRATION" };
const prices = [{ vendor_id: "nwn", product_code: "213601", min_qty: 0, price_per_unit: 7.18 }, { vendor_id: "vd", product_code: "QR51", min_qty: 10, price_per_unit: 35 }, { vendor_id: "vd", product_code: "QR51", min_qty: 0, price_per_unit: 37.25 }];
eq("current $/kg: the lowest-quantity tier", r(S.currentPerKg(pear, prices), 2), 7.18);
eq("…per lb tiers become $/kg", r(S.currentPerKg(masker, prices), 2), 82.12);
eq("…no vendor price → the stored cost", r(S.currentPerKg({ ...pear, cost_code: "X" }, prices), 2), 6.15);

const q1 = { cost_code: "213601", sku_id: "pear" };
const imp = S.canImpact({ price: 3.95, unit: "lb" }, q1, [pear], prices)[0];
eq("Greenfield pear at $3.95/lb vs NWN: ¢/can now, then, difference", [r(imp.now * 100, 2), r(imp.then * 100, 2), S.centsText(imp.delta)], [8.28, 10.05, "+1.8¢/can"]);
eq("one line in two SKUs: one impact each", S.canImpact({ price: 40, unit: "kg" }, { cost_code: "QR51" }, [masker, lime], prices).map((x) => [x.sku_name, S.centsText(x.delta)]), [["Pear HYDRATION", "−3.0¢/can"], ["Lime HYDRATION", "−3.0¢/can"]]);
eq("…a question naming its SKU sees only that one", S.canImpact({ price: 40, unit: "kg" }, { cost_code: "QR51", sku_id: "lime" }, [masker, lime], prices).length, 1);
eq("no price, a non-mass unit or no recipe line → nothing", [S.canImpact({}, q1, [pear], prices), S.canImpact({ price: 1, unit: "gal" }, q1, [pear], prices), S.canImpact({ price: 1, unit: "kg" }, {}, [pear], prices)], [[], [], []]);
eq("cents text", [S.centsText(0.0001), S.centsText(-0.012), S.centsText(null)], ["same cost/can", "−1.2¢/can", ""]);

const qs = [{ num: 1, status: "decided" }, { num: 2, status: "open" }, { num: 3, status: "answered" }, { num: 4, status: "parked" }, { num: 5, status: "asked" }];
eq("open first, parked last", S.sortQuestions(qs).map((q) => q.num), [2, 5, 3, 1, 4]);
eq("counts", S.counts(qs), { open: 1, asked: 1, answered: 1, decided: 1, parked: 1 });
const events = [{ id: "old", event_date: "2026-03-01" }, { id: "ssg", event_date: "2026-10-29", end_date: "2026-10-30" }, { id: "none", event_date: "2026-10-25" }];
const withQ = [{ event_id: "old" }, { event_id: "ssg" }];
eq("the current show: the soonest upcoming event that has questions", S.currentEvent(events, withQ, new Date("2026-10-21T10:00")).id, "ssg");
eq("…still the show on its last day", S.currentEvent(events, withQ, new Date("2026-10-30T18:00")).id, "ssg");
eq("…after every show: the latest one", S.currentEvent(events, withQ, new Date("2026-12-01T10:00")).id, "ssg");
eq("who to ask, one line", S.whomText([{ name: "Victoria Dale", booth: "3465" }, { name: "Native Development" }]), "Victoria Dale #3465 · Native Development");
eq("an answer's numbers, one line", S.numbersText({ price: 3.95, unit: "lb", moq: "4 pails", lead_days: 14 }), "$3.95/lb · MOQ 4 pails · 14 d lead");

eq("an answer needs words", answerRow({ question_id: "q", said: "  " }), null);
eq("numbers are numbers; a unit only with a price", answerRow({ question_id: "q", said: "ok", price: "3.95", unit: "lb", lead_days: "14.4", moq: " " }, "hendra"),
  { question_id: "q", said: "ok", who: null, vendor_id: null, price: 3.95, unit: "lb", moq: null, lead_days: 14, via: "show", captured_by: "hendra" });
eq("…no price drops the unit", answerRow({ question_id: "q", said: "call me", price: "", unit: "lb" }).unit, null);

console.log(fails ? `\n${fails} failing` : "\nall passing");
process.exit(fails ? 1 : 0);
