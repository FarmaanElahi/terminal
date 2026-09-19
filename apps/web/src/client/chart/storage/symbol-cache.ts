/**
 * Symbol catalog cache adapter.
 * Re-exports from and delegates to the global Zustand `useSymbolStore`.
 */
import {
  useSymbolStore,
  type ExchangeMeta,
  type SymbolItem,
  type SymbolsCatalog,
  SymbolSearchIndex,
} from "../../stores/symbol-store.js";

export type { ExchangeMeta, SymbolItem, SymbolsCatalog };
export { SymbolSearchIndex };

export const symbolCache = {
  load: (): Promise<void> => useSymbolStore.getState().fetchSymbols(),
  searchSymbols: (
    userInput: string,
    exchange?: string,
    symbolType?: string,
    limit = 50,
  ): SymbolItem[] =>
    useSymbolStore.getState().search(userInput, exchange, symbolType, limit),
  getSymbol: (symbolName: string): SymbolItem | undefined =>
    useSymbolStore.getState().getSymbol(symbolName),
  getExchange: (exch: string): ExchangeMeta | undefined =>
    useSymbolStore.getState().getExchange(exch),
  getAllSymbols: (): readonly SymbolItem[] => useSymbolStore.getState().symbols,
};
