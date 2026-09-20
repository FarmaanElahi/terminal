/**
 * Shared list manipulation helpers.
 * Handles deduplication and single-tag enforcement for color lists.
 * Zero non-null assertions (!).
 */

import type { List } from "@terminal/shared";

export interface AddResult {
  added: number;
  skipped: number;
}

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

  // Enforce single-tag invariant across color lists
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
  removed: number;
}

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
