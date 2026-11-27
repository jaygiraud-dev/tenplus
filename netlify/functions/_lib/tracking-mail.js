
const { gmailFor, MAIL_ACCOUNTS } = require("./gmail-account");
const { header } = require("./mailbox");
const { vendorAddressBook, matchSupplier, htmlToText } = require("./vendor-mail");
const TM = require("../../../src/lib/trackingMail.js");
const { poVendorIds } = require("../../../src/lib/relationships.js");
const { CARD_ID } = require("../../../src/lib/poBuild.js");
const { guessCarrier } = require("../../../src/lib/carriers.js");
const carriers = require("./carrier-track");
const carrierFor = (n) => (guessCarrier(n) === "UPS" ? "UPS" : "FedEx");

const cardIdOf = (v) => CARD_ID[v] || v;
const DAY = 86400000;
const RETRY_NOT_FOUND_DAYS = 3;
const FIRST_SCAN_DAYS = 14;
const Q = '(fedex OR ups OR trknbr OR tracknum OR "tracking number" OR "tracking #" OR "tracking no" OR waybill) -in:spam -in:trash -in:drafts';
const afterKey = (account) => `ship_mail_after_${account}`;

async function setting(sb, key) {
  return (await sb.from("settings").select("value").eq("key", key).maybeSingle()).data?.value || null;
}
const putSetting = (sb, key, value) => sb.from("settings").upsert({ key, value: String(value), updated_at: new Date().toISOString() });

async function copackerId(sb) {
  const { data } = await sb.from("finance_settings").select("txt").eq("key", "copacker_vendor_id").maybeSingle();
  return (typeof data?.txt === "string" && data.txt.trim()) || null;
}

async function suppliers(sb) {
  const { data } = await sb.from("tenplus").select("tasks").eq("id", 3).maybeSingle();
  try { return JSON.parse(data?.tasks || "{}").suppliers || []; } catch { return []; }
}

function bodies(payload) {
  let text = "", html = "";
  const dec = (b) => Buffer.from(String(b || ""), "base64url").toString("utf8");
  const walk = (p) => {
    if (!p) return;
    if (!p.filename && p.mimeType === "text/plain" && p.body?.data && !text) text = dec(p.body.data);
    else if (!p.filename && p.mimeType === "text/html" && p.body?.data && !html) html = dec(p.body.data);
    (p.parts || []).forEach(walk);
  };
  walk(payload);
  return { text: text || htmlToText(html), html };
}

const seenKey = (account) => `ship_mail_seen_${account}`;
async function scanAccount(sb, gmail, account, { book, deadline, maxMessages = Infinity }) {
  const nowS = Math.floor(Date.now() / 1000);
  const after = Number(await setting(sb, afterKey(account))) || nowS - FIRST_SCAN_DAYS * 86400;
  let seen;
  try { seen = new Set(JSON.parse((await setting(sb, seenKey(account))) || "[]")); } catch { seen = new Set(); }
  const q = `after:${after - 86400} ${Q}`;
  const listed = [];
  let pageToken, complete = true;
  do {
    const { data } = await gmail.users.messages.list({ userId: "me", q, maxResults: 100, pageToken });
    listed.push(...(data.messages || []));
    pageToken = data.nextPageToken;
  } while (pageToken && listed.length < 500 && Date.now() < deadline);
  if (pageToken) complete = false;
  const ids = listed.filter((m) => !seen.has(m.id));
  const found = [];
  let read = 0;
  for (let i = 0; i < ids.length;) {
    if (Date.now() > deadline || read >= maxMessages) { complete = false; break; }
    const batch = ids.slice(i, i + Math.min(5, maxMessages - read));
    i += batch.length;
    const got = await Promise.all(batch.map((m) => gmail.users.messages.get({ userId: "me", id: m.id, format: "full" }).then((r) => r.data, () => null)));
    for (const [k, m] of got.entries()) {
      if (!m) { complete = false; continue; }
      seen.add(batch[k].id);
      read++;
      const h = (n) => header(m.payload?.headers, n) || "";
      const subject = h("Subject"), from = h("From");
      const { text, html } = bodies(m.payload);
      const nums = TM.findTrackingNumbers({ subject, from, text, html });
      if (!nums.length) continue;
      const vendor = matchSupplier(from, book);
      const refs = TM.poRefs(`${subject}\n${text}`);
      for (const n of nums) {
        found.push({ number: n.number, how: n.how, account, message_id: m.id, thread_id: m.threadId, subject: subject.slice(0, 200), sender: from.slice(0, 200), sent_at: m.internalDate ? new Date(Number(m.internalDate)).toISOString() : null, vendor, refs });
      }
    }
  }
  if (complete) {
    await putSetting(sb, afterKey(account), nowS);
    await putSetting(sb, seenKey(account), "[]");
  } else await putSetting(sb, seenKey(account), JSON.stringify([...seen].slice(-600)));
  return { read, found, complete };
}

