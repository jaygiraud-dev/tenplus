import assert from "node:assert/strict";
import { CONFIRMED_KEY, isConfirmedTxt, shortCopacker, tentativeNote, productionDateState, TENTATIVE_ALARM_DAYS } from "../src/lib/productionDate.js";

let n = 0; const ok = (name, fn) => { fn(); n++; console.log("ok  ", name); };

ok("the setting is production_date_confirmed, and only 'yes' confirms", () => {
  assert.equal(CONFIRMED_KEY, "production_date_confirmed");
  assert.equal(isConfirmedTxt("yes"), true); assert.equal(isConfirmedTxt(" YES "), true);
  for (const v of ["no", "", null, undefined, "true", "y"]) assert.equal(isConfirmedTxt(v), false, String(v));
});

ok("the co-packer's short name", () => {
  assert.equal(shortCopacker("Good Spring Bev Co"), "Good Spring");
  assert.equal(shortCopacker("Quartz Canning"), "Quartz");
  assert.equal(shortCopacker("Acme Beverage Co., Inc."), "Acme");
  assert.equal(shortCopacker(null), "the co-packer");
  assert.equal(shortCopacker("The co-packer"), "the co-packer");
  assert.equal(tentativeNote("Good Spring Bev Co"), "tentative — not confirmed by Good Spring");
});

ok("productionDateState: tentative = a date nobody confirmed", () => {
  assert.deepEqual(productionDateState({ production_target_date: "2026-11-30" }, "Good Spring Bev Co"),
    { date: "2026-11-30", confirmed: false, tentative: true, copacker: "Good Spring" });
  assert.equal(productionDateState({ production_target_date: "2026-11-30", [CONFIRMED_KEY]: "no" }).tentative, true);
  assert.equal(productionDateState({ production_target_date: "2026-11-30", [CONFIRMED_KEY]: "yes" }).tentative, false);
  assert.equal(productionDateState({}).tentative, false, "no date, nothing to call tentative");
  assert.equal(TENTATIVE_ALARM_DAYS, 10);
});

console.log(`production-date: all ${n} passed`);
