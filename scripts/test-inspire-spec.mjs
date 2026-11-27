import assert from "node:assert/strict";
import { mitragynineChecks, openDecisions, DECISIONS } from "../src/lib/inspireSpec.js";

const spec = { mitragynine: { cost_code: "KRATOM-EXT-10", extract_pct: 10, max_mg_per_can: 35 } };
const skus = [
  { id: "lime-hibiscus-inspire", name: "Lime INSPIRE", can_ml: 355 },
  { id: "pear-green-tea-inspire", name: "Pear INSPIRE", can_ml: 355 },
  { id: "x-inspire", name: "X INSPIRE", can_ml: 355 },
];
const bom = [
  { sku_id: "lime-hibiscus-inspire", cost_code: "KRATOM-EXT-10", grams_per_100g: 0.0986 },
  { sku_id: "pear-green-tea-inspire", cost_code: "KRATOM-EXT-10", grams_per_100g: 0.12 },
  { sku_id: "pear-green-tea-inspire", cost_code: "SUGAR", grams_per_100g: 5 },
];
const c = mitragynineChecks(spec, { skus, bom });
assert.deepEqual([c[0].mg, c[0].tone], [35, "teal"]);
assert.match(c[0].text, /^35 mg a can \(ceiling 35 mg\)$/);
assert.deepEqual([c[1].mg, c[1].tone], [42.6, "rose"]);
assert.match(c[1].text, /over the 35 mg ceiling/);
assert.equal(c[2].tone, "amber");
assert.deepEqual(mitragynineChecks({}, { skus, bom }), []);

assert.deepEqual(openDecisions({}).map((d) => d.key), DECISIONS.map((d) => d.key));
assert.deepEqual(openDecisions({ panel: "nutrition", counsel: false, reverify_owner: "" }).map((d) => d.key), ["reverify_owner"]);
console.log("inspire spec: all ok");
