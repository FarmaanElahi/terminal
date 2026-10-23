/** CSV bar import/export with explicit validation reports. Pure; no file/DOM access. */

import { normalizeBars } from "./data.js";
import type { Bar } from "./types.js";

export interface CsvBarError {
  row: number;
  message: string;
}

export interface CsvBarParseResult {
  bars: Bar[];
  errors: CsvBarError[];
}

export interface CsvBarParseOptions {
  timeUnit?: "ms" | "s" | "iso";
  delimiter?: string;
}

const ALIASES: Record<keyof Bar, readonly string[]> = {
  t: ["t", "time", "timestamp", "date", "datetime"],
  o: ["o", "open"],
  h: ["h", "high"],
  l: ["l", "low"],
  c: ["c", "close"],
  v: ["v", "volume", "vol"],
};

function splitLine(line: string, delimiter: string): string[] {
  const values: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === delimiter && !quoted) {
      values.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  values.push(current.trim());
  return values;
}

function parseTime(value: string, unit: "ms" | "s" | "iso"): number | null {
  if (unit === "iso") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  return unit === "s" ? numeric * 1000 : numeric;
}

export function parseBarsCsv(text: string, options: CsvBarParseOptions = {}): CsvBarParseResult {
  const delimiter = options.delimiter ?? ",";
  const timeUnit = options.timeUnit ?? "ms";
  const lines = text.replace(/\r\n/g, "\n").split("\n").filter((line) => line.trim().length);
  if (lines.length < 2) {
    return { bars: [], errors: [{ row: 0, message: "CSV must include a header and at least one data row" }] };
  }
  const headerLine = lines[0] ?? "";
  const header = splitLine(headerLine, delimiter).map((value) => value.toLowerCase());
  const columns = {} as Record<keyof Bar, number>;
  const missing: string[] = [];
  for (const key of Object.keys(ALIASES) as (keyof Bar)[]) {
    const index = ALIASES[key].map((alias) => header.indexOf(alias)).find((candidate) => candidate >= 0);
    if (index == null) missing.push(key);
    else columns[key] = index;
  }
  if (missing.length) {
    return { bars: [], errors: [{ row: 0, message: `Missing required columns: ${missing.join(", ")}` }] };
  }
  const bars: Bar[] = [];
  const errors: CsvBarError[] = [];
  for (let lineIndex = 1; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (!line) continue;
    const values = splitLine(line, delimiter);
    const time = parseTime(values[columns.t] ?? "", timeUnit);
    const open = Number(values[columns.o]);
    const high = Number(values[columns.h]);
    const low = Number(values[columns.l]);
    const close = Number(values[columns.c]);
    const volume = Number(values[columns.v] ?? "0");
    if (
      time == null ||
      !Number.isFinite(time) ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close)
    ) {
      errors.push({ row: lineIndex + 1, message: "Invalid timestamp or OHLC value" });
      continue;
    }
    bars.push({
      t: time,
      o: open,
      h: high,
      l: low,
      c: close,
      v: Number.isFinite(volume) ? Math.max(0, volume) : 0,
    });
  }
  return { bars: normalizeBars(bars), errors };
}

export function serializeBarsCsv(bars: readonly Bar[], options: CsvBarParseOptions = {}): string {
  const timeUnit = options.timeUnit ?? "ms";
  const header = "time,open,high,low,close,volume";
  const rows = bars.map((bar) => {
    const time = timeUnit === "iso" ? new Date(bar.t).toISOString() : timeUnit === "s" ? String(bar.t / 1000) : String(bar.t);
    return [time, bar.o, bar.h, bar.l, bar.c, bar.v].join(",");
  });
  return [header, ...rows].join("\n");
}
