# T00 — Gate B independent verification (T00.1)

**Verdict:** PASS
**Track:** T00 — Contract, API, Program
**Slice:** T00.1 — host lifecycle, typed events, host snapshot/catalogs, editor sub-API, destroy, opt-in persistence
**Baseline:** `0392189`
**Artifact reviewed:** uncommitted working tree at `0392189`
**Artifact under test:** `packages/charts` (`src/chart.ts`, `src/browser.ts`, `src/render/renderer.ts`, demo persistence wiring, docs, tests)
**Reviewer:** independent Gate B verifier, fresh context
**Date:** 2026-10-24
**Review mode:** read-only. No source, test, config, `apps/web`, or implementation-document edits. The only durable repository write is this review. Temporary probes live under git-ignored `.parity-evidence/gate-b/`.

---

## 1. Verdict summary

T00.1 passes Gate B against the written T00.1 scope:

1. **The claimed command results reproduce exactly.** `typecheck` exits 0;
   `test` is 44 files / 321 tests; `demo:check` builds 566.3 KiB, runs the
   browser verification with `errors: []`, and stays under the 576 KiB budget.
2. **The lifecycle/API behavior is real, not test scaffolding.** Independent
   probes (46 assertions outside the repository test suite) confirm ready
   ordering, destroy idempotence, in-flight drop, no unhandled rejection,
   typed error payloads, event isolation, state/catalog copies, observer and
   a11y cleanup, storage opt-in, and the `storageKey` alias.
3. **The diff is T00.1-scoped.** No `apps/web` change, no export/package
   collapse, no property privatization. Those remain T00.2.
4. **The tests are genuine regression guards.** Every new test would fail on
   the pre-T00.1 code (missing `whenReady`/`getState`/`on`/catalogs, canvases
   and host attributes left behind, implicit localStorage, no in-flight drop).

No blocker or high-severity defect was found. Six non-blocking findings are
recorded in §7; the most important is an **API-semantics ambiguity** in
`editor.bounds()` that should be resolved before the v0 API freeze in T00.2.

---

## 2. Commands and results

Run from `/Users/farmaan/Public/Code/terminal-charts` on 2026-10-24. Full log:
`.parity-evidence/gate-b-commands.log`.

| Command | Result |
| --- | --- |
| `pnpm --filter @terminal/charts typecheck` | **Pass**, exit 0, no diagnostics |
| `pnpm --filter @terminal/charts test` | **Pass**, exit 0, **44 files / 321 tests** |
| `pnpm --filter @terminal/charts demo:check` | **Pass**, exit 0: build + browser verify + size |
| `demo:build` (inside `demo:check`) | `built dist/atlas-chart.html — 566.3 KiB` |
| `demo:verify` (inside `demo:check`) | Browser checks pass; every emitted state block reports `"errors": []`; workspace/multichart persistence and chrome checks pass |
| `demo:size` (inside `demo:check`) | `demo bundle: 566.3 KiB (budget 576 KiB)` — **9.7 KiB headroom** |

Claim reconciliation with `docs/parity/T00-implementation.md` §5:

| Claim | Observed | Match |
| --- | --- | --- |
| typecheck pass | exit 0 | ✓ |
| 44 files / 321 tests | 44 / 321 | ✓ |
| `demo:check` pass | exit 0 | ✓ |
| bundle 566.3 KiB / 576 KiB | 566.3 / 576 | ✓ |
| ~9.7 KiB headroom | 9.7 | ✓ |
| `errors: []` | multiple state blocks, all empty | ✓ |
| new tests 3 / 3 / 7 | `lifecycle` 3, `public-api` 3, `host-contract` 7 | ✓ |

Targeted test confirmation (from the full test run):

```text
✓ tests/unit/lifecycle.test.ts (3 tests)
✓ tests/unit/public-api.test.ts (3 tests)
✓ tests/integration/host-contract.test.ts (7 tests)
```

### 2.1 Independent probes (outside the repository suite)

The repository tests use a fake DOM, so Gate B re-checked the claims with a
separate esbuild/Node harness under `.parity-evidence/gate-b/`. It imports the
real `src/chart.ts` and the repository fake DOM; it is not added to
`vitest.config.ts` and is not committed.

