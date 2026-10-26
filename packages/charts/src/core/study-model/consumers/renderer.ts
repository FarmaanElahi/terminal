import type {
  BarColorOutput,
  DrawingOutput,
  MarkerOutput,
  OverlayOutput,
  ProfileOutput,
  SeriesOutput,
  StudyOutput,
  TradeOutput,
} from "../types.js";
import { resolveStudyPlacement, type StudyHostPlacement } from "./placement.js";

export type StudyRenderFamily =
  | "background"
  | "fill"
  | "band"
  | "value"
  | "candle"
  | "marker"
  | "priceLine"
  | "drawing"
  | "barColor"
  | "trade"
  | "table"
  | "profile";

export type StudyRenderElement =
  | SeriesOutput
  | MarkerOutput
  | OverlayOutput
  | DrawingOutput
  | BarColorOutput
  | TradeOutput
  | ProfileOutput;

export interface StudyRenderLayer {
  id: string;
  family: StudyRenderFamily;
  renderKey: string;
  paneIntent: "study" | "price";
  paneId: string;
  scaleId: string | null;
  visible: boolean;
  /** Per-family intent. Paint in scene.layers/order order, not by raw zOrder. */
  zOrder: number;
  /** Final paint order within the scene. */
  order: number;
  element: StudyRenderElement;
}

export interface StudySceneMeta {
  instanceId: string;
  paneId: string;
  scaleId: string | null;
  pricePaneId: string;
  priceScaleId: string | null;
  paneAxis: StudyOutput["meta"]["paneAxis"];
  barSpace: StudyOutput["barSpace"];
}

export interface StudyRenderScene extends StudySceneMeta {
  /** Already ordered for paint; `order` mirrors the index. */
  layers: readonly StudyRenderLayer[];
}

export type StudyRenderOperation =
  | { kind: "mount"; layer: StudyRenderLayer }
  | { kind: "update"; layer: StudyRenderLayer; patch: "values" | "replace" }
  | { kind: "unmount"; layerId: string; family: StudyRenderFamily }
  | { kind: "replaceSet"; family: StudyRenderFamily; layers: readonly StudyRenderLayer[] }
  | { kind: "setPaneAxis"; paneAxis: StudyOutput["meta"]["paneAxis"] }
  | { kind: "setSceneMeta"; meta: StudySceneMeta };

const STRUCTURAL_FAMILIES: ReadonlySet<StudyRenderFamily> = new Set([
  "drawing",
  "barColor",
  "trade",
  "table",
  "profile",
]);

const CATEGORY_ORDER: ReadonlyArray<StudyRenderFamily> = [
  "background",
  "fill",
  "band",
  "value",
  "candle",
  "marker",
  "priceLine",
  "drawing",
  "barColor",
  "trade",
  "table",
  "profile",
];

export function buildStudyRenderScene(
  output: StudyOutput,
  hostPlacement: StudyHostPlacement,
): StudyRenderScene {
  const placement = resolveStudyPlacement(output, hostPlacement);
  const buckets = new Map<StudyRenderFamily, StudyRenderLayer[]>();
  let order = 0;

  const add = (
    family: StudyRenderFamily,
    element: StudyRenderElement,
    visible: boolean,
    renderKey: string,
  ): void => {
    const resolved = placement.elements.get(element.id);
    if (resolved === undefined) {
      return;
    }
    const elementZOrder =
      "zOrder" in element && typeof element.zOrder === "number" ? element.zOrder : 0;
    const layer: StudyRenderLayer = {
      id: element.id,
      family,
      renderKey,
      paneIntent: resolved.paneIntent,
      paneId: resolved.paneId,
      scaleId: resolved.scaleId,
      visible,
      zOrder: elementZOrder,
      order,
      element,
    };
    order += 1;
    const bucket = buckets.get(family);
    if (bucket === undefined) {
      buckets.set(family, [layer]);
    } else {
      bucket.push(layer);
    }
  };

  for (const overlay of output.overlays) {
    if (overlay.family === "background") {
      add("background", overlay, true, "background");
    }
  }
  for (const overlay of output.overlays) {
    if (overlay.family === "fill") {
      add("fill", overlay, true, "fill");
    } else if (overlay.family === "band") {
      add("band", overlay, true, "band");
    }
  }
  for (const series of output.series) {
    add(
      series.family === "value" ? "value" : "candle",
      series,
      series.display?.pane !== false,
      `${series.family}:${series.render}`,
    );
  }
  for (const marker of output.markers) {
    add("marker", marker, marker.display?.pane !== false, "marker");
  }
  for (const overlay of output.overlays) {
    if (overlay.family === "priceLine") {
      add("priceLine", overlay, true, "priceLine");
    }
  }
  for (const drawing of output.drawings) {
    add(drawing.family === "table" ? "table" : "drawing", drawing, true, `drawing:${drawing.family}`);
  }
  for (const barColor of output.barColors) {
    add("barColor", barColor, true, "barColor");
  }
  for (const trade of output.trades) {
    add("trade", trade, true, "trade");
  }
  for (const profile of output.profiles) {
    add("profile", profile, profile.visible !== false, "profile");
  }

  const seriesLayers = [
    ...(buckets.get("value") ?? []),
    ...(buckets.get("candle") ?? []),
  ].sort((left, right) => {
    if (left.zOrder !== right.zOrder) return left.zOrder - right.zOrder;
    return left.order - right.order;
  });

  const layers: StudyRenderLayer[] = [];
  let seriesInserted = false;
  for (const family of CATEGORY_ORDER) {
    if (family === "value" || family === "candle") {
      continue;
    }
    if (!seriesInserted && CATEGORY_ORDER.indexOf(family) > CATEGORY_ORDER.indexOf("value")) {
      layers.push(...seriesLayers);
      seriesInserted = true;
    }
    const bucket = buckets.get(family) ?? [];
    bucket.sort((left, right) => {
      if (left.zOrder !== right.zOrder) return left.zOrder - right.zOrder;
      return left.order - right.order;
    });
    layers.push(...bucket);
  }
  if (!seriesInserted) {
    layers.push(...seriesLayers);
  }

  return {
    instanceId: output.instanceId,
    paneId: placement.paneId,
    scaleId: placement.scaleId,
    pricePaneId: placement.pricePaneId,
    priceScaleId: placement.priceScaleId,
    paneAxis: placement.paneAxis,
    barSpace: output.barSpace,
    layers: layers.map((layer, index) => ({ ...layer, order: index })),
  };
}

