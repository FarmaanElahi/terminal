import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  server: {
    port: 5174,
    proxy: {
      "/cl": {
        target: "https://charting-library.tradingview-widget.com/charting_library",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/cl/, ""),
      },
      "/symbols": {
        target: process.env.MARKET_DATA_BACKEND || "http://localhost:8787",
        changeOrigin: true,
      },
      "/api/symbols": {
        target: process.env.MARKET_DATA_BACKEND || "http://localhost:8787",
        changeOrigin: true,
      },
      "/ws": {
        target: process.env.MARKET_DATA_BACKEND || "http://localhost:8787",
        ws: true,
        changeOrigin: true,
      },
      "/logo": {
        target: process.env.MARKET_DATA_BACKEND || "http://localhost:8787",
        changeOrigin: true,
      },
      "/upstox": {
        target: process.env.MARKET_DATA_BACKEND || "http://localhost:8787",
        changeOrigin: true,
      },
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        chart: resolve(__dirname, "chart.html"),
      },
    },
  },
});

