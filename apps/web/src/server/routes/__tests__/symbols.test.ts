import { describe, expect, it, vi } from "vitest";
import symbolsRoute from "../symbols";

describe("Symbols Route (/api/symbols)", () => {
  it("serves symbols.json from SYMBOLS_BUCKET when present", async () => {
    const mockSymbols = JSON.stringify({
      symbols: [{ s: "NSE:RELIANCE", exch: "NSE" }],
    });

    const mockBucket: any = {
      get: vi.fn(async (key: string) => {
        if (key === "symbols.json") {
          return {
            text: async () => mockSymbols,
            etag: "abc123etag",
          };
        }
        return null;
      }),
    };

    const res = await symbolsRoute.request("/", {
      method: "GET",
    }, {
      SYMBOLS_BUCKET: mockBucket,
    } as any);

    expect(res.status).toBe(200);
    expect(res.headers.get("ETag")).toBe('"abc123etag"');
    const data = (await res.json()) as any;
    expect(data.symbols[0].s).toBe("NSE:RELIANCE");
    expect(mockBucket.get).toHaveBeenCalledWith("symbols.json");
  });

  it("returns 304 Not Modified when ETag matches If-None-Match", async () => {
    const mockBucket: any = {
      get: vi.fn(async (key: string) => ({
        text: async () => "{}",
        etag: "etag-match-999",
      })),
    };

    const res = await symbolsRoute.request("/", {
      method: "GET",
      headers: {
        "if-none-match": '"etag-match-999"',
      },
    }, {
      SYMBOLS_BUCKET: mockBucket,
    } as any);

    expect(res.status).toBe(304);
  });

  it("falls back to bundled seedData when SYMBOLS_BUCKET has no symbols.json", async () => {
    const mockBucket: any = {
      get: vi.fn(async () => null),
    };

    const res = await symbolsRoute.request("/", {
      method: "GET",
    }, {
      SYMBOLS_BUCKET: mockBucket,
    } as any);

    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.symbols).toBeDefined();
    expect(Array.isArray(data.symbols)).toBe(true);
  });
});
