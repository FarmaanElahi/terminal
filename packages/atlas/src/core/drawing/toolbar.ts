import type { DrawingCategory, DrawingToolGroup } from "./types.js";
import { DRAWING_TOOLS } from "./registry.js";

/** Inert toolbar schema. The renderer owns icons, layout and interaction. */
export interface DrawingToolbarDefinition {
  groups: readonly DrawingToolGroup[];
}

function groups(): DrawingToolGroup[] {
  return (
    [
      ["lines", "Lines"],
      ["channels", "Channels"],
      ["brushes", "Brushes"],
      ["arrows", "Arrows"],
      ["shapes", "Shapes"],
      ["annotations", "Text and Notes"],
      ["measurements", "Measurements"],
      ["forecasts", "Forecasts"],
    ] as const
  ).map(([category, label]) => ({
    category,
    label,
    tools: DRAWING_TOOLS.filter((tool) => tool.category === category),
  }));
}

export function buildDrawingToolbar(): DrawingToolbarDefinition {
  return { groups: groups() };
}

export const DRAWING_TOOL_GROUPS: readonly DrawingToolGroup[] = groups();

export type { DrawingCategory };
