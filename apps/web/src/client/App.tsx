/**
 * App — root component. Composes AppHeader + CommandPalette + LayoutEngine.
 */
import { AppHeader } from "./components/layout/AppHeader";
import { CommandPalette } from "./components/palette/CommandPalette";
import { LayoutEngine } from "./components/dashboard/LayoutEngine";

export function App() {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100dvh",
        overflow: "hidden",
        background: "var(--background)",
      }}
    >
      <AppHeader />
      <LayoutEngine />
      <CommandPalette />
    </div>
  );
}