export interface StudyRenderTarget {
  mount(layer: StudyRenderLayer): void;
  update(layer: StudyRenderLayer, patch: "values" | "replace"): void;
  unmount(layerId: string, family: StudyRenderFamily): void;
  replaceSet(family: StudyRenderFamily, layers: readonly StudyRenderLayer[]): void;
  setPaneAxis?(paneAxis: StudyOutput["meta"]["paneAxis"]): void;
  setSceneMeta?(meta: StudySceneMeta): void;
}

export function applyStudyRenderOperations(
  target: StudyRenderTarget,
  operations: readonly StudyRenderOperation[],
): void {
  for (const operation of operations) {
    switch (operation.kind) {
      case "mount":
        target.mount(operation.layer);
        break;
      case "update":
        target.update(operation.layer, operation.patch);
        break;
      case "unmount":
        target.unmount(operation.layerId, operation.family);
        break;
      case "replaceSet":
        target.replaceSet(operation.family, operation.layers);
        break;
      case "setPaneAxis":
        target.setPaneAxis?.(operation.paneAxis);
        break;
      case "setSceneMeta":
        target.setSceneMeta?.(operation.meta);
        break;
    }
  }
}

export function diffStudyRenderScene(
  previous: StudyRenderScene | null,
  next: StudyRenderScene,
): StudyRenderOperation[] {
  if (previous === null) {
    const operations: StudyRenderOperation[] = [
      { kind: "setSceneMeta", meta: sceneMeta(next) },
    ];
    for (const family of CATEGORY_ORDER) {
      if (!STRUCTURAL_FAMILIES.has(family)) {
        continue;
      }
      const layers = next.layers.filter((layer) => layer.family === family);
      if (layers.length > 0) {
        operations.push({ kind: "replaceSet", family, layers });
      }
    }
    for (const layer of next.layers) {
      if (!STRUCTURAL_FAMILIES.has(layer.family)) {
        operations.push({ kind: "mount", layer });
      }
    }
    if (next.paneAxis !== undefined) {
      operations.push({ kind: "setPaneAxis", paneAxis: next.paneAxis });
    }
    return operations;
  }

  if (previous.instanceId !== next.instanceId) {
    const operations: StudyRenderOperation[] = [
      { kind: "setSceneMeta", meta: sceneMeta(next) },
    ];
    const previousStructural = new Set(
      previous.layers.filter((layer) => STRUCTURAL_FAMILIES.has(layer.family)).map((layer) => layer.family),
    );
    const nextStructural = new Set(
      next.layers.filter((layer) => STRUCTURAL_FAMILIES.has(layer.family)).map((layer) => layer.family),
    );
    for (const family of CATEGORY_ORDER) {
      if (!STRUCTURAL_FAMILIES.has(family)) {
        continue;
      }
      if (previousStructural.has(family) || nextStructural.has(family)) {
        operations.push({
          kind: "replaceSet",
          family,
          layers: next.layers.filter((layer) => layer.family === family),
        });
      }
    }
    for (const layer of previous.layers) {
      if (!STRUCTURAL_FAMILIES.has(layer.family)) {
        operations.push({ kind: "unmount", layerId: layer.id, family: layer.family });
      }
    }
    for (const layer of next.layers) {
      if (!STRUCTURAL_FAMILIES.has(layer.family)) {
        operations.push({ kind: "mount", layer });
      }
    }
    if (JSON.stringify(previous.paneAxis) !== JSON.stringify(next.paneAxis)) {
      operations.push({ kind: "setPaneAxis", paneAxis: next.paneAxis });
    }
    return operations;
  }

  const operations: StudyRenderOperation[] = [];
  if (
    previous.paneId !== next.paneId ||
    previous.scaleId !== next.scaleId ||
    JSON.stringify(previous.barSpace) !== JSON.stringify(next.barSpace)
  ) {
    operations.push({ kind: "setSceneMeta", meta: sceneMeta(next) });
  }
  if (JSON.stringify(previous.paneAxis) !== JSON.stringify(next.paneAxis)) {
    operations.push({ kind: "setPaneAxis", paneAxis: next.paneAxis });
  }
  const previousById = new Map(previous.layers.map((layer) => [layer.id, layer]));
  const nextById = new Map(next.layers.map((layer) => [layer.id, layer]));

  const structuralFamilies = new Set<StudyRenderFamily>();
  for (const layer of [...previous.layers, ...next.layers]) {
    if (STRUCTURAL_FAMILIES.has(layer.family)) {
      structuralFamilies.add(layer.family);
    }
  }

  for (const family of CATEGORY_ORDER) {
    if (!structuralFamilies.has(family)) {
      continue;
    }
    const before = previous.layers.filter((layer) => layer.family === family);
    const after = next.layers.filter((layer) => layer.family === family);
    if (sceneSetSignature(before) !== sceneSetSignature(after)) {
      operations.push({ kind: "replaceSet", family, layers: after });
    }
  }

  for (const layer of next.layers) {
    if (STRUCTURAL_FAMILIES.has(layer.family)) {
      continue;
    }
    const prior = previousById.get(layer.id);
    if (prior === undefined) {
      operations.push({ kind: "mount", layer });
      continue;
    }

    if (
      prior.family !== layer.family ||
      prior.renderKey !== layer.renderKey ||
      prior.paneIntent !== layer.paneIntent ||
      prior.paneId !== layer.paneId ||
      prior.scaleId !== layer.scaleId
    ) {
      operations.push({ kind: "unmount", layerId: prior.id, family: prior.family });
      operations.push({ kind: "mount", layer });
      continue;
    }

    if (layerSignature(prior) === layerSignature(layer)) {
      continue;
    }

    operations.push({
      kind: "update",
      layer,
      patch: pointsOnlyChange(prior, layer) ? "values" : "replace",
    });
  }

  for (const layer of previous.layers) {
    if (STRUCTURAL_FAMILIES.has(layer.family)) {
      continue;
    }
    if (!nextById.has(layer.id)) {
      operations.push({ kind: "unmount", layerId: layer.id, family: layer.family });
    }
  }

  return operations;
}

