import { useCallback, useRef, useState } from "react";
import { clamp } from "../../../lib/utils.js";
import type { ScreenerRow } from "./screener-engine.js";

export interface UseRowSelectionParams {
  displayRows: ReadonlyArray<ScreenerRow>;
  selectedSymbol: string | undefined;
  setSelectedSymbol: (symbol: string) => void;
}

export interface UseRowSelectionReturn {
  selectedSymbols: ReadonlySet<string>;
  setSelectedSymbols: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>;
  anchorSymbolRef: React.MutableRefObject<string | null>;
  selectReplace: (symbol: string) => void;
  selectToggle: (symbol: string) => void;
  selectRange: (symbol: string) => void;
  selectByOffset: (offset: number) => void;
  selectAbsolute: (idx: number) => void;
  selectAll: () => void;
  clearSelection: () => void;
  handleRowContextMenu: (symbol: string) => void;
}

/**
 * Manages single, multi, and range selection across screener rows.
 * Implements standard desktop keyboard/mouse interaction models.
 */
export function useRowSelection({
  displayRows,
  selectedSymbol,
  setSelectedSymbol,
}: UseRowSelectionParams): UseRowSelectionReturn {
  const [selectedSymbols, setSelectedSymbols] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const anchorSymbolRef = useRef<string | null>(null);

  const selectReplace = useCallback(
    (symbol: string) => {
      setSelectedSymbol(symbol);
      setSelectedSymbols(new Set([symbol]));
      anchorSymbolRef.current = symbol;
    },
    [setSelectedSymbol],
  );

  const selectToggle = useCallback(
    (symbol: string) => {
      const wasPresent = selectedSymbols.has(symbol);
      const next = new Set(selectedSymbols);
      if (wasPresent) {
        next.delete(symbol);
      } else {
        next.add(symbol);
      }
      setSelectedSymbols(next);
      if (!wasPresent) setSelectedSymbol(symbol);
      anchorSymbolRef.current = symbol;
    },
    [selectedSymbols, setSelectedSymbol],
  );

  const selectRange = useCallback(
    (symbol: string) => {
      const anchor = anchorSymbolRef.current;
      if (anchor === null) {
        selectReplace(symbol);
        return;
      }
      const anchorIdx = displayRows.findIndex((r) => r.symbol === anchor);
      const targetIdx = displayRows.findIndex((r) => r.symbol === symbol);
      if (anchorIdx === -1 || targetIdx === -1) {
        selectReplace(symbol);
        return;
      }
      const lo = Math.min(anchorIdx, targetIdx);
      const hi = Math.max(anchorIdx, targetIdx);
      const next = new Set<string>();
      for (let i = lo; i <= hi; i++) {
        const r = displayRows[i];
        if (r !== undefined) next.add(r.symbol);
      }
      setSelectedSymbols(next);
      setSelectedSymbol(symbol);
    },
    [displayRows, selectReplace, setSelectedSymbol],
  );

  const selectByOffset = useCallback(
    (offset: number) => {
      if (displayRows.length === 0) return;
      const currentIdx =
        selectedSymbol === undefined
          ? -1
          : displayRows.findIndex((r) => r.symbol === selectedSymbol);
      const startIdx = currentIdx === -1 ? 0 : currentIdx;
      const next = clamp(startIdx + offset, 0, displayRows.length - 1);
      const targetRow = displayRows[next];
      if (targetRow !== undefined) {
        selectReplace(targetRow.symbol);
      }
    },
    [displayRows, selectedSymbol, selectReplace],
  );

  const selectAbsolute = useCallback(
    (idx: number) => {
      if (displayRows.length === 0) return;
      const clamped = clamp(idx, 0, displayRows.length - 1);
      const targetRow = displayRows[clamped];
      if (targetRow !== undefined) {
        selectReplace(targetRow.symbol);
      }
    },
    [displayRows, selectReplace],
  );

  const selectAll = useCallback(() => {
    if (displayRows.length === 0) return;
    const all = new Set(displayRows.map((r) => r.symbol));
    setSelectedSymbols(all);
    if (selectedSymbol === undefined || !all.has(selectedSymbol)) {
      const firstRow = displayRows[0];
      if (firstRow !== undefined) {
        setSelectedSymbol(firstRow.symbol);
        anchorSymbolRef.current = firstRow.symbol;
      }
    }
  }, [displayRows, selectedSymbol, setSelectedSymbol]);

  const clearSelection = useCallback(() => {
    setSelectedSymbols(new Set());
    anchorSymbolRef.current = null;
  }, []);

  const handleRowContextMenu = useCallback(
    (symbol: string) => {
      if (!selectedSymbols.has(symbol) || selectedSymbols.size <= 1) {
        selectReplace(symbol);
      }
    },
    [selectedSymbols, selectReplace],
  );

  return {
    selectedSymbols,
    setSelectedSymbols,
    anchorSymbolRef,
    selectReplace,
    selectToggle,
    selectRange,
    selectByOffset,
    selectAbsolute,
    selectAll,
    clearSelection,
    handleRowContextMenu,
  };
}
