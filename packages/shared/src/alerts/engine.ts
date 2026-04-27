/**
 * Pure alert-firing logic — given the current and previous evaluation
 * results plus the alert's metadata, decides whether to fire on this
 * tick. Reused by the SW alert-runner.
 *
 * The runner is responsible for evaluating formulas (we depend on the
 * `evaluator` from `@terminal/shared` for that), keeping per-alert
 * "previous result" caches, and dispatching notifications. This module
 * just answers "should this alert fire right now?".
 */

import type { Alert, AlertFrequency } from "../types/index.js";

/**
 * Edge-triggered: fire when the formula transitions from falsy → truthy.
 * Sustained truthy stretches don't re-fire (until the frequency-specific
 * cooldown re-arms the alert).
 */
export function isRisingEdge(
  prev: boolean | null,
  current: boolean,
): boolean {
  // Treat first evaluation (`prev === null`) as "no edge". An alert that
  // was already truthy at boot shouldn't fire spuriously.
  if (prev === null) return false;
  return !prev && current;
}

/**
 * Frequency cooldown — has enough time elapsed since the last fire?
 *
 *   - `once`            — never re-arms after the first fire. The
 *                         runner also flips `status` to `triggered` on
 *                         first fire so the alert drops out of the
 *                         active set entirely.
 *   - `once_per_minute` — re-arms 60 s after the last fire.
 *   - `once_per_bar`    — re-arms after the bar boundary. We approximate
 *                         this with a 24 h cooldown on the daily TF
 *                         path; the runner can also short-circuit by
 *                         tracking the last-fired bar timestamp.
 *   - `end_of_day`      — same shape as `once_per_bar` but explicit.
 */
export function isCooldownExpired(
  alert: Pick<Alert, "frequency" | "lastTriggeredAt" | "triggerCount">,
  nowMs: number,
): boolean {
  const last = alert.lastTriggeredAt;
  const fired = (alert.triggerCount ?? 0) > 0;

  const freq: AlertFrequency = alert.frequency ?? "once";
  if (freq === "once") {
    return !fired;
  }

  if (last === undefined) return true;
  const elapsedMs = nowMs - Date.parse(last);
  if (!Number.isFinite(elapsedMs)) return true;

  switch (freq) {
    case "once_per_minute":
      return elapsedMs >= 60_000;
    case "once_per_bar":
    case "end_of_day":
      return elapsedMs >= 86_400_000;
  }
}

/**
 * Combine edge detection + cooldown into one decision. Returns `true`
 * when the runner should publish an `alert-fired` event.
 *
 * `currentTruthy` is the result of evaluating the alert's formula; the
 * runner converts numeric formulas to boolean by `r > 0` (consistent
 * with how condition columns coerce).
 */
export function shouldFire(
  alert: Pick<
    Alert,
    "status" | "frequency" | "lastTriggeredAt" | "triggerCount" | "expiresAt"
  >,
  prevTruthy: boolean | null,
  currentTruthy: boolean,
  nowMs: number,
): boolean {
  if (alert.status !== "active") return false;
  if (
    alert.expiresAt !== undefined &&
    Date.parse(alert.expiresAt) <= nowMs
  ) {
    return false;
  }
  if (!isRisingEdge(prevTruthy, currentTruthy)) return false;
  if (!isCooldownExpired(alert, nowMs)) return false;
  return true;
}
