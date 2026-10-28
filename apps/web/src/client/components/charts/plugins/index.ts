/** Chart-side plugins. Registered before the Vela workspace constructs. */
import { registerPineEditorPanel } from "../side-panel/pine-editor/register";

let registered = false;

export function registerChartPlugins(): void {
  if (registered) return;
  registered = true;
  registerPineEditorPanel();
}
