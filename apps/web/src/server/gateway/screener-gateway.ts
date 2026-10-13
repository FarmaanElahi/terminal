/**
 * ScreenerGateway — routes formula evaluations to the ScannerDO that owns the
 * relevant market. Consumers (e.g. AlertsDO) never address a ScannerDO directly.
 */

import type { Env } from "../env.js";
import type { FormulaEvalItem, FormulaEvalResult } from "./types.js";

const US_EXCHANGES = new Set(["NASDAQ", "NYSE", "AMEX", "ARCA"]);

/** Maps an exchange-prefixed symbol to its market tenant id. */
export function resolveMarketForSymbol(symbol: string): string {
  const exch = symbol.split(":")[0]?.toUpperCase() ?? "";
  if (US_EXCHANGES.has(exch)) return "us";
  return "india";
}

/** Subset of the ScannerDO surface the gateway depends on (eases testing). */
export interface FormulaEvaluator {
  evaluateFormulas(items: FormulaEvalItem[]): Promise<FormulaEvalResult[]>;
}

export type EvaluatorResolver = (market: string) => FormulaEvaluator;

export function envEvaluatorResolver(env: Env): EvaluatorResolver {
  return (market) =>
    env.SCANNER_DO.get(env.SCANNER_DO.idFromName(`market:${market}`));
}

export class ScreenerGateway {
  constructor(private readonly resolve: EvaluatorResolver) {}

  static fromEnv(env: Env): ScreenerGateway {
    return new ScreenerGateway(envEvaluatorResolver(env));
  }

  /**
   * Evaluates all items, grouped per market and dispatched in parallel.
   * Results are returned in the same order as `items`. A failing market
   * yields per-item errors instead of rejecting the whole batch.
   */
  async evaluateFormulas(items: FormulaEvalItem[]): Promise<FormulaEvalResult[]> {
    if (items.length === 0) return [];

    const groups = new Map<string, FormulaEvalItem[]>();
    for (const item of items) {
      const market = resolveMarketForSymbol(item.symbol);
      const g = groups.get(market);
      if (g) g.push(item);
      else groups.set(market, [item]);
    }

    const byId = new Map<string, FormulaEvalResult>();
    await Promise.all(
      [...groups.entries()].map(async ([market, group]) => {
        try {
          const res = await this.resolve(market).evaluateFormulas(group);
          for (const r of res) byId.set(r.id, r);
        } catch (err) {
          const error = err instanceof Error ? err.message : String(err);
          for (const it of group) {
            byId.set(it.id, {
              id: it.id,
              symbol: it.symbol,
              result: null,
              ltp: null,
              error: `market:${market} unavailable: ${error}`,
            });
          }
        }
      }),
    );

    return items.map(
      (it) =>
        byId.get(it.id) ?? {
          id: it.id,
          symbol: it.symbol,
          result: null,
          ltp: null,
          error: "No result returned",
        },
    );
  }
}
