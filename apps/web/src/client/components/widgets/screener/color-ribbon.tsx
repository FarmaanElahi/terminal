/**
 * Per-row color ribbon — pennant flag on the left edge of each row.
 * Single-click toggles last-used color list; right-click opens palette.
 * Zero non-null assertions (!).
 */

import type { List } from "@terminal/shared";
import type React from "react";
import { useEffect, useRef, useState } from "react";

import { usePrefsStore } from "../../../stores/prefs-store.js";
import { useColorTagStore } from "./color-tag-store.js";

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
  colorLists: ReadonlyArray<List>;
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

  const toggleMembership = (targetList: List): void => {
    const isInTarget = (targetList.symbols ?? []).includes(symbol);
    if (isInTarget) {
      updateList(targetList.id, {
        symbols: targetList.symbols.filter((s) => s !== symbol),
      });
      return;
    }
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
              ? "Click to add to last-used list, right-click to pick"
              : "Right-click to pick a color list"
        }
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
