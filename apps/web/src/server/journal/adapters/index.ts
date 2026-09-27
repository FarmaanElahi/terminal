/**
 * Pluggable Broker Tradebook Adapters Registry.
 */

import type { Execution } from "../types";
import { parseZerodhaTradebook, parseKiteApiTrades, type KiteApiTrade } from "./zerodha-adapter";
export { parseZerodhaTradebook, parseKiteApiTrades, type KiteApiTrade };

export interface TradebookAdapter {
  id: string;
  name: string;
  parse(content: string): { executions: Execution[]; errors: string[]; totalRows: number };
}

export const zerodhaAdapter: TradebookAdapter = {
  id: "zerodha",
  name: "Zerodha Console Tradebook",
  parse: parseZerodhaTradebook,
};

const adapters = new Map<string, TradebookAdapter>();
adapters.set(zerodhaAdapter.id, zerodhaAdapter);

export function getAdapter(id: string): TradebookAdapter | undefined {
  return adapters.get(id.toLowerCase());
}

export function registerAdapter(adapter: TradebookAdapter): void {
  adapters.set(adapter.id.toLowerCase(), adapter);
}

export function listAdapters(): TradebookAdapter[] {
  return Array.from(adapters.values());
}
