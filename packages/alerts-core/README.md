# @terminal/alerts-core

Pure alert contracts and the host-level local runtime.

- Root entrypoint (`@terminal/alerts-core`) is pure: no DOM, timers, storage,
  network, or chart imports.
- `@terminal/alerts-core/local` provides the localStorage/BroadcastChannel
  provider, background runtime, and lease-based duplicate-tab election.

Operators are event-only: `crossesAbove`, `crossesBelow`, `crosses`. There are
no state comparisons.

See `docs/ALERTS_ARCHITECTURE.md` in the repository root for the full contract,
stale-inputs behavior, and the server split.
