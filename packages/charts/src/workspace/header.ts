/**
 * Exactly one shared workspace header.
 *
 * The header always reflects the active cell's state. Controls never own chart
 * instances; they call workspace APIs so persistence and sync stay centralized.
 */

import type { AtlasChart } from "../chart.js";
import { CHART_TYPE_OPTIONS } from "../core/chart-types.js";
import { formatTimeframe, parseTimeframe, timeframeEquals, timeframeLabel } from "../core/timeframe.js";
import type { ChartType, Timeframe } from "../core/types.js";
import { WorkspaceLayoutPicker } from "./layout-picker.js";
import { registeredWidgetActions } from "./registry.js";
import type { WorkspaceLayout, WorkspaceSync } from "./state.js";
import type { ThemeName } from "./theme.js";
import type { WidgetActionContext } from "./widget-action.js";
import type { Unsubscribe } from "./types.js";
import type { AtlasWorkspace } from "./workspace.js";

type HeaderPopover = "symbol" | "timeframe" | "indicators" | "replay";

export class WorkspaceHeader {
  readonly element: HTMLElement;
  private readonly workspace: AtlasWorkspace;
  private readonly document: Document;
  private readonly unsubscribers: Unsubscribe[] = [];
  private readonly symbolButton: HTMLButtonElement;
  private readonly symbolPopover: HTMLElement;
  private readonly symbolInput: HTMLInputElement;
  private readonly symbolError: HTMLElement;
  private readonly timeframeChips: HTMLElement;
  private readonly timeframeButton: HTMLButtonElement;
  private readonly timeframePopover: HTMLElement;
  private readonly chartTypeSelect: HTMLSelectElement;
  private readonly actionsSlot: HTMLElement;
  private readonly rightActionsSlot: HTMLElement;
  private readonly layoutPicker: WorkspaceLayoutPicker;
  private readonly indicatorsButton: HTMLButtonElement;
  private readonly indicatorsPopover: HTMLElement;
  private readonly replayButton: HTMLButtonElement;
  private readonly replayPopover: HTMLElement;
  private readonly undoButton: HTMLButtonElement;
  private readonly redoButton: HTMLButtonElement;
  private readonly activeCellLabel: HTMLElement;
  private activeChart: AtlasChart | null = null;
  private chartHistoryUnsubscribe: Unsubscribe | null = null;
  private openPopover: HeaderPopover | null = null;
  private returnFocus: HTMLElement | null = null;
  private timeframeError: HTMLElement | null = null;
  private timeframeCustomInput: HTMLInputElement | null = null;
  private theme: ThemeName;
  private destroyed = false;

