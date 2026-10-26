import type { StudyInstance, StudyOutputStyleOverride, StudyPlotStyleOverride } from "../study-types.js";
import type {
  DisplaySurfaces,
  StudyOutput,
} from "./types.js";

/**
 * Persisted study configuration. Output values, engine tokens, context, caches,
 * and scale-mode leases are never part of this record.
 */
export interface PersistedStudyInstance {
  id: string;
  definitionId: string;
  definitionVersion: string;
  contractVersion: string;
  language: string;
  sourceHash?: string;
  script?: { engine: string; scriptId: string; revision?: string };

  inputs: Record<string, string | number | boolean | null>;
  props?: Record<string, string | number | boolean | null>;

  visible: boolean;
  pane?: "main" | "separate" | "auto";
  scale?: "price" | "percent" | "bounded" | "volume";
  paneId: string;
  scaleId: string | null;
  precision?: number | null;
  labelsOnPriceScale?: boolean;
  valuesInStatusLine?: boolean;
  inputsInStatusLine?: boolean;

  /** Presentation overrides keyed by stable output element id. */
  styleOverrides?: Record<string, OutputStyleOverride>;
  /** Canonical per-element hide flag. */
  outputVisibility?: Record<string, boolean>;
}

export interface OutputStyleOverride {
  render?: string;
  color?: string;
  width?: number;
  opacity?: number;
  lineStyle?: "solid" | "dashed" | "dotted";
  display?: DisplaySurfaces;
  zOrder?: number;
}

export const STUDY_INSTANCE_CONTRACT = "atlas.study-instance/1" as const;

export type StudyPersistenceErrorCode =
  | "schema-unsupported"
  | "invalid"
  | "contract-unsupported";

export class StudyPersistenceError extends Error {
  constructor(
    readonly code: StudyPersistenceErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "StudyPersistenceError";
  }
}

const FORBIDDEN_KEYS = new Set([
  "_compareSeries",
  "_injectCompareResults",
  "compareRestoreMode",
  "plots",
  "valueShape",
  "open",
  "high",
  "low",
  "close",
  "bodyColors",
  "wickColors",
  "borderColors",
  "markers",
  "levels",
  "bands",
  "drawings",
  "profile",
  "series",
  "output",
  "alerts",
  "warnings",
  "strategy",
  "trades",
  "dataTrace",
  "context",
  "token",
  "inputSchemas",
  "inputValues",
  "propValues",
]);

/**
 * Reject legacy study documents before any field is read. There is no
 * compatibility reader for the pre-output-model schema.
 */
export function assertSupportedStudyDocument(value: unknown): void {
  const forbidden = findForbiddenKey(value, new Set());
  if (forbidden !== null) {
    throw new StudyPersistenceError(
      "schema-unsupported",
      `Legacy study field "${forbidden}" is not supported`,
    );
  }
}

function parseScriptReference(value: unknown): { engine: string; scriptId: string; revision?: string } | undefined {
  if (!isRecord(value) || typeof value.engine !== "string" || typeof value.scriptId !== "string") return undefined;
  if (value.revision !== undefined && typeof value.revision !== "string") return undefined;
  return {
    engine: value.engine,
    scriptId: value.scriptId,
    ...(value.revision !== undefined ? { revision: value.revision } : {}),
  };
}

