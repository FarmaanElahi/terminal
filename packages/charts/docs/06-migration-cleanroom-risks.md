# Migration, clean-room policy, and risk register

This document governs how Atlas replaces the current chart without contaminating the codebase or losing user work. It also records what we **observed**, what we **inferred**, and what remains **unknown**, so assumptions do not quietly become “facts.”

---

## 1. Clean-room policy

### 1.1 Rules

1. **No source reuse.** Do not copy, paste, translate, or mechanically port code from the proprietary bundle, its demos, or its plugins.
2. **No asset reuse.** No images, sprites, icon fonts, custom fonts, sounds, screenshots-as-assets, or CSS lifted from the product.
3. **No trade-dress copying.** Atlas/Meridian must not reproduce a distinctive logo, layout, icon set, color scheme, or proprietary visual treatment. Common charting conventions (axes, toolrails, legends) are fine.
4. **Behavior is allowed to be observed.** Interaction patterns, chart types, study names, and user workflows can inform specs. The implementation must be independently designed and written.
5. **Specs before code.** For any behavior that is not a public standard, write a behavior spec, label confidence, and test it. Do not transcribe decompiled logic.
6. **Evidence log.** Every observation artifact gets a source, date, observer, and classification: `observed`, `inferred`, `unknown`, or `public-standard`.
7. **Dependency review.** Third-party libraries (including a future scripting runtime) require license review before bundling. AGPL/commercial terms can affect distribution; decide deliberately.
8. **Review gate.** A PR that touches uncertain behavior must link to the spec/evidence and pass a provenance review. Suspiciously identical code or visuals are rejected.
9. **Personnel separation (where required).** If legal requires a strict clean-room, the implementer must not inspect the original source; behavior specs come from a separate observer. This folder’s evidence is documented for that review.
10. **No customer data in tests.** Synthetic/anonymized fixtures only.

### 1.2 Provenance log (template)

| ID | Artifact | Source | Date | Observer | Class | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| EV-001 | Chart engine uses Canvas 2D, main thread | Observed bundle behavior/runtime | 2026-10-22 | Analysis | observed | Evidence: runtime inspection, not copied into Atlas |
| EV-002 | Five-layer canvas composition | Observed DOM/canvas count | 2026-10-22 | Analysis | observed | Atlas uses an independent six-layer design |
| EV-003 | 50,000-bar cap | Observed configuration | 2026-10-22 | Analysis | observed | Atlas adds explicit windowed eviction |
| EV-004 | 20 chart types | Observed inventory | 2026-10-22 | Analysis | observed | Full list in capability matrix |
| EV-005 | 41 built-in studies | Observed inventory | 2026-10-22 | Analysis | observed | Names/IDs; formulas independently specified |
| EV-006 | ~97 drawing tools, 12 categories | Observed inventory | 2026-10-22 | Analysis | observed | Exact taxonomy to be completed in P0 |
| EV-007 | 45 plugin classes | Observed exports | 2026-10-22 | Analysis | observed | Atlas plugin SDK is independent |
| EV-008 | Time-indexed viewport | Behavior + math inference | 2026-10-22 | Eng | inferred | Validate with pan/zoom semantics |
| EV-009 | Command-based drawing editing | Behavior inference | 2026-10-22 | Eng | inferred | Test undo/redo/coalescing |
| EV-010 | Session calendar details | Not fully determined | — | Product/data | unknown | Build behavioral spec and fixtures |

Keep the authoritative log in the project wiki or `docs/evidence/`; do not rely on this summary for legal review.

### 1.3 What is explicitly out of bounds

- The minified/pretty-printed bundle as a code source.
- Decompiled functions copied into specs or implementation.
- The product’s icon SVGs, font files, illustrations, marketing screenshots, or CSS.
- Exact copy strings that are distinctive to the product (generic labels like “Indicators,” “Linear,” “Volume” are fine).
- Private APIs or undocumented endpoints scraped from the product.

---

## 2. Observed / inferred / unknown

### 2.1 Observed

- Canvas 2D, main-thread rendering, five layers, no WebGL/workers for the core chart.
- A 50k-bar cap and a large built-in catalog.
- 20 chart types, 41 built-in studies, ~97 drawing tools across 12 categories, 45 exported plugin classes.
- A TradingView-shaped but independent API and UI; default plugins/config behavior.
- Common workflows: pan/zoom, crosshair, drawings, indicators, compare, replay, alerts, templates, import/export.

### 2.2 Inferred (must be validated)

