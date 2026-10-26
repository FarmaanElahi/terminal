import { SYMBOL_INFO, SYMBOLS } from "../../charts/src/core/data.js";
import { normalizeSymbolSearchItems } from "./symbol-catalog.js";

/**
 * Demo catalog seed.
 *
 * The four base symbols come from the deterministic demo feed metadata so the
 * palette stays honest about the instruments the reference page actually
 * streams. The small curated crypto/ETF set exercises category filtering and
 * venue labels; their bars still come from the same synthetic DemoFeed and no
 * price or market-state values live in this catalog.
 */
const DEMO_SYMBOLS = SYMBOLS.map((symbol) => {
  const info = SYMBOL_INFO[symbol];
  return {
    ticker: symbol,
    name: info?.name ?? symbol,
    exchange: info?.exchange ?? "SIM",
    type: info?.type ?? "equity",
    provider: "demo",
    keywords: [info?.exchangeShort, info?.currency].filter(Boolean),
  };
});

const CURATED_SYMBOLS = [
  {
    ticker: "BTCUSD",
    name: "Bitcoin / US Dollar",
    exchange: "Binance",
    type: "crypto",
    provider: "demo",
    keywords: ["btc", "bitcoin", "binance", "spot"],
  },
  {
    ticker: "ETHUSD",
    name: "Ethereum / US Dollar",
    exchange: "Coinbase",
    type: "crypto",
    provider: "demo",
    keywords: ["eth", "ethereum", "coinbase", "spot"],
  },
  {
    ticker: "VOO",
    name: "Vanguard S&P 500 ETF",
    exchange: "NYSE Arca",
    type: "etf",
    provider: "demo",
    keywords: ["vanguard", "s&p 500", "index fund"],
  },
  {
    ticker: "QQQ",
    name: "Invesco QQQ Trust",
    exchange: "NASDAQ",
    type: "etf",
    provider: "demo",
    keywords: ["invesco", "nasdaq 100", "index fund"],
  },
];

export const DEMO_SYMBOL_SEARCH_ITEMS = normalizeSymbolSearchItems([
  ...DEMO_SYMBOLS,
  ...CURATED_SYMBOLS,
]);
