/** Register the Screener/Watchlist dashboard widget as a Vela side panel. */
import { createRoot } from "react-dom/client";
import { registerSidePanel } from "@luxalgo/vela";
import type { WidgetContext } from "@luxalgo/vela";
import { registerIcon, svg16 } from "@luxalgo/vela/ui";
import { ScreenerPanel } from "./ScreenerPanel";

const PANEL_ID = "screener";
const ICON_ID = "screener-panel";
const ICON = svg16(
  '<path d="M2.5 3.5h11v9h-11zM2.5 6.5h11M6.5 3.5v9" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>',
);

let registered = false;

export function registerScreenerPanel(): void {
  if (registered) return;
  registered = true;

  registerIcon(ICON_ID, ICON);
  registerSidePanel({
    id: PANEL_ID,
    title: "Screener",
    icon: ICON_ID,
    order: 80,
    width: 480,
    minWidth: 320,
    maxWidth: 960,
    resizable: true,
    maximizable: true,
    mount(_ctx: WidgetContext, body: HTMLElement) {
      const previousPadding = body.style.padding;
      const previousOverflow = body.style.overflow;
      body.style.padding = "0";
      body.style.overflow = "hidden";

      const root = createRoot(body);
      root.render(
        <ScreenerPanel onSymbolSelect={(symbol) => _ctx.setSymbol(symbol)} />,
      );

      return {
        destroy() {
          root.unmount();
          body.style.padding = previousPadding;
          body.style.overflow = previousOverflow;
        },
      };
    },
  });
}
