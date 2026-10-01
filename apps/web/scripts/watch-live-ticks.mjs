#!/usr/bin/env node

/**
 * Live Real-time Tick Watcher Dashboard
 * Connects to ScannerDO via WebSocket, subscribes to live ticks,
 * displays an in-place updating terminal UI (no scrolling),
 * and tracks real-time trade ticks: [timestamp, ltp, ltq].
 *
 * Usage:
 *   npm run live:ticks
 *   npm run live:ticks -- --symbols=NSE:INFY,NSE:RELIANCE,NSE:TCS,NSE:SBIN
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// 1. Locate ws module
let WebSocketImpl = globalThis.WebSocket;
const possibleWsPaths = [
  path.resolve(__dirname, "../node_modules/ws"),
  path.resolve(__dirname, "../../../node_modules/.pnpm/ws@8.18.0/node_modules/ws/index.js"),
  path.resolve(__dirname, "../../../node_modules/.pnpm/ws@8.20.0/node_modules/ws/index.js"),
  path.resolve(__dirname, "../../../node_modules/.pnpm/ws@8.21.0/node_modules/ws/index.js"),
];

for (const p of possibleWsPaths) {
  if (fs.existsSync(p)) {
    try {
      const mod = await import(p);
      WebSocketImpl = mod.default || mod;
      break;
    } catch {}
  }
}

// 2. Parse CLI Arguments
const args = process.argv.slice(2);
function getArg(name, defaultValue) {
  for (const a of args) {
    if (a.startsWith(`--${name}=`)) return a.slice(name.length + 3);
  }
  return defaultValue;
}

const rawSymbols = getArg("symbols", "NSE:INFY,NSE:RELIANCE,NSE:TCS,NSE:HDFCBANK");
const targetBaseUrl = getArg("url", "https://terminal-web.devfarmaan.workers.dev");

const symbols = rawSymbols
  .split(",")
  .map((s) => s.trim())
  .filter((s) => s.length > 0);

// 3. Resolve session auth cookies from .env
const envCandidates = [
  path.resolve(__dirname, "../.env"),
  path.resolve(process.cwd(), "apps/web/.env"),
  path.resolve(process.cwd(), ".env"),
];

let cookieHeader = "";
for (const envPath of envCandidates) {
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, "utf-8");
    const tokenMatch = content.match(/__Secure-better-auth\.session_token=(.*)/);
    const token = tokenMatch ? tokenMatch[1].trim() : "";

    const dataIdx = content.indexOf("__Secure-better-auth.session_data=");
    let dataVal = "";
    if (dataIdx !== -1) {
      const rest = content.slice(dataIdx + "__Secure-better-auth.session_data=".length);
      const nextKeyIdx = rest.indexOf("__Secure-better-auth.session_token=");
      dataVal = rest.slice(0, nextKeyIdx).trim();
    }

    if (token && dataVal) {
      cookieHeader = `__Secure-better-auth.session_token=${token}; __Secure-better-auth.session_data=${dataVal}`;
      break;
    }
  }
}

const wsUrl = `${targetBaseUrl.replace(/^http/, "ws")}/api/screener/ws`;

// 4. In-memory Tick State Store
const stateMap = new Map();
for (const sym of symbols) {
  stateMap.set(sym, {
    symbol: sym,
    ltp: null,
    ltq: null,
    tradeTime: null,
    ticksCount: 0,
    lastUpdateTs: null,
  });
}

let connectionStatus = "CONNECTING...";
let totalUpdatesCount = 0;
let lastEventText = "Waiting for initial ticks...";
let isShuttingDown = false;
let renderScheduled = false;

function fmtNum(val, dec = 2) {
  if (val === null || val === undefined || Number.isNaN(val)) return "-".padStart(10);
  return val.toFixed(dec).padStart(10);
}

function fmtQty(val) {
  if (val === null || val === undefined) return "-".padStart(8);
  return String(val).padStart(8);
}

function fmtTime(val) {
  if (!val) return "--:--:--";
  const d = new Date(val);
  return d.toTimeString().split(" ")[0] || "--:--:--";
}

// 5. Fixed Terminal UI Renderer
function renderDashboard() {
  renderScheduled = false;
  if (isShuttingDown) return;

  const now = new Date();
  const timeStr = now.toLocaleTimeString();

  const lines = [];

  // ANSI styling
  const RESET = "\x1b[0m";
  const BOLD = "\x1b[1m";
  const CYAN = "\x1b[36m";
  const GREEN = "\x1b[32m";
  const RED = "\x1b[31m";
  const YELLOW = "\x1b[33m";
  const GRAY = "\x1b[90m";

  const statusColor = connectionStatus === "CONNECTED" ? GREEN : YELLOW;

  lines.push(`${CYAN}╔═══════════════════════════════════════════════════════════════════════════════════════════════════╗${RESET}`);
  lines.push(`${CYAN}║${RESET} ${BOLD}⚡ REAL-TIME LIVE TICK STREAM${RESET}      ${GRAY}•${RESET} ${CYAN}ScannerDO Gateway${RESET}                          ${GRAY}${timeStr}${RESET} ${CYAN}║${RESET}`);
  lines.push(`${CYAN}║${RESET} Status: ${statusColor}${BOLD}${connectionStatus}${RESET}  ${GRAY}│${RESET} Ticks Ingested: ${BOLD}${totalUpdatesCount.toLocaleString()}${RESET}  ${GRAY}│${RESET} Subscriptions: ${BOLD}${symbols.length}${RESET}                ${CYAN}║${RESET}`);
  lines.push(`${CYAN}╠═════════════════════════════════╤════════════╤══════════╤═════════════════╤═════════════════════╣${RESET}`);
  lines.push(`${CYAN}║${RESET} ${BOLD}${"SYMBOL".padEnd(31)}${RESET} │ ${BOLD}${"LTP".padStart(10)}${RESET} │ ${BOLD}${"LTQ".padStart(8)}${RESET} │ ${BOLD}${"TRADE TIME".padEnd(15)}${RESET} │ ${BOLD}${"TICKS RECEIVED".padStart(19)}${RESET} │`);
  lines.push(`${CYAN}╟─────────────────────────────────┼────────────┼──────────┼─────────────────┼─────────────────────╢${RESET}`);

  for (const sym of symbols) {
    const st = stateMap.get(sym);
    if (!st) continue;

    const symStr = st.symbol.padEnd(31);
    const ltpStr = fmtNum(st.ltp);
    const ltqStr = fmtQty(st.ltq);
    const timeDisplay = fmtTime(st.tradeTime).padEnd(15);
    const countStr = String(st.ticksCount).padStart(19);

    lines.push(`${CYAN}║${RESET} ${BOLD}${symStr}${RESET} │ ${GREEN}${ltpStr}${RESET} │ ${YELLOW}${ltqStr}${RESET} │ ${timeDisplay} │ ${countStr} │`);
  }

  lines.push(`${CYAN}╠═════════════════════════════════╧════════════╧══════════╧═════════════════╧═════════════════════╣${RESET}`);
  const eventClean = lastEventText.slice(0, 95).padEnd(95);
  lines.push(`${CYAN}║${RESET} ${GRAY}Log: ${eventClean}${RESET} ${CYAN}║${RESET}`);
  lines.push(`${CYAN}╚═══════════════════════════════════════════════════════════════════════════════════════════════════╝${RESET}`);
  lines.push(`${GRAY}Press Ctrl+C to exit.${RESET}`);

  process.stdout.write("\x1b[H" + lines.join("\n") + "\n");
}

function requestRender() {
  if (renderScheduled) return;
  renderScheduled = true;
  setImmediate(renderDashboard);
}

// 6. WebSocket Connection Lifecycle
let ws = null;
let pingTimer = null;

function connect() {
  if (isShuttingDown) return;

  connectionStatus = "CONNECTING...";
  requestRender();

  const headers = { Origin: targetBaseUrl };
  if (cookieHeader) headers["Cookie"] = cookieHeader;

  ws = new WebSocketImpl(wsUrl, { headers });

  ws.on("open", () => {
    connectionStatus = "CONNECTED";
    lastEventText = `Connected to ${targetBaseUrl}`;
    requestRender();

    ws.send(
      JSON.stringify({
        type: "subscribe_ticks",
        symbols,
      }),
    );

    if (pingTimer) clearInterval(pingTimer);
    pingTimer = setInterval(() => {
      if (ws && ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify({ type: "ping" }));
      }
    }, 25000);
  });

  ws.on("message", (data) => {
    try {
      const msg = JSON.parse(data.toString());
      if (msg.type === "pong") return;

      if (msg.type === "tick" && typeof msg.symbol === "string" && Array.isArray(msg.tick)) {
        totalUpdatesCount++;
        const [ts, ltp, ltq] = msg.tick;
        const st = stateMap.get(msg.symbol);
        if (st) {
          st.ltp = ltp;
          st.ltq = ltq;
          st.tradeTime = ts;
          st.ticksCount++;
          st.lastUpdateTs = Date.now();
        }
        lastEventText = `[Tick] ${msg.symbol} -> LTP: ${ltp}, LTQ: ${ltq}`;
        requestRender();
      }
    } catch {}
  });

  ws.on("error", (err) => {
    connectionStatus = "ERROR";
    lastEventText = `Error: ${err.message || err}`;
    requestRender();
  });

  ws.on("close", (code) => {
    if (pingTimer) clearInterval(pingTimer);
    if (!isShuttingDown) {
      connectionStatus = `DISCONNECTED (${code})`;
      lastEventText = "Disconnected. Reconnecting in 3 seconds...";
      requestRender();
      setTimeout(connect, 3000);
    }
  });
}

function shutdown() {
  if (isShuttingDown) return;
  isShuttingDown = true;
  if (pingTimer) clearInterval(pingTimer);
  if (ws) {
    try {
      ws.close(1000, "Dashboard closed");
    } catch {}
  }
  process.stdout.write("\x1b[?25h\nExiting Live Tick Watcher.\n");
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

// Hide cursor and clear screen initially
process.stdout.write("\x1b[?25l\x1b[2J");
connect();