  constructor(workspace: AtlasWorkspace, options: { document: Document }) {
    this.workspace = workspace;
    this.document = options.document;
    this.theme = workspace.getTheme();

    const element = this.document.createElement("header");
    element.className = "atlas-workspace-header";
    element.setAttribute("data-atlas-workspace-header", "");
    element.setAttribute("role", "banner");
    element.setAttribute("aria-label", "Workspace header");
    element.style.display = "flex";
    element.style.alignItems = "center";
    element.style.gap = "8px";
    element.style.padding = "5px 8px";
    element.style.minHeight = "38px";
    element.style.flex = "0 0 auto";
    element.style.position = "relative";
    element.style.zIndex = "20";
    element.style.background = "var(--atlas-header-background, #141820)";
    element.style.borderBottom = "1px solid var(--atlas-border, #2d3440)";
    element.style.color = "var(--atlas-text, #e7eaf0)";
    this.element = element;

    const left = this.document.createElement("div");
    left.style.display = "flex";
    left.style.alignItems = "center";
    left.style.gap = "6px";
    element.appendChild(left);

    const symbolWrap = this.document.createElement("div");
    symbolWrap.style.position = "relative";
    left.appendChild(symbolWrap);
    this.symbolButton = this.button("symbol-trigger", "NVDA", "Change symbol");
    this.symbolButton.setAttribute("aria-haspopup", "dialog");
    symbolWrap.appendChild(this.symbolButton);
    const symbolPopover = this.popover("Symbol");
    symbolWrap.appendChild(symbolPopover);
    this.symbolPopover = symbolPopover;
    const symbolForm = this.document.createElement("form");
    symbolForm.style.display = "flex";
    symbolForm.style.gap = "6px";
    const symbolInput = this.document.createElement("input");
    symbolInput.type = "text";
    symbolInput.setAttribute("data-atlas-header-symbol-input", "");
    symbolInput.setAttribute("aria-label", "Symbol");
    symbolInput.setAttribute("placeholder", "Symbol");
    symbolInput.style.width = "140px";
    symbolInput.style.padding = "5px 7px";
    symbolInput.style.borderRadius = "5px";
    symbolInput.style.border = "1px solid var(--atlas-border, #2d3440)";
    symbolInput.style.background = "var(--atlas-input, #10131a)";
    symbolInput.style.color = "inherit";
    symbolForm.appendChild(symbolInput);
    const applySymbolButton = this.button("symbol-apply", "Apply", "Apply symbol");
    applySymbolButton.addEventListener("click", () => this.applySymbol());
    symbolForm.appendChild(applySymbolButton);
    symbolForm.addEventListener("submit", (event) => {
      event.preventDefault?.();
      this.applySymbol();
    });
    symbolPopover.appendChild(symbolForm);
    const symbolError = this.document.createElement("div");
    symbolError.setAttribute("role", "alert");
    symbolError.style.marginTop = "6px";
    symbolError.style.fontSize = "11px";
    symbolError.style.color = "#ffb4b4";
    symbolPopover.appendChild(symbolError);
    this.symbolInput = symbolInput;
    this.symbolError = symbolError;

    const timeframeWrap = this.document.createElement("div");
    timeframeWrap.style.position = "relative";
    timeframeWrap.style.display = "flex";
    timeframeWrap.style.alignItems = "center";
    timeframeWrap.style.gap = "4px";
    left.appendChild(timeframeWrap);
    const chips = this.document.createElement("div");
    chips.style.display = "flex";
    chips.style.alignItems = "center";
    chips.style.gap = "3px";
    timeframeWrap.appendChild(chips);
    this.timeframeChips = chips;
    this.timeframeButton = this.button("timeframe-trigger", "⌄", "More timeframes");
    this.timeframeButton.setAttribute("aria-haspopup", "dialog");
    timeframeWrap.appendChild(this.timeframeButton);
    const timeframePopover = this.popover("Timeframes");
    timeframeWrap.appendChild(timeframePopover);
    this.timeframePopover = timeframePopover;

    const chartTypeWrap = this.document.createElement("div");
    chartTypeWrap.style.position = "relative";
    left.appendChild(chartTypeWrap);
    const chartTypeSelect = this.document.createElement("select");
    chartTypeSelect.setAttribute("aria-label", "Chart type");
    chartTypeSelect.setAttribute("data-atlas-header-chart-type", "");
    chartTypeSelect.style.padding = "5px 6px";
    chartTypeSelect.style.borderRadius = "5px";
    chartTypeSelect.style.border = "1px solid var(--atlas-border, #2d3440)";
    chartTypeSelect.style.background = "var(--atlas-button, #202735)";
    chartTypeSelect.style.color = "inherit";
    for (const option of CHART_TYPE_OPTIONS) {
      const entry = this.document.createElement("option");
      entry.value = option.id;
      entry.textContent = option.label;
      chartTypeSelect.appendChild(entry);
    }
    chartTypeSelect.addEventListener("change", () => {
      const value = chartTypeSelect.value as ChartType;
      try {
        this.workspace.setChartType(value);
      } catch {
        this.refresh();
      }
    });
    chartTypeWrap.appendChild(chartTypeSelect);
    this.chartTypeSelect = chartTypeSelect;

    const actions = this.document.createElement("div");
    actions.setAttribute("data-atlas-header-actions", "");
    actions.style.display = "flex";
    actions.style.alignItems = "center";
    actions.style.gap = "4px";
    actions.style.flex = "1";
    left.appendChild(actions);
    this.actionsSlot = actions;

    const activeCellLabel = this.document.createElement("span");
    activeCellLabel.setAttribute("data-atlas-header-active-cell", "");
    activeCellLabel.style.fontSize = "11px";
    activeCellLabel.style.opacity = "0.65";
    activeCellLabel.style.marginLeft = "4px";
    element.appendChild(activeCellLabel);
    this.activeCellLabel = activeCellLabel;

    const right = this.document.createElement("div");
    right.style.display = "flex";
    right.style.alignItems = "center";
    right.style.gap = "4px";
    element.appendChild(right);

    const rightActions = this.document.createElement("div");
    rightActions.setAttribute("data-atlas-header-actions-right", "");
    rightActions.style.display = "flex";
    rightActions.style.alignItems = "center";
    rightActions.style.gap = "4px";
    right.appendChild(rightActions);
    this.rightActionsSlot = rightActions;

    this.layoutPicker = new WorkspaceLayoutPicker({
      document: this.document,
      layout: workspace.getLayout(),
      sync: workspace.getSync(),
      theme: this.theme,
      onLayout: (layout) => {
        if (workspace.isSingleChartMode()) return;
        workspace.setLayout(layout);
      },
      onSync: (key, value) => workspace.setSyncFlag(key, value),
    });
    right.appendChild(this.layoutPicker.element);

    this.indicatorsButton = this.button("indicators", "Indicators", "Indicators");
    this.indicatorsButton.setAttribute("aria-haspopup", "dialog");
    right.appendChild(this.indicatorsButton);
    const indicatorsWrap = this.document.createElement("div");
    indicatorsWrap.style.position = "relative";
    right.appendChild(indicatorsWrap);
    right.removeChild(this.indicatorsButton);
    indicatorsWrap.appendChild(this.indicatorsButton);
    const indicatorsPopover = this.popover("Indicators");
    indicatorsWrap.appendChild(indicatorsPopover);
    this.indicatorsPopover = indicatorsPopover;

    const replayWrap = this.document.createElement("div");
    replayWrap.style.position = "relative";
    right.appendChild(replayWrap);
    this.replayButton = this.button("replay", "Replay", "Replay");
    this.replayButton.setAttribute("aria-haspopup", "dialog");
    replayWrap.appendChild(this.replayButton);
    const replayPopover = this.popover("Replay");
    replayWrap.appendChild(replayPopover);
    this.replayPopover = replayPopover;

    this.undoButton = this.button("undo", "Undo", "Undo active cell edit");
    this.redoButton = this.button("redo", "Redo", "Redo active cell edit");
    right.appendChild(this.undoButton);
    right.appendChild(this.redoButton);
    this.undoButton.addEventListener("click", () => {
      this.activeChart?.undo();
      this.refreshUndoRedo();
    });
    this.redoButton.addEventListener("click", () => {
      this.activeChart?.redo();
      this.refreshUndoRedo();
    });

    this.symbolButton.addEventListener("click", () =>
      this.togglePopover("symbol", this.symbolButton, this.symbolPopover, this.symbolInput),
    );
    this.symbolInput.addEventListener("keydown", (event) => {
      if (event.key === "Escape") this.closePopover();
    });
    this.timeframeButton.addEventListener("click", () =>
      this.togglePopover("timeframe", this.timeframeButton, this.timeframePopover, this.timeframePopover),
    );
    this.indicatorsButton.addEventListener("click", () =>
      this.togglePopover("indicators", this.indicatorsButton, this.indicatorsPopover, this.indicatorsPopover),
    );
    this.replayButton.addEventListener("click", () =>
      this.togglePopover("replay", this.replayButton, this.replayPopover, this.replayPopover),
    );

    this.unsubscribers.push(
      workspace.on("cell:active", () => this.refresh()),
      workspace.on("layout:changed", () => this.refresh()),
      workspace.on("workspace:switched", () => this.refresh()),
      workspace.on("state:changed", () => this.refresh()),
      workspace.on("theme:changed", ({ theme }) => this.setTheme(theme)),
      workspace.on("replay:start", () => this.refreshReplayState()),
      workspace.on("replay:step", () => this.refreshReplayState()),
      workspace.on("replay:tick", () => this.refreshReplayState()),
      workspace.on("replay:pause", () => this.refreshReplayState()),
      workspace.on("replay:stop", () => this.refreshReplayState()),
    );

    this.layoutPicker.setEnabled(!workspace.isSingleChartMode());
    this.setTheme(this.theme);
    this.refresh();
  }

