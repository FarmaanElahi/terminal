import type { Bar } from "../types.js";
import { stableId } from "./stable-id.js";
import type {
  BarSpaceDraft,
  CandlePoint,
  StudyOutputDraft,
  ValuePoint,
} from "./types.js";
import type { StudyDataRequirement } from "./data/gateway.js";

export interface CompareStudyOptions {
  symbol: string;
  title?: string;
  /** Presentational render choice; values stay raw. */
  render?: "line" | "step" | "area";
  /** Stable host/instance scope for content-addressed ids. */
  scope?: string;
  color?: string;
  width?: number;
  display?: StudyOutputDraft["series"][number]["display"];
}

export interface CompareStudyResult {
  output: StudyOutputDraft;
  /** Primary times with no exact secondary bar; emitted as null, never zero. */
  missingTimes: readonly number[];
  /** Secondary bars outside the primary timeline. */
  unusedSecondaryTimes: readonly number[];
}

/**
 * Compare is a normal secondary-series study: exact-time aligned raw closes,
 * no chart cache, no placement, no scale-mode lease, and no percent transform.
 */
export function buildCompareStudyOutput(
  primaryBars: readonly Bar[],
  secondaryBars: readonly Bar[],
  options: CompareStudyOptions,
): CompareStudyResult {
  const primaryTimes = primaryBars.map((bar) => bar.t);
  const secondaryByTime = new Map<number, Bar>();
  for (const bar of secondaryBars) secondaryByTime.set(bar.t, bar);
  const primaryTimeSet = new Set(primaryTimes);
  const missingTimes: number[] = [];
  const points: ValuePoint[] = [];
  for (const bar of primaryBars) {
    const secondary = secondaryByTime.get(bar.t);
    if (secondary === undefined) {
      missingTimes.push(bar.t);
      points.push({ time: bar.t, value: null });
      continue;
    }
    points.push({ time: bar.t, value: secondary.c });
  }
  const unusedSecondaryTimes = secondaryBars
    .map((bar) => bar.t)
    .filter((time) => !primaryTimeSet.has(time));
  const interval = inferInterval(primaryBars);
  const barSpace: BarSpaceDraft = {
    startIndex: 0,
    endIndex: Math.max(0, primaryBars.length - 1),
    startTime: primaryBars[0]?.t ?? 0,
    endTime: primaryBars[primaryBars.length - 1]?.t ?? 0,
    intervalMs: interval,
    chartBarCount: primaryBars.length,
    completeness: "complete",
  };
  const ref = options.scope ?? "compare";
  const render = options.render ?? "line";
  return {
    output: {
      contractVersion: "atlas.study-output/1",
      meta: {
        title: options.title ?? options.symbol,
        shortTitle: options.symbol,
        overlay: true,
        legend: true,
      },
      barSpace,
      series: [{
        id: stableId({ ref, role: "compare", key: options.symbol }),
        key: "compare",
        title: options.title ?? options.symbol,
        pane: "study",
        ...(options.display ? { display: options.display } : {}),
        scale: "auto",
        family: "value",
        render,
        points,
        style: {
          color: options.color ?? "#2962ff",
          width: options.width ?? 2,
          lineStyle: "solid",
        },
      }],
      markers: [],
      overlays: [],
      drawings: [],
      barColors: [],
      trades: [],
      profiles: [],
    },
    missingTimes,
    unusedSecondaryTimes,
  };
}

/** Compare's only declared data requirement. Placement and scale stay host-owned. */
export function compareSeriesRequirement(
  symbol: string,
  timeframe: "chart" | string = "chart",
  limit?: number,
): StudyDataRequirement {
  return {
    key: `compare:${symbol}`,
    kind: "series",
    symbol,
    timeframe: timeframe as never,
    ...(limit !== undefined ? { lookback: 0 } : {}),
  };
}

/**
 * Optional candle presentation uses secondary OHLC, never synthesized from
 * closes. The default Compare study is a value series.
 */
export function compareCandlePoints(
  primaryBars: readonly Bar[],
  secondaryBars: readonly Bar[],
): CandlePoint[] {
  const secondaryByTime = new Map<number, Bar>();
  for (const bar of secondaryBars) secondaryByTime.set(bar.t, bar);
  const points: CandlePoint[] = [];
  for (const primary of primaryBars) {
    const bar = secondaryByTime.get(primary.t);
    if (bar === undefined) continue;
    points.push({
      time: primary.t,
      open: bar.o,
      high: bar.h,
      low: bar.l,
      close: bar.c,
    });
  }
  return points;
}

function inferInterval(bars: readonly Bar[]): number {
  for (let index = bars.length - 1; index > 0; index -= 1) {
    const diff = bars[index]!.t - bars[index - 1]!.t;
    if (Number.isFinite(diff) && diff > 0) return diff;
  }
  return 60_000;
}
