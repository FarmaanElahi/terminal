/**
 * Typed contract between the chart iframe (hosted by the tv-realtime
 * worker at /widget) and the sidepanel React widget that embeds it.
 *
 * The transport is a small RPC + event-stream layer over
 * `window.postMessage` — see `message-bridge.ts`. This file defines:
 *
 *   - The wire envelope (`Envelope`) — what flies over postMessage.
 *   - The typed method surfaces each side exposes (`ParentMethods`,
 *     `IframeMethods`) and the streams it serves (`ParentStreams`,
 *     `IframeStreams`). Both halves of the bridge are pinned to these
 *     interfaces, so adding a new capability is one entry per side
 *     instead of three new switch cases.
 *
 * To add a new capability (e.g. a Kite broker `placeOrder` call):
 *   1. Add `placeOrder(args: ...): Promise<...>` to `ParentMethods`.
 *   2. Parent side: `bridge.handle("placeOrder", impl)`.
 *   3. Iframe side: `bridge.call("placeOrder", args)`.
 * No new envelope type, no new dispatch switch.
 */

// ── Domain types ────────────────────────────────────────────────────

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

/** `null` means the symbol can't be resolved (e.g. Upstox doesn't serve it). */
export type ResolvedSymbolOrNull = ResolvedSymbol | null;

export interface InitArgs {
  initialSymbol: string;
  initialResolution: string;
  theme: "dark" | "light";
  savedState: object | null;
}

export interface GetBarsArgs {
  symbol: string;
  resolution: string;
  fromSec: number;
  toSec: number;
  firstRequest: boolean;
}

export interface BarsResult {
  bars: SandboxBar[];
  noData: boolean;
}

export interface SubscribeBarsArgs {
  symbol: string;
  resolution: string;
}

// ── Method surfaces ────────────────────────────────────────────────

/**
 * Methods + fire-and-forget events the parent (sidepanel) exposes to
 * the iframe. The iframe calls these on resolveSymbol / getBars /
 * symbolChanged / etc.
 */
export interface ParentMethods {
  // RPC — iframe awaits a response
  resolveSymbol(symbol: string): Promise<ResolvedSymbolOrNull>;
  getBars(args: GetBarsArgs): Promise<BarsResult>;
  // Fire-and-forget — iframe notifies, no response
  symbolChanged(symbol: string): void;
  intervalChanged(interval: string): void;
  saveState(state: object): void;
  ready(): void;

  // ── TradingView save/load adapter (named layouts + templates) ───
  // Implementation lives in the parent so everything persists into
  // `Preferences.chartStorage` alongside the rest of the app's prefs.
  // The iframe exposes a save_load_adapter that proxies straight to
  // these.
  chartGetAllLayouts(): Promise<ChartLayoutMeta[]>;
  chartSaveLayout(args: SaveLayoutArgs): Promise<string>;
  chartRemoveLayout(id: string): Promise<void>;
  chartLoadLayout(id: string): Promise<string>;

  chartGetAllStudyTemplates(): Promise<{ name: string }[]>;
  chartSaveStudyTemplate(template: { name: string; content: string }): Promise<void>;
  chartRemoveStudyTemplate(name: string): Promise<void>;
  chartLoadStudyTemplate(name: string): Promise<string>;

  chartGetDrawingTemplates(toolName: string): Promise<string[]>;
  chartSaveDrawingTemplate(args: SaveDrawingTemplateArgs): Promise<void>;
  chartRemoveDrawingTemplate(args: DrawingTemplateRef): Promise<void>;
  chartLoadDrawingTemplate(args: DrawingTemplateRef): Promise<string>;

  // Chart templates (theme presets — TT's Theme dropdown).
  chartGetAllChartTemplates(): Promise<string[]>;
  chartSaveChartTemplate(args: { name: string; content: string }): Promise<void>;
  chartRemoveChartTemplate(name: string): Promise<void>;
  chartLoadChartTemplate(name: string): Promise<unknown>;

  // Line tools & groups (drawings persistence).
  chartGetLineTools(args: LineToolsKey): Promise<unknown | null>;
  chartSaveLineTools(args: LineToolsKey & { state: unknown }): Promise<void>;
  chartRemoveLineTools(args: LineToolsKey): Promise<void>;
}

// ── Save/load adapter argument shapes ───────────────────────────

/** TV's `ChartMetaInfo` — what `getAllCharts` returns. */
export interface ChartLayoutMeta {
  id: string;
  name: string;
  symbol: string;
  resolution: string;
  /** ISO-8601 modified timestamp; TV displays this in the Save/Load dialog. */
  modified_iso: string;
}

export interface SaveLayoutArgs {
  /** Set when TV is overwriting an existing layout; absent on first save. */
  id?: string;
  name: string;
  symbol: string;
  resolution: string;
  /** Opaque TV state JSON — pass back verbatim on `chartLoadLayout`. */
  content: string;
}

export interface SaveDrawingTemplateArgs {
  toolName: string;
  name: string;
  content: string;
}

export interface DrawingTemplateRef {
  toolName: string;
  name: string;
}

export interface LineToolsKey {
  /** Empty string when the chart isn't bound to a saved layout. */
  layoutId: string;
  /** Per-pane chart id within the layout. */
  chartId: string;
}

/**
 * Methods + fire-and-forget events the iframe exposes to the parent.
 * The parent calls these on init / setSymbol / setTheme / etc.
 */
export interface IframeMethods {
  init(args: InitArgs): void;
  setSymbol(symbol: string): void;
  setTheme(theme: "dark" | "light"): void;
}

/**
 * Streams the parent serves — long-lived subscriptions the iframe can
 * open and receive events on until it cancels.
 */
export interface ParentStreams {
  /** Live tick stream for a `(symbol, resolution)` pair. */
  bars: { args: SubscribeBarsArgs; event: SandboxBar };
}

export interface IframeStreams {
  // (none today — reserved for future iframe → parent streams)
}

// ── Wire envelope ──────────────────────────────────────────────────

/**
 * Every postMessage frame matches one of these. Single-letter keys keep
 * the wire small; the discriminant is `k` (kind).
 *
 *   - `rpc-call` / `rpc-ok` / `rpc-err` — request/response RPC.
 *   - `fire`                            — one-way notification.
 *   - `stream-open` / `stream-event` / `stream-close` — long-lived
 *     subscriptions. Stream IDs are scoped to the side that opened
 *     them; either side may close.
 */
export type Envelope =
  | { k: "rpc-call"; id: string; m: string; a: unknown }
  | { k: "rpc-ok"; id: string; v: unknown }
  | { k: "rpc-err"; id: string; e: string }
  | { k: "fire"; m: string; a: unknown }
  | { k: "stream-open"; id: string; m: string; a: unknown }
  | { k: "stream-event"; id: string; v: unknown }
  | { k: "stream-close"; id: string };
