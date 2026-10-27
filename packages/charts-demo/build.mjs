import { build, transform } from "esbuild";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";

const root = new URL("./", import.meta.url);
const outDir = new URL("dist/", root);

async function bundleWorker(entry) {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    format: "iife",
    target: ["es2020"],
    write: false,
    sourcemap: false,
    minify: true,
    legalComments: "none",
  });
  return result.outputFiles[0].text;
}

const result = await build({
  entryPoints: [new URL("main.js", root).pathname],
  bundle: true,
  format: "iife",
  target: ["es2020"],
  write: false,
  sourcemap: false,
  minify: true,
  legalComments: "none",
});

const js = result.outputFiles[0].text;
const studyWorkerSource = await bundleWorker(new URL("../charts/src/study-worker.ts", root).pathname);
const pineWorkerSource = await bundleWorker(new URL("../charts-pinets/src/worker/entry.ts", root).pathname);
const baseCss = await readFile(new URL("styles.css", root), "utf8");
let featureCss = "";
try {
  const files = (await readdir(new URL("styles/", root)))
    .filter((file) => file.endsWith(".css"))
    .sort();
  for (const file of files) {
    featureCss += `\n${await readFile(new URL(`styles/${file}`, root), "utf8")}`;
  }
} catch {
  // Optional feature styles directory.
}
const css = (await transform(baseCss + featureCss, { loader: "css", minify: true, target: ["es2020"] })).code;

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
<script>globalThis.__ATLAS_STUDY_WORKER_SOURCE__=${JSON.stringify(studyWorkerSource).replace(/</g, "\\u003c")};globalThis.__ATLAS_PINE_WORKER_SOURCE__=${JSON.stringify(pineWorkerSource).replace(/</g, "\\u003c")};</script>
<script>${js}</script>
</body>
</html>`;

const workspaceResult = await build({
  entryPoints: [new URL("workspace-main.js", root).pathname],
  bundle: true,
  format: "iife",
  target: ["es2020"],
  write: false,
  sourcemap: false,
  minify: true,
  legalComments: "none",
});
const workspaceJs = workspaceResult.outputFiles[0].text;
const workspaceHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>Atlas workspace — package demo</title>
<style>${css}</style>
</head>
<body>
<div id="app"></div>
<script>${workspaceJs}</script>
</body>
</html>`;

await mkdir(outDir, { recursive: true });
await writeFile(new URL("atlas-chart.html", outDir), html);
await writeFile(new URL("atlas-workspace.html", outDir), workspaceHtml);
console.log(`built dist/atlas-chart.html — ${(html.length / 1024).toFixed(1)} KiB`);
console.log(`built dist/atlas-workspace.html — ${(workspaceHtml.length / 1024).toFixed(1)} KiB`);
