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

const ICON = {
  mark: `<svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
    <rect x="1.5" y="3" width="3.2" height="16" rx="0.5" fill="var(--accent)"/>
    <rect x="6.9" y="7" width="3.2" height="12" rx="0.5" fill="currentColor" opacity=".42"/>
    <rect x="12.3" y="5" width="3.2" height="14" rx="0.5" fill="currentColor" opacity=".72"/>
    <rect x="17.7" y="10" width="3.2" height="9" rx="0.5" fill="currentColor" opacity=".35"/>
  </svg>`,
  theme: `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
    <circle cx="8" cy="8" r="3.2"/><path d="M8 1.2v1.4M8 13.4v1.4M1.2 8h1.4M13.4 8h1.4M3.2 3.2l1 1M11.8 11.8l1 1M12.8 3.2l-1 1M4.2 11.8l-1 1"/>
  </svg>`,
  grid: `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
    <rect x="1.5" y="1.5" width="5" height="5"/><rect x="9.5" y="1.5" width="5" height="5"/>
    <rect x="1.5" y="9.5" width="5" height="5"/><rect x="9.5" y="9.5" width="5" height="5"/>
  </svg>`,
  layers: `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
    <path d="M8 1.8 14 5 8 8.2 2 5 8 1.8Z"/><path d="m2 8 6 3.2L14 8M2 11l6 3.2L14 11"/>
  </svg>`,
  keyboard: `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
    <rect x="1.5" y="3.5" width="13" height="9" rx="1"/>
    <path d="M4 6h.1M6.4 6h.1M8.8 6h.1M11.2 6h.1M4 8.2h.1M6.4 8.2h.1M8.8 8.2h.1M11.2 8.2h.1M4 10.4h5"/>
  </svg>`,
  replay: `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
    <path d="M5 3.2 12.2 8 5 12.8V3.2Z"/>
  </svg>`,
};

