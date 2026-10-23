import { mountWorkspace } from "./workspace.js";
import { CHART_TYPE_OPTIONS } from "../../src/core/chart-types.js";
import { DRAWING_TOOLS } from "../../src/core/drawings.js";
import { effectiveDrawingStyle } from "../../src/core/drawings.js";
import { effectiveStudyConfig } from "../../src/core/study-types.js";
import { STUDY_DEFINITIONS, resolveStudyColor } from "../../src/core/study-definitions.js";
import { SYMBOLS, nextStreamingBar } from "../../src/core/data.js";
import {
  formatTimeframe,
  parseTimeframe,
  timeframeLabel,
  timeframeOptionLabel,
} from "../../src/core/timeframe.js";
import { formatClock } from "../../src/core/utils.js";
import { formatShortcut, groupShortcuts, isTypingTarget, matchShortcut } from "../../src/core/shortcuts.js";
import { DrawingSettingsPanel } from "./drawing-settings.js";
import { createChartSettingsDialog } from "./chart-settings-dialog.js";
import { buildStudySettingsForm, readStudySettingsForm } from "./study-settings.js";
import { createContextMenu } from "./context-menu.js";
import { icon } from "./icons.js";

const PLATFORM =
  typeof navigator !== "undefined" && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent)
    ? "mac"
    : "other";

const TOOL_META = [
  { id: "cursor", label: "Crosshair", shortcut: "V" },
  ...DRAWING_TOOLS.map((tool) => ({ id: tool.type, label: tool.label, shortcut: tool.shortcut })),
];

const THEME_ORDER = ["dark", "light", "high-contrast", "colorblind"];
const THEME_LABELS = {
  dark: "Dark",
  light: "Light",
  "high-contrast": "High contrast",
  colorblind: "Color-blind safe",
};

function scaleLabel(mode) {
  return mode === "log" ? "Log" : mode === "percent" ? "Percent" : "Linear";
}