export function parsePersistedStudyInstance(value: unknown): PersistedStudyInstance {
  assertSupportedStudyDocument(value);
  if (!isRecord(value)) {
    throw new StudyPersistenceError("invalid", "Persisted study must be an object");
  }
  const contractVersion = requiredString(value, "contractVersion");
  if (contractVersion !== STUDY_INSTANCE_CONTRACT) {
    throw new StudyPersistenceError(
      "contract-unsupported",
      `Unsupported study instance contract "${contractVersion}"`,
    );
  }
  const id = requiredString(value, "id");
  const definitionId = requiredString(value, "definitionId");
  const definitionVersion = requiredString(value, "definitionVersion");
  const language = requiredString(value, "language");
  const script = parseScriptReference(value.script);
  const inputs = inputRecord(value.inputs, "inputs");
  const props = value.props === undefined ? undefined : inputRecord(value.props, "props");
  if (value.visible !== undefined && typeof value.visible !== "boolean") {
    throw new StudyPersistenceError("invalid", "visible must be boolean");
  }
  const visible = value.visible === undefined ? true : value.visible;
  const paneId = requiredString(value, "paneId");
  const scaleId = value.scaleId === null
    ? null
    : requiredString(value, "scaleId");
  const styleOverrides = parseStyleOverrides(value.styleOverrides);
  const outputVisibility = parseBooleanRecord(value.outputVisibility);
  return {
    id,
    definitionId,
    definitionVersion,
    contractVersion,
    language,
    ...(value.sourceHash === undefined ? {} : { sourceHash: requiredString(value, "sourceHash") }),
    ...(script ? { script } : {}),
    inputs,
    ...(props ? { props } : {}),
    visible,
    ...(value.pane === "main" || value.pane === "separate" || value.pane === "auto" ? { pane: value.pane } : {}),
    ...(value.scale === "price" || value.scale === "percent" || value.scale === "bounded" || value.scale === "volume" ? { scale: value.scale } : {}),
    paneId,
    scaleId,
    ...(value.precision === null || (typeof value.precision === "number" && Number.isFinite(value.precision))
      ? { precision: value.precision }
      : {}),
    ...(typeof value.labelsOnPriceScale === "boolean" ? { labelsOnPriceScale: value.labelsOnPriceScale } : {}),
    ...(typeof value.valuesInStatusLine === "boolean" ? { valuesInStatusLine: value.valuesInStatusLine } : {}),
    ...(typeof value.inputsInStatusLine === "boolean" ? { inputsInStatusLine: value.inputsInStatusLine } : {}),
    ...(styleOverrides ? { styleOverrides } : {}),
    ...(outputVisibility ? { outputVisibility } : {}),
  };
}

export function serializePersistedStudyInstance(instance: PersistedStudyInstance): string {
  return JSON.stringify(instance);
}

/** Convert a runtime instance into configuration-only persisted state. */
export function instanceToPersistedStudy(
  instance: StudyInstance,
  options: { definitionVersion?: string; output?: StudyOutput } = {},
): PersistedStudyInstance {
  const styleOverrides: Record<string, OutputStyleOverride> = { ...(instance.outputStyles ?? {}) };
  const outputVisibility: Record<string, boolean> = { ...(instance.outputVisibility ?? {}) };
  for (const [plotId, style] of Object.entries(instance.plots ?? {})) {
    const id = options.output
      ? outputElementForPlot(options.output, plotId)?.id ?? plotId
      : plotId;
    if (style.visible === false) outputVisibility[id] = false;
    const override = outputStyleFromPlot(style);
    if (override) styleOverrides[id] = override;
  }
  return {
    id: instance.id,
    definitionId: instance.type,
    definitionVersion: options.definitionVersion ?? instance.descriptorVersion ?? "1",
    contractVersion: STUDY_INSTANCE_CONTRACT,
    language: instance.script?.engine ?? "native",
    ...(instance.script?.revision !== undefined ? { sourceHash: instance.script.revision } : {}),
    ...(instance.script ? { script: { engine: instance.script.engine, scriptId: instance.script.scriptId, ...(instance.script.revision !== undefined ? { revision: instance.script.revision } : {}) } } : {}),
    inputs: persistedInputs(instance.inputs),
    ...(instance.props ? { props: persistedInputs(instance.props) } : {}),
    visible: instance.visible !== false,
    ...(instance.pane ? { pane: instance.pane } : {}),
    ...(instance.scale ? { scale: instance.scale } : {}),
    paneId: instance.paneId ?? "main",
    scaleId: instance.scaleId === undefined ? null : instance.scaleId,
    ...(instance.precision !== undefined ? { precision: instance.precision } : {}),
    ...(instance.labelsOnPriceScale !== undefined ? { labelsOnPriceScale: instance.labelsOnPriceScale } : {}),
    ...(instance.valuesInStatusLine !== undefined ? { valuesInStatusLine: instance.valuesInStatusLine } : {}),
    ...(instance.inputsInStatusLine !== undefined ? { inputsInStatusLine: instance.inputsInStatusLine } : {}),
    ...(Object.keys(styleOverrides).length ? { styleOverrides } : {}),
    ...(Object.keys(outputVisibility).length ? { outputVisibility } : {}),
  };
}

