import { NativeRenderer } from "@luxalgo/vela";

/**
 * ─── Vela Chart Engine Patches ────────────────────────────────────
 * PATCH 2: Decouple Horizontal Price Line Color from Candle Polarity
 *
 * Problem:
 * In Vela, the dashed horizontal price line color is evaluated via `priceElementColor()`,
 * which returns `last.close >= last.open ? theme.upColor : theme.downColor`.
 * When candles are white/red, the price line spanning the chart flashes white/red on every tick.
 *
 * Solution:
 * Intercept `drawPriceLineAndCountdown` on ChromeRenderer's prototype to paint the
 * horizontal price line in a solid black tone (#000000).
 * ──────────────────────────────────────────────────────────────────
 */
let isPatched = false;

export function initVelaPriceLinePatch(priceLineColor = "#000000"): void {
  if (isPatched || typeof window === "undefined") return;

  try {
    // Construct dummy instance once to acquire a reference to the unexported ChromeRenderer prototype
    const dummy = new NativeRenderer({ animIntro: { style: "settle", duration: 0 } } as any);
    const chrome = (dummy as any).chrome;
    if (!chrome) return;

    const chromeProto = Object.getPrototypeOf(chrome);
    if (!chromeProto || typeof chromeProto.drawPriceLineAndCountdown !== "function") return;

    const originalDraw = chromeProto.drawPriceLineAndCountdown;

    chromeProto.drawPriceLineAndCountdown = function (
      ctx: CanvasRenderingContext2D,
      scene: any,
      coords: any,
      theme: any,
      dataW: number,
      pricePane: any
    ) {
      const origPriceElementColor = this.priceElementColor;
      this.priceElementColor = function () {
        return priceLineColor;
      };

      try {
        originalDraw.call(this, ctx, scene, coords, theme, dataW, pricePane);
      } finally {
        this.priceElementColor = origPriceElementColor;
      }
    };

    isPatched = true;
  } catch (err) {
    console.warn("[Vela] Could not initialize price line patch:", err);
  }
}
