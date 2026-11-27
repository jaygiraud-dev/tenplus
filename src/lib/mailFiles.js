
import { fileSize } from "./mailbox.js";

export { fileSize };

export const GMAIL_MAX_BYTES = 25 * 1024 * 1024;
export const UPLOAD_MAX_BYTES = 4 * 1024 * 1024;
export const RAW_JSON_MAX = 3 * 1024 * 1024;
export const PREVIEW_MAX_BYTES = 4 * 1024 * 1024;

const KINDS = new Set(["upload", "gmail", "drive"]);

let seq = 0;
const newKey = () => `f${Date.now().toString(36)}${(seq++).toString(36)}`;

export function fileRef(a) {
  if (!a || typeof a !== "object") return null;
  const kind = KINDS.has(a.kind) ? a.kind : a.fileId ? "drive" : a.messageId && (a.partId || a.attachmentId) ? "gmail" : a.content_base64 ? "upload" : null;
  if (!kind) return null;
  const base = { key: a.key || newKey(), kind, origin: KINDS.has(a.origin) ? a.origin : kind, filename: String(a.filename || a.name || "attachment").slice(0, 255), mime: a.mime || a.mimeType || "application/octet-stream", size: Number(a.size) || 0 };
  if (kind === "upload") return a.content_base64 ? { ...base, content_base64: String(a.content_base64) } : null;
  if (kind === "gmail") return a.messageId ? { ...base, messageId: String(a.messageId), partId: a.partId ? String(a.partId) : null, attachmentId: a.attachmentId || null } : null;
  return { ...base, fileId: String(a.fileId || a.id), exportAs: a.exportAs || exportFor(base.mime)?.mime || null };
}

export const fileRefs = (list) => (Array.isArray(list) ? list : []).map(fileRef).filter(Boolean);

export function refId(r) {
  if (r.kind === "gmail") return `gmail:${r.messageId}:${r.partId || r.attachmentId}`;
  if (r.kind === "drive") return `drive:${r.fileId}`;
  return `upload:${r.filename}:${r.size}:${String(r.content_base64 || "").slice(0, 64)}`;
}

export const refBytes = (r) => Number(r?.size) || (r?.content_base64 ? Math.ceil(String(r.content_base64).length * 0.75) : 0);
export const totalBytes = (list) => (list || []).reduce((s, r) => s + refBytes(r), 0);

export function attachProblem(current = [], adding = []) {
  const ids = new Set(current.map(refId));
  const fresh = adding.filter((r) => !ids.has(refId(r)));
  const total = totalBytes(current) + totalBytes(fresh);
  if (total > GMAIL_MAX_BYTES) return `That would make ${fileSize(total)} of attachments — Gmail's limit is ${fileSize(GMAIL_MAX_BYTES)}. Share a Drive link instead.`;
  const carried = totalBytes([...current, ...fresh].filter((r) => r.kind === "upload"));
  if (carried > UPLOAD_MAX_BYTES) return `Files from your computer can go ${fileSize(UPLOAD_MAX_BYTES)} at a time — wait for "Saved to Drafts", then add the rest (or attach it from Drive).`;
  return null;
}

export function addRefs(current = [], adding = []) {
  const ids = new Set(current.map(refId));
  const out = [...current];
  for (const r of adding) { const id = refId(r); if (!ids.has(id)) { ids.add(id); out.push(r); } }
  return out;
}

export function afterSave(current = [], saved = []) {
  const byKey = new Map((saved || []).filter((r) => r?.key).map((r) => [r.key, r]));
  return current.map((r) => (byKey.has(r.key) ? fileRef({ ...byKey.get(r.key), key: r.key, origin: r.origin || r.kind }) : r));
}

const EXPORTS = {
  "application/vnd.google-apps.document": { mime: "application/pdf", ext: ".pdf" },
  "application/vnd.google-apps.presentation": { mime: "application/pdf", ext: ".pdf" },
  "application/vnd.google-apps.drawing": { mime: "application/pdf", ext: ".pdf" },
  "application/vnd.google-apps.spreadsheet": { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ext: ".xlsx" },
};
export const exportFor = (mime) => EXPORTS[mime] || null;
export const isGoogleFile = (mime) => /^application\/vnd\.google-apps\./.test(String(mime || ""));
export const attachable = (mime) => !isGoogleFile(mime) || !!exportFor(mime);
export function exportName(name, mime) {
  const e = exportFor(mime);
  if (!e) return name;
  return String(name || "file").toLowerCase().endsWith(e.ext) ? name : `${name}${e.ext}`;
}

export const escapeDriveQ = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
export function driveQuery(term) {
  const t = String(term || "").trim().slice(0, 100);
  const base = "trashed=false and mimeType != 'application/vnd.google-apps.folder'";
  return t ? `${base} and (name contains '${escapeDriveQ(t)}' or fullText contains '${escapeDriveQ(t)}')` : base;
}

export function emailFilesQuery(term, people = []) {
  const t = String(term || "").trim().slice(0, 200);
  if (t) return `has:attachment ${t}`;
  const who = [...new Set(people.map((p) => String(p || "").toLowerCase()).filter((e) => /@/.test(e)))].slice(0, 6);
  return who.length ? `has:attachment {${who.map((e) => `from:${e} to:${e}`).join(" ")}}` : "has:attachment";
}

export function isJunkFile(a) {
  const name = String(a?.filename || "");
  return /^image\//.test(a?.mimeType || a?.mime || "") && (Number(a?.size) || 0) < 20000 && /^(image|outlook|logo|unnamed|att)\w*\.(png|jpe?g|gif)$/i.test(name);
}

export function messageFiles(m, { all = false } = {}) {
  return (m?.attachments || []).filter((a) => all || !isJunkFile(a)).map((a) => fileRef({
    kind: "gmail", messageId: m.id, partId: a.partId, attachmentId: a.attachmentId, filename: a.filename, mime: a.mimeType, size: a.size,
  })).filter(Boolean);
}
