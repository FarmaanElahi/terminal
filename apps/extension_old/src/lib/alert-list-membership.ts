/**
 * Synchronous list → symbols resolver for watchlist alerts.
 *
 * Resolves a list id to its current member symbols. Used by the alert
 * runner to expand a list-target alert into N per-symbol evaluations,
 * and to detect membership changes on every prefs-store update.
 *
 * Supported list types:
 *   - `simple` / `color` — direct `list.symbols` (deduped).
 *   - `combo` — recursive union of `sourceListIds`; cycle-guarded.
 *
 * System lists are excluded (their membership is materialised async via
 * `POST /scan` and isn't available synchronously). When a combo list
 * references a system source, that source contributes nothing.
 *
 * Returns `[]` for unknown lists, empty lists, system lists, or any
 * combo whose leaves are all system / unknown.
 */

import type { List } from "@terminal/shared";

export function resolveAlertListMembers(
  listId: string,
  allLists: ReadonlyArray<List>,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  collect(listId, allLists, new Set<string>(), seen, out);
  return out;
}

function collect(
  listId: string,
  allLists: ReadonlyArray<List>,
  visited: Set<string>,
  seen: Set<string>,
  out: string[],
): void {
  if (visited.has(listId)) return;
  visited.add(listId);

  const list = allLists.find((l) => l.id === listId);
  if (list === undefined) return;

  if (list.type === "simple" || list.type === "color") {
    for (const sym of list.symbols) {
      if (seen.has(sym)) continue;
      seen.add(sym);
      out.push(sym);
    }
    return;
  }

  if (list.type === "combo") {
    for (const memberId of list.sourceListIds ?? []) {
      collect(memberId, allLists, visited, seen, out);
    }
    return;
  }

  // system → no synchronous resolution; contributes nothing.
}
