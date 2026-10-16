/**
 * Field registry for the formula engine.
 *
 * Port of terminal-data/src/terminal/formula/fields.py
 *
 * Two kinds of fields:
 *  1. Column fields — map directly to an OHLCV column (C → close)
 *  2. Derived fields — expand to an AST expression (HLC3 → (H+L+C)/3)
 */

import {
  binop,
  field as makeField,
  num,
  type Node,
} from "./ast.js";

/** OHLCV column index. Order: open=0 high=1 low=2 close=3 volume=4 timestamp=5 */
export type ColumnIndex = 0 | 1 | 2 | 3 | 4 | 5;

export const OHLCV_INDEX = {
  OPEN: 0,
  HIGH: 1,
  LOW: 2,
  CLOSE: 3,
  VOLUME: 4,
  TIMESTAMP: 5,
} as const;

interface ColumnField {
  readonly kind: "column";
  readonly name: string;
  readonly column: ColumnIndex;
}

interface DerivedField {
  readonly kind: "derived";
  readonly name: string;
  readonly builder: () => Node;
  readonly description: string;
}

const COLUMN_FIELDS = new Map<string, ColumnField>();
const DERIVED_FIELDS = new Map<string, DerivedField>();
/** alias uppercase → canonical name */
const ALIASES = new Map<string, string>();
/** single-char fields valid in shorthand syntax (SMAC50) */
const SHORTHANDS = new Set<string>();

function registerColumn(
  name: string,
  column: ColumnIndex,
  options: { aliases?: string[]; shorthand?: boolean } = {},
): void {
  const key = name.toUpperCase();
  COLUMN_FIELDS.set(key, { kind: "column", name: key, column });
  ALIASES.set(key, key);
  for (const alias of options.aliases ?? []) {
    ALIASES.set(alias.toUpperCase(), key);
  }
  if (options.shorthand) SHORTHANDS.add(key);
}

function registerDerived(
  name: string,
  builder: () => Node,
  description: string,
  aliases: string[] = [],
): void {
  const key = name.toUpperCase();
  DERIVED_FIELDS.set(key, { kind: "derived", name: key, builder, description });
  ALIASES.set(key, key);
  for (const alias of aliases) ALIASES.set(alias.toUpperCase(), key);
}

/** Returns canonical name, or undefined if not a known field. */
export function resolve(name: string): string | undefined {
  return ALIASES.get(name.toUpperCase());
}

export function getColumnIndex(canonical: string): ColumnIndex | undefined {
  return COLUMN_FIELDS.get(canonical)?.column;
}

export function getDerivedBuilder(canonical: string): (() => Node) | undefined {
  return DERIVED_FIELDS.get(canonical)?.builder;
}

export function isColumnField(canonical: string): boolean {
  return COLUMN_FIELDS.has(canonical);
}

export function isDerivedField(canonical: string): boolean {
  return DERIVED_FIELDS.has(canonical);
}

export function isKnownField(name: string): boolean {
  return ALIASES.has(name.toUpperCase());
}

export function shorthandChars(): ReadonlySet<string> {
  return SHORTHANDS;
}

export function allFieldNames(): string[] {
  const names = new Set([...COLUMN_FIELDS.keys(), ...DERIVED_FIELDS.keys()]);
  return [...names].sort();
}

export function fieldHelp(): string {
  const parts: string[] = [];
  const colNames = ["Open", "High", "Low", "Close", "Volume", "Timestamp"];
  for (const name of [...COLUMN_FIELDS.keys()].sort()) {
    const cf = COLUMN_FIELDS.get(name);
    if (cf !== undefined) {
      const col = colNames[cf.column] ?? "Unknown";
      parts.push(`${name} (${col})`);
    }
  }
  for (const name of [...DERIVED_FIELDS.keys()].sort()) {
    const df = DERIVED_FIELDS.get(name);
    if (df !== undefined) {
      parts.push(`${name} (${df.description || name})`);
    }
  }
  return parts.join(", ");
}

// --- Built-in registrations ---

registerColumn("C", OHLCV_INDEX.CLOSE, { aliases: ["CLOSE"], shorthand: true });
registerColumn("O", OHLCV_INDEX.OPEN, { aliases: ["OPEN"], shorthand: true });
registerColumn("H", OHLCV_INDEX.HIGH, { aliases: ["HIGH"], shorthand: true });
registerColumn("L", OHLCV_INDEX.LOW, { aliases: ["LOW"], shorthand: true });
registerColumn("V", OHLCV_INDEX.VOLUME, { aliases: ["VOLUME"], shorthand: true });
registerColumn("T", OHLCV_INDEX.TIMESTAMP, { aliases: ["TIMESTAMP"] });

// Derived fields
registerDerived(
  "HLC3",
  () =>
    binop(
      "/",
      binop("+", binop("+", makeField("H"), makeField("L")), makeField("C")),
      num(3),
    ),
  "Typical Price",
);

registerDerived(
  "HL2",
  () => binop("/", binop("+", makeField("H"), makeField("L")), num(2)),
  "Median Price",
);

registerDerived(
  "OHLC4",
  () =>
    binop(
      "/",
      binop(
        "+",
        binop("+", binop("+", makeField("O"), makeField("H")), makeField("L")),
        makeField("C"),
      ),
      num(4),
    ),
  "Average Price",
);
