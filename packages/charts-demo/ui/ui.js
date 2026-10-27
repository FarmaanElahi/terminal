/**
 * Legacy Meridian reference-page shell (atlas-chart.html).
 *
 * New workspace integration is `ui/package-workspace-demo.js`, built as
 * atlas-workspace.html and backed by @terminal/charts/workspace. This shell
 * keeps the older single-file reference page and its baselines isolated.
 *
 * Meridian demo shell.
 *
 * Symbol search auto-opens only for A–Z typed while the page/chart is focused.
 * Digits open the interval palette instead, seeded with the typed number. That
 * takes precedence over single-letter drawing and chart shortcuts (V, T, H, F,
 * …): the character seeds the active palette instead of selecting a tool.
 * Modifier chords, Escape, arrows, Enter, Tab, and typing inside forms or open
 * dialogs keep their normal behavior. Call `openSymbolSearch(seed?)` or
 * `openTimeframePalette(seed?)` for explicit triggers; both are exposed on
 * `window`.
 */
// Legacy reference page only. The package workspace demo lives in
// ui/package-workspace-demo.js and consumes @terminal/charts/workspace.
import { mountWorkspace } from "./legacy-workspace.js";
import { getSharedLocalAlertProvider } from "@terminal/alerts-core/local";
import { CHART_TYPE_OPTIONS } from "../../charts/src/core/chart-types.js";
import { DRAWING_TOOLS } from "../../charts/src/core/drawings.js";
import { effectiveDrawingStyle } from "../../charts/src/core/drawings.js";
import { effectiveStudyConfig } from "../../charts/src/core/study-types.js";
import { STUDY_DEFINITIONS, resolveStudyColor } from "../../charts/src/core/study-definitions.js";
import { createStudyPlotResolver } from "../../charts/src/core/study-alert.js";
import { SYMBOLS, nextStreamingBar } from "../../charts/src/core/data.js";
import { MockFeed } from "../../charts/src/core/data.js";
import {
  formatTimeframe,
  parseTimeframe,
  timeframeLabel,
  timeframeOptionLabel,
  timeframeStepMs,
} from "../../charts/src/core/timeframe.js";
import { formatClock } from "../../charts/src/core/utils.js";
import { formatShortcut, groupShortcuts, isTypingTarget, matchShortcut } from "../../charts/src/core/shortcuts.js";
import { DrawingSettingsPanel } from "./drawing-settings.js";
import { createChartSettingsDialog } from "./chart-settings-dialog.js";
import { buildStudySettingsForm, readStudySettingsForm } from "./study-settings.js";
import { createContextMenu } from "./context-menu.js";
import { icon } from "./icons.js";
import { createSymbolSearch } from "./symbol-search.js";
import { createTimeframePalette } from "./timeframe-palette.js";
import {
  SYMBOL_SEARCH_TYPE_PRIORITY,
  symbolItemsFromDescriptors,
  symbolSearchCategoryTypes,
} from "./symbol-catalog.js";
import { DEMO_SYMBOL_SEARCH_ITEMS } from "./symbol-search-data.js";
import { MarketDataFeed } from "../../charts/src/core/market-data-feed.js";
import { BinanceProvider } from "../../charts/src/providers/binance.js";
import { UpstoxProvider } from "../../charts/src/providers/upstox.js";
import { createWorkerFromSource } from "../workers.js";

const PLATFORM =
  typeof navigator !== "undefined" && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent)
    ? "mac"
    : "other";

const TOOL_META = [
  { id: "cursor", label: "Crosshair", shortcut: "V" },
  ...DRAWING_TOOLS.map((tool) => ({ id: tool.type, label: tool.label, shortcut: tool.shortcut, anchors: tool.anchors, variable: tool.variable, requiresText: tool.requiresText })),
];

const SYMBOL_SEARCH_TRIGGER = /^[A-Za-z]$/;
const TIMEFRAME_TRIGGER = /^[1-9]$/;
const POPULAR_BINANCE_SYMBOLS = [
  "BTCUSDT", "ETHUSDT", "BNBUSDT", "SOLUSDT", "XRPUSDT", "DOGEUSDT",
  "ADAUSDT", "AVAXUSDT", "LINKUSDT", "DOTUSDT", "LTCUSDT", "BCHUSDT",
  "TRXUSDT", "TONUSDT", "SHIBUSDT",
];
const LIVE_WORKSPACE_SYMBOLS = POPULAR_BINANCE_SYMBOLS.slice(0, 9);
const DEMO_SYMBOL_SET = new Set(SYMBOLS.map((symbol) => symbol.toUpperCase()));

function orderPopularSymbols(items) {
  const rank = new Map(POPULAR_BINANCE_SYMBOLS.map((ticker, index) => [ticker, index]));
  return [...items].sort((left, right) =>
    (rank.get(left.ticker) ?? Number.MAX_SAFE_INTEGER) -
    (rank.get(right.ticker) ?? Number.MAX_SAFE_INTEGER)
  );
}
const THEME_ORDER = ["dark", "light"];
const THEME_LABELS = {
  dark: "Dark",
  light: "Light",
};

function scaleLabel(mode) {
  return mode === "log" ? "Log" : mode === "percent" ? "Percent" : "Linear";
}

