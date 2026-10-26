import type { StudyOutput, StudyRun } from "./types.js";

export interface StudyOutputInspection {
  instanceId: string;
  familyCounts: {
    valueSeries: number;
    candleSeries: number;
    markers: number;
    fills: number;
    backgrounds: number;
    priceLines: number;
    bands: number;
    lines: number;
    boxes: number;
    labels: number;
    polylines: number;
    linefills: number;
    tables: number;
    barColors: number;
    trades: number;
    profiles: number;
  };
  ids: string[];
  paneIntents: Record<"study" | "price", number>;
  scaleContributors: number;
}

export interface StudyRunInspection extends StudyOutputInspection {
  alerts: number;
  warnings: number;
  diagnostics: number;
  logs: number;
  dataRequests: number;
}

export function inspectOutput(output: StudyOutput): StudyOutputInspection {
  const familyCounts: StudyOutputInspection["familyCounts"] = {
    valueSeries: 0,
    candleSeries: 0,
    markers: 0,
    fills: 0,
    backgrounds: 0,
    priceLines: 0,
    bands: 0,
    lines: 0,
    boxes: 0,
    labels: 0,
    polylines: 0,
    linefills: 0,
    tables: 0,
    barColors: 0,
    trades: 0,
    profiles: 0,
  };

  const ids: string[] = [];
  const paneIntents: Record<"study" | "price", number> = { study: 0, price: 0 };
  let scaleContributors = 0;

  for (const series of output.series) {
    ids.push(series.id);
    paneIntents[series.pane] += 1;
    if (series.family === "value") {
      familyCounts.valueSeries += 1;
    } else {
      familyCounts.candleSeries += 1;
    }
    if (series.points.length > 0 && contributesToScale(series.scale, series.display)) {
      scaleContributors += 1;
    }
  }

  for (const marker of output.markers) {
    ids.push(marker.id);
    paneIntents[marker.pane] += 1;
    familyCounts.markers += 1;
    const hasAbsolutePoint = marker.points.some((point) => point.position === "absolute");
    if (
      marker.points.length > 0 &&
      contributesToScale(marker.scale, marker.display) &&
      (marker.scale === "price" || (marker.scale === "auto" && hasAbsolutePoint))
    ) {
      scaleContributors += 1;
    }
  }

  for (const overlay of output.overlays) {
    ids.push(overlay.id);
    paneIntents[overlay.pane] += 1;
    switch (overlay.family) {
      case "fill":
        familyCounts.fills += 1;
        break;
      case "background":
        familyCounts.backgrounds += 1;
        break;
      case "priceLine":
        familyCounts.priceLines += 1;
        if (overlay.axisLabel === true) {
          scaleContributors += 1;
        }
        break;
      case "band":
        familyCounts.bands += 1;
        if (overlay.scaleContribution === "price" || overlay.axisLabel === true) {
          scaleContributors += 1;
        }
        break;
    }
  }

  for (const drawing of output.drawings) {
    ids.push(drawing.id);
    paneIntents[drawing.pane] += 1;
    switch (drawing.family) {
      case "line":
        familyCounts.lines += 1;
        break;
      case "box":
        familyCounts.boxes += 1;
        break;
      case "label":
        familyCounts.labels += 1;
        break;
      case "polyline":
        familyCounts.polylines += 1;
        break;
      case "linefill":
        familyCounts.linefills += 1;
        break;
      case "table":
        familyCounts.tables += 1;
        break;
    }
  }

  for (const barColor of output.barColors) {
    ids.push(barColor.id);
    paneIntents.price += 1;
    familyCounts.barColors += 1;
  }

  for (const trade of output.trades) {
    ids.push(trade.id);
    paneIntents.price += 1;
    familyCounts.trades += 1;
  }

  for (const profile of output.profiles) {
    ids.push(profile.id);
    paneIntents[profile.pane] += 1;
    familyCounts.profiles += 1;
    if (profile.visible !== false && profile.bins.length > 0) {
      scaleContributors += 1;
    }
  }

  return {
    instanceId: output.instanceId,
    familyCounts,
    ids,
    paneIntents,
    scaleContributors,
  };
}

function contributesToScale(
  scale: "auto" | "none" | "price",
  display: { pane?: boolean; priceScale?: boolean } | undefined,
): boolean {
  if (scale === "none") {
    return false;
  }
  if (display?.pane === false && display.priceScale === false) {
    return false;
  }
  return true;
}

export function inspectRun(run: StudyRun): StudyRunInspection {
  return {
    ...inspectOutput(run.output),
    alerts: run.alerts.length,
    warnings: run.warnings.length,
    diagnostics: run.diagnostics.length,
    logs: run.logs?.length ?? 0,
    dataRequests: run.dataTrace?.length ?? 0,
  };
}
