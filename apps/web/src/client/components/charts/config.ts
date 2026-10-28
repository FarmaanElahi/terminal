/**
 * Chart defaults for the `/charts` workspace.
 *
 * This is the single tuning surface: the component below only mounts and destroys.
 */

import { PineEngine } from "@luxalgo/vela-pinets";
import type { VelaWorkspaceOptions } from "@luxalgo/vela/workspace";
import { DARK_THEME } from "@luxalgo/vela";
import { NativeProvider } from "./providers/native/provider";
import { UpstoxAliasProvider } from "./providers/native/alias-provider";
import { loadVelaIndicators } from "./side-panel/pine-editor/api";

/** The local provider resolves this through the cached Upstox instrument master. */
export const DEFAULT_SYMBOL = "NSE:RELIANCE";
export const DEFAULT_TIMEFRAME = "D";

/**
 * Timeframes the native provider supports, in Vela's canonical vocabulary
 * (`60` = 1h, `D` = daily, `W` = weekly, `M` = monthly). Vela sorts the
 * favorite chips by duration on its own.
 */
export const DEFAULT_TIMEFRAMES = [
  "1",
  "3",
  "5",
  "15",
  "30",
  "45",
  "60",
  "120",
  "240",
  "D",
  "W",
  "2W",
  "M",
  "3M",
] as const;

/** First-run chips: intraday staples plus the three higher timeframes. */
export const DEFAULT_TIMEFRAME_FAVORITES = ["1", "5", "15", "60", "D", "W"] as const;

let nativeProvider: NativeProvider | null = null;
function getNativeProvider(): NativeProvider {
  nativeProvider = nativeProvider ?? new NativeProvider({ name: "native" });
  return nativeProvider;
}

/** The terminal's UI font (mirrors `--font-sans` in styles/globals.css). */
const FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif';

/**
 * Pan/zoom/live-bar feel.
 *
 * These are ease time-constants in milliseconds: the motion covers roughly 63% of
 * the remaining distance per unit, so larger values glide for longer. Vela's stock
 * defaults are deliberately snappy (zoom 70, pan 110, autoscale 80, live bar off).
 * The terminal runs them slower so live candles and scale changes read as motion
 * instead of jumps.
 *
 * `liveBar` is intentionally on: Upstox delivers live updates through provider
 * polling, and the forming candle now eases toward each update instead of snapping.
 * Change these values here; no renderer patch is involved.
 */
export const VELA_FEEL: NonNullable<VelaWorkspaceOptions["animations"]> = {
  zoom: 0,
  pan: 0,
  scroll: 0,
  autoscale: 0,
  liveBar: 260,
  intro: false,
};

/**
 * The workspace shell — not a bare chart: shared topbar/bottombar, one drawing
 * toolbar, one data feed for every cell, layout picker and sync switches.
 *
 * `layout: '1'` opens full width; the topbar picker switches to 2x2/4x2 at runtime.
 * `providers` is the port: the workspace instantiates the factory ONCE onto its
 * shared feed, so every cell draws from the same Upstox provider instance.
 */
export const VELA_WORKSPACE_OPTIONS: VelaWorkspaceOptions = {
  layout: "1",
  symbol: DEFAULT_SYMBOL,
  timeframe: DEFAULT_TIMEFRAME,
  // Initial tape depth. Scroll-back loading (`history-loader.ts`) grows it from here;
  // Vela itself never paginates on pan.
  bars: 1500,
  timezone: "exchange",
  // The watermark label is a localization message, not a dedicated watermark-text
  // option. Override it through the public i18n contract to show the ticker only.
  messages: {
    "widget.watermark.mark": "{symbol}",
  },
  // Persistence is owned by the named chart-workspace collection (see
  // `stores/layout-store.ts` and `VelaWorkspaceView`), which applies the active
  // document after construction. Leaving Vela's own key on would fork the state.
  persist: false,
  // The chart is the page's main content: shortcuts (including the timeframe
  // entry) work from the first keystroke instead of waiting for a click.
  autofocus: true,
  timeframes: [...DEFAULT_TIMEFRAMES],
  live: true,
  nativeBackend: "canvas2d",
  // Chart theming is paused. The app's OKLCH tokens cannot be handed to Vela
  // directly, and Vela persists resolved renderer colors that override later theme
  // changes. Keep one stable chart theme until the integration is revisited.
  theme: { ...DARK_THEME, fontFamily: FONT_FAMILY },
  animations: VELA_FEEL,
  providers: {
    native: () => getNativeProvider(),
    upstox: () => new UpstoxAliasProvider(getNativeProvider()),
  },
  engines: {
    pine: () => new PineEngine(),
  },
  indicators: async () => {
    try {
      return { indicators: await loadVelaIndicators() };
    } catch (err) {
      console.warn("[pine] indicator manifest unavailable", err);
      return { indicators: [] };
    }
  },
};
