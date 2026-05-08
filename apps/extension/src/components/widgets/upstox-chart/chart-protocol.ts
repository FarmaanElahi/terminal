/**
 * postMessage protocol between the sidepanel widget (parent) and the
 * sandboxed chart iframe (child). Sandboxed pages don't have access to
 * `chrome.*` APIs and run with a relaxed CSP that allows the inline
 * scripts + remote scripts the TV charting library depends on. The
 * parent acts as the bridge to the bus / SW.
 */

export interface SandboxBar {
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ResolvedSymbol {
  symbol: string;
  ticker: string;
  name: string;
  description: string;
  type: string;
  exchange: string;
  pricescale: number;
  logoUrls?: string[];
}

/** `null` means Upstox cannot serve this symbol. */
export type ResolvedSymbolOrNull = ResolvedSymbol | null;

export type ParentToSandbox =
  | {
      kind: "init";
      initialSymbol: string;
      initialResolution: string;
      theme: "dark" | "light";
      savedState: object | null;
    }
  | { kind: "set-symbol"; symbol: string }
  | { kind: "set-theme"; theme: "dark" | "light" }
  | {
      kind: "bars-result";
      reqId: string;
      bars: SandboxBar[];
      noData: boolean;
      error?: string;
    }
  | {
      kind: "resolve-result";
      reqId: string;
      info: ResolvedSymbolOrNull;
    }
  | { kind: "tick"; subId: string; bar: SandboxBar };

export type SandboxToParent =
  | { kind: "ready" }
  | {
      kind: "get-bars";
      reqId: string;
      symbol: string;
      resolution: string;
      fromSec: number;
      toSec: number;
      firstRequest: boolean;
    }
  | { kind: "resolve-symbol"; reqId: string; symbol: string }
  | {
      kind: "subscribe-bars";
      subId: string;
      symbol: string;
      resolution: string;
    }
  | { kind: "unsubscribe-bars"; subId: string }
  | { kind: "symbol-changed"; symbol: string }
  | { kind: "interval-changed"; interval: string }
  | { kind: "save-state"; state: object };
