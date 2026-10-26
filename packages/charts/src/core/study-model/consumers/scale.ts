import type { ScaleDomain, ScaleSource } from "../../scale-source.js";
import type { ScaleRange } from "../../scale-model.js";
import type { VisibleRange } from "../../types.js";
import type {
  CandleSeriesOutput,
  MarkerOutput,
  PriceLineOutput,
  ProfileOutput,
  StudyOutput,
  ValueSeriesOutput,
  BandOutput,
} from "../types.js";
import { resolveStudyPlacement, type StudyHostPlacement, type StudyPlacement } from "./placement.js";
import { timeInVisible, type StudyTimeline } from "./timeline.js";

const VALUE_BASELINE_RENDERS: ReadonlySet<string> = new Set([
  "histogram",
  "columns",
  "area",
  "areaBreaks",
]);

export interface StudyScaleSourceOptions {
  timeline: StudyTimeline;
  placement: StudyHostPlacement;
  /** Host-resolved domain for study-pane sources. */
  domain: ScaleDomain;
  /** Host-resolved domain for price-pane elements. */
  priceDomain: ScaleDomain;
}

export interface StudyScaleSource extends ScaleSource {
  elementId: string;
  family: string;
  paneId: string;
  scaleId: string | null;
}

export function createStudyScaleSources(
  output: StudyOutput,
  options: StudyScaleSourceOptions,
): StudyScaleSource[] {
  const placement = resolveStudyPlacement(output, options.placement);
  const studyDomain = options.domain;
  const priceDomain = options.priceDomain;
  const sources: StudyScaleSource[] = [];

  for (const series of output.series) {
    if (series.family === "value") {
      const source = valueSeriesSource(output, series, options.timeline, placement, studyDomain, priceDomain);
      if (source !== null) sources.push(source);
    } else {
      const source = candleSeriesSource(output, series, options.timeline, placement, studyDomain, priceDomain);
      if (source !== null) sources.push(source);
    }
  }

  for (const marker of output.markers) {
    const source = markerSource(output, marker, options.timeline, placement, studyDomain, priceDomain);
    if (source !== null) sources.push(source);
  }

  for (const overlay of output.overlays) {
    if (overlay.family === "priceLine") {
      const source = priceLineSource(output, overlay, placement, studyDomain, priceDomain);
      if (source !== null) sources.push(source);
    } else if (overlay.family === "band") {
      const source = bandSource(output, overlay, placement, studyDomain, priceDomain);
      if (source !== null) sources.push(source);
    }
  }

  for (const profile of output.profiles) {
    const source = profileSource(output, profile, placement, studyDomain, priceDomain);
    if (source !== null) sources.push(source);
  }

  return sources;
}

function sourceBase(
  output: StudyOutput,
  elementId: string,
  family: string,
  paneId: string,
  scaleId: string | null,
  domain: ScaleDomain,
  visible: boolean,
  rawRange: (visible: VisibleRange) => ScaleRange | null,
  firstVisibleValue: (visible: VisibleRange) => number | null,
): StudyScaleSource {
  return {
    id: `${output.instanceId}:${elementId}:scale`,
    elementId,
    family,
    paneId,
    scaleId,
    domain,
    visible,
    rawRange,
    firstVisibleValue,
  };
}

function domainForPane(
  paneIntent: "study" | "price",
  studyDomain: ScaleDomain,
  priceDomain: ScaleDomain,
): ScaleDomain {
  return paneIntent === "price" ? priceDomain : studyDomain;
}

function scalePolicyVisible(
  scale: "auto" | "none" | "price",
  display: { pane?: boolean; priceScale?: boolean } | undefined,
): boolean {
  if (scale === "none") return false;
  return !(display?.pane === false && display.priceScale === false);
}

function valueSeriesSource(
  output: StudyOutput,
  series: ValueSeriesOutput,
  timeline: StudyTimeline,
  placement: StudyPlacement,
  studyDomain: ScaleDomain,
  priceDomain: ScaleDomain,
): StudyScaleSource | null {
  const resolved = placement.elements.get(series.id);
  if (resolved === undefined || !scalePolicyVisible(series.scale, series.display)) {
    return null;
  }

  const range = (visible: VisibleRange): ScaleRange | null => {
    const values: number[] = [];
    for (const point of series.points) {
      if (!timeInVisible(point.time, timeline, visible) || point.value === null) {
        continue;
      }
      if (Number.isFinite(point.value)) {
        values.push(point.value);
      }
    }
    if (values.length > 0 && VALUE_BASELINE_RENDERS.has(series.render)) {
      const baseline = series.baseline ?? 0;
      if (Number.isFinite(baseline)) values.push(baseline);
    }
    return rangeOf(values);
  };

  return sourceBase(
    output,
    series.id,
    "value",
    resolved.paneId,
    resolved.scaleId,
    domainForPane(resolved.paneIntent, studyDomain, priceDomain),
    true,
    range,
    (visible) => {
      for (const point of series.points) {
        if (timeInVisible(point.time, timeline, visible) && point.value !== null && Number.isFinite(point.value)) {
          return point.value;
        }
      }
      return null;
    },
  );
}

