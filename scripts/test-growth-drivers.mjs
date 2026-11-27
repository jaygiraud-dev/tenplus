import assert from "node:assert/strict";
import { driverNum, driverMin } from "../src/lib/growthDrivers.js";
assert.equal(driverNum("hitRatePct", -16), 0, "a negative rate reads as 0");
assert.equal(driverNum("hitRatePct", "16"), 16);
assert.equal(driverNum("creatorsPerMonth", "abc"), 0);
assert.equal(driverNum("startCash", -2500), -2500, "cash may be negative");
assert.equal(driverNum("kavaBarRampPct", -5), -5, "a shrinking ramp may be negative");
assert.deepEqual([driverMin("hitRatePct"), driverMin("startCash")], [0, undefined]);
console.log("growth-drivers: all passed");
