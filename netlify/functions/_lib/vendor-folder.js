
const { vendorAddressBook, matchSupplier } = require("./vendor-mail");
const { findFolder } = require("./drive-folders");

const MAIL_FOLDER = "TenPlus Mail attachments";

async function suppliers(sb) {
  try {
    const { data } = await sb.from("tenplus").select("tasks").eq("id", 3).maybeSingle();
    return JSON.parse(data?.tasks || "{}").suppliers || [];
  } catch { return []; }
}

async function vendorCard(sb, { vendorId = null, fromHeader = "" } = {}) {
  const list = await suppliers(sb);
  let card = vendorId ? list.find((s) => s.id === vendorId) : null;
  if (!card && fromHeader) {
    const book = vendorAddressBook(list);
    for (const addr of String(fromHeader).match(/[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []) {
      const v = matchSupplier(addr, book);
      card = v && list.find((s) => s.id === v.id);
      if (card) break;
    }
  }
  return card || null;
}

async function vendorFolder(sb, drive, { vendorId = null, fromHeader = "" } = {}) {
  const card = await vendorCard(sb, { vendorId, fromHeader });
  if (card?.drive_folder_id) return { id: card.drive_folder_id, name: card.name, vendorId: card.id };
  const f = await findFolder(drive, "root", MAIL_FOLDER);
  return f ? { id: f.id, name: f.name, vendorId: card?.id || null } : null;
}

module.exports = { vendorFolder, vendorCard, MAIL_FOLDER };
