import type { Bar } from "../../types.js";

export interface AlignmentPolicy {
  /** How a secondary observation is selected for a primary bar. */
  merge: "asof" | "exact" | "bucket";
  /** Which secondary time is compared to the primary time. */
  time: "open" | "close";
  /** Exclude a secondary bar whose close is after the primary bar's close. */
  completedOnly: boolean;
  /** Allow the current, still-forming secondary bar. */
  allowPartial: boolean;
  /** Carry the last resolved value across a gap, or leave null. */
  gap: "none" | "forward";
  /** Language lookahead policy. `off` is the safe default. */
  lookahead: "off" | "on";
  /** Warm history from the first primary bar or from the latest secondary boundary. */
  historyAnchor: "first" | "latest";
  /** Extra calendar/bars slack for sparse markets. */
  historySlackBars?: number;
}

export const DEFAULT_ALIGNMENT: AlignmentPolicy = {
  merge: "asof",
  time: "close",
  completedOnly: true,
  allowPartial: false,
  gap: "none",
  lookahead: "off",
  historyAnchor: "first",
};

export interface AlignedObservation {
  time: number;
  value: number | null;
  secondaryTime: number | null;
  completed: boolean;
}

export interface AlignedBucket {
  time: number;
  values: readonly number[];
  completed: boolean;
}

export interface AlignOptions {
  primaryIntervalMs: number;
  secondaryIntervalMs: number;
  policy?: Partial<AlignmentPolicy>;
  field?: "open" | "high" | "low" | "close" | "volume";
}

/** Compact, deterministic policy summary for `DataRequestRecord.alignment`. */
export function alignmentSummary(policy: Partial<AlignmentPolicy> = {}): string {
  const merged = { ...DEFAULT_ALIGNMENT, ...policy };
  return [
    merged.merge,
    merged.time,
    merged.completedOnly ? "completed" : "live",
    merged.allowPartial ? "partial" : "closed",
    `gap-${merged.gap}`,
    `lookahead-${merged.lookahead}`,
  ].join("/");
}

/**
 * Optional host alignment helper for scalar secondary series. It returns
 * values only; it never mutates either series and never changes the raw cache.
 *
 * `merge: "bucket"` is intentionally rejected: a scalar helper cannot express
 * per-primary arrays. Use `alignLowerTimeframe` for bucket output.
 */
export function alignSecondary(
  primary: readonly Bar[],
  secondary: readonly Bar[],
  options: AlignOptions,
): AlignedObservation[] {
  const policy: AlignmentPolicy = { ...DEFAULT_ALIGNMENT, ...options.policy };
  if (policy.merge === "bucket") {
    throw new Error("alignSecondary does not support merge: \"bucket\"; use alignLowerTimeframe.");
  }
  const field = options.field ?? "close";
  const output: AlignedObservation[] = [];
  let last: AlignedObservation | null = null;
  let eligible = -1;
  let openEligible = -1;
  let completed = -1;
  let exact = -1;

  for (const primaryBar of primary) {
    const primaryOpen = primaryBar.t;
    const primaryClose = primaryBar.t + options.primaryIntervalMs;
    const primaryPoint = policy.time === "open" ? primaryOpen : primaryClose;

    while (eligible + 1 < secondary.length && secondaryTime(secondary[eligible + 1]!, policy, options) <= primaryPoint) {
      eligible += 1;
    }
    while (openEligible + 1 < secondary.length && secondary[openEligible + 1]!.t <= primaryPoint) {
      openEligible += 1;
    }
    while (completed + 1 < secondary.length && secondary[completed + 1]!.t + options.secondaryIntervalMs <= primaryClose) {
      completed += 1;
    }
    while (exact + 1 < secondary.length && secondaryTime(secondary[exact + 1]!, policy, options) < primaryPoint) {
      exact += 1;
    }

    let index = -1;
    if (policy.merge === "exact") {
      const next = exact + 1;
      if (next < secondary.length && secondaryTime(secondary[next]!, policy, options) === primaryPoint) {
        index = next;
      }
    } else if (policy.allowPartial || policy.lookahead === "on") {
      index = openEligible >= 0 ? openEligible : eligible;
    } else if (policy.completedOnly) {
      if (completed >= 0 && secondaryTime(secondary[completed]!, policy, options) <= primaryPoint) {
        index = completed;
      }
    } else {
      index = eligible;
    }

    if (index < 0) {
      if (last !== null && policy.gap === "forward") {
        output.push({
          time: primaryOpen,
          value: last.value,
          secondaryTime: last.secondaryTime,
          completed: last.completed,
        });
      } else {
        output.push({ time: primaryOpen, value: null, secondaryTime: null, completed: false });
        last = null;
      }
      continue;
    }

    const match = secondary[index]!;
    const secondaryClose = match.t + options.secondaryIntervalMs;
    const isCompleted = secondaryClose <= primaryClose;
    if (policy.completedOnly && !isCompleted && !policy.allowPartial && policy.lookahead === "off") {
      if (last !== null && policy.gap === "forward") {
        output.push({
          time: primaryOpen,
          value: last.value,
          secondaryTime: last.secondaryTime,
          completed: last.completed,
        });
      } else {
        output.push({ time: primaryOpen, value: null, secondaryTime: null, completed: false });
        last = null;
      }
      continue;
    }

    const observation: AlignedObservation = {
      time: primaryOpen,
      value: field === "volume"
        ? match.v
        : field === "open"
          ? match.o
          : field === "high"
            ? match.h
            : field === "low"
              ? match.l
              : match.c,
      secondaryTime: match.t,
      completed: isCompleted,
    };
    output.push(observation);
    last = observation;
  }

  return output;
}

/**
 * Optional helper for `request.security_lower_tf`-style output. Each primary
 * bar receives the values of secondary bars whose open time falls inside
 * `[primaryOpen, primaryClose)`. A still-forming LTF bar is included only when
 * `allowPartial` or `lookahead: "on"` is explicit.
 */
export function alignLowerTimeframe(
  primary: readonly Bar[],
  secondary: readonly Bar[],
  options: AlignOptions,
): AlignedBucket[] {
  const policy: AlignmentPolicy = { ...DEFAULT_ALIGNMENT, ...options.policy };
  const field = options.field ?? "close";
  const output: AlignedBucket[] = [];
  let start = 0;

  for (const primaryBar of primary) {
    const primaryOpen = primaryBar.t;
    const primaryClose = primaryBar.t + options.primaryIntervalMs;
    while (start < secondary.length && secondary[start]!.t < primaryOpen) {
      start += 1;
    }
    const values: number[] = [];
    let index = start;
    let bucketCompleted = true;
    while (index < secondary.length) {
      const bar = secondary[index]!;
      if (bar.t >= primaryClose) break;
      const barCompleted = bar.t + options.secondaryIntervalMs <= primaryClose;
      if (barCompleted || policy.allowPartial || policy.lookahead === "on") {
        values.push(
          field === "volume"
            ? bar.v
            : field === "open"
              ? bar.o
              : field === "high"
                ? bar.h
                : field === "low"
                  ? bar.l
                  : bar.c,
        );
        if (!barCompleted) bucketCompleted = false;
      } else {
        bucketCompleted = false;
      }
      index += 1;
    }
    output.push({ time: primaryOpen, values, completed: bucketCompleted });
  }

  return output;
}

function secondaryTime(
  bar: Bar,
  policy: AlignmentPolicy,
  options: AlignOptions,
): number {
  return policy.time === "open" ? bar.t : bar.t + options.secondaryIntervalMs;
}
