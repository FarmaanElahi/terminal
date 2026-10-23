import { describe, expect, it } from "vitest";

import { parseBarsCsv, serializeBarsCsv } from "../../src/core/csv.js";
import type { Bar } from "../../src/core/types.js";

const bars: Bar[] = [
  { t: 1_700_000_000_000, o: 10, h: 12, l: 9, c: 11, v: 100 },
  { t: 1_700_000_060_000, o: 11, h: 13, l: 10, c: 12, v: 200 },
];

describe("CSV bars", () => {
  it("round trips epoch-millisecond and ISO CSV", () => {
    const ms = serializeBarsCsv(bars);
    expect(parseBarsCsv(ms).bars).toEqual(bars);
    const iso = serializeBarsCsv(bars, { timeUnit: "iso" });
    expect(parseBarsCsv(iso, { timeUnit: "iso" }).bars).toEqual(bars);
  });

  it("accepts aliases, seconds, quoted values, and reports bad rows", () => {
    const csv = [
      "date,Open,High,Low,Close,Volume",
      "1700000000,10,12,9,11,100",
      '"1700000060",11,13,10,12,200',
      "bad,11,13,10,12,200",
    ].join("\n");
    const result = parseBarsCsv(csv, { timeUnit: "s" });
    expect(result.bars).toHaveLength(2);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.row).toBe(4);
  });

  it("rejects missing headers and sorts/dedupes valid rows", () => {
    expect(parseBarsCsv("time,open\n1,2").errors[0]?.message).toContain("Missing required columns");
    const duplicate = parseBarsCsv(
      ["time,open,high,low,close,volume", "2,1,2,1,2,1", "1,1,2,1,2,1", "2,3,4,2,3,2"].join("\n"),
    );
    expect(duplicate.bars.map((bar) => bar.t)).toEqual([1, 2]);
    expect(duplicate.bars[1]?.c).toBe(3);
  });
});
