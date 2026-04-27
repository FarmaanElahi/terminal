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
  },
});