  refresh(): void {
    if (this.destroyed) return;
    let cell;
    try {
      cell = this.workspace.activeCell;
    } catch {
      return;
    }
    const chart = cell.chart;
    this.element.setAttribute("data-active-cell-id", cell.id);
    this.symbolButton.textContent = cell.symbol;
    this.activeCellLabel.textContent = `${cell.symbol} · ${timeframeLabel(cell.timeframe)}`;
    this.renderTimeframeChips(cell.symbol, cell.timeframe, chart);
    this.chartTypeSelect.value = cell.chartType;
    const syncLayout = this.workspace.getLayout();
    this.layoutPicker.setLayout(syncLayout);
    this.layoutPicker.setSync(this.workspace.getSync());
    this.layoutPicker.setEnabled(!this.workspace.isSingleChartMode());
    this.syncActiveChart(chart);
    this.refreshUndoRedo();
    this.renderWidgetActions();
    if (this.openPopover === "replay") this.renderReplayPopover();
  }

  private refreshReplayState(): void {
    if (this.openPopover === "replay") this.renderReplayPopover();
  }

  openSymbolSearch(query?: string): void {
    if (this.openPopover !== "symbol") {
      this.togglePopover("symbol", this.symbolButton, this.symbolPopover, this.symbolInput);
    }
    this.symbolInput.value = query ?? "";
    this.symbolInput.focus();
  }

