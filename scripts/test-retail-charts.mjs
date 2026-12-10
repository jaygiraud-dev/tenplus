import assert from "node:assert/strict";
import { CHANNEL_GROUPS, channelOf, channelCounts, stateMix, groupColor, pct } from "../src/lib/retailCharts.js";

assert.equal(channelOf("kava_bar"), "kava");
assert.equal(channelOf("kava_shop"), "kava");
assert.equal(channelOf("lifestyle_club"), "onprem");
assert.equal(channelOf("lifestyle"), "onprem");
assert.equal(channelOf("hotel_bar"), "onprem");
assert.equal(channelOf("grocery"), "grocery");
assert.equal(channelOf("liquor_store"), "liquor");
assert.equal(channelOf("na_bottle_shop"), "liquor");
assert.equal(channelOf("kratom_shop"), "smoke");
assert.equal(channelOf("wellness"), "other");
assert.equal(channelOf("retail"), "other");
assert.equal(channelOf(undefined), "other");
const typed = CHANNEL_GROUPS.flatMap((g) => g.types);
assert.equal(new Set(typed).size, typed.length, "a type sits in one group only");

const A = [
  { account_type: "grocery", state: "CA" }, { account_type: "grocery", state: "CA" }, { account_type: "grocery", state: "ca" },
  { account_type: "kava_bar", state: "FL" }, { account_type: "kava_shop", state: "FL" },
  { account_type: "liquor_store", state: "IL" },
  { account_type: "retail", state: "" },
];
const cc = channelCounts(A);
assert.deepEqual(cc.map((r) => [r.key, r.n]), [["grocery", 3], ["kava", 2], ["liquor", 1], ["other", 1]]);
assert.equal(pct(cc[0].share), "43%");
assert.deepEqual(channelCounts([]), []);

assert.deepEqual(channelCounts([{ account_type: "smoke_shop" }, { account_type: "kava_bar" }]).map((r) => r.key), ["kava", "smoke"]);

const sm = stateMix(A, 2);
assert.equal(sm.states, 3, "three states have accounts; the blank one is left out");
assert.deepEqual(sm.rows.map((r) => [r.state, r.total]), [["CA", 3], ["FL", 2]]);
assert.deepEqual(sm.rows[1].parts, [{ key: "kava", n: 2 }]);
assert.equal(stateMix(A, 0).rows.length, 0);

assert.equal(groupColor("kava", "light"), "#267A41");
assert.equal(groupColor("kava", "dark"), "#2F8F4E");
assert.equal(groupColor("nope", "light"), CHANNEL_GROUPS.at(-1).light);

console.log("retail charts: ok");
