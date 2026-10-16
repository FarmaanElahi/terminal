/**
 * Registers native TradingView chart context menu items for creating alerts.
 */

import { useAlertDialog } from "../../stores/alert-dialog-store.js";

export interface ContextMenuItem {
  position: "top" | "bottom";
  text: string;
  click?: () => void;
  class?: string;
}

export function registerChartContextMenu(
  widget: any,
  getActiveSymbol: () => string,
): () => void {
  if (!widget || typeof widget.onContextMenu !== "function") {
    return () => {};
  }

  const unsub = widget.onContextMenu(
    (_unixtime: number, price: number): ContextMenuItem[] => {
      const hasValidPrice =
        typeof price === "number" && Number.isFinite(price) && price > 0;
      const roundedPrice = hasValidPrice
        ? Math.round(price * 100) / 100
        : null;

      const rawSym = getActiveSymbol();
      const bare = rawSym.includes(":")
        ? rawSym.split(":")[1] ?? rawSym
        : rawSym;

      const items: ContextMenuItem[] = [
        {
          position: "top",
          text:
            roundedPrice !== null
              ? `Add alert on ${bare} @ ${roundedPrice.toFixed(2)}`
              : `Add alert on ${bare}`,
          click: () => {
            if (roundedPrice !== null) {
              useAlertDialog.getState().openCreate({
                symbol: rawSym,
                alertType: "price",
                targetPrice: roundedPrice,
                priceOperator: "crossover",
              });
            } else {
              useAlertDialog.getState().openCreate({
                symbol: rawSym,
                alertType: "price",
                priceOperator: "crossover",
              });
            }
          },
        },
        {
          position: "top",
          text:
            roundedPrice !== null
              ? `Add alert at current position (${roundedPrice.toFixed(2)})`
              : "Add alert at current position",
          click: () => {
            if (roundedPrice !== null) {
              useAlertDialog.getState().openCreate({
                symbol: rawSym,
                alertType: "price",
                targetPrice: roundedPrice,
                priceOperator: "crossover",
              });
            } else {
              useAlertDialog.getState().openCreate({
                symbol: rawSym,
                alertType: "price",
                priceOperator: "crossover",
              });
            }
          },
        },
        {
          position: "top",
          text: "Add script alert",
          click: () => {
            useAlertDialog.getState().openCreate({
              symbol: rawSym,
              alertType: "script",
            });
          },
        },
        {
          position: "top",
          text: "-",
        },
      ];

      return items;
    },
  );

  return () => {
    if (typeof unsub === "function") {
      unsub();
    } else if (unsub && typeof unsub.unsubscribe === "function") {
      unsub.unsubscribe();
    }
  };
}