function sceneMeta(scene: StudyRenderScene): StudySceneMeta {
  return {
    instanceId: scene.instanceId,
    paneId: scene.paneId,
    scaleId: scene.scaleId,
    pricePaneId: scene.pricePaneId,
    priceScaleId: scene.priceScaleId,
    paneAxis: scene.paneAxis,
    barSpace: scene.barSpace,
  };
}

function pointsOnlyChange(
  previous: StudyRenderLayer,
  next: StudyRenderLayer,
): boolean {
  if (next.family !== "value" && next.family !== "candle" && next.family !== "marker") {
    return false;
  }
  const strip = (layer: StudyRenderLayer): unknown => {
    const element = layer.element as StudyRenderElement & { points?: unknown };
    const { points: _points, ...withoutPoints } = element;
    void _points;
    return {
      family: layer.family,
      renderKey: layer.renderKey,
      paneIntent: layer.paneIntent,
      paneId: layer.paneId,
      scaleId: layer.scaleId,
      visible: layer.visible,
      zOrder: layer.zOrder,
      order: layer.order,
      element: withoutPoints,
    };
  };
  return JSON.stringify(strip(previous)) === JSON.stringify(strip(next));
}

function sceneSetSignature(layers: readonly StudyRenderLayer[]): string {
  return JSON.stringify(layers.map((layer) => ({
    paneIntent: layer.paneIntent,
    paneId: layer.paneId,
    scaleId: layer.scaleId,
    visible: layer.visible,
    zOrder: layer.zOrder,
    order: layer.order,
    element: layer.element,
  })));
}

function layerSignature(layer: StudyRenderLayer): string {
  return JSON.stringify({
    family: layer.family,
    renderKey: layer.renderKey,
    paneIntent: layer.paneIntent,
    paneId: layer.paneId,
    scaleId: layer.scaleId,
    visible: layer.visible,
    zOrder: layer.zOrder,
    order: layer.order,
    element: layer.element,
  });
}
