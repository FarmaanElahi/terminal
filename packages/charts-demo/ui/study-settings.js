/**
 * Schema-generated indicator settings form.
 *
 * The form is a pure DOM builder/reader so the shell owns modal lifecycle,
 * while the engine remains the source of truth for inputs and plot schemas.
 */

import { SYMBOLS } from "../../charts/src/core/data.js";
import { resolveStudyColor } from "../../charts/src/core/study-definitions.js";
import {
  allowedStudyPlotTypes,
  effectiveStudyConfig,
  normalizeStudyPlotType,
  studyPlotIsAlertable,
} from "../../charts/src/core/study-types.js";
import { scaleModeCompatible } from "../../charts/src/core/pane-layout.js";

const SOURCE_OPTIONS = ["close", "open", "high", "low", "volume", "hl2", "hlc3", "ohlc4"];
const PANE_OPTIONS = [
  { value: "auto", label: "Auto" },
  { value: "main", label: "Same as price" },
  { value: "separate", label: "Separate pane" },
];
const SCALE_OPTIONS = [
  { value: "price", label: "Price" },
  { value: "percent", label: "Percent" },
  { value: "bounded", label: "Bounded 0–100" },
  { value: "volume", label: "Volume" },
];
const PLOT_TYPE_OPTIONS = [
  { value: "line", label: "─  Line" },
  { value: "stepline", label: "┐  Step line" },
  { value: "line-breaks", label: "┄  Line with breaks" },
  { value: "step-breaks", label: "┐  Step line with breaks" },
  { value: "step-diamonds", label: "┐◆ Step line with diamonds" },
  { value: "histogram", label: "▥  Histogram" },
  { value: "columns", label: "▮  Columns" },
  { value: "area", label: "◭  Area" },
  { value: "area-breaks", label: "◭  Area with breaks" },
  { value: "marker", label: "◆  Marker" },
  { value: "cross", label: "×  Cross" },
  { value: "circles", label: "●  Circles" },
  { value: "chars", label: "A  Characters" },
  { value: "ohlc", label: "┼  OHLC bars" },
  { value: "candle", label: "▮  Candles" },
  { value: "bgcolor", label: "▧  Background color" },
  { value: "barcolor", label: "▮  Source bar color" },
];
const FILL_TYPES = new Set(["area", "area-breaks"]);
const MARKER_SHAPES = [
  ["arrow_up", "Arrow up"],
  ["arrow_down", "Arrow down"],
  ["triangle_up", "Triangle up"],
  ["triangle_down", "Triangle down"],
  ["circle", "Circle"],
  ["cross", "Cross"],
  ["xcross", "X cross"],
  ["square", "Square"],
  ["diamond", "Diamond"],
  ["flag", "Flag"],
  ["label_up", "Label up"],
  ["label_down", "Label down"],
];
const MARKER_LOCATIONS = [
  ["above_bar", "Above bar"],
  ["below_bar", "Below bar"],
  ["top", "Pane top"],
  ["bottom", "Pane bottom"],
  ["absolute", "Absolute value"],
];
const MARKER_TYPES = new Set(["marker", "chars"]);

function section(title, name, hint) {
  const node = document.createElement("div");
  node.className = "settings-section";
  node.dataset.settingsSection = name;
  const heading = document.createElement("div");
  heading.className = "settings-section__title";
  heading.textContent = title;
  node.appendChild(heading);
  if (hint) {
    const note = document.createElement("p");
    note.className = "settings-section__hint";
    note.textContent = hint;
    node.appendChild(note);
  }
  return node;
}

function row(labelText, control) {
  const label = document.createElement("label");
  label.className = "settings-row";
  const text = document.createElement("span");
  text.textContent = labelText;
  label.append(text, control);
  return label;
}

