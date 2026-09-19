import fs from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

function symbolsPlugin(): Plugin {
  return {
    name: "market-data-symbols-plugin",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url ?? "";
        if (rawUrl === "/symbols" || rawUrl.startsWith("/symbols?")) {
          const symbolsPath = resolve(__dirname, "../market-data/src/symbols.json");
          if (fs.existsSync(symbolsPath)) {
            const content = fs.readFileSync(symbolsPath, "utf-8");
            const rawCatalog = JSON.parse(content);
            const clientCatalog = {
              exchanges: rawCatalog.exchanges,
              symbols: (rawCatalog.symbols || []).map((item: any) => {
                // eslint-disable-next-line @typescript-eslint/no-unused-vars
                const { providers, ...rest } = item;
                return rest;
              }),
            };
            const clientContent = JSON.stringify(clientCatalog);

            let hash = 0;
            for (let i = 0; i < clientContent.length; i++) {
              hash = ((hash << 5) - hash + clientContent.charCodeAt(i)) | 0;
            }
            const etag = `W/"${Math.abs(hash).toString(16)}-${clientContent.length}"`;

            if (req.headers["if-none-match"] === etag) {
              res.statusCode = 304;
              res.setHeader("ETag", etag);
              res.setHeader("Cache-Control", "public, max-age=300");
              res.setHeader("Access-Control-Allow-Origin", "*");
              res.end();
              return;
            }

            res.statusCode = 200;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.setHeader("ETag", etag);
            res.setHeader("Cache-Control", "public, max-age=300");
            res.setHeader("Access-Control-Allow-Origin", "*");
            res.end(clientContent);
            return;
          }
        }

        if (rawUrl.startsWith("/logo/")) {
          let logoSlug = rawUrl.slice("/logo/".length).split("?")[0] || "";
          if (!logoSlug.endsWith(".svg")) {
            logoSlug += ".svg";
          }
          const upstreamUrl = `https://s3-symbol-logo.tradingview.com/${logoSlug}`;
          fetch(upstreamUrl)
            .then(async (upstream) => {
              if (upstream.ok) {
                res.statusCode = 200;
                res.setHeader("Content-Type", "image/svg+xml");
                res.setHeader("Cache-Control", "public, max-age=604800, immutable");
                res.setHeader("Access-Control-Allow-Origin", "*");
                const svgText = await upstream.text();
                res.end(svgText);
              } else {
                res.statusCode = 404;
                res.end("Logo not found");
              }
            })
            .catch((err) => {
              res.statusCode = 502;
              res.end(String(err));
            });
          return;
        }

        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [symbolsPlugin()],
  server: {
    port: 5174,
    proxy: {
      "/cl": {
        target: "https://charting-library.tradingview-widget.com/charting_library",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/cl/, ""),
      },
      "/ws": {
        target: process.env.MARKET_DATA_BACKEND || "https://terminal-market-data.devfarmaan.workers.dev",
        ws: true,
        changeOrigin: true,
      },
      "/logo": {
        target: process.env.MARKET_DATA_BACKEND || "https://terminal-market-data.devfarmaan.workers.dev",
        changeOrigin: true,
      },
      "/upstox": {
        target: process.env.MARKET_DATA_BACKEND || "https://terminal-market-data.devfarmaan.workers.dev",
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

