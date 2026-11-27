self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: "TenPlus", body: e.data ? e.data.text() : "" }; }
  const shown = self.registration.showNotification(d.title || "TenPlus", {
    body: d.body || "",
    tag: d.tag || undefined,
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    data: { url: d.url || "/scan" },
  });
  const badge = d.badge > 0 && self.navigator && self.navigator.setAppBadge
    ? self.navigator.setAppBadge(d.badge).catch(() => {}) : null;
  e.waitUntil(Promise.all([shown, badge]));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/scan", self.location.origin).href;
  e.waitUntil((async () => {
    if (self.navigator && self.navigator.clearAppBadge) self.navigator.clearAppBadge().catch(() => {});
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const w = wins.find((c) => c.url.startsWith(self.location.origin));
    if (w) {
      try { await w.navigate(url); } catch {  }
      return w.focus();
    }
    return self.clients.openWindow(url);
  })());
});
