#!/usr/bin/env node
import { pairScore, rankFor } from "../src/lib/pairHints.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};

const canva = { id: "r1", vendor: "Canva Pty. Ltd.", amount: 20.16, currency: "CAD", date: "2026-09-12" };
const lineCanva = { id: "t1", description: "CANVA* 04934-51234 SYDNEY", amount: 20.16, booked_currency: "CAD", date: "2026-09-13" };
const lineOther = { id: "t2", description: "SHELL 12345 VANCOUVER", amount: 64.10, booked_currency: "CAD", date: "2026-09-12" };
const lineLate = { id: "t3", description: "CANVA* 04934", amount: 20.16, booked_currency: "CAD", date: "2026-10-12" };

eq("same amount, a day apart, vendor in the description → likely", pairScore(canva, lineCanva).level, "likely");
eq("its reasons are spelled out", pairScore(canva, lineCanva).reasons, ["same amount", "1d apart", "vendor name"]);
eq("a different charge on the same day is not a match", pairScore(canva, lineOther).level, null);
eq("same amount a month later is only possible (outside the matcher's window)", pairScore(canva, lineLate).level, "possible");
eq("a receipt read as US$ against the CA$ line with the same number is flagged", pairScore({ ...canva, currency: "USD" }, lineCanva).reasons[0], "same number, USD vs CAD");
eq("a glued bank spelling still finds the vendor", pairScore({ vendor: "Blue Bottle Coffee", amount: 7, currency: "CAD", date: "2026-09-01" }, { description: "SQ *BLUEBOTTLECOFFEE", amount: 7, booked_currency: "CAD", date: "2026-09-01" }).reasons.includes("vendor name"), true);
eq("the receipt may come up to 5 days after its line", pairScore({ ...canva, date: "2026-09-18" }, lineCanva).reasons.includes("5d apart"), true);
eq("6 days after is outside the window", pairScore({ ...canva, date: "2026-09-19" }, lineCanva).reasons.some((r) => /apart|same day/.test(r)), false);
eq("rankFor puts the best fit first and keeps ties in order",
  rankFor(canva, [lineOther, lineLate, lineCanva], pairScore).map((x) => x.c.id), ["t1", "t3", "t2"]);

console.log(fails ? "\n" + fails + " FAILURES" : "\nall passed");
process.exit(fails ? 1 : 0);
