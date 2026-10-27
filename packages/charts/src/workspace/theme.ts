/**
 * Workspace theme contract.
 *
 * The engine supports exactly two named themes. Theme is a visual input owned
 * by the host and is never part of the persisted workspace document.
 */

export type ThemeName = "dark" | "light";

export const THEME_NAMES: readonly ThemeName[] = ["dark", "light"];

export function isThemeName(value: unknown): value is ThemeName {
  return value === "dark" || value === "light";
}
