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
    port: 5173,
    strictPort: true,
    // Vite 7 tightened CORS defaults; the service worker fetches the HMR client
    // from a `chrome-extension://<id>` origin, which the default deny-list blocks.
    // Allow any chrome-extension origin in dev.
    cors: {
      origin: [/^chrome-extension:\/\//],
    },
    hmr: {
      port: 5174,
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: true,
    rollupOptions: {
      // CRXJS auto-registers HTML files referenced from manifest entries
      // (sidepanel, popup, options) as Vite inputs, but the full-tab page
      // is exposed only through `web_accessible_resources` and isn't
      // discovered automatically. Wire it in explicitly so its <script
      // type="module" src="./main.tsx"> goes through the bundler instead
      // of being copied verbatim.
      input: {
        tab: path.resolve(__dirname, "src/tab/index.html"),
      },
    },
  },
});