| Probe | Result |
| --- | --- |
| `.parity-evidence/gate-b/harness-output.json` | **46 checks, 0 failures** |
| Editor bounds target probe | Two drawings, second selected; `editor.begin(first)` and `editor.begin(second)` returned identical bounds (the selected drawing's) |
| `editor.bounds()` with no session | Non-null selected-drawing bounds |
| `{ storage }` compatibility probe | `persistence: { enabled: false, key: null }`; no writes |
| Post-destroy state probe | `readyState: destroyed`, `loading: true`, `status.loading: true` |
| Destroy-event probe | One `drawings` event during `destroy()`; no events after it returns |

Reproduction:

```bash
cd /Users/farmaan/Public/Code/terminal-charts
./packages/charts/node_modules/.bin/esbuild \
  .parity-evidence/gate-b/harness.ts --bundle --platform=node --format=esm \
  --outfile=.parity-evidence/gate-b/harness.mjs
node .parity-evidence/gate-b/harness.mjs
# plus the small probes in .parity-evidence/gate-b/*.ts
```

---

## 3. Diff review

`git diff --stat` at review time:

```text
 .gitignore                             |   1 +
 packages/charts/demo/ui/ui.js          |   2 +-
 packages/charts/demo/ui/workspace.js   |   2 +-
 packages/charts/docs/11-public-api.md  |  32 ++-
 packages/charts/src/browser.ts         |  40 ++-
 packages/charts/src/chart.ts           | 478 +++++++++++++++++++++++--
 packages/charts/src/render/renderer.ts |   7 +
```

Untracked (not part of the committed T00.1 diff yet):

```text
 packages/charts/docs/19-reference-platform-parity-execution.md
 packages/charts/docs/parity/                 (T00 contract + analysis + sibling dossiers)
 packages/charts/scripts/parity/capture-reference.mjs
 packages/charts/tests/helpers/
 packages/charts/tests/integration/host-contract.test.ts
 packages/charts/tests/unit/lifecycle.test.ts
 packages/charts/tests/unit/public-api.test.ts
```

### 3.1 Reviewed hunks

| File | Review |
| --- | --- |
| `src/chart.ts` | T00.1-scoped: readiness promise/state, typed error, typed event map and `on()`, `getState`/`getCapabilities`, metadata catalogs, `getBars`/`getDrawings`/`getStudies`, `editor`, opt-in persistence, complete destroy, typed initial-load errors, handler isolation. No unrelated chart behavior beyond the lifecycle seams. |
| `src/render/renderer.ts` | Only `LayerStack.destroy()`; removes the four owned canvases. Correct place for DOM ownership. |
| `src/browser.ts` | Adds `ATLAS_CHART_API_VERSION`, `AtlasChartError`, and the type names required by the new signatures. No value export was removed. |
| `demo/ui/ui.js` | Replaces the cell `storageKey` with `persistence: { key }`; keys unchanged (`meridian:drawings:v1`, per-cell suffix). |
| `demo/ui/workspace.js` | Defaults each cell to `persistence: { key: storageKeyFor(cell.id) }`; preserves explicit `persistence: false`. |
| `docs/11-public-api.md` | Adds lifecycle/`on`/snapshot/catalog/persistence/destroy rows and the missing `alerts`/`timeframeConfig` event names. |
| `docs/parity/T00-contract.md` | F1–F12 corrections; no implementation claim is made there that the code does not meet except the stale plan in §5.5 (low, §7). |
| `.gitignore` | Adds `.parity-evidence/`; correct for clean-room evidence. Omitted from the implementation record's file table. |
| Tests/helper | New, isolated, `tests/**` only; no production import changes. |

### 3.2 Breadth and behavior notes

- No `apps/web` file changed. No `package.json`, `src/index.ts`, root export,
  or core/render package export changed. T00.2 remains untouched.
- Two behavior changes are intentional but not called out in the
  implementation record:
  1. `loadData()` now clears loading **before** emitting `symbol`/`chartType`
     and paints the first frame synchronously (needed so `whenReady()` settles
     after a real paint). Baseline scheduling deferred that paint to rAF.
  2. Constructor `onError` now receives an `AtlasChartError` instead of the raw
     thrown value, because `emit("error", …)` normalizes it.
  Both are consistent with the typed-error/lifecycle goal; demo verification
  shows no regression.
- No dead code or copied assets were found. `docs/parity/` contains Markdown
  only; the only executable parity script is a local reference platform capture tool
  that writes to `.parity-evidence/`.

---

## 4. Behavior checklist with evidence

Legend: **PASS** = observed behavior matches the T00.1 claim; **CAVEAT** =
behavior is correct for the written contract but has an under-specified edge.

### 4.1 Lifecycle (`whenReady`, `readyState`, destroy)

| Item | Evidence | Result |
| --- | --- | --- |
| Resolves after the first usable frame | `_loadData` paints via `_frame()` and `_frame` calls `_settleReady` after `_updateLegend`/status (`src/chart.ts:1838–1850`, `2080–2105`). Probe observed `layout` set, `legend` populated, `frameMs` recorded at resolution. | **PASS** |
| Resolves exactly once | `_readySettled` guard in `_settleReady`/`_failReady` (`src/chart.ts:1747–1761`). Probe: one settlement after a second frame and a second `await`. | **PASS** |
| Rejects with `AtlasChartError` on fatal initial load | `_loadData` catch → `toAtlasChartError(..., "feed")` → `_failReady` (`src/chart.ts:1851–1858`). Repo test `lifecycle.test.ts:91–111`; probe asserts `instanceof AtlasChartError`, `code: "feed"`, message preserved. | **PASS** |
| Rejects with `AtlasChartError` on destroy | `destroy()` rejects pending readiness with `code: "destroy"` (`src/chart.ts:4374–4378`). Repo test `lifecycle.test.ts:64–89`; probe confirms late explicit await. | **PASS** |
| Never-awaited host gets no unhandled rejection | `_readyPromise.catch(() => {})` installed before load (`src/chart.ts:736–741`). Probe: destroy with never-awaited pending promise, two ticks, `unhandledRejection` list empty; later explicit `await` still rejects with `destroy`. | **PASS** |
| `readyState` machine | `idle` initialized; constructor moves to `loading`; `_settleReady` → `ready`; `_failReady` → `error`; `destroy` → `destroyed`. Repo tests cover loading/ready/error/destroyed. | **PASS** (idle is not observable after construction; doc nit) |
| Destroy during an in-flight load drops the result | `loadToken += 1` plus `destroyed` check after `await` (`src/chart.ts:1806–1817`). Repo test `lifecycle.test.ts:64–89`; probe: bars stay 0, canvases stay 0. | **PASS** |

### 4.2 Events

| Item | Evidence | Result |
| --- | --- | --- |
| `on(event, cb)` returns `Unsubscribe` | Typed generic + `Set` map (`src/chart.ts:4051–4080`). | **PASS** |
| Disposer is idempotent | Closure deletes from the set; missing map is a no-op. Repo test calls `offA()` twice (`host-contract.test.ts:99–102`); probe confirms one delivery only. | **PASS** |
| Multiple handlers | Repo test two handlers on `tool`; both receive; removing one keeps the other (`host-contract.test.ts:88–109`). | **PASS** |
| Handler isolation | `emit` wraps constructor callback and every listener in `try/catch` → `_reportListenerError` (`src/chart.ts:1717–1745`). Probe: throwing constructor `onTool` does not block an `on("tool")` listener; chart continues. | **PASS** |
| Typed payloads | `AtlasChartEventMap` has all 20 `AtlasChartEventName` keys; `error` is typed `AtlasChartError` and normalized in `emit`. Probe checks constructor and `on()` both receive `AtlasChartError` with code/message. | **PASS** |
| Constructor `onX` callbacks still work | `emit` calls the option handler first, then `on()` listeners. Probe: constructor callback count 1. | **PASS** |
| No events after destroy | `emit` returns immediately when `destroyed`; `_listeners.clear()`. Repo test (`host-contract.test.ts:167–182`) and probe (including direct `emit`) deliver zero after `destroy()` returns. | **PASS** (one final `drawings` event is emitted *during* destroy; see §7) |

### 4.3 `getState()`

| Item | Evidence | Result |
| --- | --- | --- |
| Synchronous before/after ready | Repo test deferred feed: `loading`/`legend: null` before, `ready`/`legend`/`status.bars` after (`host-contract.test.ts:41–86`). Probe re-checks. | **PASS** |
| `legend` null before first frame | `_legendPayload` starts `null`; set only in `_updateLegend` (`src/chart.ts:2162–2207`). Repo test line 57. | **PASS** |
| `readyState` transitions | loading/ready/error/destroyed observed; `idle` is a declared state but not observable to a host because construction is synchronous. | **PASS** (doc nuance) |
| Layout/catalog copies | `getPaneLayout` copies panes, `studyIds`, scales; `getState` calls it fresh; capabilities arrays are rebuilt; legend is cloned (`src/chart.ts:3269–3278`, `4082–4112`, `513–522`). Probe mutates pane id/studyIds/capabilities/legend bar/study plot values and re-reads: no internal mutation. | **PASS** |
| Capabilities accurate | 20 chart types, 41 studies, 14 drawing tools, feed timeframes, `alerts: provider !== null`, `customStudies: false` (`src/chart.ts:4115–4127`). Repo test + probe. | **PASS** |
| Persistence snapshot | `{ enabled: _storage !== null, key: ... }`; default `{false, null}`, explicit key `{true, "chart:test"}`. Repo test lines 59, 192, 204. | **PASS** |

### 4.4 Catalogs

| Item | Evidence | Result |
| --- | --- | --- |
| 41 study entries, metadata only | `studyRegistry.list().map(...)` builds explicit fields; no `calculate`/renderer (`src/chart.ts:4130–4155`). Probe checks all 41 entries; repo test checks `sma` (`host-contract.test.ts:125–131`). | **PASS** |
| 14 drawing tools + capabilities/settings tabs | `DRAWING_TOOLS.map` + `drawingCapabilities`/`drawingSettingsTabs` (`src/chart.ts:4153–4159`). Repo count and one tool; probe count. | **PASS** |
| 20 chart types | `CHART_TYPE_OPTIONS.map(option => ({...option}))` (`src/chart.ts:4161–4163`). Repo count 20; probe count. | **PASS** |
| Shortcut key arrays copied | `SHORTCUTS.map(s => ({...s, keys: [...s.keys]}))` (`src/chart.ts:4165–4167`). Probe mutates a returned key array; source unchanged. | **PASS** |

### 4.5 Editor sub-API

| Item | Evidence | Result |
| --- | --- | --- |
| `begin/preview/commit/cancel` match the coalesced session | Wrapper calls `beginDrawingEdit`/`previewDrawing`/`commitDrawingEdit`/`cancelDrawingEdit` (`src/chart.ts:745–764`); `commit` is one `history.run`. Repo test verifies preview commit and cancel restore (`host-contract.test.ts:145–165`); probe confirms top-level commit does not add a second history entry. | **PASS** |
| `pointAt(id)` | Delegates to `drawingScreenPoint`; repo test non-null. | **PASS** |
| `bounds()` | Delegates to `getSelectionBounds()`, i.e. **selected drawing** bounds, not the `begin(id)` target. With two drawings, `begin(first)` returned the selected second drawing's bounds; with no session, `bounds()` still returned selection bounds. | **CAVEAT** — matches existing `getSelectionBounds` as written, but under-specified for the editor (§7 N1) |
| Old top-level edit methods remain | Present and documented in `docs/11-public-api.md:115–119`; no duplicate history from the wrapper. Mixing top-level `commitDrawingEdit()` with a live `editor` closure can leave the wrapper's local id stale; the wrapper then reports `false`/no-ops rather than duplicating history. | **PASS** (compatibility caveat, §7 N1) |

### 4.6 Destroy

| Item | Evidence | Result |
| --- | --- | --- |
| Idempotent | `if (this.destroyed) return` (`src/chart.ts:4364–4365`); repo test calls twice. | **PASS** |
| Removes four canvases | `LayerStack.destroy()` iterates all four layers (`src/render/renderer.ts:439–445`); `destroy()` calls it (`src/chart.ts:4400`). Repo test `canvasesIn(host) === 0`; probe host children 0. | **PASS** |
| Removes a11y live region | `_a11y?.remove()` (`src/chart.ts:4401–4402`). Probe asserted host child count 0. | **PASS** |
| Restores `role`/`aria-label`/`tabindex` | Captured before `_installAccessibility` (`src/chart.ts:731–733`); restored at `4404–4409`. Repo test role/aria; probe tabindex path by inspection. | **PASS** |
| Disconnects `ResizeObserver` | `resizeObserver?.disconnect(); resizeObserver = null` (`src/chart.ts:4386–4387`). Probe with a tracking observer: `disconnected === true`. | **PASS** |
| Cancels rAF/resize frame and timers | `cancelAnimationFrame(this.raf)` / `_resizeFrame`, `clearTimeout(_persistTimer)` (`src/chart.ts:4368`, `4382–4385`). Code review; the constructor's detached snapshot `requestAnimationFrame` is not stored, but it only calls guarded `invalidate` (§9). | **PASS** |
| Removes all listeners | All 8 overlay-canvas listeners, host `keydown`, window `blur`/`beforeunload` removed (`src/chart.ts:4388–4399`); matches `_bind` (`1762–1774`). Repo test host/window counts 0; probe. | **PASS** |
| Clears alerts | `_alertUnsubs` invoked and emptied (`src/chart.ts:4380–4381`); no alert provider in repo tests, so code review only. | **PASS** (test gap) |
| Stops storage writes | `_storage = null` (`4403`), `_persistDrawings` early-returns on `destroyed`, `_persistStateNow` early-returns on null/destroyed. Probe with explicit storage: zero writes after destroy across `setTheme`, double destroy, and a 260 ms timer flush. | **PASS** |
| No events after destroy | `_listeners.clear()` + `emit` guard. Repo test; probe. | **PASS** |
| Drops in-flight load | See §4.1. | **PASS** |

### 4.7 Persistence

| Item | Evidence | Result |
| --- | --- | --- |
| Default `false` means no localStorage reads/writes | `persistence` defaults `false`; `_storage` stays `null`; `_loadStored*` and `_persist*` use optional/null guards (`src/chart.ts:716–730`, `840–900`). Probe replaced `window.localStorage` with a throwing getter: construction/ready/destroy never touched it (0 accesses); storage length 0. | **PASS** |
| `{ storage, key }` reads/writes only that key family | `_loadStoredDrawings`/`_loadStoredState` use `this.storageKey`/`:state`; probe preloaded an unrelated key and observed it unchanged while `owned:key`/`owned:key:state` were written. | **PASS** |
| `storageKey` deprecated alias enables persistence | Constructor maps `storageKey` to `{ key, storage }` when `persistence` is undefined (`716–721`). Probe: state `{enabled:true,key:"legacy:key"}`; reads preloaded data and writes drawings + state. | **PASS** |
| Demo explicit keys preserved | `ui.js` uses `persistence: {key: cell.id === "cell-1" ? "meridian:drawings:v1" : ...}`; `workspace.js` defaults per cell. Demo verification's workspace persistence checks pass. | **PASS** |
| `{ storage }` without `storageKey`/`persistence` | Baseline used the custom storage with default key `atlas.drawings.v1`; T00.1 maps this case to `persistence: false`. Probe: no reads/writes, `{enabled:false,key:null}`. | **CAVEAT** — deprecated option silently loses behavior (§7 N2) |

---

## 5. Test-quality assessment

### 5.1 `tests/helpers/fake-dom.ts`

- **Adequate for lifecycle, not for rendering.** It implements only the DOM
  surface the chart touches: elements/attributes/children, a canvas
  `getContext` proxy, `ResizeObserver`, rAF queue, storage, window listeners,
  `matchMedia`. The 2D context is a no-op proxy (`createContext` returns
  `() => {}` for unknown methods), so these tests cannot prove pixels, DPR, or
  visual output. That is acceptable for T00.1 (C4/C5 lifecycle); it is not
  browser evidence.
- **Useful observability:** `canvasesIn`, `listenerCountIn`,
  `flushAnimationFrames`, `FakeStorage`, and a fixed 800×600 host rect make the
  teardown assertions concrete.
- **Limitations:** `FakeResizeObserver` is not exposed after installation, so
  the repo tests cannot assert `disconnect()`; the rAF queue is module-local,
  so tests cannot assert cancellation; the a11y node is not queried. The
  independent probe closes the observer/a11y gap by wrapping the global
  constructor.

### 5.2 New tests

| File | Assessment |
| --- | --- |
| `tests/unit/lifecycle.test.ts` | Tests the important lifecycle claims: ready + four canvases + listener counts before destroy; canvas/ARIA/listener cleanup and double destroy; in-flight drop and pending rejection; fatal feed rejection and error state. It would fail on baseline: no `whenReady`, canvases remain, host attrs remain, pending bars apply, no typed error. **Gaps:** no a11y-node assertion, no observer-disconnect assertion, no rAF cancellation assertion, no alert-subscription assertion, no unhandled-rejection assertion. |
| `tests/integration/host-contract.test.ts` | Covers synchronous before/after state, legend null/populated, bar copy, `on`/unsubscribe isolation between two handlers, capability/catalog counts, one metadata-only study, drawing-tool flags, editor begin/preview/bounds/pointAt/commit/cancel, no post-destroy events, explicit-key persistence, default storage empty. It would fail on baseline (no `getState`/`on`/catalogs/editor; default localStorage writes). **Gaps:** editor test uses only the already-selected drawing, so it misses N1; default-persistence test checks `localStorage.length` rather than proving zero reads; no `storageKey` alias test; no throwing-handler test; no multi-drawing bounds test; no "only one key family" assertion. |
| `tests/unit/public-api.test.ts` | Exact sorted runtime-value snapshot of `src/browser.ts`. This **does** fail on a removed/renamed value export (and on an accidental addition). It is runtime-only; type exports and the d.ts allowlist remain C1/C2 for T00.2. |

### 5.3 Would the tests fail on pre-T00.1 behavior?

Yes, by construction and by baseline source inspection:

- `whenReady`, `on`, `getState`, `getCapabilities`, catalogs, `editor`,
  `AtlasChartError`, and `ATLAS_CHART_API_VERSION` do not exist at `0392189`;
  the lifecycle/host-contract/public-api tests fail to compile or fail
  immediately.
- Baseline `destroy()` left the four canvases, `role="application"`,
  the a11y region, and host attributes; `lifecycle.test.ts:50–58` asserts their
  removal, so it fails.
- Baseline `destroy()` did not increment `loadToken`; the in-flight test
  (`lifecycle.test.ts:64–89`) would apply the late bars and fail
  `status.bars === 0`.
- Baseline persistence defaulted to `window.localStorage` and
  `atlas.drawings.v1`; `host-contract.test.ts:199–208` would see writes and
  fail.
- Baseline had no typed event bus; `on`/isolation tests fail.

No test was found that only asserts a mock call without checking chart state.
The closest weakness is the editor-bounds test, which asserts a real value but
only for the selected drawing.

### 5.4 Coverage vs C4/C5/C7/C8

The new tests cover the T00.1 behavior, but they are **fake-DOM integration**
tests, not the browser harness named in contract C4/C5. C7's throwing-handler
case and C8's full persistence matrix (two keys, malformed import atomicity,
round-trip) are not in the repo suite. That is correctly out of T00.1 scope per
the implementation record, but it means Gate B's lifecycle evidence is
code + fake DOM + independent probes, not a real browser. T12 still owns the
browser matrix.

