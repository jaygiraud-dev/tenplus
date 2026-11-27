
const BASE = () => (process.env.FEDEX_API_BASE || "https://apis.fedex.com").replace(/\/+$/, "");
const configured = () => !!(process.env.FEDEX_API_KEY && process.env.FEDEX_SECRET_KEY);

const CODE_TO_STATUS = {
  OC: "shipped", PU: "shipped", PX: "shipped",
  OD: "out_for_delivery",
  DL: "delivered",
  DE: "exception", SE: "exception", DY: "exception", HL: "exception", RS: "exception", CD: "exception",
  CA: "cancelled",
};
const statusFor = (code) => CODE_TO_STATUS[String(code || "").toUpperCase()] || "in_transit";

const RANK = { ordered: 0, shipped: 1, in_transit: 2, out_for_delivery: 3, delivered: 4 };
function nextStatus(current, carrier) {
  if (current === "received" || current === "cancelled" || !carrier) return current;
  if (carrier === "cancelled") return current;
  if (carrier === "exception") return current === "delivered" ? current : "exception";
  if (current === "exception") return carrier;
  return (RANK[carrier] ?? 0) >= (RANK[current] ?? 0) ? carrier : current;
}

const isoDay = (s) => (s && /^\d{4}-\d{2}-\d{2}/.test(String(s)) ? String(s).slice(0, 10) : null);

function addr(a) {
  if (!a) return null;
  const o = { street: (a.streetLines || []).filter(Boolean).join(" ") || null, city: a.city || null, state: a.stateOrProvinceCode || null, zip: a.postalCode || null, country: a.countryCode || null };
  return Object.values(o).some(Boolean) ? o : null;
}
const place = (a) => (a ? [a.city, a.state, a.country && a.country !== "US" ? a.country : null].filter(Boolean).join(", ") || null : null);
const cap = (s) => (s ? String(s).toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : null);

function readDetail(r) {
  const when = (type) => (r.dateAndTimes || []).find((x) => x.type === type)?.dateTime || null;
  const pkg = r.packageDetails || {};
  const w = (pkg.weightAndDimensions?.weight || r.shipmentDetails?.weight || [])[0];
  const shipper = r.shipperInformation || {};
  const to = addr(r.recipientInformation?.address) || addr(r.destinationLocation?.locationContactAndAddress?.address) || addr(r.lastUpdatedDestinationAddress);
  const from = addr(shipper.address) || addr(r.originLocation?.locationContactAndAddress?.address);
  const refs = (r.additionalTrackingInfo?.packageIdentifiers || []).flatMap((p) => (p.values || []).filter(Boolean).map((v) => ({ type: String(p.type || "").replace(/_/g, " ").toLowerCase(), value: String(v) })));
  const win = r.estimatedDeliveryTimeWindow?.window || {};
  const events = (r.scanEvents || []).map((e) => ({
    at: e.date || null,
    text: e.eventDescription || e.derivedStatus || null,
    place: place(addr(e.scanLocation)),
    code: e.derivedStatusCode || e.eventType || null,
    exception: e.exceptionDescription || null,
  })).filter((e) => e.at || e.text).sort((a, b) => String(b.at || "").localeCompare(String(a.at || ""))).slice(0, 40);
  return {
    service: r.serviceDetail?.description || r.serviceDetail?.type || null,
    pieces: Number(pkg.count) || null,
    weight: w && w.value ? `${w.value} ${String(w.unit || "").toLowerCase()}`.trim() : null,
    packaging: pkg.packagingDescription?.description || null,
    shipper: { company: shipper.contact?.companyName || null, name: shipper.contact?.personName || null, place: place(from) },
    from, to, destination: place(to),
    shipped: when("SHIP") || when("ACTUAL_PICKUP") || null,
    window: win.begins || win.ends ? { begins: win.begins || null, ends: win.ends || null } : null,
    delivered: when("ACTUAL_DELIVERY"),
    receivedBy: r.deliveryDetails?.receivedByName || null,
    deliveredTo: cap(r.deliveryDetails?.locationDescription) || null,
    attempts: Number(r.deliveryDetails?.deliveryAttempts) || null,
    references: refs.slice(0, 12),
    events,
  };
}

function readResult(r) {
  if (!r) return { error: "No result from FedEx" };
  if (r.error) return { error: `${r.error.code || "error"}: ${r.error.message || ""}`.trim() };
  const d = r.latestStatusDetail || {};
  const when = (type) => (r.dateAndTimes || []).find((x) => x.type === type)?.dateTime || null;
  const delivered = when("ACTUAL_DELIVERY");
  const eta = isoDay(delivered)
    || isoDay(when("ESTIMATED_DELIVERY"))
    || isoDay(r.estimatedDeliveryTimeWindow?.window?.ends || r.estimatedDeliveryTimeWindow?.window?.begins)
    || isoDay(r.standardTransitTimeWindow?.window?.ends)
    || null;
  const loc = d.scanLocation || {};
  const lastScan = [loc.city, loc.stateOrProvinceCode, loc.countryCode && loc.countryCode !== "US" ? loc.countryCode : null].filter(Boolean).join(", ") || null;
  const code = d.derivedCode || d.code || null;
  return {
    status: statusFor(code),
    code,
    text: d.statusByLocale || d.description || null,
    lastScan,
    eta,
    delivered: isoDay(delivered),
    shipped: isoDay(when("SHIP") || when("ACTUAL_PICKUP")),
    detail: readDetail(r),
  };
}

function readResponse(json) {
  const out = {};
  for (const c of json?.output?.completeTrackResults || []) {
    out[String(c.trackingNumber)] = readResult((c.trackResults || [])[0]);
  }
  return out;
}

async function token(fetchImpl = fetch) {
  const res = await fetchImpl(`${BASE()}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: process.env.FEDEX_API_KEY, client_secret: process.env.FEDEX_SECRET_KEY }).toString(),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) throw new Error(`FedEx sign-in failed (${res.status}): ${json.errors?.[0]?.message || json.error_description || "no token"}`);
  return json.access_token;
}

async function track(numbers, fetchImpl = fetch) {
  const bearer = await token(fetchImpl);
  const out = {};
  for (let i = 0; i < numbers.length; i += 30) {
    const res = await fetchImpl(`${BASE()}/track/v1/trackingnumbers`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${bearer}`, "X-locale": "en_US" },
      body: JSON.stringify({ includeDetailedScans: true, trackingInfo: numbers.slice(i, i + 30).map((n) => ({ trackingNumberInfo: { trackingNumber: n } })) }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`FedEx tracking failed (${res.status}): ${json.errors?.[0]?.message || "no detail"}`);
    Object.assign(out, readResponse(json));
  }
  return out;
}

function shipmentPatch(s, r, now = new Date().toISOString(), guessCarrier = () => null) {
  return {
    carrier_status: r.text, carrier_status_code: r.code, carrier_status_at: now, last_scan: r.lastScan,
    tracking_detail: r.detail || null,
    tracked_at: now, tracking_error: null, status: nextStatus(s.status, r.status), updated_at: now,
    ...(!s.carrier ? { carrier: guessCarrier(s.tracking_number) || "FedEx" } : {}),
    ...(r.eta ? { eta: r.eta, eta_source: "carrier" } : {}),
    ...(r.shipped && !s.ship_date ? { ship_date: r.shipped } : {}),
    ...(r.delivered && !s.delivered_on ? { delivered_on: r.delivered } : {}),
  };
}

module.exports = { configured, track, readResponse, readResult, readDetail, statusFor, nextStatus, shipmentPatch };
