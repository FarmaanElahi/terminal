/**
 * One workspace cell: durable state plus an optional live chart instance.
 *
 * A dormant cell keeps its state and DOM shell but owns no AtlasChart. The
 * workspace mounts and destroys instances as the layout rectangle changes.
 */

import { AtlasChart } from "../chart.js";
import type { ChartFeed } from "../core/feed.js";
import { cloneChartSettings } from "../core/chart-settings.js";
import type { ChartSettings } from "../core/chart-settings.js";
import type { ChartTypeOptions } from "../core/chart-types.js";
import { DRAWING_DOCUMENT_VERSION, parseDrawingDocument } from "../core/drawings.js";
import type { StudyInstance } from "../core/study-types.js";
import type { InputValue } from "../core/script-engine.js";
import { resolveWorkspaceScript } from "./script-registry.js";
import type { WorkspaceScriptResolver } from "./script-registry.js";
import type { ChartType, Timeframe } from "../core/types.js";
import type { StoredIndicator } from "./indicator.js";
import type { WorkspaceCellState } from "./state.js";
import type { ThemeName } from "./theme.js";
import type { WorkspaceCell } from "./types.js";

export type CellSyncChange =
  | { type: "symbol"; symbol: string; timeframe: Timeframe }
  | { type: "style"; settings: ChartSettings }
  | { type: "time"; fromTime: number; toTime: number }
  | { type: "crosshair"; time: number | null };

export interface WorkspaceCellHooks {
  getFeed(): ChartFeed | null;
  getTheme(): ThemeName;
  getScriptResolver(): WorkspaceScriptResolver | undefined;
  isActive(id: string): boolean;
  isSyncSuppressed(): boolean;
  activate(id: string): void;
  stateChanged(cell: WorkspaceCellImpl): void;
  loadingChanged(cell: WorkspaceCellImpl, loading: boolean): void;
  sync(origin: WorkspaceCellImpl, change: CellSyncChange): void;
  error(cell: WorkspaceCellImpl, error: Error): void;
}

export class WorkspaceCellImpl implements WorkspaceCell {
  readonly id: string;
  readonly element: HTMLElement;
  private readonly chartHost: HTMLElement;
  private readonly ribbon: HTMLElement;
  private readonly hooks: WorkspaceCellHooks;
  private cellState: WorkspaceCellState;
  private unsubscribers: (() => void)[] = [];
  private skippedScripts: StoredIndicator[] = [];
  private suppressStudiesCapture = false;
  private loading = false;
  chart: AtlasChart | null = null;

  constructor(state: WorkspaceCellState, document: Document, hooks: WorkspaceCellHooks) {
    this.id = state.id;
    this.cellState = state;
    this.hooks = hooks;

    const element = document.createElement("div");
    element.className = "atlas-workspace-cell";
    element.setAttribute("data-atlas-workspace-cell", "");
    element.setAttribute("data-cell-id", state.id);
    element.setAttribute("role", "gridcell");
    element.setAttribute("tabindex", "-1");
    element.style.position = "relative";
    element.style.minWidth = "0";
    element.style.minHeight = "0";
    element.style.overflow = "hidden";
    element.style.background = "var(--atlas-cell-background, #0f1218)";
    element.addEventListener("pointerdown", () => this.hooks.activate(this.id));
    element.addEventListener("focusin", () => this.hooks.activate(this.id));
    this.element = element;

    const chartHost = document.createElement("div");
    chartHost.className = "atlas-workspace-cell__chart";
    chartHost.setAttribute("data-atlas-workspace-cell-chart", "");
    chartHost.style.position = "absolute";
    chartHost.style.inset = "0";
    element.appendChild(chartHost);
    this.chartHost = chartHost;

    const ribbon = document.createElement("div");
    ribbon.className = "atlas-workspace-cell__ribbon";
    ribbon.setAttribute("data-atlas-cell-ribbon", "");
    ribbon.setAttribute("aria-hidden", "true");
    ribbon.style.position = "absolute";
    ribbon.style.top = "0";
    ribbon.style.left = "0";
    ribbon.style.zIndex = "3";
    ribbon.style.pointerEvents = "none";
    ribbon.style.padding = "2px 6px";
    ribbon.style.fontSize = "10px";
    ribbon.style.letterSpacing = "0.04em";
    ribbon.style.textTransform = "uppercase";
    ribbon.style.opacity = "0";
    ribbon.style.background = "var(--atlas-cell-ribbon, #4c8dff)";
    ribbon.style.color = "var(--atlas-accent-text, #fff)";
    ribbon.textContent = state.id;
    element.appendChild(ribbon);
    this.ribbon = ribbon;

    this.refreshMetadata();
  }

  get state(): WorkspaceCellState {
    return this.cellState;
  }

  get symbol(): string {
    return this.cellState.symbol;
  }

