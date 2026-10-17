import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerChartContextMenu, type ContextMenuItem } from "../chart-context-menu.js";
import { useAlertDialog } from "../../../stores/alert-dialog-store.js";

function setupContextMenu(symbol: string) {
  let handler: ((unixtime: number, price: number) => ContextMenuItem[]) | undefined;
  const widget = {
    onContextMenu: vi.fn((cb: (unixtime: number, price: number) => ContextMenuItem[]) => {
      handler = cb;
    }),
  };
  const cleanup = registerChartContextMenu(widget, () => symbol);
  return {
    widget,
    cleanup,
    getItems: (price: number, unixtime = 1620000000): ContextMenuItem[] => {
      if (typeof handler === "function") {
        return handler(unixtime, price);
      }
      return [];
    },
  };
}

describe("chart-context-menu", () => {
  beforeEach(() => {
    useAlertDialog.setState({
      open: false,
      editing: undefined,
      prefill: undefined,
    });
  });

  it("handles missing widget or missing onContextMenu method gracefully", () => {
    const unsub1 = registerChartContextMenu(null, () => "NSE:RELIANCE");
    expect(typeof unsub1).toBe("function");
    unsub1();

    const unsub2 = registerChartContextMenu({}, () => "NSE:RELIANCE");
    expect(typeof unsub2).toBe("function");
    unsub2();
  });

  it("registers onContextMenu callback and provides cleanup function", () => {
    const unsubFn = vi.fn();
    const widget = {
      onContextMenu: vi.fn().mockReturnValue(unsubFn),
    };

    const cleanup = registerChartContextMenu(widget, () => "NSE:RELIANCE");
    expect(widget.onContextMenu).toHaveBeenCalledTimes(1);

    cleanup();
    expect(unsubFn).toHaveBeenCalledTimes(1);
  });

  it("supports unsubscribe method on returned subscription object", () => {
    const unsubObj = { unsubscribe: vi.fn() };
    const widget = {
      onContextMenu: vi.fn().mockReturnValue(unsubObj),
    };

    const cleanup = registerChartContextMenu(widget, () => "NSE:RELIANCE");
    cleanup();
    expect(unsubObj.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("generates context menu items with valid price and bare symbol", () => {
    const ctx = setupContextMenu("NSE:RELIANCE");
    expect(ctx.widget.onContextMenu).toHaveBeenCalledTimes(1);

    const items = ctx.getItems(120.50);
    expect(items).toHaveLength(4);

    expect(items[0]).toEqual({
      position: "top",
      text: "Add alert on RELIANCE @ 120.50",
      click: expect.any(Function),
    });

    expect(items[1]).toEqual({
      position: "top",
      text: "Add plot alert on RELIANCE",
      click: expect.any(Function),
    });

    expect(items[2]).toEqual({
      position: "top",
      text: "Add script alert on RELIANCE @ 120.50",
      click: expect.any(Function),
    });

    expect(items[3]).toEqual({
      position: "top",
      text: "-",
    });

    ctx.cleanup();
  });

  it("handles un-prefixed symbol correctly", () => {
    const ctx = setupContextMenu("TCS");
    const items = ctx.getItems(3450.25);

    expect(items[0]?.text).toBe("Add alert on TCS @ 3450.25");
    expect(items[1]?.text).toBe("Add plot alert on TCS");
    expect(items[2]?.text).toBe("Add script alert on TCS @ 3450.25");

    ctx.cleanup();
  });

  it("generates items without price when price is invalid or non-positive", () => {
    const ctx = setupContextMenu("NSE:INFY");

    const zeroPriceItems = ctx.getItems(0);
    expect(zeroPriceItems[0]?.text).toBe("Add alert on INFY");
    expect(zeroPriceItems[1]?.text).toBe("Add plot alert on INFY");
    expect(zeroPriceItems[2]?.text).toBe("Add script alert on INFY");

    const negativePriceItems = ctx.getItems(-10);
    expect(negativePriceItems[0]?.text).toBe("Add alert on INFY");
    expect(negativePriceItems[1]?.text).toBe("Add plot alert on INFY");
    expect(negativePriceItems[2]?.text).toBe("Add script alert on INFY");

    const nanPriceItems = ctx.getItems(Number.NaN);
    expect(nanPriceItems[0]?.text).toBe("Add alert on INFY");
    expect(nanPriceItems[1]?.text).toBe("Add plot alert on INFY");
    expect(nanPriceItems[2]?.text).toBe("Add script alert on INFY");

    ctx.cleanup();
  });

  it("triggers openCreate with targetPrice on Item 1 click when price is valid", () => {
    const ctx = setupContextMenu("NSE:RELIANCE");
    const items = ctx.getItems(120.50);

    items[0]?.click?.();

    const state = useAlertDialog.getState();
    expect(state.open).toBe(true);
    expect(state.prefill).toEqual({
      symbol: "NSE:RELIANCE",
      alertType: "price",
      targetPrice: 120.50,
      priceOperator: "crossover",
    });

    ctx.cleanup();
  });

  it("triggers openCreate without targetPrice on Item 1 click when price is invalid", () => {
    const ctx = setupContextMenu("NSE:RELIANCE");
    const items = ctx.getItems(0);

    items[0]?.click?.();

    const state = useAlertDialog.getState();
    expect(state.open).toBe(true);
    expect(state.prefill).toEqual({
      symbol: "NSE:RELIANCE",
      alertType: "price",
      priceOperator: "crossover",
    });

    ctx.cleanup();
  });

  it("triggers openCreate with plot alertType on Item 2 click", () => {
    const ctx = setupContextMenu("NSE:RELIANCE");
    const items = ctx.getItems(120.50);

    items[1]?.click?.();

    const state = useAlertDialog.getState();
    expect(state.open).toBe(true);
    expect(state.prefill).toEqual({
      symbol: "NSE:RELIANCE",
      alertType: "plot",
    });

    ctx.cleanup();
  });

  it("triggers openCreate with script alertType and targetPrice on Item 3 click when price is valid", () => {
    const ctx = setupContextMenu("NSE:RELIANCE");
    const items = ctx.getItems(120.50);

    items[2]?.click?.();

    const state = useAlertDialog.getState();
    expect(state.open).toBe(true);
    expect(state.prefill).toEqual({
      symbol: "NSE:RELIANCE",
      alertType: "script",
      targetPrice: 120.50,
    });

    ctx.cleanup();
  });

  it("triggers openCreate with script alertType without targetPrice on Item 3 click when price is invalid", () => {
    const ctx = setupContextMenu("NSE:RELIANCE");
    const items = ctx.getItems(0);

    items[2]?.click?.();

    const state = useAlertDialog.getState();
    expect(state.open).toBe(true);
    expect(state.prefill).toEqual({
      symbol: "NSE:RELIANCE",
      alertType: "script",
      targetPrice: undefined,
    });

    ctx.cleanup();
  });

  it("contains zero currency symbols in text across all items", () => {
    const ctx = setupContextMenu("NSE:RELIANCE");
    const itemsWithPrice = ctx.getItems(2500.50);
    const itemsWithoutPrice = ctx.getItems(0);

    const allTexts = [
      ...itemsWithPrice.map((i) => i.text),
      ...itemsWithoutPrice.map((i) => i.text),
    ];

    for (const text of allTexts) {
      expect(text).not.toContain("$");
      expect(text).not.toContain("\u20B9");
    }

    ctx.cleanup();
  });
});
