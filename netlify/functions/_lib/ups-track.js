
const { nextStatus, shipmentPatch } = require("./fedex-track");

const BASE = () => (process.env.UPS_API_BASE || "https://onlinetools.ups.com").replace(/\/+$/, "");
const configured = () => !!(process.env.UPS_CLIENT_ID && process.env.UPS_CLIENT_SECRET);

function statusFor(type, words = "") {
  const t = String(type || "").toUpperCase();
  const w = String(words || "").toLowerCase();
  if (t === "D" || /^delivered\b/.test(w)) return "delivered";
  if (t === "X" || /exception|attempt|not available|delay/.test(w)) return "exception";
  if (/out for delivery/.test(w)) return "out_for_delivery";
  if (t === "M" || /label created|shipper created a label|billing information/.test(w)) return null;
  if (t === "P") return "shipped";
  return "in_transit";
}

const isoDay = (s) => (/^\d{8}$/.test(String(s || "")) ? `${String(s).slice(0, 4)}-${String(s).slice(4, 6)}-${String(s).slice(6, 8)}` : null);
const hhmm = (s) => (/^\d{4,6}$/.test(String(s || "")) ? `${String(s).slice(0, 2)}:${String(s).slice(2, 4)}` : null);
const stamp = (d, t) => (isoDay(d) ? `${isoDay(d)}${hhmm(t) ? `T${hhmm(t)}:00` : ""}` : null);
const cap = (s) => (s ? String(s).toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : null);

function addr(a) {
  if (!a) return null;
  const o = { street: [a.addressLine1, a.addressLine2, a.addressLine3].filter(Boolean).join(" ") || null, city: cap(a.city), state: a.stateProvince || null, zip: a.postalCode || null, country: a.countryCode || a.country || null };
  return Object.values(o).some(Boolean) ? o : null;
}
const place = (a) => (a ? [a.city, a.state, a.country && a.country !== "US" ? a.country : null].filter(Boolean).join(", ") || null : null);

function readPackage(p) {
  if (!p) return { error: "No package in UPS's answer" };
  const acts = (p.activity || []).slice().sort((a, b) => String(`${b.date}${b.time}`).localeCompare(String(`${a.date}${a.time}`)));
  const st = p.currentStatus || acts[0]?.status || {};
  const words = st.description || st.simplifiedTextDescription || acts[0]?.status?.description || null;
  const type = st.type || acts[0]?.status?.type || null;
  const dd = (kind) => (p.deliveryDate || []).find((x) => x.type === kind)?.date || null;
  const delivered = isoDay(dd("DEL")) || (statusFor(type, words) === "delivered" ? isoDay(acts[0]?.date) : null);
  const eta = delivered || isoDay(dd("RDD")) || isoDay(dd("SDD")) || null;
  const lastAct = acts.find((a) => a.location?.address) || null;
  const lastScan = place(addr(lastAct?.location?.address));
  const pickup = acts.slice().reverse().find((a) => ["P", "I"].includes(String(a.status?.type || "").toUpperCase())) || null;
  const pa = (kind) => (p.packageAddress || []).find((x) => x.type === kind) || null;
  const from = addr(pa("ORIGIN")?.address), to = addr(pa("DESTINATION")?.address);
  const w = p.weight || {};
  const win = p.deliveryTime || {};
  const day = eta && !delivered ? eta : null;
  const events = acts.map((a) => ({
    at: stamp(a.date, a.time),
    text: a.status?.description ? String(a.status.description).trim() : null,
    place: place(addr(a.location?.address)),
    code: a.status?.type || a.status?.code || null,
    exception: String(a.status?.type || "").toUpperCase() === "X" ? String(a.status?.description || "").trim() || null : null,
  })).filter((e) => e.at || e.text).slice(0, 40);
  return {
    status: statusFor(type, words),
    code: type ? String(type).toUpperCase() : null,
    text: words ? cap(String(words).trim()) : null,
    lastScan,
    eta,
    delivered,
    shipped: pickup ? isoDay(pickup.date) : null,
    detail: {
      service: p.service?.description || null,
      pieces: Number(p.packageCount) || null,
      weight: w.weight ? `${Number(w.weight)} ${String(w.unitOfMeasurement || "").toLowerCase()}`.trim() : null,
      packaging: null,
      shipper: { company: pa("ORIGIN")?.name || null, name: null, place: place(from) },
      from, to, destination: place(to),
      shipped: pickup ? stamp(pickup.date, pickup.time) : null,
      window: day && (win.startTime || win.endTime) ? { begins: `${day}T${hhmm(win.startTime) || "00:00"}:00`, ends: `${day}T${hhmm(win.endTime) || "23:59"}:00` } : null,
      delivered: delivered ? stamp(dd("DEL") || acts[0]?.date, win.type === "DEL" ? win.endTime : acts[0]?.time) : null,
      receivedBy: p.deliveryInformation?.receivedBy || null,
      deliveredTo: cap(p.deliveryInformation?.location) || null,
      attempts: acts.filter((a) => /attempt|not available|receiver was not/i.test(String(a.status?.description || ""))).length || null,
      references: (p.referenceNumber || []).filter((r) => r && r.number).map((r) => ({ type: String(r.type || "reference").replace(/_/g, " ").toLowerCase(), value: String(r.number) })).slice(0, 12),
      events,
    },
  };
}

function readResponse(json, number) {
  const err = json?.response?.errors?.[0];
  if (err) return { error: `${err.code || "error"}: ${err.message || ""}`.trim() };
  const ship = json?.trackResponse?.shipment?.[0];
  const warn = ship?.warnings?.[0];
  const pkgs = ship?.package || [];
  if (!pkgs.length) return { error: warn ? `${warn.code || "warning"}: ${warn.message || ""}`.trim() : "UPS doesn't know this number yet" };
  const n = String(number || "").toUpperCase();
  return readPackage(pkgs.find((p) => String(p.trackingNumber || "").toUpperCase() === n) || pkgs[0]);
}

async function token(fetchImpl = fetch) {
  const basic = Buffer.from(`${process.env.UPS_CLIENT_ID}:${process.env.UPS_CLIENT_SECRET}`).toString("base64");
  const res = await fetchImpl(`${BASE()}/security/v1/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${basic}` },
    body: new URLSearchParams({ grant_type: "client_credentials" }).toString(),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) throw new Error(`UPS sign-in failed (${res.status}): ${json.response?.errors?.[0]?.message || json.error_description || "no token"}`);
  return json.access_token;
}

async function track(numbers, fetchImpl = fetch) {
  const bearer = await token(fetchImpl);
  const out = {};
  for (const raw of numbers) {
    const n = String(raw).replace(/\s+/g, "").toUpperCase();
    const res = await fetchImpl(`${BASE()}/api/track/v1/details/${encodeURIComponent(n)}?locale=en_US&returnSignature=false&returnMilestones=false&returnPOD=false`, {
      headers: { Authorization: `Bearer ${bearer}`, transId: `tenplus${Date.now()}`.slice(0, 32), transactionSrc: "tenplus-os", Accept: "application/json" },
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403 || res.status >= 500) throw new Error(`UPS tracking failed (${res.status}): ${json.response?.errors?.[0]?.message || "no detail"}`);
    out[n] = readResponse(json, n);
  }
  return out;
}

module.exports = { configured, track, readResponse, readPackage, statusFor, nextStatus, shipmentPatch };
