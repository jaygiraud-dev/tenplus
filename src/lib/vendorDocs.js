
import { authFetch } from "./authFetch";

export const VENDOR_DOCS_BUCKET = "vendor-docs";
const SIGNED_URL_TTL = 300;
const DRIVE_SIMPLE_MAX = 3 * 1024 * 1024;
const DRIVE_CHUNK = 3 * 1024 * 1024;

export function storagePathFor(supplierId, docId, filename) {
  const safe = String(filename || "file").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120);
  return `${supplierId || "unassigned"}/${docId}_${safe}`;
}

export async function signVendorDoc(supabase, storagePath) {
  const { data, error } = await supabase.storage.from(VENDOR_DOCS_BUCKET).createSignedUrl(storagePath, SIGNED_URL_TTL);
  if (error) throw error;
  return data.signedUrl;
}

export async function openVendorDoc(supabase, doc) {
  if (doc?.storage_path) {
    window.open(await signVendorDoc(supabase, doc.storage_path), "_blank", "noopener");
    return;
  }
  const url = doc?.url || "";
  if (url.startsWith("data:")) {
    const [head, b64] = url.split(",");
    const mime = (head.match(/:(.*?);/) || [, "application/octet-stream"])[1];
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    window.open(URL.createObjectURL(new Blob([arr], { type: mime })), "_blank", "noopener");
    return;
  }
  if (url) { window.open(url, "_blank", "noopener"); return; }
  throw new Error("No file attached to this document");
}

export async function uploadVendorDoc(supabase, { file, supplierId, docId }) {
  const path = storagePathFor(supplierId, docId, file.name);
  const { error } = await supabase.storage.from(VENDOR_DOCS_BUCKET)
    .upload(path, file, { contentType: file.type || "application/octet-stream", upsert: true });
  if (error) throw error;
  return path;
}

export async function removeVendorDoc(supabase, storagePath) {
  if (!storagePath) return;
  await supabase.storage.from(VENDOR_DOCS_BUCKET).remove([storagePath]).catch(() => {});
}


async function driveCall(body) {
  const r = await authFetch("/.netlify/functions/drive", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error([j.error, j.detail].filter(Boolean).join(" — ") || `Drive HTTP ${r.status}`);
  return j;
}

const blobToB64 = blob => new Promise((res, rej) => {
  const fr = new FileReader();
  fr.onload = () => res(String(fr.result).split(",")[1] || "");
  fr.onerror = () => rej(new Error("Could not read file"));
  fr.readAsDataURL(blob);
});

export async function mirrorToDrive({ blob, filename, mime, driveFolderId, onProgress }) {
  if (!driveFolderId) throw new Error("This vendor has no Drive folder yet");
  const type = mime || blob.type || "application/octet-stream";

  if (blob.size <= DRIVE_SIMPLE_MAX) {
    const j = await driveCall({ action: "upload", filename, mime: type, data_b64: await blobToB64(blob), parent: driveFolderId });
    return j.file?.id || null;
  }

  let sessionUrl = null, offset = 0;
  for (;;) {
    const chunk = blob.slice(offset, offset + DRIVE_CHUNK);
    const chunk_b64 = await blobToB64(chunk);
    const j = sessionUrl
      ? await driveCall({ action: "continue_chunked_upload", session_url: sessionUrl, chunk_b64, start_byte: offset, total_size: blob.size })
      : await driveCall({ action: "start_chunked_upload", filename, mime: type, parent_folder_id: driveFolderId, total_size: blob.size, chunk_b64, start_byte: 0 });
    if (j.done) return j.file?.id || null;
    sessionUrl = j.session_url || sessionUrl;
    offset = j.bytes_received ?? offset + chunk.size;
    if (onProgress) onProgress(Math.round((offset / blob.size) * 100));
    if (offset >= blob.size && !j.done) throw new Error("Drive upload stalled at the last chunk");
  }
}

export async function downloadVendorDoc(supabase, storagePath) {
  const { data, error } = await supabase.storage.from(VENDOR_DOCS_BUCKET).download(storagePath);
  if (error) throw error;
  return data;
}
