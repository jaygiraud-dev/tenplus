
const { Readable } = require("stream");
const MB = require("./mailbox");
const { toMime, putDraft } = require("./gmail-mime");
const { vendorFolder } = require("./vendor-folder");
const F = require("../../../src/lib/mailFiles.js");

const b64std = (s) => String(s || "").replace(/-/g, "+").replace(/_/g, "/");

const PART = "partId,mimeType,filename,headers,body(attachmentId,size)";
const PARTS_FIELDS = `id,threadId,internalDate,snippet,labelIds,payload(${PART},parts(${PART},parts(${PART},parts(${PART},parts(${PART})))))`;
async function messageParts(gmail, id) {
  const { data } = await gmail.users.messages.get({ userId: "me", id, format: "full", fields: PARTS_FIELDS });
  return MB.readMessage(data);
}

const NO_FOLDER = "No Drive folder for this vendor — link one on their Vendors card (or make a \"TenPlus Mail attachments\" folder in My Drive). Nothing was saved.";

class FileError extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }

async function resolveFiles({ gmail, drive }, refs) {
  const list = F.fileRefs(refs);
  const msgs = new Map();
  const out = [];
  for (const r of list) {
    if (r.kind === "upload") { out.push({ key: r.key, filename: r.filename, mime: r.mime, content_base64: r.content_base64 }); continue; }
    if (r.kind === "gmail") {
      if (!msgs.has(r.messageId)) {
        try { msgs.set(r.messageId, await messageParts(gmail, r.messageId)); }
        catch { throw new FileError(`"${r.filename}" is no longer in Gmail — remove it and attach it again.`, 404); }
      }
      const m = msgs.get(r.messageId);
      const part = m.attachments.find((a) => r.partId && a.partId === r.partId)
        || m.attachments.find((a) => a.attachmentId === r.attachmentId)
        || m.attachments.find((a) => a.filename === r.filename);
      if (!part) throw new FileError(`"${r.filename}" isn't on that email any more — remove it and attach it again.`, 404);
      out.push({ key: r.key, filename: part.filename, mime: part.mimeType || r.mime, content_base64: await MB.attachmentData(gmail, m.id, part.attachmentId) });
      continue;
    }
    if (!drive) throw new FileError("Drive isn't connected — reconnect Google from the profile menu.", 409);
    out.push({ key: r.key, ...(await driveFile(drive, r.fileId)) });
  }
  const bytes = out.reduce((s, a) => s + Math.ceil(String(a.content_base64 || "").length * 0.75), 0);
  if (bytes > F.GMAIL_MAX_BYTES) throw new FileError(`Attachments total ${F.fileSize(bytes)} — Gmail's limit is ${F.fileSize(F.GMAIL_MAX_BYTES)}. Share a Drive link instead.`, 413);
  return out;
}

async function driveFile(drive, fileId) {
  const { data: meta } = await drive.files.get({ fileId, fields: "id,name,mimeType,size", supportsAllDrives: true });
  const exp = F.exportFor(meta.mimeType);
  if (F.isGoogleFile(meta.mimeType) && !exp) throw new FileError(`"${meta.name}" is a Google file that can't be attached — share its link instead.`);
  if (Number(meta.size) > F.GMAIL_MAX_BYTES) throw new FileError(`"${meta.name}" is ${F.fileSize(Number(meta.size))} — over Gmail's ${F.fileSize(F.GMAIL_MAX_BYTES)}. Share its link instead.`, 413);
  const r = exp
    ? await drive.files.export({ fileId, mimeType: exp.mime }, { responseType: "arraybuffer" })
    : await drive.files.get({ fileId, alt: "media", supportsAllDrives: true }, { responseType: "arraybuffer" });
  return { filename: F.exportName(meta.name, meta.mimeType), mime: exp ? exp.mime : meta.mimeType || "application/octet-stream", content_base64: Buffer.from(r.data).toString("base64") };
}

async function draftFiles(gmail, messageId, sent) {
  if (!messageId) return [];
  const m = await messageParts(gmail, messageId);
  const left = [...m.attachments];
  const out = [];
  for (const s of sent) {
    const i = left.findIndex((a) => a.filename === s.filename);
    if (i < 0) continue;
    const a = left.splice(i, 1)[0];
    out.push({ key: s.key, kind: "gmail", messageId: m.id, partId: a.partId, attachmentId: a.attachmentId, filename: a.filename, mime: a.mimeType, size: a.size });
  }
  return out;
}

