
const SEEN = new Set();
let SESSION_COUNT = 0;
const SESSION_CAP = 10;

function fingerprint(message, stack) {
  const raw = `${message}|||${stack || ""}`;
  const stable = raw
    .replace(/:\d+:\d+/g, "")
    .replace(/\?v=[a-f0-9]+/gi, "")
    .replace(/-[A-Za-z0-9_-]{6,}\.(js|css)/g, ".js")
    .replace(/chunk-[A-Za-z0-9_-]+/g, "chunk");
  let h = 5381;
  for (let i = 0; i < Math.min(stable.length, 2000); i++) h = ((h << 5) + h) ^ stable.charCodeAt(i);
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function report(message, stack, url) {
  try {
    if (SESSION_COUNT >= SESSION_CAP) return;
    const fp = fingerprint(message, stack);
    if (SEEN.has(fp)) return;
    SEEN.add(fp);
    SESSION_COUNT++;

    let user_handle = null;
    try { user_handle = localStorage.getItem("tenplus_user"); } catch {}

    fetch("/.netlify/functions/log-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fingerprint: fp,
        message: String(message).slice(0, 500),
        stack: stack ? String(stack).slice(0, 4000) : null,
        url: url || window.location.href,
        user_handle,
        build: import.meta.env.VITE_BUILD_SHA || null,
      }),
      keepalive: true,
    }).catch(() => {});
  } catch {}
}
