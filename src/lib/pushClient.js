import { authFetch } from "./authFetch";
import { keyBytes } from "./calendarPush";

export async function pushCall(action, args = {}) {
  const r = await authFetch("/.netlify/functions/push", { method: "POST", body: JSON.stringify({ action, ...args }) });
  let j = {};
  try { j = await r.json(); } catch {  }
  if (!r.ok) throw new Error(j.error || `Reminders: ${r.status}`);
  return j;
}

const isIos = () => typeof navigator !== "undefined" && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
const standalone = () => typeof window !== "undefined" && (window.navigator.standalone === true || window.matchMedia?.("(display-mode: standalone)").matches);

export function pushSupport() {
  if (typeof window === "undefined" || typeof navigator === "undefined") return "unsupported";
  if (isIos() && !standalone()) return "install";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  return "ready";
}

export function pushWhy() {
  if (typeof window === "undefined" || typeof navigator === "undefined") return "This browser can't show notifications.";
  const missing = ["serviceWorker" in navigator ? null : "service worker", "PushManager" in window ? null : "push", "Notification" in window ? null : "notifications"].filter(Boolean);
  if (isIos()) {
    const m = navigator.userAgent.match(/OS (\d+)_(\d+)/);
    const ver = m ? `${m[1]}.${m[2]}` : null;
    return `This iPhone can't take web notifications${ver ? ` (iOS ${ver})` : ""} — update to iOS 16.4 or later, then remove TenPlus from the Home Screen and add it again.${missing.length ? ` Missing: ${missing.join(", ")}.` : ""}`;
  }
  return `This browser can't take web notifications${missing.length ? ` (missing: ${missing.join(", ")})` : ""}.`;
}

export async function registration() {
  if (!("serviceWorker" in navigator)) return null;
  return (await navigator.serviceWorker.getRegistration("/")) || navigator.serviceWorker.register("/sw.js", { scope: "/" });
}

export async function currentSubscription({ resync = false } = {}) {
  const reg = await registration();
  const sub = await reg?.pushManager?.getSubscription();
  if (sub && resync) pushCall("subscribe", { subscription: sub.toJSON() }).catch(() => {});
  return sub || null;
}

export async function turnOn() {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error(perm === "denied" ? "Notifications are off for TenPlus — turn them on in Settings › Notifications › TenPlus" : "Reminders weren't turned on");
  await registration();
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await pushCall("key");
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  await pushCall("subscribe", { subscription: sub.toJSON() });
  return sub;
}

export async function turnOff() {
  const sub = await currentSubscription();
  if (!sub) return;
  await pushCall("unsubscribe", { endpoint: sub.endpoint }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}

export async function sendTest() {
  const sub = await currentSubscription();
  return pushCall("test", { endpoint: sub?.endpoint });
}