  get timeframe(): Timeframe {
    return this.cellState.timeframe;
  }

  get chartType(): ChartType {
    return this.cellState.chartType;
  }

  get isLoading(): boolean {
    return this.loading;
  }

  mount(): void {
    if (this.chart) return;
    const feed = this.hooks.getFeed();
    this.suppressStudiesCapture = true;
    try {
      const chart = new AtlasChart(this.chartHost, {
        ...(feed ? { feed } : {}),
        symbol: this.cellState.symbol,
        timeframe: this.cellState.timeframe,
        chartType: this.cellState.chartType,
        chartTypeOptions: { ...this.cellState.chartTypeOptions },
        theme: this.hooks.getTheme(),
        settings: this.cellState.settings,
        studyInstances: this.nativeStudyInstances(),
        ...(this.cellState.paneLayout ? { paneLayout: this.cellState.paneLayout } : {}),
        persistence: false,
      });
      this.chart = chart;
      this.subscribe(chart);
      void this.restoreScriptStudies(chart);
      chart.importDrawings(JSON.stringify(this.cellState.drawings));
      if (this.cellState.viewport) {
        const viewport = this.cellState.viewport;
        void chart.whenReady()
          .then(() => {
            if (this.chart === chart) chart.setViewport(viewport, true);
          })
          .catch(() => {
            // Readiness failures surface through the chart's error event.
          });
      }
    } catch (error) {
      this.suppressStudiesCapture = false;
      this.hooks.error(this, error instanceof Error ? error : new Error(String(error)));
    }
  }

  unmount(capture = true): void {
    const chart = this.chart;
    if (!chart) return;
    if (capture) this.captureFromChart(chart);
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers = [];
    this.chart = null;
    this.loading = false;
    chart.destroy();
    while (this.chartHost.children[0]) this.chartHost.removeChild(this.chartHost.children[0]);
  }

  destroy(): void {
    this.unmount();
    this.element.remove();
  }

  setState(next: WorkspaceCellState): void {
    if (next === this.cellState) return;
    const previous = this.cellState;
    this.cellState = next;
    this.refreshMetadata();

    const chart = this.chart;
    if (chart && JSON.stringify(previous.studies) !== JSON.stringify(next.studies)) {
      this.skippedScripts = [];
      this.unmount(false);
      this.mount();
      this.hooks.stateChanged(this);
      return;
    }
    if (chart) {
      if (previous.symbol !== next.symbol) chart.setSymbol(next.symbol);
      if (previous.timeframe !== next.timeframe) chart.setTimeframe(next.timeframe);
      if (previous.chartType !== next.chartType) chart.setChartType(next.chartType);
      if (JSON.stringify(previous.settings) !== JSON.stringify(next.settings)) {
        chart.setSettings(next.settings);
      }
      if (JSON.stringify(previous.chartTypeOptions) !== JSON.stringify(next.chartTypeOptions)) {
        chart.setChartTypeOptions(next.chartTypeOptions);
      }
      if (previous.paneLayout && next.paneLayout &&
        JSON.stringify(previous.paneLayout) !== JSON.stringify(next.paneLayout)) {
        chart.setPaneLayout(next.paneLayout);
      }
      if (previous.viewport && next.viewport &&
        JSON.stringify(previous.viewport) !== JSON.stringify(next.viewport)) {
        chart.setViewport(next.viewport, true);
      }
      if (JSON.stringify(previous.drawings) !== JSON.stringify(next.drawings)) {
        chart.importDrawings(JSON.stringify(next.drawings));
      }
    }
    this.hooks.stateChanged(this);
  }

  setActiveVisual(active: boolean): void {
    this.element.setAttribute("data-atlas-cell-active", active ? "true" : "false");
    this.element.setAttribute("aria-selected", active ? "true" : "false");
    this.ribbon.style.opacity = active ? "1" : "0";
    this.element.style.boxShadow = active ? "inset 0 0 0 1px var(--atlas-cell-active, #4c8dff)" : "";
  }

  addIndicator(type: string): void {
    const chart = this.chart;
    if (!chart) return;
    let addedId: string | null = null;
    chart.history.run({
      label: `Add ${type}`,
      do: () => {
        addedId = chart.addStudy(type);
      },
      undo: () => {
        if (addedId) chart.removeStudy(addedId);
      },
    });
    this.captureStudies(chart, true);
  }

  removeIndicator(id: string): void {
    this.skippedScripts = this.skippedScripts.filter((study) => study.id !== id);
    const chart = this.chart;
    if (!chart) return;
    const before = cloneStudyInstances(chart.studyInstances);
    chart.history.run({
      label: "Remove indicator",
      do: () => chart.removeStudy(id),
      undo: () => chart.setStudies(before),
    });
    this.captureStudies(chart, true);
  }

