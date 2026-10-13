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

  const symbol = data.symbol || "";
  const title = data.title || (symbol ? `${symbol} Alert Triggered` : "Terminal Alert");
  const body = data.body || (symbol ? `${symbol} matched your alert condition.` : "Your alert condition was triggered.");

  const options = {
    body,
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

  const broadcastPromise = self.clients
    .matchAll({ type: "window", includeUncontrolled: true })
    .then((clientList) => {
      for (const client of clientList) {
        client.postMessage({
          type: "ALERT_FIRED",
          alert: {
            logId: `log_push_${Date.now()}`,
            alertId: data.alertId || "push",
            name: title,
            symbol: symbol || "ALERT",
            price: data.price || 0,
            message: body,
            sound: "glass",
            timeframe: "1D",
            timestamp: new Date().toISOString(),
          },
        });
      }
    });

  event.waitUntil(Promise.all([notifyPromise, broadcastPromise]));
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
