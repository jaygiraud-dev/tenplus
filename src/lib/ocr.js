import { authFetch } from "./authFetch";
import { fixReadYear } from "./readYear";

export const OCR_MAX_EDGE = 1600;
export const OCR_QUALITY = 0.85;
export const OCR_TIMEOUT_MS = 45_000;
const SMALL_ENOUGH = 700 * 1024;
const MODEL_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "application/pdf"]);

const isImage = (t) => /^image\//i.test(t || "");

async function decode(blob) {
  if (typeof createImageBitmap === "function") {
    try { return await createImageBitmap(blob); } catch {  }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Could not read this photo")); };
    img.src = url;
  });
}

export async function shrinkImage(blob, { maxEdge = OCR_MAX_EDGE, quality = OCR_QUALITY } = {}) {
  if (!isImage(blob?.type)) return blob;
  if (blob.size <= SMALL_ENOUGH && MODEL_TYPES.has(blob.type)) return blob;
  let src;
  try { src = await decode(blob); } catch { return blob; }
  const w = src.width || src.naturalWidth, h = src.height || src.naturalHeight;
  if (!w || !h) return blob;
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement("canvas");
  canvas.width = cw; canvas.height = ch;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cw, ch);
  ctx.drawImage(src, 0, 0, cw, ch);
  if (typeof src.close === "function") src.close();
  const out = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  return out && out.size < blob.size ? out : blob;
}

export const toBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(",")[1]);
  reader.onerror = () => reject(new Error("Could not read the file"));
  reader.readAsDataURL(blob);
});

export async function ocrPayload(fileOrBlob) {
  const prepared = await shrinkImage(fileOrBlob);
  const mediaType = prepared.type || fileOrBlob.type || "image/jpeg";
  if (!MODEL_TYPES.has(mediaType)) {
    throw new Error(`This file type (${mediaType}) can't be read. Use a JPEG, PNG or PDF — on iPhone, Settings › Camera › Formats › Most Compatible saves photos as JPEG.`);
  }
  return { imageBase64: await toBase64(prepared), mediaType, bytes: prepared.size };
}

export async function parseReceipt(fileOrBlob, { timeoutMs = OCR_TIMEOUT_MS } = {}) {
  const payload = await ocrPayload(fileOrBlob);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await authFetch("/.netlify/functions/parse-receipt", {
      method: "POST",
      body: JSON.stringify({ imageBase64: payload.imageBase64, mediaType: payload.mediaType }),
      signal: ctrl.signal,
    });
  } catch (e) {
    if (e?.name === "AbortError") throw new Error(`Reading the receipt took longer than ${Math.round(timeoutMs / 1000)}s. Check the connection and try again.`);
    throw new Error("Couldn't reach the receipt reader. Check the connection and try again.");
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error("Signed out — sign in again and retry.");
    if (res.status === 413) throw new Error("That file is too large to read. Try a smaller photo or a PDF.");
    if (res.status === 502 || res.status === 504) throw new Error(j.detail || j.error || "The receipt reader timed out. Try again.");
    throw new Error(j.detail || j.error || `Server error ${res.status}`);
  }
  return fixReadYear(await res.json());
}
