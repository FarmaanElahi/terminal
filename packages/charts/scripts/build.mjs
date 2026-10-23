import { build } from "esbuild";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const outDir = new URL("dist/", root);

const result = await build({
  entryPoints: [new URL("demo/main.js", root).pathname],
  bundle: true,
  format: "iife",
  target: ["es2020"],
  write: false,
  sourcemap: false,
  // Keep identifiers for useful browser stack traces while trimming the
  // whitespace/syntax overhead so the multi-chart shell stays under budget.
  minify: false,
  minifyWhitespace: true,
  minifySyntax: true,
  legalComments: "none",
});

const js = result.outputFiles[0].text;
const baseCss = await readFile(new URL("demo/styles.css", root), "utf8");
let featureCss = "";
try {
  const files = (await readdir(new URL("demo/styles/", root)))
    .filter((file) => file.endsWith(".css"))
    .sort();
  for (const file of files) {
    featureCss += `\n${await readFile(new URL(`demo/styles/${file}`, root), "utf8")}`;
  }
} catch {
  // Optional feature styles directory.
}
const css = baseCss + featureCss;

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
