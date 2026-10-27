/**
 * reference-compatible text metrics shared by study labels, tables, boxes,
 * markers, and text marks.
 *
 * The constants and layout rules here come from reference platform's shipped chart
 * renderer. The default family follows the chart/application UI font stack so
 * indicator text stays visually consistent with the shell.
 */

import type { DrawingTable } from "../core/study-model/types.js";
import { CHART_FONT_STACK } from "./fonts.js";

export const STUDY_FONT_STACK = CHART_FONT_STACK;
export const STUDY_MONO_FONT_STACK = "monospace";

/** reference platform's normal label font size in CSS pixels. */
export const STUDY_LABEL_NORMAL_SIZE = 12;
/** reference platform's normal table/box font size in CSS pixels. */
export const STUDY_TABLE_NORMAL_SIZE = 14;

export type StudyMeasureText = (text: string, font: string) => number;

export type StudyFontType = "default" | "monospace";

export interface StudyLabelTextMetrics {
  lines: string[];
  fontSize: number;
  font: string;
  lineSpacing: number;
  /** Distance from one line's top to the next line's top. */
  lineStep: number;
  textWidth: number;
  textHeight: number;
  /** Horizontal bubble padding, from reference platform's label stepX. */
  stepX: number;
  /** Vertical bubble padding, from reference platform's label stepY. */
  stepY: number;
}

export interface StudyTableCellMetrics {
  lines: string[];
  fontSize: number;
  font: string;
  lineHeight: number;
  textWidth: number;
  textHeight: number;
  /** Text renderer padding: fontSize / 3. */
  padding: number;
  width: number;
  height: number;
}

export interface StudyBoxTextMetrics {
  lines: string[];
  fontSize: number;
  font: string;
  lineHeight: number;
  textWidth: number;
  textHeight: number;
  padding: number;
  wordWrap: boolean;
}

export function studyFontFamily(fontType: StudyFontType | undefined): string {
  return fontType === "monospace" ? STUDY_MONO_FONT_STACK : STUDY_FONT_STACK;
}

export function studyFont(
  fontSize: number,
  family: string,
  bold = false,
  italic = false,
): string {
  return `${bold ? "bold " : ""}${italic ? "italic " : ""}${Math.max(1, fontSize)}px ${family}`;
}

/** reference platform splits text only on explicit line breaks. */
export function splitStudyText(text: string): string[] {
  return text.split(/[^\S\r\n]*(?:\r\n|\r|\n)/);
}

export function studyLineSpacing(fontSize: number): number {
  return Math.round(fontSize / 6);
}

/**
 * reference platform label text layout.
 *
 * label font size = label size * 0.24
 * line spacing   = round(font size / 6)
 * text width     = widest line + 1
 * text height    = lines*font + (lines-1)*spacing + floor(font/6)
 * bubble padding = round(font/1.5) horizontally, round(font/2)-1 vertically
 */
export function studyLabelTextMetrics(
  text: string,
  fontSize: number,
  family: string,
  measureText: StudyMeasureText,
  bold = false,
  italic = false,
): StudyLabelTextMetrics {
  const size = Math.max(1, fontSize);
  const font = studyFont(size, family, bold, italic);
  const lines = splitStudyText(text);
  const lineSpacing = studyLineSpacing(size);
  const textWidth = Math.max(0, ...lines.map((line) => measureText(line, font))) + 1;
  const textHeight = lines.length * size + (lines.length - 1) * lineSpacing + Math.floor(size / 6);
  return {
    lines,
    fontSize: size,
    font,
    lineSpacing,
    lineStep: size + lineSpacing,
    textWidth,
    textHeight,
    stepX: Math.round(size / 1.5),
    stepY: Math.max(1, Math.round(size / 2) - 1),
  };
}

/** `size.auto` label size is based on bar spacing. */
export function studyAutoLabelFontSize(barSpacing: number): number {
  return Math.max(1, Math.round(Math.max(1, barSpacing)) * 0.24);
}

/**
 * Pine label `size` is a font size. Atlas stores that font size directly.
 * `0` means `size.auto`, which depends on the chart's bar spacing.
 */
export function studyLabelFontSize(size: number | undefined, barSpacing: number): number {
  if (size == null) return STUDY_LABEL_NORMAL_SIZE;
  if (size <= 0) return studyAutoLabelFontSize(barSpacing);
  return size;
}

/**
 * Pine table/box `text_size` presets. Unlike labels, auto resolves to 14 px
 * for tables and fixed-size boxes; boxes can opt into auto-fit separately.
 */
export function studyTableFontSize(size: number | undefined): number {
  if (size == null || size <= 0) return STUDY_TABLE_NORMAL_SIZE;
  return size;
}

export function studyTablePresetFontSize(size: "auto" | "tiny" | "small" | "normal" | "large" | "huge"): number {
  switch (size) {
    case "tiny": return 8;
    case "small": return 10;
    case "normal": return 14;
    case "large": return 20;
    case "huge": return 36;
    case "auto":
    default:
      return 14;
  }
}

export function studyLabelPresetFontSize(size: "auto" | "tiny" | "small" | "normal" | "large" | "huge"): number {
  switch (size) {
    case "tiny": return 7.2;
    case "small": return 9.6;
    case "normal": return 12;
    case "large": return 18;
    case "huge": return 24;
    case "auto":
    default:
      return 0;
  }
}

/**
 * reference platform table cell metrics.
 *
 * width  = widest line + 2*font/3 + 2*borderWidth
 * height = lines*font + 2*font/3 + 2*borderWidth
 */