function colorValue(theme, color, fallback) {
  const resolved = resolveStudyColor(theme, color);
  if (/^#[0-9a-f]{6}$/i.test(resolved)) return resolved;
  if (/^#[0-9a-f]{3}$/i.test(resolved)) {
    return `#${resolved.slice(1).split("").map((part) => part + part).join("")}`;
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(resolved);
  if (rgb) {
    const [r, g, b] = rgb[1].split(/[,\s/]+/).map(Number);
    if ([r, g, b].every((value) => Number.isFinite(value))) {
      return `#${[r, g, b].map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0")).join("")}`;
    }
  }
  return fallback;
}

/** Standard three-tab indicator settings shell: Inputs, Style, Visibility. */
function settingsTabs(container) {
  const tabBar = document.createElement("div");
  tabBar.className = "settings-tabs";
  tabBar.setAttribute("role", "tablist");
  const panels = {};
  const buttons = {};
  for (const [id, label] of [
    ["inputs", "Inputs"],
    ["style", "Style"],
    ["visibility", "Visibility"],
  ]) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "settings-tab";
    button.id = `study-tab-${id}`;
    button.dataset.studyTab = id;
    button.setAttribute("role", "tab");
    button.setAttribute("aria-controls", `study-tab-panel-${id}`);
    button.setAttribute("aria-selected", id === "inputs" ? "true" : "false");
    button.tabIndex = id === "inputs" ? 0 : -1;
    button.textContent = label;
    tabBar.appendChild(button);
    buttons[id] = button;

    const panel = document.createElement("div");
    panel.className = "settings-tab-panel";
    panel.id = `study-tab-panel-${id}`;
    panel.dataset.studyTabPanel = id;
    panel.hidden = id !== "inputs";
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", `study-tab-${id}`);
    panels[id] = panel;
    container.appendChild(panel);
  }
  const activate = (id) => {
    for (const [candidate, other] of Object.entries(buttons)) {
      const active = candidate === id;
      other.classList.toggle("is-active", active);
      other.setAttribute("aria-selected", active ? "true" : "false");
      other.tabIndex = active ? 0 : -1;
      panels[candidate].hidden = !active;
    }
    buttons[id]?.focus();
  };
  for (const [id, button] of Object.entries(buttons)) {
    button.addEventListener("click", () => activate(id));
    button.addEventListener("keydown", (event) => {
      const order = ["inputs", "style", "visibility"];
      const current = order.indexOf(id);
      let next = null;
      if (event.key === "ArrowLeft") next = order[(current - 1 + order.length) % order.length];
      else if (event.key === "ArrowRight") next = order[(current + 1) % order.length];
      else if (event.key === "Home") next = order[0];
      else if (event.key === "End") next = order[order.length - 1];
      if (!next) return;
      event.preventDefault();
      activate(next);
    });
    button.classList.toggle("is-active", id === "inputs");
  }
  container.prepend(tabBar);
  return panels;
}

function optionsFor(schema) {
  if (schema.type === "source") return SOURCE_OPTIONS;
  if (schema.type === "symbol") return SYMBOLS;
  if (schema.type === "timeframe") return schema.options ?? [];
  return schema.options ?? [];
}

function makeInputControl(schema, value) {
  let control;
  if (schema.type === "number") {
    control = document.createElement("input");
    control.type = "number";
    control.step = String(schema.step ?? 1);
    if (schema.min != null) control.min = String(schema.min);
    if (schema.max != null) control.max = String(schema.max);
    control.value = String(value ?? schema.default ?? 0);
  } else if (schema.type === "boolean") {
    control = document.createElement("input");
    control.type = "checkbox";
    control.checked = typeof value === "boolean" ? value : !!schema.default;
  } else if (schema.type === "color") {
    control = document.createElement("input");
    control.type = "color";
    control.value = typeof value === "string" && value.startsWith("#") ? value : "#d7a45f";
  } else {
    control = document.createElement("select");
    const options = optionsFor(schema);
    for (const option of options) {
      const item = document.createElement("option");
      item.value = option;
      item.textContent = option;
      control.appendChild(item);
    }
    control.value = String(value ?? schema.default ?? options[0] ?? "");
  }
  control.dataset.studyInput = schema.id;
  control.dataset.inputType = schema.type;
  return control;
}

function plotRow(definition, plot, current, theme, hasColorOverride, evaluation) {
  const rowNode = document.createElement("div");
  rowNode.className = "plot-settings";
  rowNode.dataset.plotId = plot.id;

  const head = document.createElement("div");
  head.className = "plot-settings__head";
  const name = document.createElement("span");
  name.className = "plot-settings__name";
  name.textContent = plot.title;
  const show = document.createElement("label");
  show.className = "plot-settings__show";
  const visible = document.createElement("input");
  visible.type = "checkbox";
  visible.dataset.plotVisible = plot.id;
  visible.checked = current.visible !== false;
  show.append(visible, document.createTextNode("Show"));
  head.append(name, show);

  const typeRow = document.createElement("label");
  typeRow.className = "plot-settings__type";
  const typeLabel = document.createElement("span");
  typeLabel.textContent = "Render type";
  const type = document.createElement("select");
  type.dataset.plotType = plot.id;
  const allowed = new Set(
    allowedStudyPlotTypes(plot).map((item) =>
      normalizeStudyPlotType(item)
    ),
  );
  allowed.add(normalizeStudyPlotType(current.type));
  for (const option of PLOT_TYPE_OPTIONS) {
    if (!allowed.has(normalizeStudyPlotType(option.value))) continue;
    const item = document.createElement("option");
    item.value = option.value;
    item.textContent = option.label;
    type.appendChild(item);
  }
  type.value = current.type;
  typeRow.append(typeLabel, type);

  const output = document.createElement("div");
  output.className = "plot-settings__subhead";
  output.textContent = "Output values";

  const grid = document.createElement("div");
  grid.className = "plot-settings__grid";

  const colorLabel = document.createElement("label");
  colorLabel.append(document.createTextNode("Color"));
  const color = document.createElement("input");
  color.type = "color";
  color.dataset.plotColor = plot.id;
  color.value = colorValue(theme, current.color ?? plot.color, "#7cc8d8");
  color.dataset.initialColor = color.value;
  color.dataset.colorOverride = hasColorOverride ? "true" : "false";
  colorLabel.appendChild(color);

  const widthLabel = document.createElement("label");
  widthLabel.append(document.createTextNode("Width"));
  const width = document.createElement("input");
  width.type = "number";
  width.min = "0.5";
  width.max = "6";
  width.step = "0.5";
  width.dataset.plotWidth = plot.id;
  width.value = String(current.width ?? 1.5);
  widthLabel.appendChild(width);

  const dashLabel = document.createElement("label");
  dashLabel.append(document.createTextNode("Line"));
  const dash = document.createElement("select");
  dash.dataset.plotDash = plot.id;
  for (const value of ["solid", "dashed", "dotted"]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    dash.appendChild(option);
  }
  dash.value = current.dash ?? "solid";
  dashLabel.appendChild(dash);

  const opacityLabel = document.createElement("label");
  opacityLabel.append(document.createTextNode("Opacity"));
  const opacity = document.createElement("input");
  opacity.type = "number";
  opacity.min = "0";
  opacity.max = "1";
  opacity.step = "0.05";
  opacity.dataset.plotOpacity = plot.id;
  opacity.value = String(current.opacity ?? 1);
  opacityLabel.appendChild(opacity);

  const shapeLabel = document.createElement("label");
  shapeLabel.append(document.createTextNode("Shape"));
  const shape = document.createElement("select");
  shape.dataset.plotMarkerShape = plot.id;
  for (const [value, label] of MARKER_SHAPES) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    shape.appendChild(option);
  }
  shape.value = current.markerShape ?? plot.markerShape ?? "circle";
  shapeLabel.appendChild(shape);

  const locationLabel = document.createElement("label");
  locationLabel.append(document.createTextNode("Location"));
  const location = document.createElement("select");
  location.dataset.plotMarkerLocation = plot.id;
  for (const [value, label] of MARKER_LOCATIONS) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    location.appendChild(option);
  }
  location.value = current.markerLocation ?? plot.markerLocation ?? "above_bar";
  locationLabel.appendChild(location);

  const sizeLabel = document.createElement("label");
  sizeLabel.append(document.createTextNode("Size"));
  const size = document.createElement("input");
  size.type = "number";
  size.min = "4";
  size.max = "48";
  size.step = "1";
  size.dataset.plotSize = plot.id;
  size.value = String(current.size ?? plot.size ?? 6);
  sizeLabel.appendChild(size);

  const offsetLabel = document.createElement("label");
  offsetLabel.append(document.createTextNode("Offset"));
  const offset = document.createElement("input");
  offset.type = "number";
  offset.min = "-500";
  offset.max = "500";
  offset.step = "1";
  offset.dataset.plotOffset = plot.id;
  offset.value = String(current.offset ?? plot.offset ?? 0);
  offsetLabel.appendChild(offset);

  const textColorLabel = document.createElement("label");
  textColorLabel.append(document.createTextNode("Text"));
  const textColor = document.createElement("input");
  textColor.type = "color";
  textColor.dataset.plotTextColor = plot.id;
  textColor.value = colorValue(theme, current.textColor ?? plot.textColor ?? "text", "#dce4e8");
  textColor.dataset.initialColor = textColor.value;
  textColor.dataset.colorOverride = current.textColor !== undefined ? "true" : "false";
  textColorLabel.appendChild(textColor);

  const backgroundColorLabel = document.createElement("label");
  backgroundColorLabel.append(document.createTextNode("Text bg"));
  const backgroundColor = document.createElement("input");
  backgroundColor.type = "color";
  backgroundColor.dataset.plotBackgroundColor = plot.id;
  backgroundColor.value = colorValue(theme, current.backgroundColor ?? plot.backgroundColor ?? "chip", "#26323b");
  backgroundColor.dataset.initialColor = backgroundColor.value;
  backgroundColor.dataset.colorOverride = current.backgroundColor !== undefined ? "true" : "false";
  backgroundColorLabel.appendChild(backgroundColor);

  grid.append(
    colorLabel,
    widthLabel,
    dashLabel,
    opacityLabel,
    shapeLabel,
    locationLabel,
    sizeLabel,
    offsetLabel,
    textColorLabel,
    backgroundColorLabel,
  );

  const fill = definition.fills?.find((item) => item.from === plot.id);
  const fillLabel = document.createElement("label");
  fillLabel.append(document.createTextNode("Fill"));
  const fillColor = document.createElement("input");
  fillColor.type = "color";
  fillColor.dataset.plotFillColor = plot.id;
  fillColor.value = colorValue(theme, current.fillColor ?? fill?.color ?? "seriesSoft", "#7cc8d8");
  fillLabel.appendChild(fillColor);

  const fillOpacityLabel = document.createElement("label");
  fillOpacityLabel.append(document.createTextNode("Fill opacity"));
  const fillOpacity = document.createElement("input");
  fillOpacity.type = "number";
  fillOpacity.min = "0";
  fillOpacity.max = "1";
  fillOpacity.step = "0.05";
  fillOpacity.dataset.plotFillOpacity = plot.id;
  fillOpacity.value = String(current.fillOpacity ?? fill?.opacity ?? 0.7);
  fillOpacityLabel.appendChild(fillOpacity);

  function syncOutputVisibility() {
    const applicable = FILL_TYPES.has(type.value) || !!fill;
    rowNode.dataset.fillApplicable = applicable ? "true" : "false";
    if (applicable && !fillLabel.isConnected) grid.append(fillLabel, fillOpacityLabel);
    if (!applicable && fillLabel.isConnected) {
      fillLabel.remove();
      fillOpacityLabel.remove();
    }
    const marker = MARKER_TYPES.has(type.value);
    shapeLabel.hidden = type.value !== "marker";
    locationLabel.hidden = !marker;
    sizeLabel.hidden = !marker;
    textColorLabel.hidden = !marker;
    backgroundColorLabel.hidden = !marker;
    rowNode.dataset.markerApplicable = marker ? "true" : "false";
    rowNode.dataset.alertable = studyPlotIsAlertable(plot) ? "true" : "false";
  }
  type.addEventListener("change", syncOutputVisibility);
  syncOutputVisibility();

  rowNode.append(head, typeRow, output, grid);
  return rowNode;
}

