#!/usr/bin/env node
import { currencyFromMarker, resolveCurrency, markerBeforeAmount } from "../src/lib/currencyRule.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};

eq("CA$ is CAD", currencyFromMarker("CA$152.88"), "CAD");
eq("C$ is CAD", currencyFromMarker("C$18.00"), "CAD");
eq("CDN$ is CAD", currencyFromMarker("CDN$ 40.00"), "CAD");
eq("a trailing CAD is CAD", currencyFromMarker("$18.00 CAD"), "CAD");
eq("US$ is USD", currencyFromMarker("US$12.00"), "USD");
eq("USD is USD — and 'US' before '$' does not read as CAD", currencyFromMarker("USD 99.00"), "USD");
eq("€ is EUR", currencyFromMarker("€12,00"), "EUR");
eq("£ is GBP", currencyFromMarker("£8.50"), "GBP");
eq("a bare $ is no marker", currencyFromMarker("$45.10"), null);
eq("nothing is no marker", currencyFromMarker(null), null);

eq("Anthropic 2026-09-27: CA$ on the amount beats a USD card, a US address and a Washington tax line",
  resolveCurrency({ printed: "CA$152.88 paid on September 27, 2026", context: "Bill to 100 Main St, Springfield, Washington 98000, United States. Tax - Washington (9.2%)", card: "USD", model: "USD" }),
  { currency: "CAD", source: "printed" });
eq("a bare $ with a GST line is CAD", resolveCurrency({ printed: "$45.10", context: "Subtotal 40.27 GST 5% 2.01 PST 7% 2.82 Total $45.10", card: "USD", model: "USD" }), { currency: "CAD", source: "context" });
eq("a bare $ with CA$ elsewhere in the email is CAD", resolveCurrency({ printed: "$45.10", context: "Your total of CA$45.10 was charged", model: "USD" }), { currency: "CAD", source: "context" });
eq("a bare $ and no Canadian signal: the card decides", resolveCurrency({ printed: "$45.10", context: "Thanks for your order", card: "USD", model: "CAD" }), { currency: "USD", source: "card" });
eq("a bare $, no signal, no card: the model's call stands", resolveCurrency({ printed: "$45.10", context: "", model: "CAD" }), { currency: "CAD", source: "model" });
eq("nothing at all defaults to USD", resolveCurrency({}), { currency: "USD", source: "model" });
eq("US$ on the amount beats a CAD card", resolveCurrency({ printed: "US$12.00", card: "CAD", model: "CAD" }), { currency: "USD", source: "printed" });
eq("a 'prices in USD' footer in the context does not override a bare $ on a CAD card", resolveCurrency({ printed: "$20.16", context: "All prices in USD unless stated", card: "CAD" }), { currency: "CAD", source: "card" });

eq("Canva email: 'Charged: CA$291.20' → CAD", markerBeforeAmount("Invoice 04934-49879917 Date of Issue Jul 6, 2026 Charged: CA$291.20 View details", 291.2), "CAD");
eq("a bare $ in front of the amount is no marker", markerBeforeAmount("Order total $45.10 Thanks", 45.1), null);
eq("US$ with a thousands separator", markerBeforeAmount("Amount paid US$1,234.56", 1234.56), "USD");
eq("a trailing code after the amount", markerBeforeAmount("Total 18.00 CAD", 18), "CAD");
eq("a decimal comma", markerBeforeAmount("Gesamt €12,00", 12), "EUR");
eq("another amount's marker does not count", markerBeforeAmount("Subtotal CA$140.00 Tax $12.88 Total $152.88", 12.88), null);
eq("no such amount in the text", markerBeforeAmount("Nothing here", 99), null);

console.log(fails ? "\n" + fails + " FAILURES" : "\nall passed");
process.exit(fails ? 1 : 0);
