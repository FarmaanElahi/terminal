import { AtlasChart } from "../../src/chart.js";
import { chartTypeOption } from "../../src/core/chart-types.js";
import { normalizeLegendCollapsed } from "../../src/core/chart-chrome.js";
import {
  WORKSPACE_LAYOUTS,
  WorkspaceSyncRouter,
  createWorkspaceState,
  parseWorkspaceState,
  planWorkspaceSync,
  resizeWorkspace,
  serializeWorkspaceState,
  setWorkspaceActive,
  setWorkspaceSyncFlag,
  updateWorkspaceCell,
  workspaceLayout,
} from "../../src/core/workspace.js";
import { createChartLegend, createChartToolbar } from "./chart-chrome.js";

export const WORKSPACE_STORAGE_KEY = "meridian:workspace:v1";
const PANEL_STORAGE_KEY = "meridian:workspace:panel";
const SAVE_DELAY = 260;

const CHART_EVENTS = [
  "symbol",
  "chartType",
  "studies",
  "settings",
  "scale",
  "legend",
  "status",
  "loading",
  "history",
  "selection",
  "tool",
  "error",
  "alert",
  "crosshair",
  "viewport",
  "drawings",
];

const SYNC_META = [
  { key: "symbol", label: "Symbol", description: "Load the same ticker on every linked chart" },
  { key: "interval", label: "Interval", description: "Mirror 1D, 1W and 1M selections" },
  { key: "chartType", label: "Chart type", description: "Use the same painter across linked cells" },
  { key: "crosshair", label: "Crosshair", description: "Track the active chart's hovered bar and price level" },
  { key: "time", label: "Time", description: "Align the visible time window by timestamp; exact pan/zoom wins" },
  { key: "viewport", label: "Pan and zoom", description: "Mirror first bar, spacing and right offset exactly" },
  { key: "drawings", label: "Drawings", description: "Copy annotations inside the same symbol + interval scope" },
];

function safeStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function storageKeyFor(cellId) {
  return cellId === "cell-1" ? "meridian:drawings:v1" : `meridian:drawings:v1:${cellId}`;
}

function chartTypeLabel(type) {
  return chartTypeOption(type).label;
}

function cellLabel(cell, chart) {
  const symbol = chart?.symbol ?? cell.symbol;
  const timeframe = chart?.timeframe ?? cell.timeframe;
  const type = chart?.chartType ?? cell.chartType;
  return {
    title: `${symbol} · ${timeframe}`,
    detail: chartTypeLabel(type),
    full: `${symbol} · ${timeframe} · ${chartTypeLabel(type)}`,
  };
}

function cloneSettings(settings) {
  return structuredClone(settings);
}

function cloneStudies(studies) {
  return studies.map((study) => ({
    ...study,
    inputs: { ...study.inputs },
    ...(study.plots
      ? { plots: Object.fromEntries(Object.entries(study.plots).map(([key, value]) => [key, { ...value }])) }
      : {}),
  }));
}

function copyDrawings(drawings) {
  return drawings.map((drawing) => ({
    ...drawing,
    ...(drawing.style ? { style: { ...drawing.style } } : {}),
    points: drawing.points.map((point) => ({ ...point })),
  }));
}

function previewMarkup(layout) {
  const count = layout.flexible ? 9 : layout.cells;
  const cells = Array.from({ length: count }, (_, index) =>
    `<i${index >= layout.cells && layout.flexible ? ' class="is-empty"' : ""}></i>`,
  ).join("");
  return `<span class="layout-option__preview" style="--preview-cols:${layout.columns};--preview-rows:${layout.rows}" aria-hidden="true">${cells}</span>`;
}