/**
 * Render the standard three-tab settings form. Every control is derived from
 * the study definition (inputs, plots, pane, scale); there is no per-study
 * settings code in the shell.
 */
function scaleName(scale) {
  if (scale.domain === "volume") return "volume";
  if (scale.domain === "bounded") return "bounded";
  if (scale.mode === "normal") return "price";
  return scale.mode;
}

export function buildStudySettingsForm({
  container,
  instance,
  definition,
  theme,
  useDefaults = false,
  paneLayout = null,
  evaluation = null,
}) {
  container.innerHTML = "";
  const source = useDefaults
    ? {
        ...instance,
        inputs: Object.fromEntries(definition.inputs.map((input) => [input.id, input.default])),
        visible: true,
        pane: definition.pane,
        scale: definition.scale,
        plots: {},
      }
    : instance;
  const effective = effectiveStudyConfig(source, definition);
  const panels = settingsTabs(container);

  const inputs = section("Inputs", "inputs", definition.inputs.length ? null : "This study has no inputs.");
  for (const schema of definition.inputs) {
    inputs.appendChild(row(schema.label, makeInputControl(schema, source.inputs[schema.id])));
  }
  panels.inputs.appendChild(inputs);

  const style = section(
    "Style",
    "style",
    definition.plots.length ? "Colors, widths, dashes, visibility, and fill overrides are per plot." : "This study renders a profile rather than individual plots.",
  );
  for (const plot of definition.plots) {
    const override = source.plots?.[plot.id];
    style.appendChild(
      plotRow(definition, plot, effective.plots[plot.id], theme, override?.color !== undefined, evaluation),
    );
  }
  panels.style.appendChild(style);

  const output = section(
    "Output / status",
    "output",
    "These indicator-level settings apply to every plot in this study.",
  );
  const labels = document.createElement("input");
  labels.type = "checkbox";
  labels.dataset.studyLabelsOnPriceScale = "true";
  labels.checked = source.labelsOnPriceScale ?? definition.labelsOnPriceScale ?? false;
  output.appendChild(row("Labels on price scale", labels));

  const values = document.createElement("input");
  values.type = "checkbox";
  values.dataset.studyValuesInStatusLine = "true";
  values.checked = source.valuesInStatusLine ?? definition.valuesInStatusLine ?? true;
  output.appendChild(row("Values in status line", values));

  const inputsToggle = document.createElement("input");
  inputsToggle.type = "checkbox";
  inputsToggle.dataset.studyInputsInStatusLine = "true";
  inputsToggle.checked = source.inputsInStatusLine ?? definition.inputsInStatusLine ?? false;
  output.appendChild(row("Inputs in status line", inputsToggle));

  const precision = document.createElement("select");
  precision.dataset.studyPrecision = "true";
  const auto = document.createElement("option");
  auto.value = "";
  auto.textContent = "Default";
  precision.appendChild(auto);
  for (let digits = 0; digits <= 4; digits += 1) {
    const option = document.createElement("option");
    option.value = String(digits);
    option.textContent = String(digits);
    precision.appendChild(option);
  }
  const precisionValue = source.precision ?? definition.precision ?? null;
  precision.value = precisionValue == null ? "" : String(precisionValue);
  output.appendChild(row("Precision", precision));
  panels.style.appendChild(output);

  const visibility = section("Visibility", "visibility");
  const show = document.createElement("input");
  show.type = "checkbox";
  show.dataset.studyVisible = "true";
  show.checked = source.visible !== false;
  visibility.appendChild(row("Show on chart", show));
  panels.visibility.appendChild(visibility);

  const pane = section(
    "Pane",
    "pane",
    "Auto follows the study default. Volume on the main pane uses the lower chart band; percent and bounded scales are isolated automatically.",
  );
  const paneSelect = document.createElement("select");
  paneSelect.dataset.studyPane = "true";
  for (const option of PANE_OPTIONS) {
    const item = document.createElement("option");
    item.value = option.value;
    item.textContent = option.label;
    paneSelect.appendChild(item);
  }
  paneSelect.value = source.pane ?? definition.pane;
  pane.appendChild(row("Placement", paneSelect));
  const moveSelect = document.createElement("select");
  moveSelect.dataset.studyMove = "true";
  for (const [value, label] of [
    ["stay", "Keep current pane"],
    ["new-above", "New pane above"],
    ["existing-above", "Existing pane above"],
    ["existing-below", "Existing pane below"],
    ["new-below", "New pane below"],
  ]) {
    const item = document.createElement("option");
    item.value = value;
    item.textContent = label;
    moveSelect.appendChild(item);
  }
  pane.appendChild(row("Move to", moveSelect));
  const moveNote = document.createElement("p");
  moveNote.className = "settings-section__hint";
  moveNote.textContent = "Relative placement only; pane names are intentionally hidden.";
  pane.appendChild(moveNote);
  panels.visibility.appendChild(pane);

  const scale = section(
    "Scale",
    "scale",
    "Separate panes get their own scale. Bounded, percent, and volume scales never participate in the main price autoscale.",
  );
  const scaleSelect = document.createElement("select");
  scaleSelect.dataset.studyScale = "true";
  for (const option of SCALE_OPTIONS) {
    const item = document.createElement("option");
    item.value = option.value;
    item.textContent = option.label;
    scaleSelect.appendChild(item);
  }
  scaleSelect.value = definition.band ? "volume" : source.scale ?? definition.scale;
  if (definition.band) {
    scaleSelect.disabled = true;
    const bandNote = document.createElement("p");
    bandNote.className = "settings-section__hint";
    bandNote.textContent = "This study always uses its own 0..max normalization inside the main chart band.";
    scale.appendChild(bandNote);
  }
  scale.appendChild(row("Type", scaleSelect));
  const pinSelect = document.createElement("select");
  pinSelect.dataset.studyScalePin = "true";
  const pinAuto = document.createElement("option");
  pinAuto.value = "auto";
  pinAuto.textContent = "Auto (current scale)";
  pinSelect.appendChild(pinAuto);
  const pinNone = document.createElement("option");
  pinNone.value = "no-scale";
  pinNone.textContent = "No scale (fullscreen)";
  pinSelect.appendChild(pinNone);
  const currentPane = paneLayout?.panes?.find((item) => item.id === source.paneId) ?? null;
  const requestedScale = definition.band ? "volume" : source.scale ?? definition.scale;
  const scaleCounts = new Map();
  for (const scale of currentPane?.scales ?? []) {
    if (!scaleModeCompatible(scale, requestedScale)) continue;
    const key = `${scale.side}-${scale.domain}-${scale.mode}`;
    const ordinal = (scaleCounts.get(key) ?? 0) + 1;
    scaleCounts.set(key, ordinal);
    const item = document.createElement("option");
    item.value = scale.id;
    item.textContent = `${scale.side === "left" ? "Left" : "Right"} ${scaleName(scale)} scale${ordinal > 1 ? ` ${ordinal}` : ""}`;
    pinSelect.appendChild(item);
  }
  const pinLeft = document.createElement("option");
  pinLeft.value = "new-left";
  pinLeft.textContent = "New left scale";
  pinSelect.appendChild(pinLeft);
  const pinRight = document.createElement("option");
  pinRight.value = "new-right";
  pinRight.textContent = "New right scale";
  pinSelect.appendChild(pinRight);
  pinSelect.value = definition.band
    ? "auto"
    : source.scaleId === null
      ? "no-scale"
      : source.scaleId ?? "auto";
  scale.appendChild(row("Pin to scale", pinSelect));
  if (definition.band) {
    // The band owns a private 0..max scale; No scale would hide it behind the
    // price scale. Keep the disabled control neutral instead.
    pinSelect.value = "auto";
    pinSelect.disabled = true;
  }

  const warning = document.createElement("p");
  warning.className = "settings-section__warning";
  warning.dataset.studyWarning = "true";
  warning.hidden = true;
  scale.appendChild(warning);
  panels.visibility.appendChild(scale);

  function syncWarning() {
    const probe = {
      ...source,
      pane: paneSelect.value,
      scale: scaleSelect.value,
    };
    const warnings = effectiveStudyConfig(probe, definition).warnings;
    const message = warnings.find((item) => item.code === "pane-scale")?.message;
    warning.textContent = message ?? "";
    warning.hidden = !message;
    paneSelect.dataset.incompatible = message ? "true" : "false";
    scaleSelect.dataset.incompatible = message ? "true" : "false";
  }
  paneSelect.addEventListener("change", syncWarning);
  scaleSelect.addEventListener("change", syncWarning);
  syncWarning();
  return container;
}

