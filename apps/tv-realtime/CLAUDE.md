# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project

`tv-realtime` / `trading-ws-proxy` — Cloudflare Worker + Durable Object that proxies TradingView for real-time quotes and historical bars. One upstream WebSocket is multiplexed across many clients with ref-counted subscriptions.

Entry point: [src/index.ts](src/index.ts) → WS upgrades go to the `TradingViewProxyDO` ([src/do.ts](src/do.ts)), HTTP falls through to [src/http.ts](src/http.ts). The MCP server lives at [src/mcp.ts](src/mcp.ts).

## Surfaces

This project exposes its capabilities on three parallel surfaces:

1. **WebSocket** (`/ws`) — stateful, push-based. Messages defined in [src/protocol.ts](src/protocol.ts).
2. **HTTP** (`/bars`, `/quote`, `/quotes`, `/search`, `/chart*`, `/health`) — one-shot and session endpoints. Routed in [src/http.ts](src/http.ts).
3. **MCP** (`POST /mcp`, Streamable HTTP, stateless) — LLM-facing subset. Tool registry in [src/mcp.ts](src/mcp.ts).

## Rule: decide MCP exposure for every new capability

Whenever you add a new capability to this project — a new HTTP endpoint, a new WebSocket message type, or a new DO RPC — **ask the user whether it should also be exposed as an MCP tool in [src/mcp.ts](src/mcp.ts)**. Do not silently add it to MCP, and do not silently skip MCP wiring either.

Use a short AskUserQuestion with two options (expose as MCP tool / skip). Frame the recommendation based on the capability's shape:

- **Good MCP fit** — stateless, one-shot, read-only, returns structured JSON. Example: the current `search_symbols`, `get_bars`, `get_quote`, `get_quotes` tools.
- **Poor MCP fit** — stateful sessions, streaming pushes, write operations. Examples: WS `subscribe`/`unsubscribe`, chart session lifecycle. These are intentionally excluded today.

If the user chooses to expose it, add the tool to the `TOOLS` registry in [src/mcp.ts](src/mcp.ts) and update the **MCP** section in [README.md](README.md) in the same change.

## Rule: keep the home-page live doc in sync

The HTML served at `GET /` (the `indexHtml()` function in [src/http.ts](src/http.ts)) is the canonical, user-facing live doc for this service. It covers WebSocket messages, HTTP endpoints, MCP tools, quote fields, bar format, errors, config env vars, and a changelog.

Whenever you add, remove, or change any of the following, **update `indexHtml()` in the same change**:

- A WebSocket message type (client → server or server → client) in [src/protocol.ts](src/protocol.ts).
- An HTTP route or its params/response shape in [src/http.ts](src/http.ts).
- An MCP tool in [src/mcp.ts](src/mcp.ts).
- A quote field in `DEFAULT_QUOTE_FIELDS` / `welcome.default_fields`.
- A config env var in `loadConfig` ([src/protocol.ts](src/protocol.ts)).
- An error code surfaced to clients.

Also append a dated entry to the **Changelog** section at the bottom of `indexHtml()` (format: `<li><span class="ver">YYYY-MM-DD</span>…</li>`) using today's date. Keep entries concise — one line per change.

Keep [README.md](README.md) in sync too when the change is user-facing, but the home-page doc is the primary live reference — never let it drift.

## Conventions

- TypeScript strict, no new runtime dependencies without asking — the Worker bundle stays small.
- DO RPC pattern: `env.TV_PROXY.get(env.TV_PROXY.idFromName("global")).fetch("https://do/_/<op>...")`. Reused by both HTTP router and MCP handler.
- Tests live under [test/](test/) and run via `npm test` (Cloudflare vitest pool). Typecheck: `npm run typecheck`.
- Public-facing CORS is open (`CORS_ALLOW_ORIGIN=*` by default); `/mcp` inherits that.

## Verifying MCP changes locally

```bash
npm run dev
# In another shell:
curl -s -X POST http://localhost:8787/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | jq
```

Register it with Claude Code: `claude mcp add --transport http tradingview http://localhost:8787/mcp`.