function candleSeriesSource(
  output: StudyOutput,
  series: CandleSeriesOutput,
  timeline: StudyTimeline,
  placement: StudyPlacement,
  studyDomain: ScaleDomain,
  priceDomain: ScaleDomain,
): StudyScaleSource | null {
  const resolved = placement.elements.get(series.id);
  if (resolved === undefined || !scalePolicyVisible(series.scale, series.display)) {
    return null;
  }

  const range = (visible: VisibleRange): ScaleRange | null => {
    const values: number[] = [];
    for (const point of series.points) {
      if (!timeInVisible(point.time, timeline, visible)) {
        continue;
      }
      if (Number.isFinite(point.high)) values.push(point.high);
      if (Number.isFinite(point.low)) values.push(point.low);
    }
    return rangeOf(values);
  };

  return sourceBase(
    output,
    series.id,
    "candle",
    resolved.paneId,
    resolved.scaleId,
    domainForPane(resolved.paneIntent, studyDomain, priceDomain),
    true,
    range,
    (visible) => {
      for (const point of series.points) {
        if (timeInVisible(point.time, timeline, visible) && Number.isFinite(point.close)) {
          return point.close;
        }
      }
      return null;
    },
  );
}

function markerSource(
  output: StudyOutput,
  marker: MarkerOutput,
  timeline: StudyTimeline,
  placement: StudyPlacement,
  studyDomain: ScaleDomain,
  priceDomain: ScaleDomain,
): StudyScaleSource | null {
  const resolved = placement.elements.get(marker.id);
  if (resolved === undefined || !scalePolicyVisible(marker.scale, marker.display)) {
    return null;
  }

  const canContribute = (point: MarkerOutput["points"][number]): boolean =>
    point.position === "absolute" || marker.scale === "price";

  const range = (visible: VisibleRange): ScaleRange | null => {
    const values: number[] = [];
    for (const point of marker.points) {
      if (!canContribute(point) || !timeInVisible(point.time, timeline, visible)) {
        continue;
      }
      if (point.price !== undefined && Number.isFinite(point.price)) {
        values.push(point.price);
      }
    }
    return rangeOf(values);
  };

  return sourceBase(
    output,
    marker.id,
    "marker",
    resolved.paneId,
    resolved.scaleId,
    domainForPane(resolved.paneIntent, studyDomain, priceDomain),
    true,
    range,
    (visible) => {
      for (const point of marker.points) {
        if (
          canContribute(point) &&
          timeInVisible(point.time, timeline, visible) &&
          point.price !== undefined &&
          Number.isFinite(point.price)
        ) {
          return point.price;
        }
      }
      return null;
    },
  );
}

function priceLineSource(
  output: StudyOutput,
  priceLine: PriceLineOutput,
  placement: StudyPlacement,
  studyDomain: ScaleDomain,
  priceDomain: ScaleDomain,
): StudyScaleSource | null {
  const resolved = placement.elements.get(priceLine.id);
  if (resolved === undefined || priceLine.axisLabel !== true) {
    return null;
  }

  return sourceBase(
    output,
    priceLine.id,
    "priceLine",
    resolved.paneId,
    resolved.scaleId,
    domainForPane(resolved.paneIntent, studyDomain, priceDomain),
    true,
    () => rangeOf([priceLine.price]),
    () => priceLine.price,
  );
}

function bandSource(
  output: StudyOutput,
  band: BandOutput,
  placement: StudyPlacement,
  studyDomain: ScaleDomain,
  priceDomain: ScaleDomain,
): StudyScaleSource | null {
  const resolved = placement.elements.get(band.id);
  if (
    resolved === undefined ||
    (band.scaleContribution !== "price" && band.axisLabel !== true)
  ) {
    return null;
  }

  const values = [band.upper, band.lower];
  return sourceBase(
    output,
    band.id,
    "band",
    resolved.paneId,
    resolved.scaleId,
    domainForPane(resolved.paneIntent, studyDomain, priceDomain),
    true,
    () => rangeOf(values),
    () => band.lower,
  );
}

function profileSource(
  output: StudyOutput,
  profile: ProfileOutput,
  placement: StudyPlacement,
  studyDomain: ScaleDomain,
  priceDomain: ScaleDomain,
): StudyScaleSource | null {
  const resolved = placement.elements.get(profile.id);
  if (resolved === undefined || profile.visible === false || profile.bins.length === 0) {
    return null;
  }

  const prices = profile.bins.map((bin) => bin.price).filter((price) => Number.isFinite(price));
  return sourceBase(
    output,
    profile.id,
    "profile",
    resolved.paneId,
    resolved.scaleId,
    domainForPane(resolved.paneIntent, studyDomain, priceDomain),
    true,
    () => rangeOf(prices),
    () => prices[0] ?? null,
  );
}

function rangeOf(values: readonly number[]): ScaleRange | null {
  if (values.length === 0) {
    return null;
  }
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (!Number.isFinite(value)) continue;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return min === Infinity || max === -Infinity ? null : { min, max };
}
