import {
  AtlasWorkspace,
  BinanceProvider,
  DRAWING_TOOL_GROUPS,
  drawingTool,
  PineEngine,
  PineSourceLibrary,
} from "../src/index.ts";
import type { DrawingAnchor, DrawingType } from "../src/index.ts";

const pineSources = new PineSourceLibrary().set(
  "demo-sma",
  `//@version=6
indicator("Pine SMA", overlay=true)
len = input.int(20, "Length")
fast = plot(ta.sma(close, 8), "Fast", color=color.orange)
slow = plot(ta.sma(close, len), "Slow", color=color.blue)
fill(fast, slow, color.new(color.blue, 85))
`,
);

const pine = new PineEngine({ sourceResolver: pineSources.resolve });

const workspace = new AtlasWorkspace(
  "#workspace",
  {
    symbol: "binance:BTCUSDT",
    timeframe: "1m",
    theme: "dark",
  },
  {
    providers: {
      binance: new BinanceProvider(),
    },
    engines: [pine],
  },
);

workspace.atlas.on("error", ({ error }) => {
  console.error("[atlas]", error);
});

void workspace.ready().then(async () => {
  if (!new URLSearchParams(globalThis.location?.search ?? "").has("pine")) return;
  await workspace.atlas.indicators.addScript(
    "pine",
    { engine: "pine", scriptId: "demo-sma" },
    { len: 20 },
  );
});

// Temporary demo-only drawing rail. The real rail belongs to the workspace/UI
// layer; this exists so the core drawing tools can be exercised in the playground.
type DemoTool = DrawingType | "cursor";
let activeTool: DemoTool = "cursor";
let pendingAnchors: DrawingAnchor[] = [];
let pendingPane = "main";
const buttons = new Map<DemoTool, HTMLButtonElement>();
const rail = buildDrawingRail();
const status = document.createElement("div");
status.className = "atlas-demo-rail__status";
status.textContent = "Cursor";
rail.appendChild(status);
const clearButton = document.createElement("button");
clearButton.type = "button";
clearButton.textContent = "Clear drawings";
clearButton.className = "atlas-demo-rail__clear";
clearButton.addEventListener("click", (event) => {
  event.stopPropagation();
  workspace.atlas.drawings.clear();
  pendingAnchors = [];
  updateStatus();
});
rail.appendChild(clearButton);
document.body.appendChild(rail);

function buildDrawingRail(): HTMLElement {
  const aside = document.createElement("aside");
  aside.className = "atlas-demo-rail";
  const title = document.createElement("div");
  title.className = "atlas-demo-rail__title";
  title.textContent = "Drawing tools";
  aside.appendChild(title);

  const cursor = document.createElement("button");
  cursor.type = "button";
  cursor.textContent = "Cursor";
  cursor.addEventListener("click", (event) => {
    event.stopPropagation();
    selectTool("cursor");
  });
  buttons.set("cursor", cursor);
  aside.appendChild(cursor);

  for (const group of DRAWING_TOOL_GROUPS) {
    const heading = document.createElement("div");
    heading.className = "atlas-demo-rail__group";
    heading.textContent = String(group.label);
    aside.appendChild(heading);
    for (const tool of group.tools) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = String(tool.label);
      button.dataset.tool = tool.type;
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        selectTool(tool.type);
      });
      buttons.set(tool.type, button);
      aside.appendChild(button);
    }
  }
  return aside;
}

function selectTool(tool: DemoTool): void {
  activeTool = tool;
  pendingAnchors = [];
  workspace.atlas.drawings.setTool(tool);
  for (const [type, button] of buttons) {
    button.classList.toggle("is-active", type === tool);
  }
  updateStatus();
}

function updateStatus(): void {
  const label = activeTool === "cursor" ? "Cursor" : String(drawingTool(activeTool).label);
  status.textContent = pendingAnchors.length
    ? `${label} · ${pendingAnchors.length} anchor${pendingAnchors.length === 1 ? "" : "s"}`
    : label;
}

function pointInChart(event: PointerEvent): { x: number; y: number } | null {
  const host = document.querySelector("#workspace");
  if (!host) return null;
  const rect = host.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

function commitIfReady(): void {
  if (activeTool === "cursor") return;
  const definition = drawingTool(activeTool);
  if (pendingAnchors.length < definition.anchors) return;
  let text: string | undefined;
  if (definition.requiresText) {
    const value = globalThis.prompt?.(`${String(definition.label)} text`, "");
    if (value === null) {
      pendingAnchors = [];
      updateStatus();
      return;
    }
    text = value;
  }
  const drawing = workspace.atlas.drawings.add(activeTool, {
    anchors: pendingAnchors,
    paneId: pendingPane,
    ...(text ? { text } : {}),
  });
  workspace.atlas.drawings.select(drawing.id);
  pendingAnchors = [];
  updateStatus();
}

const host = document.querySelector("#workspace");
host?.addEventListener(
  "pointerdown",
  (event) => {
    if (!(event instanceof PointerEvent)) return;
    if (activeTool === "cursor") return;
    if ((event.target as Element | null)?.closest(".atlas-demo-rail")) return;
    const point = pointInChart(event);
    if (!point) return;
    const projected = workspace.atlas.renderer.drawingAnchorAt(point);
    if (!projected) return;
    event.preventDefault();
    event.stopPropagation();
    pendingPane = projected.paneId;
    pendingAnchors.push(projected.anchor);
    commitIfReady();
    updateStatus();
  },
  { capture: true },
);

globalThis.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  pendingAnchors = [];
  if (activeTool !== "cursor") selectTool("cursor");
  else updateStatus();
});

// Debug handle for the console while the workspace is being built.
(globalThis as { atlasWorkspace?: AtlasWorkspace }).atlasWorkspace = workspace;
const atlasPine = {
  engine: pine,
  sources: pineSources,
  async add(
    source: string,
    id = `console-pine-${Date.now()}`,
    inputs?: Record<string, number | string | boolean>,
  ) {
    const revision = String(Date.now());
    pineSources.set(id, source, { revision });
    return workspace.atlas.indicators.addScript(
      "pine",
      { engine: "pine", scriptId: id, revision },
      inputs,
    );
  },
  remove(id: string) {
    const handle = workspace.atlas.indicators.list().find((item) => item.id === id);
    handle?.remove();
    return handle !== undefined;
  },
};
(globalThis as { atlasPine?: typeof atlasPine }).atlasPine = atlasPine;

if (import.meta.hot) {
  import.meta.hot.dispose(() => workspace.destroy());
}
