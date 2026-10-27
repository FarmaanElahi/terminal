import {
  AtlasWorkspace,
  BinanceProvider,
} from "../src/index.ts";

const workspace = new AtlasWorkspace(
  "#workspace",
  {
    symbol: "binance:BTCUSDT",
    timeframe: "1m",
    theme: "dark",
  },
  {
    providers: {
      binance: new BinanceProvider(),
    },
  },
);

workspace.atlas.on("error", ({ error }) => {
  console.error("[atlas]", error);
});

void workspace.ready();

// Debug handle for the console while the workspace is being built.
(globalThis as { atlasWorkspace?: AtlasWorkspace }).atlasWorkspace = workspace;

if (import.meta.hot) {
  import.meta.hot.dispose(() => workspace.destroy());
}
