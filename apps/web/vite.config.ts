import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import fs from "node:fs";
import path from "node:path";

/**
 * During `vite dev`, if a local-only `wrangler.local.jsonc` exists next to this
 * config, the Worker runs against it instead of the production `wrangler.jsonc`
 * (e.g. remote D1/KV, local R2 + Durable Objects, localhost auth URL).
 *
 * Builds always use the production `wrangler.jsonc` so `pnpm deploy` is
 * unaffected.
 */
const localConfig = "wrangler.local.jsonc";
const hasLocalConfig = fs.existsSync(path.resolve(__dirname, localConfig));

export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    tailwindcss(),
    ...(process.env.VITEST
      ? []
      : [
          cloudflare({
            configPath: command === "serve" && hasLocalConfig ? localConfig : undefined,
          }),
        ]),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      ...(process.env.VITEST
        ? {
            "cloudflare:workers": path.resolve(
              __dirname,
              "./src/test/cloudflare-workers-mock.ts",
            ),
          }
        : {}),
    },
  },
}));
