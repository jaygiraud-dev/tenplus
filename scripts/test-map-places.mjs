#!/usr/bin/env node
import { milesBetween, clusterPlaces, clusterSummary, normPlaces, stateOf, eventsNotOnMap, LAYER_KEYS } from "../src/lib/mapPlaces.js";

let fails = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); } else console.log("ok  ", name); };
const near = (name, got, want, tol) => { const ok = Math.abs(got - want) <= tol; if (!ok) { fails++; console.log("FAIL", name, got, want); } else console.log("ok  ", name); };

near("Houston → Austin is about 145 mi", milesBetween({ lat: 29.76, lng: -95.37 }, { lat: 30.27, lng: -97.74 }), 146, 5);
eq("a place with no coordinates is dropped", normPlaces([{ name: "x", lat: null, lng: 1 }, { name: "y", lat: 1, lng: 2 }]).length, 1);
eq("unknown layer / status fall back", [normPlaces([{ lat: 1, lng: 1, layer: "zzz", status: "?" }])[0].layer, normPlaces([{ lat: 1, lng: 1 }])[0].status], ["kava", "target"]);
eq("state guess from an Events location", [stateOf("Tampa / St. Pete / Orlando, FL"), stateOf("Anaheim Convention Center, CA"), stateOf("Florida"), stateOf("Tempest Resort, Cancun, MX")], ["FL", "CA", "", ""]);

eq("events not on the map yet, by id then by name", eventsNotOnMap(
  [{ id: "1", name: "Lux NYE 2026", location: "Houston, TX" }, { id: "2", name: "BevNET Live", location: "LA" }, { id: "3", name: "no place", location: "" }, { id: "4", name: "Linked", location: "x" }],
  [{ name: "lux nye 2026" }, { event_id: "4", name: "other" }]).map((e) => e.id), ["2"]);

console.log(fails ? "\n" + fails + " FAILURES" : "\nall passed");
process.exit(fails ? 1 : 0);
