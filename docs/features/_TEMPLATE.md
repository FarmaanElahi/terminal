# Feature name

**Status:** Draft  
**Owner:** Unassigned  
**Last updated:** YYYY-MM-DD  
**Supersedes:** —  
**Superseded by:** —

## 1. Purpose

One paragraph. What does this feature make possible, and why does it exist?

## 2. Scope

### In scope

- …

### Out of scope

- …

## 3. Concepts and vocabulary

Define the nouns before defining the API. State what is a model, what is a
presentation, and what is derived.

| Term | Meaning |
| --- | --- |
| … | … |

## 4. Contract

### 4.1 Ownership

What does this feature own? What does it reference? What is the authoritative
source of each piece of state?

### 4.2 Persisted state

What survives reload? What is the schema version? What migrations are needed?

### 4.3 Runtime state

What is derived on each update or frame? What must never be persisted?

### 4.4 Public API

List the operations and their behavior. Include failure modes.

## 5. Lifecycle

Describe create, attach, move, detach, delete, reset, and cleanup. State which
operations are idempotent.

## 6. Behavior

Describe algorithms and edge cases precisely enough to implement and test.

## 7. Invariants

List the rules that must always hold. These become test names.

## 8. Acceptance cases

- [ ] …
- [ ] …

## 9. Implementation plan

- Phase 1: …
- Phase 2: …

## 10. Verification

How will behavior be verified? Include unit, integration, visual, and any
external reference evidence. Distinguish verified behavior from assumptions.

## 11. Open decisions

| Decision | Options | Owner | State |
| --- | --- | --- | --- |
| … | … | … | … |
