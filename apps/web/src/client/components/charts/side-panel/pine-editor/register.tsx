/** Register the Pine Editor as a Vela side panel. */
import { createRoot } from "react-dom/client";
import { registerSidePanel } from "@luxalgo/vela";
import type { Vela, WidgetContext } from "@luxalgo/vela";
import { registerIcon, svg16 } from "@luxalgo/vela/ui";
import { PineEditorPanel } from "./PineEditorPanel";

const PANEL_ID = "pine-editor";
const ICON_ID = "pine-editor";
const ICON = svg16(
  '<path d="M5 3.5 2 8l3 4.5M11 3.5 14 8l-3 4.5M9 2.5l-2 11" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>',
);

let registered = false;

export function registerPineEditorPanel(): void {
  if (registered) return;
  registered = true;

  registerIcon(ICON_ID, ICON);
  registerSidePanel({
    id: PANEL_ID,
    title: "Pine Editor",
    icon: ICON_ID,
    order: 90,
    width: 520,
    minWidth: 360,
    maxWidth: 960,
    resizable: true,
    maximizable: true,
    mount(ctx: WidgetContext, body: HTMLElement) {
      const previousPadding = body.style.padding;
      const previousOverflow = body.style.overflow;
      body.style.padding = "0";
      body.style.overflow = "hidden";

      let current: { ctx: WidgetContext; chart: Vela | null } = {
        ctx,
        chart: null,
      };
      const root = createRoot(body);
      const render = () => root.render(<PineEditorPanel {...current} />);
      render();

      return {
        onChart(chart: Vela) {
          current = { ...current, chart };
          render();
        },
        destroy() {
          root.unmount();
          body.style.padding = previousPadding;
          body.style.overflow = previousOverflow;
        },
      };
    },
  });
}
