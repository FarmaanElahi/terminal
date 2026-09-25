import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { build, defineConfig, type LibraryFormats } from "vite";

const extensionScripts: Array<{
  entry: string;
  name: string;
  formats: LibraryFormats[];
  fileName: () => string;
}> = [
  {
    entry: path.resolve(__dirname, "src/engine/injector.ts"),
    name: "TerminalIndicatorInjector",
    formats: ["iife"],
    fileName: () => "indicator-injector.js",
  },
  {
    entry: path.resolve(__dirname, "src/content/tv-isolated.ts"),
    name: "TvIsolated",
    formats: ["iife"],
    fileName: () => "tv-isolated.js",
  },
  {
    entry: path.resolve(__dirname, "src/content/tv-main.ts"),
    name: "TvMain",
    formats: ["iife"],
    fileName: () => "tv-main.js",
  },
  {
    entry: path.resolve(__dirname, "src/background/index.ts"),
    name: "TerminalBackground",
    formats: ["es"],
    fileName: () => "background.js",
  },
];

function extensionScriptsPlugin() {
  return {
    name: "extension-scripts-builder",
    async closeBundle() {
      await Promise.all(
        extensionScripts.map((s) =>
          build({
            configFile: false,
            resolve: {
              alias: {
                "@": path.resolve(__dirname, "src"),
              },
            },
            build: {
              outDir: path.resolve(__dirname, "dist"),
              emptyOutDir: false,
              sourcemap: false,
              minify: true,
              lib: {
                entry: s.entry,
                name: s.name,
                formats: s.formats,
                fileName: s.fileName,
              },
            },
          }),
        ),
      );
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    extensionScriptsPlugin(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    port: 5176,
    strictPort: true,
    cors: {
      origin: [/^chrome-extension:\/\//],
    },
    hmr: {
      port: 5177,
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      input: {
        sidepanel: path.resolve(__dirname, "src/sidepanel/index.html"),
        tab: path.resolve(__dirname, "src/tab/index.html"),
      },
    },
  },
});
