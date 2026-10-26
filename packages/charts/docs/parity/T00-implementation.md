# T00.1 — Implementation record

**Status:** implemented, ready for Gate B  
**Track:** T00 — Contract, API, Program  
**Baseline:** `0392189`  
**Contract:** `docs/parity/T00-contract.md`  
**Review:** `docs/parity/reviews/T00-analysis.md`  
**Date:** 2026-10-24

---

## 1. Scope

T00.1 lands the host lifecycle contract and the analysis-review corrections. It
does **not** perform the T00.2 export/privacy collapse.

Delivered:

- `whenReady()`, typed `on()` / `Unsubscribe`, `getState()`,
  `getCapabilities()`, `version()`, and read-only catalogs.
- `ChartCapabilities`, `AtlasChartState`, `AtlasChartReadyState`,
  `AtlasChartError`, `AtlasChartEventMap`, `DrawingEditor`.
- `destroy()` teardown: idempotent, drops in-flight loads, settles readiness,
  removes owned canvases, restores host ARIA attributes, removes listeners and
  observers, and stops events/storage writes.
- Opt-in `persistence: false | { storage?: Storage; key: string }`; default
  `false`. The demo now passes an explicit key.
- Contract tests for the public runtime values, lifecycle, host snapshot,
  catalogs, events, destroy, and persistence.
- All F1–F12 review corrections landed in the contract document.

---

## 2. Files changed

| File | Change |
| --- | --- |
| `packages/charts/src/chart.ts` | Lifecycle/readiness, typed event bus, host state/capabilities/catalogs, `DrawingEditor`, complete destroy, opt-in persistence, typed initial-load errors |
| `packages/charts/src/render/renderer.ts` | `LayerStack.destroy()` removes the four owned canvases |
| `packages/charts/src/browser.ts` | Exports the new runtime values and public types (`ATLAS_CHART_API_VERSION`, `AtlasChartError`, `AtlasChartState`, `ChartCapabilities`, `AtlasChartEventMap`, `DrawingEditor`, `StudyCatalogEntry`, `DrawingToolInfo`, feed/config/catalog helper types) |
| `packages/charts/demo/ui/ui.js` | `storageKey` → `persistence: { key }` |
| `packages/charts/demo/ui/workspace.js` | Default cell persistence uses `persistence: { key }` |
| `packages/charts/docs/11-public-api.md` | Host lifecycle, `on()`, `getState()`, catalogs, opt-in persistence, destroy semantics, missing event names |
| `packages/charts/docs/parity/T00-contract.md` | F1–F12 corrections |
| `packages/charts/tests/helpers/fake-dom.ts` | Minimal DOM/canvas/storage/rAF harness for lifecycle tests |
| `packages/charts/tests/unit/public-api.test.ts` | Runtime value-export snapshot and error type |
| `packages/charts/tests/unit/lifecycle.test.ts` | `whenReady`, in-flight drop, fatal-load rejection, canvas/ARIA/listener cleanup, double destroy |
| `packages/charts/tests/integration/host-contract.test.ts` | State before/after ready, `on`/unsubscribe, capabilities/catalogs, editor sub-API, no events after destroy, persistence opt-in |

No `apps/web` file was modified. No commit was created.

---

## 3. Review fixes F1–F12

| Fix | Status | Where |
| --- | --- | --- |
| F1 — E10 identity label | Landed | `T00-contract.md` §2.1a: git blob SHA-1 at `0392189`; `git hash-object` reproduction in §2.4 |
| F2 — unnameable-type inventory | Landed in contract; code completion in T00.2 | §4.2 table: 30 direct + 4 reachable; v0 exports retained names, privatizes the rest |
| F3 — static behavior labels | Landed | §3.2 heading and §3.6/§3.5 wording now say static/not executed or inferred |
| F4 — host-chrome snapshot + capabilities | Landed | `getState()`/`ChartCapabilities` implemented and typed; §5.2 contract shapes |
| F5 — narrow v0 method surface | Landed | §5.2 now 102 frozen top-level methods + six `editor` primitives; five pane methods and old edit primitives are provisional |
| F6 — live limitation scope | Landed | §2.3/§7/§8: T00-session limitation; T12 owns live/standalone verification |
| F7 — `ChartFeed` completeness | Landed | §3.3 and §4.3 mention `timeframeConfig` and `timeframeConfigForSymbol` |
| F8 — `chartsCount` / `remove()` citation | Landed | §3.1 notes Trading Platform-only scope and `IChartingLibraryWidget` for `remove()` |
| F9 — `onX` count | Landed | §4.3 says 20 event callbacks + `onTextRequest` = 21 `on*` keys |
| F10 — `StudyPriceLabel` | Landed | Kept `getStudyPriceLabels` as the public producer; removed it from the removal list |
| F11 — docs canvas contradiction | Landed | §4.4.3 explicitly says docs claim canvases are released |
| F12 — clean-room note | Landed | §3.5 marks the snippet illustrative API shape, not copied code/assets |

**Not yet landed (T00.2, by design):** the full export collapse, privatization of
the 46 public properties, and demo migration off `../../src` imports.

