# @terminal/alerts-server

Server-only durable alert contracts and a runtime scaffold. **This package must
never be imported by the client.** Client code uses
`@terminal/alerts-core/local`.

## What is implemented

- `AlertDurableStore`: storage boundary for definitions, evaluator state,
  history, due-job leases, and atomic evaluation commits.
- `DurableAlertRuntime`: claims due jobs for evaluation with a lease, loads its
  own market data, resolves native study plots through an injected resolver, and
  commits state plus one crossing event per claim.
- `DurableAlertProvider`: CRUD/history adapter over the durable store.
- `InMemoryReferenceAlertStore` (`./reference`): a single-process test double
  that demonstrates the lease and idempotency contract.

## Recovery and idempotency semantics

1. A worker claims a job by writing `leaseOwner` and `leaseUntil`.
2. A crashed worker's lease expires; another worker may claim the same job after
   `leaseUntil`. There is no permanent lock.
3. Event IDs are deterministic (`@terminal/alerts-core` derives them from alert
   id, bar time, direction, and trigger sequence). The durable store treats the
   event id as a unique key.
4. `commitEvaluation` MUST be atomic: append-or-ignore the event, save state,
   update `lastTriggeredAt`, and release/re-schedule the job in one transaction.
   A retry after an ambiguous failure re-reads the same state and returns
   `inserted: false` instead of duplicating delivery.
5. One crossing is committed per claim. The next claim resumes from the last
   observed bar with post-crossing state, so later crossings are not collapsed.

## Deliberately not claimed

- No production storage adapter, database transaction, queue, or alarm wiring is
  included.
- `InMemoryReferenceAlertStore` is not durable and must not be presented as one.
- No market-data connector is included; a host supplies `AlertDataSource`.
- No delivery transport is included; delivery consumes committed `AlertEvent`s.

## Scheduler

`DEFAULT_SCHEDULER_POLICY` polls every second with a 15-second lease and
exponential retry backoff. A host can replace it; the runtime only depends on
`nextDueAt`, `leaseMs`, and `retryAt`.
