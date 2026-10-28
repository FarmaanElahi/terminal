/**
 * Text metrics shared by the canvas painter and the inline editor.
 *
 * Vela deliberately keeps the frame around a text label and the editor that
 * replaces it on the same inset/rise values. Keep the same rule here so
 * entering edit mode does not make the annotation jump.
 */
export const TEXT_FRAME_INSET = 5;
export const TEXT_FRAME_RISE = 3;
export const TEXT_CARET_ROOM = 8;

export const TEXT_BUBBLE_PAD_X = 8;
export const TEXT_BUBBLE_PAD_Y = 5;

export function textLineHeight(fontSize: number): number {
  return Math.round(fontSize * 1.4);
}

export function drawingTextFontSize(textSize: number | undefined): number {
  return textSize ?? 12;
}

export function drawingTextLines(text: string | undefined, fallback: string): string[] {
  return (text ?? fallback).split("\n");
}
