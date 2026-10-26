import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("./", import.meta.url));
const file = path.join(root, "dist/atlas-chart.html");
// The demo embeds both the native-study worker and the Pine worker so the
// single-file reference can exercise the real off-main-thread path.
const budget = 2600 * 1024;
if (!existsSync(file)) {
  throw new Error("dist/atlas-chart.html is missing. Run `pnpm run demo:build` first.");
}
const bytes = statSync(file).size;
const kib = (bytes / 1024).toFixed(1);
console.log(`demo bundle: ${kib} KiB (budget ${(budget / 1024).toFixed(0)} KiB)`);
if (bytes > budget) {
  throw new Error(`Demo bundle exceeds the ${(budget / 1024).toFixed(0)} KiB budget: ${kib} KiB`);
}
