const fedex = require("./fedex-track");
const ups = require("./ups-track");
const { guessCarrier } = require("../../../src/lib/carriers.js");

const CLIENTS = { FedEx: fedex, UPS: ups };
const KEYS = { FedEx: "FEDEX_API_KEY and FEDEX_SECRET_KEY", UPS: "UPS_CLIENT_ID and UPS_CLIENT_SECRET" };
const clean = (n) => String(n || "").replace(/[\s-]+/g, "").toUpperCase();

const configured = (carrier) => (carrier ? !!CLIENTS[carrier]?.configured() : Object.values(CLIENTS).some((c) => c.configured()));
const notSetUp = (carrier) => `${carrier} tracking isn't set up — add ${KEYS[carrier]} in Netlify's environment settings`;

async function track(list, impl = {}) {
  const groups = {};
  for (const x of list || []) {
    const number = clean(typeof x === "string" ? x : x.number);
    const carrier = (typeof x === "string" ? null : x.carrier) || guessCarrier(number);
    if (!number || !CLIENTS[carrier]) continue;
    (groups[carrier] ||= new Set()).add(number);
  }
  const out = {};
  for (const [carrier, set] of Object.entries(groups)) {
    const nums = [...set];
    const client = impl[carrier] || CLIENTS[carrier];
    if (!client.configured()) { for (const n of nums) out[n] = { error: notSetUp(carrier), carrier }; continue; }
    try {
      const got = await client.track(nums);
      for (const n of nums) out[n] = { ...(got[n] || { error: `Not in ${carrier}'s answer` }), carrier };
    } catch (e) {
      for (const n of nums) out[n] = { error: String(e?.message || e), carrier, whole: true };
    }
  }
  return out;
}

module.exports = { track, configured, notSetUp, clean, CLIENTS, shipmentPatch: fedex.shipmentPatch };