---

## 6. Regressions and accidental changes

| Area | Finding | Severity |
| --- | --- | --- |
| Existing suite | All 321 tests pass; no existing test changed except new files. | None |
| Demo | `demo:check` passes; all browser state blocks report `errors: []`; workspace persistence/chrome/resize checks pass; bundle 566.3 KiB. | None |
| `apps/web` | No file changed. | None |
| Package entry/exports | `package.json`, `src/index.ts`, `./core`, `./render` untouched; export collapse deferred. | None |
| Persistence compatibility | `{ storage }` alone now disables persistence (baseline used custom storage with `atlas.drawings.v1`). No in-repo consumer; deprecated option. | Medium |
| Event ordering / paint timing | `loadData` emits `loading:false` before `symbol`/`chartType` and paints synchronously; baseline deferred paint to rAF. Demo passes; external hosts could observe timing changes. | Low |
| Error payloads | Constructor `onError` now receives `AtlasChartError` instead of the raw error. Consistent with typed contract; docs do not explicitly call out the payload change. | Low |
| Destroy event | `destroy()` flushes drawings/state and therefore emits one final `drawings` event before `destroyed` is set. No event after return. | Low |
| Post-destroy snapshot | Destroy during a pending initial load leaves `loading: true` and `status.loading: true` beside `readyState: "destroyed"`. | Low |
| Docs | `docs/11-public-api.md` documents top-level edit methods generically, while the contract calls them provisional; contract §5.5 still uses the old T00.1–T00.5 split. | Low |
| Commit hygiene | `docs/parity/` includes T01/T03/T07/T08 dossiers and the capture script. A blanket `git add -A` would mix tracks into the T00.1 commit. | Process |

