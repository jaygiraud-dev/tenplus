const EVENT = "tenplus:open-app";

export function openApp(target) {
  if (typeof window === "undefined" || !target?.tab) return;
  window.dispatchEvent(new CustomEvent(EVENT, { detail: target }));
}

export function onOpenApp(handler) {
  if (typeof window === "undefined") return () => {};
  const fn = (e) => handler(e.detail || {});
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}

export const OUTREACH_AUDIENCE_KEY = "tenplus_outreach_audience";
export const MAIL_VIEW_KEY = "tenplus_mail_view";

export function openOutreach(audience) {
  try {
    localStorage.setItem(MAIL_VIEW_KEY, "outreach");
    if (audience) localStorage.setItem(OUTREACH_AUDIENCE_KEY, audience);
  } catch {}
  openApp({ tab: "mail" });
}
