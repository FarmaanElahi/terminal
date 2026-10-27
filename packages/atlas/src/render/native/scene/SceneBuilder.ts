import type { ChartState } from "../../../core/ports/IChartRenderer.js";
import type { Bar, VisibleRange } from "../../../core/types.js";

const DEFAULT_VISIBLE_BARS = 120;

/** Renderer-owned scene. The engine never sees this type. */
export interface RenderScene {
  bars: readonly Bar[];
  visibleRange: VisibleRange | null;
  revision: number;
}

/**
 * Renderer-owned state -> scene projection. It holds references; it does not
 * copy bars. Panes, series, studies, drawings, and overlays are added here as
 * their capabilities land.
 */
export class SceneBuilder {
  build(state: ChartState): RenderScene {
    return {
      bars: state.bars,
      visibleRange: state.visibleRange ?? defaultVisibleRange(state.bars),
      revision: state.revision,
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
