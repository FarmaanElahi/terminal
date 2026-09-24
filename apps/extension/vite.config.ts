import { crx } from "@crxjs/vite-plugin";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { defineConfig } from "vite";

import manifest from "./src/manifest.js";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    crx({ manifest }),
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
    sourcemap: true,
    rollupOptions: {
      input: {
        tab: path.resolve(__dirname, "src/tab/index.html"),
        studio: path.resolve(__dirname, "src/pine/studio/index.html"),
      },
    },
  },
});
