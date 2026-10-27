/**
 * Atlas workspace playground.
 *
 * The workspace is the product surface: this shell only supplies host-owned
 * controls for theme, layout cycling, workspace selection, shortcuts, and
 * replay. Header, cells, docks, keymap, picker, persistence, and replay all come
 * from `@terminal/charts/workspace`.
 */

import { MockFeed } from "@terminal/charts";
import { MarketDataFeed } from "@terminal/charts/core";
import { BinanceProvider } from "@terminal/charts/providers/binance";
import { UpstoxProvider } from "@terminal/charts/providers/upstox";
import {
  AtlasWorkspace,
  registerDockPanel,
  registerWidgetAction,
} from "@terminal/charts/workspace";

const THEME_KEY = "atlas.playground.theme";
const UPSTOX_TOKEN_KEY = "meridian:upstox:token";
const DEFAULT_SYMBOLS = ["BTCUSDT", "ETHUSDT", "BNBUSDT", "SOLUSDT"];
const DEFAULT_TIMEFRAME = "1h";
const LAYOUTS = [
  { rows: 2, cols: 2 },
  { rows: 1, cols: 1 },
  { rows: 1, cols: 2 },
  { rows: 4, cols: 4 },
];

registerDockPanel({
  id: "playground.session",
  placement: "right",
  title: "Session",
  icon: "list",
  size: 300,
  minSize: 220,
  maxSize: 560,
  resizable: true,
  pinnable: true,
  maximizable: true,
  mount(context, body, header) {
    const title = document.createElement("div");
    title.className = "playground-panel__title";
    title.textContent = "Workspace session";
    const note = document.createElement("p");
    note.className = "playground-panel__note";
    note.textContent = "This panel is mounted by the workspace dock controller.";
    const active = document.createElement("div");
    active.className = "playground-panel__active";
    active.textContent = `Active cell: ${context.activeCell.id} · ${context.activeCell.symbol} · ${context.activeCell.timeframe}`;
    body.append(title, note, active);
    return {
      onActiveCell(cell) {
        active.textContent = `Active cell: ${cell.id} · ${cell.symbol} · ${cell.timeframe}`;
        header.setTitle(`Session · ${cell.symbol}`);
      },
      onOpen() {
        header.slot.appendChild(active);
      },
    };
  },
});

registerWidgetAction({
  id: "playground.ping",
  label: "Ping",
  icon: "refresh",
  iconOnly: false,
  order: 10,
  align: "left",
  run: (context) => {
    context.toast(`Workspace action for ${context.symbol} (${context.activeCell.id})`);
  },
});

export function mountPlayground(root) {
  const deterministic = navigator.webdriver || new URLSearchParams(window.location.search).has("static");
  const feedMode = deterministic ? "sim" : "live";
  const feedLabel = deterministic ? "SIM · MockFeed" : "LIVE · Binance/Upstox";
  const liveFeed = deterministic
    ? null
    : new MarketDataFeed({
        providers: {
          binance: new BinanceProvider(),
          upstox: new UpstoxProvider({ accessToken: readUpstoxToken() }),
        },
        parkUnresolved: false,
      });
  const feed = liveFeed ?? new MockFeed();

  const shell = document.createElement("div");
  shell.className = "playground";
  shell.innerHTML = `
    <header class="playground__bar">
      <div class="playground__brand">
        <strong>Atlas workspace playground</strong>
        <span>workspace-first demo</span>
      </div>
      <div class="playground__controls">
        <button type="button" data-playground-action="theme">Theme: dark</button>
        <button type="button" data-playground-action="layout">Layout: 2×2</button>
        <button type="button" data-playground-action="picker">Workspaces</button>
        <button type="button" data-playground-action="shortcuts">Shortcuts</button>
        <button type="button" data-playground-action="replay">Replay</button>
      </div>
      <div class="playground__status" data-playground-status data-playground-feed-mode="${feedMode}">${feedLabel} · Loading…</div>
    </header>
    <main class="playground__host" aria-label="Atlas workspace"></main>
  `;
  root.replaceChildren(shell);
  const host = shell.querySelector(".playground__host");
  const status = shell.querySelector("[data-playground-status]");
  const themeButton = shell.querySelector('[data-playground-action="theme"]');
  const layoutButton = shell.querySelector('[data-playground-action="layout"]');
  const replayButton = shell.querySelector('[data-playground-action="replay"]');
  if (!host) throw new Error("Playground host is missing.");

  const workspace = new AtlasWorkspace(host, {
    theme: readTheme(),
    layout: LAYOUTS[0],
    symbol: DEFAULT_SYMBOLS[0],
    timeframe: DEFAULT_TIMEFRAME,
    chartType: "candle",
    cells: DEFAULT_SYMBOLS.map((symbol) => ({
      symbol,
      timeframe: DEFAULT_TIMEFRAME,
      chartType: "candle",
    })),
    feed,
    persist: true,
  });
  let layoutIndex = 0;

  const render = () => {
    if (!workspace.ready) return;
    const theme = workspace.getTheme();
    const layout = workspace.getLayout();
    themeButton.textContent = `Theme: ${theme}`;
    layoutButton.textContent = `Layout: ${layout.rows}×${layout.cols}`;
    replayButton.textContent = workspace.replay.state().active ? "Replay: stop" : "Replay";
    status.textContent = `${feedLabel} · ${workspace.cells().length} cells · ${workspace.workspaces.active().name}`;
  };

  workspace.on("ready", render);
  workspace.on("theme:changed", render);
  workspace.on("layout:changed", render);
  workspace.on("workspace:switched", render);
  workspace.on("workspace:created", render);
  workspace.on("workspace:renamed", render);
  workspace.on("workspace:deleted", render);
  workspace.on("cell:active", render);
  workspace.on("replay:start", render);
  workspace.on("replay:stop", render);
  workspace.on("error", ({ error }) => {
    status.textContent = `${feedLabel} · Error: ${error.message}`;
  });

  themeButton?.addEventListener("click", () => {
    const next = workspace.getTheme() === "dark" ? "light" : "dark";
    workspace.setTheme(next);
    writeTheme(next);
    render();
  });
  layoutButton?.addEventListener("click", () => {
    layoutIndex = (layoutIndex + 1) % LAYOUTS.length;
    const layout = LAYOUTS[layoutIndex];
    if (layout) workspace.setLayout(layout);
    render();
  });
  shell.querySelector('[data-playground-action="picker"]')?.addEventListener("click", () => {
    workspace.workspaces.openPicker();
  });
  shell.querySelector('[data-playground-action="shortcuts"]')?.addEventListener("click", () => {
    workspace.keymap.openPanel();
  });
  replayButton?.addEventListener("click", () => {
    if (workspace.replay.state().active) workspace.replay.stop();
    else void workspace.replay.start();
    render();
  });

  void workspace.whenReady().then(render);

  return {
    workspace,
    host,
    feedMode,
    destroy() {
      workspace.destroy();
      liveFeed?.destroy();
      shell.remove();
    },
  };
}

function readTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function writeTheme(theme) {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // The playground remains usable when storage is unavailable.
  }
}

function readUpstoxToken() {
  try {
    return localStorage.getItem(UPSTOX_TOKEN_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

const root = document.getElementById("app");
if (root) {
  window.__workspacePlayground = mountPlayground(root);
}
