# Alerts architecture

The alert system is host-level, event-only, and split from chart rendering.

## Packages

| Package | Responsibility |
| --- | --- |
| `@terminal/alerts-core` | Pure contracts, crossing evaluator, state machine, event ids, provider interface, and feed/resolver seams. |
| `@terminal/alerts-core/local` | Browser host runtime: localStorage persistence, polling, BroadcastChannel delivery, and a localStorage leader lease. One provider per origin/namespace. |
| `@terminal/alerts-server` | Server-only durable contracts/scaffold: job leases, recovery, atomic commit/idempotency expectations, provider adapter, reference (non-durable) test store. Never imported by the client. |
| `@terminal/charts` | Imports alert types and `AlertProvider` only. Caches provider definitions/events for rendering lines and markers; never evaluates alerts. |

## Operators

Alerts are event-only:

- `crossesAbove`
- `crossesBelow`
- `crosses` (either direction; the event reports `above`/`below`)

There are no greater-than/less-than/equal state comparisons. Internal prior values
exist only to detect a crossing. A touch exactly at the level is not above or
below; the value must finish beyond it. A prior value exactly at the level counts
as a crossing when it moves away.

## Definition rules

- Explicit `alertType` (`price`/`plot`) and `display` (`priceLine`/`marker`);
  they are never inferred.
- Price alerts are symbol-scoped and use `priceLine`.
- Plot alerts require a symbol, timeframe, study plot operand, and `marker`.
- A plot operand stores `studyType`, `studyName`, `plotId`, `inputs`, and
  `inputsHash` (plus the chart study instance id when available, so duplicate
  indicators stay matched after labels change).
- When a live indicator instance's inputs hash differs from the alert's captured
  hash, the host marks the alert stale and disables it. The runtime never silently
  evaluates different indicator math.
- Trigger modes: `once`, `oncePerBar`, `oncePerBarClose`, `oncePerMinute`.
- A `once` price alert has no future trigger after `lastTriggeredAt` is set. Its
  chart line/chip is removed automatically; the provider definition and history
  remain available in the host alert panel for review or re-arm. Re-arming
  restores the chart line. Other trigger modes remain armed.
- Plot alert trigger markers remain as historical event markers even after a
  one-shot plot alert has fired; they are not active alert lines.

## Runtime

`AlertRuntime` evaluates definitions against its own data source, independent of
charts and replay. The local runtime:

- loads every symbol/timeframe that has enabled alerts;
- persists definitions, evaluator state, and capped history in localStorage;
- elects one evaluating tab with a renewable localStorage lease;
- broadcasts definition/event changes over `BroadcastChannel`;
- deduplicates events by deterministic event id.

Replay never feeds the live runtime. Stored provider history may still be rendered
as chart markers.

## Provider API

`AlertProvider` exposes synchronous cached reads plus async mutations and two
subscriptions:

```ts
provider.list(query?);            // cached definitions
provider.get(id);
await provider.create(input);
await provider.update(id, patch);
await provider.delete(id);
provider.subscribe(change => ...);        // definition snapshots
provider.subscribeEvents(event => ...);   // delivery/toasts
provider.history(query?);
```

This is the seam a future chat/widget host uses to create, delete, and display
scoped alert state. The chart receives the same provider through
`AtlasChartOptions.alertProvider`. It exposes `getAlerts`, `getAlertHistory`,
`getAlertMarkers`, `getAlertLineChips`, `createAlert`, `updateAlert`,
`deleteAlert`, and `rearmAlert` as thin provider/render-cache proxies. There is
no chart-owned alert store.

## Native study seam

Plot alerts use native study calculations through an injected
`StudyPlotResolver` (`createStudyPlotResolver()` in `@terminal/charts/core`). The
runtime passes the alert's captured inputs; the host computes values from its own
bars.

A script-condition seam is intentionally reserved, not implemented: a future
runtime may supply an additional operand resolver that evaluates a sandboxed
script condition, but `alerts-core` must not embed a scripting runtime or a chart
dependency.

## Chart presentation

- A price alert is a full-width dashed level line with a centered chip. The chip
  shows the price level and a trash affordance; it does not print the symbol or
  the alert name.
- The trash affordance is a chart hit target, not a second alert store. It calls
  the same provider `delete` operation used by the host alert panel.
- The chip is hidden when alert labels are disabled in chart settings; the line
  follows the alert-line visibility setting.
- `getAlertLineChips()` exposes the current chart-space chip/trash rects for
  host overlays and verification.

## Host UI

The app shell owns the alert list/panel, create/edit dialog, toasts, history, and
context-menu entry points. Chart cells only render provider state and forward
indicator input bindings for stale detection. The demo host creates one
`getSharedLocalAlertProvider()` and passes it to every chart cell.

## Limitations

- Local alerts are best-effort while the app is open; they are not durable
  beyond localStorage and do not run when every tab is closed.
- The server package is a contract/scaffold. Production durability requires a
  database-backed `AlertDurableStore` with atomic commit/lease semantics.
- Event markers for market/feed events are out of scope.
- No trading or order execution is implemented.
