import type { RenderScene } from "../ports/IChartRenderer.js";
import { computeChartLayout } from "../layout/chart-layout.js";
import type { Bar, RendererSize, VisibleRange } from "../types.js";

const DEFAULT_VISIBLE_BARS = 120;

/** The engine state the scene is derived from in this slice. */
export interface SceneState {
  bars: readonly Bar[];
  visibleRange: VisibleRange | null;
  size: RendererSize;
  revision: number;
}

/**
 * Pure state -> scene projection. It holds references; it does not copy bars
 * or build per-frame objects. Panes, series, studies, drawings, and overlays
 * are added here as their capabilities land.
 */
export class SceneBuilder {
  build(state: SceneState): RenderScene {
    const layout = computeChartLayout(state.size.width, state.size.height);
    return {
      bars: state.bars,
      visibleRange: state.visibleRange ?? defaultVisibleRange(state.bars),
      revision: state.revision,
      layout,
      panes: layout.panes,
    };
  }
}

function defaultVisibleRange(bars: readonly Bar[]): VisibleRange | null {
  if (bars.length === 0) return null;
  return {
    from: Math.max(0, bars.length - DEFAULT_VISIBLE_BARS),
    to: bars.length - 1,
  };
}
