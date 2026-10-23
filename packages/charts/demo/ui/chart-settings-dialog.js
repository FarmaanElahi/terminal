import {
  DEFAULT_CHART_SETTINGS,
  applyChartSymbolPreset,
  chartSymbolFamily,
  cloneChartSettings,
  symbolPresetsForChartType,
} from "../../src/core/chart-settings.js";
import { chartTypeOption } from "../../src/core/chart-types.js";
import { icon } from "./icons.js";

const SECTIONS = [
  { id: "symbol", label: "Symbol", icon: "candles" },
  { id: "status", label: "Status line", icon: "status" },
  { id: "scales", label: "Scales and lines", icon: "scale" },
  { id: "canvas", label: "Canvas", icon: "canvas" },
  { id: "trading", label: "Trading", icon: "trade" },
  { id: "alerts", label: "Alerts", icon: "bell" },
  { id: "events", label: "Events", icon: "calendar" },
];

const FAMILY_LABEL = {
  candle: "Candles and derived candle series",
  bar: "OHLC / HLC / high-low bars",
  line: "Close-line series",
  area: "Close-line and area series",
  columns: "Columns and line-break columns",
  baseline: "Baseline series",
  point: "Point & figure columns",
};

const COLOR_FALLBACKS = {
  "appearance.background": (theme) => theme.bg,
  "appearance.paneBackground": (theme) => theme.pane,
  "appearance.axisBackground": (theme) => theme.axis,
  "appearance.gridColor": (theme) => theme.grid,
  "appearance.axisTextColor": (theme) => theme.muted,
  "appearance.axisLineColor": (theme) => theme.separator,
  "appearance.crosshairColor": (theme) => theme.crosshair,
  "appearance.crosshairLabelBackground": (theme) => theme.crosshairLabelBackground ?? theme.chip,
  "appearance.lastPriceColor": (theme) => theme.lastPriceColor ?? theme.accent,
  "appearance.watermarkColor": (theme) => theme.watermarkColor ?? theme.text,
  "symbol.up": (theme) => theme.symbolUp ?? theme.up,
  "symbol.down": (theme) => theme.symbolDown ?? theme.down,
  "symbol.borderUp": (theme) => theme.borderUp ?? theme.up,
  "symbol.borderDown": (theme) => theme.borderDown ?? theme.down,
  "symbol.wickUp": (theme) => theme.wickUp ?? theme.up,
  "symbol.wickDown": (theme) => theme.wickDown ?? theme.down,
  "symbol.lineColor": (theme) => theme.lineColor ?? theme.series,
  "alerts.alertLineColor": (theme) => theme.alertLineColor ?? theme.accent,
};

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function getPath(target, path) {
  return path.split(".").reduce((value, key) => (value == null ? undefined : value[key]), target);
}

function setPath(target, path, value) {
  const keys = path.split(".");
  const last = keys.pop();
  if (!last) return;
  let cursor = target;
  for (const key of keys) {
    if (cursor[key] == null || typeof cursor[key] !== "object") cursor[key] = {};
    cursor = cursor[key];
  }
  cursor[last] = value;
}

function deletePath(target, path) {
  const keys = path.split(".");
  const last = keys.pop();
  if (!last) return;
  let cursor = target;
  for (const key of keys) {
    cursor = cursor?.[key];
    if (cursor == null) return;
  }
  delete cursor[last];
}

function hexColor(value) {
  if (typeof value !== "string") return null;
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!match) return null;
  const digits = match[1];
  if (digits.length === 3) {
    return `#${digits[0]}${digits[0]}${digits[1]}${digits[1]}${digits[2]}${digits[2]}`.toLowerCase();
  }
  return `#${digits}`.toLowerCase();
}

function resolvedColor(chart, path) {
  const fallback = COLOR_FALLBACKS[path];
  return fallback ? fallback(chart.theme) : chart.theme.text;
}

function field(labelText, control, note) {
  const row = element("div", "settings-row cs-field");
  const label = element("label", "cs-field__label");
  label.append(element("span", "cs-field__name", labelText), control);
  row.appendChild(label);
  if (note) row.appendChild(element("span", "cs-field__note", note));
  return row;
}

function plainRow(labelText, control, note) {
  const row = element("div", "settings-row cs-field");
  const label = element("label", "cs-field__label");
  const name = element("span", "cs-field__name", labelText);
  label.append(name, control);
  row.appendChild(label);
  if (note) row.appendChild(element("span", "cs-field__note", note));
  return row;
}