/** Read the form as a study config patch plus validation errors. */
export function readStudySettingsForm(container) {
  const inputs = {};
  const errors = [];
  for (const control of container.querySelectorAll("[data-study-input]")) {
    const key = control.dataset.studyInput;
    if (!key) continue;
    if (control.type === "checkbox") {
      inputs[key] = control.checked;
    } else if (control.type === "number") {
      const value = Number(control.value);
      if (!Number.isFinite(value)) {
        errors.push(`${control.closest(".settings-row")?.querySelector("span")?.textContent ?? key} must be a finite number.`);
        continue;
      }
      const min = control.min === "" ? null : Number(control.min);
      const max = control.max === "" ? null : Number(control.max);
      if (min != null && value < min) errors.push(`${key} must be at least ${min}.`);
      if (max != null && value > max) errors.push(`${key} must be at most ${max}.`);
      inputs[key] = value;
    } else {
      inputs[key] = control.value;
    }
  }

  const plots = {};
  for (const plot of container.querySelectorAll("[data-plot-id]")) {
    const id = plot.dataset.plotId;
    if (!id) continue;
    const colorInput = plot.querySelector("[data-plot-color]");
    const width = Number(plot.querySelector("[data-plot-width]")?.value);
    const dash = plot.querySelector("[data-plot-dash]")?.value;
    const visible = plot.querySelector("[data-plot-visible]")?.checked;
    const opacity = Number(plot.querySelector("[data-plot-opacity]")?.value ?? 1);
    const type = plot.querySelector("[data-plot-type]")?.value;
    const markerShape = plot.querySelector("[data-plot-marker-shape]")?.value;
    const markerLocation = plot.querySelector("[data-plot-marker-location]")?.value;
    const sizeText = plot.querySelector("[data-plot-size]")?.value;
    const offsetText = plot.querySelector("[data-plot-offset]")?.value;
    const textColorInput = plot.querySelector("[data-plot-text-color]");
    const backgroundColorInput = plot.querySelector("[data-plot-background-color]");
    const size = Number(sizeText);
    const offset = Number(offsetText);
    const marker = type === "marker";
    const markerOrChars = marker || type === "chars";
    const changedTextColor = textColorInput &&
      (textColorInput.value !== textColorInput.dataset.initialColor ||
        textColorInput.dataset.colorOverride === "true");
    const changedBackgroundColor = backgroundColorInput &&
      (backgroundColorInput.value !== backgroundColorInput.dataset.initialColor ||
        backgroundColorInput.dataset.colorOverride === "true");
    const patch = {
      width,
      dash,
      visible,
      opacity,
      ...(type ? { type } : {}),
      ...(marker && markerShape ? { markerShape } : {}),
      ...(markerOrChars && markerLocation ? { markerLocation } : {}),
      ...(markerOrChars && sizeText !== undefined && Number.isFinite(size) ? { size } : {}),
      ...(offsetText !== undefined && Number.isFinite(offset) ? { offset } : {}),
      ...(markerOrChars && changedTextColor ? { textColor: textColorInput.value } : {}),
      ...(markerOrChars && changedBackgroundColor ? { backgroundColor: backgroundColorInput.value } : {}),
    };
    if (colorInput) {
      const changed = colorInput.value !== colorInput.dataset.initialColor;
      if (changed || colorInput.dataset.colorOverride === "true") patch.color = colorInput.value;
    }
    if (plot.dataset.fillApplicable === "true") {
      const fillColor = plot.querySelector("[data-plot-fill-color]")?.value;
      const fillOpacity = plot.querySelector("[data-plot-fill-opacity]")?.value;
      if (fillColor) patch.fillColor = fillColor;
      if (fillOpacity !== undefined && fillOpacity !== "") patch.fillOpacity = Number(fillOpacity);
    }
    plots[id] = patch;
  }

  const precisionText = container.querySelector("[data-study-precision]")?.value ?? "";
  return {
    inputs,
    plots,
    visible: container.querySelector("[data-study-visible]")?.checked ?? true,
    pane: container.querySelector("[data-study-pane]")?.value ?? "auto",
    scale: container.querySelector("[data-study-scale]")?.value ?? "price",
    moveTarget: container.querySelector("[data-study-move]")?.value ?? "stay",
    pinScale: container.querySelector("[data-study-scale-pin]")?.value ?? "auto",
    labelsOnPriceScale: container.querySelector("[data-study-labels-on-price-scale]")?.checked ?? false,
    valuesInStatusLine: container.querySelector("[data-study-values-in-status-line]")?.checked ?? true,
    inputsInStatusLine: container.querySelector("[data-study-inputs-in-status-line]")?.checked ?? false,
    precision: precisionText === "" ? null : Number(precisionText),
    errors,
  };
}
