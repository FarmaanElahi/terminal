import type { AlertEvent } from "../types.js";

export type {
  AlertBar,
  AlertDataSource,
  StudyPlotResolution,
  StudyPlotResolveRequest,
  StudyPlotResolver,
} from "../feed.js";

export interface AlertKeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface AlertChannelMessageEvent {
  data: unknown;
}

/** BroadcastChannel-compatible seam so duplicate-tab behavior is testable. */
export interface AlertChannel {
  postMessage(message: unknown): void;
  addEventListener(type: "message", listener: (event: AlertChannelMessageEvent) => void): void;
  removeEventListener(type: "message", listener: (event: AlertChannelMessageEvent) => void): void;
  close?(): void;
}

export type LocalAlertWireMessage =
  | { type: "sync"; sender: string }
  | { type: "event"; sender: string; events: AlertEvent[] }
  | { type: "definitions"; sender: string }
  | { type: "leader"; sender: string };

export interface LocalAlertProviderOptions {
  dataSource: import("../feed.js").AlertDataSource;
  resolveStudyPlot?: import("../feed.js").StudyPlotResolver;
  /** Defaults to window.localStorage when available; pass null for memory only. */
  storage?: AlertKeyValueStorage | null;
  /** Defaults to BroadcastChannel when available; pass null to disable. */
  channel?: AlertChannel | null;
  now?: () => number;
  tabId?: string;
  namespace?: string;
  leaseMs?: number;
  pollMs?: number;
  /** Timeframe used to evaluate price alerts that omit one. */
  priceTimeframe?: string;
  maxHistory?: number;
  /** Defaults to true. Set false in deterministic tests. */
  autoStart?: boolean;
}
