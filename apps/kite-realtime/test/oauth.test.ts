import { describe, expect, it } from "vitest";

import {
  buildCallbackRedirect,
  buildLoginUrl,
  computeChecksum,
  isValidExtensionId,
} from "../src/oauth";
import { loadConfig } from "../src/protocol";

const cfg = loadConfig({});

describe("buildLoginUrl", () => {
  it("builds the kite v3 login URL with redirect_params for ext id", () => {
    const url = buildLoginUrl(
      cfg,
      "abc123",
      "abcdefghijklmnopabcdefghijklmnop", // 32 chars [a-p]
    );
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe(
      "https://kite.zerodha.com/connect/login",
    );
    expect(parsed.searchParams.get("v")).toBe("3");
    expect(parsed.searchParams.get("api_key")).toBe("abc123");
    expect(parsed.searchParams.get("redirect_params")).toBe(
      "ext_id=abcdefghijklmnopabcdefghijklmnop",
    );
  });
});

describe("computeChecksum", () => {
  it("returns a 64-char lowercase hex digest", async () => {
    const got = await computeChecksum("api_key", "request_token", "api_secret");
    expect(got).toMatch(/^[0-9a-f]{64}$/);
  });

  it("agrees with a Node SubtleCrypto reference for the concatenated inputs", async () => {
    // Reference computed independently here in the test using the same
    // SubtleCrypto API. Catches regressions in encoding / ordering.
    const concat = "key1" + "rt1" + "secret1";
    const buf = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(concat),
    );
    const expected = [...new Uint8Array(buf)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    const got = await computeChecksum("key1", "rt1", "secret1");
    expect(got).toBe(expected);
  });

  it("changes when any input changes", async () => {
    const a = await computeChecksum("k", "t", "s");
    const b = await computeChecksum("k", "t", "s2");
    const c = await computeChecksum("k", "t2", "s");
    const d = await computeChecksum("k2", "t", "s");
    expect(new Set([a, b, c, d]).size).toBe(4);
  });
});

describe("isValidExtensionId", () => {
  it("accepts canonical 32-char chrome ext ids", () => {
    expect(
      isValidExtensionId("abcdefghijklmnopabcdefghijklmnop"),
    ).toBe(true);
  });

  it("rejects malformed ids", () => {
    expect(isValidExtensionId("")).toBe(false);
    expect(isValidExtensionId("ABCDEFGHIJKLMNOPABCDEFGHIJKLMNOP")).toBe(false);
    expect(isValidExtensionId("abcdefghijklmnop")).toBe(false);
    expect(isValidExtensionId("zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz")).toBe(false);
  });
});

describe("buildCallbackRedirect", () => {
  it("forwards request_token and other params, drops ext_id", () => {
    const params = new URLSearchParams({
      request_token: "RT123",
      action: "login",
      status: "success",
      ext_id: "abcdefghijklmnopabcdefghijklmnop",
    });
    const out = buildCallbackRedirect(
      "abcdefghijklmnopabcdefghijklmnop",
      params,
    );
    const u = new URL(out);
    expect(u.host).toBe("abcdefghijklmnopabcdefghijklmnop.chromiumapp.org");
    expect(u.searchParams.get("request_token")).toBe("RT123");
    expect(u.searchParams.get("action")).toBe("login");
    expect(u.searchParams.get("status")).toBe("success");
    expect(u.searchParams.get("ext_id")).toBe(null);
  });
});