---

## 4. Behavior added

### 4.1 Readiness

- `whenReady(): Promise<void>` resolves after the first usable frame.
- Rejects with `AtlasChartError` on fatal initial load or `destroy()`.
- `getState().readyState` is `idle | loading | ready | error | destroyed`.
- The promise is internally observed so a host that never awaits it does not get
  an unhandled rejection on destroy; explicit consumers still receive the reject.

### 4.2 Events

- `on(event, handler): Unsubscribe` is typed by `AtlasChartEventMap`.
- Disposers are idempotent.
- Constructor `on<Event>` callbacks remain as compatibility and receive the same
  normalized payloads.
- A throwing handler is isolated; it cannot block other handlers or the chart.
- `emit()` is a no-op after `destroy()`; the listener set is cleared.

### 4.3 Host snapshot

`getState()` returns a fresh plain object with:

`version`, `ready`, `readyState`, `loading`, `symbol`, `timeframe`, `chartType`,
`theme`, `viewport`, `panes` (layout + scale controls + maximized pane), `legend`,
`status`, `capabilities`, `persistence`.

`legend` is `null` before the first data/legend update and populated by the first
frame. `panes.layout` and the catalogs are copies; mutating them does not mutate
chart state.

### 4.4 Capabilities and catalogs

- `getCapabilities()` returns chart types, study IDs, drawing-tool IDs,
  timeframes, and booleans for panes/compare/replay/alerts/custom studies.
- `getStudyCatalog()` returns 41 metadata entries with inputs/plots/fills/pane/
  scale/warmup/requires; no `calculate`.
- `getDrawingTools()` returns 14 tools plus capabilities and settings tabs.
- `getChartTypes()` returns 20 entries.
- `getShortcuts()` returns the shortcut registry with copied key arrays.
- `version()` returns `ATLAS_CHART_API_VERSION` (`0.1.0`).

### 4.5 Editor sub-API

`chart.editor` wraps the existing coalesced edit session:

`begin(id)`, `preview(patch)`, `commit()`, `cancel()`, `bounds()`, `pointAt(id)`.

Top-level edit methods remain for compatibility and are documented as
provisional in the v0 contract.

### 4.6 Destroy

`destroy()` now:

- returns immediately if already destroyed;
- flushes the active edit and persistence once;
- increments the load token so an in-flight load is ignored;
- rejects pending readiness with `code: "destroy"`;
- clears event listeners and alert subscriptions;
- cancels rAF and resize frames, disconnects `ResizeObserver`;
- removes pointer/wheel/keyboard/window listeners;
- removes the four owned canvases and the a11y live region;
- restores the host’s previous `role`, `aria-label`, and `tabindex`;
- stops storage writes and emits no further events.

### 4.7 Persistence

- New preferred option: `persistence: false | { storage?: Storage; key: string }`.
- Default is `false`: no reads, no writes, no `window.localStorage` access.
- `storageKey` remains as a deprecated alias that enables persistence when
  supplied.
- The demo passes explicit `meridian:drawings:v1` keys per cell, preserving the
  previous localStorage behavior.

---

## 5. Verification

Exact commands and results:

| Command | Result |
| --- | --- |
| `pnpm --filter @terminal/charts typecheck` | Pass, exit 0 |
| `pnpm --filter @terminal/charts test` | Pass: **44 files, 321 tests** |
| `pnpm --filter @terminal/charts demo:check` | Pass: build + browser verify + size |
| `pnpm --filter @terminal/charts demo:size` (inside `demo:check`) | **566.3 KiB** / 576 KiB budget |

Targeted new tests:

| Test file | Result |
| --- | --- |
| `tests/unit/public-api.test.ts` | 3 passed |
| `tests/unit/lifecycle.test.ts` | 3 passed |
| `tests/integration/host-contract.test.ts` | 7 passed |

`demo:check` reported `errors: []` in the browser verification output and the
multichart/workspace checks still pass. The bundle remains under budget with
~9.7 KiB headroom.

No live reference platform observation was required for T00.1; this slice is source/
contract implementation. T12 owns live/standalone verification.

---

## 6. Remaining work and Gate B

T00.1 is ready for Gate B. The following are deliberately **T00.2**:

1. Collapse `src/index.ts` to the allowlist and remove `./core` / `./render`
   package exports.
2. Privatize the 46 public facade properties and migrate remaining demo UI
   imports off `../../src`.
3. Replace `PaneLayoutPayload.layout: ChartLayout` with the public pane geometry
   contract; export or privatize the remaining direct type references listed in
   F2.
4. Land the full C1 export snapshot and C2 type-name fixture against the frozen
   allowlist.
5. Add the import-boundary lint (C3) and docs/API sync (C11).

Deferred by ownership: `ChartFeed` v1 ranges/subscriptions (T01), pane/scale
geometry refinements (T02/T03), and `@terminal/chart-ui` (T09).

Gate B should re-run:

```bash
pnpm --filter @terminal/charts typecheck
pnpm --filter @terminal/charts test
pnpm --filter @terminal/charts demo:check
```

and inspect C4/C5/C7/C8 behavior in the new tests.
