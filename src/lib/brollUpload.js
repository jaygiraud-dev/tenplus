import { authFetch } from "./authFetch";
import { CHUNK } from "./footage";

const b64 = (blob) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(",")[1] || "");
  r.onerror = () => rej(r.error || new Error("Couldn't read the file"));
  r.readAsDataURL(blob);
});

async function call(body) {
  const r = await authFetch("/.netlify/functions/content-footage", { method: "POST", body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || `Upload failed (${r.status})`); e.status = r.status; throw e; }
  return j;
}

export async function uploadBroll(file, onProgress = () => {}, { cardId = null } = {}) {
  const total = file.size;
  const mime = file.type || (/\.mov$/i.test(file.name) ? "video/quicktime" : "application/octet-stream");
  let session = null, at = 0;
  onProgress(0);
  const seen = await call({ action: "check_existing", filename: file.name, total_size: total, ...(cardId ? { card_id: cardId } : {}) });
  if (seen.existing) { onProgress(1); return { existing: seen.existing }; }
  while (at < total) {
    const end = Math.min(total, at + CHUNK);
    const chunk_b64 = await b64(file.slice(at, end));
    let out, tries = 0;
    for (;;) {
      try {
        out = await call(session
          ? { action: "upload_chunk", session_url: session, chunk_b64, start_byte: at, total_size: total, mime, ...(cardId ? { card_id: cardId } : {}) }
          : { action: "upload_start", filename: file.name, mime, chunk_b64, start_byte: 0, total_size: total, ...(cardId ? { card_id: cardId } : {}) });
        break;
      } catch (e) {
        if (e.status === 409 || e.status === 400 || ++tries > 2) throw e;
        await new Promise((r) => setTimeout(r, 1500 * tries));
      }
    }
    if (out.done) { onProgress(1); return out.existing ? { existing: out.existing, folder: out.folder } : { file: out.file, folder: out.folder }; }
    session = out.session_url;
    const got = Number(out.bytes_received);
    at = Number.isFinite(got) && got > at ? got : end;
    onProgress(at / total);
  }
  throw new Error("Drive didn't confirm the file");
}
