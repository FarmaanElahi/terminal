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

import type {
  Alert,
  AlertFrequency,
  DrawingCondition,
} from "../types/index.js";

/**
 * Edge-triggered: fire when the formula transitions from falsy → truthy.
 * Sustained truthy stretches don't re-fire (until the frequency-specific
 * cooldown re-arms the alert).
 *
 * First evaluation (`prev === null`) is treated as "starting in the
 * falsy state" — i.e. fire if `current` is truthy. This is what makes
 * alerts work in three common scenarios that an strictly-falsy-prev
 * interpretation would silently drop:
 *
 *   - Alert created while its condition is already met (user creates
 *     `C >= 1500` while price is 1502).
 *   - Sidepanel closed and re-opened — the runner re-mounts and the
 *     per-alert `prev` cache resets.
 *   - Worker / bus reconnect re-issues `onInitial` and the runner
 *     wipes `prev` to avoid acting on stale state.
 *
 * Per-frequency cooldowns (`isCooldownExpired`) prevent this from
 * becoming a fire-spam: a `once_per_minute` alert that fired 30 s
 * ago won't re-fire on a sidepanel re-open; an alert with
 * `triggerCount > 0` and frequency `"once"` is already
 * `status: "triggered"` and excluded by the runner's active-set
 * filter before it ever reaches this check.
 */
export function isRisingEdge(
  prev: boolean | null,
  current: boolean,
): boolean {
  if (prev === null) return current;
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

/**
 * Pure truthy-evaluator for a drawing alert's geometry against the
 * latest bar. Returns the boolean the runner feeds into rising-edge
 * detection (`shouldFire`) — i.e. *not* edge-triggered itself.
 *
 *   - **hline / `crosses_above`** → close ≥ price.
 *   - **hline / `crosses_below`** → close ≤ price.
 *   - **trendline** → interpolate the line's y at `lastBarTsSec` and
 *     compare like hline. Degenerate (same-time) points fall back to
 *     the second point's price.
 *   - **rectangle / `enters`** → truthy when (time ∈ [left,right] ∧
 *     close ∈ [bottom,top]); rising-edge = just-entered.
 *   - **rectangle / `exits`** → truthy when NOT-inside; rising-edge =
 *     just-exited.
 *   - **rectangle / `enters_or_exits`** → the runner handles this
 *     specially by tracking the previous "inside" boolean and firing
 *     on any transition. This helper returns `inside` for that case;
 *     callers must not feed it into `shouldFire` directly.
 */
export function evaluateDrawingTruthy(
  condition: DrawingCondition,
  lastClose: number,
  lastBarTsSec: number,
): boolean {
  if (!Number.isFinite(lastClose) || !Number.isFinite(lastBarTsSec)) {
    return false;
  }
  if (condition.shape === "hline") {
    return condition.trigger === "crosses_above"
      ? lastClose >= condition.price
      : lastClose <= condition.price;
  }
  if (condition.shape === "trendline") {
    const [p1, p2] = condition.points;
    const dt = p2.time - p1.time;
    const lineY =
      dt === 0
        ? p2.price
        : p1.price + ((p2.price - p1.price) * (lastBarTsSec - p1.time)) / dt;
    return condition.trigger === "crosses_above"
      ? lastClose >= lineY
      : lastClose <= lineY;
  }
  // Rectangle.
  const inside =
    lastBarTsSec >= condition.left &&
    lastBarTsSec <= condition.right &&
    lastClose >= condition.bottom &&
    lastClose <= condition.top;
  if (condition.trigger === "enters") return inside;
  if (condition.trigger === "exits") return !inside;
  // enters_or_exits — caller tracks transitions; return inside as the
  // shared state variable.
  return inside;
}

/**
 * Reference value the runner reports on a drawing-alert fire — what the
 * "value at fire time" should be in logs / notifications. For hline /
 * trendline this is the threshold price; for rectangles it's the close
 * that triggered. Used by the runner's `buildMessage` for human-readable
 * log entries.
 */
export function drawingConditionSummary(condition: DrawingCondition): string {
  if (condition.shape === "hline") {
    return `hline ${condition.trigger} ${condition.price.toFixed(2)}`;
  }
  if (condition.shape === "trendline") {
    const [p1, p2] = condition.points;
    return `trendline ${condition.trigger} (${p1.price.toFixed(2)}→${p2.price.toFixed(2)})`;
  }
  return `rectangle ${condition.trigger} [${condition.bottom.toFixed(2)}–${condition.top.toFixed(2)}]`;
}