function registerSessionPanel(feedMode, feedLabel) {
  registerDockPanel({
    id: "playground.session",
    placement: "right",
    title: "Session",
    icon: "list",
    size: 320,
    minSize: 220,
    maxSize: 560,
    resizable: true,
    pinnable: true,
    maximizable: true,
    mount(context, body, header) {
      const panel = document.createElement("section");
      panel.className = "playground-session";
      panel.dataset.playgroundSession = "";
      panel.dataset.playgroundFeedMode = feedMode;
      panel.innerHTML = `
        <div class="playground-session__lead">
          <div class="playground-session__cell-line">
            <span>Active cell</span>
            <span class="playground-session__cell" data-playground-session-cell></span>
          </div>
          <div class="playground-session__symbol" data-playground-session-symbol></div>
          <div class="playground-session__meta" data-playground-session-meta></div>
        </div>
        <dl class="playground-session__facts">
          <div class="playground-session__row">
            <dt>Feed</dt>
            <dd class="playground-session__feed-value">
              <span class="playground-session__dot" aria-hidden="true"></span>
              <span data-playground-session-feed></span>
            </dd>
          </div>
          <div class="playground-session__row">
            <dt>Layout</dt>
            <dd data-playground-session-layout></dd>
          </div>
          <div class="playground-session__row">
            <dt>Replay</dt>
            <dd data-playground-session-replay></dd>
          </div>
          <div class="playground-session__row">
            <dt>Workspace</dt>
            <dd data-playground-session-workspace></dd>
          </div>
        </dl>
        <section class="playground-session__roster" aria-label="Workspace cells">
          <div class="playground-session__roster-head">
            <span>Cells</span>
            <span data-playground-session-cells></span>
          </div>
          <div class="playground-session__roster-list" data-playground-session-roster></div>
        </section>
        <div class="playground-session__hint">
          <kbd>?</kbd>
          <span>Keyboard shortcuts</span>
        </div>
      `;
      body.appendChild(panel);
      const cellValue = panel.querySelector("[data-playground-session-cell]");
      const symbolValue = panel.querySelector("[data-playground-session-symbol]");
      const metaValue = panel.querySelector("[data-playground-session-meta]");
      const feedValue = panel.querySelector("[data-playground-session-feed]");
      const layoutValue = panel.querySelector("[data-playground-session-layout]");
      const replayValue = panel.querySelector("[data-playground-session-replay]");
      const workspaceValue = panel.querySelector("[data-playground-session-workspace]");
      const cellsValue = panel.querySelector("[data-playground-session-cells]");
      const roster = panel.querySelector("[data-playground-session-roster]");
      const rosterRows = new Map();
      let activeCell = context.activeCell;

      const updateRoster = (activeId) => {
        for (const [id, row] of rosterRows) {
          const active = id === activeId;
          row.dataset.active = active ? "true" : "false";
          row.setAttribute("aria-pressed", active ? "true" : "false");
        }
      };
      const updateRosterAvailability = (visibleCount) => {
        let index = 0;
        for (const row of rosterRows.values()) {
          const visible = index < visibleCount;
          row.disabled = !visible;
          row.setAttribute("aria-disabled", visible ? "false" : "true");
          index += 1;
        }
      };
      const renderRoster = () => {
        if (!roster) return;
        roster.replaceChildren();
        rosterRows.clear();
        for (const cell of context.workspace.cells()) {
          const row = document.createElement("button");
          row.type = "button";
          row.className = "playground-session__roster-row";
          row.dataset.playgroundSessionRosterCell = cell.id;
          const id = document.createElement("span");
          id.className = "playground-session__roster-id";
          id.textContent = cell.id;
          const symbol = document.createElement("span");
          symbol.className = "playground-session__roster-symbol";
          symbol.textContent = cell.symbol;
          const timeframe = document.createElement("span");
          timeframe.className = "playground-session__roster-timeframe";
          timeframe.textContent = cell.timeframe;
          row.append(id, symbol, timeframe);
          row.addEventListener("click", () => {
            if (context.workspace.activeCell.id !== cell.id) {
              context.workspace.setActiveCell(cell.id);
            }
          });
          roster.appendChild(row);
          rosterRows.set(cell.id, row);
        }
        updateRoster(activeCell.id);
      };
      const renderActive = (cell) => {
        activeCell = cell;
        if (cellValue) cellValue.textContent = cell.id;
        if (symbolValue) symbolValue.textContent = cell.symbol;
        if (metaValue) metaValue.textContent = `${cell.timeframe} ${formatChartType(cell.chartType)}`;
        updateRoster(cell.id);
        header.setTitle(`Session · ${cell.symbol}`);
      };
      const renderState = () => {
        const layout = context.workspace.getLayout();
        const replay = context.workspace.replay.state();
        if (layoutValue) layoutValue.textContent = `${layout.rows} × ${layout.cols}`;
        updateRosterAvailability(layout.rows * layout.cols);
        if (replayValue) {
          replayValue.textContent = replay.active
            ? replay.playing ? "Playing" : "Paused"
            : "Off";
        }
        if (workspaceValue) workspaceValue.textContent = context.workspace.workspaces.active().name;
        if (cellsValue) cellsValue.textContent = String(context.workspace.cells().length);
      };

      if (feedValue) feedValue.textContent = feedLabel;
      renderRoster();
      renderActive(activeCell);
      renderState();
      const unsubscribe = [
        context.workspace.on("layout:changed", renderState),
        context.workspace.on("workspace:switched", () => {
          renderActive(context.workspace.activeCell);
          renderRoster();
          renderState();
        }),
        context.workspace.on("workspace:created", () => {
          renderRoster();
          renderState();
        }),
        context.workspace.on("workspace:renamed", renderState),
        context.workspace.on("workspace:deleted", () => {
          renderRoster();
          renderState();
        }),
        context.workspace.on("cell:active", renderState),
        context.workspace.on("replay:start", renderState),
        context.workspace.on("replay:step", renderState),
        context.workspace.on("replay:tick", renderState),
        context.workspace.on("replay:pause", renderState),
        context.workspace.on("replay:stop", renderState),
      ];

      return {
        onActiveCell(cell) {
          renderActive(cell);
        },
        destroy() {
          for (const off of unsubscribe) off();
        },
      };
    },
  });
}

