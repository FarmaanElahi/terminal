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
export const DEFAULT_TIMEFRAME = "1D";

let nativeProvider: NativeProvider | null = null;
function getNativeProvider(): NativeProvider {
  nativeProvider = nativeProvider ?? new NativeProvider({ name: "native" });
  return nativeProvider;
}

/** The terminal's UI font (styles/globals.css sets `--font-sans` to Inter). */
const FONT_FAMILY = '"Inter", ui-sans-serif, system-ui, sans-serif';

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
  // Restore the full workspace document from localStorage: layout, active cell,
  // symbol/timeframe, chart style, drawings, indicators and sync settings.
  persist: true,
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
