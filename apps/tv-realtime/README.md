# tv-realtime

> Lives inside the `terminal` monorepo as `apps/tv-realtime` (package `@terminal/tv-realtime`). Run scripts with `pnpm --filter @terminal/tv-realtime <script>` from the repo root, or `pnpm <script>` from this directory. See the [root CLAUDE.md](../../CLAUDE.md) for the full repo overview.

A real-time market data proxy for [TradingView](https://www.tradingview.com). Deploy it to Cloudflare Workers and connect via WebSocket or plain HTTP to stream live quotes and fetch historical bars for any symbol TradingView supports — NSE, BSE, NASDAQ, NYSE, and more.

---

## What it does

- **Real-time quotes** — subscribe to any ticker and receive live price updates pushed to your WebSocket as they arrive.
- **Historical bars** — fetch OHLCV candles for any symbol, resolution, and count over WebSocket or HTTP.
- **Paginated history** — load initial bars, then keep extending further back with `load_more_bars` on the same session.
- **Any resolution** — pass any string TradingView accepts: `1`, `5`, `15`, `60`, `1D`, `1W`, `1M`, etc.
- **Field filtering** — request only the quote fields you need; the server filters before sending.
- **MCP server** — expose search, bars, and quote tools to LLM agents (Claude Desktop, Claude Code, etc.) over a single `POST /mcp` endpoint. See [MCP server](#mcp-server) below.

---

## Quick start

### Get bars over HTTP

```bash
curl 'https://<your-worker>.workers.dev/bars?symbol=NSE:RELIANCE&resolution=1D&count=5'
```

```json
{
  "symbol": "NSE:RELIANCE",
  "resolution": "1D",
  "bars": [
    [1776051900, 1321.2, 1327.6, 1310.0, 1315.1, 28753269],
    [1776224700, 1337.0, 1347.0, 1334.2, 1344.1, 15313779]
  ]
}
```

Bar format: `[timestamp_seconds, open, high, low, close, volume]`

### Stream live quotes over WebSocket

```js
const ws = new WebSocket('wss://<your-worker>.workers.dev/ws');

ws.onmessage = (e) => console.log(JSON.parse(e.data));

ws.onopen = () => {
  ws.send(JSON.stringify({
    type: 'subscribe',
    symbols: ['NSE:RELIANCE', 'NSE:TCS'],
    fields: ['lp', 'lp_time', 'volume']  // optional — omit for all fields
  }));
};
```

You will receive:

```json
{ "type": "welcome", "client_id": "...", "default_fields": ["lp", "lp_time", ...] }
{ "type": "subscribed", "symbols": ["NSE:RELIANCE", "NSE:TCS"] }
{ "type": "quote", "symbol": "NSE:RELIANCE", "data": { "lp": 1365.0, "lp_time": 1776421744, "volume": 13869105 } }
{ "type": "quote", "symbol": "NSE:TCS", "data": { "lp": 2581.5, "lp_time": 1776421534, "volume": 2718206 } }
```

---

## Symbol format

Symbols follow the `EXCHANGE:TICKER` convention used by TradingView:

| Exchange | Example |
| --- | --- |
| NSE (India) | `NSE:RELIANCE`, `NSE:TCS`, `NSE:INFY` |
| BSE (India) | `BSE:500325` |
| NASDAQ | `NASDAQ:AAPL`, `NASDAQ:TSLA` |
| NYSE | `NYSE:JPM` |
| Any other TV exchange | `EXCHANGE:TICKER` |

---

## WebSocket API

Connect to `wss://<your-deployed-host>/ws`.

All messages are JSON. One message per WebSocket frame.

### Messages you send

#### `subscribe`

Start receiving live quote updates for one or more symbols.

```json
{
  "type": "subscribe",
  "symbols": ["NSE:RELIANCE", "NSE:TCS"],
  "fields": ["lp", "lp_time", "volume"]
}
```

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `symbols` | `string[]` | Yes | Symbols to subscribe. |
| `fields` | `string[]` | No | Subset of quote fields to receive. Omit to get all default fields (see `welcome` message). |

The server replies with `subscribed`, then streams `quote` events as prices update. Any cached quote for the symbol is sent immediately.

---

#### `unsubscribe`

Stop receiving updates for symbols.

```json
{
  "type": "unsubscribe",
  "symbols": ["NSE:RELIANCE"]
}
```

---

#### `create_chart`

Open a chart session to fetch historical bars.

```json
{
  "type": "create_chart",
  "req_id": "r1",
  "symbol": "NSE:RELIANCE",
  "resolution": "1D",
  "initial_count": 100
}
```

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `req_id` | `string` | Yes | Echoed back in the response for correlation. |
| `symbol` | `string` | Yes | Symbol in `EXCHANGE:TICKER` format. |
| `resolution` | `string` | Yes | Any resolution TradingView supports: `1`, `5`, `15`, `30`, `60`, `1D`, `1W`, `1M`, etc. |
| `initial_count` | `number` | No | Number of bars to fetch. Default `500`. |

The server replies with `chart_created` containing a `chart_id` you can use to load more bars.

---

#### `load_more_bars`

Extend an existing chart session further back in history.

```json
{
  "type": "load_more_bars",
  "req_id": "r2",
  "chart_id": "ch_1",
  "count": 100
}
```

Returns only new bars — the server deduplicates overlapping timestamps automatically.

---

#### `close_chart`

Release a chart session when you are done with it.

```json
{
  "type": "close_chart",
  "chart_id": "ch_1"
}
```

Chart sessions are also closed automatically when you disconnect.

---

#### `ping`

Liveness check.

```json
{ "type": "ping" }
```

---

### Messages you receive

#### `welcome`

Sent immediately on connect.

```json
{
  "type": "welcome",
  "client_id": "87ed2383-...",
  "default_fields": ["lp", "lp_time", "open_price", "high_price", "low_price", "volume", "regular_close", "regular_close_time", "ch", "chp", "short_name", "description", "type", "exchange", "currency_code"]
}
```

`default_fields` is the full list of quote fields available. Pass a subset as `fields` in `subscribe` to filter.

---

#### `quote`

A live price update. Sent for every subscribed symbol whenever the price changes.

```json
{
  "type": "quote",
  "symbol": "NSE:RELIANCE",
  "data": {
    "lp": 1365.0,
    "lp_time": 1776421744,
    "open_price": 1340.0,
    "high_price": 1368.4,
    "low_price": 1340.0,
    "volume": 13869105,
    "ch": 25.0,
    "chp": 1.87,
    "short_name": "RELIANCE",
    "exchange": "NSE",
    "currency_code": "INR"
  }
}
```

| Field | Description |
| --- | --- |
| `lp` | Last price |
| `lp_time` | Timestamp of last price (Unix seconds) |
| `open_price` | Day open |
| `high_price` | Day high |
| `low_price` | Day low |
| `volume` | Day volume |
| `regular_close` | Previous regular session close |
| `ch` | Change (absolute) |
| `chp` | Change (percent) |
| `short_name` | Ticker short name |
| `description` | Full company name |
| `type` | Instrument type (e.g. `stock`) |
| `exchange` | Exchange code |
| `currency_code` | Currency |

---

#### `chart_created`

Response to `create_chart`. Contains the initial bars.

```json
{
  "type": "chart_created",
  "req_id": "r1",
  "chart_id": "ch_1",
  "symbol": "NSE:RELIANCE",
  "resolution": "1D",
  "bars": [
    [1776051900, 1321.2, 1327.6, 1310.0, 1315.1, 28753269],
    [1776224700, 1337.0, 1347.0, 1334.2, 1344.1, 15313779]
  ]
}
```

---

#### `more_bars`

Response to `load_more_bars`. Contains only newly fetched bars (no duplicates from the initial load).

```json
{
  "type": "more_bars",
  "req_id": "r2",
  "chart_id": "ch_1",
  "bars": [
    [1775792700, 1337.0, 1352.3, 1331.5, 1350.2, 19364461]
  ]
}
```

---

#### `bar_update`

Pushed in real time whenever the current forming bar changes. Only sent to the WS client that owns the chart, and only after `chart_created` resolves. Not sent for HTTP-owned charts.

```json
{
  "type": "bar_update",
  "chart_id": "ch_1",
  "bar": [1776051900, 1321.2, 1327.6, 1310.0, 1315.1, 28753269]
}
```

Bar format: `[timestamp, open, high, low, close, volume]`.

---

#### `error`

Sent when a request fails.

```json
{
  "type": "error",
  "req_id": "r1",
  "code": "symbol_error:invalid_symbol",
  "message": "..."
}
```

---

#### `pong`

Response to `ping`.

```json
{ "type": "pong" }
```

---

### Full WebSocket example

```js
const ws = new WebSocket('wss://<your-worker>.workers.dev/ws');
let chartId = null;

ws.onmessage = ({ data }) => {
  const msg = JSON.parse(data);

  switch (msg.type) {
    case 'welcome':
      // Subscribe to real-time quotes
      ws.send(JSON.stringify({
        type: 'subscribe',
        symbols: ['NSE:RELIANCE'],
        fields: ['lp', 'lp_time', 'ch', 'chp', 'volume'],
      }));
      // Request historical bars
      ws.send(JSON.stringify({
        type: 'create_chart',
        req_id: 'init',
        symbol: 'NSE:RELIANCE',
        resolution: '1D',
        initial_count: 50,
      }));
      break;

    case 'quote':
      console.log(`${msg.symbol}: ₹${msg.data.lp} (${msg.data.chp > 0 ? '+' : ''}${msg.data.chp}%)`);
      break;

    case 'chart_created':
      chartId = msg.chart_id;
      console.log(`Got ${msg.bars.length} bars`);
      // Load 50 more bars going further back
      ws.send(JSON.stringify({
        type: 'load_more_bars',
        req_id: 'more1',
        chart_id: chartId,
        count: 50,
      }));
      break;

    case 'more_bars':
      console.log(`Got ${msg.bars.length} more bars`);
      ws.send(JSON.stringify({ type: 'close_chart', chart_id: chartId }));
      break;
  }
};
```

---

## HTTP API

For simpler integrations that don't need a persistent connection.

### `GET /bars`

Fetch historical bars in one request.

```
GET /bars?symbol=NSE:RELIANCE&resolution=1D&count=10
```

| Param | Required | Default | Description |
| --- | --- | --- | --- |
| `symbol` | Yes | — | Symbol in `EXCHANGE:TICKER` format. |
| `resolution` | No | `1D` | Any TradingView resolution string. |
| `count` | No | `500` | Number of bars to return. |

**Response**

```json
{
  "symbol": "NSE:RELIANCE",
  "resolution": "1D",
  "bars": [[timestamp, open, high, low, close, volume], ...]
}
```

---

### `POST /chart`

Create a persistent HTTP chart session for paginated history.

```bash
curl -X POST https://<your-worker>.workers.dev/chart \
  -H 'Content-Type: application/json' \
  -d '{"symbol":"NSE:RELIANCE","resolution":"1D","count":10}'
```

**Response:** `{ "chart_id": "ch_1", "bars": [...] }`

HTTP chart sessions close automatically after 3 minutes of inactivity.

---

### `POST /chart/{chart_id}/more`

Load more bars going further back on an existing session.

```bash
curl -X POST https://<your-worker>.workers.dev/chart/ch_1/more \
  -H 'Content-Type: application/json' \
  -d '{"count":10}'
```

**Response:** `{ "bars": [...] }` — only new (non-overlapping) bars.

---

### `DELETE /chart/{chart_id}`

Close an HTTP chart session.

```bash
curl -X DELETE https://<your-worker>.workers.dev/chart/ch_1
```

---

### `GET /quote`

Get the last known quote for a symbol (cached from a previous subscription).

```
GET /quote?symbol=NSE:RELIANCE
```

Returns `404` if the symbol has not been subscribed since the server started.

---

### `GET /quotes`

Get quotes for multiple symbols. For uncached symbols, the server briefly subscribes and waits up to 5 seconds for a value to arrive.

```
GET /quotes?symbols=NSE:RELIANCE,NSE:TCS,NASDAQ:AAPL
```

**Response:** `{ "NSE:RELIANCE": { ... }, "NSE:TCS": { ... }, "NASDAQ:AAPL": null }`

A `null` value means the symbol didn't return a quote within the timeout.

---

### `POST /scan`

Run a TradingView screener scan. Proxies `scanner.tradingview.com/global/scan`. The filter `is_primary=true` is always applied internally and cannot be overridden.

```bash
curl -X POST 'https://<your-worker>.workers.dev/scan' \
  -H 'Content-Type: application/json' \
  -d '{
    "markets": ["india", "america"],
    "exchanges": ["NSE","BSE","NASDAQ","NYSE"],
    "columns": ["name","description","close","volume","market_cap_basic"],
    "sort_by": "market_cap_basic",
    "sort_order": "desc",
    "range": [0, 50]
  }'
```

| Param | Required | Default | Notes |
| --- | --- | --- | --- |
| `markets` | No | `["america"]` | TradingView market scopes: `india`, `america`, `crypto`, etc. |
| `exchanges` | No | — | Optional exchange filter. Omit for no exchange filter. |
| `columns` | No | basic set | Any TradingView screener field is allowed. See [field reference](https://shner-elmo.github.io/TradingView-Screener/fields/stocks.html). |
| `sort_by` | No | `market_cap_basic` | Column to sort by. |
| `sort_order` | No | `desc` | `asc` or `desc`. |
| `range` | No | `[]` | Pagination `[start, end]` (0-indexed, exclusive end). |
| `filter` | No | — | Extra filters: `[{ left, operation, right }, …]`. `is_primary` entries are dropped. |
| `lang` | No | `en` | Locale for descriptions. |

**Response:** the raw TradingView scanner JSON, shape `{ totalCount, data: [{ s, d: [...] }] }` where `d` aligns with the `columns` you requested.

---

### `GET /health`

```
GET /health
```

```json
{
  "upstream": "ready",
  "clients": 2,
  "subs": 3,
  "quote_sessions": [{ "id": "qs_1", "count": 3 }],
  "chart_sessions": 1,
  "cached_quotes": 3
}
```

---

## MCP server

This project also speaks the [Model Context Protocol](https://modelcontextprotocol.io) so LLM agents can use it as a tool. The MCP server is mounted at:

```
POST https://<your-worker>.workers.dev/mcp
```

It uses the **Streamable HTTP** transport in stateless mode — every request is a self-contained JSON-RPC 2.0 call, no `Mcp-Session-Id` required.

### Available tools

| Tool | Input | Description |
| --- | --- | --- |
| `search_symbols` | `{ q, type?, exchange?, limit? }` | Search TradingView symbols by name/ticker. |
| `get_bars` | `{ symbol, resolution?, count? }` | Historical OHLCV bars (one-shot). Bar format: `[ts, o, h, l, c, v]`. |
| `get_quote` | `{ symbol }` | Last cached quote for a single symbol. |
| `get_quotes` | `{ symbols: string[] }` | Batch quotes — briefly subscribes for uncached symbols and waits up to ~5 seconds. |
| `scan_symbols` | `{ markets?, exchanges?, columns?, sort_by?, sort_order?, range?, filter?, lang? }` | Run a TradingView screener scan. Any [field name](https://shner-elmo.github.io/TradingView-Screener/fields/stocks.html) is allowed in `columns`/`sort_by`. `is_primary=true` is applied internally. |

Stateful flows (WebSocket subscriptions, chart sessions with pagination) are intentionally not exposed as MCP tools — they don't map cleanly onto the one-shot request/response pattern LLMs use. Use the WebSocket or HTTP surfaces directly for those.

### Use with Claude Code

```bash
claude mcp add --transport http tradingview https://<your-worker>.workers.dev/mcp
```

Then in any Claude Code session you can ask things like *"use the tradingview tools to find the ticker for Reliance Industries and pull the last 30 daily bars."*

### Use with Claude Desktop

Add to your `claude_desktop_config.json` (via Settings → Developer → Edit Config):

```json
{
  "mcpServers": {
    "tradingview": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://<your-worker>.workers.dev/mcp"]
    }
  }
}
```

`mcp-remote` bridges Claude Desktop's stdio transport to the remote Streamable HTTP endpoint.

### Sanity-check with curl

```bash
curl -s -X POST https://<your-worker>.workers.dev/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | jq

curl -s -X POST https://<your-worker>.workers.dev/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"search_symbols","arguments":{"q":"RELIANCE","limit":5}}}' | jq
```

The MCP tool registry lives in [`src/mcp.ts`](src/mcp.ts) and is kept in sync with the HTTP surface.

---

## Postman collection

Import [`tv-realtime.postman_collection.json`](tv-realtime.postman_collection.json) into Postman. Update the `base_url` collection variable to your deployed worker URL. "Create Chart Session" saves `chart_id` automatically so "Load More Bars" and "Close Chart" work without any manual copy-paste.

---

## Self-hosting

### Requirements

- [Cloudflare account](https://dash.cloudflare.com/sign-up) (free tier works)
- Node.js 18+
- `npm install -g wrangler` (or use `npx wrangler`)

### Local development

```bash
git clone https://github.com/<your-username>/<your-repo>.git
cd tv-realtime
npm ci
npm run dev        # starts on http://localhost:8787
npm test           # unit tests
```

### Deploy to Cloudflare

```bash
npx wrangler deploy
```

Or connect the GitHub repo to Cloudflare's [Git integration](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/github-integration/) and every push to `main` deploys automatically.

### Configuration

Behavior is controlled by environment variables. Set them in `wrangler.toml` `[vars]` for non-sensitive values or via `wrangler secret put` for sensitive ones.

| Variable | Default | Description |
| --- | --- | --- |
| `QUOTE_SESSION_MAX_SYMBOLS` | `300` | Max tickers per upstream session. Lower values spread subscriptions across more sessions. |
| `UNSUBSCRIBE_GRACE_MS` | `30000` | Milliseconds to wait after the last client unsubscribes before releasing the upstream subscription. Prevents thrash on reconnects. |
| `DEFAULT_QUOTE_FIELDS` | *(all fields)* | Comma-separated list of fields fetched from the upstream. Clients can request a subset. |
| `UPSTREAM_TIMEZONE` | `Asia/Kolkata` | Timezone used for bar timestamps. |
| `RECONNECT_MIN_MS` | `500` | Minimum backoff before reconnecting upstream. |
| `RECONNECT_MAX_MS` | `10000` | Maximum backoff before reconnecting upstream. |
| `HTTP_CHART_IDLE_TTL_MS` | `180000` | How long an HTTP-owned chart session lives without activity before auto-closing (ms). |
| `HTTP_QUOTE_WAIT_MS` | `5000` | How long `/quotes` waits for an uncached symbol before returning `null`. |
| `CORS_ALLOW_ORIGIN` | `*` | Value for `Access-Control-Allow-Origin`. Restrict to your domain in production. |
