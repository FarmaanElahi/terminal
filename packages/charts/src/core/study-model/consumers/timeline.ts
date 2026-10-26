/**
 * Host timeline helpers for study-model consumers.
 *
 * The output is time-keyed. Host consumers need the inverse chart-index view
 * for visible ranges, scale sources, legend, and the data window.
 */

export interface StudyTimeline {
  readonly barTimes: readonly number[];
  /** Last bar known to the chart, which may be later than this run window. */
  readonly chartLastBarTime: number | null;
  timeAt(index: number): number | null;
  indexAt(time: number): number | null;
}

export function createStudyTimeline(
  barTimes: readonly number[],
  options: { chartLastBarTime?: number } = {},
): StudyTimeline {
  for (let index = 0; index < barTimes.length; index += 1) {
    const current = barTimes[index];
    if (current === undefined || !Number.isFinite(current)) {
      throw new Error("Study timeline bar times must be finite");
    }
    const previous = barTimes[index - 1];
    if (previous !== undefined && current <= previous) {
      throw new Error("Study timeline bar times must be strictly ascending");
    }
  }

  const chartLastBarTime = options.chartLastBarTime ?? barTimes[barTimes.length - 1] ?? null;
  if (chartLastBarTime !== null && !Number.isFinite(chartLastBarTime)) {
    throw new Error("Study timeline chartLastBarTime must be finite");
  }

  return {
    barTimes,
    chartLastBarTime,
    timeAt(index: number): number | null {
      if (!Number.isInteger(index) || index < 0 || index >= barTimes.length) {
        return null;
      }
      return barTimes[index] ?? null;
    },
    indexAt(time: number): number | null {
      if (!Number.isFinite(time)) {
        return null;
      }

      let low = 0;
      let high = barTimes.length - 1;
      while (low <= high) {
        const mid = (low + high) >> 1;
        const current = barTimes[mid];
        if (current === time) {
          return mid;
        }
        if (current === undefined) {
          return null;
        }
        if (current < time) {
          low = mid + 1;
        } else {
          high = mid - 1;
        }
      }

      return null;
    },
  };
}

export function normalizeVisibleRange(
  timeline: StudyTimeline,
  visible: { from: number; to: number },
): { from: number; to: number } {
  if (timeline.barTimes.length === 0) {
    return { from: 0, to: -1 };
  }
  const from = Math.max(0, Math.min(timeline.barTimes.length - 1, Math.trunc(visible.from)));
  const to = Math.max(from, Math.min(timeline.barTimes.length - 1, Math.trunc(visible.to)));
  return { from, to };
}

export function visibleTimeBounds(
  timeline: StudyTimeline,
  visible: { from: number; to: number },
): { from: number; to: number } | null {
  if (
    timeline.barTimes.length === 0 ||
    visible.to < 0 ||
    visible.from >= timeline.barTimes.length ||
    visible.to < visible.from
  ) {
    return null;
  }
  const range = normalizeVisibleRange(timeline, visible);
  const from = timeline.timeAt(range.from);
  const to = timeline.timeAt(range.to);
  if (from === null || to === null) {
    return null;
  }
  return { from, to };
}

export function timeInVisible(
  time: number,
  timeline: StudyTimeline,
  visible: { from: number; to: number },
): boolean {
  const bounds = visibleTimeBounds(timeline, visible);
  return bounds !== null && time >= bounds.from && time <= bounds.to;
}
