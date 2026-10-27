import type { RenderScene } from "../ports/IChartRenderer.js";
import type { Bar, VisibleRange } from "../types.js";

const DEFAULT_VISIBLE_BARS = 120;

/** The engine state the scene is derived from in this slice. */
export interface SceneState {
  bars: readonly Bar[];
  visibleRange: VisibleRange | null;
  revision: number;
}

/**
 * Pure state -> content projection. Pixel layout is renderer-owned and is not
 * part of this builder. It holds references; it does not copy bars.
 */
export class SceneBuilder {
  build(state: SceneState): RenderScene {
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
