import { AtlasWorkspace } from "../src/index.ts";
import type { Bar } from "../src/index.ts";

function makeBars(count: number): Bar[] {
  const bars: Bar[] = [];
  let close = 100;
  for (let index = 0; index < count; index += 1) {
    const open = close;
    close = open + Math.sin(index / 7) * 2 + Math.cos(index / 3) * 0.7;
    const high = Math.max(open, close) + 0.8;
    const low = Math.min(open, close) - 0.8;
    bars.push({
      t: Date.UTC(2024, 0, 1) + index * 60_000,
      o: open,
      h: high,
      l: low,
      c: close,
      v: 100 + index,
    });
  }
  return bars;
}

const workspace = new AtlasWorkspace("#workspace", {
  data: makeBars(240),
  theme: "dark",
});

void workspace.ready();

// Debug handle for the console while the workspace is being built.
(globalThis as { atlasWorkspace?: AtlasWorkspace }).atlasWorkspace = workspace;

if (import.meta.hot) {
  import.meta.hot.dispose(() => workspace.destroy());
}
