/**
 * ChartAlertLinesManager — Manages TradingView order lines representing active price alerts.
 *
 * Reconciles alert rules against chart order lines, handles drag-and-drop price updates,
 * alert cancellation from the chart, and symbol transition lifecycle.
 */

import type { Alert, PriceAlertFrequency } from "../../../server/alerts/types.js";
import { alertTransport } from "../../lib/alert-transport.js";
import { cleanSymbol } from "../../lib/symbol-format.js";
import { useAlertDialog } from "../../stores/alert-dialog-store.js";
import { useAlertsStore } from "../../stores/alerts-store.js";
import { useAlertToastStore } from "../../stores/alert-toast-store.js";
import { generatePriceAlertFormula } from "../widgets/alerts/create-alert-dialog.js";

export const ALERT_LINE_COLOR = "#3b82f6";
export const ALERT_LINE_COLOR_DRAG = "#94a3b8";
export const ALERT_BADGE_BG = "#ffffff";
export const ALERT_BADGE_BG_DRAG = "#ffffff";
export const ALERT_BADGE_BORDER = "#000000";
export const ALERT_BADGE_BORDER_DRAG = "#94a3b8";
export const ALERT_BADGE_TEXT = "#000000";

/**
 * Robust symbol matcher that prevents cross-exchange line leaks.
 * If both symbols declare an exchange (e.g. NSE:TCL vs BSE:TCL), they must match exactly.
 * If at least one is unqualified, matches bare symbols.
 */
export function isSymbolMatch(
  alertSymbol?: string | null,
  chartSymbol?: string | null,
): boolean {
  if (!alertSymbol || !chartSymbol) return false;
  if (alertSymbol === chartSymbol) return true;
  const alertHasColon = alertSymbol.includes(":");
  const chartHasColon = chartSymbol.includes(":");
  if (alertHasColon && chartHasColon) {
    return alertSymbol === chartSymbol;
  }
  const alertBare = cleanSymbol(alertSymbol);
  const chartBare = cleanSymbol(chartSymbol);
  return alertBare.length > 0 && alertBare === chartBare;
}

export class ChartAlertLinesManager {
  private widget: any;
  private currentSymbol: string;
  private isReady: boolean = false;
  private isDataLoaded: boolean = false;
  private activeLines: Map<string, any> = new Map();
  private pendingAlerts: Alert[] | null = null;
  private unsubStore?: () => void;
  private unsubDataLoaded?: () => void;
  private unsubSymbolChange?: () => void;
  private draggingAlertIds: Set<string> = new Set();
  private creatingAlertIds: Set<string> = new Set();
  private symbolSeq: number = 0;

  constructor(widget: any, initialSymbol: string) {
    this.widget = widget;
    this.currentSymbol = initialSymbol;
    this.initChartListeners();
  }

  private getChart(): any {
    if (typeof this.widget?.activeChart === "function") {
      return this.widget.activeChart();
    }
    return this.widget?.activeChart ?? null;
  }

  private initChartListeners(): void {
    const chart = this.getChart();
    if (!chart) {
      if (typeof this.widget?.onChartReady === "function") {
        this.widget.onChartReady(() => {
          this.initChartListeners();
        });
      }
      return;
    }

    if (chart?.onDataLoaded) {
      const dataLoadedSub = chart.onDataLoaded();
      const onLoaded = () => {
        this.isDataLoaded = true;
        this.handleDataLoaded();
      };
      dataLoadedSub?.subscribe?.(null, onLoaded);
      this.unsubDataLoaded = () => {
        try {
          dataLoadedSub?.unsubscribe?.(null, onLoaded);
        } catch {}
      };
    }

    if (chart?.onSymbolChanged) {
      const symChangedSub = chart.onSymbolChanged();
      const onSymChanged = () => {
        const newSym =
          (typeof chart.symbol === "function" ? chart.symbol() : undefined) ||
          this.currentSymbol;
        this.handleSymbolChanged(newSym);
      };
      symChangedSub?.subscribe?.(null, onSymChanged);
      this.unsubSymbolChange = () => {
        try {
          symChangedSub?.unsubscribe?.(null, onSymChanged);
        } catch {}
      };
    }

    const liveSym = typeof chart.symbol === "function" ? chart.symbol() : undefined;
    if (liveSym) {
      this.currentSymbol = liveSym;
    }

    this.isReady = true;
  }

