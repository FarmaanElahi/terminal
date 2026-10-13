# Alerts subsystem

Real-time, event-driven user-scoped alerts built on the native formula DSL (`@terminal/shared/src/formula`), D1 relational database, DO-to-DO WebSocket streaming, and native Web App Push Notifications.
No eval, no external script runtime.

## Separation of concerns

| Component | Scope | Owns | Knows about |
| --- | --- | --- | --- |
| `ScannerDO` | 1 per **market** (`market:india`, `market:us`) | OHLCV matrix, live feed, `LiveTickService` WebSocket multiplexer, vectorised evaluator | nothing about users or alerts |
| `ScreenerGateway` (`gateway/`) | stateless | symbol → market routing, batch fan-out | `ScannerDO.evaluateFormulas` RPC |
| `AlertsDO` (`alerts/`) | 1 per **user** (`idFromName("user:<id>")`) | in-RAM index, edge state, cooldowns, DO-to-DO WebSocket client, throttle timers | `ScannerConnector`, `ScreenerGateway`, `PushNotificationService` |
| `AlertStore` (`alerts/`) | platform database | `user_alerts`, `alert_logs`, `push_subscriptions` | Drizzle ORM (`c.env.DB`) |
| `PushNotificationService` (`alerts/`) | stateless edge worker | RFC 8291 / RFC 8292 VAPID encryption & dispatch | `@block65/webcrypto-web-push`, D1 `push_subscriptions` |

## Key Architectural Principles

1. **Storage: Platform-Wide D1 Database**:
   - Replaced DO-private SQLite (`ctx.storage.sql`) with relational D1 tables: `user_alerts`, `alert_logs`, and `push_subscriptions`.
   - Allows alerts and logs to be queried anytime via standard REST APIs, admin dashboards, or background workers without waking Durable Objects.

2. **Direct D1 Reads + Write-Through DO RPC**:
   - `GET /api/alerts` and `GET /api/alerts/logs` read directly from D1 via Drizzle. Fast, cost-efficient, zero DO wakeups.
   - All mutations (`POST`, `PATCH`, `DELETE`, `toggle`, `test`) call `AlertsDO` via DO RPC (`stub.createAlert()`, `stub.updateAlert()`, etc.).
   - `AlertsDO` updates its in-RAM index, syncs market subscriptions with `ScannerDO`, commits to D1, and broadcasts updates to open client tabs.

3. **Event-Driven DO-to-DO WebSocket Pipeline**:
   - Replaced 5-second polling with direct WebSocket streaming from `ScannerDO`'s `LiveTickService`.
   - Incoming ticks are evaluated with a **750ms** per-symbol burst throttle window.
   - When all client tabs close, upstream WebSockets disconnect and `AlertsDO` hibernates at zero cost.

4. **Web App Push Notifications**:
   - Delivers native system notifications even when the browser tab is minimized or in the background.
   - Built on pure Web Crypto (`@block65/webcrypto-web-push` using `crypto.subtle` ECDSA P-256 and AES-128-GCM) with 100% Edge runtime isolate compatibility.
   - Service Worker (`public/sw.js`) receives push events, displays system notifications, and on click focuses the browser tab and navigates immediately to the triggered symbol.
   - Automatic pruning: If a push service returns HTTP 410 (Gone) or 404 (Not Found), stale subscriptions are deleted from D1 automatically.

5. **Zero Delisting Heuristics**:
   - Arbitrary delisting miss counters and auto-pausing heuristics have been completely removed.
   - Untraded or inactive symbols consume zero server CPU. Users maintain full control over their alerts.

6. **Web App Settings & Widgets**:
   - Dedicated **Alerts** category inside `SettingsDialog.tsx` (`AlertsSection.tsx`):
     - Master sound toggle, volume slider, default chime selector, and preview button.
     - Web App Push toggle, browser permission status badge, and "Send Test Notification" button.
     - Registered devices management.
   - Standalone widget registration: Both `alerts` (unified tabbed) and `alert-logs` (dedicated history stream) are registered in `register-widgets.ts`.
   - Per-alert destination toggles (`notifyInApp`, `notifyPush`, `sound`) in `create-alert-dialog.tsx`.
