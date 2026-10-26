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

export type StudyPlaceableElement =
  | SeriesOutput
  | MarkerOutput
  | OverlayOutput
  | DrawingOutput
  | BarColorOutput
  | TradeOutput
  | ProfileOutput;

export interface StudyHostPlacement {
  /** Host-owned pane binding for the study instance. */
  paneId: string;
  /** Host-owned scale binding for the study pane. */
  scaleId: string | null;
  /** Price pane used by `pane: "price"` elements. Host-owned. */
  pricePaneId: string;
  /** Price scale used by `pane: "price"` elements. Host-owned. */
  priceScaleId: string | null;
}

export interface StudyElementPlacement {
  elementId: string;
  family: string;
  paneIntent: "study" | "price";
  paneId: string;
  scaleId: string | null;
  element: StudyPlaceableElement;
}

export interface StudyPlacement {
  instanceId: string;
  paneId: string;
  scaleId: string | null;
  pricePaneId: string;
  priceScaleId: string | null;
  paneAxis: StudyOutput["meta"]["paneAxis"];
  elements: ReadonlyMap<string, StudyElementPlacement>;
}

export function resolveStudyPlacement(
  output: StudyOutput,
  host: StudyHostPlacement,
): StudyPlacement {
  const pricePaneId = host.pricePaneId;
  const priceScaleId = host.priceScaleId;
  const elements = new Map<string, StudyElementPlacement>();

  const add = (element: StudyPlaceableElement, family: string, paneIntent: "study" | "price"): void => {
    const resolvedPane = paneIntent === "price" ? pricePaneId : host.paneId;
    const resolvedScale = paneIntent === "price" ? priceScaleId : host.scaleId;
    elements.set(element.id, {
      elementId: element.id,
      family,
      paneIntent,
      paneId: resolvedPane,
      scaleId: resolvedScale,
      element,
    });
  };

  for (const series of output.series) {
    add(series, series.family, series.pane);
  }
  for (const marker of output.markers) {
    add(marker, "marker", marker.pane);
  }
  for (const overlay of output.overlays) {
    add(overlay, overlay.family, overlay.pane);
  }
  for (const drawing of output.drawings) {
    add(drawing, drawing.family, drawing.pane);
  }
  for (const barColor of output.barColors) {
    add(barColor, "barColor", "price");
  }
  for (const trade of output.trades) {
    add(trade, "trade", "price");
  }
  for (const profile of output.profiles) {
    add(profile, "profile", profile.pane);
  }

  return {
    instanceId: output.instanceId,
    paneId: host.paneId,
    scaleId: host.scaleId,
    pricePaneId,
    priceScaleId,
    paneAxis: output.meta.paneAxis,
    elements,
  };
}

export function elementPlacement(
  placement: StudyPlacement,
  elementId: string,
): StudyElementPlacement | null {
  return placement.elements.get(elementId) ?? null;
}