function persistedInputs(inputs: StudyInstance["inputs"]): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(inputs)) {
    if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      out[key] = value;
    }
  }
  return out;
}

function outputElementForPlot(output: StudyOutput, plotId: string): { id: string } | undefined {
  return [...output.series, ...output.markers, ...output.overlays, ...output.drawings, ...output.barColors, ...output.profiles]
    .find((element) => "key" in element && element.key === plotId);
}

function outputStyleFromPlot(style: StudyPlotStyleOverride): OutputStyleOverride | undefined {
  const override: OutputStyleOverride = {
    ...(style.type !== undefined ? { render: style.type } : {}),
    ...(style.color !== undefined ? { color: style.color } : {}),
    ...(style.width !== undefined ? { width: style.width } : {}),
    ...(style.opacity !== undefined ? { opacity: style.opacity } : {}),
    ...(style.dash !== undefined ? { lineStyle: style.dash } : {}),
  };
  return Object.keys(override).length ? override : undefined;
}

/** Configuration-only handoff to the chart/session layer; output is recomputed. */
export function persistedStudyToInstance(persisted: PersistedStudyInstance): StudyInstance {
  return {
    id: persisted.id,
    type: persisted.definitionId,
    ...(persisted.script ? { script: { ...persisted.script } } : {}),
    inputs: { ...persisted.inputs },
    ...(persisted.props ? { props: { ...persisted.props } } : {}),
    visible: persisted.visible,
    ...(persisted.pane ? { pane: persisted.pane } : {}),
    ...(persisted.scale ? { scale: persisted.scale } : {}),
    paneId: persisted.paneId,
    scaleId: persisted.scaleId,
    ...(persisted.precision !== undefined ? { precision: persisted.precision } : {}),
    ...(persisted.labelsOnPriceScale !== undefined ? { labelsOnPriceScale: persisted.labelsOnPriceScale } : {}),
    ...(persisted.valuesInStatusLine !== undefined ? { valuesInStatusLine: persisted.valuesInStatusLine } : {}),
    ...(persisted.inputsInStatusLine !== undefined ? { inputsInStatusLine: persisted.inputsInStatusLine } : {}),
    ...(persisted.styleOverrides ? { outputStyles: { ...persisted.styleOverrides } as Record<string, StudyOutputStyleOverride> } : {}),
    ...(persisted.outputVisibility ? { outputVisibility: { ...persisted.outputVisibility } } : {}),
  };
}

export interface ApplyPresentationResult {
  output: StudyOutput;
  unknownIds: string[];
}

/**
 * Apply persisted style/visibility to a freshly recomputed output. Unknown ids
 * are reported as a sorted list and never rebound by position.
 */
export function applyPersistedPresentation(
  output: StudyOutput,
  persisted: PersistedStudyInstance,
): ApplyPresentationResult {
  const overrides = persisted.styleOverrides ?? {};
  const visibility = persisted.outputVisibility ?? {};
  const known = new Set<string>();
  const add = <T extends { id: string }>(items: readonly T[]): T[] =>
    items.flatMap((item) => {
      known.add(item.id);
      if (visibility[item.id] === false) return [];
      const override = overrides[item.id];
      return [override ? applyOverride(item, override) : item];
    });

  const next: StudyOutput = {
    ...output,
    series: add(output.series),
    markers: add(output.markers),
    overlays: add(output.overlays),
    drawings: add(output.drawings),
    barColors: add(output.barColors),
    trades: add(output.trades),
    profiles: add(output.profiles),
  };
  const unknownIds = [...new Set([
    ...Object.keys(overrides),
    ...Object.keys(visibility),
  ])].filter((id) => !known.has(id)).sort();
  return { output: next, unknownIds };
}

