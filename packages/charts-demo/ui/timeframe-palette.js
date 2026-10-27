import { icon } from "./icons.js";
import {
  formatTimeframe,
  parseTimeframe,
  timeframeAmount,
  timeframeOptionLabel,
  timeframeUnit,
} from "@terminal/charts/core";

/**
 * Compact interval entry for the chart shell. A bare number means minutes,
 * matching the reference "1" -> "1 minute" behavior. `M` is treated as a
 * minute for quick entry; use `mo`/`month` for calendar months.
 */

const UNIT_NAMES = {
  s: ["second", "seconds"],
  m: ["minute", "minutes"],
  h: ["hour", "hours"],
  D: ["day", "days"],
  W: ["week", "weeks"],
  M: ["month", "months"],
};

function positiveAmount(raw) {
  const amount = Number(raw);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

function interval(amount, unit) {
  return `${amount}${unit}`;
}

/**
 * Parse the interval palette's user-facing grammar. It intentionally accepts
 * bare numbers as minutes, `1M` as one minute, and `1mo`/`1month` as a calendar
 * month. Custom tick/volume/range IDs are passed through to the core parser.
 */
export function parseTimeframeInput(raw) {
  const value = String(raw ?? "").trim();
  if (!value) return null;
  if (/^(tick|volume|range)\s*[:|_-]?\s*[0-9]/i.test(value)) {
    return parseTimeframe(value);
  }
  const bare = /^([0-9]+)$/.exec(value);
  if (bare) {
    const amount = positiveAmount(bare[1]);
    return amount == null ? null : interval(amount, "m");
  }
  const parsed = /^([0-9]+)\s*([a-zA-Z]+)$/.exec(value);
  if (!parsed) return null;
  const amount = positiveAmount(parsed[1]);
  if (amount == null) return null;
  const unit = (parsed[2] ?? "").toLowerCase();
  if (unit === "m" || unit === "min" || unit === "mins" || unit === "minute" || unit === "minutes") {
    return interval(amount, "m");
  }
  if (unit === "s" || unit === "sec" || unit === "secs" || unit === "second" || unit === "seconds") {
    return interval(amount, "s");
  }
  if (unit === "h" || unit === "hr" || unit === "hrs" || unit === "hour" || unit === "hours") {
    return interval(amount, "h");
  }
  if (unit === "d" || unit === "day" || unit === "days") {
    return interval(amount, "D");
  }
  if (unit === "w" || unit === "week" || unit === "weeks") {
    return interval(amount, "W");
  }
  if (unit === "mo" || unit === "mos" || unit === "month" || unit === "months") {
    return interval(amount, "M");
  }
  if (unit === "y" || unit === "yr" || unit === "yrs" || unit === "year" || unit === "years") {
    return interval(amount * 12, "M");
  }
  return null;
}

export function describeTimeframe(timeframe) {
  const parsed = typeof timeframe === "string" ? parseTimeframe(timeframe) : timeframe;
  if (parsed == null) return "";
  if (typeof parsed !== "string") return timeframeOptionLabel(parsed);
  const unit = timeframeUnit(parsed);
  const amount = timeframeAmount(parsed);
  if (!unit || amount == null) return formatTimeframe(parsed);
  const names = UNIT_NAMES[unit];
  if (!names) return formatTimeframe(parsed);
  return `${amount} ${amount === 1 ? names[0] : names[1]}`;
}

function inputValueFor(timeframe) {
  const parsed = typeof timeframe === "string" ? parseTimeframe(timeframe) : timeframe;
  if (parsed == null) return "";
  if (typeof parsed !== "string") return formatTimeframe(parsed);
  const unit = timeframeUnit(parsed);
  const amount = timeframeAmount(parsed);
  return unit === "M" && amount != null ? `${amount}mo` : formatTimeframe(parsed);
}

export function createTimeframePalette({
  validate = () => ({ ok: true, timeframe: null }),
  onSelect = () => {},
  onClose = () => {},
  currentTimeframe = () => null,
} = {}) {
  const root = document.createElement("div");
  root.className = "modal timeframe-palette";
  root.id = "timeframe-palette";
  root.hidden = true;
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-labelledby", "timeframe-palette-title");
  root.innerHTML = `
    <div class="modal__scrim" data-timeframe-close></div>
    <section class="timeframe-palette__card">
      <h2 class="timeframe-palette__title" id="timeframe-palette-title">
        Change interval
        <span class="timeframe-palette__info" title="1 means 1 minute. Use 1s, 1h, 1d, 1w, or 1mo.">${icon("info", 17)}</span>
      </h2>
      <input
        id="timeframe-palette-input"
        class="timeframe-palette__input"
        type="text"
        inputmode="text"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        aria-label="Interval"
        aria-describedby="timeframe-palette-hint">
      <p class="timeframe-palette__hint" id="timeframe-palette-hint" aria-live="polite"></p>
      <div class="timeframe-palette__foot">
        <span><kbd>Enter</kbd> Apply</span>
        <span><kbd>Esc</kbd> Close</span>
      </div>
    </section>`;

  const input = root.querySelector(".timeframe-palette__input");
  const hint = root.querySelector(".timeframe-palette__hint");
  let openState = false;
  let lastFocused = null;

  function setHint(text, invalid = false) {
    hint.textContent = text;
    hint.classList.toggle("is-error", invalid);
    input.classList.toggle("is-invalid", invalid);
    input.setAttribute("aria-invalid", String(invalid));
  }

  function render() {
    const raw = input.value.trim();
    const parsed = parseTimeframeInput(raw);
    if (!parsed) {
      setHint(
        raw ? "Enter an interval like 1m, 15m, 1h, 1d, 1w, or 1mo." : "Type an interval to apply.",
        Boolean(raw),
      );
      return;
    }
    const result = validate(parsed);
    if (!result?.ok || !result.timeframe) {
      setHint(result?.reason ?? "This interval is not available for the current feed.", true);
      return;
    }
    const suffix = /^[0-9]+\s*M$/.test(raw) ? " · use 1mo for month" : "";
    setHint(`${describeTimeframe(result.timeframe)}${suffix}`);
  }

  function apply() {
    const parsed = parseTimeframeInput(input.value);
    if (!parsed) {
      render();
      return;
    }
    const result = validate(parsed);
    if (!result?.ok || !result.timeframe) {
      render();
      return;
    }
    close();
    onSelect(result.timeframe);
  }

  function close({ restoreFocus = true } = {}) {
    if (!openState) return;
    openState = false;
    root.hidden = true;
    const target = lastFocused;
    lastFocused = null;
    if (restoreFocus && target && target.isConnected) target.focus({ preventScroll: true });
    onClose();
  }

  function open(seed = "") {
    lastFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const initial = seed == null ? "" : String(seed);
    input.value = initial || inputValueFor(currentTimeframe());
    root.hidden = false;
    openState = true;
    render();
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
  }

  input.addEventListener("input", render);
  input.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "Enter") {
      event.preventDefault();
      apply();
    } else if (event.key === "Tab") {
      event.preventDefault();
      input.focus({ preventScroll: true });
    }
  });
  root.querySelector("[data-timeframe-close]")?.addEventListener("click", () => close());

  return {
    root,
    open,
    close,
    focus: () => input.focus({ preventScroll: true }),
    get isOpen() {
      return openState;
    },
    get value() {
      return input.value;
    },
  };
}
