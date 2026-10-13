/**
 * Terminal Service Worker — Web App Push Notifications & Background Alerts.
 */

self.addEventListener("install", (event) => {
  // Activate immediately without waiting
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  if (!event.data) {
    return;
  }

  let data = {};
  try {
    data = event.data.json();
  } catch {
    try {
      data = JSON.parse(event.data.text());
    } catch {
      data = { body: event.data.text() };
    }
  }

  const rawSymbol = data.symbol || "";
  const colonIdx = rawSymbol.indexOf(":");
  const symbol = colonIdx >= 0 ? rawSymbol.slice(colonIdx + 1) : rawSymbol;
  const title = data.title || (symbol ? `${symbol} Alert Triggered` : "Terminal Alert");
  const body = data.body || (symbol ? `${symbol} matched your alert condition.` : "Your alert condition was triggered.");

  // Always use the website logo (/icon-192.png) for push notifications.
  // Symbol logos are reserved strictly for in-app notifications and symbol references.
  const icon = new URL("/icon-192.png", self.location.origin).href;
  const badge = new URL("/badge-72.png", self.location.origin).href;

  const options = {
    body,
    icon,
    badge,
    tag: data.alertId ? `terminal-alert-${data.alertId}` : `terminal-alert-${Date.now()}`,
    renotify: true,
    requireInteraction: true,
    data: {
      symbol,
      alertId: data.alertId,
      url: data.url || (symbol ? `/?symbol=${encodeURIComponent(symbol)}` : "/"),
      timestamp: data.timestamp || Date.now(),
    },
  };

  const notifyPromise = self.registration.showNotification(title, options).catch((err) => {
    console.error("[ServiceWorker] showNotification failed:", err);
  });

  event.waitUntil(notifyPromise);
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const notificationData = event.notification.data || {};
  const targetSymbol = notificationData.symbol;
  const targetUrl = notificationData.url || "/";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      // If a browser tab is already open, focus it and notify client to switch to the symbol
      for (const client of clientList) {
        if ("focus" in client) {
          if (targetSymbol) {
            client.postMessage({
              type: "SELECT_SYMBOL",
              symbol: targetSymbol,
            });
          }
          return client.focus();
        }
      }

      // If no tabs are open, open a new window pointing to the symbol
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