No unrelated source change, dead code, copied asset, or clean-room violation was
found.

---

## 7. Required fixes

**Blocking: none.** The T00.1 acceptance items are met. The following should be
resolved before the v0 API is frozen in T00.2; N1 and N2 are the important ones.

### N1 — Clarify or correct `editor.bounds()` (medium; API freeze blocker if active-edit semantics are intended)

**File/line:** `packages/charts/src/chart.ts:763` (`bounds: () => this.getSelectionBounds()`),
with `begin` at `745–750`.

**Repro:** `.parity-evidence/gate-b/editor-bounds.ts` / `editor-bounds2.ts`.

**Expected:** For a drawing editor, `editor.begin(id)` should either (a) make
`editor.bounds()` return the active edit target's bounds and return `null` when
there is no session, or (b) be explicitly documented as **selection** bounds
with a required prior selection.

**Actual:** With two drawings and the second selected, `editor.begin(first)`
and `editor.begin(second)` both return the selected second drawing's bounds;
`editor.bounds()` returns non-null with no session. The repo test only edits
the already-selected drawing (`tests/integration/host-contract.test.ts:149–155`),
so it does not catch this.

**Required:** Pick and document one semantic. If active-edit:
derive the id from `_drawingEdit` (or select on `begin`) and add a
two-drawing/non-selected regression test. If selection: rename or document the
dependency and add the same test to lock it.