export function mountApp(root, mountOptions = {}) {
  const scripting = mountOptions.scripting ?? null;
  const scriptLabel = scripting?.label ?? "Pine";
  const savedTheme = safeStorageGet("meridian:theme") || "dark";
  const deterministic = navigator.webdriver ||
    new URLSearchParams(window.location.search).has("static");
  const staticFeed = deterministic ? new MockFeed() : null;
  const upstoxToken = safeStorageGet("meridian:upstox:token") || undefined;
  const liveFeed = deterministic
    ? null
    : new MarketDataFeed({
        providers: {
          binance: new BinanceProvider(),
          upstox: new UpstoxProvider({ accessToken: upstoxToken }),
        },
        // The live page registers every provider at startup. Once the indexes
        // settle, an unknown saved symbol should fail visibly instead of
        // parking the chart in "loading" forever.
        parkUnresolved: false,
      });
  const symbolChoices = deterministic ? SYMBOLS : LIVE_WORKSPACE_SYMBOLS;
  const app = document.createElement("div");
  app.className = "app";
  app.dataset.theme = savedTheme;
  app.innerHTML = `
    <header class="topbar">
      <div class="brand" aria-label="Meridian Charts">
        <span class="brand__mark" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
            <rect x="1.5" y="3" width="3.2" height="16" rx="1.2" fill="var(--accent)"/>
            <rect x="6.9" y="7" width="3.2" height="12" rx="1.2" fill="currentColor" opacity=".42"/>
            <rect x="12.3" y="5" width="3.2" height="14" rx="1.2" fill="currentColor" opacity=".72"/>
            <rect x="17.7" y="10" width="3.2" height="9" rx="1.2" fill="currentColor" opacity=".35"/>
          </svg>
        </span>
        <span class="brand__name">Meridian</span>
        <span class="brand__tag">charts</span>
      </div>

      <div class="topbar__rule" role="presentation"></div>

      <div class="symbol-control">
        <span class="symbol-control__dot" aria-hidden="true"></span>
        <select id="symbol-select" class="symbol-control__select" aria-label="Symbol">
          ${symbolChoices.map((symbol) => `<option value="${symbol}">${symbol}</option>`).join("")}
        </select>
        <span class="symbol-control__chev" aria-hidden="true">${icon("chevron", 14)}</span>
      </div>

      <div class="timeframe-control">
        <select id="timeframe-select" class="timeframe-control__select" aria-label="Timeframe"></select>
        <span class="timeframe-control__chev" aria-hidden="true">${icon("chevron", 14)}</span>
      </div>

      <div class="chart-type-control">
        <select id="chart-type-select" class="chart-type-control__select" aria-label="Chart type">
          ${CHART_TYPE_OPTIONS.map((option) => `<option value="${option.id}">${option.label}</option>`).join("")}
        </select>
        <span class="chart-type-control__chev" aria-hidden="true">${icon("chevron", 14)}</span>
      </div>

      <div class="topbar__spacer"></div>

      <div class="topbar__actions">
        <button type="button" class="btn btn--ghost" id="alerts-btn" aria-haspopup="dialog" aria-expanded="false">
          Alerts <span class="count" id="alert-count">0</span>
        </button>
        <button type="button" class="btn btn--ghost" id="replay-btn" aria-pressed="false">Replay</button>
        <button type="button" class="btn btn--ghost" id="indicators-btn" aria-haspopup="dialog" aria-expanded="false">
          ${icon("sliders", 17)}<span class="btn__label">Indicators</span><span class="count" id="study-count">3</span>
        </button>
        <button type="button" class="btn btn--ghost" id="workspace-btn" aria-controls="workspace-panel" aria-expanded="false">
          ${icon("grid", 17)}<span class="btn__label">Workspace</span><span class="count" id="workspace-count">1</span>
        </button>
        <button type="button" class="btn btn--ghost" id="scale-btn" title="Price scale: linear, log or percent">Linear</button>
        <button type="button" class="icon-btn" id="appearance-btn" aria-label="Chart appearance settings" aria-haspopup="dialog" aria-expanded="false">${icon("gear", 17)}</button>
        <button type="button" class="icon-btn" id="theme-btn" aria-label="Toggle theme"></button>
        <button type="button" class="icon-btn" id="help-btn" aria-label="Keyboard shortcuts">${icon("help", 18)}</button>
      </div>
    </header>

    <main class="workspace" id="workspace">
      <aside class="toolrail" aria-label="Drawing tools">
        ${TOOL_META.map((tool) => `
          <button type="button" class="tool ${tool.id === "cursor" ? "is-active" : ""}" data-tool="${tool.id}" aria-label="${tool.label}" data-tip="${tool.label} (${tool.shortcut})">
            ${icon(tool.id, 18)}
          </button>`).join("")}
        <div class="toolrail__rule" role="presentation"></div>
        <button type="button" class="tool" id="undo-btn" aria-label="Undo" data-tip="Undo (⌘Z)" disabled>${icon("undo", 18)}</button>
        <button type="button" class="tool" id="redo-btn" aria-label="Redo" data-tip="Redo (⇧⌘Z)" disabled>${icon("redo", 18)}</button>
        <button type="button" class="tool" id="delete-btn" aria-label="Delete selection" data-tip="Delete selection (⌫)" disabled>${icon("trash", 18)}</button>
        <div class="toolrail__rule" role="presentation"></div>
        <button type="button" class="tool" id="import-btn" aria-label="Import drawings" data-tip="Import drawings">${icon("upload", 18)}</button>
        <button type="button" class="tool" id="export-btn" aria-label="Export drawings" data-tip="Export drawings">${icon("download", 18)}</button>
        <div class="toolrail__rule" role="presentation"></div>
        <button type="button" class="tool" id="save-state-btn" aria-label="Save chart template" data-tip="Save chart template">${icon("save", 18)}</button>
        <button type="button" class="tool" id="load-state-btn" aria-label="Load chart template" data-tip="Load chart template">${icon("folder", 18)}</button>
        <input type="file" id="state-file" accept="application/json,.json" hidden>
        <div class="toolrail__spacer"></div>
        <button type="button" class="tool" id="fit-btn" aria-label="Fit all bars" data-tip="Fit all bars (F)">${icon("fit", 18)}</button>
        <button type="button" class="tool" id="reset-btn" aria-label="Scroll to latest" data-tip="Scroll to latest (0)">${icon("latest", 18)}</button>
        <input type="file" id="drawings-file" accept="application/json,.json" hidden>
      </aside>

      <section class="chart-shell" aria-label="Chart workspace">
        <div class="workspace-grid" id="workspace-grid"></div>
        <div class="tool-hint" id="tool-hint" hidden>Click to place · Esc to cancel</div>
        <div class="drawing-style" id="drawing-style" hidden>
          <div class="drawing-style__head">
            <span class="drawing-style__title">Drawing</span>
            <button type="button" class="icon-btn icon-btn--small" id="close-style" aria-label="Close drawing settings">${icon("close", 13)}</button>
          </div>
          <div class="drawing-style__grid">
            <label>Stroke <input type="color" id="style-color"></label>
            <label>Width <input type="range" id="style-width" min="0.5" max="6" step="0.5"></label>
            <label>Line <select id="style-dash"><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option></select></label>
            <label>Fill <input type="color" id="style-fill"></label>
            <label>Opacity <input type="range" id="style-opacity" min="0" max="1" step="0.05"></label>
            <label class="style-text-field">Text color <input type="color" id="style-text"></label>
            <label class="style-text-field">Text size <input type="range" id="style-text-size" min="8" max="28" step="1"></label>
          </div>
          <div class="drawing-style__actions">
            <label class="style-lock"><input type="checkbox" id="style-locked"> Lock</label>
            <button type="button" class="btn btn--ghost" id="style-delete">Delete</button>
          </div>
        </div>
        <div class="replay-bar" id="replay-bar" hidden>
          <button type="button" class="tool" id="replay-back" aria-label="Step back" data-tip="Step back">‹</button>
          <button type="button" class="replay-play" id="replay-play" aria-label="Play replay">Play</button>
          <button type="button" class="tool" id="replay-forward" aria-label="Step forward" data-tip="Step forward">›</button>
          <input type="range" id="replay-range" min="0" max="0" value="0" aria-label="Replay cursor">
          <select id="replay-speed" aria-label="Replay speed">
            <option value="0.5">0.5×</option>
            <option value="1" selected>1×</option>
            <option value="2">2×</option>
            <option value="4">4×</option>
          </select>
          <span class="replay-time" id="replay-time">—</span>
          <button type="button" class="icon-btn icon-btn--small" id="replay-exit" aria-label="Exit replay">${icon("close", 14)}</button>
        </div>

        <div class="chart-loading is-hidden" id="chart-loading">
          <span class="spinner" aria-hidden="true"></span>
          <span id="loading-label">Loading market data…</span>
        </div>

      </section>

      <aside class="workspace-panel" id="workspace-panel" aria-label="Workspace" hidden>
        <div class="workspace-panel__head">
          <div>
            <div class="workspace-panel__eyebrow">Multi-chart</div>
            <h2 class="workspace-panel__title">Workspace</h2>
          </div>
          <button type="button" class="icon-btn icon-btn--small" id="close-workspace" aria-label="Close workspace panel">${icon("close", 15)}</button>
        </div>
        <div class="workspace-panel__body">
          <section class="workspace-section">
            <div class="workspace-section__head">
              <span class="workspace-section__title">Layout</span>
              <span class="workspace-section__hint" id="workspace-layout-hint">Drag dividers</span>
            </div>
            <div class="layout-picker" id="workspace-layouts" role="group" aria-label="Chart layout"></div>
            <label class="workspace-flex" id="workspace-flex-row" hidden>
              <span>Cells</span>
              <select id="workspace-flex-count" aria-label="Flexible chart count">
                <option value="5">5</option>
                <option value="6">6</option>
                <option value="7">7</option>
                <option value="8">8</option>
                <option value="9">9</option>
              </select>
            </label>
          </section>

          <section class="workspace-section">
            <div class="workspace-section__head">
              <span class="workspace-section__title">Sync</span>
              <span class="workspace-section__hint">One-way sync</span>
            </div>
            <div class="sync-list" id="workspace-sync"></div>
            <p class="workspace-note">Changes flow one way, from the source cell to linked cells. Drawings copy only between charts showing the same symbol and interval; mismatched cells keep their own annotations.</p>
          </section>

          <section class="workspace-section">
            <div class="workspace-section__head">
              <span class="workspace-section__title">Chart actions</span>
              <span class="workspace-section__hint">Quick actions</span>
            </div>
            <div class="workspace-active" id="workspace-active"></div>
            <div class="workspace-actions">
              <button type="button" class="btn btn--ghost" id="workspace-fit">Fit content</button>
              <button type="button" class="btn btn--ghost" id="workspace-latest">Latest bars</button>
              <button type="button" class="btn btn--ghost" id="workspace-appearance">Appearance</button>
              <button type="button" class="btn btn--ghost" id="workspace-indicators">Studies</button>
            </div>
          </section>

          <section class="workspace-section">
            <div class="workspace-section__head">
              <span class="workspace-section__title">Cells</span>
              <span class="workspace-section__hint">Click to activate</span>
            </div>
            <div class="workspace-cell-list" id="workspace-cell-list"></div>
          </section>

          <button type="button" class="btn btn--ghost workspace-reset" id="reset-workspace">Reset workspace and chart storage</button>
        </div>
      </aside>
    </main>

    <footer class="statusbar">
      <div class="statusbar__group">
        <span class="status-dot" aria-hidden="true"></span>
        <span>Simulated feed</span>
        <span class="statusbar__sep"></span>
        <span id="status-bars">— bars</span>
        <span class="statusbar__sep"></span>
        <span id="status-scale">Linear</span>
      </div>
      <div class="statusbar__group statusbar__group--right">
        <span id="status-frame">— ms</span>
        <span class="statusbar__sep"></span>
        <span>Canvas 2D</span>
        <span class="statusbar__sep"></span>
        <span id="status-clock">— UTC</span>
      </div>
    </footer>

    <div class="popover appearance-popover" id="appearance-popover" role="dialog" aria-label="Chart appearance" hidden>
      <div class="popover__head">
        <div>
          <div class="popover__title">Appearance</div>
          <div class="popover__sub">Canvas colors, grid, candles, and interactions</div>
        </div>
        <button type="button" class="icon-btn icon-btn--small" id="close-appearance" aria-label="Close">${icon("close", 15)}</button>
      </div>
      <div class="popover__body">
        <div class="appearance-grid">
          <label>Background <input type="color" data-setting="background"></label>
          <label>Axis <input type="color" data-setting="axisBackground"></label>
          <label>Grid <input type="color" data-setting="gridColor"></label>
          <label>Axis text <input type="color" data-setting="axisTextColor"></label>
          <label>Axis line <input type="color" data-setting="axisLineColor"></label>
          <label>Candle up <input type="color" data-setting="candleUp"></label>
          <label>Candle down <input type="color" data-setting="candleDown"></label>
          <label>Wick up <input type="color" data-setting="wickUp"></label>
          <label>Wick down <input type="color" data-setting="wickDown"></label>
          <label>Crosshair <input type="color" data-setting="crosshairColor"></label>
          <label>Last price <input type="color" data-setting="lastPriceColor"></label>
        </div>
        <div class="appearance-row">
          <label>Grid <select data-setting="gridStyle"><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option></select></label>
          <label>Crosshair <select data-setting="crosshairStyle"><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option></select></label>
          <label>Wheel <select data-setting="wheelMode"><option value="zoom">Zoom</option><option value="pan">Pan</option></select></label>
        </div>
        <div class="appearance-checks">
          <label><input type="checkbox" data-setting="gridVisible"> Grid visible</label>
          <label><input type="checkbox" data-setting="lastPriceVisible"> Last price chip</label>
          <label><input type="checkbox" data-setting="watermarkVisible"> Watermark</label>
        </div>
        <div class="appearance-actions">
          <button type="button" class="btn btn--ghost" id="reset-appearance">Reset to theme</button>
        </div>
      </div>
    </div>

    <div class="popover" id="indicator-popover" role="dialog" aria-label="Studies" hidden>
      <div class="popover__head">
        <div>
          <div class="popover__title">Studies</div>
          <div class="popover__sub">Native calculations, rendered on the chart</div>
        </div>
        <button type="button" class="icon-btn icon-btn--small" id="close-indicators" aria-label="Close">${icon("close", 15)}</button>
      </div>
      <div class="popover__body">
        <div class="popover__section-title">Study library</div>
        <div class="study-add-row">
          <select id="study-select" aria-label="Add study">
            ${STUDY_DEFINITIONS.filter((study) => study.id !== "compare").map((study) => `<option value="${study.id}">${study.name}</option>`).join("")}
          </select>
          <button type="button" class="btn btn--ghost" id="add-study-btn">Add</button>
        </div>
        <div class="active-studies" id="active-studies"></div>
        <div class="popover__section-title">Compare</div>
        <div class="study-add-row">
          <select id="compare-symbol" aria-label="Compare symbol">
            ${symbolChoices.map((symbol) => `<option value="${symbol}">${symbol}</option>`).join("")}
          </select>
          <select id="compare-placement" aria-label="Compare placement">
            <option value="same-percent">Same %</option>
            <option value="new-scale">New price scale</option>
            <option value="new-pane">New pane</option>
          </select>
          <button type="button" class="btn btn--ghost" id="add-compare-btn">Add</button>
        </div>
        <div class="study-script-row" id="script-add-row" ${scripting ? "" : "hidden"}>
          <button type="button" class="btn btn--ghost" id="new-script-btn">Register ${scriptLabel} script…</button>
        </div>
      </div>
      <div class="popover__foot">${scripting
        ? `Native and ${scriptLabel} indicators share one list. Source stays in the local source library.`
        : "Native study calculations power this build. Register a script engine to enable custom indicators."}</div>
    </div>

    <div class="popover alert-popover" id="alert-popover" role="dialog" aria-label="Alerts" hidden>
      <div class="popover__head">
        <div>
          <div class="popover__title">Alerts</div>
          <div class="popover__sub">Host-level · shared by every chart and widget</div>
        </div>
        <button type="button" class="icon-btn icon-btn--small" id="close-alerts" aria-label="Close">${icon("close", 15)}</button>
      </div>
      <div class="popover__body">
        <div class="alert-toolbar">
          <button type="button" class="btn btn--ghost" id="new-price-alert-btn">Price alert…</button>
          <button type="button" class="btn btn--ghost" id="new-plot-alert-btn">Indicator alert…</button>
        </div>
        <div class="alert-list" id="active-alerts"></div>
        <div class="alert-history" id="alert-history"></div>
        <div class="alert-actions">
          <button type="button" class="btn btn--ghost" id="tick-btn">Push simulated tick</button>
        </div>
      </div>
    </div>

    <div class="modal" id="alert-dialog" role="dialog" aria-modal="true" aria-labelledby="alert-dialog-title" hidden>
      <div class="modal__scrim" data-close-alert-dialog></div>
      <div class="modal__card alert-dialog__card">
        <div class="modal__head">
          <div>
            <div class="modal__eyebrow">Host alert</div>
            <h2 id="alert-dialog-title">Create price alert</h2>
          </div>
          <button type="button" class="icon-btn" id="close-alert-dialog" aria-label="Close">${icon("close", 17)}</button>
        </div>
        <div class="alert-dialog__body">
          <label class="alert-field">Name <input id="alert-name" type="text" maxlength="60" placeholder="Alert name"></label>
          <div class="alert-dialog__scope" id="alert-dialog-scope"></div>
          <div class="alert-dialog__grid">
            <label class="alert-field">Condition
              <select id="alert-operator">
                <option value="crossesAbove">Crosses above</option>
                <option value="crossesBelow">Crosses below</option>
                <option value="crosses">Crosses either way</option>
              </select>
            </label>
            <label class="alert-field" id="alert-rhs-row">Compare to
              <select id="alert-rhs-mode">
                <option value="price">Live price</option>
                <option value="constant">Price level</option>
              </select>
            </label>
            <label class="alert-field" id="alert-threshold-row">Price
              <input id="alert-price" type="number" step="0.01" inputmode="decimal" placeholder="Price">
            </label>
            <label class="alert-field">Trigger
              <select id="alert-trigger">
                <option value="once">Once</option>
                <option value="oncePerBar">Once per bar</option>
                <option value="oncePerBarClose">Once per bar close</option>
                <option value="oncePerMinute">Once per minute</option>
              </select>
            </label>
            <label class="alert-field">Expires
              <input id="alert-expire" type="datetime-local">
            </label>
          </div>
          <p class="alert-dialog__error" id="alert-dialog-error" hidden></p>
        </div>
        <div class="alert-dialog__actions">
          <button type="button" class="btn btn--ghost" id="cancel-alert-dialog">Cancel</button>
          <button type="button" class="btn btn--primary" id="save-alert-dialog">Create alert</button>
        </div>
      </div>
    </div>

    <div class="modal" id="study-settings" role="dialog" aria-modal="true" aria-labelledby="study-settings-title" hidden>
      <div class="modal__scrim" data-close-study-settings></div>
      <div class="modal__card study-settings__card">
        <div class="modal__head">
          <div>
            <div class="modal__eyebrow">Indicator settings</div>
            <h2 id="study-settings-title">Study</h2>
          </div>
          <button type="button" class="icon-btn" id="close-study-settings" aria-label="Close">${icon("close", 17)}</button>
        </div>
        <div class="study-settings__body" id="study-settings-body"></div>
        <div class="study-settings__actions">
          <button type="button" class="btn btn--ghost" id="reset-study-settings">Reset</button>
          <div class="study-settings__actions-right">
            <button type="button" class="btn btn--ghost" id="cancel-study-settings">Cancel</button>
            <button type="button" class="btn btn--primary" id="apply-study-settings">Apply</button>
          </div>
        </div>
      </div>
    </div>

    <div class="modal" id="script-editor" role="dialog" aria-modal="true" aria-labelledby="script-editor-title" hidden>
      <div class="modal__scrim" data-close-script-editor></div>
      <div class="modal__card script-editor__card">
        <div class="modal__head">
          <div>
            <div class="modal__eyebrow">Custom indicator</div>
            <h2 id="script-editor-title">Register ${scriptLabel} script</h2>
          </div>
          <button type="button" class="icon-btn" id="close-script-editor" aria-label="Close">${icon("close", 17)}</button>
        </div>
        <div class="script-editor__body">
          <label class="script-editor__field">Name <input id="script-editor-name" type="text" maxlength="80" placeholder="My indicator" autocomplete="off"></label>
          <label class="script-editor__field">Source
            <textarea id="script-editor-source" spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off"></textarea>
          </label>
          <p class="script-editor__error" id="script-editor-error" hidden></p>
        </div>
        <div class="script-editor__actions">
          <button type="button" class="btn btn--ghost" id="cancel-script-editor">Cancel</button>
          <button type="button" class="btn btn--primary" id="save-script-editor">Register &amp; add</button>
        </div>
      </div>
    </div>

    <div class="modal" id="help-modal" role="dialog" aria-modal="true" aria-labelledby="help-title" hidden>
      <div class="modal__scrim" data-close-modal></div>
      <div class="modal__card shortcuts-modal__card">
        <div class="modal__head">
          <div>
            <div class="modal__eyebrow">Reference build</div>
            <h2 id="help-title">Keyboard shortcuts</h2>
          </div>
          <button type="button" class="icon-btn" id="close-help" aria-label="Close">${icon("close", 17)}</button>
        </div>
        <div class="shortcuts-toolbar">
          <label class="shortcuts-search">
            <span class="shortcuts-search__icon" aria-hidden="true">${icon("search", 15)}</span>
            <input id="shortcut-search" type="search" placeholder="Search shortcuts, areas, or keys" aria-label="Search keyboard shortcuts" autocomplete="off" spellcheck="false">
          </label>
          <span class="shortcuts-count" id="shortcut-count" aria-live="polite"></span>
        </div>
        <div class="shortcuts-list" id="shortcut-list"></div>
        <p class="modal__note">Typing a letter with the chart focused opens symbol search; typing a digit 1–9 opens interval entry. Both take precedence over single-key shortcuts. Use modifier shortcuts for other shell commands. Mouse gestures: drag to pan, scroll or pinch to zoom, drag the price axis to scale, double-click the plot to autoscale, and right-click for chart or drawing actions. Drawing copy/paste uses an in-app clipboard; chart image, data, and state use the system clipboard. Shortcuts are ignored while typing in a field.</p>
      </div>
    </div>

    <div class="toasts" id="toasts" aria-live="polite"></div>
  `;
  root.appendChild(app);

  const $ = (id) => app.querySelector(`#${id}`);
  const workspaceEl = $("workspace");
  const chartShell = app.querySelector(".chart-shell");
  const workspaceGrid = $("workspace-grid");
  const workspacePanel = $("workspace-panel");
  const workspaceButton = $("workspace-btn");
  const workspaceCount = $("workspace-count");
  const workspaceLayoutHint = $("workspace-layout-hint");
  const loading = $("chart-loading");
  const loadingLabel = $("loading-label");
  const popover = $("indicator-popover");
  const indicatorsBtn = $("indicators-btn");
  const studyCount = $("study-count");
  const scaleBtn = $("scale-btn");
  const themeBtn = $("theme-btn");
  const undoBtn = $("undo-btn");
  const redoBtn = $("redo-btn");
  const deleteBtn = $("delete-btn");
  const toolHint = $("tool-hint");
  const importBtn = $("import-btn");
  const exportBtn = $("export-btn");
  const drawingsFile = $("drawings-file");
  const stateFile = $("state-file");
  const replayBtn = $("replay-btn");
  const replayBar = $("replay-bar");
  const replayRange = $("replay-range");
  const replayTime = $("replay-time");
  const replayPlay = $("replay-play");
  const replaySpeed = $("replay-speed");
  const alertsBtn = $("alerts-btn");
  const alertPopover = $("alert-popover");
  const alertCount = $("alert-count");
  const activeAlerts = $("active-alerts");
  const alertHistory = $("alert-history");
  const alertDialog = $("alert-dialog");
  const alertDialogTitle = $("alert-dialog-title");
  const alertDialogScope = $("alert-dialog-scope");
  const alertNameInput = $("alert-name");
  const alertOperatorSelect = $("alert-operator");
  const alertRhsModeSelect = $("alert-rhs-mode");
  const alertRhsRow = $("alert-rhs-row");
  const alertThresholdRow = $("alert-threshold-row");
  const alertPriceInput = $("alert-price");
  const alertTriggerSelect = $("alert-trigger");
  const alertExpireInput = $("alert-expire");
  const alertDialogError = $("alert-dialog-error");
  const saveAlertButton = $("save-alert-dialog");
  const appearanceBtn = $("appearance-btn");
  const appearancePopover = $("appearance-popover");
  const appearanceInputs = [...app.querySelectorAll("[data-setting]")];
  const helpModal = $("help-modal");
  const shortcutSearch = $("shortcut-search");
  const shortcutList = $("shortcut-list");
  const shortcutCount = $("shortcut-count");
  const toasts = $("toasts");
  const symbolSelect = $("symbol-select");
  const chartTypeSelect = $("chart-type-select");
  const timeframeSelect = $("timeframe-select");
  const toolButtons = [...app.querySelectorAll("[data-tool]")];
  const studySelect = $("study-select");
  const addStudyBtn = $("add-study-btn");
  const compareSymbol = $("compare-symbol");
  const comparePlacement = $("compare-placement");
  const addCompareBtn = $("add-compare-btn");
  const activeStudies = $("active-studies");
  const newScriptBtn = $("new-script-btn");
  const scriptEditor = $("script-editor");
  const scriptEditorName = $("script-editor-name");
  const scriptEditorSource = $("script-editor-source");
  const scriptEditorError = $("script-editor-error");
  const studySettingsModal = $("study-settings");
  const studySettingsBody = $("study-settings-body");
  const studySettingsTitle = $("study-settings-title");
  const drawingStyle = $("drawing-style");
  const styleColor = $("style-color");
  const styleWidth = $("style-width");
  const styleDash = $("style-dash");
  const styleFill = $("style-fill");
  const styleOpacity = $("style-opacity");
  const styleText = $("style-text");
  const styleTextSize = $("style-text-size");
  const styleLocked = $("style-locked");
  const styleTextFields = [...app.querySelectorAll(".style-text-field")];

  let chart = null;
  let contextMenu = null;
  let workspace = null;
  let drawingSettings = null;
  let chartSettings = null;
  let alertProvider = null;
  let alertDialogState = null;
  const alertFeed = new MockFeed({ delay: 0 });
  const liveAlertBars = new Map();
  let alertRequestId = 0;
  async function loadAlertBars(symbol, parsed) {
    const page = await alertFeed.loadBars({
      symbol,
      timeframe: parsed,
      firstDataRequest: false,
      requestId: ++alertRequestId,
    });
    return page.bars;
  }
  const alertDataSource = {
    async load(symbol, timeframe) {
      const parsed = parseTimeframe(timeframe);
      if (!parsed) return [];
      const key = `${symbol}|${formatTimeframe(parsed)}`;
      const base = await loadAlertBars(symbol, parsed);
      const live = liveAlertBars.get(key) ?? [];
      const merged = new Map(base.map((bar) => [bar.t, bar]));
      for (const bar of live) merged.set(bar.t, bar);
      return [...merged.values()].sort((left, right) => left.t - right.t);
    },
  };
  const cellUi = new Map();
  const overlayNodes = [toolHint, drawingStyle, replayBar, loading];

  function ensureTimeframeGroup(label = "Custom") {
    if (!timeframeSelect) return null;
    let group = [...timeframeSelect.querySelectorAll("optgroup")].find((node) => node.label === label);
    if (!group) {
      group = document.createElement("optgroup");
      group.label = label;
      timeframeSelect.appendChild(group);
    }
    return group;
  }

  function addTimeframeOption(parent, timeframe, seen) {
    if (!parent) return;
    const key = formatTimeframe(timeframe);
    if (seen.has(key)) return;
    const option = document.createElement("option");
    option.value = key;
    option.textContent = timeframeOptionLabel(timeframe);
    parent.appendChild(option);
    seen.add(key);
  }

  function renderTimeframeOptions(source = chart) {
    if (!timeframeSelect) return;
    const config = source?.getTimeframeConfig?.();
    timeframeSelect.replaceChildren();
    const seen = new Set();
    if (!config) {
      if (source?.timeframe) addTimeframeOption(timeframeSelect, source.timeframe, seen);
      return;
    }
    const hasGroups = Boolean(config.groups?.length);
    const groups = hasGroups
      ? config.groups
      : [{ label: "", timeframes: config.supportedTimeframes }];
    for (const group of groups) {
      const parent = group.label ? document.createElement("optgroup") : timeframeSelect;
      if (group.label) parent.label = group.label;
      for (const timeframe of group.timeframes) addTimeframeOption(parent, timeframe, seen);
      if (parent !== timeframeSelect && parent.children.length) timeframeSelect.appendChild(parent);
    }
    const ungrouped = config.supportedTimeframes.filter((timeframe) => !seen.has(formatTimeframe(timeframe)));
    if (ungrouped.length) {
      const group = ensureTimeframeGroup("Other");
      for (const timeframe of ungrouped) addTimeframeOption(group, timeframe, seen);
    }
    if (source?.timeframe && !seen.has(formatTimeframe(source.timeframe))) {
      const parent = hasGroups ? ensureTimeframeGroup("Custom") : timeframeSelect;
      addTimeframeOption(parent, source.timeframe, seen);
    }
    if (
      config.allowCustomIntervals ||
      config.supportsTicks ||
      config.supportsVolumeBars ||
      config.supportsRangeBars
    ) {
      const option = document.createElement("option");
      option.value = "__custom__";
      option.textContent = "Custom…";
      (hasGroups ? ensureTimeframeGroup("Custom") : timeframeSelect).appendChild(option);
    }
  }

  function setTimeframeSelect(value) {
    const parsed = parseTimeframe(value);
    if (!parsed || !timeframeSelect) return;
    const key = formatTimeframe(parsed);
    if (![...timeframeSelect.options].some((option) => option.value === key)) {
      const seen = new Set([...timeframeSelect.options].map((option) => option.value));
      const parent = timeframeSelect.querySelector("optgroup")
        ? ensureTimeframeGroup("Custom")
        : timeframeSelect;
      addTimeframeOption(parent, parsed, seen);
    }
    timeframeSelect.value = key;
  }

  function timeframePromptExamples() {
    const config = chart?.getTimeframeConfig?.();
    const examples = [];
    if (config?.allowCustomIntervals) examples.push("7m", "45m", "3h", "2D", "2W", "6M");
    if (config?.supportsTicks) examples.push("tick:100");
    if (config?.supportsVolumeBars) examples.push("volume:100000");
    if (config?.supportsRangeBars) examples.push("range:0.5");
    return examples.length ? examples : ["7m", "45m", "3h", "2D", "2W", "6M"];
  }

  function readTimeframeSelect() {
    if (timeframeSelect.value === "__custom__") {
      const examples = timeframePromptExamples();
      const raw = typeof window.prompt === "function"
        ? window.prompt(`Custom timeframe — ${examples.join(", ")}`, examples[0])
        : null;
      const parsed = parseTimeframe(raw);
      if (!parsed) {
        toast(`Enter a timeframe like ${examples.slice(0, 6).join(", ")}`);
        setTimeframeSelect(chart?.timeframe ?? "1D");
        return null;
      }
      return parsed;
    }
    return parseTimeframe(timeframeSelect.value);
  }

  function updateScaleButton(mode) {
    const percentChart = chart?.chartType === "drawdown";
    scaleBtn.disabled = percentChart;
    scaleBtn.title = percentChart ? "Drawdowns use a percent-valued axis" : "Price scale: linear, log or percent";
    const label = percentChart ? "Percent" : scaleLabel(mode);
    scaleBtn.textContent = label;
    $("status-scale").textContent = label;
  }

  function updateStudyCount() {
    const count = chart?.getStudyEvaluations().length ?? 0;
    studyCount.textContent = String(count);
    studyCount.hidden = count === 0;
  }

  function studyInstanceLabel(evaluation, counts, seen) {
    const ordinal = (seen.get(evaluation.instance.type) ?? 0) + 1;
    seen.set(evaluation.instance.type, ordinal);
    return (counts.get(evaluation.instance.type) ?? 0) > 1
      ? `${evaluation.definition.name} ${ordinal}`
      : evaluation.definition.name;
  }

  function renderActiveStudies() {
    if (!activeStudies) return;
    const evaluations = chart?.getStudyEvaluations() ?? [];
    const counts = new Map();
    for (const evaluation of evaluations) {
      counts.set(evaluation.instance.type, (counts.get(evaluation.instance.type) ?? 0) + 1);
    }
    const seen = new Map();
    activeStudies.innerHTML = "";
    for (const evaluation of evaluations) {
      const compareSymbol = evaluation.instance.type === "compare"
        ? String(evaluation.instance.inputs.symbol ?? "")
        : "";
      const labelText = compareSymbol
        ? `Compare ${compareSymbol}`
        : studyInstanceLabel(evaluation, counts, seen);
      const row = document.createElement("div");
      row.className = "active-study";
      row.dataset.studyId = evaluation.instance.id;
      if (evaluation.error) row.classList.add("is-error");
      if (evaluation.warning) row.classList.add("is-warning");
      if (evaluation.instance.visible === false) row.classList.add("is-hidden");
      const label = document.createElement("span");
      label.className = "active-study__name";
      label.textContent = labelText;
      const pane = document.createElement("span");
      pane.className = "active-study__meta";
      const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
      const placement = evaluation.instance.type === "compare" && config.pane === "main" && chart?.scaleMode === "percent"
        ? "same %"
        : config.scale;
      pane.textContent = `${config.pane === "separate" ? "pane" : "main"} · ${placement}`;
      const settings = document.createElement("button");
      settings.type = "button";
      settings.className = "icon-btn icon-btn--small";
      settings.dataset.studySettings = evaluation.instance.id;
      settings.setAttribute("aria-label", `Settings for ${labelText}`);
      settings.innerHTML = icon("gear", 13);
      settings.addEventListener("click", () => openStudySettings(evaluation.instance.id));
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "icon-btn icon-btn--small";
      remove.dataset.studyRemove = evaluation.instance.id;
      remove.setAttribute("aria-label", `Remove ${labelText}`);
      remove.textContent = "×";
      remove.addEventListener("click", () => {
        chart?.removeStudy(evaluation.instance.id);
        renderActiveStudies();
        workspace?.scheduleSave();
      });
      row.append(label, pane, settings, remove);
      if (evaluation.error || evaluation.warning) {
        const error = document.createElement("span");
        error.className = "active-study__error";
        error.textContent = evaluation.error?.message ?? evaluation.warning?.message ?? "";
        row.append(error);
      }
      activeStudies.appendChild(row);
    }
    updateStudyCount();
    syncStudyAlertBindings();
  }

  let editingStudyId = null;

  function openStudySettings(id) {
    const evaluation = chart?.getStudyEvaluations().find((item) => item.instance.id === id);
    if (!evaluation) return;
    closeIndicators();
    editingStudyId = id;
    studySettingsTitle.textContent = evaluation.definition.name;
    buildStudySettingsForm({
      container: studySettingsBody,
      instance: evaluation.instance,
      definition: evaluation.definition,
      theme: chart.theme,
      paneLayout: chart.getPaneLayout(),
      evaluation,
    });
    studySettingsModal.hidden = false;
    $("close-study-settings").focus();
  }

  function closeStudySettings() {
    studySettingsModal.hidden = true;
    editingStudyId = null;
    $("indicators-btn").focus();
  }

  function openLatestStudySettings() {
    const evaluations = chart?.getStudyEvaluations() ?? [];
    const latest = evaluations[evaluations.length - 1];
    if (latest) openStudySettings(latest.instance.id);
    else toast("Add an indicator first");
  }

  function applyStudySettings() {
    if (!editingStudyId || !chart) return;
    const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === editingStudyId);
    if (!evaluation) return closeStudySettings();
    const form = readStudySettingsForm(studySettingsBody);
    if (form.errors.length) {
      toast(form.errors[0]);
      return;
    }
    chart.updateStudy(editingStudyId, form.inputs);
    const bandStudy = evaluation.definition.band === true;
    const warnings = chart.updateStudyConfig(editingStudyId, {
      visible: form.visible,
      pane: form.pane,
      scale: form.scale,
      ...(bandStudy ? { noScale: false } : {}),
      plots: form.plots,
      precision: form.precision,
      labelsOnPriceScale: form.labelsOnPriceScale,
      valuesInStatusLine: form.valuesInStatusLine,
      inputsInStatusLine: form.inputsInStatusLine,
    });
    if (form.pane === "main") chart.moveStudyToPane(editingStudyId, "main");
    if (form.moveTarget === "new-above") chart.moveStudyToNewPane(editingStudyId, "above");
    else if (form.moveTarget === "new-below") chart.moveStudyToNewPane(editingStudyId, "below");
    else if (form.moveTarget === "existing-above") chart.moveStudyToAdjacentPane(editingStudyId, "above");
    else if (form.moveTarget === "existing-below") chart.moveStudyToAdjacentPane(editingStudyId, "below");
    if (!bandStudy) {
      if (form.pinScale === "no-scale") chart.pinStudyScale(editingStudyId, null);
      else if (form.pinScale === "new-left") chart.createStudyScale(editingStudyId, "left", form.scale);
      else if (form.pinScale === "new-right") chart.createStudyScale(editingStudyId, "right", form.scale);
      else if (form.pinScale && form.pinScale !== "auto") chart.pinStudyScale(editingStudyId, form.pinScale);
    }
    renderActiveStudies();
    workspace?.scheduleSave();
    closeStudySettings();
    if (warnings.length) toast(warnings[0]);
    else toast("Settings applied");
  }

  function resetStudySettings() {
    if (!editingStudyId || !chart) return;
    const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === editingStudyId);
    if (!evaluation) return;
    buildStudySettingsForm({
      container: studySettingsBody,
      instance: evaluation.instance,
      definition: evaluation.definition,
      theme: chart.theme,
      useDefaults: true,
      paneLayout: chart.getPaneLayout(),
      evaluation,
    });
  }

  function selectedDrawing() {
    if (!chart?.selectedId) return null;
    return chart.drawings.find((drawing) => drawing.id === chart.selectedId) ?? null;
  }

  function renderDrawingStyle() {
    const drawing = selectedDrawing();
    if (!drawing) {
      drawingStyle.hidden = true;
      return;
    }
    const style = effectiveDrawingStyle(drawing);
    drawingStyle.hidden = false;
    styleColor.value = style.color?.startsWith("#") ? style.color : "#d7a45f";
    styleWidth.value = String(style.width);
    styleDash.value = style.dash;
    styleFill.value = style.fillColor?.startsWith("#") ? style.fillColor : "#7cc8d8";
    styleOpacity.value = String(style.fillOpacity);
    styleText.value = style.textColor?.startsWith("#") ? style.textColor : "#dce4e8";
    styleTextSize.value = String(style.textSize);
    styleLocked.checked = !!drawing.locked;
    const showText = drawing.type === "text" || drawing.type === "callout";
    for (const field of styleTextFields) field.hidden = !showText;
  }

  function applyDrawingStyle(patch) {
    const drawing = selectedDrawing();
    if (!drawing) return;
    chart.updateDrawing(drawing.id, patch);
    renderDrawingStyle();
  }

  function handleStyleInput() {
    const drawing = selectedDrawing();
    if (!drawing) return;
    applyDrawingStyle({
      style: {
        color: styleColor.value,
        width: Number(styleWidth.value),
        dash: styleDash.value,
        fillColor: styleFill.value,
        fillOpacity: Number(styleOpacity.value),
        textColor: styleText.value,
        textSize: Number(styleTextSize.value),
      },
    });
  }

  function updateStatus(data) {
    $("status-bars").textContent = `${data.bars.toLocaleString("en-US")} bars`;
    $("status-frame").textContent = data.frameMs < 1 ? "<1 ms" : `${data.frameMs.toFixed(1)} ms`;
    $("status-scale").textContent = scaleLabel(data.scaleMode);
    if (data.symbol) {
      $("status-bars").textContent = `${data.symbol} · ${timeframeLabel(data.timeframe)} · ${data.bars.toLocaleString("en-US")} bars`;
    }
    syncReplay(data.replay ?? null);
  }

  function setTheme(theme) {
    const safeTheme = THEME_ORDER.includes(theme) ? theme : "dark";
    app.dataset.theme = safeTheme;
    document.documentElement.style.colorScheme = safeTheme === "light" ? "light" : "dark";
    const themeIcon =
      safeTheme === "dark" ? "sun" : "moon";
    themeBtn.innerHTML = icon(themeIcon, 17);
    const next = THEME_ORDER[(THEME_ORDER.indexOf(safeTheme) + 1) % THEME_ORDER.length];
    themeBtn.setAttribute("aria-label", `Theme: ${THEME_LABELS[safeTheme]}. Switch to ${THEME_LABELS[next]}`);
    safeStorageSet("meridian:theme", safeTheme);
    if (workspace) {
      for (const cell of workspace.cells) cell.chart?.setTheme(safeTheme);
    } else {
      chart?.setTheme(safeTheme);
    }
  }

  function toast(message) {
    const node = document.createElement("div");
    node.className = "toast";
    node.textContent = message;
    toasts.appendChild(node);
    requestAnimationFrame(() => node.classList.add("is-visible"));
    setTimeout(() => {
      node.classList.remove("is-visible");
      setTimeout(() => node.remove(), 220);
    }, 2200);
  }

  let replayTimer = null;
  let replayPlaying = false;

  function replayInterval() {
    return Math.max(80, 420 / Number(replaySpeed.value || 1));
  }

  function stopReplayTimer() {
    if (replayTimer) clearInterval(replayTimer);
    replayTimer = null;
  }

  function syncReplay(snapshot) {
    if (!snapshot) {
      replayBar.hidden = true;
      replayBtn.setAttribute("aria-pressed", "false");
      stopReplayTimer();
      replayPlaying = false;
      return;
    }
    replayBar.hidden = false;
    replayBtn.setAttribute("aria-pressed", "true");
    replayRange.max = String(Math.max(0, snapshot.length - 1));
    if (document.activeElement !== replayRange) replayRange.value = String(snapshot.cursor);
    replayPlay.textContent = replayPlaying ? "Pause" : "Play";
    replayTime.textContent = snapshot.time == null ? "—" : new Date(snapshot.time).toISOString().slice(0, 10);
  }

  function startReplay() {
    if (!chart.store.length) return;
    const snapshot = chart.startReplay(Math.max(0, chart.store.length - 80));
    replayPlaying = false;
    syncReplay(snapshot);
    toast("Replay mode: use the cursor or play controls");
  }

  function toggleReplayPlay() {
    if (!chart.getReplay()) startReplay();
    if (!chart.getReplay()) return;
    replayPlaying = !replayPlaying;
    stopReplayTimer();
    if (replayPlaying) {
      replayTimer = setInterval(() => {
        const snapshot = chart.stepReplay(1);
        syncReplay(snapshot);
        if (!snapshot || snapshot.atEnd) {
          replayPlaying = false;
          stopReplayTimer();
          syncReplay(chart.getReplay());
        }
      }, replayInterval());
    }
    syncReplay(chart.getReplay());
  }

  function exitReplay() {
    stopReplayTimer();
    replayPlaying = false;
    chart.stopReplay();
    syncReplay(null);
  }

  function operatorLabel(operator) {
    if (operator === "crossesAbove") return "crosses above";
    if (operator === "crossesBelow") return "crosses below";
    return "crosses";
  }

  function triggerLabel(trigger) {
    if (trigger === "oncePerBar") return "once per bar";
    if (trigger === "oncePerBarClose") return "once per bar close";
    if (trigger === "oncePerMinute") return "once per minute";
    return "once";
  }

  function operandText(operand) {
    if (!operand) return "—";
    if (operand.kind === "price") return "price";
    if (operand.kind === "constant") return Number(operand.value).toFixed(2);
    return `${operand.studyName} · ${operand.plotId}`;
  }

  function alertStatus(definition) {
    if (definition.stale) return "stale";
    if (!definition.enabled) return "disabled";
    if (definition.expireAt != null && definition.expireAt <= Date.now()) return "expired";
    if (definition.trigger === "once" && definition.lastTriggeredAt != null) return "triggered";
    return "armed";
  }

  function activeAlertCount() {
    if (!alertProvider) return 0;
    return alertProvider.list().filter((definition) => {
      const status = alertStatus(definition);
      return status === "armed";
    }).length;
  }

  function renderAlerts() {
    if (!activeAlerts) return;
    const definitions = alertProvider?.list() ?? [];
    const history = alertProvider?.history() ?? [];
    alertCount.textContent = String(activeAlertCount());
    activeAlerts.innerHTML = "";
    if (!definitions.length) {
      const empty = document.createElement("p");
      empty.className = "alert-empty";
      empty.textContent = "No alerts yet. Create a price alert or right-click an indicator.";
      activeAlerts.appendChild(empty);
    }
    for (const definition of definitions) {
      const status = alertStatus(definition);
      const row = document.createElement("div");
      row.className = "alert-row";
      row.dataset.alertId = definition.id;
      row.dataset.alertStatus = status;
      if (status !== "armed") row.classList.add(`is-${status}`);
      const body = document.createElement("div");
      body.className = "alert-row__body";
      const name = document.createElement("span");
      name.className = "alert-row__name";
      name.textContent = definition.name;
      const meta = document.createElement("span");
      meta.className = "alert-row__meta";
      const scope = definition.alertType === "price"
        ? definition.symbol
        : `${definition.symbol} · ${definition.timeframe ?? "—"}`;
      meta.textContent = `${scope} · ${definition.alertType === "price" ? "price line" : "marker"} · ${triggerLabel(definition.trigger)}`;
      const condition = document.createElement("span");
      condition.className = "alert-row__condition";
      condition.textContent = `${operandText(definition.lhs)} ${operatorLabel(definition.operator)} ${operandText(definition.rhs)}`;
      body.append(name, meta, condition);
      if (definition.error) {
        const error = document.createElement("span");
        error.className = "alert-row__error";
        error.textContent = definition.error;
        body.appendChild(error);
      }
      const stateBadge = document.createElement("span");
      stateBadge.className = "alert-row__state";
      stateBadge.textContent = status;
      const actions = document.createElement("div");
      actions.className = "alert-row__actions";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "btn btn--ghost alert-edit";
      edit.textContent = "Edit";
      edit.addEventListener("click", () => openEditAlert(definition));
      actions.appendChild(edit);
      if (status === "triggered" || status === "disabled" || status === "stale") {
        const rearm = document.createElement("button");
        rearm.type = "button";
        rearm.className = "btn btn--ghost alert-rearm";
        rearm.textContent = "Re-arm";
        rearm.addEventListener("click", async () => {
          await alertProvider?.rearm?.(definition.id);
          renderAlerts();
        });
        actions.appendChild(rearm);
      }
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "icon-btn icon-btn--small alert-delete";
      remove.setAttribute("aria-label", `Delete ${definition.name}`);
      remove.textContent = "×";
      remove.addEventListener("click", async () => {
        await alertProvider?.delete(definition.id);
        renderAlerts();
      });
      actions.appendChild(remove);
      row.append(body, stateBadge, actions);
      activeAlerts.appendChild(row);
    }
    alertHistory.innerHTML = "";
    if (history.length) {
      const heading = document.createElement("div");
      heading.className = "alert-history__title";
      heading.textContent = "Recent triggers";
      alertHistory.appendChild(heading);
    }
    for (const event of history.slice(-8).reverse()) {
      const item = document.createElement("div");
      item.className = "alert-history__item";
      item.dataset.alertEventId = event.id;
      item.textContent = `${new Date(event.triggeredAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · ${event.message}`;
      alertHistory.appendChild(item);
    }
  }

  function positionPopover(popover, trigger) {
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(360, window.innerWidth - 24);
    popover.style.width = `${width}px`;
    popover.style.left = `${Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12))}px`;
    popover.style.top = `${rect.bottom + 8}px`;
  }

  function openAlertManager() {
    if (!alertProvider) return;
    positionPopover(alertPopover, alertsBtn);
    alertPopover.hidden = false;
    alertsBtn.setAttribute("aria-expanded", "true");
    renderAlerts();
    document.addEventListener("pointerdown", onAlertOutside, true);
  }

  function closeAlerts() {
    alertPopover.hidden = true;
    alertsBtn.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", onAlertOutside, true);
  }

  function onAlertOutside(event) {
    if (alertPopover.contains(event.target) || alertsBtn.contains(event.target)) return;
    closeAlerts();
  }

  function toLocalDateTime(timestamp) {
    if (timestamp == null || !Number.isFinite(timestamp)) return "";
    const date = new Date(timestamp);
    const pad = (value) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function fromLocalDateTime(value) {
    if (!value) return null;
    const parsed = new Date(value).getTime();
    return Number.isFinite(parsed) ? parsed : null;
  }

  function showAlertDialogError(message) {
    alertDialogError.textContent = message ?? "";
    alertDialogError.hidden = !message;
  }

  function syncAlertDialogFields() {
    if (!alertDialogState) return;
    const isPlot = alertDialogState.alertType === "plot";
    alertRhsRow.hidden = !isPlot;
    alertThresholdRow.hidden = isPlot && alertDialogState.rhsMode === "price";
    alertRhsModeSelect.value = alertDialogState.rhsMode ?? "constant";
    alertDialogScope.textContent = isPlot
      ? `${alertDialogState.symbol} · ${alertDialogState.timeframe} · ${alertDialogState.studyLabel}`
      : `${alertDialogState.symbol} · price-only (shared across intervals)`;
  }

  function openAlertDialog(config) {
    alertDialogState = config;
    showAlertDialogError("");
    alertDialogTitle.textContent = config.mode === "edit" ? "Edit alert" : config.alertType === "plot" ? "Create indicator alert" : "Create price alert";
    saveAlertButton.textContent = config.mode === "edit" ? "Update alert" : "Create alert";
    alertNameInput.value = config.name ?? "";
    alertOperatorSelect.value = config.operator ?? "crossesAbove";
    alertTriggerSelect.value = config.trigger ?? "once";
    alertPriceInput.value = config.price != null && Number.isFinite(config.price)
      ? String(Number(Number(config.price).toFixed(6)))
      : "";
    alertExpireInput.value = toLocalDateTime(config.expireAt);
    syncAlertDialogFields();
    alertDialog.hidden = false;
    alertNameInput.focus();
  }

  function openPriceAlertDialog(prefill = {}) {
    if (!alertProvider || !chart) return;
    const price = prefill.price != null && Number.isFinite(prefill.price)
      ? prefill.price
      : chart.store.last()?.c ?? 0;
    openAlertDialog({
      mode: "create",
      alertType: "price",
      symbol: prefill.symbol ?? chart.symbol,
      name: prefill.name ?? `${prefill.symbol ?? chart.symbol} price alert`,
      price,
      operator: prefill.operator ?? "crossesAbove",
      trigger: prefill.trigger ?? "once",
    });
  }

  function openPlotAlertDialog(prefill = {}) {
    if (!alertProvider || !chart) return;
    let descriptor = null;
    if (prefill.studyInstanceId) {
      descriptor = chart.getStudyAlertDescriptor(prefill.studyInstanceId);
    } else {
      const evaluation = chart.getStudyEvaluations()[0];
      if (evaluation) descriptor = chart.getStudyAlertDescriptor(evaluation.instance.id);
    }
    if (!descriptor) {
      toast("Add an indicator before creating a plot alert");
      return;
    }
    if (!descriptor.plots.length) {
      toast("This indicator has no numeric plot outputs to alert on");
      return;
    }
    const plotId = prefill.plotId
      ?? descriptor.plots.find((plot) => plot.visible)?.id
      ?? descriptor.plots[0]?.id
      ?? null;
    const operand = plotId ? chart.createStudyPlotOperand(descriptor.instanceId, plotId) : null;
    if (!operand) {
      toast("That indicator plot is unavailable");
      return;
    }
    openAlertDialog({
      mode: "create",
      alertType: "plot",
      symbol: chart.symbol,
      timeframe: formatTimeframe(chart.timeframe),
      studyInstanceId: descriptor.instanceId,
      studyLabel: descriptor.studyName,
      operand,
      name: `${descriptor.studyName} alert`,
      price: chart.store.last()?.c ?? 0,
      rhsMode: "price",
      operator: "crossesAbove",
      trigger: "once",
    });
  }

  function openEditAlert(definition) {
    if (!alertProvider) return;
    const isPlot = definition.alertType === "plot";
    const operand = definition.lhs.kind === "studyPlot"
      ? definition.lhs
      : definition.rhs.kind === "studyPlot"
        ? definition.rhs
        : null;
    openAlertDialog({
      mode: "edit",
      id: definition.id,
      alertType: definition.alertType,
      symbol: definition.symbol,
      timeframe: definition.timeframe,
      studyLabel: operand?.studyName ?? definition.name,
      operand,
      name: definition.name,
      operator: definition.operator,
      trigger: definition.trigger,
      price: definition.rhs.kind === "constant"
        ? definition.rhs.value
        : definition.lhs.kind === "constant"
          ? definition.lhs.value
          : chart?.store.last()?.c ?? 0,
      rhsMode: isPlot
        ? definition.rhs.kind === "price" ? "price" : "constant"
        : "constant",
      expireAt: definition.expireAt,
      definition,
    });
  }

  async function saveAlertDialog() {
    if (!alertProvider || !alertDialogState) return;
    const state = alertDialogState;
    const name = alertNameInput.value.trim();
    if (!name) {
      showAlertDialogError("Enter an alert name.");
      return;
    }
    const operator = alertOperatorSelect.value;
    const trigger = alertTriggerSelect.value;
    const expireAt = fromLocalDateTime(alertExpireInput.value);
    const price = Number(alertPriceInput.value);
    try {
      if (state.alertType === "price") {
        if (!Number.isFinite(price)) {
          showAlertDialogError("Enter a valid price level.");
          return;
        }
        const input = {
          name,
          symbol: state.symbol,
          alertType: "price",
          display: "priceLine",
          lhs: { kind: "price" },
          rhs: { kind: "constant", value: price },
          operator,
          trigger,
          enabled: true,
          ...(expireAt != null ? { expireAt } : {}),
        };
        if (state.mode === "edit" && state.id) await alertProvider.update(state.id, input);
        else await alertProvider.create(input);
      } else {
        const rhsMode = alertRhsModeSelect.value;
        if (rhsMode === "constant" && !Number.isFinite(price)) {
          showAlertDialogError("Enter a valid price level.");
          return;
        }
        const input = {
          name,
          symbol: state.symbol,
          timeframe: state.timeframe,
          alertType: "plot",
          display: "marker",
          lhs: state.operand,
          rhs: rhsMode === "price" ? { kind: "price" } : { kind: "constant", value: price },
          operator,
          trigger,
          enabled: true,
          ...(expireAt != null ? { expireAt } : {}),
        };
        if (state.mode === "edit" && state.id) await alertProvider.update(state.id, input);
        else await alertProvider.create(input);
      }
      alertDialog.hidden = true;
      alertDialogState = null;
      renderAlerts();
      toast(state.mode === "edit" ? "Alert updated" : "Alert created");
    } catch (error) {
      showAlertDialogError(error instanceof Error ? error.message : String(error));
    }
  }

  function closeAlertDialog() {
    alertDialog.hidden = true;
    alertDialogState = null;
    showAlertDialogError("");
  }

  async function pushAlertTick({ symbol = chart?.symbol, timeframe = chart ? formatTimeframe(chart.timeframe) : "1m", close = null } = {}) {
    const parsed = parseTimeframe(timeframe);
    if (!parsed || !symbol) return null;
    const key = `${symbol}|${formatTimeframe(parsed)}`;
    const live = liveAlertBars.get(key) ?? [];
    const base = await loadAlertBars(symbol, parsed);
    const last = live[live.length - 1] ?? base[base.length - 1];
    if (!last) return null;
    const next = nextStreamingBar(last);
    const closeValue = Number.isFinite(close) ? close : next.c;
    const step = timeframeStepMs(parsed) ?? 86_400_000;
    const bar = {
      ...next,
      t: last.t + step,
      c: closeValue,
      h: Math.max(next.o, closeValue) + Math.abs(next.o) * 0.0005,
      l: Math.min(next.o, closeValue) - Math.abs(next.o) * 0.0005,
    };
    liveAlertBars.set(key, [...live, bar]);
    if (
      chart &&
      chart.symbol === symbol &&
      formatTimeframe(chart.timeframe) === formatTimeframe(parsed)
    ) {
      chart.pushBar(bar);
    }
    return bar;
  }

  async function pushSimulatedAlertTick() {
    if (!alertProvider) return;
    const timeframe = chart ? formatTimeframe(chart.timeframe) : "1m";
    await pushAlertTick({ timeframe });
    if (timeframe !== "1m") await pushAlertTick({ timeframe: "1m" });
    await alertProvider.evaluateNow();
    renderAlerts();
    toast("Simulated tick pushed");
  }

  function syncStudyAlertBindings() {
    if (!alertProvider || !workspace) return;
    const bindings = [];
    for (const cell of workspace.cells) {
      const cellChart = cell.chart;
      if (!cellChart) continue;
      bindings.push(...cellChart.getStudyAlertBindings());
    }
    void alertProvider.reconcileStudies(bindings);
  }

  function appearanceColor(key) {
    const settings = chart.getSettings().appearance;
    const value = settings[key];
    if (typeof value === "string" && value.startsWith("#")) return value;
    const theme = chart.theme;
    switch (key) {
      case "background": return theme.bg;
      case "axisBackground": return theme.axis;
      case "gridColor": return theme.grid;
      case "axisTextColor": return theme.muted;
      case "axisLineColor": return theme.separator;
      case "candleUp": return theme.candleUp ?? theme.up;
      case "candleDown": return theme.candleDown ?? theme.down;
      case "wickUp": return theme.wickUp ?? theme.up;
      case "wickDown": return theme.wickDown ?? theme.down;
      case "crosshairColor": return theme.crosshair;
      case "lastPriceColor": return theme.accent;
      default: return "#000000";
    }
  }

  function renderAppearance() {
    if (!chart) return;
    const settings = chart.getSettings();
    for (const input of appearanceInputs) {
      const key = input.dataset.setting;
      if (input.type === "color") input.value = appearanceColor(key);
      else if (input.type === "checkbox") input.checked = !!settings.appearance[key] || !!settings.interaction[key];
      else if (input.type === "range") input.value = String(settings.appearance[key] ?? 1);
      else input.value = settings.appearance[key] ?? settings.interaction[key] ?? input.value;
    }
  }

  function openAppearance() {
    positionPopover(appearancePopover, appearanceBtn);
    appearancePopover.hidden = false;
    appearanceBtn.setAttribute("aria-expanded", "true");
    renderAppearance();
    document.addEventListener("pointerdown", onAppearanceOutside, true);
  }

  function closeAppearance() {
    appearancePopover.hidden = true;
    appearanceBtn.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", onAppearanceOutside, true);
  }

  function onAppearanceOutside(event) {
    if (appearancePopover.contains(event.target) || appearanceBtn.contains(event.target)) return;
    closeAppearance();
  }

  function applyAppearance(input) {
    const key = input.dataset.setting;
    if (!key) return;
    if (key === "wheelMode") {
      chart.setSettings({ interaction: { wheelMode: input.value } });
      return;
    }
    const appearance = {};
    if (input.type === "checkbox") appearance[key] = input.checked;
    else if (input.type === "range") appearance[key] = Number(input.value);
    else appearance[key] = input.value;
    chart.setSettings({ appearance });
    renderAppearance();
  }

  function openIndicators() {
    const rect = indicatorsBtn.getBoundingClientRect();
    popover.hidden = false;
    indicatorsBtn.setAttribute("aria-expanded", "true");
    const width = Math.min(300, window.innerWidth - 24);
    popover.style.width = `${width}px`;
    popover.style.left = `${Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12))}px`;
    popover.style.top = `${rect.bottom + 8}px`;
    document.addEventListener("pointerdown", onOutsidePointer, true);
  }

  function closeIndicators() {
    popover.hidden = true;
    indicatorsBtn.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", onOutsidePointer, true);
  }

  function onOutsidePointer(event) {
    if (popover.contains(event.target) || indicatorsBtn.contains(event.target)) return;
    closeIndicators();
  }

  function scriptTemplate() {
    return `//@version=6
indicator("My indicator", overlay=true)

plot(close, "Close")
`;
  }

  let scriptEditorReturnFocus = null;

  function openScriptEditor() {
    if (!scripting) {
      toast("No script engine is registered in this build");
      return;
    }
    closeIndicators();
    scriptEditorReturnFocus = document.activeElement;
    scriptEditorName.value = "";
    scriptEditorSource.value = scriptTemplate();
    scriptEditorError.hidden = true;
    scriptEditorError.textContent = "";
    scriptEditor.hidden = false;
    scriptEditorSource.focus();
    scriptEditorSource.setSelectionRange(0, 0);
  }

  function closeScriptEditor() {
    scriptEditor.hidden = true;
    scriptEditorError.hidden = true;
    const returnFocus = scriptEditorReturnFocus;
    scriptEditorReturnFocus = null;
    if (returnFocus && typeof returnFocus.focus === "function") returnFocus.focus();
    else indicatorsBtn.focus();
  }

  async function saveScriptEditor() {
    if (!scripting || !chart) return;
    const source = scriptEditorSource.value.trim();
    if (!source) {
      scriptEditorError.textContent = "Paste a Pine Script source first.";
      scriptEditorError.hidden = false;
      scriptEditorSource.focus();
      return;
    }
    const name = scriptEditorName.value.trim();
    const scriptId = scripting.newScriptId?.({ name, source })
      ?? `${scripting.engine ?? "script"}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const saveButton = $("save-script-editor");
    saveButton.disabled = true;
    scriptEditorError.hidden = true;
    try {
      const registered = await scripting.registerSource({ scriptId, name, source });
      const reference = {
        engine: scripting.engine ?? "pine",
        scriptId,
        ...(registered?.revision ? { revision: registered.revision } : {}),
      };
      await chart.addScriptStudy({ reference });
      renderActiveStudies();
      workspace?.scheduleSave();
      closeScriptEditor();
      toast(`Added ${name || "custom script"}`);
    } catch (error) {
      scriptEditorError.textContent = error instanceof Error ? error.message : String(error);
      scriptEditorError.hidden = false;
    } finally {
      saveButton.disabled = false;
    }
  }

  let helpReturnFocus = null;

  function shortcutHaystack(definition, areaLabel) {
    return [
      definition.label,
      definition.description ?? "",
      areaLabel,
      ...definition.keys,
      ...definition.keys.map((key) => formatShortcut(key, PLATFORM)),
    ].join(" ").toLowerCase();
  }

  function renderShortcuts(query = "") {
    if (!shortcutList) return;
    const groups = groupShortcuts();
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    let total = 0;
    shortcutList.innerHTML = "";
    for (const group of groups) {
      const matches = group.items.filter((definition) =>
        terms.every((term) => shortcutHaystack(definition, group.label).includes(term)),
      );
      total += group.items.length;
      shown += matches.length;
      if (!matches.length) continue;
      const section = document.createElement("section");
      section.className = "shortcut-group";
      const title = document.createElement("h3");
      title.className = "shortcut-group__title";
      title.textContent = group.label;
      section.appendChild(title);
      for (const definition of matches) {
        const row = document.createElement("div");
        row.className = "shortcut-row";
        row.dataset.shortcutId = definition.id;
        const copy = document.createElement("span");
        copy.className = "shortcut-row__copy";
        const label = document.createElement("span");
        label.className = "shortcut-row__label";
        label.textContent = definition.label;
        copy.appendChild(label);
        if (definition.description) {
          const description = document.createElement("span");
          description.className = "shortcut-row__description";
          description.textContent = definition.description;
          copy.appendChild(description);
        }
        const keys = document.createElement("span");
        keys.className = "shortcut-row__keys";
        definition.keys.forEach((key, index) => {
          if (index > 0) {
            const or = document.createElement("span");
            or.className = "shortcut-row__or";
            or.textContent = "or";
            keys.appendChild(or);
          }
          const kbd = document.createElement("kbd");
          kbd.textContent = formatShortcut(key, PLATFORM);
          keys.appendChild(kbd);
        });
        row.append(copy, keys);
        section.appendChild(row);
      }
      shortcutList.appendChild(section);
    }
    if (!shown) {
      const empty = document.createElement("p");
      empty.className = "shortcuts-empty";
      empty.textContent = "No shortcuts match that search.";
      shortcutList.appendChild(empty);
    }
    if (shortcutCount) shortcutCount.textContent = `${shown} of ${total}`;
  }

  function openHelp() {
    helpReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (shortcutSearch) shortcutSearch.value = "";
    renderShortcuts("");
    helpModal.hidden = false;
    requestAnimationFrame(() => shortcutSearch?.focus());
  }

  function closeHelp() {
    helpModal.hidden = true;
    const target = helpReturnFocus?.isConnected ? helpReturnFocus : $("help-btn");
    helpReturnFocus = null;
    target?.focus({ preventScroll: true });
  }

  function cellUiFor(cell) {
    let ui = cellUi.get(cell.id);
    if (!ui) {
      ui = {};
      cellUi.set(cell.id, ui);
    }
    return ui;
  }

  function isActiveCell(cell) {
    return !!chart && (workspace ? workspace.getChart(cell.id) === chart : cell.chart === chart);
  }

  function setSymbolControl(symbol) {
    if (!symbol) return;
    if (![...symbolSelect.options].some((option) => option.value === symbol)) {
      const option = document.createElement("option");
      option.value = symbol;
      option.textContent = symbol;
      symbolSelect.appendChild(option);
    }
    symbolSelect.value = symbol;
  }

  function applyToolUi(tool) {
    toolButtons.forEach((button) => button.classList.toggle("is-active", button.dataset.tool === tool));
    const definition = TOOL_META.find((item) => item.id === tool);
    const isCursor = tool === "cursor";
    toolHint.hidden = isCursor;
    if (!isCursor) {
      const label = definition?.label ?? "Drawing";
      const anchors = definition?.anchors ?? 2;
      toolHint.textContent = definition?.variable
        ? `${label}: click points · Enter or double-click to finish · Esc to cancel`
        : definition?.requiresText && anchors === 1
          ? `${label}: click to place · Esc to cancel`
          : `${label}: click ${anchors} point${anchors === 1 ? "" : "s"} · Esc to cancel`;
    }
  }

  function syncShellToActive(cell) {
    if (!cell?.chart) return;
    const previousChart = chart;
    chart = cell.chart;
    window.__chart = chart;
    if (cell.element) {
      for (const node of overlayNodes) cell.element.appendChild(node);
    }
    setSymbolControl(chart.symbol);
    renderTimeframeOptions(chart);
    setTimeframeSelect(chart.timeframe);
    chartTypeSelect.value = chart.chartType;
    updateScaleButton(chart.scaleMode);
    renderActiveStudies();
    if (drawingSettings) drawingSettings.chart = chart;
    drawingSettings?.render();
    if (chartSettings?.isOpen) chartSettings.close();
    undoBtn.disabled = !chart.history.canUndo;
    redoBtn.disabled = !chart.history.canRedo;
    deleteBtn.disabled = !chart.selectedId;
    applyToolUi(chart.tool);
    loadingLabel.textContent = `Loading ${chart.symbol} · ${timeframeLabel(chart.timeframe)}`;
    loading.classList.toggle("is-hidden", !cellUiFor(cell).loading);
    renderAlerts();
    stopReplayTimer();
    replayPlaying = false;
    syncReplay(chart.getReplay());
    $("status-bars").textContent = `${chart.symbol} · ${timeframeLabel(chart.timeframe)} · ${chart.store.length.toLocaleString("en-US")} bars`;
    if (previousChart && previousChart !== chart && !studySettingsModal.hidden) {
      studySettingsModal.hidden = true;
    }
  }

  function chartOptionsForCell(cell) {
    const scriptEngine = scripting?.createEngine?.() ?? null;
    const studyWorker = deterministic
      ? null
      : createWorkerFromSource(globalThis.__ATLAS_STUDY_WORKER_SOURCE__);
    // The normal reference page is a real provider feed. Playwright and
    // `?static` use the deterministic MockFeed so screenshots stay stable.
    return {
      symbol: cell.symbol,
      timeframe: cell.timeframe,
      chartType: cell.chartType,
      chartTypeOptions: cell.chartTypeOptions,
      theme: app.dataset.theme || savedTheme,
      settings: cell.settings,
      studyInstances: cell.studyInstances,
      paneLayout: cell.paneLayout,
      alertProvider,
      feed: deterministic ? staticFeed : liveFeed,
      ...(scriptEngine ? { scriptEngines: [scriptEngine] } : {}),
      ...(studyWorker ? { studyWorker } : {}),
      persistence: { key: cell.id === "cell-1" ? "meridian:drawings:v1" : `meridian:drawings:v1:${cell.id}` },
      onTextRequest: (tool) => {
        const fallback = tool === "text" ? "Text" : "Note";
        if (typeof window.prompt !== "function") return fallback;
        return window.prompt(tool === "text" ? "Text label" : "Callout label", fallback);
      },
      onStatus: (data) => {
        cellUiFor(cell).status = data;
        if (isActiveCell(cell)) updateStatus(data);
      },
      onLoading: ({ loading: isLoading, symbol, timeframe }) => {
        cellUiFor(cell).loading = isLoading;
        if (!isActiveCell(cell)) return;
        loadingLabel.textContent = `Loading ${symbol} · ${timeframeLabel(timeframe)}`;
        loading.classList.toggle("is-hidden", !isLoading);
      },
      onHistory: ({ canUndo, canRedo }) => {
        cellUiFor(cell).history = { canUndo, canRedo };
        if (!isActiveCell(cell)) return;
        undoBtn.disabled = !canUndo;
        redoBtn.disabled = !canRedo;
      },
      onSelection: ({ hasSelection }) => {
        cellUiFor(cell).hasSelection = hasSelection;
        if (!isActiveCell(cell)) return;
        deleteBtn.disabled = !hasSelection;
        drawingSettings?.render();
      },
      onDrawingSettings: ({ id, type }) => {
        if (!isActiveCell(cell)) return;
        drawingSettings?.open(id, type === "text" || type === "callout" ? "text" : "style");
      },
      onStudySettings: ({ id }) => {
        if (!isActiveCell(cell)) return;
        openStudySettings(id);
      },
      onStudyModel: () => {
        if (isActiveCell(cell)) renderActiveStudies();
      },
      onStudies: () => {
        if (isActiveCell(cell)) renderActiveStudies();
      },
      onTool: (tool) => {
        cellUiFor(cell).tool = tool;
        if (!isActiveCell(cell)) return;
        applyToolUi(tool);
        drawingSettings?.render();
      },
      onScale: (mode) => {
        cellUiFor(cell).scaleMode = mode;
        if (isActiveCell(cell)) updateScaleButton(mode);
      },
      onSymbol: ({ symbol, timeframe }) => {
        if (!isActiveCell(cell)) return;
        setSymbolControl(symbol);
        renderTimeframeOptions(chart);
        setTimeframeSelect(timeframe);
        $("status-bars").textContent = `${symbol} · ${timeframeLabel(timeframe)}`;
        syncStudyAlertBindings();
      },
      onTimeframeConfig: ({ symbol, timeframe, reason }) => {
        if (!isActiveCell(cell)) return;
        renderTimeframeOptions(chart);
        setTimeframeSelect(timeframe);
        if (reason) toast(reason);
        drawingSettings?.render();
        $("status-bars").textContent = `${symbol} · ${timeframeLabel(timeframe)}`;
        syncStudyAlertBindings();
      },
      onChartType: (chartType) => {
        if (!isActiveCell(cell)) return;
        chartTypeSelect.value = chartType;
        updateScaleButton(chart?.scaleMode ?? "linear");
      },
      onError: (error) => {
        if (isActiveCell(cell)) {
          toast(error instanceof Error && error.message ? error.message : "Could not load data");
        }
      },
    };
  }

  alertProvider = getSharedLocalAlertProvider({
    dataSource: alertDataSource,
    resolveStudyPlot: createStudyPlotResolver(),
    pollMs: 1_500,
    priceTimeframe: "1m",
  });
  alertProvider.subscribe(() => {
    renderAlerts();
    alertCount.textContent = String(activeAlertCount());
  });
  alertProvider.subscribeEvents((event) => {
    toast(`Alert: ${event.message}`);
    renderAlerts();
  });
  window.__alertProvider = alertProvider;
  window.__alerts = {
    provider: alertProvider,
    list: () => alertProvider.list(),
    history: () => alertProvider.history(),
    evaluate: () => alertProvider.evaluateNow(),
    pushTick: async (options = {}) => {
      const bar = await pushAlertTick(options);
      await alertProvider.evaluateNow();
      renderAlerts();
      return bar;
    },
    openCreatePrice: () => openPriceAlertDialog(),
    openCreatePlot: (studyInstanceId, plotId) => openPlotAlertDialog({ studyInstanceId, plotId }),
    syncStudies: () => syncStudyAlertBindings(),
    last: async (symbol, timeframe) => {
      const bars = await alertDataSource.load(symbol, timeframe);
      return bars[bars.length - 1] ?? null;
    },
  };

  workspace = mountWorkspace({
    grid: workspaceGrid,
    panel: workspacePanel,
    workspaceEl,
    layouts: $("workspace-layouts"),
    syncList: $("workspace-sync"),
    flexRow: $("workspace-flex-row"),
    flexCount: $("workspace-flex-count"),
    activeSummary: $("workspace-active"),
    cellList: $("workspace-cell-list"),
    toggleButton: workspaceButton,
    closeButton: $("close-workspace"),
    count: workspaceCount,
    defaults: {
      theme: savedTheme,
      symbol: deterministic ? "NVDA" : LIVE_WORKSPACE_SYMBOLS[0],
      timeframe: deterministic ? "1D" : "1h",
      chartType: "candle",
    },
    defaultSymbols: deterministic ? undefined : LIVE_WORKSPACE_SYMBOLS,
    sanitizeSymbol: deterministic
      ? undefined
      : (symbol, index) => {
          if (!DEMO_SYMBOL_SET.has(symbol.toUpperCase())) return symbol;
          return LIVE_WORKSPACE_SYMBOLS[index % LIVE_WORKSPACE_SYMBOLS.length] ?? "BTCUSDT";
        },
    storageKey: deterministic ? undefined : "meridian:workspace:binance:v1",
    chartOptions: chartOptionsForCell,
    onIndicatorMenu: (cellId, studyId, point, plotId = null) => {
      if (workspace.activeCellId !== cellId) workspace.activate(cellId);
      if (!workspace.getChart(cellId)) return;
      contextMenu?.openIndicatorAt({ x: point.x, y: point.y, studyId, plotId, anchor: point.anchor });
    },
    onIndicatorSettings: (cellId, studyId) => {
      if (workspace.activeCellId !== cellId) workspace.activate(cellId);
      openStudySettings(studyId);
    },
    onChartSettings: (cellId) => {
      if (workspace?.activeCellId !== cellId) workspace?.activate(cellId);
      chartSettings?.open();
    },
    onActiveChange: (cell) => syncShellToActive(cell),
    onDetachChrome: () => {
      for (const node of overlayNodes) chartShell.appendChild(node);
    },
    onStateChange: () => {
      const count = workspace?.state.cells.length ?? 1;
      workspaceCount.textContent = String(count);
      workspaceLayoutHint.textContent = count > 1 ? "Drag dividers" : "";
    },
  });
  window.__workspace = workspace;
  window.__chart = chart;
  window.__atlasWorkspace = {
    available: true,
    get layout() {
      return workspace.state.layout === "1x1" ? "single" : "split";
    },
    get syncSymbol() {
      return !!workspace.state.sync.symbol;
    },
    get syncTimeframe() {
      return !!workspace.state.sync.interval;
    },
    runCommand(command) {
      if (command === "workspace.layout.single") workspace.setLayout("1x1");
      else if (command === "workspace.layout.split") workspace.setLayout("2x2");
      else if (command === "workspace.sync.symbol") workspace.setSync("symbol", !workspace.state.sync.symbol);
      else if (command === "workspace.sync.timeframe") workspace.setSync("interval", !workspace.state.sync.interval);
    },
  };

  setTheme(savedTheme);
  updateScaleButton(chart?.scaleMode ?? "linear");
  renderActiveStudies();
  renderAlerts();
  drawingSettings = new DrawingSettingsPanel({
    app,
    shell: chartShell,
    chart,
    notify: toast,
  });
  drawingSettings.render();
  chartSettings = createChartSettingsDialog({
    getChart: () => chart,
    trigger: appearanceBtn,
    onApplied: () => {
      chart?.invalidate("full");
      workspace?.scheduleSave();
    },
    onTemplateLoaded: () => {
      renderActiveStudies();
          setTheme(chart.themeName);
      workspace?.refreshLegends();
      workspace?.scheduleSave();
    },
    toast,
  });
  app.appendChild(chartSettings.root);

  function reconcileLiveWorkspace() {
    if (!liveFeed || !workspace) return;
    const cells = workspace.state.cells;
    let changed = false;
    for (const [index, cell] of cells.entries()) {
      const target = workspace.getChart(cell.id);
      if (!target || target.destroyed) continue;
      const current = target.symbol;
      if (!current || liveFeed.resolveNow(current)) continue;
      const fallback = LIVE_WORKSPACE_SYMBOLS[index % LIVE_WORKSPACE_SYMBOLS.length] ?? "BTCUSDT";
      console.warn(`[workspace] "${current}" is not available; loading "${fallback}" instead.`);
      target.setSymbol(fallback);
      const staleOption = [...symbolSelect.options].find((option) => option.value === current);
      staleOption?.remove();
      toast(`"${current}" is not available in the live feed. Loaded ${fallback}.`);
      changed = true;
    }
    if (changed) workspace.saveNow();
  }

  function refreshLiveTimeframes() {
    if (!workspace) return;
    for (const cell of workspace.state.cells) {
      const target = workspace.getChart(cell.id);
      if (!target || target.destroyed) continue;
      // Initial chart construction can see the pre-index intersection of all
      // providers. Once routing settles, refresh so the interval palette uses
      // the selected symbol's actual feed capabilities.
      target.refreshTimeframeConfig();
    }
  }

  const symbolSearch = createSymbolSearch({
    items: deterministic ? DEMO_SYMBOL_SEARCH_ITEMS : [],
    ...(liveFeed ? {
      search: ({ query, category, limit }) => {
        const types = symbolSearchCategoryTypes(category);
        const page = liveFeed.searchSymbolsNow(query, {
          ...(types && types.length ? { types } : {}),
          typePriority: SYMBOL_SEARCH_TYPE_PRIORITY,
          limit,
        });
        return {
          items: symbolItemsFromDescriptors(page.results.map((result) => result.symbol)),
          total: page.total,
        };
      },
    } : {}),
    onSelect: (item) => {
      const target = workspace?.activeChart ?? chart;
      const symbol = item.provider && item.provider !== "demo"
        ? `${item.provider.toUpperCase()}:${item.ticker}`
        : item.ticker;
      target?.setSymbol(symbol);
    },
  });
  app.appendChild(symbolSearch.root);

  const timeframePalette = createTimeframePalette({
    validate: (timeframe) => {
      const target = workspace?.activeChart ?? chart;
      return target?.validateTimeframe(timeframe) ?? {
        ok: false,
        timeframe: null,
        reason: "No active chart is available.",
      };
    },
    currentTimeframe: () => (workspace?.activeChart ?? chart)?.timeframe ?? null,
    onSelect: (timeframe) => {
      const target = workspace?.activeChart ?? chart;
      if (!target) return;
      try {
        target.setTimeframe(timeframe);
        setTimeframeSelect(timeframe);
      } catch (error) {
        toast(error instanceof Error ? error.message : "Timeframe could not be applied.");
      }
    },
  });
  app.appendChild(timeframePalette.root);
  const openTimeframePalette = (seed = "") => {
    const target = workspace?.activeChart ?? chart;
    target?.refreshTimeframeConfig();
    timeframePalette.open(seed);
  };
  window.__openTimeframePalette = openTimeframePalette;

  if (liveFeed) {
    symbolSearch.setStatus("Loading symbols…");
    void liveFeed.symbols()
      .then((descriptors) => {
        symbolSearch.setItems(orderPopularSymbols(symbolItemsFromDescriptors(descriptors)));
        symbolSearch.setStatus("");
        reconcileLiveWorkspace();
        refreshLiveTimeframes();
      })
      .catch((error) => {
        console.warn("Provider symbol index unavailable", error);
        symbolSearch.setStatus("Symbols unavailable");
      });
  }

  /**
   * Explicit entry point for a later top-bar search icon. Auto-open already
   * calls it with the first typed character as the seed.
   */
  const openSymbolSearch = (seed = "") => symbolSearch.open(seed);
  window.__openSymbolSearch = openSymbolSearch;

  function hasOpenDialog() {
    if (symbolSearch.isOpen || timeframePalette.isOpen) return true;
    if (document.querySelector("dialog[open]")) return true;
    if (app.querySelector(".context-menu")) return true;
    return Boolean(app.querySelector('.modal:not([hidden]), [role="dialog"]:not([hidden])'));
  }

  function saveTemplate() {
    const blob = new Blob([chart.exportStateString()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `chart-template-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    toast("Chart template saved");
  }

  function loadTemplate() {
    stateFile.click();
  }

  function refreshAfterStateImport() {
    renderActiveStudies();
      setTheme(chart.themeName);
    workspace?.refreshLegends();
    workspace?.scheduleSave();
  }

  contextMenu = createContextMenu({
    app,
    getChart: () => chart,
    toast,
    openChartSettings: () => chartSettings?.open(),
    openStudySettings,
    openPriceAlert: openPriceAlertDialog,
    openPlotAlert: openPlotAlertDialog,
    openAlertManager,
    openDrawingStyle: (id) => {
      chart.selectDrawing(id);
      drawingSettings?.render();
    },
    saveTemplate,
    loadTemplate,
    onStateImported: refreshAfterStateImport,
    onStudiesChanged: renderActiveStudies,
    onDrawingChanged: () => drawingSettings?.render(),
  });

  app.addEventListener("contextmenu", (event) => {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest(".context-menu")) {
      event.preventDefault();
      return;
    }
    const host = event.target.closest(".chart-host");
    if (!host) return;
    const cell = host.closest(".chart-cell");
    if (cell?.dataset.cellId && cell.dataset.cellId !== workspace?.activeCellId) {
      workspace?.activate(cell.dataset.cellId);
    }
    event.preventDefault();
    chart?.host.focus({ preventScroll: true });
    contextMenu.openAtClientPoint(event.clientX, event.clientY, event.target);
  });

  workspaceCount.textContent = String(workspace.state.cells.length);
  workspaceLayoutHint.textContent = workspace.state.cells.length > 1 ? "Drag dividers" : "";

  symbolSelect.addEventListener("change", () => {
    chart.setSymbol(symbolSelect.value);
  });
  chartTypeSelect.addEventListener("change", () => chart.setChartType(chartTypeSelect.value));
  timeframeSelect.addEventListener("change", () => {
    const timeframe = readTimeframeSelect();
    if (!timeframe) return;
    const validation = chart.validateTimeframe(timeframe);
    if (!validation.ok || !validation.timeframe) {
      toast(validation.reason ?? "Timeframe is not available for this feed.");
      setTimeframeSelect(chart.timeframe);
      return;
    }
    setTimeframeSelect(validation.timeframe);
    try {
      chart.setTimeframe(validation.timeframe);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Timeframe is not available for this feed.");
      setTimeframeSelect(chart.timeframe);
    }
  });
  toolButtons.forEach((button) => {
    button.addEventListener("click", () => chart.setTool(button.dataset.tool));
  });
  undoBtn.addEventListener("click", () => chart.undo());
  redoBtn.addEventListener("click", () => chart.redo());
  deleteBtn.addEventListener("click", () => chart.deleteSelected());
  for (const input of [styleColor, styleWidth, styleDash, styleFill, styleOpacity, styleText, styleTextSize]) {
    input.addEventListener("change", handleStyleInput);
  }
  styleLocked.addEventListener("change", () => applyDrawingStyle({ locked: styleLocked.checked }));
  $("style-delete").addEventListener("click", () => {
    chart.deleteSelected();
    drawingSettings?.render();
  });
  $("close-style").addEventListener("click", () => {
    drawingStyle.hidden = true;
  });
  $("fit-btn").addEventListener("click", () => {
    chart.fitContent();
    toast("Fit all bars");
  });
  $("reset-btn").addEventListener("click", () => {
    chart.resetView();
    toast("Scrolled to the latest bars");
  });
  scaleBtn.addEventListener("click", () => {
    if (chart.chartType === "drawdown") return;
    const order = ["linear", "log", "percent"];
    const next = order[(order.indexOf(chart.scaleMode) + 1) % order.length];
    chart.setScaleMode(next);
  });
  themeBtn.addEventListener("click", () => {
    const current = app.dataset.theme || "dark";
    const next = THEME_ORDER[(THEME_ORDER.indexOf(current) + 1) % THEME_ORDER.length];
    setTheme(next);
    toast(`Theme: ${THEME_LABELS[next]}`);
  });
  importBtn.addEventListener("click", () => drawingsFile.click());
  drawingsFile.addEventListener("change", async () => {
    const file = drawingsFile.files?.[0];
    if (!file) return;
    const text = await file.text();
    const imported = chart.importDrawings(text);
    toast(imported ? "Drawings imported" : "That file is not a valid Atlas drawing document");
    drawingsFile.value = "";
  });
  exportBtn.addEventListener("click", () => {
    const blob = new Blob([chart.exportDrawings()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `meridian-drawings-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    toast("Drawings exported");
  });
  $("save-state-btn").addEventListener("click", saveTemplate);
  $("load-state-btn").addEventListener("click", loadTemplate);
  stateFile.addEventListener("change", async () => {
    const file = stateFile.files?.[0];
    if (!file) return;
    const raw = await file.text();
    const loaded = chart.importState(raw);
    if (!loaded) {
      toast("That file is not a valid chart template");
    } else {
      refreshAfterStateImport();
      toast("Chart template loaded");
    }
    stateFile.value = "";
  });
  indicatorsBtn.addEventListener("click", () => {
    if (popover.hidden) openIndicators();
    else closeIndicators();
  });
  $("close-indicators").addEventListener("click", closeIndicators);
  addStudyBtn.addEventListener("click", () => {
    chart.addStudy(studySelect.value);
    renderActiveStudies();
    workspace?.scheduleSave();
    toast(`Added ${studySelect.options[studySelect.selectedIndex]?.text ?? "study"}`);
  });
  addCompareBtn.addEventListener("click", () => {
    const symbol = compareSymbol.value;
    const added = chart.addCompare(symbol, comparePlacement.value);
    if (!added) {
      toast("Choose a symbol to compare");
      return;
    }
    renderActiveStudies();
    workspace?.scheduleSave();
    toast(`Comparing ${symbol}`);
  });
  newScriptBtn.addEventListener("click", openScriptEditor);
  $("close-script-editor").addEventListener("click", closeScriptEditor);
  $("cancel-script-editor").addEventListener("click", closeScriptEditor);
  scriptEditor.querySelector("[data-close-script-editor]").addEventListener("click", closeScriptEditor);
  $("save-script-editor").addEventListener("click", () => void saveScriptEditor());
  scriptEditor.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeScriptEditor();
    } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void saveScriptEditor();
    }
  });
  replayBtn.addEventListener("click", () => {
    if (chart.getReplay()) exitReplay();
    else startReplay();
  });
  replayPlay.addEventListener("click", toggleReplayPlay);
  $("replay-back").addEventListener("click", () => syncReplay(chart.stepReplay(-1)));
  $("replay-forward").addEventListener("click", () => syncReplay(chart.stepReplay(1)));
  replayRange.addEventListener("input", () => syncReplay(chart.seekReplay(Number(replayRange.value))));
  replaySpeed.addEventListener("change", () => {
    if (replayPlaying) {
      stopReplayTimer();
      replayTimer = setInterval(() => {
        const snapshot = chart.stepReplay(1);
        syncReplay(snapshot);
        if (!snapshot || snapshot.atEnd) {
          replayPlaying = false;
          stopReplayTimer();
          syncReplay(chart.getReplay());
        }
      }, replayInterval());
    }
  });
  $("replay-exit").addEventListener("click", exitReplay);
  alertsBtn.addEventListener("click", () => {
    if (alertPopover.hidden) openAlertManager();
    else closeAlerts();
  });
  $("close-alerts").addEventListener("click", closeAlerts);
  $("new-price-alert-btn").addEventListener("click", () => openPriceAlertDialog());
  $("new-plot-alert-btn").addEventListener("click", () => openPlotAlertDialog());
  alertRhsModeSelect.addEventListener("change", () => {
    if (alertDialogState) alertDialogState.rhsMode = alertRhsModeSelect.value;
    syncAlertDialogFields();
  });
  $("close-alert-dialog").addEventListener("click", closeAlertDialog);
  $("cancel-alert-dialog").addEventListener("click", closeAlertDialog);
  for (const node of alertDialog.querySelectorAll("[data-close-alert-dialog]")) {
    node.addEventListener("click", closeAlertDialog);
  }
  saveAlertButton.addEventListener("click", () => void saveAlertDialog());
  alertDialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeAlertDialog();
    } else if (event.key === "Enter" && !(event.target instanceof HTMLSelectElement)) {
      event.preventDefault();
      void saveAlertDialog();
    }
  });
  $("tick-btn").addEventListener("click", () => void pushSimulatedAlertTick());
  appearanceBtn.addEventListener("click", () => {
    if (!chartSettings) return;
    if (chartSettings.isOpen) chartSettings.close();
    else chartSettings.open();
  });
  $("close-appearance").addEventListener("click", () => chartSettings?.close());
  $("workspace-fit").addEventListener("click", () => {
    chart?.fitContent();
    toast("Fit content on current chart");
  });
  $("workspace-latest").addEventListener("click", () => {
    chart?.resetView();
    toast("Current chart scrolled to latest");
  });
  $("workspace-appearance").addEventListener("click", () => chartSettings?.open());
  $("workspace-indicators").addEventListener("click", openIndicators);
  $("reset-workspace").addEventListener("click", () => {
    cellUi.clear();
    workspace?.reset();
    renderActiveStudies();
    toast("Workspace reset to defaults");
  });
  $("reset-appearance").addEventListener("click", () => {
    chart.resetSettings();
    workspace?.refreshLegends();
  });
  for (const input of appearanceInputs) {
    input.addEventListener("input", () => applyAppearance(input));
    input.addEventListener("change", () => applyAppearance(input));
  }
  $("close-study-settings").addEventListener("click", closeStudySettings);
  $("cancel-study-settings").addEventListener("click", closeStudySettings);
  studySettingsModal.querySelector("[data-close-study-settings]").addEventListener("click", closeStudySettings);
  $("apply-study-settings").addEventListener("click", applyStudySettings);
  $("reset-study-settings").addEventListener("click", resetStudySettings);
  $("help-btn").addEventListener("click", openHelp);
  $("close-help").addEventListener("click", closeHelp);
  helpModal.querySelector("[data-close-modal]").addEventListener("click", closeHelp);
  shortcutSearch?.addEventListener("input", () => renderShortcuts(shortcutSearch.value));
  window.addEventListener("resize", () => {
    if (!popover.hidden) closeIndicators();
  });
  // Capture phase, registered before the global shortcut handler below:
  // letters open the symbol palette, digits open the interval palette, and the
  // character seeds the active palette instead of triggering a chart shortcut.
  // Modifier chords, navigation keys, and native form/dialog typing are never
  // intercepted.
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (isTypingTarget(event.target)) return;
    const symbolTrigger = SYMBOL_SEARCH_TRIGGER.test(event.key);
    const timeframeTrigger = TIMEFRAME_TRIGGER.test(event.key);
    if (!symbolTrigger && !timeframeTrigger) return;
    if (hasOpenDialog()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (symbolTrigger) openSymbolSearch(event.key);
    else openTimeframePalette(event.key);
  }, true);

  document.addEventListener("keydown", (event) => {
    if (symbolSearch.isOpen || timeframePalette.isOpen) return;
    if (isTypingTarget(event.target)) return;
    const dialogOpen = !helpModal.hidden || !studySettingsModal.hidden || !!chartSettings?.isOpen;
    const match = matchShortcut(event, {
      scope: dialogOpen ? "dialog" : "chart",
      typing: false,
    });
    if (!match || match.owner !== "shell") return;
    let handled = true;
    switch (match.id) {
      case "global.help":
        openHelp();
        break;
      case "global.chart-settings":
        chartSettings?.open();
        break;
      case "global.context-menu":
        contextMenu.openForSelection();
        break;
      case "drawing.copy":
        void contextMenu.copySelectedDrawing();
        break;
      case "drawing.paste":
        contextMenu.pasteDrawing();
        break;
      case "drawing.duplicate":
        contextMenu.duplicateSelectedDrawing();
        break;
      case "drawing.lock": {
        const drawing = chart.drawings.find((item) => item.id === chart.selectedId);
        if (drawing) chart.updateDrawing(drawing.id, { locked: !drawing.locked });
        break;
      }
      case "drawing.hide": {
        const drawing = chart.drawings.find((item) => item.id === chart.selectedId);
        if (drawing) chart.updateDrawing(drawing.id, { hidden: !drawing.hidden });
        break;
      }
      case "studies.settings":
        openLatestStudySettings();
        break;
      case "workspace.focus-chart":
        chart?.host.focus({ preventScroll: true });
        break;
      case "workspace.focus-tools":
        toolButtons[0]?.focus({ preventScroll: true });
        break;
      case "workspace.focus-studies":
        indicatorsBtn.focus({ preventScroll: true });
        break;
      case "dialog.confirm":
        if (!studySettingsModal.hidden) $("apply-study-settings").click();
        else if (chartSettings?.isOpen) app.querySelector("#apply-chart-settings")?.click();
        else handled = false;
        break;
      default:
        handled = false;
        break;
    }
    if (handled) {
      event.preventDefault();
      event.stopPropagation();
      drawingSettings?.render();
    }
  }, true);
  document.addEventListener("keydown", (event) => {
    if (symbolSearch.isOpen || timeframePalette.isOpen) return;
    if (event.key === "Escape" && !helpModal.hidden) {
      event.stopPropagation();
      closeHelp();
    } else if (event.key === "Escape" && !studySettingsModal.hidden) {
      event.stopPropagation();
      closeStudySettings();
    } else if (event.key === "Escape" && chartSettings?.isOpen) {
      event.stopPropagation();
      chartSettings.close();
    } else if (event.key === "Escape" && !alertDialog.hidden) {
      event.stopPropagation();
      closeAlertDialog();
    } else if (event.key === "Escape" && !alertPopover.hidden) {
      event.stopPropagation();
      closeAlerts();
    }
  }, true);

  $("status-clock").textContent = formatClock();

  return chart;
}

function safeStorageGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function safeStorageSet(key, value) {
  try { localStorage.setItem(key, value); } catch { /* private mode */ }
}
