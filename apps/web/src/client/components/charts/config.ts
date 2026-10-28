/**
 * Chart defaults for the `/charts` workspace.
 *
 * This is the single tuning surface: the component below only mounts and destroys.
 */

import { PineEngine } from "@luxalgo/vela-pinets";
import type { VelaWorkspaceOptions } from "@luxalgo/vela/workspace";
import { DARK_THEME, LIGHT_THEME, type VelaTheme } from "@luxalgo/vela";
import { UpstoxProvider } from "./providers/upstox/provider";
import { NativeProvider } from "./providers/native/provider";
import { UpstoxAliasProvider } from "./providers/native/alias-provider";
import { loadVelaIndicators } from "./side-panel/pine-editor/api";

/** The local provider resolves this through the cached Upstox instrument master. */
export const DEFAULT_SYMBOL = "NSE:RELIANCE";
export const DEFAULT_TIMEFRAME = "1D";

/** Set to `1` in devtools to also register the direct/legacy `upstox:` provider. */
const LEGACY_UPSTOX_STORAGE_KEY = "terminal:chart:legacy-upstox";

function legacyUpstoxEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(LEGACY_UPSTOX_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

let nativeProvider: NativeProvider | null = null;
function getNativeProvider(): NativeProvider {
  nativeProvider = nativeProvider ?? new NativeProvider({ name: "native" });
  return nativeProvider;
}

/** The terminal's UI font (styles/globals.css sets `--font-sans` to Inter). */
const FONT_FAMILY = '"Inter", ui-sans-serif, system-ui, sans-serif';

/** App theme tokens mapped onto Vela's seven theme fields. */
export interface ChartThemeTokens {
  background: string;
  foreground: string;
  muted: string;
  border: string;
  fontFamily: string;
}

function channelHex(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
}

function oklchToHex(lightness: number, chroma: number, hue: number): string {
  const h = (hue * Math.PI) / 180;
  const a = chroma * Math.cos(h);
  const b = chroma * Math.sin(h);
  const lPrime = lightness + 0.3963377774 * a + 0.2158037573 * b;
  const mPrime = lightness - 0.1055613458 * a - 0.0638541728 * b;
  const sPrime = lightness - 0.0894841775 * a - 1.291485548 * b;
  const l = lPrime ** 3;
  const m = mPrime ** 3;
  const s = sPrime ** 3;
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  const gamma = (value: number) => (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055);
  return `#${linear.map((value) => channelHex(gamma(value) * 255)).join("")}`;
}

/** Vela's parser accepts hex/rgb only; app tokens are oklch. */
export function cssColorToHex(input: string): string | null {
  const color = input.trim();
  if (!color) return null;

  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(color);
  if (hex?.[1]) {
    const value = hex[1].length === 3 ? hex[1].split("").map((part) => part + part).join("") : hex[1].slice(0, 6);
    return `#${value.toLowerCase()}`;
  }

  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(color);
  if (rgb?.[1] && rgb[2] && rgb[3]) {
    return `#${channelHex(Number(rgb[1]))}${channelHex(Number(rgb[2]))}${channelHex(Number(rgb[3]))}`;
  }

  const oklch = /^oklch\(\s*([\d.]+)%?\s+([\d.]+)\s+([\d.]+)(?:deg)?(?:\s*\/\s*[\d.]+)?\s*\)$/i.exec(color);
  if (oklch?.[1] && oklch[2] && oklch[3]) {
    const lightness = oklch[1].endsWith("%") ? Number(oklch[1].slice(0, -1)) / 100 : Number(oklch[1]);
    return oklchToHex(lightness, Number(oklch[2]), Number(oklch[3]));
  }

  return null;
}

function readToken(mode: "dark" | "light", token: string): string {
  if (typeof document === "undefined" || !document.body) return "";
  const probe = document.createElement("div");
  probe.className = mode === "light" ? "light" : "dark";
  probe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none";
  document.body.appendChild(probe);
  const value = getComputedStyle(probe).getPropertyValue(token).trim();
  probe.remove();
  return value;
}

export function buildVelaTheme(mode: "dark" | "light", tokens: ChartThemeTokens): VelaTheme {
  const fallback = mode === "light" ? LIGHT_THEME : DARK_THEME;
  return {
    background: cssColorToHex(tokens.background) ?? fallback.background,
    textColor: cssColorToHex(tokens.foreground) ?? fallback.textColor,
    gridColor: cssColorToHex(tokens.muted) ?? fallback.gridColor,
    borderColor: cssColorToHex(tokens.border) ?? fallback.borderColor,
    upColor: "#089981",
    downColor: "#f23645",
    fontFamily: tokens.fontFamily || FONT_FAMILY,
  };
}

/** Vela does not persist its theme; the app's layout store is the source. */
export function velaTheme(mode: "dark" | "light"): VelaTheme {
  return buildVelaTheme(mode, {
    background: readToken(mode, "--background"),
    foreground: readToken(mode, "--foreground"),
    muted: readToken(mode, "--muted"),
    border: readToken(mode, "--border"),
    fontFamily: readToken(mode, "--font-sans"),
  });
}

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
  theme: { ...DARK_THEME, fontFamily: FONT_FAMILY },
  animations: VELA_FEEL,
  providers: {
    // Native is the default chart path: local V3 engine + app symbol catalog.
    // The `upstox:` alias keeps old persisted symbols working without a second
    // symbol index. Set terminal:chart:legacy-upstox=1 to replace the alias with
    // the real direct provider for comparison.
    native: () => getNativeProvider(),
    upstox: () => legacyUpstoxEnabled()
      ? new UpstoxProvider()
      : new UpstoxAliasProvider(getNativeProvider()),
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
