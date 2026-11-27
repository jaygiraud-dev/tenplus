import { chemotypeLabel, chemotypeFrom, kavalactoneRows, panelLine, coaScope, sourceLabel, coaGroups, lotHeadline } from "../src/lib/vendorCoa.js";
let fails = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); } else console.log("ok  ", name); };

const kalani = { kalani: 23.609, dihydrokavain: 20.976, yangonin: 11.701, desmethoxyyangonin: 8.429, dihydromethysticin: 7.04, methysticin: 6.485 };
const mbl = { kalani: 25.6, dihydrokavain: 19.1, yangonin: 9.37, desmethoxyyangonin: 7.31, methysticin: 6.61, dihydromethysticin: 6.5 };

eq("chemotype code reads with dashes", chemotypeLabel("423156"), "4-2-3-1-5-6");
eq("a dashed chemotype stays the same", chemotypeLabel("4-2-3"), "4-2-3");
eq("no chemotype → empty", chemotypeLabel(null), "");
eq("chemotype from Kalani's numbers", chemotypeFrom(kalani), "423156");
eq("chemotype from MBL's numbers (M and DHM swap)", chemotypeFrom(mbl), "423165");
eq("fewer than three numbers → no chemotype", chemotypeFrom({ kalani: 1, yangonin: 0.5 }), "");

const rows = kavalactoneRows(kalani);
eq("rows run highest first", rows.map((r) => r.short), ["K", "DHK", "Y", "DMY", "DHM", "M"]);
eq("kalani's share of the six", rows[0].share, 30.2);
eq("blank values are left out", kavalactoneRows({ kalani: 1, yangonin: "" }).length, 1);

const metals = { arsenic: "ND", cadmium: "ND", lead: "ND", mercury: "ND", spec_ppm: { arsenic: "<1.5" } };
eq("every metal ND → one phrase, spec skipped", panelLine(metals), "all not detected");
eq("ND with an LOD still counts", panelLine({ total_aerobic: "ND (LOD 100 cfu/g)", e_coli: "ND" }), "all not detected");
eq("a detected result is printed", panelLine({ lead: "0.12 ppm", arsenic: "ND" }), "lead 0.12 ppm · arsenic ND");
eq("no panel → empty", panelLine(null), "");

eq("scope of a full COA", coaScope({ kavalactones: kalani, total_kavalactones: 78.24, heavy_metals: metals, microbiological: { e_coli: "ND" } }), ["Potency", "Heavy metals", "Micro"]);
eq("scope of a potency + flavokavain COA", coaScope({ kavalactones: mbl, flavokavain_a: 1.03, flavokavain_b: 1.55 }), ["Potency", "Flavokavains"]);
eq("a flavokavain of 0 (N/D) still counts as tested", coaScope({ flavokavain_b: 0 }), ["Flavokavains"]);

eq("in-house source reads as the vendor's own", sourceLabel({ source: "inhouse (Kalani Global Ltd COA, issued 13 Feb 2026)" }), "Vendor's own COA");
eq("third-party source reads as the lab", sourceLabel({ source: "MBL, Northglenn CO — report 2604853" }), "MBL");
eq("no source", sourceLabel({}), "Lab not stated");

const coas = [
  { lot: "LOT-A-001", chemotype: "423156", total_kavalactones: 2.04, source: "Wanderlust Labs, Sometown CA", created_at: "2026-10-01T18:00:00Z" },
  { lot: "LOT-B-002", chemotype: "423165", total_kavalactones: 74.4, source: "MBL, Northglenn CO", created_at: "2026-11-05T20:00:00Z", kavalactones: mbl },
  { lot: "LOT-B-002", chemotype: "423156", total_kavalactones: 78.24, source: "inhouse (Kalani)", created_at: "2026-11-05T20:00:00Z", kavalactones: kalani },
];
const groups = coaGroups(coas);
eq("lots newest first", groups.map((g) => g.lot), ["LOT-B-002", "LOT-A-001"]);
eq("the vendor's own COA comes before the third party's", groups[0].rows.map(sourceLabel), ["Vendor's own COA", "MBL"]);

const head = lotHeadline(groups[0]);
eq("both labs agree on 4-2-3", [head.chemotype, head.agree], ["4-2-3", true]);
eq("the full orders differ", head.fullAgree, false);
eq("both totals kept", head.totals, [78.24, 74.4]);
eq("labs that disagree on the top three → no headline chemotype", lotHeadline({ rows: [{ chemotype: "423156" }, { chemotype: "243615" }] }).agree, false);

console.log(fails ? `\n${fails} failed` : "\nall ok");
process.exit(fails ? 1 : 0);