  setSymbol(symbol: string): void {
    const normalized = symbol.trim();
    if (!normalized) return;
    if (this.chart) this.chart.setSymbol(normalized);
    else {
      this.cellState.symbol = normalized;
      this.refreshMetadata();
      this.hooks.stateChanged(this);
    }
  }

  setTimeframe(timeframe: Timeframe): void {
    if (this.chart) this.chart.setTimeframe(timeframe);
    else {
      this.cellState.timeframe = timeframe;
      this.refreshMetadata();
      this.hooks.stateChanged(this);
    }
  }

  setChartType(chartType: ChartType): void {
    if (this.chart) this.chart.setChartType(chartType);
    else {
      this.cellState.chartType = chartType;
      this.refreshMetadata();
      this.hooks.stateChanged(this);
    }
  }

  applyStyle(settings: ChartSettings): void {
    // Style sync never carries chart type configuration.
    const next = cloneChartSettings(settings);
    next.symbol.chartTypeOptions = { ...this.cellState.chartTypeOptions };
    if (this.chart) this.chart.setSettings(next);
    else {
      this.cellState.settings = cloneChartSettings(next);
      this.hooks.stateChanged(this);
    }
  }

  applyTimeRange(fromTime: number, toTime: number): void {
    const chart = this.chart;
    if (!chart) return;
    const from = Math.max(0, chart.getIndexForTime(fromTime));
    const to = Math.max(from, chart.getIndexForTime(toTime));
    const targetCount = Math.max(1, to - from + 1);
    const spacing = chart.timeScale.barSpacing * chart.timeScale.visibleCount / targetCount;
    chart.setViewport({ firstBar: from, barSpacing: spacing }, true);
    this.cellState.viewport = chart.getViewport();
    this.hooks.stateChanged(this);
  }

  applyCrosshair(time: number | null): void {
    const chart = this.chart;
    if (!chart) return;
    if (time == null) {
      chart.clearCrosshair();
      return;
    }
    chart.setCrosshairAt(Math.max(0, chart.getIndexForTime(time)));
  }

  applyTheme(theme: ThemeName): void {
    this.chart?.setTheme(theme);
  }

  private subscribe(chart: AtlasChart): void {
    this.unsubscribers.push(
      chart.on("symbol", (payload) => {
        this.cellState.symbol = payload.symbol;
        this.cellState.timeframe = payload.timeframe;
        this.refreshMetadata();
        this.hooks.stateChanged(this);
        if (this.shouldOriginate()) {
          this.hooks.sync(this, {
            type: "symbol",
            symbol: payload.symbol,
            timeframe: payload.timeframe,
          });
        }
      }),
      chart.on("chartType", (chartType) => {
        this.cellState.chartType = chartType;
        this.refreshMetadata();
        this.hooks.stateChanged(this);
      }),
      chart.on("settings", (settings) => {
        this.cellState.settings = cloneChartSettings(settings);
        this.cellState.chartTypeOptions = { ...settings.symbol.chartTypeOptions };
        this.hooks.stateChanged(this);
        if (this.shouldOriginate()) {
          this.hooks.sync(this, {
            type: "style",
            settings: cloneChartSettings(settings),
          });
        }
      }),
      chart.on("viewport", (payload) => {
        this.cellState.viewport = {
          from: payload.from,
          to: payload.to,
          barSpacing: payload.barSpacing,
          firstBar: payload.firstBar,
          rightOffset: payload.rightOffset,
        };
        this.hooks.stateChanged(this);
        if (this.shouldOriginate()) {
          this.hooks.sync(this, {
            type: "time",
            fromTime: payload.fromTime,
            toTime: payload.toTime,
          });
        }
      }),
      chart.on("paneLayout", (payload) => {
        this.cellState.paneLayout = payload.paneLayout;
        this.hooks.stateChanged(this);
      }),
      chart.on("drawings", () => {
        const document = parseDrawingDocument(chart.exportDrawings());
        if (document) this.cellState.drawings = document;
        this.hooks.stateChanged(this);
      }),
      chart.on("loading", (payload) => {
        this.loading = payload.loading;
        this.hooks.loadingChanged(this, payload.loading);
      }),
      chart.on("studies", () => this.captureStudies(chart, true)),
      chart.on("crosshair", (payload) => {
        if (this.shouldOriginate()) {
          this.hooks.sync(this, { type: "crosshair", time: payload?.time ?? null });
        }
      }),
      chart.on("error", (error) => {
        this.hooks.error(this, error);
      }),
    );
  }

  private shouldOriginate(): boolean {
    return this.hooks.isActive(this.id) && !this.hooks.isSyncSuppressed();
  }

