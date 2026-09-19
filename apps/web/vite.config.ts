import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import devServer from "@hono/vite-dev-server";
import path from "node:path";
import { WebSocketServer } from "ws";
import { createDevFeedHandler } from "./src/server/feed/dev-feed-server.ts";

function devWebSocketPlugin() {
  return {
    name: "dev-websocket-feed",
    configureServer(server: any) {
      const wss = new WebSocketServer({ noServer: true });
      const handleConnection = createDevFeedHandler();
      wss.on("connection", handleConnection);

      server.httpServer?.on("upgrade", (req: any, socket: any, head: any) => {
        const url = new URL(req.url || "", "http://localhost:5175");
        if (url.pathname === "/feed") {
          wss.handleUpgrade(req, socket, head, (ws) => {
            wss.emit("connection", ws, req);
          });
        }
      });
    },
  };
}

export default defineConfig(({ command }) => {
  if (command === "serve") {
    // Development mode: Hono handles API + Proxies, devWebSocketPlugin handles /feed, Vite handles React HMR
    return {
      plugins: [
        devWebSocketPlugin(),
        devServer({
          entry: "src/server/index.ts",
          // Only forward /api and /proxy to Hono in dev mode; let devWebSocketPlugin handle /feed
          exclude: [/^(?!\/(api|proxy)).*$/],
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