  openIntervalPalette(seed?: string): void {
    if (this.openPopover !== "timeframe") {
      this.togglePopover("timeframe", this.timeframeButton, this.timeframePopover, this.timeframePopover);
    }
    if (seed !== undefined && this.timeframeCustomInput) {
      this.timeframeCustomInput.value = seed;
      this.timeframeCustomInput.focus();
    }
  }

  private renderWidgetActions(): void {
    clearChildren(this.actionsSlot);
    clearChildren(this.rightActionsSlot);
    const cell = this.workspace.activeCell;
    const chart = cell.chart;
    if (!chart) return;
    const context = this.widgetContext();
    if (!context) return;
    const actions = [...registeredWidgetActions()].sort((a, b) => {
      const order = (a.order ?? 0) - (b.order ?? 0);
      return order !== 0 ? order : a.id.localeCompare(b.id);
    });
    for (const action of actions) {
      let visible = true;
      try {
        visible = action.when ? action.when(context) : true;
      } catch {
        visible = false;
      }
      if (!visible) continue;
      const button = this.document.createElement("button");
      button.type = "button";
      button.setAttribute("data-atlas-widget-action", action.id);
      button.setAttribute("aria-label", action.label);
      button.setAttribute("title", action.label);
      if (action.iconOnly) {
        const glyph = actionGlyph(action.icon);
        button.textContent = glyph ?? action.label;
        button.style.width = "26px";
        button.style.height = "24px";
        button.style.padding = "0";
      } else {
        button.textContent = action.label;
        button.style.padding = "4px 7px";
      }
      button.style.borderRadius = "5px";
      button.style.border = "1px solid var(--atlas-border, #2d3440)";
      button.style.background = "var(--atlas-button, #202735)";
      button.style.color = "inherit";
      button.style.cursor = "pointer";
      button.style.fontSize = "12px";
      button.addEventListener("click", () => {
        const fresh = this.widgetContext();
        if (!fresh) return;
        try {
          if (action.when && !action.when(fresh)) return;
          action.run(fresh);
        } catch (error) {
          this.workspace.notifyError(error instanceof Error ? error : new Error(String(error)));
        }
      });
      const target = action.align === "right" ? this.rightActionsSlot : this.actionsSlot;
      target.appendChild(button);
    }
  }

  private widgetContext(): WidgetActionContext | null {
    let cell;
    try {
      cell = this.workspace.activeCell;
    } catch {
      return null;
    }
    const chart = cell.chart;
    if (!chart) return null;
    return {
      workspace: this.workspace,
      activeCell: cell,
      chart,
      symbol: cell.symbol,
      timeframe: cell.timeframe,
      chartType: cell.chartType,
      setSymbol: (symbol) => this.workspace.setSymbol(symbol),
      setTimeframe: (timeframe) => this.workspace.setTimeframe(timeframe),
      setChartType: (chartType) => this.workspace.setChartType(chartType),
      setLayout: (layout) => this.workspace.setLayout(layout),
      openDock: (id) => this.workspace.docks.open(id),
      closeDock: (placement) => this.workspace.docks.close(placement),
      openWorkspacePicker: () => this.workspace.workspaces.openPicker(),
      replay: this.workspace.replay,
      toast: (message) => this.workspace.toast(message),
      requestSave: () => this.workspace.requestSave(),
      host: this.workspace.getHost(),
    };
  }