  public handleSymbolChanged(newSymbol: string): void {
    this.symbolSeq++;
    this.isDataLoaded = false;
    this.activeLines.forEach((line) => {
      try {
        line.remove?.();
      } catch {}
    });
    this.activeLines.clear();
    this.draggingAlertIds.clear();
    this.creatingAlertIds.clear();
    this.currentSymbol = newSymbol;
  }

  public setSymbol(newSymbol: string): void {
    if (this.currentSymbol === newSymbol && this.isDataLoaded) {
      return;
    }
    this.handleSymbolChanged(newSymbol);
  }

  public handleDataLoaded(): void {
    this.isDataLoaded = true;
    const alerts = this.pendingAlerts ?? useAlertsStore.getState().alerts;
    this.pendingAlerts = null;
    this.syncAlerts(alerts);
  }

  public syncAlerts(alerts: Alert[]): void {
    if (!this.isDataLoaded) {
      this.pendingAlerts = alerts;
      return;
    }

    const chart = this.getChart();
    if (!chart) return;

    const activePriceAlerts = alerts.filter((alert) => {
      if (alert.status !== "active") return false;
      const hasPriceConfig =
        alert.alertType === "price" || alert.priceConfig !== undefined;
      if (!hasPriceConfig) return false;

      return isSymbolMatch(alert.symbol, this.currentSymbol);
    });

    const activeIds = new Set(activePriceAlerts.map((a) => a.id));

    // Remove lines for alerts that were deleted or deactivated
    for (const [id, line] of this.activeLines.entries()) {
      if (!activeIds.has(id)) {
        try {
          line.remove?.();
        } catch {}
        this.activeLines.delete(id);
        this.draggingAlertIds.delete(id);
      }
    }

    // Reconcile remaining alerts
    for (const alert of activePriceAlerts) {
      const existingLine = this.activeLines.get(alert.id);
      const targetPrice = alert.priceConfig?.targetPrice ?? 0;
      const operator = alert.priceConfig?.operator ?? "crossover";
      const opLabel =
        operator === "crossunder"
          ? "Crossing Below"
          : operator === "cross"
            ? "Crossing"
            : "Crossing Above";

      if (existingLine) {
        if (!this.draggingAlertIds.has(alert.id)) {
          const currentPrice = existingLine.getPrice?.();
          if (currentPrice !== targetPrice) {
            existingLine.setPrice?.(targetPrice);
            existingLine.setText?.(
              `Alert: ${opLabel} ${targetPrice.toFixed(2)}`,
            );
          }
        }
      } else {
        void this.createLineForAlert(chart, alert);
      }
    }
  }