  private captureFromChart(chart: AtlasChart): void {
    this.cellState.symbol = chart.symbol;
    this.cellState.timeframe = chart.timeframe;
    this.cellState.chartType = chart.chartType;
    this.cellState.settings = cloneChartSettings(chart.getSettings());
    this.cellState.chartTypeOptions = { ...chart.chartTypeOptions };
    this.cellState.paneLayout = chart.getPaneLayout();
    this.cellState.viewport = chart.getViewport();
    this.captureStudies(chart, false);
    const drawings = parseDrawingDocument(chart.exportDrawings());
    if (drawings) this.cellState.drawings = drawings;
    else {
      this.cellState.drawings = { version: DRAWING_DOCUMENT_VERSION, byKey: {} };
    }
    this.refreshMetadata();
  }

  private async restoreScriptStudies(chart: AtlasChart): Promise<void> {
    this.skippedScripts = [];
    for (const stored of this.cellState.studies) {
      if (stored.kind !== "script" || !stored.scriptId) continue;
      const resolution = await resolveWorkspaceScript(
        this.hooks.getScriptResolver(),
        stored.scriptId,
        stored.scriptVersion,
      );
      if (this.chart !== chart) return;
      if (!resolution) {
        this.skippedScripts.push({ ...stored, inputs: { ...stored.inputs } });
        this.hooks.error(
          this,
          new Error(`Indicator script ${stored.scriptId}${stored.scriptVersion ? `@${stored.scriptVersion}` : ""} is missing or incompatible; it was skipped.`),
        );
        continue;
      }
      chart.registerScriptEngine(resolution.engine);
      try {
        await chart.addScriptStudy({
          id: stored.id,
          reference: {
            ...resolution.reference,
            scriptId: stored.scriptId,
            ...(stored.scriptVersion ? { revision: stored.scriptVersion } : {}),
          },
          inputs: stored.inputs as Record<string, InputValue>,
          config: {
            visible: stored.visible,
            ...(stored.paneId ? { paneId: stored.paneId } : {}),
            scaleId: stored.scaleId,
            ...(stored.plots ? { plots: stored.plots as StudyInstance["plots"] } : {}),
          },
        });
      } catch (error) {
        if (this.chart !== chart) return;
        this.skippedScripts.push({ ...stored, inputs: { ...stored.inputs } });
        this.hooks.error(this, error instanceof Error ? error : new Error(String(error)));
      }
    }
    if (this.chart !== chart) return;
    this.suppressStudiesCapture = false;
    this.captureStudies(chart, true);
  }

  private nativeStudyInstances(): StudyInstance[] {
    const instances: StudyInstance[] = [];
    for (const stored of this.cellState.studies) {
      if (stored.kind !== "native" || !stored.type) continue;
      instances.push({
        id: stored.id,
        type: stored.type,
        inputs: stored.inputs as StudyInstance["inputs"],
        visible: stored.visible,
        ...(stored.paneId ? { paneId: stored.paneId } : {}),
        scaleId: stored.scaleId,
        ...(stored.plots ? { plots: stored.plots as StudyInstance["plots"] } : {}),
      });
    }
    return instances;
  }

  private captureStudies(chart: AtlasChart, notify: boolean): void {
    if (this.suppressStudiesCapture) return;
    const catalog = new Map(chart.getStudyCatalog().map((entry) => [entry.id, entry]));
    const active: StoredIndicator[] = chart.studyInstances.map((instance): StoredIndicator => {
      const definition = catalog.get(instance.type);
      return {
        id: instance.id,
        kind: instance.script ? "script" : "native",
        ...(instance.script
          ? {
              scriptId: instance.script.scriptId,
              ...(instance.script.revision ? { scriptVersion: instance.script.revision } : {}),
            }
          : { type: instance.type }),
        name: definition?.name ?? instance.type,
        inputs: { ...instance.inputs },
        visible: instance.visible !== false,
        paneId: instance.paneId ?? null,
        scaleId: instance.scaleId ?? null,
        ...(instance.plots ? { plots: { ...instance.plots } } : {}),
      };
    });
    const activeIds = new Set(active.map((study) => study.id));
    this.cellState.studies = [
      ...active,
      ...this.skippedScripts.filter((study) => !activeIds.has(study.id)),
    ];
    if (notify) this.hooks.stateChanged(this);
  }

  private refreshMetadata(): void {
    this.element.setAttribute("data-symbol", this.cellState.symbol);
    this.element.setAttribute("data-timeframe", String(this.cellState.timeframe));
    this.element.setAttribute("data-chart-type", this.cellState.chartType);
    this.element.setAttribute("aria-label", `Chart cell ${this.id}, ${this.cellState.symbol}`);
    this.ribbon.textContent = this.id;
  }
}

function cloneStudyInstances(instances: readonly StudyInstance[]): StudyInstance[] {
  return JSON.parse(JSON.stringify(instances)) as StudyInstance[];
}
