import type { DrawingType } from "./types.js";

export type DrawingSettingKind =
  | "color"
  | "number"
  | "select"
  | "boolean"
  | "text";

export type DrawingSettingGroup = "line" | "fill" | "text" | "behavior";

export interface DrawingSettingOption {
  value: string;
  label: string;
}

export interface DrawingSettingField {
  /** Dot-path into the drawing, e.g. `style.color`, `style.width`, `text`. */
  path: string;
  label: string;
  kind: DrawingSettingKind;
  group: DrawingSettingGroup;
  min?: number;
  max?: number;
  step?: number;
  options?: readonly DrawingSettingOption[];
  /** Show in the compact selection bar as well as the full settings panel. */
  compact?: boolean;
}

export interface DrawingSettingsSchema {
  fields: readonly DrawingSettingField[];
  /** The text is the drawing itself, not an optional label on a shape. */
  textIsContent?: boolean;
}

const GLYPH_OPTIONS: readonly DrawingSettingOption[] = ["★", "☆", "●", "◆", "▲", "▼", "➤", "⚑", "✚", "✕", "❤", "♦"].map((glyph) => ({ value: glyph, label: glyph }));
const STAMP_SIZE_OPTIONS: readonly DrawingSettingOption[] = [
  { value: "small", label: "Small" },
  { value: "normal", label: "Normal" },
  { value: "large", label: "Large" },
  { value: "huge", label: "Huge" },
];
const LINE_STYLE_OPTIONS: readonly DrawingSettingOption[] = [
  { value: "solid", label: "Solid" },
  { value: "dashed", label: "Dashed" },
  { value: "dotted", label: "Dotted" },
];

const LINE_FIELDS: readonly DrawingSettingField[] = [
  { path: "style.color", label: "Line color", kind: "color", group: "line", compact: true },
  { path: "style.width", label: "Line width", kind: "number", group: "line", min: 1, max: 20, step: 1, compact: true },
  { path: "style.lineStyle", label: "Line style", kind: "select", group: "line", options: LINE_STYLE_OPTIONS, compact: true },
];

const BORDER_FIELDS: readonly DrawingSettingField[] = [
  { path: "style.color", label: "Border color", kind: "color", group: "line", compact: true },
  { path: "style.width", label: "Border width", kind: "number", group: "line", min: 1, max: 20, step: 1, compact: true },
  { path: "style.lineStyle", label: "Border style", kind: "select", group: "line", options: LINE_STYLE_OPTIONS, compact: true },
];

const FILL_FIELDS: readonly DrawingSettingField[] = [
  { path: "style.fillColor", label: "Fill color", kind: "color", group: "fill", compact: true },
  { path: "style.fillOpacity", label: "Fill opacity", kind: "number", group: "fill", min: 0, max: 1, step: 0.05 },
];

const TEXT_FIELDS: readonly DrawingSettingField[] = [
  { path: "text", label: "Text", kind: "text", group: "text" },
  { path: "style.textColor", label: "Text color", kind: "color", group: "text", compact: true },
  { path: "style.textSize", label: "Text size", kind: "number", group: "text", min: 8, max: 48, step: 1 },
];

const TEXT_STYLE_FIELDS: readonly DrawingSettingField[] = [
  { path: "style.textColor", label: "Text color", kind: "color", group: "text", compact: true },
  { path: "style.textSize", label: "Text size", kind: "number", group: "text", min: 8, max: 48, step: 1 },
];

const STAMP_FIELDS: readonly DrawingSettingField[] = [
  { path: "glyph", label: "Glyph", kind: "select", group: "text", options: GLYPH_OPTIONS, compact: true },
  { path: "size", label: "Size", kind: "select", group: "text", options: STAMP_SIZE_OPTIONS, compact: true },
  { path: "style.color", label: "Color", kind: "color", group: "line", compact: true },
];

const VISIBILITY_FIELDS: readonly DrawingSettingField[] = [
  { path: "visible", label: "Visible", kind: "boolean", group: "behavior" },
  { path: "locked", label: "Locked", kind: "boolean", group: "behavior" },
];

const line = [...LINE_FIELDS, ...VISIBILITY_FIELDS];
const border = [...BORDER_FIELDS, ...VISIBILITY_FIELDS];
const lineFill = [...LINE_FIELDS, ...FILL_FIELDS, ...VISIBILITY_FIELDS];
const borderFill = [...BORDER_FIELDS, ...FILL_FIELDS, ...VISIBILITY_FIELDS];
const textOnly = [...TEXT_FIELDS, ...VISIBILITY_FIELDS];
const textStyleOnly = [...TEXT_STYLE_FIELDS, ...VISIBILITY_FIELDS];
const annotation = [...BORDER_FIELDS, ...FILL_FIELDS, ...TEXT_FIELDS, ...VISIBILITY_FIELDS];
const annotationNoContent = [...BORDER_FIELDS, ...FILL_FIELDS, ...TEXT_STYLE_FIELDS, ...VISIBILITY_FIELDS];
const stamp = [...STAMP_FIELDS, ...VISIBILITY_FIELDS];

const SETTINGS_SCHEMAS: Record<DrawingType, DrawingSettingsSchema> = {
  trendline: { fields: line },
  ray: { fields: line },
  "info-line": { fields: line },
  "extended-line": { fields: line },
  "trend-angle": { fields: line },
  "horizontal-line": { fields: line },
  "horizontal-ray": { fields: line },
  "vertical-line": { fields: line },
  crossline: { fields: line },
  "parallel-channel": { fields: lineFill },
  "regression-channel": { fields: lineFill },
  "flat-top-bottom": { fields: lineFill },
  "disjoint-channel": { fields: lineFill },
  brush: { fields: line },
  highlighter: { fields: line },
  arrow: { fields: line },
  "arrow-mark-up": { fields: line },
  "arrow-mark-down": { fields: line },
  rectangle: { fields: borderFill },
  "rotated-rectangle": { fields: lineFill },
  path: { fields: line },
  polyline: { fields: line },
  circle: { fields: lineFill },
  ellipse: { fields: lineFill },
  triangle: { fields: lineFill },
  arc: { fields: line },
  curve: { fields: line },
  text: { fields: textOnly, textIsContent: true },
  note: { fields: annotation, textIsContent: true },
  "price-note": { fields: annotationNoContent },
  callout: { fields: annotation, textIsContent: true },
  comment: { fields: annotation, textIsContent: true },
  "price-level": { fields: annotationNoContent },
  signpost: { fields: annotation, textIsContent: true },
  "flag-mark": { fields: stamp },
  iconstamp: { fields: stamp },
};

/**
 * Renderer-neutral, per-tool settings schema. Adding a tool or a tool-specific
 * option is a schema change here, not a renderer condition.
 */
export function drawingSettingsSchema(type: DrawingType): DrawingSettingsSchema {
  return SETTINGS_SCHEMAS[type] ?? { fields: line };
}
