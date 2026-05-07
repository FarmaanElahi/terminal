import { scanSymbols, searchSymbols } from "./http";
import type { Config, WorkerEnv } from "./protocol";

/**
 * MCP server — Streamable HTTP transport, stateless.
 *
 * Exposes read-only, one-shot capabilities as MCP tools so LLM agents (Claude
 * Desktop, Claude Code, etc.) can use this proxy directly. Stateful flows
 * (chart sessions, WS subscriptions) are intentionally not exposed — keep the
 * registry below in sync with the HTTP surface, and when adding new
 * capabilities to the project, decide explicitly whether they belong here too.
 */

const PROTOCOL_VERSIONS = ["2024-11-05", "2025-03-26", "2025-06-18"];
const PROTOCOL_VERSION_DEFAULT = "2024-11-05"; // most widely supported
const SERVER_NAME = "tradingview";
const SERVER_VERSION = "0.1.0";

type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [k: string]: JsonValue };

type JsonRpcRequest = {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: JsonValue;
};

type McpContent = { type: "text"; text: string };
type McpToolResult = { content: McpContent[]; isError?: boolean };

type ToolContext = {
  env: WorkerEnv;
  cfg: Config;
  rpc: (path: string, init?: RequestInit) => Promise<Response>;
};

type Tool = {
  name: string;
  description: string;
  inputSchema: JsonValue;
  handler: (args: Record<string, JsonValue>, ctx: ToolContext) => Promise<McpToolResult>;
};

