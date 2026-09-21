import { describe, expect, it } from "vitest";
import { sortAndPaginate } from "../sort-paginator.js";
import type { ScanResultRow } from "../types.js";

describe("sort-paginator", () => {
  const columns = ["rsi", "price"];
  const sampleRows: ScanResultRow[] = [
    { symbol: "C", values: [50, 100] },
    { symbol: "A", values: [20, 500] },
    { symbol: "B", values: [80, 200] },
    { symbol: "D", values: [null, 50] },
  ];

  it("sorts numerically ascending and puts nulls at the end", () => {
    const result = sortAndPaginate(sampleRows, columns, { by: "rsi", order: "asc" });
    expect(result.rows.map((r) => r.symbol)).toEqual(["A", "C", "B", "D"]);
  });

  it("sorts numerically descending and puts nulls at the end", () => {
    const result = sortAndPaginate(sampleRows, columns, { by: "rsi", order: "desc" });
    expect(result.rows.map((r) => r.symbol)).toEqual(["B", "C", "A", "D"]);
  });

  it("sorts by symbol", () => {
    const result = sortAndPaginate(sampleRows, columns, { by: "symbol", order: "asc" });
    expect(result.rows.map((r) => r.symbol)).toEqual(["A", "B", "C", "D"]);
  });

  it("paginates with offset and limit", () => {
    const result = sortAndPaginate(
      sampleRows,
      columns,
      { by: "symbol", order: "asc" },
      { offset: 1, limit: 2 },
    );
    expect(result.total).toBe(4);
    expect(result.rows.map((r) => r.symbol)).toEqual(["B", "C"]);
  });

  it("returns all rows unpaginated when page is omitted", () => {
    const manyRows: ScanResultRow[] = Array.from({ length: 120 }, (_, i) => ({
      symbol: `SYM_${i}`,
      values: [i, i * 10],
    }));
    const result = sortAndPaginate(manyRows, columns, { by: "rsi", order: "desc" });
    expect(result.total).toBe(120);
    expect(result.rows.length).toBe(120);
    expect(result.rows[0]?.symbol).toBe("SYM_119");
  });
});
