import type { RenderScene } from "../ports/IChartRenderer.js";
import type { Bar, VisibleRange } from "../types.js";

/** The engine state the scene is derived from in this slice. */
export interface SceneState {
  bars: readonly Bar[];
  visibleRange: VisibleRange | null;
  revision: number;
}

/**
 * Pure state -> scene projection. It holds references; it does not copy bars
 * or build per-frame objects. Panes, series, studies, drawings, and overlays
 * are added here as their capabilities land.
 */
export class SceneBuilder {
  build(state: SceneState): RenderScene {
    return {
      bars: state.bars,
      visibleRange: state.visibleRange,
      revision: state.revision,
    };
  }
}
