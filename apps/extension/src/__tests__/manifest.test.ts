import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

interface Manifest {
  host_permissions?: string[];
  content_scripts?: Array<{
    matches?: string[];
    js?: string[];
    run_at?: string;
    all_frames?: boolean;
    world?: string;
  }>;
}

const manifestPath = path.resolve(__dirname, "../../public/manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Manifest;

const TRADINGVIEW_CHART_HOSTS = [
  "*://kite.zerodha.com/*",
  "*://tv.zerodha.com/*",
  "*://tv.dhan.co/*",
  "*://tv-web.dhan.co/*",
];

describe("extension manifest indicator injection", () => {
  it("grants host access to every supported TradingView chart host", () => {
    for (const host of TRADINGVIEW_CHART_HOSTS) {
      expect(manifest.host_permissions).toContain(host);
    }
  });

  it("injects the indicator engine into every supported chart host at document_start", () => {
    const injector = manifest.content_scripts?.find((script) =>
      script.js?.includes("indicator-injector.js"),
    );

    expect(injector).toBeDefined();
    expect(injector?.run_at).toBe("document_start");
    expect(injector?.all_frames).toBe(true);
    expect(injector?.world).toBe("MAIN");
    for (const host of TRADINGVIEW_CHART_HOSTS) {
      expect(injector?.matches).toContain(host);
    }
  });
});