### N2 — Preserve or explicitly deprecate `{ storage }` (medium; compatibility)

**File/line:** `packages/charts/src/chart.ts:716–721`.

**Repro:** `.parity-evidence/gate-b/storage-option.ts`.

**Expected (baseline):** `new AtlasChart(host, { storage })` used `storage` with
the default key `atlas.drawings.v1` and wrote drawings/state.

**Actual:** `persistence: { enabled: false, key: null }`; no reads or writes.
`storage` is marked `@deprecated`, but no runtime warning or doc migration note
exists (docs cover only `storageKey`).

**Required:** Either treat `storage !== undefined` as
`{ key: storageKey ?? "atlas.drawings.v1", storage }`, or emit a one-time
deprecation warning and document the removal/migration. Add a test.

### N3 — Reset `loading` on destroy (low; state consistency)

**File/line:** `packages/charts/src/chart.ts:4372–4385`.

**Repro:** `.parity-evidence/gate-b/post-destroy-state.ts`.

**Expected:** A destroyed chart reports `loading: false` and
`status.loading: false` (no load can be in flight).

**Actual:** Destroy during a pending initial load leaves both `true` beside
`readyState: "destroyed"`.

**Required:** Set `this._loading = false` in `destroy()` (without emitting after
teardown) and assert it in the in-flight lifecycle test.

