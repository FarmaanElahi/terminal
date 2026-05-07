import { describe, it, expect } from "vitest";
import { encode, decode, encodeHeartbeatEcho } from "../src/framing";

describe("framing", () => {
  it("round-trips a single message", () => {
    const msg = { m: "set_auth_token", p: ["unauthorized_user_token"] };
    const encoded = encode(msg);
    const frames = [...decode(encoded)];
    expect(frames).toHaveLength(1);
    expect(frames[0]).toEqual({ kind: "message", data: msg });
  });

  it("encodes multiple messages concatenated", () => {
    const a = { m: "set_locale", p: ["en", "IN"] };
    const b = { m: "quote_create_session", p: ["qs_1"] };
    const encoded = encode([a, b]);
    const frames = [...decode(encoded)];
    expect(frames).toEqual([
      { kind: "message", data: a },
      { kind: "message", data: b },
    ]);
  });

  it("decodes heartbeats and preserves raw payload", () => {
    const raw = "~h~42";
    const wire = `~m~${raw.length}~m~${raw}`;
    const frames = [...decode(wire)];
    expect(frames).toEqual([{ kind: "heartbeat", raw }]);
    expect(encodeHeartbeatEcho(raw)).toBe(wire);
  });

  it("ignores trailing garbage after a valid frame", () => {
    const msg = { m: "ping", p: [] };
    const wire = encode(msg) + "garbage";
    const frames = [...decode(wire)];
    expect(frames).toEqual([{ kind: "message", data: msg }]);
  });

  it("handles frame with unicode correctly (length is JSON string length)", () => {
    const msg = { m: "quote_add_symbols", p: ["qs_1", "NSE:★"] };
    const encoded = encode(msg);
    const frames = [...decode(encoded)];
    expect(frames).toEqual([{ kind: "message", data: msg }]);
  });

  it("returns nothing for empty input", () => {
    expect([...decode("")]).toEqual([]);
  });

  it("interleaves json and heartbeat frames", () => {
    const msg = { m: "qsd", p: ["qs_1", { n: "NSE:RELIANCE", v: { lp: 2820 } }] };
    const wire = encode(msg) + `~m~5~m~~h~99`;
    const frames = [...decode(wire)];
    expect(frames).toEqual([
      { kind: "message", data: msg },
      { kind: "heartbeat", raw: "~h~99" },
    ]);
  });
});
