import { mkdir, readFile, writeFile } from "node:fs/promises";
import { build, transform } from "esbuild";

const root = new URL("./", import.meta.url);
const outDir = new URL("dist/", root);

const result = await build({
  entryPoints: [new URL("main.js", root).pathname],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["es2020"],
  write: false,
  sourcemap: false,
  minify: true,
  legalComments: "none",
});
const js = result.outputFiles[0].text;
const css = (await transform(await readFile(new URL("styles.css", root), "utf8"), {
  loader: "css",
  minify: true,
  target: ["es2020"],
})).code;

const template = await readFile(new URL("index.html", root), "utf8");
const html = template
  .replace(
    '<link rel="stylesheet" href="./styles.css">',
    `<style>${css}</style>`,
  )
  .replace(
    '<script type="module" src="./main.js"></script>',
    `<script>${js}</script>`,
  );

await mkdir(outDir, { recursive: true });
await writeFile(new URL("index.html", outDir), html);
console.log(`built playground/dist/index.html — ${(html.length / 1024).toFixed(1)} KiB`);