### N4 — Close the test gaps that let N1/N3 pass (medium; test quality)

Add repo tests for:

- non-selected edit target + `bounds()` / no-session bounds;
- `storageKey` alias (reads/writes) and `{ storage }` compatibility;
- a throwing handler alongside a second handler;
- `ResizeObserver.disconnect()`, rAF cancellation, a11y-node removal, and
  alert-unsubscribe cleanup (or expose the fake observer/frame queue);
- default persistence with a spy/getter proving **zero reads**, not only empty
  storage;
- post-destroy `loading === false`.

The independent harness covers these today, but the durable suite should not
depend on it.

### N5 — Small documentation sync (low)

- `docs/11-public-api.md:115–119` still presents top-level
  `beginDrawingEdit`/`previewDrawing`/`commitDrawingEdit`/`cancelDrawingEdit`/
  `getSelectionBounds` as ordinary API; the contract calls them provisional.
  Mark them provisional/deprecated in favor of `editor`.
- `docs/parity/T00-contract.md:1022–1029` still uses the pre-T00.1 plan
  (T00.1 = freeze allowlist, T00.2 = add getters, T00.5 = lifecycle hardening).
  The implementation record is authoritative; either update the plan numbering
  or mark it historical.
- `docs/parity/T00-implementation.md:36–48` omits the `.gitignore` change from
  the file table.

