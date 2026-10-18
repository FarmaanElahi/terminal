# Agent Guidelines & Cloudflare Rules

This file defines mandatory architecture principles, coding standards, and Cloudflare operational rules for AI coding assistants working in this repository.

---

## 1. Cloudflare Workers & Durable Objects Rules

For full explanations, calculations, and disaster scenarios, read:
👉 [docs/CLOUDFLARE_QUIRKS_AND_ARCHITECTURAL_GUIDE.md](file:///Users/farmaan/Public/farmaan/code/terminal/terminal-extension/docs/CLOUDFLARE_QUIRKS_AND_ARCHITECTURAL_GUIDE.md)

### Rule 1: Respect the 128 MB Billing Floor & Free Tier Limits
- Cloudflare bills all active Durable Object duration at a **128 MB (0.125 GB)** floor per instance.
- **Do not split state into multiple DOs** unless the memory of a single DO genuinely exceeds ~100 MB.
- 5 DOs running during market hours consume $14,062.5\text{ GB-seconds}$, exceeding the daily 13,000 GB-s Free Tier limit.
- 1 Monolithic DO running for the same period consumes only $2,812.5\text{ GB-seconds}$ (~21% of limit).

### Rule 2: DO-to-DO RPC is Billable as Requests
- Every `stub.methodName()` between DOs or from Worker-to-DO counts as a billable request (100,000 requests/day on Free Tier).
- **Never stream raw market ticks via DO RPC**. Keep tick ingestion and formula evaluation in the **same monolithic DO** to use zero-cost internal V8 function calls.

### Rule 3: Zero `setInterval` in Durable Objects
- Never use `setInterval` or continuous background polling loops inside Durable Objects. It prevents WebSocket hibernation and keeps the billing clock ticking 24/7.
- Use `this.ctx.acceptWebSocket(ws)` for WebSocket hibernation.
- Use `this.ctx.storage.setAlarm(timestamp)` for scheduled tasks.

### Rule 4: Single Active Alarm Constraint
- A DO can only have **one** active alarm at a time.
- Calling `this.ctx.storage.setAlarm()` silently overwrites any previously scheduled alarm.
- When multiple routines require alarms (e.g. premarket matrix roll, EOD backup, alert evaluations), schedule them through a centralized timestamp queue (`Math.min(...tasks)`).

### Rule 5: Wrangler Migrations Are Immutable
- Never delete or alter an existing migration tag from `wrangler.jsonc` once deployed.
- To decommission DO classes, add a new migration tag with `deleted_classes: ["ClassName"]`.
- All classes declared in `new_sqlite_classes` must be exported from the Worker entrypoint during that migration.

### Rule 6: Mirror Bindings in `wrangler.jsonc` (`env.prod` Parity)
- Environment blocks like `env.prod.durable_objects.bindings` completely override top-level bindings.
- Whenever a DO, R2 bucket, KV namespace, or secret is added or changed, update **both** top-level and `env.prod` bindings.

---

## 2. Code Quality & Safety Rules

- **Zero Non-Null Assertions**: Never use TypeScript `!` non-null assertions anywhere. Always write explicit type narrowing, optional chaining (`?.`), or fallback defaults (`??`).
- **Formula Line Continuations**: In formula lexing, maintain `LINE_CONTINUATION_TYPES` so multi-line expressions with trailing operators (`AND\n`, `OR\n`, etc.) parse smoothly.
- **Verification Before Deployment**: Always run `pnpm --filter @terminal/shared test`, `pnpm --filter @terminal/web test`, and `wrangler deploy --dry-run` before deploying to Cloudflare.