export function mountWorkspace(options) {
  const storage = options.storage === undefined ? safeStorage() : options.storage;
  let savedRaw = null;
  try {
    savedRaw = storage?.getItem(WORKSPACE_STORAGE_KEY) ?? null;
  } catch {
    savedRaw = null;
  }
  const saved = parseWorkspaceState(savedRaw);
  const initial = saved ?? createWorkspaceState({ defaultCell: options.defaults ?? {} });
  let state = initial;
  let saveTimer = null;
  let destroyed = false;
  let lastSync = null;
  let syncReady = false;
  const charts = new Map();
  const elements = new Map();
  const pendingLegend = new Map();
  const router = new WorkspaceSyncRouter();
  router.setActive(state.activeCellId);

  const grid = options.grid;
  const panel = options.panel;
  const workspaceEl = options.workspaceEl;
  const layoutsEl = options.layouts;
  const syncEl = options.syncList;
  const flexRow = options.flexRow;
  const flexCount = options.flexCount;
  const activeEl = options.activeSummary;
  const cellListEl = options.cellList;
  const toggleButton = options.toggleButton;
  const countEl = options.count;

  function cellState(id) {
    return state.cells.find((cell) => cell.id === id) ?? null;
  }

  function chartFor(id) {
    return charts.get(id) ?? null;
  }

  function getCell(id) {
    const cell = cellState(id);
    if (!cell) return null;
    const record = elements.get(id);
    return {
      ...cell,
      chart: chartFor(id),
      element: record?.el ?? null,
      legend: record?.legend ?? null,
      toolbar: record?.toolbar ?? null,
    };
  }

  function getActiveCell() {
    return getCell(state.activeCellId);
  }

  function getActiveChart() {
    return chartFor(state.activeCellId);
  }

  function syncCell(id) {
    const cell = cellState(id);
    const chart = chartFor(id);
    if (!cell) return null;
    return {
      id,
      symbol: chart?.symbol ?? cell.symbol,
      timeframe: chart?.timeframe ?? cell.timeframe,
      chartType: chart?.chartType ?? cell.chartType,
      key: `${chart?.symbol ?? cell.symbol}|${chart?.timeframe ?? cell.timeframe}`,
    };
  }

  function noteSync(originId, kind, dispatchCount) {
    lastSync = { originId, kind, targets: dispatchCount, at: Date.now() };
    options.onSync?.(lastSync);
  }

  function scheduleSave() {
    if (!storage) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      saveNow();
    }, SAVE_DELAY);
  }

  function captureState() {
    const cellsNow = state.cells.map((cell) => {
      const chart = charts.get(cell.id);
      if (!chart) return cell;
      return {
        ...cell,
        symbol: chart.symbol,
        timeframe: chart.timeframe,
        chartType: chart.chartType,
        theme: chart.themeName,
        scaleMode: chart.scaleMode,
        chartTypeOptions: { ...chart.chartTypeOptions },
        studyInstances: cloneStudies(chart.studyInstances),
        settings: cloneSettings(chart.getSettings()),
        viewport: chart.getViewport(),
      };
    });
    return { ...state, cells: cellsNow };
  }

  function saveNow() {
    if (!storage || destroyed) return;
    try {
      storage.setItem(WORKSPACE_STORAGE_KEY, serializeWorkspaceState(captureState()));
    } catch {
      // Quota/private mode: keep the in-memory workspace usable.
    }
  }

  function updateBar(cellId) {
    const cell = cellState(cellId);
    const record = elements.get(cellId);
    if (!cell || !record) return;
    const chart = charts.get(cellId);
    const label = cellLabel(cell, chart);
    // Symbol and timeframe live in the inline legend; the bar stays as a
    // compact cell gutter instead of repeating the same identity.
    record.title.textContent = label.detail;
    record.detail.textContent = "";
    record.label.title = label.full;
    record.el.dataset.cellSymbol = chart?.symbol ?? cell.symbol;
    record.el.dataset.cellTimeframe = chart?.timeframe ?? cell.timeframe;
    record.el.dataset.cellChartType = chart?.chartType ?? cell.chartType;
    if (chart) {
      record.legend?.setIdentity(chart);
      record.toolbar?.setIdentity(chart);
    }
  }

  function renderCellList() {
    if (!cellListEl) return;
    cellListEl.innerHTML = "";
    state.cells.forEach((cell, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "workspace-cell-row";
      button.dataset.workspaceCell = cell.id;
      if (cell.id === state.activeCellId) button.classList.add("is-active");
      button.setAttribute("aria-pressed", cell.id === state.activeCellId ? "true" : "false");
      const chart = charts.get(cell.id);
      const label = cellLabel(cell, chart);
      const number = document.createElement("span");
      number.className = "workspace-cell-row__index";
      number.textContent = String(index + 1).padStart(2, "0");
      const text = document.createElement("span");
      text.className = "workspace-cell-row__text";
      text.textContent = label.full;
      button.append(number, text);
      cellListEl.appendChild(button);
    });
  }

  function renderActiveSummary() {
    if (!activeEl) return;
    const chart = getActiveChart();
    const cell = cellState(state.activeCellId);
    if (!cell) {
      activeEl.innerHTML = "";
      return;
    }
    const label = cellLabel(cell, chart);
    const index = state.cells.findIndex((item) => item.id === state.activeCellId) + 1;
    activeEl.innerHTML = "";
    const head = document.createElement("div");
    head.className = "workspace-active__head";
    const cellNode = document.createElement("span");
    cellNode.className = "workspace-active__cell";
    cellNode.textContent = `Cell ${String(index).padStart(2, "0")}`;
    head.append(cellNode);
    const title = document.createElement("div");
    title.className = "workspace-active__title";
    title.textContent = label.title;
    const meta = document.createElement("div");
    meta.className = "workspace-active__meta";
    const volumeStudy = chart?.studyInstances?.find(
      (study) => study.type === "volume" && study.visible !== false,
    );
    const hasVolumeBand = !!volumeStudy && !chart?.layout?.studyPanes.some((pane) => pane.id === volumeStudy.id);
    meta.textContent = `${label.detail} · ${hasVolumeBand ? "volume band" : "price"}`;
    activeEl.append(head, title, meta);
  }

  function renderPanel() {
    if (layoutsEl) {
      layoutsEl.innerHTML = WORKSPACE_LAYOUTS.map((layout) => {
        const count = layout.flexible
          ? `${layout.cells}–${layout.counts?.[layout.counts.length - 1] ?? layout.cells}`
          : String(layout.cells);
        const shortLabel = layout.flexible ? "Flex" : layout.id.replace("x", "×");
        return `
          <button type="button" class="layout-option ${layout.id === state.layout ? "is-active" : ""}" data-workspace-layout="${layout.id}" aria-label="${layout.label}: ${count} charts" aria-pressed="${layout.id === state.layout}" title="${layout.label} · ${count} charts">
            ${previewMarkup(layout)}
            <span class="layout-option__label"><span>${shortLabel}</span><b>${count}</b></span>
          </button>`;
      }).join("");
    }
    if (flexRow && flexCount) {
      const layout = workspaceLayout(state.layout);
      flexRow.hidden = !layout.flexible;
      if (layout.flexible) {
        if (![...flexCount.options].some((option) => Number(option.value) === state.cells.length)) {
          const option = document.createElement("option");
          option.value = String(state.cells.length);
          option.textContent = String(state.cells.length);
          flexCount.appendChild(option);
        }
        flexCount.value = String(state.cells.length);
      }
    }
    if (syncEl && !syncEl.childElementCount) {
      syncEl.innerHTML = SYNC_META.map((meta) => `
        <label class="sync-row">
          <span class="sync-row__text">
            <span class="sync-row__name">${meta.label}</span>
            <span class="sync-row__desc">${meta.description}</span>
          </span>
          <span class="switch">
            <input type="checkbox" data-workspace-sync="${meta.key}" ${state.sync[meta.key] ? "checked" : ""}>
            <span class="switch__track" aria-hidden="true"></span>
          </span>
        </label>`).join("");
    }
    if (syncEl) {
      for (const input of syncEl.querySelectorAll("[data-workspace-sync]")) {
        input.checked = !!state.sync[input.dataset.workspaceSync];
      }
    }
    renderActiveSummary();
    renderCellList();
    if (countEl) countEl.textContent = String(state.cells.length);
    if (workspaceEl) workspaceEl.dataset.layout = state.layout;
    if (grid) {
      grid.dataset.layout = state.layout;
      grid.dataset.count = String(state.cells.length);
      grid.classList.toggle("is-multi", state.cells.length > 1);
    }
    if (cellListEl) cellListEl.dataset.activeCell = state.activeCellId;
  }

  function applyGrid() {
    if (!grid) return;
    const layout = workspaceLayout(state.layout);
    const count = state.cells.length;
    const rows = layout.flexible ? Math.ceil(count / layout.columns) : layout.rows;
    grid.style.setProperty("--workspace-columns", String(layout.columns));
    grid.style.setProperty("--workspace-rows", String(Math.max(1, rows)));
    grid.dataset.columns = String(layout.columns);
    grid.dataset.rows = String(Math.max(1, rows));
    grid.dataset.count = String(count);
  }

  function updateActiveVisuals() {
    for (const [id, record] of elements) {
      const active = id === state.activeCellId;
      record.el.classList.toggle("is-active", active);
      record.el.setAttribute("aria-current", active ? "true" : "false");
      record.bar.classList.toggle("is-active", active);
    }
    if (grid) grid.dataset.activeCell = state.activeCellId;
    renderActiveSummary();
    renderCellList();
  }

  function refreshLegends() {
    for (const [id, record] of elements) {
      const chart = charts.get(id);
      if (!chart) continue;
      record.legend?.setIdentity(chart);
      record.legend?.applyStatus(chart.getSettings());
    }
  }

  function publishActive() {
    const cell = getActiveCell();
    options.onActiveChange?.(cell, { state: captureState() });
  }

  function activate(cellId, force = false) {
    if (!cellState(cellId)) return false;
    const previous = state.activeCellId;
    state = setWorkspaceActive(state, cellId);
    router.setActive(state.activeCellId);
    updateActiveVisuals();
    if (force || previous !== state.activeCellId) publishActive();
    scheduleSave();
    return true;
  }

  function handleChartEvent(cell, event, payload) {
    const chart = charts.get(cell.id);
    if (!chart || charts.get(cell.id) !== chart || destroyed) return;
    if (event === "symbol" && payload) {
      const previousSymbol = cell.symbol;
      const previousTimeframe = cell.timeframe;
      cell.symbol = payload.symbol;
      cell.timeframe = payload.timeframe;
      updateBar(cell.id);
      elements.get(cell.id)?.legend?.setIdentity(chart, { resetValues: true });
      renderPanel();
      if (payload.symbol !== previousSymbol) {
        applyChange(cell, { kind: "symbol", symbol: payload.symbol });
      }
      if (payload.timeframe !== previousTimeframe) {
        applyChange(cell, { kind: "interval", timeframe: payload.timeframe });
      }
    } else if (event === "chartType") {
      const previousChartType = cell.chartType;
      cell.chartType = payload;
      updateBar(cell.id);
      renderActiveSummary();
      renderCellList();
      if (payload !== previousChartType) {
        applyChange(cell, { kind: "chartType", chartType: payload });
      }
    } else if (event === "studies") {
      scheduleSave();
    } else if (event === "settings") {
      cell.settings = cloneSettings(chart.getSettings());
      elements.get(cell.id)?.legend?.applyStatus(chart.getSettings());
      scheduleSave();
    } else if (event === "legend") {
      const record = elements.get(cell.id);
      if (record) record.legend?.render(payload);
      else pendingLegend.set(cell.id, payload);
    } else if (event === "scale") {
      cell.scaleMode = chart.scaleMode;
      scheduleSave();
    } else if (event === "viewport") {
      cell.viewport = {
        firstBar: payload.firstBar,
        barSpacing: payload.barSpacing,
        rightOffset: payload.rightOffset,
        from: payload.from,
        to: payload.to,
      };
      if (cell.id === state.activeCellId) {
        applyChange(cell, {
          kind: "viewport",
          viewport: cell.viewport,
          fromTime: payload.fromTime,
          toTime: payload.toTime,
        });
      }
      scheduleSave();
    } else if (event === "crosshair") {
      if (cell.id === state.activeCellId) {
        applyChange(cell, { kind: "crosshair", crosshair: payload });
      }
    } else if (event === "drawings" && payload) {
      if (cell.id === state.activeCellId) {
        applyChange(cell, {
          kind: "drawings",
          key: payload.key,
          drawings: payload.drawings,
        });
      }
      scheduleSave();
    } else {
      scheduleSave();
    }
  }

  function applyChange(cell, change) {
    if (!syncReady || cell.id !== state.activeCellId) return;
    router.setActive(state.activeCellId);
    router.dispatch(cell.id, () => {
      const origin = syncCell(cell.id);
      if (!origin) return;
      const targets = state.cells.map((target) => syncCell(target.id)).filter(Boolean);
      const dispatches = planWorkspaceSync({
        origin,
        activeCellId: state.activeCellId,
        flags: state.sync,
        targets,
        change,
      });
      for (const dispatch of dispatches) applyAction(dispatch);
      if (dispatches.length) noteSync(cell.id, change.kind, dispatches.length);
    });
  }

  function applyAction(dispatch) {
    const chart = charts.get(dispatch.targetId);
    if (!chart) return;
    const action = dispatch.action;
    if (action.type === "symbol") {
      if (chart.symbol !== action.symbol) chart.setSymbol(action.symbol);
      return;
    }
    if (action.type === "interval") {
      if (chart.timeframe !== action.timeframe) chart.setTimeframe(action.timeframe);
      return;
    }
    if (action.type === "chartType") {
      if (chart.chartType !== action.chartType) chart.setChartType(action.chartType);
      return;
    }
    if (action.type === "crosshair") {
      if (!action.crosshair) {
        chart.clearCrosshair();
        return;
      }
      if (!chart.layout || !chart.preparedSeries.bars.length) return;
      const index = chart.preparedSeries.displayIndexForTime(action.crosshair.time);
      if (index < 0) return;
      const main = chart.layout.main;
      chart.setCrosshairAt(index, main.top + action.crosshair.yRatio * main.height);
      return;
    }
    if (action.type === "viewport") {
      chart.setViewport(action.viewport, true);
      return;
    }
    if (action.type === "time") {
      applyTimeRange(chart, action.fromTime, action.toTime);
      return;
    }
    if (action.type === "drawings") {
      if (chart.key() !== action.key) return;
      try {
        const document = JSON.parse(chart.exportDrawings());
        document.byKey[action.key] = copyDrawings(action.drawings);
        chart.importDrawings(JSON.stringify(document));
      } catch {
        // Ignore malformed local drawing state; the next interaction retries.
      }
    }
  }

  function applyTimeRange(chart, fromTime, toTime) {
    if (!chart.layout || !chart.preparedSeries.bars.length) return;
    const from = chart.preparedSeries.displayIndexForTime(fromTime);
    const to = chart.preparedSeries.displayIndexForTime(toTime);
    if (from < 0 || to < 0) return;
    const span = Math.max(2, to - from + 1);
    chart.setViewport(
      {
        firstBar: from,
        barSpacing: Math.max(2, Math.min(42, chart.layout.plotWidth / span)),
      },
      true,
    );
  }

  /**
   * Newly created cells follow the active cell when the relevant sync flag is
   * on. Applying this before the first user event keeps layout changes
   * predictable without turning the initial mount into a sync origin.
   */
  function alignAddedCells(ids) {
    if (!ids.length) return;
    const source = getActiveChart();
    if (!source) return;
    const flags = state.sync;
    const viewport = source.getViewport();
    const bars = source.preparedSeries.bars;
    const fromIndex = Math.max(0, Math.min(bars.length - 1, Math.floor(viewport.firstBar)));
    const toIndex = Math.max(0, Math.min(bars.length - 1, Math.ceil(source.timeScale.firstBar + source.timeScale.visibleCount)));
    const fromTime = bars[fromIndex]?.t;
    const toTime = bars[toIndex]?.t;
    for (const id of ids) {
      const target = charts.get(id);
      const targetState = cellState(id);
      if (!target || !targetState) continue;
      if (flags.symbol) {
        targetState.symbol = source.symbol;
        if (target.symbol !== source.symbol) target.setSymbol(source.symbol);
      }
      if (flags.interval) {
        targetState.timeframe = source.timeframe;
        if (target.timeframe !== source.timeframe) target.setTimeframe(source.timeframe);
      }
      if (flags.chartType) {
        targetState.chartType = source.chartType;
        if (target.chartType !== source.chartType) target.setChartType(source.chartType);
      }
      if (flags.viewport || flags.time) {
        scheduleAlignedViewport(id, target, source, { viewport, fromTime, toTime, flags });
      }
      updateBar(id);
    }
  }

  function scheduleAlignedViewport(id, target, source, context, attempt = 0) {
    const apply = () => {
      if (destroyed || target.destroyed || charts.get(id) !== target) return;
      const waitsForSymbol = context.flags.symbol && target.symbol !== source.symbol;
      const waitsForInterval = context.flags.interval && target.timeframe !== source.timeframe;
      if (waitsForSymbol || waitsForInterval || !target.layout || !target.preparedSeries.bars.length) {
        if (attempt < 40) setTimeout(() => scheduleAlignedViewport(id, target, source, context, attempt + 1), 50);
        return;
      }
      if (context.flags.viewport) {
        target.setViewport(context.viewport, true);
      } else if (context.fromTime != null && context.toTime != null) {
        applyTimeRange(target, context.fromTime, context.toTime);
      }
    };
    requestAnimationFrame(apply);
  }

  function wrapOptions(rawOptions, cell) {
    const wrapped = { ...rawOptions };
    for (const event of CHART_EVENTS) {
      const handlerName = `on${event.charAt(0).toUpperCase()}${event.slice(1)}`;
      const original = rawOptions[handlerName];
      wrapped[handlerName] = (payload) => {
        if (typeof original === "function") original(payload);
        handleChartEvent(cell, event, payload);
      };
    }
    return wrapped;
  }

  function mountCell(cell) {
    const index = state.cells.findIndex((item) => item.id === cell.id);
    const el = document.createElement("article");
    el.className = "chart-cell";
    el.dataset.cellId = cell.id;
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", `Chart cell ${index + 1}`);
    const bar = document.createElement("div");
    bar.className = "chart-cell__bar";
    const number = document.createElement("span");
    number.className = "chart-cell__number";
    number.textContent = String(index + 1).padStart(2, "0");
    const title = document.createElement("span");
    title.className = "chart-cell__title";
    const detail = document.createElement("span");
    detail.className = "chart-cell__detail";
    const label = document.createElement("span");
    label.className = "chart-cell__label";
    label.append(title, detail);
    bar.append(number, label);
    const host = document.createElement("div");
    host.className = "chart-host";
    host.dataset.chartHost = cell.id;
    host.setAttribute("aria-label", `Chart ${index + 1}: ${cell.symbol} ${cell.timeframe}`);
    if (cell.id === "cell-1") host.id = "chart-host";
    el.append(bar, host);
    grid.appendChild(el);

    const rawOptions = options.chartOptions?.(cell) ?? {};
    rawOptions.storageKey = rawOptions.storageKey ?? storageKeyFor(cell.id);
    const chart = new AtlasChart(host, wrapOptions(rawOptions, cell));
    charts.set(cell.id, chart);
    const legend = createChartLegend({
      cellId: cell.id,
      chart,
      legacyIds: cell.id === "cell-1",
      collapsed: normalizeLegendCollapsed(cell.legendCollapsed),
      onCollapse: (collapsed) => {
        state = updateWorkspaceCell(state, cell.id, { legendCollapsed: collapsed });
        scheduleSave();
      },
    });
    host.appendChild(legend.element);
    const toolbar = createChartToolbar({ cellId: cell.id, chart });
    host.appendChild(toolbar.element);
    elements.set(cell.id, { el, bar, host, title, detail, label, legend, toolbar });
    updateBar(cell.id);
    legend.applyStatus(chart.getSettings());
    const pending = pendingLegend.get(cell.id);
    if (pending) {
      legend.render(pending);
      pendingLegend.delete(cell.id);
    }

    if (cell.scaleMode && chart.scaleMode !== cell.scaleMode) chart.setScaleMode(cell.scaleMode);
    if (cell.viewport) scheduleViewportRestore(cell.id, chart, cell.viewport);
    el.addEventListener("pointerdown", () => activate(cell.id), true);
    el.addEventListener("focusin", () => activate(cell.id), true);
    bar.addEventListener("click", () => {
      activate(cell.id);
      chart.host.focus({ preventScroll: true });
    });
    return chart;
  }

  function scheduleViewportRestore(cellId, chart, viewport, attempt = 0) {
    const target = { ...viewport };
    const apply = () => {
      if (destroyed || chart.destroyed || charts.get(cellId) !== chart) return;
      if (!chart.layout || !chart.preparedSeries.bars.length) {
        if (attempt < 40) setTimeout(() => scheduleViewportRestore(cellId, chart, target, attempt + 1), 50);
        return;
      }
      chart.setViewport(target, true);
      // Resize/layout can run after the first paint; reapply once so restored
      // viewports are not replaced by the default scroll-to-latest state.
      if (attempt < 2) setTimeout(() => {
        if (!destroyed && !chart.destroyed && charts.get(cellId) === chart) chart.setViewport(target, true);
      }, 80);
    };
    requestAnimationFrame(apply);
  }

  function destroyCell(id) {
    const chart = charts.get(id);
    const record = elements.get(id);
    record?.legend?.destroy();
    record?.toolbar?.destroy();
    if (chart) chart.destroy();
    charts.delete(id);
    elements.delete(id);
    pendingLegend.delete(id);
    record?.el.remove();
  }

  function markSyncReady() {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!destroyed) syncReady = true;
    }));
  }

  function applyLayout(layoutId, requestedCount) {
    syncReady = false;
    const previousActive = state.activeCellId;
    const previousIds = new Set(state.cells.map((cell) => cell.id));
    const next = resizeWorkspace(state, layoutId, requestedCount);
    state = next;
    router.setActive(state.activeCellId);
    const nextIds = new Set(state.cells.map((cell) => cell.id));
    const added = state.cells.filter((cell) => !previousIds.has(cell.id));
    const removed = [...previousIds].filter((id) => !nextIds.has(id));

    // Mount before removal so the active chrome can move safely if needed.
    const mounted = [];
    for (const cell of added) {
      mountCell(cell);
      mounted.push(cell.id);
    }
    updateActiveVisuals();
    if (previousActive !== state.activeCellId) publishActive();
    for (const id of removed) destroyCell(id);
    for (const cell of state.cells) {
      const record = elements.get(cell.id);
      if (record) grid.appendChild(record.el);
    }
    alignAddedCells(mounted);
    applyGrid();
    renderPanel();
    requestAnimationFrame(() => {
      for (const chart of charts.values()) chart.resize();
    });
    saveNow();
    options.onStateChange?.(captureState());
    markSyncReady();
    return { added: mounted, removed };
  }

  function setSync(key, enabled) {
    state = setWorkspaceSyncFlag(state, key, !!enabled);
    renderPanel();
    scheduleSave();
    options.onStateChange?.(captureState());
  }

  function setPanelOpen(open) {
    const next = !!open;
    if (panel) panel.hidden = !next;
    workspaceEl?.classList.toggle("has-workspace-panel", next);
    toggleButton?.setAttribute("aria-expanded", next ? "true" : "false");
    if (storage) {
      try {
        storage.setItem(PANEL_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage failures.
      }
    }
    requestAnimationFrame(() => {
      for (const chart of charts.values()) chart.resize();
    });
  }

  function reset() {
    syncReady = false;
    options.onDetachChrome?.();
    for (const id of [...charts.keys()]) destroyCell(id);
    state = createWorkspaceState({ defaultCell: options.defaults ?? {} });
    router.setActive(state.activeCellId);
    if (storage) {
      try {
        storage.removeItem(WORKSPACE_STORAGE_KEY);
        const keys = [];
        for (let index = 0; index < storage.length; index += 1) {
          const key = storage.key(index);
          if (key?.startsWith("meridian:drawings:v1")) keys.push(key);
        }
        for (const key of keys) storage.removeItem(key);
      } catch {
        // Keep the reset in memory when storage is unavailable.
      }
    }
    for (const cell of state.cells) mountCell(cell);
    applyGrid();
    renderPanel();
    activate(state.activeCellId, true);
    requestAnimationFrame(() => {
      for (const chart of charts.values()) chart.resize();
    });
    saveNow();
    options.onStateChange?.(captureState());
    markSyncReady();
    return state;
  }

  function destroy() {
    destroyed = true;
    if (saveTimer) clearTimeout(saveTimer);
    for (const id of [...charts.keys()]) destroyCell(id);
    window.removeEventListener("beforeunload", saveNow);
  }

  // Panel event delegation.
  layoutsEl?.addEventListener("click", (event) => {
    const button = event.target.closest?.("[data-workspace-layout]");
    if (!button) return;
    applyLayout(button.dataset.workspaceLayout);
  });
  flexCount?.addEventListener("change", () => {
    const layout = workspaceLayout(state.layout);
    if (layout.flexible) applyLayout(layout.id, Number(flexCount.value));
  });
  syncEl?.addEventListener("change", (event) => {
    const input = event.target.closest?.("[data-workspace-sync]");
    if (!input) return;
    setSync(input.dataset.workspaceSync, input.checked);
  });
  cellListEl?.addEventListener("click", (event) => {
    const button = event.target.closest?.("[data-workspace-cell]");
    if (!button) return;
    activate(button.dataset.workspaceCell);
    charts.get(button.dataset.workspaceCell)?.host.focus({ preventScroll: true });
  });
  toggleButton?.addEventListener("click", () => setPanelOpen(panel?.hidden ?? true));
  options.closeButton?.addEventListener("click", () => setPanelOpen(false));

  // Mount the initial workspace.
  for (const cell of state.cells) mountCell(cell);
  applyGrid();
  renderPanel();
  activate(state.activeCellId, true);
  const savedPanel = (() => {
    try {
      return storage?.getItem(PANEL_STORAGE_KEY);
    } catch {
      return null;
    }
  })();
  setPanelOpen(savedPanel == null ? window.innerWidth >= 1120 : savedPanel === "1");
  window.addEventListener("beforeunload", saveNow);
  markSyncReady();

  return {
    get state() {
      return captureState();
    },
    get cells() {
      return state.cells.map((cell) => getCell(cell.id));
    },
    get activeCellId() {
      return state.activeCellId;
    },
    get activeCell() {
      return getActiveCell();
    },
    get activeChart() {
      return getActiveChart();
    },
    get lastSync() {
      return lastSync;
    },
    getCell,
    getChart: chartFor,
    activate,
    setLayout: applyLayout,
    setFlexCount(count) {
      return applyLayout("3x3", Number(count));
    },
    setSync,
    setPanelOpen,
    reset,
    saveNow,
    scheduleSave,
    refreshLegends,
    destroy,
    captureState,
  };
}