### N6 — Decide the handler-error channel (low; contract consistency)

`docs/parity/T00-contract.md:973–975` says a throwing handler's error is
"reported through the error channel and telemetry." The implementation only
logs to `console.error` and telemetry (`_reportListenerError`), not
`emit("error")`. Either emit a typed error (carefully avoiding recursion) or
amend the contract to say console/telemetry only.

---

## 8. Deferred T00.2 items correctly scoped

The implementation record's T00.2 list is correct and is **not** falsely claimed
as complete:

| Deferred item | Status |
| --- | --- |
| Collapse `src/index.ts` to the allowlist; remove `./core`/`./render` | Not done; `package.json` and `src/index.ts` unchanged. Correct. |
| Privatize the 46 public facade properties; migrate demo off `../../src` | Not done; `src/chart.ts` still exposes `store`, `priceScale`, `layers`, etc.; demo still imports `../../src/chart.js`. Correct. |
| Replace `PaneLayoutPayload.layout: ChartLayout` with public pane geometry | Not done; `ChartLayout` remains a public signature type. Correct. |
| Full C1 d.ts export snapshot and C2 type-name fixture | Not done; `public-api.test.ts` is runtime-value only; typecheck proves nameability of the new signatures but not the frozen allowlist. Correct. |
| C3 import-boundary lint and C11 docs/API sync | Not done. Correct. |
| C12 host fixture | Not done. Correct. |

