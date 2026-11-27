import { authFetch } from "./authFetch";
import { report } from "./errorReporter";

export const mailCall = (action, args) => call("mail", action, args);
export const filesCall = (action, args) => call("mail-files", action, args);

const RETRY = new Set(["boot", "list", "thread", "contacts", "board", "status", "cal_boot", "cal_events", "draft_get", "attachment"]);
const NET = /^(TypeError: )?(Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.?)$/i;
export const isNetworkError = (e) => e?.name === "TypeError" && NET.test(String(e?.message || ""));
const NET_MSG = "Couldn't reach the OS — check your connection and try again.";

function logDrop(fn, action, bytes, t0, e, attempt) {
  const c = typeof navigator !== "undefined" ? navigator.connection : null;
  report(`mail network drop: ${fn}/${action} · ${Math.round(bytes / 1024)} KB · ${Date.now() - t0} ms · try ${attempt} · ${typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "online"}${c?.effectiveType ? " · " + c.effectiveType : ""} · ${e?.message || e} · ${new Date().toISOString()}`);
}

async function call(fn, action, args = {}) {
  const body = JSON.stringify({ action, ...args });
  const go = () => authFetch(`/.netlify/functions/${fn}`, { method: "POST", body });
  let r, t0 = Date.now();
  try { r = await go(); }
  catch (e) {
    if (!isNetworkError(e)) throw e;
    logDrop(fn, action, body.length, t0, e, 1);
    if (!RETRY.has(action)) throw Object.assign(new Error(NET_MSG), { network: true });
    await new Promise((res) => setTimeout(res, 800));
    t0 = Date.now();
    try { r = await go(); }
    catch (e2) {
      if (!isNetworkError(e2)) throw e2;
      logDrop(fn, action, body.length, t0, e2, 2);
      throw Object.assign(new Error(NET_MSG), { network: true });
    }
  }
  const text = await r.text();
  let j;
  try { j = JSON.parse(text); } catch { throw new Error(r.ok ? "Mail answered with something unreadable" : `Mail failed (${r.status})`); }
  if (!r.ok) throw Object.assign(new Error(j.error || `Mail failed (${r.status})`), { status: r.status });
  return j;
}

export const fileToB64 = (file) => new Promise((resolve, reject) => {
  const fr = new FileReader();
  fr.onload = () => resolve(String(fr.result).split(",")[1] || "");
  fr.onerror = () => reject(fr.error);
  fr.readAsDataURL(file);
});

export function downloadB64(b64, filename, mime = "application/octet-stream") {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = document.createElement("a");
  a.href = url; a.download = filename || "attachment";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
