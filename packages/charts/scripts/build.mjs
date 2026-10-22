import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const outDir = new URL("dist/", root);

const result = await build({
  entryPoints: [new URL("demo/main.js", root).pathname],
  bundle: true,
  format: "iife",
  target: ["es2020"],
  write: false,
  sourcemap: false,
  minify: false,
  legalComments: "none",
});

const js = result.outputFiles[0].text;
const css = await readFile(new URL("demo/styles.css", root), "utf8");

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>Meridian Charts — reference recreation</title>
<style>${css}</style>
</head>
<body>
<div id="app"></div>
<script>${js}</script>
</body>
</html>`;

await mkdir(outDir, { recursive: true });
await writeFile(new URL("atlas-chart.html", outDir), html);
console.log(`built dist/atlas-chart.html — ${(html.length / 1024).toFixed(1)} KiB`);