  setTheme(theme: ThemeName): void {
    this.theme = theme;
    this.element.setAttribute("data-atlas-theme", theme);
    this.layoutPicker.setTheme(theme);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers.length = 0;
    this.chartHistoryUnsubscribe?.();
    this.chartHistoryUnsubscribe = null;
    this.layoutPicker.destroy();
    this.closePopover(false);
    this.element.remove();
  }

  private applySymbol(): void {
    const value = this.symbolInput.value.trim();
    if (!value) {
      this.symbolError.textContent = "Symbol is required.";
      return;
    }
    try {
      this.workspace.setSymbol(value);
      this.symbolError.textContent = "";
      this.closePopover();
    } catch (error) {
      this.symbolError.textContent = error instanceof Error ? error.message : "Symbol was rejected.";
    }
  }

  private renderTimeframeChips(symbol: string, current: Timeframe, chart: AtlasChart | null): void {
    clearChildren(this.timeframeChips);
    const available = chart?.getAvailableTimeframes() ?? [current];
    const favorites = this.favoriteTimeframes(symbol, current, available);
    for (const timeframe of favorites) {
      const chip = this.button(
        `timeframe-${formatTimeframe(timeframe)}`,
        timeframeLabel(timeframe),
        `Set timeframe ${timeframeLabel(timeframe)}`,
      );
      chip.setAttribute("data-atlas-timeframe", formatTimeframe(timeframe));
      if (timeframeEquals(timeframe, current)) {
        chip.setAttribute("data-atlas-timeframe-active", "true");
        chip.style.borderColor = "var(--atlas-accent, #4c8dff)";
        chip.style.background = "var(--atlas-accent-soft, #1d2636)";
      }
      chip.addEventListener("click", () => this.applyTimeframe(timeframe));
      this.timeframeChips.appendChild(chip);
    }
  }

  private favoriteTimeframes(
    symbol: string,
    current: Timeframe,
    available: readonly Timeframe[],
  ): Timeframe[] {
    const favorites = this.workspace.getTimeframeFavorites(symbol);
    const candidates = favorites.length
      ? favorites
      : [current, ...available.filter((timeframe) => ["1D", "1W", "1M"].includes(formatTimeframe(timeframe)))];
    const result: Timeframe[] = [];
    for (const candidate of candidates) {
      if (result.some((timeframe) => timeframeEquals(timeframe, candidate))) continue;
      result.push(candidate);
      if (result.length >= 5) break;
    }
    return result;
  }

  private applyTimeframe(timeframe: Timeframe): void {
    try {
      const chart = this.workspace.activeCell.chart;
      if (chart) {
        const validation = chart.validateTimeframe(timeframe);
        if (!validation.ok || !validation.timeframe) {
          this.setTimeframeError(validation.reason ?? "Timeframe is not available.");
          return;
        }
        this.workspace.setTimeframe(validation.timeframe);
      } else {
        this.workspace.setTimeframe(timeframe);
      }
      this.setTimeframeError(null);
      this.closePopover();
    } catch (error) {
      this.setTimeframeError(error instanceof Error ? error.message : "Timeframe was rejected.");
    }
  }