export function studyTableCellMetrics(
  text: string,
  fontSize: number,
  family: string,
  borderWidth: number,
  measureText: StudyMeasureText,
  bold = false,
  italic = false,
): StudyTableCellMetrics {
  const size = Math.max(1, fontSize);
  const font = studyFont(size, family, bold, italic);
  const lines = splitStudyText(text);
  const padding = size / 3;
  const textWidth = Math.max(0, ...lines.map((line) => measureText(line, font)));
  return {
    lines,
    fontSize: size,
    font,
    lineHeight: size,
    textWidth,
    textHeight: lines.length * size,
    padding,
    width: textWidth + 2 * padding + 2 * borderWidth,
    height: lines.length * size + 2 * padding + 2 * borderWidth,
  };
}

export interface StudyTableLayout {
  height: number;
  rowHeights: number[];
  rowTops: number[];
}

/**
 * Shared table height/row layout for painting and hit testing. Row height is
 * driven by the tallest explicit line block in the row; the total is capped at
 * reference platform's 160 px table height.
 */
export function studyTableLayout(
  table: Pick<DrawingTable, "rows" | "columns" | "borderWidth" | "cells">,
  maxHeight = 160,
  minHeight = 24,
): StudyTableLayout {
  const rowCount = Math.max(1, table.rows);
  const rowHeights = Array.from({ length: rowCount }, () => 20);
  for (let row = 0; row < rowCount; row += 1) {
    for (let column = 0; column < table.columns; column += 1) {
      const cell = table.cells[row]?.[column];
      if (cell === null || cell === undefined || cell.text === undefined) continue;
      const size = studyTableFontSize(
        typeof cell.textSize === "number" ? cell.textSize : studyTablePresetFontSize(cell.textSize),
      );
      const lines = splitStudyText(cell.text).length;
      const textHeight = lines * size;
      const padding = size / 3;
      rowHeights[row] = Math.max(
        rowHeights[row] ?? 0,
        textHeight + padding * 2 + table.borderWidth * 2,
      );
    }
  }
  const contentHeight = rowHeights.reduce((sum, value) => sum + value, 0);
  const height = Math.min(maxHeight, Math.max(minHeight, contentHeight || rowCount * 20));
  if (contentHeight > 0) {
    const factor = height / contentHeight;
    for (let row = 0; row < rowHeights.length; row += 1) {
      rowHeights[row] = Math.max(1, (rowHeights[row] ?? 0) * factor);
    }
  } else {
    const rowHeight = height / rowCount;
    for (let row = 0; row < rowHeights.length; row += 1) rowHeights[row] = rowHeight;
  }
  const rowTops: number[] = [];
  let cursor = 0;
  for (const rowHeight of rowHeights) {
    rowTops.push(cursor);
    cursor += rowHeight;
  }
  return { height, rowHeights, rowTops };
}

/** Greedy word wrap used by box text and auto-fit boxes. */
export function wrapStudyText(
  text: string,
  font: string,
  maxWidth: number,
  measureText: StudyMeasureText,
): string[] {
  if (!Number.isFinite(maxWidth) || maxWidth <= 0) return splitStudyText(text);
  const result: string[] = [];
  for (const paragraph of splitStudyText(text)) {
    if (measureText(paragraph, font) <= maxWidth) {
      result.push(paragraph);
      continue;
    }
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) {
      result.push("");
      continue;
    }
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measureText(candidate, font) <= maxWidth || !line) {
        line = candidate;
        continue;
      }
      result.push(line);
      line = word;
    }
    if (line) result.push(line);
  }
  return result.length ? result : [""];
}

/**
 * Box auto font sizing approximates reference platform's lower-bound search:
 * start at 90% of the available height, then shrink until the measured text
 * fits both box dimensions.
 */
export function fitStudyBoxFontSize(
  text: string,
  boxWidth: number,
  boxHeight: number,
  family: string,
  measureText: StudyMeasureText,
  bold = false,
  italic = false,
  wordWrap = false,
): number {
  const explicitLines = splitStudyText(text).length;
  let size = Math.max(2, Math.floor(0.9 * boxHeight / (explicitLines + 0.33)));
  while (size > 2) {
    const font = studyFont(size, family, bold, italic);
    const wrapWidth = Math.max(1, boxWidth - size / 6);
    const lines = wordWrap
      ? wrapStudyText(text, font, wrapWidth, measureText)
      : splitStudyText(text);
    const width = Math.max(0, ...lines.map((line) => measureText(line, font))) + size / 3;
    const height = lines.length * size + (2 / 3) * size;
    if (width <= boxWidth && height <= boxHeight) return size;
    size -= 1;
  }
  return 2;
}

export function studyBoxTextMetrics(
  text: string,
  fontSize: number,
  family: string,
  boxWidth: number,
  measureText: StudyMeasureText,
  bold = false,
  italic = false,
  wordWrap = false,
): StudyBoxTextMetrics {
  const size = Math.max(1, fontSize);
  const font = studyFont(size, family, bold, italic);
  const padding = size / 3;
  const lines = wordWrap
    ? wrapStudyText(text, font, Math.max(1, boxWidth - size / 6), measureText)
    : splitStudyText(text);
  const textWidth = Math.max(0, ...lines.map((line) => measureText(line, font)));
  return {
    lines,
    fontSize: size,
    font,
    lineHeight: size,
    textWidth,
    textHeight: lines.length * size,
    padding,
    wordWrap,
  };
}
