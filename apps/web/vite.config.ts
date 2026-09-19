import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import devServer from "@hono/vite-dev-server";
import path from "node:path";

export default defineConfig(({ command }) => {
  if (command === "serve") {
    // Development mode: Hono handles API + WebSocket, Vite handles React HMR
    return {
      plugins: [
        devServer({
          entry: "src/server/index.ts",
          // Don't proxy these paths to Hono; let Vite serve them
          exclude: [
            /^\/@.+$/,
            /^\/src\/.+$/,
            /^\/node_modules\/.+$/,
            /\.(?:ts|tsx|js|jsx|css|html)$/,
          ],
        }),
        react(),
        tailwindcss(),
      ],
      resolve: {
        alias: { "@": path.resolve(__dirname, "./src") },
      },
      server: {
        port: 5175,
        strictPort: true,
      },
    };
  }

  // Production build — separate client & server outputs
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { "@": path.resolve(__dirname, "./src") },
    },
    build: {
      outDir: "dist/client",
      emptyOutDir: true,
      rollupOptions: {
        input: path.resolve(__dirname, "index.html"),
      },
    },
  };
});