- The time axis is index-based rather than time-proportional.
- Drawing anchors persist as `(time, price)` and resolve on render.
- Edits are command-based and undoable; drags coalesce.
- Studies run in a dependency graph with warm-up and incremental tails.
- The renderer culls to the viewport and uses dirty layers.
- Sessions/calendars are a separate concern from raw timestamps.
- A future scripting runtime can be isolated behind a study-result adapter.

Each inference gets a behavioral test before it becomes a dependency. If a test contradicts the inference, update the architecture, not the test.

### 2.3 Unknowns / validation backlog

| Unknown | Why it matters | Validation |
| --- | --- | --- |
| Exact session/holiday rules | Resampling, VWAP, pivots, ORB, replay | Product/data workshop; exchange fixtures; spec |
| Study constants and edge-case seeds | Numerical parity | Reference values from independent formulas; product review; confidence labels |
| Pan/zoom friction and clamping | Feel/parity | Instrumented interaction sessions; usability tests |
| Drawing creation semantics for long-tail tools | Tool correctness | One spec per tool; recorded interaction demos where permitted |
| Persistence schema of existing user layouts | Migration | Export samples with consent; schema reverse-engineering limited to data shape, not code |
| Alert delivery semantics | Duplicate/missed alerts | Host service contract; idempotency tests |
| Replay speed/time semantics | Look-ahead bugs | Product spec; scripted replay fixtures |
| Plugin lifecycle expectations | SDK parity | Plugin inventory + behavioral specs |
| Localization/timezone coverage | Display correctness | Locale matrix; exchange calendars |
| Accessibility expectations | Compliance | Product/legal requirements; screen-reader testing |

**Rule:** an unknown is a task with an owner and a gate. It is never implemented as a silent guess.

---

## 3. Integration migration

### 3.1 Inventory the current integration

Before writing the adapter, list every touchpoint:

- chart constructor/wrapper and options;
- datafeed methods and payload shapes;
- symbol/timeframe resolution and search;
- study configs and persistence keys;
- drawing tools, defaults, serialization, and alerts;
- compare/replay/templates/watchlists;
- events consumed by the host (crosshair, click, study ready, error);
- CSS container dimensions, fonts, z-index, global listeners;
- analytics/telemetry and feature flags;
- error boundaries and loading states;
- tests/e2e selectors that depend on the old DOM.

### 3.2 Adapter layers

```text
Host code
   │  legacy calls (setSymbol, setResolution, setStudies, ...)
   ▼
LegacyChartAdapter
   │  translate + validate + report
   ▼
AtlasChart public API
   │
   ├── Atlas datafeed adapter (host feed → normalized bars)
   ├── Study migration (legacy configs → StudyInstance)
   ├── Drawing migration (legacy payloads → DrawingDocument)
   └── Event bridge (Atlas events → host event names)
```

- The adapter is **temporary**. New code uses `AtlasChart` directly.
- Unknown study IDs/tools produce a typed error and a migration report; they are not silently dropped.
- Adapter calls are instrumented; unused methods can be removed at cutover.
- Each mapping has a contract test with a real sample payload (anonymized).

### 3.3 Compatibility matrix

| Area | Requirement | Strategy |
| --- | --- | --- |
| Symbol/timeframe | Same resolution strings and search results | Mapping table + fallback |
| Bars | Same timestamps, adjustment, session | Normalize + compare counts/hashes |
| Chart types | Same visual/legend semantics | Per-type parity tests |
| Studies | Same formulas/configs/values | Reference fixtures + tolerance |
| Drawings | Same anchors/styles, no loss | Versioned import + dry run |
| Events | Host receives equivalent payloads | Event bridge tests |
| Theme | Container and chart colors match tokens | Visual review + token map |
| Persistence | Existing layouts restore | Migration fixtures + rollback |
| Performance | No regression vs baseline | Canary metrics |

### 3.4 Migration order

1. **Read-only shadow mode:** Atlas runs beside the old chart on a hidden route; no user interaction, compare screenshots/metrics.
2. **Internal cohort:** Atlas is interactive; old chart remains one flag away.
3. **Persistence shadow:** load legacy docs into Atlas, compare restored state; do not write new format yet.
4. **Dual-write:** new writes go to Atlas format and a legacy-compatible mirror (if needed); monitor.
5. **Atlas default for cohort:** old chart fallback available.
6. **Full cutover:** stop writing legacy; keep read/migration for a deprecation window.
7. **Decommission:** remove old bundle/assets, retain an archived rollback artifact per policy.

---

## 4. Cutover runbook

### Pre-cutover

- [ ] Feature flags and cohort targeting verified.
- [ ] Canary dashboard: error rate, frame time p95, data staleness, study errors, drawing failures, alert delivery, support tags.
- [ ] Rollback artifact and procedure tested in staging.
- [ ] Migration dry run on a representative sample; report reviewed.
- [ ] Docs/training/support macros ready.
- [ ] Legal/clean-room sign-off.

