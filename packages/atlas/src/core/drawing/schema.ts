import type { DrawingType } from "./types.js";
import { drawingTool } from "./registry.js";

export type DrawingSettingKind =
  | "color"
  | "number"
  | "select"
  | "boolean"
  | "text";

export interface DrawingSettingOption {
  value: string;
  label: string;
}

export interface DrawingSettingField {
  /** Dot-path into the drawing, e.g. `style.color`, `style.width`, `text`. */
  path: string;
  label: string;
  kind: DrawingSettingKind;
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

/**
 * Renderer-neutral settings schema for one drawing type. The core owns the
 * available fields; the renderer only renders controls and sends path patches.
 */
export function drawingSettingsSchema(type: DrawingType): DrawingSettingsSchema {
  const definition = drawingTool(type);
  const category = definition.category;
  const text = definition.requiresText === true;
  const fields: DrawingSettingField[] = [];

  if (type === "flag-mark" || type === "iconstamp") {
    fields.push(
      { path: "glyph", label: "Glyph", kind: "select", options: GLYPH_OPTIONS, compact: true },
      { path: "size", label: "Size", kind: "select", options: STAMP_SIZE_OPTIONS, compact: true },
    );
  }

  if (!text || category === "annotations") {
    fields.push({
      path: "style.color",
      label: category === "annotations" ? "Border color" : "Line color",
      kind: "color",
      compact: true,
    });
    fields.push({
      path: "style.width",
      label: "Line width",
      kind: "number",
      min: 1,
      max: 20,
      step: 1,
      compact: true,
    });
    fields.push({
      path: "style.lineStyle",
      label: "Line style",
      kind: "select",
      options: LINE_STYLE_OPTIONS,
      compact: true,
    });
  }

  const fillable =
    category === "channels" ||
    category === "shapes" ||
    type === "note" ||
    type === "callout" ||
    type === "comment" ||
    type === "price-note" ||
    type === "price-level" ||
    type === "signpost";
  if (fillable) {
    fields.push({
      path: "style.fillColor",
      label: "Fill color",
      kind: "color",
      compact: category === "shapes",
    });
    fields.push({
      path: "style.fillOpacity",
      label: "Fill opacity",
      kind: "number",
      min: 0,
      max: 1,
      step: 0.05,
    });
  }

  if (text || type === "price-note" || type === "price-level") {
    fields.push({
      path: "style.textColor",
      label: "Text color",
      kind: "color",
      compact: true,
    });
    fields.push({
      path: "style.textSize",
      label: "Text size",
      kind: "number",
      min: 8,
      max: 48,
      step: 1,
    });
  }

  if (text) {
    fields.push({
      path: "text",
      label: "Text",
      kind: "text",
    });
  }

  fields.push(
    { path: "visible", label: "Visible", kind: "boolean" },
    { path: "locked", label: "Locked", kind: "boolean" },
  );

  return {
    fields,
    ...(text ? { textIsContent: true } : {}),
  };
}