const TOOLS: Tool[] = [
  {
    name: "search_symbols",
    description:
      "Search TradingView for tickers/symbols by free-text query (company name, ticker, etc.). Returns matching symbols with exchange, type, and description.",
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string", description: "Search query (company name or ticker)." },
        type: {
          type: "string",
          description: "Optional instrument type filter (e.g. stock, crypto, forex).",
        },
        exchange: {
          type: "string",
          description: "Optional exchange filter (e.g. NASDAQ, NSE, BSE).",
        },
        limit: {
          type: "number",
          description: "Maximum number of results (default 30).",
        },
      },
      required: ["q"],
      additionalProperties: false,
    },
    handler: async (args) => {
      const q = String(args.q ?? "").trim();
      if (!q) return textError("missing required argument: q");
      const result = await searchSymbols({
        q,
        type: args.type == null ? null : String(args.type),
        exchange: args.exchange == null ? null : String(args.exchange),
        limit: args.limit == null ? null : String(args.limit),
      });
      return passthrough(result.status, result.body);
    },
  },
  {
    name: "get_bars",
    description:
      "Fetch historical OHLCV bars for a symbol in a single request. Bar format: [timestamp_seconds, open, high, low, close, volume].",
    inputSchema: {
      type: "object",
      properties: {
        symbol: {
          type: "string",
          description: "Symbol in EXCHANGE:TICKER format (e.g. NSE:RELIANCE, NASDAQ:AAPL).",
        },
        resolution: {
          type: "string",
          description: "Bar resolution: 1, 5, 15, 30, 60, 1D, 1W, 1M, etc. Default 1D.",
        },
        count: {
          type: "number",
          description: "Number of bars to return. Default 500.",
        },
      },
      required: ["symbol"],
      additionalProperties: false,
    },
    handler: async (args, ctx) => {
      const symbol = String(args.symbol ?? "").trim();
      if (!symbol) return textError("missing required argument: symbol");
      const qs = new URLSearchParams({ symbol });
      if (args.resolution != null) qs.set("resolution", String(args.resolution));
      if (args.count != null) qs.set("count", String(args.count));
      const resp = await ctx.rpc(`bars?${qs}`);
      return passthrough(resp.status, await resp.text());
    },
  },
  {
    name: "get_quote",
    description:
      "Get the last known quote for a single symbol. Returns 404 if the symbol has not been subscribed since the server started.",
    inputSchema: {
      type: "object",
      properties: {
        symbol: {
          type: "string",
          description: "Symbol in EXCHANGE:TICKER format.",
        },
      },
      required: ["symbol"],
      additionalProperties: false,
    },
    handler: async (args, ctx) => {
      const symbol = String(args.symbol ?? "").trim();
      if (!symbol) return textError("missing required argument: symbol");
      const qs = new URLSearchParams({ symbol });
      const resp = await ctx.rpc(`quote?${qs}`);
      return passthrough(resp.status, await resp.text());
    },
  },
  {
    name: "scan_symbols",
    description:
      "Run a TradingView screener scan. Filter by markets and exchanges, choose any column fields, sort, and paginate. is_primary=true is always applied internally. See https://shner-elmo.github.io/TradingView-Screener/fields/stocks.html for the full list of available column/field names.",
    inputSchema: {
      type: "object",
      properties: {
        markets: {
          type: "array",
          items: { type: "string" },
          description:
            "TradingView markets to scan, e.g. ['india','america','crypto']. Defaults to ['america'].",
        },
        exchanges: {
          type: "array",
          items: { type: "string" },
          description:
            "Optional exchange filter, e.g. ['NSE','BSE','NASDAQ','NYSE']. Omit for no exchange filter.",
        },
        columns: {
          type: "array",
          items: { type: "string" },
          description:
            "Field names to return per symbol. Any TradingView screener field is allowed (see fields docs). Defaults to a basic set including name, description, OHLCV, market_cap_basic.",
        },
        sort_by: {
          type: "string",
          description: "Column to sort by. Default 'market_cap_basic'.",
        },
        sort_order: {
          type: "string",
          enum: ["asc", "desc"],
          description: "Sort direction. Default 'desc'.",
        },
        range: {
          type: "array",
          items: { type: "number" },
          minItems: 2,
          maxItems: 2,
          description: "Pagination range [start, end] (0-indexed, exclusive end). Optional.",
        },
        filter: {
          type: "array",
          description:
            "Optional extra filters appended to the request. Each entry is { left, operation, right }. is_primary is set internally and cannot be overridden.",
        },
        lang: { type: "string", description: "Locale for descriptions. Default 'en'." },
      },
      additionalProperties: false,
    },
    handler: async (args) => {
      const result = await scanSymbols({
        markets: toStringArray(args.markets),
        exchanges: toStringArray(args.exchanges),
        columns: toStringArray(args.columns),
        sort_by: args.sort_by == null ? undefined : String(args.sort_by),
        sort_order:
          args.sort_order === "asc" || args.sort_order === "desc"
            ? args.sort_order
            : undefined,
        range:
          Array.isArray(args.range) && args.range.length === 2
            ? [Number(args.range[0]), Number(args.range[1])]
            : undefined,
        filter: Array.isArray(args.filter)
          ? (args.filter as Array<{ left: string; operation: string; right: unknown }>)
          : undefined,
        lang: args.lang == null ? undefined : String(args.lang),
      });
      return passthrough(result.status, result.body);
    },
  },
  {
    name: "get_quotes",
    description:
      "Get quotes for multiple symbols at once. Uncached symbols are briefly subscribed and awaited (up to ~5s). Returns a map of symbol to quote data (or null on timeout).",
    inputSchema: {
      type: "object",
      properties: {
        symbols: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          description: "Array of symbols in EXCHANGE:TICKER format.",
        },
      },
      required: ["symbols"],
      additionalProperties: false,
    },
    handler: async (args, ctx) => {
      const symbols = Array.isArray(args.symbols) ? args.symbols : [];
      const list = symbols.map((s) => String(s).trim()).filter(Boolean);
      if (list.length === 0) return textError("missing required argument: symbols");
      const qs = new URLSearchParams({ symbols: list.join(",") });
      const resp = await ctx.rpc(`quotes?${qs}`);
      return passthrough(resp.status, await resp.text());
    },
  },
];