### Cutover

1. Enable Atlas for the internal cohort; monitor 24–48h.
2. Ramp 5% → 25% → 50% → 100% with a defined soak at each step.
3. Watch error rate (target ≤ baseline), frame p95 (< 16.7ms), interaction completion, and support tickets.
4. Pause/rollback automatically if thresholds breach for 15 minutes.
5. Announce changes and known limitations.

### Rollback

- Flip the flag to the old chart for the affected cohort; do not delete Atlas data.
- Verify symbol/timeframe, drawings, studies, and layouts restore from legacy persistence.
- If a new-format document was written, keep it; the old chart ignores it. A later roll-forward must merge without loss.
- Capture logs/traces/screenshots for the postmortem.
- Rollback target: under 15 minutes for a cohort; data intact.

### Post-cutover

- Keep the legacy read path for at least one release cycle (longer for enterprise accounts).
- Remove the adapter only after usage telemetry is zero and support confirms.
- Archive the old bundle hash and provenance record for audit; do not keep it in the runtime dependency graph.

---

## 5. Data and persistence migration

### 5.1 Document schema

```ts
interface ChartDocumentV1 {
  schemaVersion: 1;
  symbol: string;
  timeframe: string;
  chartType: string;
  priceScale: "linear" | "log" | "percent";
  compare: CompareConfig[];
  studies: StudyInstance[];
  drawings: DrawingInstance[];
  panes: PaneConfig[];
  theme: string;
  settings: ChartSettings;
  createdAt: string;
  updatedAt: string;
}
```

- Validate on read; reject with a report, never partially apply.
- Migrations are pure functions `(oldDoc) => newDoc`, tested with fixtures from every version.
- Preserve unknown fields? No—drop with a report, except unknown drawing/study records which are kept opaque if the product allows.
- Never store computed pixel values, cached bars, or transient selection in the document.
- Atlas can export a document without a host; the host owns where it lives.

### 5.2 Legacy import

- Read-only first; generate a report: `{ imported, skipped, transformed, errors }`.
- Transform known studies/tools; unknown items are reported and preserved as opaque records if possible.
- Normalize timezones and timestamps; verify anchor times against the symbol’s session.
- Run a round-trip test on a sample of real exports (consented/anonymized).
- The old chart must still load its data after a failed migration.

### 5.3 Conflict and versioning

- Schema version is mandatory; missing version is treated as legacy and routed to a migration.
- If the server has a newer version than the client supports, open read-only with a clear message.
- Concurrent edits from two devices: last-write-wins at the document level for v1; expose `updatedAt` and warn. Collaboration is post-MVP.

---

## 6. Risk register

Scoring: likelihood/impact H/M/L; owner role; phase.

| ID | Risk | L | I | Mitigation | Owner | Phase |
| --- | --- | --- | --- | --- | --- | --- |
| R-01 | Clean-room contamination via copied code/assets | M | H | Provenance log, code review, asset scan, legal audit, personnel separation if required | Eng lead + legal | All |
| R-02 | Hidden proprietary behavior makes parity harder | H | M | Behavioral specs, confidence labels, instrumented sessions, explicit unknowns backlog | Product + eng | P0–P4 |
| R-03 | 97 drawing tools exceed schedule | H | M | Wave delivery; prioritize usage; explicit deferrals signed by product; no stubs | Product + eng | P3 |
| R-04 | Study formulas differ subtly | H | H | Independent reference values; fixtures; tolerance policy; domain review | Data/eng | P4 |
| R-05 | Performance misses at 50k bars | M | H | Budgets from P1; culling, typed arrays, worker offload, density fallbacks, canary | Eng lead | P1–P6 |
| R-06 | Coordinate drift causes mis-clicks | M | H | Single coordinate service; property tests; no duplicated math | Eng | P1–P3 |
| R-07 | Datafeed integration causes gaps/duplicates | M | H | Normalization, request tokens, reconnect/backoff, staleness UI, contract tests | Data eng | P1/P5 |
| R-08 | Legacy layout migration loses work | M | H | Dry runs, versioned schema, round-trip tests, rollback, dual-write window | Eng + support | P5/P6 |
| R-09 | Worker races overwrite new state | M | H | Revision tokens, cancellation, parity tests, sync fallback | Eng | P4 |
| R-10 | Scripting runtime license blocks distribution | M | H | Defer decision; legal review; isolate behind interface; no bundling before approval | Legal + eng | P4+ |
| R-11 | UI trade-dress challenge | L | H | Independent design system, assets, copy; legal review; no pixel copying | Design + legal | P0/P5 |
| R-12 | Alerts trigger twice or miss | M | H | Idempotency keys, replay-clock tests, sink contract, monitoring | Eng + SRE | P5 |
| R-13 | Accessibility gaps | M | M | Semantic mirror, keyboard paths, axe, screen reader, manual audit | Design + QA | P3–P6 |
| R-14 | Visual regression suite becomes noisy | H | M | Deterministic fixtures, thresholds, human review, no auto-accept | QA | P2–P6 |
| R-15 | Scope creep (native mobile/collab/WebGL) | H | M | Explicit non-goals; change control; separate roadmap | Product | All |
| R-16 | Support load during cutover | M | M | Canary, docs, macros, known-limitations page, rollback | Support + SRE | P6 |
| R-17 | Font/rendering differences across browsers | M | M | System/test font in CI, cross-browser matrix, text metrics tests | Eng | P2/P6 |
| R-18 | Security: untrusted plugin/runtime | M | H | Worker isolation, capability allowlist, timeouts, output limits, review | Security | P5+ |
| R-19 | Timezone/DST mistakes | M | H | IANA zones, fixtures, exchange calendars, no UTC `getDay()` assumptions | Data eng | P4 |
| R-20 | Oversized documents/queries | M | M | Limits, pagination, validation, backpressure, server caps | Eng + SRE | P5/P6 |