  private renderTimeframePopover(): void {
    clearChildren(this.timeframePopover);
    const cell = this.workspace.activeCell;
    const chart = cell.chart;
    const available = chart?.getAvailableTimeframes() ?? [cell.timeframe];
    const favorites = this.workspace.getTimeframeFavorites(cell.symbol);

    const list = this.document.createElement("div");
    list.style.display = "grid";
    list.style.gap = "2px";
    list.style.maxHeight = "240px";
    list.style.overflow = "auto";
    for (const timeframe of available) {
      const row = this.document.createElement("div");
      row.style.display = "flex";
      row.style.alignItems = "center";
      row.style.gap = "4px";
      const select = this.button(
        `timeframe-option-${formatTimeframe(timeframe)}`,
        timeframeLabel(timeframe),
        `Set timeframe ${timeframeLabel(timeframe)}`,
      );
      select.setAttribute("data-atlas-timeframe-option", formatTimeframe(timeframe));
      select.style.flex = "1";
      select.style.textAlign = "left";
      if (timeframeEquals(timeframe, cell.timeframe)) {
        select.style.borderColor = "var(--atlas-accent, #4c8dff)";
      }
      select.addEventListener("click", () => this.applyTimeframe(timeframe));
      row.appendChild(select);
      const favorite = favorites.some((item) => timeframeEquals(item, timeframe));
      const star = this.button(
        `favorite-${formatTimeframe(timeframe)}`,
        favorite ? "★" : "☆",
        favorite ? `Remove ${timeframeLabel(timeframe)} favorite` : `Favorite ${timeframeLabel(timeframe)}`,
      );
      star.setAttribute("data-atlas-timeframe-favorite", formatTimeframe(timeframe));
      star.addEventListener("click", () => {
        this.workspace.toggleTimeframeFavorite(cell.symbol, timeframe);
        this.renderTimeframePopover();
        this.renderTimeframeChips(cell.symbol, cell.timeframe, chart);
      });
      row.appendChild(star);
      list.appendChild(row);
    }
    this.timeframePopover.appendChild(list);

    const custom = this.document.createElement("form");
    custom.style.display = "flex";
    custom.style.gap = "5px";
    custom.style.marginTop = "8px";
    const input = this.document.createElement("input");
    input.type = "text";
    input.setAttribute("data-atlas-header-custom-interval", "");
    input.setAttribute("aria-label", "Custom interval");
    input.setAttribute("placeholder", "Custom interval");
    input.style.flex = "1";
    input.style.minWidth = "0";
    input.style.padding = "5px 7px";
    input.style.borderRadius = "5px";
    input.style.border = "1px solid var(--atlas-border, #2d3440)";
    input.style.background = "var(--atlas-input, #10131a)";
    input.style.color = "inherit";
    custom.appendChild(input);
    const applyCustom = this.button("apply-custom-timeframe", "Add", "Apply custom interval");
    custom.appendChild(applyCustom);
    custom.addEventListener("submit", (event) => {
      event.preventDefault?.();
      const raw = input.value.trim();
      const timeframe = parseTimeframe(raw);
      if (!timeframe) {
        this.setTimeframeError("Invalid interval.");
        return;
      }
      this.applyTimeframe(timeframe);
    });
    applyCustom.addEventListener("click", () => {
      const timeframe = parseTimeframe(input.value.trim());
      if (!timeframe) {
        this.setTimeframeError("Invalid interval.");
        return;
      }
      this.applyTimeframe(timeframe);
    });
    this.timeframePopover.appendChild(custom);

    const error = this.document.createElement("div");
    error.setAttribute("role", "alert");
    error.style.marginTop = "6px";
    error.style.fontSize = "11px";
    error.style.color = "#ffb4b4";
    this.timeframePopover.appendChild(error);
    this.timeframeError = error;
    this.timeframeCustomInput = input;
  }

  private setTimeframeError(message: string | null): void {
    if (this.timeframeError) this.timeframeError.textContent = message ?? "";
  }

