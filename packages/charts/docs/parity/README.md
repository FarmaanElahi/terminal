# Reference platform parity dossiers

Execution board: `../19-reference-platform-parity-execution.md`  
Roadmap: `../18-production-grade-roadmap.md`  
Template: `TEMPLATE.md`

## Tracks

| ID | Track | Analysis | Evidence gate | Implementation | Final gate |
| --- | --- | --- | --- | --- | --- |
| T00 | Contract/API/program | complete | PASS | T00.1 Gate B in progress | — |
| T01 | Data/feed/prepared series | complete | PASS | T01a/b/c complete | host reconnect only |
| T02 | Scales/axes/viewport | complete | PASS | Step 2 committed | Step 4 gated |
| T03 | Render/invalidation/DPR | complete | PASS | T03a/b + stage-B primitive | T03c pane wiring |
| T04 | Chart types/volume/themes | pending | — | — | — |
| T05 | Study runtime/values | complete | CONDITIONAL PASS | T05a + cache/viewport/profile/worker protocol + chart worker wiring + plot/graphic/fill/synthetic/drawing/table items + label/table semantics + cache + windowed native tail | recursive/worker tail + exact label/table visual parity; indicator axis/price-line parity blocked |
| T06 | Panes/compare/sessions/replay | pending | — | compare removed | re-add as study/indicator later; sessions/replay audit |
| T07 | Gestures/commands | complete | PASS | T07a/b + history/cursor/splitter/pinch/wheel-mode/collapse | platform/selection polish; no inertia |
| T08 | Drawings/geometry/tools | complete | CONDITIONAL PASS | T08a/b/c/d; DrawingSource wired | live-gated UI/group/alerts |
| T09 | UI contract/legend/settings | complete | PASS | committed | plan-gated surfaces |
| T10 | Persistence/workspace/templates | frozen | deferred to post-spine | — | live save/template gap |
| T11 | Alerts/plugins/localization/responsive | pending | — | — | — |
| T12 | Goldens/a11y/perf/browser | complete | PASS | T12.0 committed | — |
| T13 | Hardening/cutover | pending | — | — | — |
| T14 | Indicator runtime | script host + Pine addon | — | scripting-engine port, per-chart native/script records, script host/model bridge, schema split, secondary broker, persisted refs, dynamic schema, hide/show + backfill lifecycle, separate PineTS package with in-process/worker engines, fills/levels/markers/drawings, 13-case Pine overlap parity, Meridian Pine registration demo | linefill/polyline fidelity, source entitlement policy, worker browser build; native studies are not ported en masse |

## Evidence

- `evidence/reference-platform-baseline.md` — captured 2026-10-24 baseline.
- Raw capture: `.parity-evidence/reference-platform/2026-10-24/` (git-ignored).
- Reviews: `reviews/`.

## Status rules

- **Analysis** is complete when the dossier exists and has an evidence table.
- **Evidence gate** is PASS only after an independent verifier re-runs at least
  three key checks.
- **Implementation** starts only after the evidence gate passes.
- **Final gate** is PASS only after tests, diff review, and acceptance criteria.
