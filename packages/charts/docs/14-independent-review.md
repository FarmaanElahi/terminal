# Independent phase review gate

Status: **mandatory delivery gate** · Owner: delivery lead · Applies to: P0–P6

## 1. Why this exists

A green test suite is evidence, not a review. Tests can be incomplete, self-confirming, or written against the wrong contract. A phase is not complete until a separate reviewer has checked:

- what was required;
- what was actually implemented;
- whether the architecture contracts were followed;
- whether the tests prove the required behavior;
- whether cross-feature, persistence, and failure paths work;
- whether any gaps were hidden or marked complete without evidence.

The timeframe gap is the reference example: the suite passed while the architecture contract supported far more timeframes than the implementation. The phase status said “complete,” but no independent review compared the two.

## 2. Non-negotiable rule

Every phase exit gate includes an **independent functional and architecture review**.

The reviewer must be a fresh-context agent or person who:

- did **not** implement the phase;
- did **not** write the phase’s primary tests;
- is explicitly instructed to find missing functionality, not merely run the test command;
- reports findings with evidence and severity;
- does not close the phase by editing code during the review.

The reviewer may run tests and browser probes, but running tests is not the review. The review is a comparison of the requirement/architecture contract against observed behavior and evidence.

## 3. Required review inputs

The reviewer must receive or locate:

- the phase outcome, workstreams, deliverables, and exit gate;
- the relevant architecture contracts;
- the requirement → implementation → test map;
- the current test commands and latest results;
- the built reference artifact and screenshots where applicable;
- known gaps and deferred items;
- prior review findings and their remediation status.

## 4. Review dimensions

Every phase review must cover these dimensions, even when marking one not applicable:

1. **Requirement completeness** — every launch item has an owner, implementation, and test or explicit deferral.
2. **Architecture conformance** — package boundaries, ownership, data flow, coordinate/scale contracts, renderer seams, persistence ownership, and no parallel implementations.
3. **Functional behavior** — real user paths and edge cases, not just happy-path unit calls.
4. **Integration behavior** — settings, workspace, context menus, studies, drawings, panes, sync, active-chart routing, and cross-feature interactions.
5. **Persistence and migration** — chart documents, drawings, studies, workspace state, legacy documents, reload, corruption handling.
6. **Test adequacy** — do the tests assert the contract? Are negative, boundary, failure, and regression cases present? Are browser tests exercising real behavior?
7. **Visual and interaction quality** — spacing, legibility, responsive behavior, cursor/affordance behavior, empty/loading/error states.
8. **Accessibility** — keyboard paths, focus management, ARIA labels, announcements, contrast, reduced motion.
9. **Performance and reliability** — resize, large data, stress, memory/listener cleanup, no console errors, no blank frames.
10. **Documentation and evidence** — commands, screenshots, hashes, review records, and honest remaining gaps.

## 5. Phase-specific review focus

| Phase | Independent review must additionally check |
| --- | --- |
| **P0** | Scope/parity matrix, behavioral specs, evidence provenance, clean-room policy, test harness, host-contract plan, baseline measurements. |
| **P1** | Data/timeframe normalization, scales, coordinate transforms, layout, layer lifecycle, request races, 50k behavior, host adapter seam. |
| **P2** | All 20 chart types, axes/labels, themes, volume/panes, pixel/visual evidence, chart-type-specific options, renderer performance. |
| **P3** | Gesture state machine, drawing creation/editing/serialization, lock/hide, undo/redo, keyboard shortcuts, focus/a11y, stress behavior. |
| **P4** | Study calculations, plot types, pane/scale isolation, status-line metadata, settings, replay/compare/session semantics, runtime/worker seams. |
| **P5** | Product surfaces, autosave/templates, import/export, alerts, plugins, localization, mobile/responsive behavior, reload and corruption paths. |
| **P6** | Soak/perf, cross-browser/visual regression, a11y, canary/cutover readiness, runbooks, legal/sign-off, rollback and operational evidence. |

## 6. Findings and verdict

Each finding must record:

- severity: **blocker**, **high**, **medium**, **low**;
- requirement or architecture contract affected;
- observed behavior and evidence;
- expected behavior;
- owner and remediation phase;
- re-review requirement.

Verdicts:

- **Pass** — no blockers/highs; all required evidence exists.
- **Pass with follow-ups** — no blockers; highs have owners and target phases.
- **Fail** — missing functionality, architecture violation, or inadequate evidence.

A phase cannot be marked complete while a blocker or unowned high finding remains.

## 7. Review record

Every phase review is written to `docs/reviews/phase-N.md` using `docs/reviews/TEMPLATE.md`.

The record must include:

- reviewer identity/context and independence statement;
- commit/build reviewed;
- requirement and architecture references;
- commands run and manual/browser probes;
- findings table;
- evidence links/screenshots;
- verdict;
- unresolved gaps and re-review status.

## 8. Relationship to tests

- Unit/integration/browser tests are **inputs** to the review.
- Test counts are not proof of completeness.
- The reviewer must sample behavior independently and may add ad-hoc probes.
- Test gaps found by review become follow-up tasks; they are not waived because the suite is green.
- A phase cannot close with “tests pass” as the only evidence.

## 9. “Nothing gets missed” matrix

The delivery lead maintains a live matrix with one row per architecture/requirement item and these columns:

`Requirement · Architecture contract · Implementation · Unit test · Integration test · Browser/manual evidence · Review status · Gap/owner`

The independent reviewer checks the matrix itself. Missing rows, stale statuses, and “implemented” items without evidence are findings.
