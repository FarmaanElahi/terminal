/**
 * Deterministic, content-addressed ids for output elements.
 *
 * The hash must be stable across processes and workers. This implementation is
 * intentionally dependency-free and uses FNV-1a over a canonical JSON-like
 * serialization.
 */

export type StableIdPart =
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly StableIdPart[]
  | { readonly [key: string]: StableIdPart };

export type StableIdParts = Readonly<Record<string, StableIdPart>>;

const FNV_OFFSET_BASIS = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const UINT64_MASK = 0xffffffffffffffffn;

function canonicalize(value: StableIdPart): string {
  if (value === null) {
    return "null";
  }

  if (value === undefined) {
    return "undefined";
  }

  if (typeof value === "string") {
    return JSON.stringify(value);
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error("stableId parts must contain only finite numbers");
    }
    return Object.is(value, -0) ? "0" : String(value);
  }

  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }

  if (Array.isArray(value)) {
    const entries = value as readonly StableIdPart[];
    return `[${entries.map((entry) => canonicalize(entry)).join(",")}]`;
  }

  const record = value as { readonly [key: string]: StableIdPart };
  const keys = Object.keys(record).sort();
  const fields: string[] = [];

  for (const key of keys) {
    const entry = record[key];
    if (entry === undefined) {
      continue;
    }
    fields.push(`${JSON.stringify(key)}:${canonicalize(entry)}`);
  }

  return `{${fields.join(",")}}`;
}

function fnv1a64(value: string): string {
  let hash = FNV_OFFSET_BASIS;

  for (let index = 0; index < value.length; index += 1) {
    hash ^= BigInt(value.charCodeAt(index));
    hash = (hash * FNV_PRIME) & UINT64_MASK;
  }

  return hash.toString(16).padStart(16, "0");
}

/**
 * Mint a stable id from content and a run-local ordinal.
 *
 * Key order does not affect the result. Array order does.
 */
export function stableId(parts: StableIdParts): string {
  return `st_${fnv1a64(canonicalize(parts))}`;
}