async function scanMail(sb, { deadline = Date.now() + 8000, gmailForImpl = gmailFor, cards = null, maxMessages = Infinity } = {}) {
  const book = vendorAddressBook(cards || (await suppliers(sb)));
  const found = [], out = {};
  for (const account of MAIL_ACCOUNTS) {
    try {
      const g = await gmailForImpl(sb, account);
      const r = await scanAccount(sb, g.gmail, account, { book, deadline, maxMessages });
      found.push(...r.found);
      out[account] = { read: r.read, numbers: r.found.length, complete: r.complete };
    } catch (err) { out[account] = { error: String(err?.message || err).slice(0, 120) }; }
  }
  return { found, accounts: out };
}

const findDetail = (r) => (r && !r.error ? { status: r.text, code: r.code, eta: r.eta, delivered: r.delivered, shipper: r.detail?.shipper?.company || r.detail?.shipper?.name || null, from: r.detail?.shipper?.place || null, destination: r.detail?.destination || null, service: r.detail?.service || null } : null);

async function saveFind(sb, row) {
  const now = new Date().toISOString();
  const { data: had } = await sb.from("tracking_finds").select("number").eq("number", row.number).maybeSingle();
  if (had) await sb.from("tracking_finds").update({ ...row, updated_at: now }).eq("number", row.number);
  else await sb.from("tracking_finds").insert({ ...row, found_at: now, updated_at: now });
}

async function supplierRows(sb, vendorId) {
  const ids = poVendorIds(vendorId);
  const [{ data: ships }, { data: pos }] = await Promise.all([
    sb.from("shipments").select("*").in("vendor_id", ids),
    sb.from("purchase_orders").select("id,po_number,vendor_id,status").in("vendor_id", ids),
  ]);
  return { shipments: ships || [], pos: pos || [] };
}

async function place(sb, { number, vendorId, poRef, reading, meta, force = false, allShipments }) {
  const rows = vendorId ? await supplierRows(sb, vendorId) : { shipments: [], pos: [] };
  const p = TM.placeTracking({ number, vendorId, poRef, shipments: rows.shipments, pos: rows.pos, allShipments, force });
  const now = new Date().toISOString();
  const carrier = carrierFor(number);
  const base = { number, carrier, vendor_id: vendorId || null, po_ref: poRef || null, detail: findDetail(reading), ...meta };
  if (p.kind === "known") { await saveFind(sb, { ...base, state: "matched", shipment_id: p.shipment.id, note: null }); return { kind: "known", id: p.shipment.id }; }
  if (p.kind === "unmatched") {
    const state = vendorId ? "unmatched" : "ignored";
    const note = vendorId ? p.reason : `Not from a supplier we know${reading?.detail?.shipper?.company ? ` (shipper: ${reading.detail.shipper.company})` : ""}`;
    await saveFind(sb, { ...base, state, shipment_id: null, note });
    return { kind: state, reason: note };
  }

  let ship;
  if (p.kind === "attach") {
    const patch = { tracking_number: number, tracking_url: null, tracking_error: null, updated_at: now, ...(new RegExp(carrier, "i").test(p.shipment.carrier || "") ? {} : { carrier }) };
    const { error } = await sb.from("shipments").update(patch).eq("id", p.shipment.id);
    if (error) throw new Error(error.message);
    ship = { ...p.shipment, ...patch };
  } else {
    const from = meta.sender ? `${meta.sender}${meta.subject ? `, "${meta.subject}"` : ""}${meta.sent_at ? `, ${meta.sent_at.slice(0, 10)}` : ""}` : null;
    const row = {
      vendor_id: cardIdOf(p.po?.vendor_id || vendorId), po_id: p.po?.id || null, carrier, tracking_number: number, status: "shipped",
      ship_to: TM.placeLine(reading?.detail?.to) || null, freight_cost: 0,
      source: from ? `email: ${from}`.slice(0, 300) : "Inventory & Freight: placed by hand",
      notes: p.po ? `${p.po.po_number} — ${carrier} number found in email` : `${carrier} number found in email`,
    };
    const { data, error } = await sb.from("shipments").insert(row).select("*").single();
    if (error) throw new Error(error.message);
    ship = data;
    if (p.po) {
      const { data: lines } = await sb.from("po_line_items").select("*").eq("po_id", p.po.id).order("sort_order");
      const items = TM.itemsFromPo(p.po, lines || [], await copackerId(sb)).map((i) => ({ ...i, shipment_id: ship.id }));
      if (items.length) await sb.from("shipment_items").insert(items);
    }
  }
  if (reading && !reading.error) {
    await sb.from("shipments").update(carriers.shipmentPatch(ship, reading, now, guessCarrier)).eq("id", ship.id);
  }
  await saveFind(sb, { ...base, state: "matched", shipment_id: ship.id, note: null });
  return { kind: p.kind, id: ship.id };
}

