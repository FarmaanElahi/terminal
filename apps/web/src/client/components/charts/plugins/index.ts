/** Chart-side plugins. Registered before the Vela workspace constructs. */
import { registerPineEditorPanel } from "../side-panel/pine-editor/register";
import { registerScreenerPanel } from "../side-panel/screener/register";

let registered = false;

export function registerChartPlugins(): void {
  if (registered) return;
  registered = true;
  registerScreenerPanel();
  registerPineEditorPanel();
}