export function mountApp(root) {
  const savedTheme = safeStorageGet("meridian:theme") || "dark";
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
          ${SYMBOLS.map((symbol) => `<option value="${symbol}">${symbol}</option>`).join("")}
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
          <span id="loading-label">Loading NVDA · 1D</span>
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
          <label>Pane <input type="color" data-setting="paneBackground"></label>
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
          <label><input type="checkbox" data-setting="momentum"> Inertia</label>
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
            ${STUDY_DEFINITIONS.map((study) => `<option value="${study.id}">${study.name}</option>`).join("")}
          </select>
          <button type="button" class="btn btn--ghost" id="add-study-btn">Add</button>
        </div>
        <div class="active-studies" id="active-studies"></div>
        <div class="popover__section-title">Compare</div>
        <div class="study-add-row">
          <select id="compare-select" aria-label="Compare symbol">
            ${SYMBOLS.map((symbol) => `<option value="${symbol}">${symbol}</option>`).join("")}
          </select>
          <button type="button" class="btn btn--ghost" id="add-compare-btn">Add</button>
          <button type="button" class="btn btn--ghost" id="clear-compare-btn">Clear</button>
        </div>
        <div class="active-studies" id="active-compare"></div>
      </div>
      <div class="popover__foot">Native study calculations power this build. The scripting runtime is a separate decision, deferred until the chart foundation is signed off.</div>
    </div>

    <div class="popover" id="alert-popover" role="dialog" aria-label="Price alerts" hidden>
      <div class="popover__head">
        <div>
          <div class="popover__title">Price alerts</div>
          <div class="popover__sub">Evaluated when a new bar is pushed</div>
        </div>
        <button type="button" class="icon-btn icon-btn--small" id="close-alerts" aria-label="Close">${icon("close", 15)}</button>
      </div>
      <div class="popover__body">
        <div class="alert-form">
          <input id="alert-price" type="number" step="0.01" inputmode="decimal" placeholder="Price" aria-label="Alert price">
          <select id="alert-comparison" aria-label="Alert condition">
            <option value="crosses-above">Crosses above</option>
            <option value="crosses-below">Crosses below</option>
            <option value="above">At or above</option>
            <option value="below">At or below</option>
          </select>
          <input id="alert-label" type="text" maxlength="40" placeholder="Label" aria-label="Alert label">
          <button type="button" class="btn btn--ghost" id="add-alert-btn">Add</button>
        </div>
        <div class="alert-actions">
          <button type="button" class="btn btn--ghost" id="tick-btn">Push simulated tick</button>
        </div>
        <div class="active-alerts" id="active-alerts"></div>
        <div class="alert-history" id="alert-history"></div>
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
        <p class="modal__note">Mouse gestures: drag to pan, scroll or pinch to zoom, drag the price axis to scale, double-click the plot to autoscale, and right-click for chart or drawing actions. Drawing copy/paste uses an in-app clipboard; chart image, data, and state use the system clipboard. Shortcuts are ignored while typing in a field.</p>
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
  const alertPrice = $("alert-price");
  const alertComparison = $("alert-comparison");
  const alertLabel = $("alert-label");
  const activeAlerts = $("active-alerts");
  const alertHistory = $("alert-history");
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
  const activeStudies = $("active-studies");
  const compareSelect = $("compare-select");
  const addCompareBtn = $("add-compare-btn");
  const clearCompareBtn = $("clear-compare-btn");
  const activeCompare = $("active-compare");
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
  let workspace = null;
  let drawingSettings = null;
  let chartSettings = null;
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
      const labelText = studyInstanceLabel(evaluation, counts, seen);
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
      pane.textContent = `${config.pane === "separate" ? "pane" : "main"} · ${config.scale}`;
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
  }

  let compareSeries = [];
  const compareColors = ["#7DA9D8", "#D7A45F", "#8ED4C0", "#E27474"];

  function renderCompare() {
    if (!activeCompare) return;
    compareSeries = chart ? [...chart.compareSeries] : [];
    activeCompare.innerHTML = "";
    for (const series of compareSeries) {
      const row = document.createElement("div");
      row.className = "active-study";
      const name = document.createElement("span");
      name.className = "active-study__name";
      name.textContent = series.symbol;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "icon-btn icon-btn--small";
      remove.setAttribute("aria-label", `Remove ${series.symbol} comparison`);
      remove.textContent = "×";
      remove.addEventListener("click", () => {
        compareSeries = compareSeries.filter((item) => item.id !== series.id);
        chart.setCompareSeries(compareSeries);
        renderCompare();
      });
      row.append(name, remove);
      activeCompare.appendChild(row);
    }
  }

  function clearCompare() {
    compareSeries = [];
    chart.setCompareSeries([]);
    renderCompare();
  }

  let editingStudyId = null;

  function settingsRow(labelText, control) {
    const label = document.createElement("label");
    label.className = "settings-row";
    const text = document.createElement("span");
    text.textContent = labelText;
    label.append(text, control);
    return label;
  }

  function makeInputControl(schema, value) {
    let control;
    if (schema.type === "number") {
      control = document.createElement("input");
      control.type = "number";
      control.step = String(schema.step ?? 1);
      if (schema.min != null) control.min = String(schema.min);
      if (schema.max != null) control.max = String(schema.max);
      control.value = String(value ?? schema.default ?? 0);
    } else if (schema.type === "boolean") {
      control = document.createElement("input");
      control.type = "checkbox";
      control.checked = !!value;
    } else if (schema.type === "color") {
      control = document.createElement("input");
      control.type = "color";
      control.value = typeof value === "string" && value.startsWith("#") ? value : "#d7a45f";
    } else {
      control = document.createElement("select");
      const options =
        schema.type === "source"
          ? ["close", "open", "high", "low", "volume", "hl2", "hlc3", "ohlc4"]
          : schema.options ?? [];
      for (const option of options) {
        const item = document.createElement("option");
        item.value = option;
        item.textContent = option;
        control.appendChild(item);
      }
      control.value = String(value ?? schema.default ?? options[0] ?? "");
    }
    control.dataset.studyInput = schema.id;
    control.dataset.inputType = schema.type;
    return control;
  }

  function buildStudySettings(instance, definition, useDefaults = false) {
    editingStudyId = instance.id;
    studySettingsTitle.textContent = definition.name;
    studySettingsBody.innerHTML = "";
    const defaults = useDefaults
      ? { ...instance, inputs: Object.fromEntries(definition.inputs.map((input) => [input.id, input.default])), visible: true, pane: definition.pane, scale: definition.scale, plots: {} }
      : instance;
    const effective = effectiveStudyConfig(defaults, definition);

    const inputSection = document.createElement("div");
    inputSection.className = "settings-section";
    const inputTitle = document.createElement("div");
    inputTitle.className = "settings-section__title";
    inputTitle.textContent = "Inputs";
    inputSection.appendChild(inputTitle);
    for (const schema of definition.inputs) {
      inputSection.appendChild(settingsRow(schema.label, makeInputControl(schema, defaults.inputs[schema.id])));
    }
    studySettingsBody.appendChild(inputSection);

    const styleSection = document.createElement("div");
    styleSection.className = "settings-section";
    const styleTitle = document.createElement("div");
    styleTitle.className = "settings-section__title";
    styleTitle.textContent = "Style";
    styleSection.appendChild(styleTitle);
    for (const plot of definition.plots) {
      const current = effective.plots[plot.id];
      const row = document.createElement("div");
      row.className = "plot-settings";
      row.dataset.plotId = plot.id;
      const name = document.createElement("span");
      name.className = "plot-settings__name";
      name.textContent = plot.title;
      const color = document.createElement("input");
      color.type = "color";
      color.dataset.plotColor = plot.id;
      color.value = resolveStudyColor(chart.theme, current?.color ?? plot.color).startsWith("#")
        ? resolveStudyColor(chart.theme, current?.color ?? plot.color)
        : "#7cc8d8";
      const width = document.createElement("input");
      width.type = "number";
      width.min = "0.5";
      width.max = "6";
      width.step = "0.5";
      width.dataset.plotWidth = plot.id;
      width.value = String(current?.width ?? 1.5);
      const visible = document.createElement("input");
      visible.type = "checkbox";
      visible.dataset.plotVisible = plot.id;
      visible.checked = current?.visible !== false;
      const dash = document.createElement("select");
      dash.dataset.plotDash = plot.id;
      for (const value of ["solid", "dashed", "dotted"]) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = value;
        dash.appendChild(option);
      }
      dash.value = current?.dash ?? "solid";
      row.append(name, color, width, dash, visible);
      styleSection.appendChild(row);
    }
    studySettingsBody.appendChild(styleSection);

    const visibility = document.createElement("div");
    visibility.className = "settings-section";
    const visibilityTitle = document.createElement("div");
    visibilityTitle.className = "settings-section__title";
    visibilityTitle.textContent = "Visibility, pane and scale";
    visibility.appendChild(visibilityTitle);
    const show = document.createElement("input");
    show.type = "checkbox";
    show.dataset.studyVisible = "true";
    show.checked = defaults.visible !== false;
    visibility.appendChild(settingsRow("Visible", show));
    const pane = document.createElement("select");
    pane.dataset.studyPane = "true";
    for (const value of ["main", "separate", "auto"]) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      pane.appendChild(option);
    }
    pane.value = defaults.pane ?? definition.pane;
    visibility.appendChild(settingsRow("Pane", pane));
    const scale = document.createElement("select");
    scale.dataset.studyScale = "true";
    for (const value of ["price", "percent", "bounded", "volume"]) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      scale.appendChild(option);
    }
    scale.value = defaults.scale ?? definition.scale;
    visibility.appendChild(settingsRow("Scale", scale));
    studySettingsBody.appendChild(visibility);
  }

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
    const warnings = chart.updateStudyConfig(editingStudyId, {
      visible: form.visible,
      pane: form.pane,
      scale: form.scale,
      plots: form.plots,
      precision: form.precision,
      labelsOnPriceScale: form.labelsOnPriceScale,
      valuesInStatusLine: form.valuesInStatusLine,
      inputsInStatusLine: form.inputsInStatusLine,
    });
    renderActiveStudies();
    workspace?.scheduleSave();
    closeStudySettings();
    if (warnings.length) toast(warnings[0]);
    else toast("Indicator settings applied");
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
      safeTheme === "dark" ? "sun" : safeTheme === "light" ? "moon" : safeTheme === "high-contrast" ? "contrast" : "sliders";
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

  function renderAlerts() {
    if (!activeAlerts) return;
    const alerts = chart.getAlerts();
    const history = chart.getAlertHistory();
    alertCount.textContent = String(alerts.filter((alert) => alert.triggeredAt == null).length);
    activeAlerts.innerHTML = "";
    for (const alert of alerts) {
      const row = document.createElement("div");
      row.className = "alert-row";
      if (alert.triggeredAt != null) row.classList.add("is-triggered");
      const name = document.createElement("span");
      name.className = "alert-row__name";
      name.textContent = alert.label;
      const condition = document.createElement("span");
      condition.className = "alert-row__condition";
      condition.textContent = `${alert.comparison.replace("-", " ")} ${alert.price}`;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "icon-btn icon-btn--small";
      remove.setAttribute("aria-label", `Remove ${alert.label}`);
      remove.textContent = "×";
      remove.addEventListener("click", () => {
        chart.removeAlert(alert.id);
        renderAlerts();
      });
      row.append(name, condition, remove);
      activeAlerts.appendChild(row);
    }
    alertHistory.innerHTML = "";
    for (const event of history.slice(-5).reverse()) {
      const item = document.createElement("div");
      item.className = "alert-history__item";
      item.textContent = `${new Date(event.time).toISOString().slice(0, 10)} · ${event.message}`;
      alertHistory.appendChild(item);
    }
  }

  function positionPopover(popover, trigger) {
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(320, window.innerWidth - 24);
    popover.style.width = `${width}px`;
    popover.style.left = `${Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12))}px`;
    popover.style.top = `${rect.bottom + 8}px`;
  }

  function openAlerts(prefill) {
    positionPopover(alertPopover, alertsBtn);
    alertPopover.hidden = false;
    alertsBtn.setAttribute("aria-expanded", "true");
    const priceValue = prefill?.price != null ? prefill.price : chart.store.last()?.c;
    alertPrice.value = priceValue != null ? String(Number(priceValue).toFixed(2)) : "";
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

  function appearanceColor(key) {
    const settings = chart.getSettings().appearance;
    const value = settings[key];
    if (typeof value === "string" && value.startsWith("#")) return value;
    const theme = chart.theme;
    switch (key) {
      case "background": return theme.bg;
      case "paneBackground": return theme.pane;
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
    if (key === "momentum") {
      chart.setSettings({ interaction: { momentum: input.checked } });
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

  function applyToolUi(tool) {
    toolButtons.forEach((button) => button.classList.toggle("is-active", button.dataset.tool === tool));
    const definition = TOOL_META.find((item) => item.id === tool);
    const isCursor = tool === "cursor";
    toolHint.hidden = isCursor;
    if (!isCursor) {
      toolHint.textContent =
        tool === "polyline"
          ? `${definition?.label ?? "Polyline"}: click points · Enter or double-click to finish · Esc to cancel`
          : tool === "text" || tool === "callout"
            ? `${definition?.label ?? "Text"}: click to place · Esc to cancel`
            : `${definition?.label ?? "Drawing"}: click ${tool === "channel" || tool === "triangle" || tool === "arc" ? "3 points" : "2 points"} · Esc to cancel`;
    }
  }

  function syncShellToActive(cell) {
    if (!cell?.chart) return;
    chart = cell.chart;
    window.__chart = chart;
    if (cell.element) {
      for (const node of overlayNodes) cell.element.appendChild(node);
    }
    symbolSelect.value = chart.symbol;
    renderTimeframeOptions(chart);
    setTimeframeSelect(chart.timeframe);
    chartTypeSelect.value = chart.chartType;
    updateScaleButton(chart.scaleMode);
    renderActiveStudies();
    compareSeries = [...chart.compareSeries];
    renderCompare();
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
    if (!studySettingsModal.hidden) studySettingsModal.hidden = true;
  }

  function chartOptionsForCell(cell) {
    return {
      symbol: cell.symbol,
      timeframe: cell.timeframe,
      chartType: cell.chartType,
      chartTypeOptions: cell.chartTypeOptions,
      theme: app.dataset.theme || savedTheme,
      settings: cell.settings,
      studyInstances: cell.studyInstances,
      storageKey: cell.id === "cell-1" ? "meridian:drawings:v1" : `meridian:drawings:v1:${cell.id}`,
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
      onAlert: (events) => {
        if (!isActiveCell(cell)) return;
        for (const event of events) toast(`Alert: ${event.message}`);
        renderAlerts();
      },
      onSymbol: ({ symbol, timeframe }) => {
        if (!isActiveCell(cell)) return;
        symbolSelect.value = symbol;
        renderTimeframeOptions(chart);
        setTimeframeSelect(timeframe);
        $("status-bars").textContent = `${symbol} · ${timeframeLabel(timeframe)}`;
      },
      onTimeframeConfig: ({ symbol, timeframe, reason }) => {
        if (!isActiveCell(cell)) return;
        renderTimeframeOptions(chart);
        setTimeframeSelect(timeframe);
        if (reason) toast(reason);
        drawingSettings?.render();
        $("status-bars").textContent = `${symbol} · ${timeframeLabel(timeframe)}`;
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
      symbol: "NVDA",
      timeframe: "1D",
      chartType: "candle",
    },
    chartOptions: chartOptionsForCell,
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
  renderCompare();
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
      renderCompare();
      setTheme(chart.themeName);
      workspace?.refreshLegends();
      workspace?.scheduleSave();
    },
    toast,
  });
  app.appendChild(chartSettings.root);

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
    renderCompare();
    setTheme(chart.themeName);
    workspace?.refreshLegends();
    workspace?.scheduleSave();
  }

  const contextMenu = createContextMenu({
    app,
    getChart: () => chart,
    toast,
    openChartSettings: () => chartSettings?.open(),
    openStudySettings,
    openAlerts,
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
    contextMenu.openAtClientPoint(event.clientX, event.clientY);
  });

  workspaceCount.textContent = String(workspace.state.cells.length);
  workspaceLayoutHint.textContent = workspace.state.cells.length > 1 ? "Drag dividers" : "";

  symbolSelect.addEventListener("change", () => {
    clearCompare();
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
    clearCompare();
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
    const symbol = compareSelect.value;
    if (!symbol || compareSeries.some((series) => series.symbol === symbol)) return;
    const bars = chart.feed.snapshot?.(symbol, chart.timeframe);
    if (!bars?.length) {
      toast(`No comparison data for ${symbol}`);
      return;
    }
    const series = {
      id: `compare-${symbol}`,
      symbol,
      bars,
      normalization: "percent",
      color: compareColors[compareSeries.length % compareColors.length],
    };
    compareSeries = [...compareSeries, series];
    chart.setCompareSeries(compareSeries);
    renderCompare();
    toast(`Comparing ${symbol}`);
  });
  clearCompareBtn.addEventListener("click", clearCompare);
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
    if (alertPopover.hidden) openAlerts();
    else closeAlerts();
  });
  $("close-alerts").addEventListener("click", closeAlerts);
  $("add-alert-btn").addEventListener("click", () => {
    const price = Number(alertPrice.value);
    if (!Number.isFinite(price)) {
      toast("Enter a valid alert price");
      return;
    }
    chart.addAlert(price, alertComparison.value, alertLabel.value.trim() || "Price alert");
    alertLabel.value = "";
    renderAlerts();
    toast("Alert added");
  });
  $("tick-btn").addEventListener("click", () => {
    const last = chart.store.last();
    if (!last) return;
    chart.pushBar(nextStreamingBar(last));
    renderAlerts();
  });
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
  document.addEventListener("keydown", (event) => {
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
    if (event.key === "Escape" && !helpModal.hidden) {
      event.stopPropagation();
      closeHelp();
    } else if (event.key === "Escape" && !studySettingsModal.hidden) {
      event.stopPropagation();
      closeStudySettings();
    } else if (event.key === "Escape" && chartSettings?.isOpen) {
      event.stopPropagation();
      chartSettings.close();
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