async function fileNumbers(sb, found, { track, cards = null } = {}) {
  const out = { numbers: 0, attached: 0, created: 0, unmatched: 0, ignored: 0, not_found: 0, known: 0 };
  if (!found.length) return out;
  const best = new Map();
  for (const f of found) {
    const had = best.get(f.number);
    if (!had || (!had.vendor && f.vendor) || (!!had.vendor === !!f.vendor && String(f.sent_at) > String(had.sent_at))) best.set(f.number, f);
  }
  const nums = [...best.keys()];
  const [{ data: finds }, { data: all }] = await Promise.all([
    sb.from("tracking_finds").select("number,state,found_at").in("number", nums),
    sb.from("shipments").select("id,tracking_number"),
  ]);
  const seen = new Map((finds || []).map((r) => [r.number, r]));
  const norm = (n) => String(n || "").replace(/[\s-]+/g, "");
  const onShip = new Map((all || []).filter((s) => s.tracking_number).map((s) => [norm(s.tracking_number), s.id]));
  const todo = nums.filter((n) => {
    const r = seen.get(n);
    if (!r) return true;
    return r.state === "not_found" && Date.now() - new Date(r.found_at).getTime() < RETRY_NOT_FOUND_DAYS * DAY;
  });
  const meta = (f) => ({ account: f.account, message_id: f.message_id, thread_id: f.thread_id, subject: f.subject, sender: f.sender, sent_at: f.sent_at });
  const ask = todo.filter((n) => !onShip.has(n));
  for (const n of todo.filter((x) => onShip.has(x))) { await saveFind(sb, { number: n, carrier: carrierFor(n), state: "matched", shipment_id: onShip.get(n), ...meta(best.get(n)) }); out.known++; }
  if (!ask.length) return out;
  const readings = await track(ask);
  const cardsList = cards || (await suppliers(sb));
  for (const n of ask) {
    const f = best.get(n), r = readings[n];
    out.numbers++;
    if (!r || r.error) { await saveFind(sb, { number: n, carrier: carrierFor(n), state: "not_found", note: r?.error || `${carrierFor(n)} doesn't know this number yet`, vendor_id: f.vendor?.id || null, ...meta(f) }); out.not_found++; continue; }
    let vendorId = f.vendor?.id || TM.vendorByName(r.detail?.shipper?.company || r.detail?.shipper?.name, cardsList)?.id || null;
    const refs = [...f.refs, ...TM.poRefs((r.detail?.references || []).map((x) => x.value).join(" "))];
    if (!vendorId && refs.length) {
      const { data: po } = await sb.from("purchase_orders").select("vendor_id").eq("po_number", refs[0]).maybeSingle();
      if (po) vendorId = cardIdOf(po.vendor_id);
    }
    try {
      const res = await place(sb, { number: n, vendorId, poRef: refs[0] || null, reading: r, meta: meta(f), allShipments: all || [] });
      out[res.kind === "attach" ? "attached" : res.kind === "create" ? "created" : res.kind]++;
    } catch (err) {
      await saveFind(sb, { number: n, carrier: carrierFor(n), state: "unmatched", note: `Couldn't file it: ${String(err?.message || err).slice(0, 140)}`, vendor_id: vendorId, detail: findDetail(r), ...meta(f) });
      out.unmatched++;
    }
  }
  return out;
}