function formatChartType(chartType) {
  const labels = { candle: "candles", bar: "bars", line: "line", area: "area" };
  return labels[chartType] ?? chartType;
}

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
  const initialTheme = readTheme();
  registerSessionPanel(feedMode, feedLabel);

  const shell = document.createElement("div");
  shell.className = "playground";
  shell.dataset.theme = initialTheme;
  document.documentElement.dataset.theme = initialTheme;
  shell.innerHTML = `
    <header class="playground__topbar">
      <div class="playground__brand" aria-label="Atlas workspace playground">
        <span class="playground__mark">${ICON.mark}</span>
        <span class="playground__brand-name">Atlas</span>
        <span class="playground__brand-tag">workspace</span>
      </div>
      <span class="playground__rule" aria-hidden="true"></span>
      <div class="playground__controls" role="toolbar" aria-label="Workspace host controls">
        <button type="button" data-playground-action="theme" aria-label="Switch to light theme" title="Switch theme">
          ${ICON.theme}<span class="playground__button-label" data-playground-theme-label>${initialTheme === "dark" ? "Dark" : "Light"}</span>
        </button>
        <button type="button" data-playground-action="layout" aria-label="Cycle layout" title="Cycle layout">
          ${ICON.grid}<span class="playground__button-label" data-playground-layout-label>2×2</span>
        </button>
        <button type="button" data-playground-action="picker" aria-label="Open workspace picker" title="Workspaces">
          ${ICON.layers}<span class="playground__button-label">Workspaces</span>
        </button>
        <button type="button" data-playground-action="shortcuts" aria-label="Open keyboard shortcuts" title="Shortcuts">
          ${ICON.keyboard}<span class="playground__button-label">Shortcuts</span>
        </button>
        <button type="button" data-playground-action="replay" aria-label="Start replay" title="Replay">
          ${ICON.replay}<span class="playground__button-label" data-playground-replay-label>Replay</span>
        </button>
      </div>
      <span class="playground__spacer"></span>
      <div class="playground__feed" data-playground-feed-mode="${feedMode}">
        <span class="playground__feed-dot" aria-hidden="true"></span>
        <span data-playground-feed-status>${feedLabel}</span>
      </div>
    </header>
    <main class="playground__stage" aria-label="Atlas workspace"></main>
    <footer class="playground__statusbar">
      <span class="playground__status-group">
        <span class="playground__status-dot" aria-hidden="true"></span>
        <span data-playground-status>Starting workspace</span>
      </span>
      <span class="playground__status-group playground__status-group--right">
        <span data-playground-active-cell>No active cell</span>
        <span class="playground__status-sep" aria-hidden="true"></span>
        <span data-playground-replay-state>Replay off</span>
      </span>
    </footer>
  `;
  root.replaceChildren(shell);
  const host = shell.querySelector(".playground__stage");
  const status = shell.querySelector("[data-playground-status]");
  const activeCellStatus = shell.querySelector("[data-playground-active-cell]");
  const replayState = shell.querySelector("[data-playground-replay-state]");
  const themeButton = shell.querySelector('[data-playground-action="theme"]');
  const themeLabel = shell.querySelector("[data-playground-theme-label]");
  const layoutButton = shell.querySelector('[data-playground-action="layout"]');
  const layoutLabel = shell.querySelector("[data-playground-layout-label]");
  const replayButton = shell.querySelector('[data-playground-action="replay"]');
  const replayLabel = shell.querySelector("[data-playground-replay-label]");
  const feedStatus = shell.querySelector("[data-playground-feed-status]");
  if (!host || !status || !themeButton || !layoutButton || !replayButton) {
    throw new Error("Playground shell is incomplete.");
  }

  const workspace = new AtlasWorkspace(host, {
    theme: initialTheme,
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
    const replay = workspace.replay.state();
    shell.dataset.theme = theme;
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    if (themeLabel) themeLabel.textContent = theme === "dark" ? "Dark" : "Light";
    themeButton.setAttribute(
      "aria-label",
      theme === "dark" ? "Switch to light theme" : "Switch to dark theme",
    );
    themeButton.setAttribute("data-playground-theme", theme);
    if (layoutLabel) layoutLabel.textContent = `${layout.rows}×${layout.cols}`;
    if (replayLabel) replayLabel.textContent = replay.active ? "Stop" : "Replay";
    replayButton.setAttribute("aria-label", replay.active ? "Stop replay" : "Start replay");
    replayButton.setAttribute("data-playground-active", replay.active ? "true" : "false");
    status.textContent = `${workspace.cells().length} cells · ${workspace.workspaces.active().name}`;
    status.removeAttribute("data-tone");
    if (activeCellStatus) {
      const active = workspace.activeCell;
      activeCellStatus.textContent = `${active.id} · ${active.symbol} · ${active.timeframe}`;
    }
    if (replayState) {
      replayState.textContent = replay.active
        ? replay.playing ? "Replay playing" : "Replay paused"
        : "Replay off";
    }
    if (feedStatus) feedStatus.textContent = feedLabel;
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
  workspace.on("replay:step", render);
  workspace.on("replay:tick", render);
  workspace.on("replay:pause", render);
  workspace.on("replay:stop", render);
  workspace.on("error", ({ error }) => {
    status.textContent = error.message;
    status.setAttribute("data-tone", "error");
  });

  themeButton.addEventListener("click", () => {
    const next = workspace.getTheme() === "dark" ? "light" : "dark";
    workspace.setTheme(next);
    writeTheme(next);
    render();
  });
  layoutButton.addEventListener("click", () => {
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
  replayButton.addEventListener("click", () => {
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