  private renderIndicatorsPopover(): void {
    clearChildren(this.indicatorsPopover);
    let chart: AtlasChart | null = null;
    try {
      chart = this.workspace.activeCell.chart;
    } catch {
      chart = null;
    }
    if (!chart) {
      const empty = this.document.createElement("div");
      empty.textContent = "No active chart.";
      this.indicatorsPopover.appendChild(empty);
      return;
    }

    const catalog = chart.getStudyCatalog();
    const names = new Map(catalog.map((entry) => [entry.id, entry.name]));
    const currentTitle = this.document.createElement("div");
    currentTitle.textContent = "Active indicators";
    currentTitle.style.fontSize = "11px";
    currentTitle.style.opacity = "0.7";
    currentTitle.style.marginBottom = "4px";
    this.indicatorsPopover.appendChild(currentTitle);

    const current = this.document.createElement("div");
    current.style.display = "grid";
    current.style.gap = "3px";
    current.style.marginBottom = "8px";
    for (const instance of chart.studyInstances) {
      const row = this.document.createElement("div");
      row.style.display = "flex";
      row.style.alignItems = "center";
      row.style.gap = "4px";
      const label = this.document.createElement("span");
      label.textContent = names.get(instance.type) ?? instance.type;
      label.style.flex = "1";
      label.style.fontSize = "12px";
      row.appendChild(label);
      const remove = this.button("remove-indicator", "Remove", `Remove ${label.textContent}`);
      remove.setAttribute("data-atlas-indicator-remove", instance.id);
      remove.addEventListener("click", () => {
        try {
          this.workspace.removeIndicator(instance.id);
        } catch (error) {
          this.workspace.notifyError(error instanceof Error ? error : new Error(String(error)));
        }
        this.renderIndicatorsPopover();
        this.refresh();
      });
      row.appendChild(remove);
      current.appendChild(row);
    }
    this.indicatorsPopover.appendChild(current);

    const addTitle = this.document.createElement("div");
    addTitle.textContent = "Add native indicator";
    addTitle.style.fontSize = "11px";
    addTitle.style.opacity = "0.7";
    addTitle.style.marginBottom = "4px";
    this.indicatorsPopover.appendChild(addTitle);
    const add = this.document.createElement("div");
    add.style.display = "grid";
    add.style.gap = "2px";
    add.style.maxHeight = "220px";
    add.style.overflow = "auto";
    for (const entry of catalog) {
      if (entry.kind !== "native") continue;
      if (chart.studyInstances.some((instance) => instance.type === entry.id)) continue;
      const item = this.button("add-indicator", entry.name, `Add ${entry.name}`);
      item.setAttribute("data-atlas-indicator-add", entry.id);
      item.style.textAlign = "left";
      item.addEventListener("click", () => {
        try {
          this.workspace.addIndicator(entry.id);
        } catch (error) {
          this.workspace.notifyError(error instanceof Error ? error : new Error(String(error)));
          return;
        }
        this.renderIndicatorsPopover();
        this.refresh();
      });
      add.appendChild(item);
    }
    this.indicatorsPopover.appendChild(add);
  }

  private renderReplayPopover(): void {
    clearChildren(this.replayPopover);
    let state: { active: boolean; playing: boolean; cursorTime: number | null; remaining: number } | null = null;
    try {
      state = this.workspace.replay.state();
    } catch {
      state = null;
    }
    const label = this.document.createElement("div");
    label.style.fontSize = "11px";
    label.style.opacity = "0.75";
    label.style.marginBottom = "6px";
    label.textContent = state
      ? `${state.active ? "Active" : "Inactive"} · ${state.playing ? "Playing" : "Paused"}${state.cursorTime == null ? "" : ` · ${new Date(state.cursorTime).toISOString().slice(0, 16).replace("T", " ")}`}`
      : "Replay is not available yet.";
    this.replayPopover.appendChild(label);

    const controls = this.document.createElement("div");
    controls.style.display = "flex";
    controls.style.gap = "4px";
    controls.style.flexWrap = "wrap";
    const start = this.button("replay-start", "Start", "Start replay");
    start.addEventListener("click", () => {
      void this.workspace.replay.start().then(
        () => this.renderReplayPopover(),
        () => this.renderReplayPopover(),
      );
    });
    const play = this.button("replay-play", "Play", "Play replay");
    play.addEventListener("click", () => {
      try {
        this.workspace.replay.play();
      } catch {
        // Replay wiring arrives in its phase.
      }
      this.renderReplayPopover();
    });
    const pause = this.button("replay-pause", "Pause", "Pause replay");
    pause.addEventListener("click", () => {
      try {
        this.workspace.replay.pause();
      } catch {
        // Replay wiring arrives in its phase.
      }
      this.renderReplayPopover();
    });
    const step = this.button("replay-step", "Step", "Step replay");
    step.addEventListener("click", () => {
      try {
        this.workspace.replay.step();
      } catch {
        // Replay wiring arrives in its phase.
      }
      this.renderReplayPopover();
    });
    const stop = this.button("replay-stop", "Stop", "Stop replay");
    stop.addEventListener("click", () => {
      try {
        this.workspace.replay.stop();
      } catch {
        // Replay wiring arrives in its phase.
      }
      this.renderReplayPopover();
    });
    controls.appendChild(start);
    controls.appendChild(play);
    controls.appendChild(pause);
    controls.appendChild(step);
    controls.appendChild(stop);
    this.replayPopover.appendChild(controls);
  }

