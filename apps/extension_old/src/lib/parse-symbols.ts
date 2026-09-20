/**
 * Symbol-list parser shared by the command palette and any future
 * bulk-add affordance. Output mirrors the "Copy filtered symbols"
 * action — `EXCHANGE:TICKER` tokens, comma- (or whitespace-/newline-)
 * separated, deduped in input order.
 *
 * Tokens that don't match the expected `[A-Z0-9]+:[A-Z0-9._-]+` shape are
 * surfaced as `invalid` rather than silently dropped, so the UI can show
 * the user what was unparseable.
 */

const SYMBOL_RE = /^[A-Z0-9]+:[A-Z0-9._-]+$/;

export interface ParsedSymbols {
  /** Deduped, uppercased, validated symbols in input order. */
  valid: string[];
  /** Tokens that didn't match `EXCHANGE:TICKER`. */
  invalid: string[];
}

/**
 * Split `text` on commas / semicolons / whitespace, validate each token,
 * and return the buckets. Idempotent on already-clean input — pasting the
 * output of `Copy filtered symbols` round-trips losslessly.
 */
export function parseBulkSymbols(text: string): ParsedSymbols {
  const tokens = text
    .split(/[\s,;]+/)
    .map((t) => t.trim().toUpperCase())
    .filter((t) => t.length > 0);
  const valid: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  for (const t of tokens) {
    if (SYMBOL_RE.test(t)) {
      if (!seen.has(t)) {
        seen.add(t);
        valid.push(t);
      }
    } else {
      invalid.push(t);
    }
  }
  return { valid, invalid };
}

/**
 * True when the input looks like a bulk paste rather than a single search
 * query — i.e. at least one separator character is present. The palette
 * uses this to switch from "search" UI to "review-and-add" UI.
 */
export function looksLikeBulkInput(text: string): boolean {
  return /[,;\n]/.test(text);
}