function group(title, note) {
  const box = element("section", "cs-group");
  box.appendChild(element("h3", "cs-group__title", title));
  if (note) box.appendChild(element("p", "cs-group__note", note));
  return box;
}

function hint(text) {
  return element("p", "cs-hint", text);
}

function unsupportedNote(text) {
  return element("p", "cs-hint cs-hint--unsupported", text);
}

export function createChartSettingsDialog({ getChart, onApplied, onTemplateLoaded, toast, trigger }) {
  const root = element("div", "modal chart-settings");
  root.id = "chart-settings";
  root.hidden = true;
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-labelledby", "chart-settings-title");
  root.innerHTML = `
    <div class="modal__scrim" data-close-chart-settings></div>
    <div class="modal__card chart-settings__card">
      <header class="chart-settings__head">
        <div class="chart-settings__heading">
          <div class="modal__eyebrow">Chart settings</div>
          <h2 id="chart-settings-title">Symbol</h2>
          <p class="chart-settings__sub" id="chart-settings-sub"></p>
        </div>
        <button type="button" class="icon-btn" id="close-chart-settings" aria-label="Close chart settings">${icon("close", 17)}</button>
      </header>
      <div class="chart-settings__layout">
        <nav class="chart-settings__nav" aria-label="Chart settings sections" role="tablist">
          ${SECTIONS.map((section) => `
            <button type="button" class="chart-settings__nav-item" data-section="${section.id}" role="tab" aria-selected="false">
              <span class="chart-settings__nav-icon" aria-hidden="true">${icon(section.icon, 16)}</span>
              <span>${section.label}</span>
            </button>`).join("")}
        </nav>
        <div class="chart-settings__content" id="chart-settings-content" role="tabpanel"></div>
      </div>
      <footer class="chart-settings__foot">
        <div class="chart-settings__foot-left">
          <details class="chart-settings__menu" id="chart-settings-template-menu">
            <summary class="btn btn--ghost">Template</summary>
            <div class="chart-settings__menu-panel">
              <button type="button" class="chart-settings__menu-item" data-template="current">Use current chart settings</button>
              <button type="button" class="chart-settings__menu-item" data-template="default">Load default settings</button>
              <span class="chart-settings__menu-rule" role="presentation"></span>
              <button type="button" class="chart-settings__menu-item" data-template="save">Save chart template…</button>
              <button type="button" class="chart-settings__menu-item" data-template="load">Load chart template…</button>
              <p class="chart-settings__menu-note">Loading a template applies the whole chart document immediately; Cancel only discards draft changes.</p>
            </div>
          </details>
          <button type="button" class="btn btn--ghost" id="reset-chart-settings">Reset defaults</button>
        </div>
        <div class="chart-settings__foot-right">
          <button type="button" class="btn btn--ghost" id="cancel-chart-settings">Cancel</button>
          <button type="button" class="btn btn--primary" id="apply-chart-settings">Ok</button>
        </div>
        <input type="file" id="chart-settings-file" accept="application/json,.json" hidden>
      </footer>
    </div>`;

  const title = root.querySelector("#chart-settings-title");
  const sub = root.querySelector("#chart-settings-sub");
  const content = root.querySelector("#chart-settings-content");
  const closeButton = root.querySelector("#close-chart-settings");
  const navButtons = [...root.querySelectorAll("[data-section]")];
  const templateMenu = root.querySelector("#chart-settings-template-menu");
  const fileInput = root.querySelector("#chart-settings-file");

  let draft = null;
  let activeSection = "symbol";
  let open = false;
  let lastFocused = null;

  const chart = () => getChart();

  function renderHeader() {
    const current = chart();
    if (!current) return;
    title.textContent = SECTIONS.find((section) => section.id === activeSection)?.label ?? "Chart settings";
    sub.textContent =
      activeSection === "symbol"
        ? FAMILY_LABEL[chartSymbolFamily(current.chartType)]
        : "Changes are applied to the chart when you press Ok.";
  }

  function colorField(path, labelText, note) {
    const current = chart();
    const raw = getPath(draft, path);
    const auto = raw == null;
    const resolved = auto ? resolvedColor(current, path) : raw;
    const row = field(labelText, element("span"), note);
    const control = row.querySelector(".cs-field__label > span:last-child");
    const wrap = element("span", "cs-color");
    const swatch = element("span", "cs-color__swatch");
    swatch.style.background = resolved;
    swatch.title = `Effective: ${resolved}`;
    const input = element("input", "cs-color__input");
    input.type = "color";
    input.value = hexColor(resolved) ?? "#000000";
    input.dataset.settingPath = path;
    input.setAttribute("aria-label", `${labelText} color`);
    const autoButton = element("button", "cs-auto", "Auto");
    autoButton.type = "button";
    autoButton.setAttribute("aria-pressed", String(auto));
    autoButton.title = auto ? "Using the resolved theme color" : "Clear this override and use the theme color";
    autoButton.disabled = auto;

    input.addEventListener("input", () => {
      setPath(draft, path, input.value);
      swatch.style.background = input.value;
      swatch.title = `Effective: ${input.value}`;
      autoButton.disabled = false;
      autoButton.setAttribute("aria-pressed", "false");
    });
    autoButton.addEventListener("click", () => {
      setPath(draft, path, null);
      renderSection();
    });
    wrap.append(swatch, input, autoButton);
    control.replaceWith(wrap);
    if (auto) row.classList.add("is-auto");
    return row;
  }

  function checkboxField(path, labelText, { disabled = false, note } = {}) {
    const row = element("label", "cs-check");
    const input = element("input");
    input.type = "checkbox";
    input.checked = getPath(draft, path) === true;
    input.disabled = disabled;
    input.dataset.settingPath = path;
    input.addEventListener("change", () => setPath(draft, path, input.checked));
    const text = element("span", "cs-check__label", labelText);
    row.append(input, text);
    if (note) row.appendChild(element("span", "cs-check__note", note));
    if (disabled) row.classList.add("is-disabled");
    return row;
  }

  function selectField(path, labelText, options, { disabled = false, note } = {}) {
    const select = element("select", "cs-select");
    select.dataset.settingPath = path;
    for (const option of options) {
      const node = element("option", null, option.label);
      node.value = option.value;
      select.appendChild(node);
    }
    const value = getPath(draft, path);
    select.value = value == null ? "" : String(value);
    if (disabled) select.disabled = true;
    select.addEventListener("change", () => setPath(draft, path, select.value));
    return plainRow(labelText, select, note);
  }

  function numberField(path, labelText, { min, max, step, placeholder, disabled = false, note } = {}) {
    const input = element("input", "cs-number");
    input.type = "number";
    input.dataset.settingPath = path;
    input.inputMode = "decimal";
    if (min != null) input.min = String(min);
    if (max != null) input.max = String(max);
    if (step != null) input.step = String(step);
    if (placeholder) input.placeholder = placeholder;
    const value = getPath(draft, path);
    input.value = value == null || value === "" ? "" : String(value);
    if (disabled) input.disabled = true;
    input.addEventListener("input", () => {
      if (input.value.trim() === "") {
        deletePath(draft, path);
        return;
      }
      const next = Number(input.value);
      if (Number.isFinite(next)) setPath(draft, path, next);
    });
    return plainRow(labelText, input, note);
  }

  function rangeField(path, labelText, { min = 0, max = 1, step = 0.05, format, note } = {}) {
    const wrap = element("span", "cs-range");
    const input = element("input", "cs-range__input");
    input.type = "range";
    input.dataset.settingPath = path;
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    const value = Number(getPath(draft, path) ?? 0);
    input.value = String(value);
    const output = element("output", "cs-range__value");
    const formatValue = format ?? ((next) => next.toFixed(2));
    output.textContent = formatValue(value);
    input.addEventListener("input", () => {
      const next = Number(input.value);
      setPath(draft, path, next);
      output.textContent = formatValue(next);
    });
    wrap.append(input, output);
    return plainRow(labelText, wrap, note);
  }

  function sectionIntro(titleText, description) {
    const head = element("div", "cs-intro");
    head.append(element("h3", "cs-intro__title", titleText), element("p", "cs-intro__text", description));
    return head;
  }

  function renderSymbol() {
    const current = chart();
    const chartType = current.chartType;
    const option = chartTypeOption(chartType);
    const family = chartSymbolFamily(chartType);
    content.replaceChildren(
      sectionIntro(
        option.label,
        `${FAMILY_LABEL[family]}. Controls in this pane only affect the active painter; per-type inputs are shared with the renderer registry.`,
      ),
    );

    const presets = group("Preset", "Presets change symbol-pane controls only. Chart-type inputs below are preserved.");
    const presetRow = element("div", "cs-preset-row");
    const presetSelect = element("select", "cs-select");
    presetSelect.setAttribute("aria-label", "Symbol preset");
    const defaultOption = element("option", null, "Custom / default");
    defaultOption.value = "default";
    presetSelect.appendChild(defaultOption);
    for (const preset of symbolPresetsForChartType(chartType)) {
      const node = element("option", null, preset.label);
      node.value = preset.id;
      presetSelect.appendChild(node);
    }
    const selectedPreset = getPath(draft, "symbol.preset");
    presetSelect.value = symbolPresetsForChartType(chartType).some((preset) => preset.id === selectedPreset)
      ? selectedPreset
      : "default";
    presetSelect.addEventListener("change", () => {
      draft.symbol = applyChartSymbolPreset(draft.symbol, chartType, presetSelect.value);
      renderSection();
    });
    presetRow.append(presetSelect);
    presets.appendChild(presetRow);
    content.appendChild(presets);

    if (family === "candle") {
      const colors = group("Colors", "Body, border, and wick colors resolve into the canvas theme on Ok.");
      colors.append(
        colorField("symbol.up", "Body up"),
        colorField("symbol.down", "Body down"),
        colorField("symbol.borderUp", "Border up"),
        colorField("symbol.borderDown", "Border down"),
        colorField("symbol.wickUp", "Wick up"),
        colorField("symbol.wickDown", "Wick down"),
      );
      content.appendChild(colors);

      const anatomy = group("Body and wick", "Visibility and stroke geometry are honored by candle, hollow, Renko, and Heikin Ashi painters.");
      anatomy.append(
        checkboxField("symbol.bodyVisible", "Show bodies"),
        checkboxField("symbol.borderVisible", "Show borders"),
        checkboxField("symbol.wickVisible", "Show wicks"),
        rangeField("symbol.borderWidth", "Border width", { min: 0.5, max: 3, step: 0.5, format: (value) => `${value.toFixed(1)} px` }),
        checkboxField("symbol.hollowUp", "Hollow up bodies"),
        checkboxField("symbol.hollowDown", "Hollow down bodies"),
      );
      if (chartType === "hollow") {
        anatomy.appendChild(hint("The Hollow candles painter always renders rising bodies hollow; the Hollow up switch extends that to other candle types."));
      }
      content.appendChild(anatomy);
    } else if (family === "bar") {
      const colors = group("Bar colors", "OHLC and HLC bars are strokes; the up/down colors drive both the high-low stem and the open/close ticks.");
      colors.append(colorField("symbol.up", "Up"), colorField("symbol.down", "Down"));
      content.appendChild(colors);

      const geometry = group("Bar style", "Bar width and opacity are honored by the OHLC, HLC, classic HLC, and high-low painters.");
      geometry.append(
        selectField("symbol.barWidth", "Width", [
          { value: "thin", label: "Thin" },
          { value: "normal", label: "Normal" },
          { value: "thick", label: "Thick" },
        ]),
        rangeField("symbol.barOpacity", "Opacity", { min: 0.2, max: 1, step: 0.05, format: (value) => `${Math.round(value * 100)}%` }),
        unsupportedNote("Border controls do not apply to stroke-only OHLC/HLC bars. Use width and opacity instead."),
      );
      content.appendChild(geometry);
    } else if (family === "columns") {
      const colors = group("Columns", "The Columns and Line break painters share filled columns.");
      colors.append(
        colorField("symbol.up", "Up"),
        colorField("symbol.down", "Down"),
        selectField("symbol.barWidth", "Width", [
          { value: "thin", label: "Thin" },
          { value: "normal", label: "Normal" },
          { value: "thick", label: "Thick" },
        ]),
        rangeField("symbol.barOpacity", "Opacity", { min: 0.2, max: 1, step: 0.05, format: (value) => `${Math.round(value * 100)}%` }),
        checkboxField("symbol.barBorderVisible", "Show column borders"),
        rangeField("symbol.barBorderWidth", "Border width", { min: 0.5, max: 3, step: 0.5, format: (value) => `${value.toFixed(1)} px` }),
      );
      content.appendChild(colors);
    } else if (family === "area" || family === "baseline") {
      const line = group("Line", "The close-line, step, area, baseline, and drawdown painters all read this line style.");
      line.append(
        colorField("symbol.lineColor", "Line color"),
        rangeField("symbol.lineWidth", "Line width", { min: 0.5, max: 4, step: 0.5, format: (value) => `${value.toFixed(1)} px` }),
        selectField("symbol.lineStyle", "Line style", [
          { value: "solid", label: "Solid" },
          { value: "dashed", label: "Dashed" },
          { value: "dotted", label: "Dotted" },
        ]),
      );
      content.appendChild(line);

      const fill = group("Fill");
      fill.append(
        checkboxField("symbol.fillVisible", "Show fill"),
        rangeField("symbol.fillOpacity", "Fill opacity", { min: 0, max: 1, step: 0.05, format: (value) => `${Math.round(value * 100)}%` }),
      );
      if (family === "baseline") {
        fill.appendChild(
          numberField("symbol.chartTypeOptions.baselinePrice", "Baseline price", {
            step: 0.01,
            placeholder: "First visible close",
            note: "Blank uses the first visible close.",
          }),
        );
      }
      content.appendChild(fill);
    } else if (family === "line") {
      const line = group("Line", "Line, line-with-markers, step, and Kagi painters read this style.");
      line.append(
        colorField("symbol.lineColor", "Line color"),
        rangeField("symbol.lineWidth", "Line width", { min: 0.5, max: 4, step: 0.5, format: (value) => `${value.toFixed(1)} px` }),
        selectField("symbol.lineStyle", "Line style", [
          { value: "solid", label: "Solid" },
          { value: "dashed", label: "Dashed" },
          { value: "dotted", label: "Dotted" },
        ]),
      );
      if (chartType === "line-markers") {
        line.appendChild(
          selectField("symbol.barWidth", "Marker size", [
            { value: "thin", label: "Small" },
            { value: "normal", label: "Normal" },
            { value: "thick", label: "Large" },
          ]),
        );
      }
      content.appendChild(line);
    } else if (family === "point") {
      const symbols = group("Point & figure", "X and O columns use the up/down colors; width scales the marker radius.");
      symbols.append(
        colorField("symbol.up", "X columns"),
        colorField("symbol.down", "O columns"),
        selectField("symbol.barWidth", "Marker size", [
          { value: "thin", label: "Small" },
          { value: "normal", label: "Normal" },
          { value: "thick", label: "Large" },
        ]),
        rangeField("symbol.barOpacity", "Opacity", { min: 0.2, max: 1, step: 0.05, format: (value) => `${Math.round(value * 100)}%` }),
      );
      content.appendChild(symbols);
    }

    if (family === "candle" || family === "line" || family === "area") {
      const lines = group("Price line");
      lines.append(
        checkboxField("symbol.priceLineVisible", "Show last-price line"),
        checkboxField("symbol.lastPriceLabelVisible", "Show last-price label"),
      );
      content.appendChild(lines);
    }

    const options = group("Chart-type inputs", "These fields feed ChartTypeOptions and the source renderer; blanks use deterministic defaults.");
    let added = false;
    if (chartType === "renko") {
      options.appendChild(numberField("symbol.chartTypeOptions.renkoBrickSize", "Brick size", { min: 0.01, step: 0.01, placeholder: "1% of first close" }));
      added = true;
    }
    if (chartType === "line-break") {
      options.appendChild(numberField("symbol.chartTypeOptions.lineBreakLines", "Prior lines", { min: 1, step: 1, placeholder: "3" }));
      added = true;
    }
    if (chartType === "kagi") {
      options.appendChild(numberField("symbol.chartTypeOptions.kagiReversal", "Reversal amount", { min: 0.01, step: 0.01, placeholder: "1% of first close" }));
      added = true;
    }
    if (chartType === "point-figure") {
      options.appendChild(numberField("symbol.chartTypeOptions.pointFigureBoxSize", "Box size", { min: 0.01, step: 0.01, placeholder: "1% of first close" }));
      options.appendChild(numberField("symbol.chartTypeOptions.pointFigureReversal", "Reversal (boxes)", { min: 1, step: 1, placeholder: "3" }));
      added = true;
    }
    if (!added) options.appendChild(hint("This painter has no per-chart-type inputs in the current renderer."));
    content.appendChild(options);
  }

  function renderStatus() {
    content.replaceChildren(
      sectionIntro("Status line", "The status line is DOM, not canvas. Identity uses feed symbol, timeframe and exchange; the title text chooses symbol or description. Toggles are persisted in the chart document."),
    );
    const general = group("Visibility");
    general.append(
      checkboxField("statusLine.visible", "Show status line"),
      checkboxField("statusLine.logo", "Logo badge"),
      checkboxField("statusLine.title", "Title"),
      selectField("statusLine.titleMode", "Title text", [
        { value: "symbol", label: "Symbol" },
        { value: "description", label: "Description" },
      ]),
      checkboxField("statusLine.marketStatus", "Market / exchange"),
      checkboxField("statusLine.chartValues", "OHLC values"),
      checkboxField("statusLine.barChange", "Bar change"),
      checkboxField("statusLine.volume", "Volume"),
      checkboxField("statusLine.buySell", "Buy / sell", {
        disabled: true,
        note: "No quote book is available in the engine.",
      }),
    );
    content.appendChild(general);

    const indicators = group("Indicators", "Titles, inputs, values, and row backgrounds apply to generic study legend rows.");
    indicators.append(
      checkboxField("statusLine.indicatorTitles", "Indicator titles"),
      checkboxField("statusLine.indicatorInputs", "Indicator inputs"),
      checkboxField("statusLine.indicatorValues", "Indicator values"),
      checkboxField("statusLine.indicatorBackground", "Indicator background"),
    );
    content.appendChild(indicators);
  }

  function renderScales() {
    const current = chart();
    content.replaceChildren(
      sectionIntro("Scales and lines", "Scale mode, axis colors, grid lines, and the last-price line resolve into the canvas theme and renderer."),
    );
    const scaleGroup = group("Scale");
    scaleGroup.append(
      selectField("scales.mode", "Scale mode", [
        { value: "linear", label: "Linear" },
        { value: "log", label: "Logarithmic" },
        { value: "percent", label: "Percent" },
      ], {
        disabled: current.chartType === "drawdown",
        note: current.chartType === "drawdown" ? "Drawdowns always use a percent-labelled value axis." : undefined,
      }),
      colorField("appearance.axisTextColor", "Scale text color"),
      colorField("appearance.axisLineColor", "Axis line color"),
    );
    content.appendChild(scaleGroup);

    const gridGroup = group("Grid lines");
    gridGroup.append(
      checkboxField("appearance.gridVisible", "Show grid"),
      checkboxField("scales.gridHorizontal", "Horizontal lines"),
      checkboxField("scales.gridVertical", "Vertical lines"),
      colorField("appearance.gridColor", "Grid color"),
      selectField("appearance.gridStyle", "Grid style", [
        { value: "solid", label: "Solid" },
        { value: "dashed", label: "Dashed" },
        { value: "dotted", label: "Dotted" },
      ]),
    );
    content.appendChild(gridGroup);

    const lines = group("Lines");
    lines.append(
      checkboxField("appearance.lastPriceVisible", "Enable last-price overlay", {
        note: "Master switch for the line and label below.",
      }),
      checkboxField("symbol.priceLineVisible", "Show last-price line"),
      checkboxField("symbol.lastPriceLabelVisible", "Show last-price label"),
      colorField("appearance.lastPriceColor", "Last-price color"),
      checkboxField("scales.countdown", "Countdown to bar close", {
        disabled: true,
        note: "The engine does not paint a countdown; no behavior is simulated.",
      }),
      checkboxField("scales.sessionBreaks", "Session breaks", {
        disabled: true,
        note: "Session calendars and separator painting are not implemented.",
      }),
      checkboxField("scales.lockPriceToBarRatio", "Lock price to bar ratio", {
        disabled: true,
        note: "Ratio locking is not implemented by the scale controller.",
      }),
    );
    content.appendChild(lines);

    const interaction = group("Interaction", "These are the existing wheel and inertia settings; they are preserved from the previous appearance panel.");
    interaction.append(
      selectField("interaction.wheelMode", "Wheel", [
        { value: "zoom", label: "Zoom" },
        { value: "pan", label: "Pan" },
      ]),
      checkboxField("interaction.momentum", "Inertia after a fling"),
    );
    content.appendChild(interaction);
  }

  function renderCanvas() {
    content.replaceChildren(
      sectionIntro("Canvas", "Backgrounds, watermark, crosshair, and series colors feed the resolved theme used by every canvas layer. Volume style belongs to the volume indicator."),
    );
    const backgrounds = group("Backgrounds");
    backgrounds.append(
      colorField("appearance.background", "Background"),
      colorField("appearance.paneBackground", "Pane background"),
      colorField("appearance.axisBackground", "Axis background"),
    );
    content.appendChild(backgrounds);

    const watermark = group("Watermark");
    watermark.append(
      checkboxField("appearance.watermarkVisible", "Show watermark"),
      colorField("appearance.watermarkColor", "Watermark color"),
      rangeField("appearance.watermarkOpacity", "Opacity", {
        min: 0,
        max: 0.2,
        step: 0.005,
        format: (value) => value.toFixed(3),
      }),
    );
    content.appendChild(watermark);

    const crosshair = group("Crosshair");
    crosshair.append(
      checkboxField("appearance.crosshairVisible", "Show crosshair"),
      colorField("appearance.crosshairColor", "Crosshair color"),
      selectField("appearance.crosshairStyle", "Crosshair style", [
        { value: "solid", label: "Solid" },
        { value: "dashed", label: "Dashed" },
        { value: "dotted", label: "Dotted" },
      ]),
      colorField("appearance.crosshairLabelBackground", "Axis label background"),
    );
    content.appendChild(crosshair);

    const series = group("Series colors", "These are the same values exposed in the Symbol pane; there is no second settings path.");
    series.append(
      colorField("symbol.up", "Candle / bar up"),
      colorField("symbol.down", "Candle / bar down"),
      colorField("symbol.lineColor", "Line / area color"),
    );
    content.appendChild(series);

    const margins = group(
      "Margins",
      "Top and bottom percentages add asymmetric price breathing room. Left and right bars set the resting space around the data; past and future limits define how far the chart can pan into empty timeline space.",
    );
    margins.append(
      numberField("margins.topPercent", "Top %", { min: 0, max: 100, step: 1 }),
      numberField("margins.bottomPercent", "Bottom %", { min: 0, max: 100, step: 1 }),
      numberField("margins.leftBars", "Left bars", { min: 0, max: 5000, step: 1 }),
      numberField("margins.rightBars", "Right bars", {
        min: 0,
        max: 5000,
        step: 1,
        note: "Empty bars kept between the last candle and the price scale.",
      }),
      numberField("margins.pastBars", "Past limit (bars)", {
        min: 0,
        max: 5000,
        step: 1,
        note: "Maximum empty bars you can pan into before the first candle.",
      }),
      numberField("margins.futureBars", "Future limit (bars)", {
        min: 0,
        max: 5000,
        step: 1,
        note: "Maximum empty bars you can pan into after the last candle.",
      }),
      checkboxField("viewport.resetOnSymbolChange", "Reset view on symbol change", {
        note: "When off, keep bar spacing and the relative right offset where the new data permits.",
      }),
    );
    content.appendChild(margins);
  }

  function renderTrading() {
    content.replaceChildren(
      sectionIntro("Trading", "The engine has no order, position, or execution model. These switches are stored so templates remain forward-compatible, but no trading visuals are claimed or simulated."),
    );
    const panel = group("Trading visuals", "Disabled until a host supplies trade objects and the renderer has a painter for them.");
    panel.append(
      checkboxField("trading.showPositions", "Show positions", { disabled: true }),
      checkboxField("trading.showOrders", "Show orders", { disabled: true }),
      checkboxField("trading.showExecutions", "Show executions", { disabled: true }),
      checkboxField("trading.showAveragePriceLine", "Show average price line", { disabled: true }),
    );
    content.appendChild(panel);
    content.appendChild(unsupportedNote("Disabled controls are intentional: enabling them would fake behavior the engine cannot render."));
  }

  function renderAlerts() {
    const current = chart();
    content.replaceChildren(
      sectionIntro("Alerts", "Alert levels come from the host alert provider and are painted by the overlay layer. Alert creation and management live in the Alerts panel."),
    );
    const visual = group("Alert lines", `${current.getAlerts().length} alert${current.getAlerts().length === 1 ? "" : "s"} in this chart's scope.`);
    visual.append(
      checkboxField("alerts.showAlertLines", "Show alert lines"),
      checkboxField("alerts.showAlertLabels", "Show alert labels"),
      colorField("alerts.alertLineColor", "Alert line color"),
      selectField("alerts.alertLineStyle", "Alert line style", [
        { value: "solid", label: "Solid" },
        { value: "dashed", label: "Dashed" },
        { value: "dotted", label: "Dotted" },
      ]),
    );
    content.appendChild(visual);
  }

  function renderEvents() {
    content.replaceChildren(
      sectionIntro("Events", "The synthetic reference feed has no earnings, dividend, or split events. These switches are stored but no event markers are drawn."),
    );
    const panel = group("Corporate events", "Disabled until an event source and a marker painter exist.");
    panel.append(
      checkboxField("events.showEarnings", "Earnings", { disabled: true }),
      checkboxField("events.showDividends", "Dividends", { disabled: true }),
      checkboxField("events.showSplits", "Splits", { disabled: true }),
    );
    content.appendChild(panel);
    content.appendChild(unsupportedNote("This is a documented gap, not a hidden feature flag."));
  }

  const RENDERERS = {
    symbol: renderSymbol,
    status: renderStatus,
    scales: renderScales,
    canvas: renderCanvas,
    trading: renderTrading,
    alerts: renderAlerts,
    events: renderEvents,
  };

  function renderSection() {
    if (!draft) return;
    renderHeader();
    navButtons.forEach((button) => {
      const active = button.dataset.section === activeSection;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", String(active));
      button.tabIndex = active ? 0 : -1;
    });
    content.setAttribute("aria-labelledby", `chart-settings-tab-${activeSection}`);
    RENDERERS[activeSection]?.();
  }

  function selectSection(sectionId) {
    if (!RENDERERS[sectionId]) return;
    activeSection = sectionId;
    renderSection();
  }

  function openDialog({ section = "symbol" } = {}) {
    const current = chart();
    if (!current) return;
    draft = cloneChartSettings(current.getSettings());
    activeSection = section;
    lastFocused = document.activeElement;
    root.hidden = false;
    open = true;
    trigger?.setAttribute("aria-expanded", "true");
    document.addEventListener("keydown", onKeyDown, true);
    renderSection();
    closeButton.focus();
  }

  function closeDialog({ restoreFocus = true } = {}) {
    root.hidden = true;
    open = false;
    templateMenu.open = false;
    document.removeEventListener("keydown", onKeyDown, true);
    trigger?.setAttribute("aria-expanded", "false");
    if (restoreFocus) {
      if (lastFocused instanceof HTMLElement) lastFocused.focus();
      else trigger?.focus();
    }
  }

  function apply() {
    const current = chart();
    if (!current || !draft) return;
    current.setSettings(draft);
    const applied = current.getSettings();
    onApplied?.(applied);
    closeDialog();
    toast?.("Chart settings applied");
  }

  function resetDraft() {
    draft = cloneChartSettings(DEFAULT_CHART_SETTINGS);
    renderSection();
  }

  function onKeyDown(event) {
    if (!open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeDialog();
      return;
    }
    if (event.key !== "Tab") return;
    const card = root.querySelector(".chart-settings__card");
    const focusable = [...card.querySelectorAll(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
    )].filter((node) => node.offsetParent !== null || node === document.activeElement);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  navButtons.forEach((button) => {
    button.id = `chart-settings-tab-${button.dataset.section}`;
    button.addEventListener("click", () => selectSection(button.dataset.section));
  });
  root.querySelector("[data-close-chart-settings]").addEventListener("click", () => closeDialog());
  closeButton.addEventListener("click", () => closeDialog());
  root.querySelector("#cancel-chart-settings").addEventListener("click", () => closeDialog());
  root.querySelector("#apply-chart-settings").addEventListener("click", apply);
  root.querySelector("#reset-chart-settings").addEventListener("click", resetDraft);

  root.querySelector('[data-template="current"]').addEventListener("click", () => {
    const current = chart();
    if (!current) return;
    draft = cloneChartSettings(current.getSettings());
    templateMenu.open = false;
    renderSection();
  });
  root.querySelector('[data-template="default"]').addEventListener("click", () => {
    templateMenu.open = false;
    resetDraft();
  });
  root.querySelector('[data-template="save"]').addEventListener("click", () => {
    const current = chart();
    if (!current) return;
    const blob = new Blob([current.exportStateString()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `chart-template-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    templateMenu.open = false;
    toast?.("Chart template saved");
  });
  root.querySelector('[data-template="load"]').addEventListener("click", () => {
    templateMenu.open = false;
    fileInput.click();
  });
  fileInput.addEventListener("change", async () => {
    const current = chart();
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!current || !file) return;
    const raw = await file.text();
    if (!current.importState(raw)) {
      toast?.("That file is not a valid chart template");
      return;
    }
    draft = cloneChartSettings(current.getSettings());
    activeSection = current.chartType === "candle" ? "symbol" : activeSection;
    renderSection();
    onApplied?.(current.getSettings());
    onTemplateLoaded?.();
    toast?.("Chart template loaded");
  });

  return {
    root,
    open: openDialog,
    close: closeDialog,
    get isOpen() {
      return open;
    },
  };
}
