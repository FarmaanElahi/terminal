import { describe, expect, it } from "vitest";
import { resolveAuthNetworkConfig } from "../url-config.js";
import type { Env } from "../../env.js";

describe("resolveAuthNetworkConfig", () => {
  it("defaults to localhost:5173 when no environment URL is set", () => {
    const config = resolveAuthNetworkConfig({} as Env);
    expect(config.origin).toBe("http://localhost:5173");
    expect(config.rpID).toBe("localhost");
    expect(config.isSecure).toBe(false);
    expect(config.crossSite).toBe(false);
  });

  it("handles https production URL properly", () => {
    const config = resolveAuthNetworkConfig({
      BETTER_AUTH_URL: "https://terminal-web.devfarmaan.workers.dev",
    } as unknown as Env);

    expect(config.origin).toBe("https://terminal-web.devfarmaan.workers.dev");
    expect(config.rpID).toBe("terminal-web.devfarmaan.workers.dev");
    expect(config.isSecure).toBe(true);
    expect(config.crossSite).toBe(true);
  });

  it("marks http localhost as insecure even if explicit URL is given", () => {
    const config = resolveAuthNetworkConfig({
      BETTER_AUTH_URL: "http://localhost:8787",
    } as unknown as Env);

    expect(config.origin).toBe("http://localhost:8787");
    expect(config.rpID).toBe("localhost");
    expect(config.isSecure).toBe(false);
    expect(config.crossSite).toBe(false);
  });

  it("opts into cross-site cookies on loopback when requested", () => {
    const config = resolveAuthNetworkConfig({
      BETTER_AUTH_URL: "http://localhost:5173",
      AUTH_CROSS_SITE_COOKIES: "true",
    } as unknown as Env);

    expect(config.isSecure).toBe(false);
    expect(config.crossSite).toBe(true);
  });

  it("safely recovers from invalid URL strings", () => {
    const config = resolveAuthNetworkConfig({
      BETTER_AUTH_URL: "not-a-valid-url",
    } as unknown as Env);

    expect(config.origin).toBe("http://localhost:5173");
    expect(config.rpID).toBe("localhost");
    expect(config.isSecure).toBe(false);
    expect(config.crossSite).toBe(false);
  });
});