async function assign(sb, { number, vendorId, poRef = null }, { track }) {
  const n = String(number || "").replace(/[\s-]+/g, "").toUpperCase();
  if (!n || !vendorId) throw new Error("A tracking number and a supplier are needed");
  const { data: f } = await sb.from("tracking_finds").select("*").eq("number", n).maybeSingle();
  let reading = null;
  try { reading = (await track([n]))[n] || null; } catch { reading = null; }
  const meta = f ? { account: f.account, message_id: f.message_id, thread_id: f.thread_id, subject: f.subject, sender: f.sender, sent_at: f.sent_at } : {};
  const { data: all } = await sb.from("shipments").select("id,tracking_number");
  return place(sb, { number: n, vendorId, poRef: poRef || f?.po_ref || null, reading, meta, force: true, allShipments: all || [] });
}

async function autoReceive(sb, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const out = { received: 0, closed: 0, waiting: 0 };
  const { data: ships } = await sb.from("shipments").select("*").eq("status", "delivered").is("received_at", null);
  const copacker = (ships || []).length ? await copackerId(sb) : null;
  for (const s of ships || []) {
    const [{ data: items }, po] = await Promise.all([
      sb.from("shipment_items").select("*").eq("shipment_id", s.id),
      s.po_id ? sb.from("purchase_orders").select("id,po_number,vendor_id,status").eq("id", s.po_id).maybeSingle().then((r) => r.data) : null,
    ]);
    let poLines = [], poStock = 0;
    if (po) {
      const [{ data: lines }, { data: led }] = await Promise.all([
        sb.from("po_line_items").select("*").eq("po_id", po.id).order("sort_order"),
        sb.from("inventory_ledger").select("qty").eq("source_type", "po").eq("source_id", po.id),
      ]);
      poLines = lines || [];
      poStock = (led || []).reduce((a, r) => a + (Number(r.qty) || 0), 0);
    }
    const chk = TM.autoReceiveCheck(s, { items: items || [], poLines, po, poStock, copackerId: copacker });
    const now = new Date().toISOString();
    const closeAsPo = async (why) => {
      await sb.from("shipments").update({ status: "received", received_at: now, received_via: "po", receive_note: why, updated_at: now }).eq("id", s.id);
      out.closed++;
    };
    if (!chk.go) {
      if (chk.closeAsPo) await closeAsPo(chk.why);
      else if (chk.why) { if (chk.why !== s.receive_note) await sb.from("shipments").update({ receive_note: chk.why, updated_at: now }).eq("id", s.id); out.waiting++; }
      continue;
    }
    if (!(items || []).length) {
      const rows = TM.itemsFromPo(po, poLines, copacker).map((i) => ({ ...i, shipment_id: s.id }));
      const { error } = await sb.from("shipment_items").insert(rows);
      if (error) { await sb.from("shipments").update({ receive_note: `Not received automatically — ${error.message}`, updated_at: now }).eq("id", s.id); out.waiting++; continue; }
    }
    const { error } = await sb.rpc("receive_shipment", { p_id: s.id, p_on: s.delivered_on || today });
    if (error) {
      if (/purchasing/i.test(error.message)) await closeAsPo(`${po?.po_number || "Its PO"} was received in Purchasing — the stock is already in`);
      else { await sb.from("shipments").update({ receive_note: `Not received automatically — ${error.message}`, updated_at: now }).eq("id", s.id); out.waiting++; }
      continue;
    }
    await sb.from("shipments").update({ received_via: TM.isUpsShipment(s) ? "ups" : "fedex", receive_note: null, updated_at: now }).eq("id", s.id);
    out.received++;
  }
  return out;
}

module.exports = { scanMail, fileNumbers, assign, autoReceive, bodies };
