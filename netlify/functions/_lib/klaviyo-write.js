const K = require("../../../src/lib/klaviyo.js");

const BASE = "https://a.klaviyo.com";
const configured = () => !!process.env.KLAVIYO_WRITE_KEY;

async function call(method, path, body) {
  const key = process.env.KLAVIYO_WRITE_KEY;
  const res = await fetch(BASE + path, {
    method,
    headers: { Authorization: `Klaviyo-API-Key ${key}`, revision: K.REVISION, Accept: "application/vnd.api+json", "Content-Type": "application/vnd.api+json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = {};
  try { json = text ? JSON.parse(text) : {}; } catch {  }
  if (!res.ok) {
    const why = (json.errors && json.errors[0] && (json.errors[0].detail || json.errors[0].title)) || text.slice(0, 160) || "no reason given";
    const err = new Error(`Klaviyo ${res.status}: ${String(why).split(key || "\u0000").join("…").slice(0, 240)}`);
    err.status = res.status;
    err.meta = (json.errors && json.errors[0] && json.errors[0].meta) || null;
    throw err;
  }
  return json;
}

async function flowStatus(flowId) {
  return K.flowStatusFrom(await call("GET", `/api/flows/${encodeURIComponent(flowId)}?fields[flow]=status`));
}

async function addToList(listId, { email, first_name }) {
  let id = null;
  try {
    id = K.profileIdFrom(await call("POST", "/api/profiles", K.profileUpsertBody({ email, first_name })));
  } catch (e) {
    if (e.status !== 409) throw e;
    id = e.meta && e.meta.duplicate_profile_id;
    if (id) { await call("POST", `/api/lists/${encodeURIComponent(listId)}/relationships/profiles`, K.listAddBody([id])); return id; }
    const found = await call("GET", `/api/profiles?filter=${encodeURIComponent(`equals(email,"${String(email).trim().toLowerCase().replace(/"/g, "")}")`)}&fields[profile]=email`);
    id = found && found.data && found.data[0] && found.data[0].id;
  }
  if (!id) throw new Error("Klaviyo didn't give a profile id");
  await call("POST", `/api/lists/${encodeURIComponent(listId)}/relationships/profiles`, K.listAddBody([id]));
  return id;
}

module.exports = { configured, flowStatus, addToList };
