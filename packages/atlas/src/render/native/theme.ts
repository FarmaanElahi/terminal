import type { AtlasTheme } from "../../core/types.js";

export interface NativeTheme {
  background: string;
  axis: string;
  grid: string;
  text: string;
  muted: string;
  font: string;
  up: string;
  down: string;
  crosshair: string;
  chip: string;
  chipText: string;
}

export const NATIVE_THEMES: Record<AtlasTheme, NativeTheme> = {
  dark: {
    background: "#0C1116",
    axis: "#0A0F14",
    grid: "#1A242C",
    text: "#DCE4E8",
    muted: "#7F909B",
    font: "11px ui-sans-serif, system-ui, -apple-system, sans-serif",
    up: "#52C7A4",
    down: "#E27474",
    crosshair: "#8FA1AC",
    chip: "#26323B",
    chipText: "#E9EFF2",
  },
  light: {
    background: "#FFFFFF",
    axis: "#F4F0E8",
    grid: "#E4E0D6",
    text: "#1F2933",
    muted: "#68737D",
    font: "11px ui-sans-serif, system-ui, -apple-system, sans-serif",
    up: "#1F8A70",
    down: "#C0504D",
    crosshair: "#5D6C74",
    chip: "#E6DFD2",
    chipText: "#20272C",
  },
};
