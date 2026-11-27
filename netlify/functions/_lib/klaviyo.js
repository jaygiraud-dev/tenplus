const K = require("../../../src/lib/klaviyo.js");

const BASE = "https://a.klaviyo.com";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const configured = () => !!process.env.KLAVIYO_API_KEY;

async function call(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      Authorization: `Klaviyo-API-Key ${process.env.KLAVIYO_API_KEY}`,
      revision: K.REVISION,
      Accept: "application/vnd.api+json",
      "Content-Type": "application/vnd.api+json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = {};
  try { json = text ? JSON.parse(text) : {}; } catch {  }
  if (!res.ok) {
    const why = (json.errors && json.errors[0] && (json.errors[0].detail || json.errors[0].title)) || text.slice(0, 160) || "no reason given";
    const err = new Error(`Klaviyo ${res.status}: ${String(why).replace(process.env.KLAVIYO_API_KEY, "…").slice(0, 240)}`);
    err.status = res.status;
    throw err;
  }
  return json;
}

async function chooseList(wanted) {
  const ids = K.listIds(wanted);
  if (ids.length === 1) {
    const j = await call("GET", `/api/lists/${encodeURIComponent(ids[0])}?additional-fields[list]=profile_count`);
    return K.pickList([j.data], ids[0]);
  }
  if (ids.length > 1) {
    const rows = [];
    for (const [i, id] of ids.entries()) {
      if (i) await wait(1100);
      const j = await call("GET", `/api/lists/${encodeURIComponent(id)}?additional-fields[list]=profile_count`);
      rows.push(K.pickList([j.data], id));
    }
    let unique = null;
    try { unique = await uniqueProfiles(ids); } catch {  }
    return K.combineLists(rows, unique);
  }
  const all = [];
  let path = "/api/lists/";
  for (let i = 0; i < 5 && path; i++) {
    const j = await call("GET", path);
    all.push(...(j.data || []));
    const next = j.links && j.links.next;
    path = next ? next.replace(BASE, "") : null;
  }
  const sized = [];
  const sizeOf = (id) => call("GET", `/api/lists/${encodeURIComponent(id)}?additional-fields[list]=profile_count`);
  for (const [i, l] of all.slice(0, 10).entries()) {
    if (i) await wait(1100);
    try { sized.push((await sizeOf(l.id)).data); }
    catch (e) {
      if (e.status !== 429) { sized.push(l); continue; }
      await wait(2000);
      try { sized.push((await sizeOf(l.id)).data); } catch { sized.push(l); }
    }
  }
  const pick = K.pickList(sized);
  if (!pick && all.length) throw new Error("Klaviyo didn't give a size for any list — try again in a minute, or set KLAVIYO_LIST_ID");
  return pick;
}

async function uniqueProfiles(ids) {
  const seen = new Set();
  for (const id of ids) {
    let path = `/api/lists/${encodeURIComponent(id)}/profiles/?fields[profile]=id&page[size]=100`;
    for (let i = 0; i < 200 && path; i++) {
      const j = await call("GET", path);
      for (const p of j.data || []) seen.add(p.id);
      const next = j.links && j.links.next;
      path = next ? next.replace(BASE, "") : null;
    }
  }
  return seen.size;
}

async function subscribedMetricId() {
  let path = '/api/metrics/?filter=' + encodeURIComponent('equals(integration.name,"Klaviyo")');
  const all = [];
  for (let i = 0; i < 5 && path; i++) {
    const j = await call("GET", path);
    all.push(...(j.data || []));
    const next = j.links && j.links.next;
    path = next ? next.replace(BASE, "") : null;
  }
  return K.findMetricId(all);
}

async function newSubscribers(metricId, days, list) {
  const j = await call("POST", "/api/metric-aggregates/", K.aggregateBody(metricId, days));
  return K.parseAggregate(j, list);
}

async function formSeries(days) {
  try {
    const j = await call("POST", "/api/form-series-reports/", K.formSeriesBody(days));
    return { series: K.parseFormSeries(j) };
  } catch (e) {
    return { series: null, why: String(e.message || e) };
  }
}

module.exports = { configured, chooseList, subscribedMetricId, newSubscribers, formSeries };