  private togglePopover(
    kind: HeaderPopover,
    trigger: HTMLElement,
    popover: HTMLElement,
    focusTarget: HTMLElement,
  ): void {
    if (this.openPopover === kind) {
      this.closePopover();
      return;
    }
    this.closePopover(false);
    if (kind === "timeframe") this.renderTimeframePopover();
    if (kind === "indicators") this.renderIndicatorsPopover();
    if (kind === "replay") this.renderReplayPopover();
    this.openPopover = kind;
    this.returnFocus = trigger;
    popover.style.display = "block";
    focusTarget.focus();
  }

  private closePopover(restoreFocus = true): void {
    this.symbolPopover.style.display = "none";
    this.timeframePopover.style.display = "none";
    this.indicatorsPopover.style.display = "none";
    this.replayPopover.style.display = "none";
    this.openPopover = null;
    if (restoreFocus) this.returnFocus?.focus();
    this.returnFocus = null;
  }

  private syncActiveChart(chart: AtlasChart | null): void {
    if (chart === this.activeChart) return;
    this.chartHistoryUnsubscribe?.();
    this.chartHistoryUnsubscribe = null;
    this.activeChart = chart;
    if (chart) {
      this.chartHistoryUnsubscribe = chart.on("history", () => this.refreshUndoRedo());
    }
    this.refreshUndoRedo();
  }

  private refreshUndoRedo(): void {
    const canUndo = this.activeChart?.history.canUndo ?? false;
    const canRedo = this.activeChart?.history.canRedo ?? false;
    setDisabled(this.undoButton, !canUndo);
    setDisabled(this.redoButton, !canRedo);
  }

  private popover(label: string): HTMLElement {
    const popover = this.document.createElement("div");
    popover.setAttribute("data-atlas-header-popover", label.toLowerCase());
    popover.setAttribute("role", "dialog");
    popover.setAttribute("aria-label", label);
    popover.style.position = "absolute";
    popover.style.top = "calc(100% + 6px)";
    popover.style.left = "0";
    popover.style.zIndex = "50";
    popover.style.display = "none";
    popover.style.minWidth = "180px";
    popover.style.padding = "8px";
    popover.style.borderRadius = "8px";
    popover.style.background = "var(--atlas-surface, #171a21)";
    popover.style.border = "1px solid var(--atlas-border, #2d3440)";
    popover.style.boxShadow = "var(--atlas-shadow, 0 18px 50px rgba(0, 0, 0, 0.45))";
    popover.style.color = "var(--atlas-text, #e7eaf0)";
    popover.addEventListener("keydown", (event) => {
      if (event.key === "Escape") this.closePopover();
    });
    return popover;
  }

  private button(action: string, label: string, ariaLabel: string): HTMLButtonElement {
    const button = this.document.createElement("button");
    button.type = "button";
    button.setAttribute("data-atlas-header-action", action);
    button.setAttribute("aria-label", ariaLabel);
    button.textContent = label;
    button.style.padding = "4px 7px";
    button.style.borderRadius = "5px";
    button.style.border = "1px solid var(--atlas-border, #2d3440)";
    button.style.background = "var(--atlas-button, #202735)";
    button.style.color = "inherit";
    button.style.cursor = "pointer";
    button.style.fontSize = "12px";
    return button;
  }
}

function clearChildren(element: HTMLElement): void {
  while (element.children[0]) element.removeChild(element.children[0]);
}

function actionGlyph(icon: string): string | null {
  const glyphs: Record<string, string> = {
    search: "⌕",
    settings: "⚙",
    journal: "J",
    chart: "▤",
    list: "≡",
    bookmark: "★",
    plus: "+",
    refresh: "↻",
  };
  return glyphs[icon] ?? null;
}

function setDisabled(button: HTMLButtonElement, disabled: boolean): void {
  button.disabled = disabled;
  button.setAttribute("aria-disabled", disabled ? "true" : "false");
  button.style.opacity = disabled ? "0.45" : "1";
  button.style.cursor = disabled ? "default" : "pointer";
}
