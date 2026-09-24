import path from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: false,
    lib: {
      entry: path.resolve(__dirname, "src/injector/injector.ts"),
      name: "PineChartInjector",
      formats: ["iife"],
      fileName: () => "injector.js",
    },
  },
});
