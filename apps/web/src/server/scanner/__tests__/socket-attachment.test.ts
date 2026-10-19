/**
 * Unit tests for per-socket hibernation attachments (pure helpers).
 */

import { describe, expect, it } from "vitest";
import {
  addTickSymbols,
  clearTickSymbols,
  emptyAttachment,
  normalizeAttachment,
  readAttachment,
  removeSubscription,
  removeTickSymbols,
  upsertSubscription,
  writeAttachment,
} from "../socket-attachment.js";
import type { ScanRequest } from "../types.js";

class FakeSocket {
  attachment: unknown = null;
  serializeCalls = 0;

  serializeAttachment(value: unknown): void {
    this.serializeCalls += 1;
    this.attachment = value;
  }

  deserializeAttachment(): unknown {
    return this.attachment;
  }
}

function asWs(socket: FakeSocket): WebSocket {
  return socket as unknown as WebSocket;
}

describe("socket attachments", () => {
  it("returns an empty attachment for non-attachment sockets", () => {
    const plain = {} as unknown as WebSocket;
    expect(readAttachment(plain)).toEqual(emptyAttachment());
    // Writing to a socket without the API must be a safe no-op.
    expect(() => writeAttachment(plain, emptyAttachment())).not.toThrow();
  });

  it("normalizes garbage into a safe shape", () => {
    expect(normalizeAttachment(null)).toEqual(emptyAttachment());
    expect(normalizeAttachment("nope")).toEqual(emptyAttachment());
    expect(normalizeAttachment({ subs: { a: { conditions: [] } }, tickSymbols: ["NSE:X", 5] })).toEqual({
      subs: { a: { conditions: [] } },
      tickSymbols: ["NSE:X"],
    });
  });

  it("round-trips through a socket", () => {
    const socket = new FakeSocket();
    const req: ScanRequest = { conditions: [{ formula: "close > 1" }] };

    writeAttachment(asWs(socket), upsertSubscription(emptyAttachment(), "sub-1", req));

    expect(socket.serializeCalls).toBe(1);
    expect(readAttachment(asWs(socket)).subs["sub-1"]).toEqual(req);
  });

  it("removes subscriptions without mutating the source attachment", () => {
    const req: ScanRequest = { conditions: [] };
    const base = upsertSubscription(emptyAttachment(), "sub-1", req);
    const removed = removeSubscription(base, "sub-1");

    expect(removed.subs).toEqual({});
    expect(base.subs["sub-1"]).toEqual(req);
    // Removing an absent id is a no-op returning the same reference.
    expect(removeSubscription(base, "missing")).toBe(base);
  });

  it("adds and removes tick symbols", () => {
    let attachment = addTickSymbols(emptyAttachment(), ["NSE:A", "NSE:B", ""]);
    expect(attachment.tickSymbols).toEqual(["NSE:A", "NSE:B"]);

    attachment = addTickSymbols(attachment, ["NSE:B", "NSE:C"]);
    expect(attachment.tickSymbols).toEqual(["NSE:A", "NSE:B", "NSE:C"]);

    attachment = removeTickSymbols(attachment, ["NSE:B"]);
    expect(attachment.tickSymbols).toEqual(["NSE:A", "NSE:C"]);

    expect(clearTickSymbols(attachment).tickSymbols).toEqual([]);
  });

  it("treats a throwing deserialize as an empty attachment", () => {
    const socket = {
      serializeAttachment: () => {},
      deserializeAttachment: () => {
        throw new Error("boom");
      },
    } as unknown as WebSocket;

    expect(readAttachment(socket)).toEqual(emptyAttachment());
  });
});
