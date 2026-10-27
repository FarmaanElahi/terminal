import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("./", import.meta.url));
const files = [
  {
    name: "atlas-chart.html",
    // The legacy reference page embeds both the native-study worker and the
    // Pine worker. Keep a small margin above the shipped size.
    budget: 2650 * 1024,
  },
  {
    name: "atlas-workspace.html",
    // Package workspace page: workspace package, chart engine, shared feed.
    budget: 1000 * 1024,
  },
];
for (const fileInfo of files) {
  const file = path.join(root, `dist/${fileInfo.name}`);
  if (!existsSync(file)) {
    throw new Error(`dist/${fileInfo.name} is missing. Run \`pnpm run demo:build\` first.`);
  }
  const bytes = statSync(file).size;
  const kib = (bytes / 1024).toFixed(1);
  console.log(`${fileInfo.name}: ${kib} KiB (budget ${(fileInfo.budget / 1024).toFixed(0)} KiB)`);
  if (bytes > fileInfo.budget) {
    throw new Error(`${fileInfo.name} exceeds the ${(fileInfo.budget / 1024).toFixed(0)} KiB budget: ${kib} KiB`);
  }
}
