import type { ChartHost, SymbolChangePayload } from "./types.js";

export interface KiteSymbolDetails {
  segment: string;
  tradingSymbol: string;
  token: string;
}

export function parseKiteSymbol(raw: string): KiteSymbolDetails | null {
  if (!raw || typeof raw !== "string") return null;
  const parts = raw.split(":");
  if (parts.length < 3) return null;
  const segment = parts[0]?.trim() ?? "";
  const token = parts[parts.length - 1]?.trim() ?? "";
  const tradingSymbol = parts.slice(1, parts.length - 1).join(":").trim();
  if (!segment || !tradingSymbol || !token) return null;
  return { segment, tradingSymbol, token };
}

/**
 * ChartHost implementation for Zerodha Kite (*.kite.zerodha.com & tv.zerodha.com).
 * Changes the chart symbol via tv.contentWindow.chartUtils.changeSymbol across all tv-chart-iframe instances.
 */
export const zerodhaKiteHost: ChartHost = {
  id: "zerodha-kite",
  name: "Zerodha Kite",
  urlPatterns: ["*://kite.zerodha.com/*", "*://tv.zerodha.com/*"],

  canHandle(payload: SymbolChangePayload): boolean {
    if (!payload.external_kite_symbol) return false;
    return parseKiteSymbol(payload.external_kite_symbol) !== null;
  },

  async changeSymbol(tabId: number, payload: SymbolChangePayload): Promise<void> {
    const details = parseKiteSymbol(payload.external_kite_symbol ?? "");
    if (!details) return;

    await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      args: [details],
      func: (p) => {
        console.log("[terminal:zerodha-kite] Direct MAIN-world symbol switch:", p);

        // 1. Check all tv-chart-iframe elements
        const iframes = document.querySelectorAll<HTMLIFrameElement>(
          "iframe.tv-chart-iframe, iframe[class*='tv-chart-iframe'], iframe[class*='tv-chart']",
        );
        console.log(`[terminal:zerodha-kite] Found ${iframes.length} tv-chart-iframe(s)`);

        let applied = 0;
        for (let i = 0; i < iframes.length; i++) {
          const tv = iframes[i];
          try {
            const cu = (tv?.contentWindow as any)?.chartUtils;
            if (cu && typeof cu.changeSymbol === "function") {
              cu.changeSymbol(p);
              applied++;
              console.log(`[terminal:zerodha-kite] Successfully called chartUtils.changeSymbol on iframe #${i}`);
            } else {
              console.warn(`[terminal:zerodha-kite] chartUtils not found on iframe #${i}`);
            }
          } catch (err) {
            console.warn(`[terminal:zerodha-kite] Error calling chartUtils on iframe #${i}:`, err);
          }
        }

        // 2. Also check if the window itself is the standalone chart
        try {
          const win = window as any;
          if (win?.chartUtils && typeof win.chartUtils.changeSymbol === "function") {
            win.chartUtils.changeSymbol(p);
            applied++;
            console.log("[terminal:zerodha-kite] Successfully called window.chartUtils.changeSymbol on self");
          }
        } catch {}

        return applied;
      },
    });
  },
};