  private async createLineForAlert(chart: any, alert: Alert): Promise<void> {
    if (this.activeLines.has(alert.id) || this.creatingAlertIds.has(alert.id)) {
      return;
    }
    this.creatingAlertIds.add(alert.id);
    const seq = this.symbolSeq;

    try {
      const line = await chart.createOrderLine?.();
      if (!line) {
        return;
      }

      // Guard against race conditions when symbol changes or manager is disposed
      if (
        seq !== this.symbolSeq ||
        !this.isDataLoaded ||
        !this.creatingAlertIds.has(alert.id)
      ) {
        try {
          line.remove?.();
        } catch {}
        return;
      }

      this.activeLines.set(alert.id, line);

      const operator = alert.priceConfig?.operator ?? "crossover";
      const opLabel =
        operator === "crossunder"
          ? "Crossing Below"
          : operator === "cross"
            ? "Crossing"
            : "Crossing Above";
      const targetPrice = alert.priceConfig?.targetPrice ?? 0;
      const bare = cleanSymbol(alert.symbol);

      line
        .setPrice(targetPrice)
        .setText(`Alert: ${opLabel} ${targetPrice.toFixed(2)}`)
        .setLineColor(ALERT_LINE_COLOR)
        .setBodyBorderColor(ALERT_BADGE_BORDER)
        .setBodyTextColor(ALERT_BADGE_TEXT)
        .setBodyBackgroundColor(ALERT_BADGE_BG)
        .setLineStyle(2)
        .setLineWidth(1)
        .setModifyTooltip("Drag to adjust alert price")
        .setCancelTooltip("Cancel alert");

      // Remove quantity display (default is 0)
      line.setQuantity?.("");
      line.setQuantityBorderColor?.("transparent");
      line.setQuantityBackgroundColor?.("transparent");
      line.setQuantityTextColor?.("transparent");

      // Move drag handle and label to center of the chart pane
      line.setLineLength?.(50, "percentage");

      line.onMoving(() => {
        this.draggingAlertIds.add(alert.id);
        line
          .setLineColor(ALERT_LINE_COLOR_DRAG)
          .setBodyBorderColor(ALERT_BADGE_BORDER_DRAG)
          .setBodyTextColor(ALERT_BADGE_TEXT)
          .setBodyBackgroundColor(ALERT_BADGE_BG_DRAG);

        const moveRaw =
          typeof line.getPrice === "function" ? line.getPrice() : 0;
        if (moveRaw > 0) {
          const movePrice = Math.round(moveRaw * 100) / 100;
          line.setText?.(`Alert: ${opLabel} ${movePrice.toFixed(2)}`);
        }
      });

      line.onMove(async () => {
        line
          .setLineColor(ALERT_LINE_COLOR_DRAG)
          .setBodyBorderColor(ALERT_BADGE_BORDER_DRAG)
          .setBodyTextColor(ALERT_BADGE_TEXT)
          .setBodyBackgroundColor(ALERT_BADGE_BG_DRAG);

        const rawPrice =
          typeof line.getPrice === "function" ? line.getPrice() : 0;
        const newPrice = Math.round(rawPrice * 100) / 100;
        const oldPrice = alert.priceConfig?.targetPrice ?? 0;

        if (newPrice === oldPrice || newPrice <= 0) {
          line
            .setLineColor(ALERT_LINE_COLOR)
            .setBodyBorderColor(ALERT_BADGE_BORDER)
            .setBodyTextColor(ALERT_BADGE_TEXT)
            .setBodyBackgroundColor(ALERT_BADGE_BG);
          this.draggingAlertIds.delete(alert.id);
          return;
        }

        const validFreq: PriceAlertFrequency =
          alert.frequency === "once" ? "once" : "every_time";

        const newFormula = generatePriceAlertFormula({
          symbol: alert.symbol ?? "",
          operator,
          targetPrice: newPrice,
          frequency: validFreq,
        });

        const oldDefaultName = `${bare} ${opLabel} ${oldPrice.toFixed(2)}`;
        const newDefaultName = `${bare} ${opLabel} ${newPrice.toFixed(2)}`;
        const defaultNamePattern = new RegExp(
          `^(${bare}|${alert.symbol}|NSE:${bare}|BSE:${bare})?\\s*(${opLabel}|Crossing Above|Crossing Below|Crossing)\\s*\\d+(\\.\\d+)?$`,
          "i",
        );
        const isDefaultName =
          !alert.name ||
          alert.name === oldDefaultName ||
          defaultNamePattern.test(alert.name);
        const newName = isDefaultName ? newDefaultName : alert.name;

        try {
          await alertTransport.updateAlert(alert.id, {
            priceConfig: { operator, targetPrice: newPrice },
            formula: newFormula,
            name: newName,
            frequency: validFreq,
          });

          alert.priceConfig = { operator, targetPrice: newPrice };
          alert.formula = newFormula;
          alert.name = newName;
          alert.frequency = validFreq;

          line
            .setLineColor(ALERT_LINE_COLOR)
            .setBodyBorderColor(ALERT_BADGE_BORDER)
            .setBodyTextColor(ALERT_BADGE_TEXT)
            .setBodyBackgroundColor(ALERT_BADGE_BG)
            .setText(`Alert: ${opLabel} ${newPrice.toFixed(2)}`);

          useAlertToastStore.getState().pushNotice({
            kind: "update",
            title: "Alert Updated",
            message: `${bare} target moved from ${oldPrice.toFixed(2)} to ${newPrice.toFixed(2)}`,
            symbol: alert.symbol,
            undo: async () => {
              try {
                const revertFormula = generatePriceAlertFormula({
                  symbol: alert.symbol ?? "",
                  operator,
                  targetPrice: oldPrice,
                  frequency: validFreq,
                });
                const revertName = isDefaultName ? oldDefaultName : alert.name;
                await alertTransport.updateAlert(alert.id, {
                  priceConfig: { operator, targetPrice: oldPrice },
                  formula: revertFormula,
                  name: revertName,
                  frequency: validFreq,
                });

                alert.priceConfig = { operator, targetPrice: oldPrice };
                alert.formula = revertFormula;
                alert.name = revertName;
                alert.frequency = validFreq;

                const currentLine = this.activeLines.get(alert.id);
                if (currentLine) {
                  currentLine
                    .setPrice(oldPrice)
                    .setLineColor(ALERT_LINE_COLOR)
                    .setBodyBorderColor(ALERT_BADGE_BORDER)
                    .setBodyTextColor(ALERT_BADGE_TEXT)
                    .setBodyBackgroundColor(ALERT_BADGE_BG)
                    .setText(`Alert: ${opLabel} ${oldPrice.toFixed(2)}`);
                }
              } catch (undoErr) {
                useAlertToastStore.getState().pushNotice({
                  kind: "error",
                  title: "Undo Failed",
                  message:
                    undoErr instanceof Error
                      ? undoErr.message
                      : "Failed to revert alert price",
                  symbol: alert.symbol,
                });
              }
            },
            edit: () => useAlertDialog.getState().openEdit(alert),
          });
        } catch (err) {
          line
            .setPrice(oldPrice)
            .setLineColor(ALERT_LINE_COLOR)
            .setBodyBorderColor(ALERT_BADGE_BORDER)
            .setBodyTextColor(ALERT_BADGE_TEXT)
            .setBodyBackgroundColor(ALERT_BADGE_BG);

          useAlertToastStore.getState().pushNotice({
            kind: "error",
            title: "Alert Update Failed",
            message:
              err instanceof Error
                ? err.message
                : "Failed to update alert price",
            symbol: alert.symbol,
          });
        } finally {
          this.draggingAlertIds.delete(alert.id);
        }
      });

      line.onCancel(async () => {
        try {
          line.remove?.();
        } catch {}
        this.activeLines.delete(alert.id);
        this.draggingAlertIds.delete(alert.id);

        try {
          await alertTransport.deleteAlert(alert.id);
          useAlertToastStore.getState().pushNotice({
            kind: "cancel",
            title: "Alert Cancelled",
            message: `Alert cancelled for ${bare}`,
            symbol: alert.symbol,
          });
        } catch (err) {
          // Rollback: Re-create line if delete RPC failed
          const currentChart = this.getChart();
          if (currentChart && this.isDataLoaded) {
            void this.createLineForAlert(currentChart, alert);
          }
          useAlertToastStore.getState().pushNotice({
            kind: "error",
            title: "Cancel Failed",
            message:
              err instanceof Error ? err.message : "Failed to delete alert",
            symbol: alert.symbol,
          });
        }
      });
    } catch (err) {
      console.error("[ChartAlertLinesManager] Error creating order line:", err);
    } finally {
      this.creatingAlertIds.delete(alert.id);
    }
  }

  public setUnsubStore(unsub: () => void): void {
    this.unsubStore = unsub;
  }

  public getActiveLines(): Map<string, any> {
    return this.activeLines;
  }

  public getIsDataLoaded(): boolean {
    return this.isDataLoaded;
  }

  public getCurrentSymbol(): string {
    return this.currentSymbol;
  }

  public dispose(): void {
    this.unsubStore?.();
    this.unsubStore = undefined;
    this.unsubDataLoaded?.();
    this.unsubDataLoaded = undefined;
    this.unsubSymbolChange?.();
    this.unsubSymbolChange = undefined;

    this.activeLines.forEach((line) => {
      try {
        line.remove?.();
      } catch {}
    });
    this.activeLines.clear();
    this.draggingAlertIds.clear();
    this.creatingAlertIds.clear();
    this.pendingAlerts = null;
    this.isReady = false;
    this.isDataLoaded = false;
  }
}