async function writeDraft({ gmail, drive, from, msg, refs, draftId }) {
  const files = await resolveFiles({ gmail, drive }, refs);
  const mime = toMime({ ...msg, body: msg.text, from, to: msg.to || "", attachments: files });
  const data = await putDraft(gmail, { draftId, mime, threadId: msg.threadId });
  const attachments = files.length ? await draftFiles(gmail, data.message?.id, files) : [];
  return { draftId: data.id, messageId: data.message?.id, threadId: data.message?.threadId, attachments };
}

async function appendToDraft({ gmail, drive, draftId, refs }) {
  const d = await MB.getDraft(gmail, draftId);
  const own = F.messageFiles({ id: d.id, attachments: d.attachments }, { all: true });
  const all = F.addRefs(own, F.fileRefs(refs));
  const msg = { to: d.to, cc: d.cc || undefined, bcc: d.bcc || undefined, subject: d.subject, text: d.text, html: d.html || undefined, threadId: d.threadId, inReplyTo: d.inReplyTo || undefined, references: d.references || undefined };
  return writeDraft({ gmail, drive, from: d.from, msg, refs: all, draftId });
}

async function putInFolder(drive, folder, { filename, mime, buf }) {
  const { data: dup } = await drive.files.list({ q: `name='${F.escapeDriveQ(filename)}' and '${folder.id}' in parents and trashed=false`, fields: "files(id,webViewLink)", supportsAllDrives: true, includeItemsFromAllDrives: true });
  if (dup.files?.length) return { name: filename, id: dup.files[0].id, link: dup.files[0].webViewLink, already: true };
  const { data: f } = await drive.files.create({ requestBody: { name: filename, parents: [folder.id] }, media: { mimeType: mime || "application/octet-stream", body: Readable.from(buf) }, fields: "id,webViewLink", supportsAllDrives: true });
  return { name: filename, id: f.id, link: f.webViewLink };
}

const folderLink = (id) => `https://drive.google.com/drive/folders/${id}`;
const folderOut = (folder, saved) => ({ folder: folder.name, folder_id: folder.id, folder_link: folderLink(folder.id), vendor_id: folder.vendorId || null, saved });

async function saveMessageFiles({ sb, gmail, drive, messageId, partIds, vendorId, people }) {
  const m = await messageParts(gmail, messageId);
  const want = new Set([].concat(partIds || []).filter(Boolean));
  const files = m.attachments.filter((a) => (want.size ? want.has(a.partId) || want.has(a.attachmentId) : !F.isJunkFile(a)));
  if (!files.length) throw new FileError(want.size ? "That file isn't on this message any more." : "No attachments on this message.");
  const ours = (m.labelIds || []).some((l) => l === "SENT" || l === "DRAFT");
  const folder = await vendorFolder(sb, drive, { vendorId, fromHeader: [ours ? "" : m.from, people || "", m.to, m.cc].filter(Boolean).join(", ") });
  if (!folder) throw new FileError(NO_FOLDER, 409);
  const saved = [];
  for (const a of files) {
    const buf = Buffer.from(b64std(await MB.attachmentData(gmail, m.id, a.attachmentId)), "base64");
    saved.push(await putInFolder(drive, folder, { filename: a.filename, mime: a.mimeType, buf }));
  }
  return folderOut(folder, saved);
}

async function saveUpload({ sb, drive, file, vendorId, people }) {
  const ref = F.fileRef({ ...file, kind: "upload" });
  if (!ref) throw new FileError("No file to save.");
  const folder = await vendorFolder(sb, drive, { vendorId, fromHeader: people || "" });
  if (!folder) throw new FileError(NO_FOLDER, 409);
  return folderOut(folder, [await putInFolder(drive, folder, { filename: ref.filename, mime: ref.mime, buf: Buffer.from(ref.content_base64, "base64") })]);
}

const FOLDER_MIME = "application/vnd.google-apps.folder";
const DRIVES = { supportsAllDrives: true, includeItemsFromAllDrives: true };
const folderRow = (f) => ({ id: f.id, name: f.name, driveId: f.driveId || null });

