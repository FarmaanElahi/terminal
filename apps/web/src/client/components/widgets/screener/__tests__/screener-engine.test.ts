import { describe, expect, it } from "vitest";
import type { List } from "@terminal/shared";
import { parse, evaluateLast } from "@terminal/shared";
import {
  addSymbolsToList,
  removeSymbolsFromList,
} from "../../../../lib/list-actions.js";
import {
  resolveSort,
  nextSort,
  isSortActive,
  resolveColumns,
  DEFAULT_COLUMNS,
} from "../types.js";
import { sortRows, type ScreenerRow } from "../use-screener-data.js";
import { applyQuoteSnapshot, getView } from "../bars-cache.js";

describe("Screener Engine & Sorting", () => {
  it("cycles sort directions correctly", () => {
    expect(nextSort(null, "last")).toEqual({
      columnId: "last",
      direction: "asc",
    });
    expect(
      nextSort({ columnId: "last", direction: "asc" }, "last"),
    ).toEqual({
      columnId: "last",
      direction: "desc",
    });
    expect(
      nextSort({ columnId: "last", direction: "desc" }, "last"),
    ).toBeNull();
  });

  it("resolves sort structure properly", () => {
    const s1 = resolveSort(null);
    expect(s1).toEqual({ flagged: null, column: null });
    expect(isSortActive(s1)).toBe(false);

    const s2 = resolveSort({ column: { columnId: "last", direction: "asc" } });
    expect(s2.column?.columnId).toBe("last");
    expect(isSortActive(s2)).toBe(true);
  });

  it("sorts rows by numeric column and respects flagged partition", () => {
    const rows: ScreenerRow[] = [
      {
        symbol: "NSE:A",
        name: "A",
        description: "",
        quote: {},
        static: {},
        values: { last: 50 },
        cellStates: {},
      },
      {
        symbol: "NSE:B",
        name: "B",
        description: "",
        quote: {},
        static: {},
        values: { last: 150 },
        cellStates: {},
      },
      {
        symbol: "NSE:C",
        name: "C",
        description: "",
        quote: {},
        static: {},
        values: { last: 100 },
        cellStates: {},
      },
    ];

    const flagged = new Set(["NSE:C"]);

    // Sort column 'last' desc
    const sorted1 = sortRows(
      rows,
      { flagged: null, column: { columnId: "last", direction: "desc" } },
      flagged,
    );
    expect(sorted1.map((r) => r.symbol)).toEqual(["NSE:B", "NSE:C", "NSE:A"]);

    // Flagged partition first ('asc')
    const sorted2 = sortRows(
      rows,
      { flagged: "asc", column: { columnId: "last", direction: "desc" } },
      flagged,
    );
    // Flagged (C) first, then unflagged (B, A) sorted desc by last
    expect(sorted2.map((r) => r.symbol)).toEqual(["NSE:C", "NSE:B", "NSE:A"]);
  });

  it("evaluates technical formulas using @terminal/shared against bars cache", () => {
    const symbol = "NSE:FORMULA_TEST";
    applyQuoteSnapshot(symbol, {
      lp: 100,
      open_price: 95,
      high_price: 105,
      low_price: 90,
      volume: 1000,
      lp_time: 1710000000,
    });

    const view = getView(symbol, "1D");
    expect(view).not.toBeNull();

    if (view) {
      const ast = parse("C > 90");
      const res = evaluateLast(ast, view);
      expect(res).toBe(true);

      const ast2 = parse("C / O");
      const res2 = evaluateLast(ast2, view);
      expect(typeof res2).toBe("number");
      expect(Number(res2).toFixed(4)).toBe((100 / 95).toFixed(4));
    }
  });

  it("enforces single-tag invariant and deduplication across color lists", () => {
    const redList: List = {
      id: "color:red",
      name: "Red",
      type: "color",
      color: "#ef4444",
      symbols: ["NSE:RELIANCE", "NSE:TCS"],
    };
    const greenList: List = {
      id: "color:green",
      name: "Green",
      type: "color",
      color: "#10b981",
      symbols: ["NSE:INFY"],
    };

    const allLists = [redList, greenList];
    const updates: Array<{ id: string; patch: Partial<List> }> = [];
    const updateList = (id: string, patch: Partial<List>) => {
      updates.push({ id, patch });
    };

    // Add NSE:RELIANCE to Green list
    addSymbolsToList(greenList, ["NSE:RELIANCE"], allLists, updateList);

    // Green should have RELIANCE added
    const greenUpdate = updates.find((u) => u.id === "color:green");
    expect(greenUpdate?.patch.symbols).toContain("NSE:RELIANCE");
    expect(greenUpdate?.patch.symbols).toContain("NSE:INFY");

    // Red should have RELIANCE removed (single-tag invariant)
    const redUpdate = updates.find((u) => u.id === "color:red");
    expect(redUpdate?.patch.symbols).not.toContain("NSE:RELIANCE");
    expect(redUpdate?.patch.symbols).toContain("NSE:TCS");
  });
});
