/**
 * Per-row color ribbon — the small vertical bar on the left edge of every
 * screener row that shows which color list the symbol is tagged into.
 *
 * Behaviour mirrors terminal-data's webapp ribbon, which mirrors
 * TradingView's color-tag UX:
 *
 *   - **Default**: ribbon is faint grey (no color list contains this symbol).
 *   - **Single click on the ribbon**:
 *     · If a "last-used color" is set (a color list was previously picked):
 *       toggle the symbol's membership in that list — add if absent (ribbon
 *       turns that color), remove if present (back to grey).
 *     · If no last-used color: open the picker so the user can choose one.
 *   - **Right click on the ribbon**: always open the picker.
 *   - **In the picker, click a swatch**: set it as the new "last-used color"
 *     AND toggle membership in that list (add if absent, remove if present).
 *
 * Symbols are single-tagged: adding a symbol to a color list automatically
 * removes it from any other color list. Keeps the ribbon unambiguous.
 *
 * The popover is rendered inline (absolute positioned) rather than via a
 * Radix Popover so the screener-table doesn't need to deal with portals
 * inside virtualised rows.
 */

import type { List } from "@terminal/shared";
import type React from "react";
import { useEffect, useRef, useState } from "react";

import { usePrefsStore } from "../../../stores/prefs-store.js";

import { useColorTagStore } from "./color-tag-store.js";

/**
 * Ribbon-shaped flag glyph — copied verbatim from terminal-data's webapp
 * (`mini-chart-tile.tsx::FlagIcon`). The path draws a right-pointing
 * pennant: full-width on the left edge, with a triangular notch cut into
 * the right side. Identical asset means users moving between the two apps
 * see the same flag.
 *
 * The path is **always filled with `currentColor`** — the "tagged vs
 * untagged" distinction is just a parent-level color swap (full saturation
 * when tagged; muted-foreground/25 when not). This matches terminal-data:
 * an outline-only mode would visually re-introduce the lucide look.
 */
export function FlagGlyph({
  className,
  style,
}: {
  className?: string;
  style?: React.CSSProperties;
}): React.ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      preserveAspectRatio="none"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={style}
    >
      <path d="M0 0h24l-8 12 8 12H0V0z" fill="currentColor" />
    </svg>
  );
}

interface ColorRibbonProps {
  symbol: string;
  /**
   * The five fixed color lists, in their seeded order. Passed in (not pulled
   * from the store) so the parent table can compute it once per render and
   * share it across thousands of rows without each ribbon subscribing
   * independently.
   */
  colorLists: ReadonlyArray<List>;
  /** Map of symbol → owning color list (built once per render upstream). */
  membership: ReadonlyMap<string, List>;
}

export function ColorRibbon({
  symbol,
  colorLists,
  membership,
}: ColorRibbonProps): React.ReactElement {
  const lastColorListId = useColorTagStore((s) => s.lastColorListId);
  const setLastColorListId = useColorTagStore((s) => s.setLastColorListId);
  const updateList = usePrefsStore((s) => s.updateList);

  const [pickerOpen, setPickerOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  // Close picker on outside click / Escape.
  useEffect(() => {
    if (!pickerOpen) return;
    const onDocClick = (e: MouseEvent): void => {
      if (
        wrapRef.current !== null &&
        !wrapRef.current.contains(e.target as Node)
      ) {
        setPickerOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") setPickerOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [pickerOpen]);

  const inList = membership.get(symbol) ?? null;
  const flagColor =
    inList !== null && typeof inList.color === "string" && inList.color !== ""
      ? inList.color
      : null;

  /**
   * Toggle the symbol's membership in `targetList`. Single-tag semantics:
   * adding a symbol to a list also removes it from every other color list.
   */
  const toggleMembership = (targetList: List): void => {
    const isInTarget = (targetList.symbols ?? []).includes(symbol);
    if (isInTarget) {
      // Just remove from this list.
      updateList(targetList.id, {
        symbols: targetList.symbols.filter((s) => s !== symbol),
      });
      return;
    }
    // Adding: clear from all other color lists first, then add to target.
    for (const cl of colorLists) {
      if (cl.id === targetList.id) continue;
      if (!cl.symbols.includes(symbol)) continue;
      updateList(cl.id, {
        symbols: cl.symbols.filter((s) => s !== symbol),
      });
    }
    updateList(targetList.id, {
      symbols: [...targetList.symbols, symbol],
    });
  };

  const handleClick = (e: React.MouseEvent): void => {
    e.stopPropagation();
    if (lastColorListId === null) {
      setPickerOpen(true);
      return;
    }
    const target = colorLists.find((l) => l.id === lastColorListId) ?? null;
    if (target === null) {
      // Last-used list was deleted — fall back to picker.
      setLastColorListId(null);
      setPickerOpen(true);
      return;
    }
    toggleMembership(target);
  };

  const handleContextMenu = (e: React.MouseEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    setPickerOpen(true);
  };

  const handleSwatchClick = (list: List): void => {
    setLastColorListId(list.id);
    toggleMembership(list);
    setPickerOpen(false);
  };

  const tagged = flagColor !== null;

  return (
    <div ref={wrapRef} className="relative flex h-full items-center justify-center">
      <button
        type="button"
        onClick={handleClick}
        onContextMenu={handleContextMenu}
        title={
          inList !== null
            ? `${inList.name} — click to remove, right-click to change`
            : lastColorListId !== null
              ? `Click to add to last-used list, right-click to pick`
              : "Right-click to pick a color list"
        }
        // 12 × 9 px — slightly squarer than terminal-data's 16 × 10 because
        // our screener row is denser (28 px vs the mini-chart tile's ~36 px)
        // and the taller pennant felt vertically stretched. Aspect ratio
        // is still ~4:3, keeping the recognizable pennant shape.
        className={`relative h-3 w-[9px] outline-none transition-opacity ${
          tagged ? "" : "text-muted-foreground/25 hover:text-muted-foreground/60"
        }`}
        style={tagged ? { color: flagColor ?? undefined } : undefined}
      >
        <FlagGlyph className="h-full w-full" />
      </button>
      {pickerOpen ? (
        <div
          className="absolute left-3 top-1/2 z-50 flex -translate-y-1/2 items-center gap-2 rounded-sm border border-border bg-popover p-2 shadow-lg"
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          {colorLists.map((cl) => {
            const isMember = (cl.symbols ?? []).includes(symbol);
            const c =
              typeof cl.color === "string" && cl.color !== ""
                ? cl.color
                : "var(--muted-foreground)";
            return (
              <button
                key={cl.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleSwatchClick(cl);
                }}
                title={`${cl.name} — ${isMember ? "currently in (click to remove)" : "click to add"}`}
                className={`h-4 w-4 rounded-full transition-transform hover:scale-110 ${
                  isMember ? "ring-2 ring-offset-2 ring-offset-popover ring-foreground/80" : ""
                }`}
                style={{ backgroundColor: c }}
              />
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Build a `symbol → owning color list` map from the user's lists. With the
 * single-tag invariant maintained by `toggleMembership`, each symbol appears
 * in at most one color list — but if it ever ends up in more (e.g. legacy
 * prefs.json hand-edited on disk), the FIRST list in user order wins.
 */
export function buildColorMembership(
  colorLists: ReadonlyArray<List>,
): Map<string, List> {
  const out = new Map<string, List>();
  for (const cl of colorLists) {
    for (const sym of cl.symbols ?? []) {
      if (!out.has(sym)) out.set(sym, cl);
    }
  }
  return out;
}