async function driveFolders(drive, { parent, q } = {}) {
  const term = String(q || "").trim();
  if (term) {
    const { data } = await drive.files.list({ q: `mimeType='${FOLDER_MIME}' and trashed=false and name contains '${F.escapeDriveQ(term)}'`, corpora: "allDrives", ...DRIVES, pageSize: 30, orderBy: "name", fields: "files(id,name,parents,driveId)" });
    const names = new Map();
    for (const p of new Set((data.files || []).map((f) => f.parents?.[0]).filter(Boolean))) {
      names.set(p, await drive.files.get({ fileId: p, fields: "name", supportsAllDrives: true }).then((r) => r.data.name, () => null));
    }
    return { here: null, chain: [], folders: (data.files || []).map((f) => ({ ...folderRow(f), in: names.get(f.parents?.[0]) || null })) };
  }
  if (!parent) {
    const { data } = await drive.drives.list({ pageSize: 100, fields: "drives(id,name)" }).catch(() => ({ data: {} }));
    return { here: null, chain: [], folders: [{ id: "root", name: "My Drive", driveId: null }, ...(data.drives || []).map((d) => ({ id: d.id, name: d.name, driveId: d.id }))] };
  }
  const chain = [];
  let cursor = String(parent);
  for (let i = 0; i < 10 && cursor; i++) {
    const { data } = await drive.files.get({ fileId: cursor, fields: "id,name,parents,driveId,mimeType,trashed", supportsAllDrives: true }).catch(() => ({ data: null }));
    if (!data) break;
    if (i === 0 && (data.mimeType !== FOLDER_MIME || data.trashed)) throw new FileError("That isn't a Drive folder.", 404);
    let name = data.name;
    if (!data.parents?.length) name = data.driveId ? await drive.drives.get({ driveId: data.driveId, fields: "name" }).then((r) => r.data.name, () => data.name) : "My Drive";
    chain.unshift({ id: data.id, name, driveId: data.driveId || null });
    cursor = data.parents?.[0] || null;
  }
  if (!chain.length) throw new FileError("That Drive folder can't be opened.", 404);
  const here = chain[chain.length - 1];
  const { data } = await drive.files.list({ q: `'${F.escapeDriveQ(here.id)}' in parents and mimeType='${FOLDER_MIME}' and trashed=false`, corpora: "allDrives", ...DRIVES, pageSize: 200, orderBy: "name", fields: "files(id,name,driveId)" });
  return { here: { ...here, link: folderLink(here.id) }, chain: chain.slice(0, -1), folders: (data.files || []).map(folderRow) };
}

async function moveFiles(drive, { fileIds, folderId }) {
  const ids = [...new Set([].concat(fileIds || []).map(String).filter(Boolean))].slice(0, 50);
  if (!ids.length) throw new FileError("No files to move.");
  if (!folderId) throw new FileError("Pick a folder to move them to.");
  const { data: to } = await drive.files.get({ fileId: String(folderId), fields: "id,name,mimeType,trashed", supportsAllDrives: true });
  if (to.mimeType !== FOLDER_MIME || to.trashed) throw new FileError("That isn't a Drive folder.", 404);
  const moved = [];
  for (const id of ids) {
    const { data: f } = await drive.files.get({ fileId: id, fields: "id,name,parents,webViewLink", supportsAllDrives: true });
    const from = (f.parents || []).filter((p) => p !== to.id);
    if ((f.parents || []).includes(to.id) && !from.length) { moved.push({ id: f.id, name: f.name, link: f.webViewLink, already: true }); continue; }
    const { data: m } = await drive.files.update({ fileId: id, addParents: to.id, removeParents: from.join(",") || undefined, fields: "id,name,webViewLink", supportsAllDrives: true });
    moved.push({ id: m.id, name: m.name, link: m.webViewLink });
  }
  return { folder: to.name, folder_id: to.id, folder_link: folderLink(to.id), moved };
}

async function copyFiles(drive, { fileIds, folderId }) {
  const ids = [...new Set([].concat(fileIds || []).map(String).filter(Boolean))].slice(0, 50);
  if (!ids.length) throw new FileError("No files to copy.");
  if (!folderId) throw new FileError("Pick a folder to copy them to.");
  const { data: to } = await drive.files.get({ fileId: String(folderId), fields: "id,name,mimeType,trashed", supportsAllDrives: true });
  if (to.mimeType !== FOLDER_MIME || to.trashed) throw new FileError("That isn't a Drive folder.", 404);
  const copied = [];
  for (const id of ids) {
    const { data: f } = await drive.files.get({ fileId: id, fields: "id,name,mimeType", supportsAllDrives: true });
    if (f.mimeType === FOLDER_MIME) throw new FileError(`“${f.name}” is a folder — folders can be moved, not copied.`);
    const { data: c } = await drive.files.copy({ fileId: id, requestBody: { name: f.name, parents: [to.id] }, fields: "id,name,webViewLink", supportsAllDrives: true });
    copied.push({ id: c.id, name: c.name, link: c.webViewLink });
  }
  return { folder: to.name, folder_id: to.id, folder_link: folderLink(to.id), copied };
}

module.exports = { driveFolders, moveFiles, copyFiles, FileError, messageParts, resolveFiles, driveFile, draftFiles, writeDraft, appendToDraft, putInFolder, saveMessageFiles, saveUpload, PARTS_FIELDS };
