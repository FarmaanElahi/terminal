import React, { createElement } from "react";
import { createRoot } from "react-dom/client";
import {
  registerIcon,
  registerSidePanel,
  type SidePanelHandle,
  type SidePanelHeader,
  type WidgetContext,
} from "@luxalgo/vela/plugin";
import { PineStudioPanel } from "./PineStudioPanel.js";

let registered = false;

export function initPineStudioSidePanel(): void {
  if (registered) {
    return;
  }
  registered = true;

  registerIcon(
    "pine-code",
    '<svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M5.5 4 2 8l3.5 4"/><path d="M10.5 4 14 8l-3.5 4"/>' +
      "</svg>"
  );

  registerSidePanel({
    id: "pine-studio",
    title: "Pine Studio",
    icon: "pine-code",
    order: 30,
    width: 480,
    minWidth: 340,
    maxWidth: 960,
    resizable: true,
    maximizable: true,
    overlay: true,
    mount(ctx: WidgetContext, body: HTMLElement, header: SidePanelHeader): SidePanelHandle {
      const root = createRoot(body);
      root.render(React.createElement(PineStudioPanel, { ctx, header }));
      return {
        destroy(): void {
          root.unmount();
        },
      };
    },
  });
}
