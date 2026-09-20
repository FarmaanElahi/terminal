/**
 * Shared "add a symbol (or batch of symbols) to a list" helper. Centralises
 * two invariants that would otherwise leak into every call site:
 *
 *   1. **Dedup against the existing list** — never add a symbol twice;
 *      surface a count of skipped duplicates so the caller can show a
 *      meaningful confirmation message.
 *
 *   2. **Single-tag for color lists** — adding a symbol to a color list
 *      automatically removes it from any *other* color list it happened
 *      to be in. This is the same invariant the row ribbon enforces, so
 *      the ribbon and this helper produce identical state.
 *
 * Used by:
 *   - The command palette's "Add to..." dropdown
 *   - The screener row's right-click "Add to Watchlist" submenu
 *   - The screener toolbar's "Search & add" button
 */

import type { List } from "@terminal/shared";

export interface AddResult {
  /** How many symbols were actually added (excluding duplicates). */
  added: number;
  /** How many were already in the list. */
  skipped: number;
}

/**
 * Add `symbols` to `target.symbols` (deduped, in-order). For color lists
 * the matching `added` symbols are also removed from every other color
 * list to preserve the single-tag-per-symbol invariant. Mutates the prefs
 * store via `updateList` calls; callers don't need to follow up.
 */
export function addSymbolsToList(
  target: List,
  symbols: ReadonlyArray<string>,
  allLists: ReadonlyArray<List>,
  updateList: (id: string, patch: Partial<Omit<List, "id">>) => void,
): AddResult {
  const existing = new Set(target.symbols);
  const added: string[] = [];
  for (const s of symbols) {
    if (!existing.has(s)) {
      existing.add(s);
      added.push(s);
    }
  }
  if (added.length === 0) {
    return { added: 0, skipped: symbols.length };
  }

  // Color-list single-tag enforcement: strip newly-added symbols from
  // every *other* color list. Skip when target itself isn't a color list.
  if (target.type === "color") {
    const addedSet = new Set(added);
    for (const other of allLists) {
      if (other.id === target.id) continue;
      if (other.type !== "color") continue;
      let touched = false;
      const next: string[] = [];
      for (const s of other.symbols) {
        if (addedSet.has(s)) {
          touched = true;
        } else {
          next.push(s);
        }
      }
      if (touched) updateList(other.id, { symbols: next });
    }
  }

  updateList(target.id, { symbols: [...target.symbols, ...added] });
  return { added: added.length, skipped: symbols.length - added.length };
}

export interface RemoveResult {
  /** How many symbols were actually removed (i.e. were in the list). */
  removed: number;
}

/**
 * Remove `symbols` from `target.symbols`. No cross-list cleanup — `add`
 * is the only direction that needs to enforce the color-list single-tag
 * invariant.
 */
export function removeSymbolsFromList(
  target: List,
  symbols: ReadonlyArray<string>,
  updateList: (id: string, patch: Partial<Omit<List, "id">>) => void,
): RemoveResult {
  if (symbols.length === 0) return { removed: 0 };
  const drop = new Set(symbols);
  const next = target.symbols.filter((s) => !drop.has(s));
  const removed = target.symbols.length - next.length;
  if (removed > 0) updateList(target.id, { symbols: next });
  return { removed };
}
