import { describe, it, expect } from "vitest";
import { parseDeviceInfo } from "../device-detection.js";

describe("device-detection", () => {
  it("formats iPhone user agent signature cleanly", () => {
    const iphoneUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6.2 Mobile/15E148 Safari/604.1";
    const res = parseDeviceInfo(iphoneUa);
    expect(res.displayName).toBe("iPhone");
    expect(res.type).toBe("mobile");
    expect(res.os).toBe("iOS");
    expect(res.browser).toBe("Safari");
  });

  it("formats iPhone standalone PWA user agent cleanly", () => {
    const iphoneUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6.2 Mobile/15E148 Safari/604.1";
    const res = parseDeviceInfo(iphoneUa, null, true);
    expect(res.displayName).toBe("iPhone (PWA)");
    expect(res.type).toBe("mobile");
  });

  it("formats Mac Chrome desktop user agent cleanly", () => {
    const macUa =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36";
    const res = parseDeviceInfo(macUa);
    expect(res.displayName).toBe("Mac (Chrome)");
    expect(res.type).toBe("desktop");
    expect(res.os).toBe("macOS");
    expect(res.browser).toBe("Chrome");
  });

  it("formats Windows Edge user agent cleanly", () => {
    const winUa =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0";
    const res = parseDeviceInfo(winUa);
    expect(res.displayName).toBe("Windows (Edge)");
    expect(res.type).toBe("desktop");
    expect(res.browser).toBe("Edge");
  });

  it("formats Android phone user agent cleanly", () => {
    const androidUa =
      "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.144 Mobile Safari/537.36";
    const res = parseDeviceInfo(androidUa);
    expect(res.displayName).toBe("Android (Chrome)");
    expect(res.type).toBe("mobile");
  });

  it("respects custom user-assigned device name when provided", () => {
    const macUa =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36";
    const res = parseDeviceInfo(macUa, "Work MacBook Pro");
    expect(res.displayName).toBe("Work MacBook Pro");
    expect(res.type).toBe("desktop");
    expect(res.details).toContain("Chrome");
  });

  it("handles empty or null user agent gracefully", () => {
    const res = parseDeviceInfo(null);
    expect(res.displayName).toBe("Web Device");
    expect(res.type).toBe("desktop");
  });
});