F2 is explicitly marked "Landed in contract; code completion in T00.2" in the
implementation record, and the contract's §4.2 table still lists the
unnameable types that T00.2 must privatize/export. F5 is landed as a contract
narrowing plus the editor sub-API; the old top-level edit methods remain
compatibility/provisional, as stated. No false "complete" claim was found.

One documentation inconsistency remains: contract §5.5's numbering is stale
(N5). It does not change the T00.2 scope in the implementation record.

---

## 9. Residual risks

| Risk | Why it matters | Mitigation / owner |
| --- | --- | --- |
| Fake DOM, not a browser | Lifecycle/a11y/canvas cleanup evidence is not browser evidence; C4/C5's harness is still absent. | T12 browser matrix; T00.2 C4/C5. |
| `editor.bounds()` semantics under-specified | Custom tool UIs may position a toolbar using the wrong drawing; mixing top-level commit with the wrapper can leave the closure id stale. | N1/N4; resolve before API freeze. |
| `{ storage }` deprecation is silent | Tests/non-browser hosts can lose persistence with no warning. | N2. |
| Destroy during initial load leaves `loading: true` | A host that reads `getState()` after teardown can show a spinner. | N3. |
| Initial error is terminal | After a fatal initial `readyState: "error"`, a later successful load does not move to `ready` (`_readySettled` stays true). | Document error as terminal or add retry/reset semantics in T00.2/T01. |
| Snapshot-feed readiness timing | Constructor snapshot readiness settles in `resize()` before `_buildCompareOverlays()` and the final `invalidate`; compare overlays may not be in the frame observed at `whenReady()`. | Low; add a readiness test with `compare` if the contract intends compare to be part of first paint. |
| Detached constructor rAF | The snapshot branch schedules `requestAnimationFrame(() => invalidate)` without storing the id; destroy cannot cancel it. The callback is guarded by `destroyed`, so it is a no-op, but it is one post-destroy task. | Store/cancel the id or accept as harmless. |
| Event payload mutability | `_legendPayload` is the same object passed to `on("legend")` handlers; a handler can mutate it and change a later `getState().legend` snapshot. | Clone before storing/emitting or freeze payloads in T00.2. |
| `setPaneLayout` stores the host object by reference | A host can mutate chart pane state through the object it passed; `getState` copies do not prevent that. | T00.2 privatization/defensive copy. |
| Bundle headroom 9.7 KiB | T00.2 exports/demo migration could exceed 576 KiB. | Keep `demo:size` in the gate. |
| Commit hygiene | Untracked sibling dossiers (`T01/T03/T07/T08`) and the capture script are in the same tree. | Stage T00.1 files selectively; do not `git add -A` for this commit. |

---

## 10. Final verdict

**PASS.** No blocker or high-severity defect was found; all T00.1 acceptance
items have evidence. T00.1 may be committed, with N1/N2 tracked for the T00.2
API freeze and N3–N6 as small follow-ups. The commit should be staged
selectively so sibling parity dossiers and the capture tool do not enter the
T00.1 change set.
