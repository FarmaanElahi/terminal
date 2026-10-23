import { chartTypeOption } from "../../src/core/chart-types.js";
import { SYMBOL_INFO } from "../../src/core/data.js";
import {
  legendCanCollapse,
  legendCollapseLabel,
  normalizeLegendCollapsed,
  shouldRevealChartToolbar,
} from "../../src/core/chart-chrome.js";
import { formatCompact, formatPercent, formatPrice } from "../../src/core/utils.js";
import { icon } from "./icons.js";

function price(value) {
  return value == null || !Number.isFinite(value) ? "—" : formatPrice(value, 10);
}

function signedPrice(value) {
  if (!Number.isFinite(value)) return "—";
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}`;
}

function makeValue(label, options = {}) {
  const node = document.createElement("span");
  node.className = "chart-legend__value";
  if (options.className) node.classList.add(options.className);
  const key = document.createElement("i");
  key.textContent = label;
  const value = document.createElement("b");
  value.textContent = "—";
  node.append(key, value);
  return { node, value };
}

function maybeId(node, legacy, legacyId) {
  if (legacy) node.id = legacyId;
  return node;
}

/**
 * Inline chart legend. It deliberately has no panel/card surface: the chart
 * background is the only backdrop. Each cell owns one instance.
 */
export function createChartLegend(options) {
  const { cellId, chart, legacyIds = false, onCollapse = () => {} } = options;
  let collapsed = normalizeLegendCollapsed(options.collapsed);
  let studySignature = "";
  let dailySymbol = "";
  let dailyCache = null;
  const studyRows = new Map();

  const root = document.createElement("div");
  root.className = "chart-legend";
  root.dataset.cellLegend = cellId;
  root.setAttribute("role", "group");
  maybeId(root, legacyIds, "legend");

  const head = document.createElement("div");
  head.className = "chart-legend__head";
  const logo = document.createElement("span");
  logo.className = "chart-legend__logo";
  logo.innerHTML = icon("candles", 13);
  maybeId(logo, legacyIds, "legend-logo");
  const symbol = document.createElement("span");
  symbol.className = "chart-legend__symbol";
  maybeId(symbol, legacyIds, "legend-symbol");
  const dot = document.createElement("span");
  dot.className = "chart-legend__dot";
  dot.textContent = "·";
  const timeframe = document.createElement("span");
  timeframe.className = "chart-legend__timeframe";
  maybeId(timeframe, legacyIds, "legend-tf");
  const type = document.createElement("span");
  type.className = "chart-legend__type";
  maybeId(type, legacyIds, "legend-type");
  const description = document.createElement("span");
  description.className = "chart-legend__description";
  maybeId(description, legacyIds, "legend-desc");
  const market = document.createElement("span");
  market.className = "chart-legend__market";
  maybeId(market, legacyIds, "legend-market");
  const venue = document.createElement("span");
  venue.className = "chart-legend__venue";
  const sim = document.createElement("span");
  sim.className = "chart-legend__sim";
  sim.textContent = "SIM";
  market.append(venue, sim);
  head.append(logo, symbol, dot, timeframe, type, description, market);

  const values = document.createElement("div");
  values.className = "chart-legend__values";
  const ohlc = document.createElement("div");
  ohlc.className = "chart-legend__ohlc";
  if (legacyIds) ohlc.id = "legend-ohlc";
  const open = makeValue("O");
  const high = makeValue("H");
  const low = makeValue("L");
  const close = makeValue("C");
  maybeId(open.value, legacyIds, "lg-o");
  maybeId(high.value, legacyIds, "lg-h");
  maybeId(low.value, legacyIds, "lg-l");
  maybeId(close.value, legacyIds, "lg-c");
  const derived = makeValue("DD");
  derived.node.className = "chart-legend__value chart-legend__derived";
  derived.node.hidden = true;
  maybeId(derived.node, legacyIds, "lg-derived");
  ohlc.append(open.node, high.node, low.node, close.node, derived.node);

  const stats = document.createElement("div");
  stats.className = "chart-legend__stats";
  const volume = makeValue("V");
  const dollarVolume = makeValue("$V");
  const change = makeValue("Chg");
  const changePct = makeValue("Chg%");
  maybeId(volume.node, legacyIds, "lg-vol-group");
  maybeId(volume.value, legacyIds, "lg-vol");
  maybeId(change.node, legacyIds, "lg-change");
  const lastDay = document.createElement("span");
  lastDay.className = "chart-legend__day";
  lastDay.textContent = "Day —";
  maybeId(lastDay, legacyIds, "lg-lastday");
  stats.append(volume.node, dollarVolume.node, change.node, changePct.node, lastDay);
  values.append(ohlc, stats);

  const studies = document.createElement("div");
  studies.className = "chart-legend__studies";
  maybeId(studies, legacyIds, "lg-studies");

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "chart-legend__toggle";
  toggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
  toggle.setAttribute("aria-controls", studies.id || `chart-legend-studies-${cellId}`);
  if (!studies.id) studies.id = `chart-legend-studies-${cellId}`;
  toggle.innerHTML = `<span class="chart-legend__toggle-icon">${icon("chevron", 13)}</span>`;
  toggle.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    setCollapsed(!collapsed, true);
  });

  root.append(head, values, studies, toggle);

  function toggleLabel() {
    const label = legendCollapseLabel(collapsed);
    toggle.setAttribute("aria-label", label);
    toggle.title = label;
  }

  function applyCollapsed() {
    root.classList.toggle("is-collapsed", collapsed);
    toggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
    toggleLabel();
  }

  function setCollapsed(next, notify = false) {
    const value = next === true;
    if (value === collapsed) {
      applyCollapsed();
      return;
    }
    collapsed = value;
    applyCollapsed();
    if (notify) onCollapse(collapsed);
  }

  function setIdentity(source, { resetValues = false } = {}) {
    const nextSymbol = source?.symbol ?? chart.symbol;
    const nextTimeframe = source?.timeframe ?? chart.timeframe;
    const nextChartType = source?.chartType ?? chart.chartType;
    const info = SYMBOL_INFO[nextSymbol];
    symbol.textContent = nextSymbol;
    timeframe.textContent = nextTimeframe;
    type.textContent = chartTypeOption(nextChartType).label;
    description.textContent = info?.name ?? nextSymbol;
    venue.textContent = info?.exchange ?? "SIM";
    root.setAttribute("aria-label", `${nextSymbol} ${nextTimeframe} chart legend`);
    if (resetValues) resetValueText();
  }

  function resetValueText() {
    for (const item of [open, high, low, close, derived, volume, dollarVolume, change, changePct]) {
      item.value.textContent = "—";
    }
    change.value.classList.remove("is-up", "is-down");
    lastDay.textContent = "Day —";
    lastDay.classList.remove("is-up", "is-down");
    studies.innerHTML = "";
    studyRows.clear();
    studySignature = "";
  }

  function applyStatus(settings) {
    const status = settings?.statusLine ?? {};
    const on = (key, fallback = true) => (typeof status[key] === "boolean" ? status[key] : fallback);
    root.hidden = !on("visible");
    logo.hidden = !on("logo");
    symbol.hidden = !on("title");
    dot.hidden = !on("title");
    timeframe.hidden = !on("title");
    description.hidden = !on("description");
    market.hidden = !on("marketStatus");
    ohlc.hidden = !on("chartValues");
    volume.node.hidden = !on("visible");
    dollarVolume.node.hidden = !on("visible");
    change.node.hidden = !on("barChange");
    changePct.node.hidden = !on("barChange");
    lastDay.hidden = !on("lastDayChange");
    stats.hidden = volume.node.hidden && dollarVolume.node.hidden && change.node.hidden && changePct.node.hidden && lastDay.hidden;
    root.classList.toggle("chart-legend--hide-study-titles", !on("indicatorTitles"));
    root.classList.toggle("chart-legend--hide-study-inputs", !on("indicatorInputs"));
    root.classList.toggle("chart-legend--hide-study-values", !on("indicatorValues"));
    root.classList.toggle("chart-legend--study-background", on("indicatorBackground", false));
    root.classList.toggle("legend--hide-study-titles", !on("indicatorTitles"));
    root.classList.toggle("legend--hide-study-inputs", !on("indicatorInputs"));
    root.classList.toggle("legend--hide-study-values", !on("indicatorValues"));
    root.classList.toggle("legend--study-background", on("indicatorBackground", false));
    const canCollapse = legendCanCollapse(!ohlc.hidden || !stats.hidden, studyRows.size);
    toggle.hidden = !canCollapse;
    applyCollapsed();
  }

  function lastDayText(currentChart, currentSymbol) {
    if (dailySymbol !== currentSymbol) {
      dailySymbol = currentSymbol;
      const daily = currentChart.feed.snapshot?.(currentSymbol, "1D") ?? [];
      const last = daily[daily.length - 1];
      const prior = daily[daily.length - 2];
      if (!last || !prior) {
        dailyCache = null;
      } else {
        const delta = last.c - prior.c;
        dailyCache = {
          delta,
          pct: prior.c ? (delta / prior.c) * 100 : 0,
        };
      }
    }
    if (!dailyCache) return null;
    return dailyCache;
  }

  function renderStudyRows(generic) {
    const signature = generic
      .map((study) => `${study.id}:${study.label}:${study.visible}:${study.pane}:${study.scale}:${study.precision ?? ""}:${study.valuesInStatusLine}:${study.inputsInStatusLine}:${study.inputsLabel ?? ""}:${study.error ?? ""}:${study.warning ?? ""}:${study.plots.map((plot) => `${plot.id}:${plot.visible}`).join("/")}`)
      .join(",");
    if (signature !== studySignature) {
      studySignature = signature;
      studies.innerHTML = "";
      studyRows.clear();
      for (const study of generic) {
        const row = document.createElement("span");
        row.className = "legend__study chart-legend__study";
        row.dataset.studyId = study.id;
        if (!study.visible) row.classList.add("is-hidden");
        if (study.error) row.classList.add("is-error");
        else if (study.warning) row.classList.add("is-warning");
        row.title = study.error
          ? `${study.label}: ${study.error}`
          : study.warning
            ? `${study.label}: ${study.warning}`
            : `${study.label} (${study.pane}, ${study.scale}${study.visible ? "" : ", hidden"})`;
        const swatch = document.createElement("span");
        swatch.className = "chart-legend__study-dot legend__study-dot";
        swatch.style.background = study.color;
        const label = document.createElement("span");
        label.className = "chart-legend__study-label legend__study-label legend__study-title";
        label.textContent = study.label;
        row.append(swatch, label);
        if (study.inputsLabel) {
          const inputs = document.createElement("span");
          inputs.className = "chart-legend__study-inputs legend__study-inputs";
          inputs.textContent = `(${study.inputsLabel})`;
          row.appendChild(inputs);
        }
        const plotRows = new Map();
        for (const plot of study.plots) {
          if (study.valuesInStatusLine === false) continue;
          const plotNode = document.createElement("span");
          plotNode.className = "chart-legend__study-value legend__study-plot";
          plotNode.title = `${plot.title}: ${plot.visible ? "shown" : "hidden"}`;
          if (!plot.visible) plotNode.classList.add("is-hidden");
          if (study.plots.length > 1) {
            const plotTitle = document.createElement("i");
            plotTitle.className = "chart-legend__study-title";
            plotTitle.textContent = plot.title;
            plotNode.appendChild(plotTitle);
          }
          const value = document.createElement("b");
          value.textContent = study.error ? "!" : study.warning ? "!" : plot.value;
          plotNode.appendChild(value);
          row.appendChild(plotNode);
          plotRows.set(plot.id, { node: plotNode, value });
        }
        if (!study.plots.length && study.valuesInStatusLine !== false) {
          const value = document.createElement("b");
          value.className = "chart-legend__study-value legend__study-value";
          value.textContent = study.error ? "!" : study.warning ? "!" : study.value;
          row.appendChild(value);
        }
        studies.appendChild(row);
        studyRows.set(study.id, { row, plots: plotRows });
      }
    }
    for (const study of generic) {
      const entry = studyRows.get(study.id);
      if (!entry) continue;
      entry.row.classList.toggle("is-hidden", !study.visible);
      for (const plot of study.plots) {
        const plotEntry = entry.plots.get(plot.id);
        if (!plotEntry) continue;
        plotEntry.value.textContent = study.error ? "!" : study.warning ? "!" : plot.value;
        plotEntry.node.classList.toggle("is-hidden", !plot.visible);
      }
    }
  }

  function render(payload) {
    if (!payload) return;
    setIdentity(payload);
    open.value.textContent = price(payload.bar.o);
    high.value.textContent = price(payload.bar.h);
    low.value.textContent = price(payload.bar.l);
    close.value.textContent = price(payload.bar.c);
    volume.value.textContent = formatCompact(payload.bar.v);
    dollarVolume.value.textContent = `$${formatCompact(payload.bar.v * payload.bar.c)}`;
    const up = payload.change >= 0;
    change.value.textContent = ` ${signedPrice(payload.change)}`.trim();
    change.value.classList.toggle("is-up", up);
    change.value.classList.toggle("is-down", !up);
    changePct.value.textContent = formatPercent(payload.changePct);
    changePct.value.classList.toggle("is-up", up);
    changePct.value.classList.toggle("is-down", !up);
    const day = lastDayText(chart, payload.symbol);
    if (day) {
      lastDay.textContent = `Day ${signedPrice(day.delta)} (${formatPercent(day.pct)})`;
      lastDay.classList.toggle("is-up", day.delta >= 0);
      lastDay.classList.toggle("is-down", day.delta < 0);
    } else {
      lastDay.textContent = "Day —";
      lastDay.classList.remove("is-up", "is-down");
    }
    const percentChart = chartTypeOption(payload.chartType).axisFormat === "percent";
    const status = chart.getSettings().statusLine;
    derived.node.hidden = !status.chartValues || !percentChart;
    derived.value.textContent = payload.chartValueLabel ?? "—";
    renderStudyRows(payload.genericStudies ?? []);
    applyStatus(chart.getSettings());
  }

  setIdentity(chart);
  applyCollapsed();
  applyStatus(chart.getSettings());

  return {
    element: root,
    render,
    applyStatus,
    setIdentity,
    setCollapsed,
    isCollapsed: () => collapsed,
    destroy() {
      root.remove();
      studyRows.clear();
    },
  };
}

const TOOLBAR_ACTIONS = [
  { id: "zoom-out", label: "Zoom out", action: (chart) => chart.zoomOut(), icon: "minus" },
  { id: "zoom-in", label: "Zoom in", action: (chart) => chart.zoomIn(), icon: "plus" },
  { id: "fit", label: "Fit content", action: (chart) => chart.fitContent(), icon: "fit" },
  { id: "pan-left", label: "Pan left", action: (chart) => chart.panByPixels(96), icon: "chevron", rotate: "left" },
  { id: "pan-right", label: "Pan right", action: (chart) => chart.panByPixels(-96), icon: "chevron", rotate: "right" },
  { id: "latest", label: "Scroll to latest", action: (chart) => chart.resetView(), icon: "latest" },
];

/** Bottom-center hover/focus toolbar for one chart cell. */
export function createChartToolbar(options) {
  const { cellId, chart } = options;
  const root = document.createElement("div");
  root.className = "chart-toolbar";
  root.dataset.cellToolbar = cellId;
  root.setAttribute("role", "toolbar");
  root.setAttribute("aria-label", `${chart.symbol} ${chart.timeframe} chart controls`);
  root.setAttribute("aria-hidden", "true");

  let visible = false;
  let hideTimer = null;
  let destroyed = false;
  let keyboardIntent = false;

  TOOLBAR_ACTIONS.forEach((definition) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chart-toolbar__button";
    button.dataset.chartAction = definition.id;
    button.setAttribute("aria-label", definition.label);
    button.title = definition.label;
    button.innerHTML = `<span class="chart-toolbar__icon${definition.rotate ? ` is-${definition.rotate}` : ""}">${icon(definition.icon, 14)}</span>`;
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (chart.destroyed) return;
      definition.action(chart);
      show();
    });
    root.appendChild(button);
  });
  function cancelHide() {
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = null;
  }

  function scheduleHide(delay = 650) {
    cancelHide();
    hideTimer = setTimeout(() => {
      hideTimer = null;
      hide();
    }, delay);
  }

  function show() {
    if (destroyed || chart.destroyed) return;
    cancelHide();
    if (visible) return;
    visible = true;
    root.classList.add("is-visible");
    root.setAttribute("aria-hidden", "false");
  }

  function hide() {
    cancelHide();
    if (!visible) return;
    if (root.contains(document.activeElement)) return;
    visible = false;
    root.classList.remove("is-visible");
    root.setAttribute("aria-hidden", "true");
  }

  function localPoint(event) {
    const rect = chart.host.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top, width: rect.width, height: rect.height };
  }

  function onPointerMove(event) {
    if (root.contains(event.target)) {
      show();
      return;
    }
    const point = localPoint(event);
    if (shouldRevealChartToolbar(point, point)) {
      show();
    } else {
      scheduleHide(500);
    }
  }

  function onPointerLeave() {
    scheduleHide(120);
  }

  function onPointerEnterToolbar() {
    cancelHide();
    show();
  }

  function onPointerLeaveToolbar() {
    scheduleHide(320);
  }

  function onFocusIn(event) {
    if (root.contains(event.target) || keyboardIntent) show();
  }

  function onDocumentKeyDown(event) {
    if (event.key === "Tab") keyboardIntent = true;
  }

  function onDocumentPointerDown() {
    keyboardIntent = false;
  }

  function onFocusOut(event) {
    const next = event.relatedTarget;
    if (next instanceof Node && (chart.host.contains(next) || root.contains(next))) return;
    scheduleHide(120);
  }

  chart.host.addEventListener("pointermove", onPointerMove);
  chart.host.addEventListener("pointerleave", onPointerLeave);
  chart.host.addEventListener("focusin", onFocusIn);
  chart.host.addEventListener("focusout", onFocusOut);
  document.addEventListener("keydown", onDocumentKeyDown, true);
  document.addEventListener("pointerdown", onDocumentPointerDown, true);
  root.addEventListener("pointerenter", onPointerEnterToolbar);
  root.addEventListener("pointerleave", onPointerLeaveToolbar);

  function setIdentity(source) {
    root.setAttribute("aria-label", `${source.symbol} ${source.timeframe} chart controls`);
  }

  return {
    element: root,
    show,
    hide,
    isVisible: () => visible,
    setIdentity,
    destroy() {
      destroyed = true;
      cancelHide();
      chart.host.removeEventListener("pointermove", onPointerMove);
      chart.host.removeEventListener("pointerleave", onPointerLeave);
      chart.host.removeEventListener("focusin", onFocusIn);
      chart.host.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("keydown", onDocumentKeyDown, true);
      document.removeEventListener("pointerdown", onDocumentPointerDown, true);
      root.remove();
    },
  };
}