function applyOverride<T extends { id: string }>(item: T, override: OutputStyleOverride): T {
  const target = item as T & {
    style?: Record<string, unknown>;
    color?: string;
    width?: number;
    lineStyle?: string;
    zOrder?: number;
    render?: string;
    display?: DisplaySurfaces;
  };
  const next = { ...item } as T & typeof target;
  if (override.zOrder !== undefined) next.zOrder = override.zOrder;
  if (override.display !== undefined) next.display = { ...override.display };
  if (override.render !== undefined) next.render = override.render;
  if (override.color !== undefined) {
    if (next.style && typeof next.style === "object") {
      next.style = { ...next.style, color: override.color };
    } else {
      next.color = override.color;
    }
  }
  if (override.width !== undefined) {
    if (next.style && typeof next.style === "object") {
      next.style = { ...next.style, width: override.width };
    } else {
      next.width = override.width;
    }
  }
  if (override.lineStyle !== undefined) {
    if (next.style && typeof next.style === "object") {
      next.style = { ...next.style, lineStyle: override.lineStyle };
    } else {
      next.lineStyle = override.lineStyle;
    }
  }
  return next;
}

function parseStyleOverrides(value: unknown): Record<string, OutputStyleOverride> | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new StudyPersistenceError("invalid", "styleOverrides must be an object");
  const out: Record<string, OutputStyleOverride> = {};
  for (const [id, raw] of Object.entries(value)) {
    if (!isRecord(raw)) throw new StudyPersistenceError("invalid", `styleOverrides.${id} must be an object`);
    const override: OutputStyleOverride = {};
    if (raw.render !== undefined) override.render = requiredString(raw, "render");
    if (raw.color !== undefined) override.color = requiredString(raw, "color");
    if (raw.width !== undefined) override.width = finiteNumber(raw, "width");
    if (raw.opacity !== undefined) override.opacity = finiteNumber(raw, "opacity");
    if (raw.lineStyle === "solid" || raw.lineStyle === "dashed" || raw.lineStyle === "dotted") {
      override.lineStyle = raw.lineStyle;
    } else if (raw.lineStyle !== undefined) {
      throw new StudyPersistenceError("invalid", `styleOverrides.${id}.lineStyle is invalid`);
    }
    if (raw.display !== undefined) {
      if (!isRecord(raw.display)) throw new StudyPersistenceError("invalid", `styleOverrides.${id}.display must be an object`);
      const display: DisplaySurfaces = {};
      for (const key of ["pane", "priceScale", "legend", "dataWindow"] as const) {
        if (raw.display[key] !== undefined) display[key] = Boolean(raw.display[key]);
      }
      override.display = display;
    }
    if (raw.zOrder !== undefined) override.zOrder = finiteNumber(raw, "zOrder");
    out[id] = override;
  }
  return Object.keys(out).length ? out : undefined;
}

function parseBooleanRecord(value: unknown): Record<string, boolean> | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new StudyPersistenceError("invalid", "outputVisibility must be an object");
  const out: Record<string, boolean> = {};
  for (const [id, flag] of Object.entries(value)) {
    if (typeof flag !== "boolean") {
      throw new StudyPersistenceError("invalid", `outputVisibility.${id} must be boolean`);
    }
    out[id] = flag;
  }
  return Object.keys(out).length ? out : undefined;
}

function inputRecord(value: unknown, label: string): Record<string, string | number | boolean | null> {
  if (!isRecord(value)) throw new StudyPersistenceError("invalid", `${label} must be an object`);
  const out: Record<string, string | number | boolean | null> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry === null || typeof entry === "string" || typeof entry === "boolean") {
      out[key] = entry;
    } else if (typeof entry === "number" && Number.isFinite(entry)) {
      out[key] = entry;
    } else {
      throw new StudyPersistenceError("invalid", `${label}.${key} must be a primitive input value`);
    }
  }
  return out;
}

function findForbiddenKey(value: unknown, seen: Set<object>): string | null {
  if (value === null || typeof value !== "object") return null;
  if (seen.has(value)) return null;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = findForbiddenKey(entry, seen);
      if (found !== null) return found;
    }
    return null;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key)) return key;
    const found = findForbiddenKey(entry, seen);
    if (found !== null) return found;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requiredString(value: Record<string, unknown>, key: string): string {
  const entry = value[key];
  if (typeof entry !== "string" || entry.trim().length === 0) {
    throw new StudyPersistenceError("invalid", `${key} must be a non-empty string`);
  }
  return entry;
}

function finiteNumber(value: Record<string, unknown>, key: string): number {
  const entry = value[key];
  if (typeof entry !== "number" || !Number.isFinite(entry)) {
    throw new StudyPersistenceError("invalid", `${key} must be a finite number`);
  }
  return entry;
}
