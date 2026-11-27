
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");

const ASCII_FOR = {
  "≈": "~", "≃": "~", "≅": "~",
  "≤": "<=", "≥": ">=", "≠": "!=",
  "−": "-", "‐": "-", "‑": "-", "‒": "-",
  "→": "->", "←": "<-", "↔": "<->",
  "′": "'", "″": '"',
  "∕": "/", "⁄": "/", "∶": ":",
  "✓": "v", "✔": "v", "✗": "x", "✘": "x",
  " ": " ", " ": " ", " ": " ", " ": " ", " ": " ", "​": "",
  "\t": " ", "\n": " ", "\r": "",
};
const WINANSI = /^[\x20-\x7E\xA0-\xFF€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]+$/;
function winAnsi(text) {
  if (text == null) return "";
  return String(text).replace(/[^\x20-\x7E]/gu, (ch) => {
    if (ch in ASCII_FOR) return ASCII_FOR[ch];
    if (WINANSI.test(ch)) return ch;
    const bare = ch.normalize("NFKD").replace(/[̀-ͯ]/g, "");
    return bare && WINANSI.test(bare) ? bare : "?";
  });
}
const drawable = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, typeof v === "string" ? winAnsi(v) : v]));

const { shipToFrom } = require("./ship-to");

async function renderPoPdf(po, lines, shipTo = shipToFrom(null)) {
  const vendors = [...new Set((lines || []).map(l => l.vendor_id).filter(Boolean))];
  if (vendors.length > 1) {
    throw new Error(`PO ${po.po_number || ""} carries lines from ${vendors.length} vendors (${vendors.join(", ")}) — a purchase order is issued to exactly one vendor`);
  }
  if (po.vendor_id && vendors.length === 1 && vendors[0] !== po.vendor_id) {
    throw new Error(`PO ${po.po_number || ""} is addressed to "${po.vendor_id}" but its lines belong to "${vendors[0]}"`);
  }
  po = drawable(po);
  const SHIP_TO = { name: winAnsi(shipTo.name), lines: shipTo.lines.map(winAnsi), notes: (shipTo.notes || []).map(winAnsi) };
  lines = (lines || []).map(drawable);

  const doc = await PDFDocument.create();
  let page = doc.addPage([612, 792]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const accent = rgb(0.910, 0.090, 0.365);
  const ink = rgb(0.11, 0.11, 0.11);
  const muted = rgb(0.52, 0.52, 0.55);
  const line = rgb(0.87, 0.87, 0.89);
  const M = 50, W = 612;
  const money = (n) => "$" + (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rate = (p, maxDp = 5) => { const n = Number(p) || 0; for (let d = 2; d < maxDp; d++) if (Math.abs(Math.round(n * 10 ** d) / 10 ** d - n) < 1e-9) return "$" + n.toFixed(d); return "$" + n.toFixed(maxDp); };
  const right = (text, x, y, f, size, color) => page.drawText(String(text), { x: x - f.widthOfTextAtSize(String(text), size), y, size, font: f, color });

  let y = 792 - 58;

  let logo = null;
  try {
    const base = process.env.URL || process.env.DEPLOY_PRIME_URL || process.env.DEPLOY_URL;
    if (base) {
      for (const name of ["ACME-Logo-Black.png", "acme-wordmark.png"]) {
        const r = await fetch(`${base}/${encodeURIComponent(name)}`);
        if (r.ok) { logo = await doc.embedPng(await r.arrayBuffer()); break; }
      }
    }
  } catch {  }
  if (logo) {
    const h = 34, w = (logo.width / logo.height) * h;
    page.drawImage(logo, { x: M, y: y - h + 22, width: Math.min(w, 190), height: h });
  } else {
    page.drawText("ACME", { x: M, y: y - 2, size: 30, font: bold, color: accent });
    page.drawText("BEVERAGE CO.", { x: M + 1, y: y - 16, size: 8, font, color: muted });
  }
  let by = y - 24;
  const buyerLines = [
    "Evergreen Elixirs, US Ltd (dba ACME)",
    "100 Main St Ste 101",
    "Springfield, WA 98000-0000",
    "United States",
    "EIN 00-0000000",
  ];
  buyerLines.forEach((line, i) => {
    page.drawText(line, { x: M, y: by - i * 10.5, size: 8, font, color: i === 0 ? ink : muted });
  });

  right("PURCHASE ORDER", W - M, y, bold, 18, ink);
  right(po.po_number || "", W - M, y - 20, bold, 13, accent);
  const orderDate = po.order_date || (po.created_at ? String(po.created_at).slice(0, 10) : "");
  right("Order date: " + orderDate, W - M, y - 36, font, 9, muted);
  if (po.delivery_by) right("Deliver by: " + po.delivery_by, W - M, y - 48, font, 9, muted);

  y -= 82;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1, color: line });
  y -= 20;

  const colR = W / 2 + 10;
  page.drawText("VENDOR", { x: M, y, size: 8, font: bold, color: muted });
  page.drawText("SHIP TO", { x: colR, y, size: 8, font: bold, color: muted });
  y -= 15;
  page.drawText(po.vendor_name || "", { x: M, y, size: 12, font: bold, color: ink });
  page.drawText(SHIP_TO.name, { x: colR, y, size: 12, font: bold, color: ink });

  let leftY = y - 13, rightY = y - 13;
  if (po.contact_email) page.drawText(po.contact_email, { x: M, y: leftY, size: 9, font, color: muted });
  SHIP_TO.lines.forEach((l, i) => {
    page.drawText(l, { x: colR, y: rightY - i * 11, size: 9, font, color: muted });
  });
  rightY -= (SHIP_TO.lines.length - 1) * 11;

  y = Math.min(leftY, rightY) - 28;
  const cols = { code: M, desc: M + 78, qty: 366, unit: 452, total: W - M };
  page.drawRectangle({ x: M, y: y - 4, width: W - 2 * M, height: 20, color: rgb(0.98, 0.95, 0.96) });
  page.drawText("CODE", { x: cols.code + 4, y: y + 2, size: 8, font: bold, color: muted });
  page.drawText("DESCRIPTION", { x: cols.desc, y: y + 2, size: 8, font: bold, color: muted });
  right("QTY", cols.qty + 30, y + 2, bold, 8, muted);
  right("UNIT", cols.unit + 24, y + 2, bold, 8, muted);
  right("TOTAL", cols.total - 4, y + 2, bold, 8, muted);
  y -= 14;

  const wrap = (text, max) => {
    const words = String(text || "").split(/\s+/); const rows = []; let cur = "";
    for (const w of words) { const t = cur ? cur + " " + w : w; if (font.widthOfTextAtSize(t, 9) > max) { if (cur) rows.push(cur); cur = w; } else cur = t; }
    if (cur) rows.push(cur); return rows.length ? rows : [""];
  };
  let subtotal = 0;
  for (const l of lines) {
    subtotal += Number(l.line_total) || 0;
    const descRows = wrap(l.description, cols.qty - cols.desc - 20)
      .concat(l.vendor_note ? wrap(l.vendor_note, cols.qty - cols.desc - 20) : [])
      .concat(l.note ? wrap(l.note, cols.qty - cols.desc - 20) : []);
    const codeMax = cols.desc - cols.code - 10;
    const codeRows = [];
    for (const part of String(l.code || "").split(/(?<=-)/)) {
      const t = (codeRows.length ? codeRows[codeRows.length - 1] : "") + part;
      if (codeRows.length && font.widthOfTextAtSize(t, 8) <= codeMax) codeRows[codeRows.length - 1] = t;
      else codeRows.push(part);
    }
    const rowsNeeded = Math.max(descRows.length, codeRows.length, l.vendor_qty_label ? 2 : 1);
    const rowH = Math.max(16, rowsNeeded * 11 + 5);
    y -= rowH;
    codeRows.forEach((cr, i) => page.drawText(cr, { x: cols.code + 4, y: y + rowH - 12 - i * 10, size: 8, font, color: muted }));
    descRows.forEach((dr, i) => page.drawText(dr, { x: cols.desc, y: y + rowH - 12 - i * 11, size: 9, font, color: ink }));
    const yMid = y + rowH - 12;
    const ourQty = `${(Number(l.qty) || 0).toLocaleString()} ${l.unit || ""}`.trim();
    const ourRate = rate(l.unit_price);
    if (l.vendor_qty_label) {
      right(l.vendor_qty_label, cols.qty + 30, yMid, font, 9, ink);
      right(`(${ourQty} @ ${ourRate}/${l.unit || ""})`, cols.qty + 30, yMid - 10, font, 7, muted);
    } else {
      right(ourQty, cols.qty + 30, yMid, font, 9, ink);
    }
    const unitRate = l.vendor_unit_price != null
      ? rate(l.vendor_unit_price, 4) + "/" + (l.vendor_unit || "")
      : ourRate;
    right(unitRate, cols.unit + 24, yMid, font, 9, muted);
    right(money(l.line_total), cols.total - 4, yMid, bold, 9, ink);
    page.drawLine({ start: { x: M, y: y - 2 }, end: { x: W - M, y: y - 2 }, thickness: 0.5, color: line });
    if (y < 130) { page = doc.addPage([612, 792]); y = 792 - 60; }
  }

  y -= 22;
  right("Subtotal", cols.unit + 24, y, bold, 11, ink);
  right(money(po.subtotal || subtotal), cols.total - 4, y, bold, 13, accent);

  if (y < 240) { page = doc.addPage([612, 792]); y = 792 - 20; }
  y -= 40;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: line });
  y -= 16;
  const tbc = lines.some((l) => l.note);
  const terms = `Prices in ${po.currency || "USD"}. This purchase order is a commitment to purchase the goods listed above at the stated prices`
    + (tbc ? ", except lines marked \"price to be confirmed\", which are subject to your written price confirmation before shipment" : "")
    + ". Freight to the ship-to address is not included: please quote it as a separate line item on your order confirmation and invoice."
    + " Please confirm receipt, pricing, and delivery date.";
  wrap(terms, W - 2 * M).forEach((t, i) => page.drawText(t, { x: M, y: y - i * 12, size: 8.5, font, color: muted }));
  y -= wrap(terms, W - 2 * M).length * 12 + 8;
  if (SHIP_TO.notes.length) {
    page.drawText("DELIVERY INSTRUCTIONS", { x: M, y, size: 8, font: bold, color: ink });
    y -= 12;
    SHIP_TO.notes.forEach((n) => wrap(n, W - 2 * M - 10).forEach((t, i) => {
      page.drawText((i === 0 ? "- " : "  ") + t, { x: M, y, size: 8.5, font, color: ink });
      y -= 12;
    }));
    y -= 6;
  }
  if (po.notes) { page.drawText(String(po.notes), { x: M, y, size: 8.5, font, color: muted }); y -= 14; }
  page.drawText("Questions: joe@acme.example", { x: M, y, size: 8.5, font, color: muted });

  return doc.save();
}

module.exports = { renderPoPdf, winAnsi };