export async function handleMcp(
  req: Request,
  env: WorkerEnv,
  cfg: Config,
): Promise<Response> {
  const cors = {
    "Access-Control-Allow-Origin": cfg.corsAllowOrigin,
    "Access-Control-Expose-Headers": "Mcp-Session-Id",
    Vary: "Origin",
  };

  if (req.method !== "POST") {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Method Not Allowed — POST /mcp with a JSON-RPC 2.0 body." } }, 405, cors);
  }

  let body: JsonRpcRequest | JsonRpcRequest[];
  try {
    body = (await req.json()) as JsonRpcRequest | JsonRpcRequest[];
  } catch {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400, cors);
  }

  const stub = env.TV_PROXY.get(env.TV_PROXY.idFromName("global"));
  const ctx: ToolContext = {
    env,
    cfg,
    rpc: (path, init) => stub.fetch(`https://do/_/${path}`, init),
  };

  const handle = async (msg: JsonRpcRequest) => dispatch(msg, ctx);

  if (Array.isArray(body)) {
    const results = await Promise.all(body.map(handle));
    const replies = results.filter((r): r is JsonValue => r !== null);
    if (replies.length === 0) return new Response(null, { status: 202, headers: cors });
    return json(replies, 200, cors);
  }

  const reply = await handle(body);
  if (reply === null) return new Response(null, { status: 202, headers: cors });
  return json(reply, 200, cors);
}

async function dispatch(msg: JsonRpcRequest, ctx: ToolContext): Promise<JsonValue | null> {
  if (msg?.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return rpcError(msg?.id ?? null, -32600, "Invalid Request");
  }

  // Notifications (no id) → 202 with no body. `notifications/*` from the spec.
  const isNotification = msg.id === undefined || msg.id === null;

  try {
    switch (msg.method) {
      case "initialize": {
        const p = (msg.params ?? {}) as { protocolVersion?: string };
        const requested = p.protocolVersion ?? PROTOCOL_VERSION_DEFAULT;
        // Echo back the client's version if we support it; otherwise use our
        // oldest supported version so the client can decide to proceed or abort.
        const version = PROTOCOL_VERSIONS.includes(requested)
          ? requested
          : PROTOCOL_VERSION_DEFAULT;
        return rpcResult(msg.id ?? null, {
          protocolVersion: version,
          capabilities: { tools: {} },
          serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
        });
      }
      case "ping": {
        return rpcResult(msg.id ?? null, {});
      }
      case "tools/list": {
        return rpcResult(msg.id ?? null, {
          tools: TOOLS.map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: t.inputSchema,
          })),
        });
      }
      case "tools/call": {
        const params = (msg.params ?? {}) as { name?: string; arguments?: Record<string, JsonValue> };
        const tool = TOOLS.find((t) => t.name === params.name);
        if (!tool) {
          return rpcResult(msg.id ?? null, {
            content: [{ type: "text", text: `unknown tool: ${params.name}` }],
            isError: true,
          });
        }
        const result = await tool.handler(params.arguments ?? {}, ctx);
        return rpcResult(msg.id ?? null, result as unknown as JsonValue);
      }
      default: {
        if (isNotification) return null;
        return rpcError(msg.id ?? null, -32601, `Method not found: ${msg.method}`);
      }
    }
  } catch (err) {
    if (isNotification) return null;
    const message = err instanceof Error ? err.message : String(err);
    return rpcError(msg.id ?? null, -32603, `Internal error: ${message}`);
  }
}

function rpcResult(id: string | number | null, result: JsonValue): JsonValue {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id: string | number | null, code: number, message: string): JsonValue {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function passthrough(status: number, body: string): McpToolResult {
  const ok = status >= 200 && status < 300;
  return {
    content: [{ type: "text", text: body }],
    isError: !ok,
  };
}

function toStringArray(v: JsonValue | undefined): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v.map((x) => String(x ?? "").trim()).filter(Boolean);
  return out.length ? out : undefined;
}

function textError(message: string): McpToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

function json(value: JsonValue, status: number, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json", ...cors },
  });
}