### Top risks to watch weekly

1. Clean-room/provenance (R-01).
2. Drawing long tail (R-03).
3. Study numerical parity (R-04).
4. 50k performance (R-05).
5. Migration loss (R-08).

Each has a named owner and a phase gate; none can be “accepted” without an explicit decision record.

---

## 7. Rollout and observability

### Metrics

- `chart.init_ms`, `chart.first_data_ms`, `chart.first_paint_ms`.
- `chart.frame_ms` p50/p95/p99 by interaction (pan, zoom, crosshair, drawing drag).
- `chart.long_tasks` count.
- `chart.data_stale_ms`, request error rate, reconnect count.
- `chart.study_errors`, worker queue depth, cancellation rate.
- `chart.drawing_create/update/delete`, undo count, error rate.
- `chart.replay_steps`, alert trigger/delivery latency.
- `chart.import/export` success and warnings.
- RUM samples with symbol hashed; no PII.

### Dashboards

- Traffic and error rate by cohort/route.
- Performance percentile bands vs baseline.
- Data freshness and feed health.
- Study computation failures by study ID.
- Migration report counts.
- Alert delivery and duplicates.

### Alerts

- Error rate > baseline + 2σ for 15 min.
- Frame p95 > 20ms for 15 min.
- Stale data > threshold.
- Worker queue > threshold.
- Rollback trigger conditions tested in staging.

---

## 8. Decision records and ownership

| Decision | Owner | When | Status |
| --- | --- | --- | --- |
| Canvas 2D for v1 | Eng lead | P0/P1 | Proposed |
| Index-based time viewport | Eng lead + product | P1 | Proposed; validate |
| Command-based editing | Eng lead | P1 | Proposed |
| Study runtime deferred | Product + eng + legal | P4 gate | **Open** |
| Legacy adapter surface | Eng + host team | P0/P1 | Proposed |
| Persistence host-owned | Product + platform | P5 | Proposed |
| Plugin sandbox | Security + eng | P5 | Proposed |
| Cutover by cohorts | Product + SRE | P6 | Proposed |

For each accepted decision, add an ADR with context, options, decision, consequences, and a review date. The runtime decision must not be inferred from a spike dependency.

---

## 9. Clean-room verification checklist

- [ ] Repository contains no proprietary bundle (except the read-only evidence folder, excluded from builds).
- [ ] Dependency license scan is clean; no AGPL/commercial runtime bundled without approval.
- [ ] No copied icons/fonts/images; asset hashes checked.
- [ ] Every non-public behavior has a spec and confidence label.
- [ ] Code review sampled for suspiciously identical structure/naming.
- [ ] Build artifacts contain only Atlas/Meridian code and approved dependencies.
- [ ] Legal sign-off recorded before public launch.
- [ ] Evidence folder is access-controlled and not shipped.

---

## 10. What success looks like

- The old chart can be removed without losing a single user drawing, study, layout, or alert.
- Atlas is measurably as fast or faster on the reference fixtures.
- The team can add a chart type, study, or drawing tool without touching the orchestrator or UI shell.
- The runtime/scripting decision is made on evidence, with a clean interface and no lock-in.
- There is a written, auditable answer to “where did this behavior come from?” for every capability.
- Users experience the new chart as the same workflow, not a beta with missing pieces.
