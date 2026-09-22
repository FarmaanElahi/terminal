import { describe, expect, it, vi } from "vitest";
import { AuthKvStorage, toAuthCacheKey } from "../storage.js";

describe("AuthKvStorage & toAuthCacheKey", () => {
  describe("toAuthCacheKey prefix rules", () => {
    it("prefixes bare session tokens with auth:session:", () => {
      expect(toAuthCacheKey("tok_abc123")).toBe("auth:session:tok_abc123");
    });

    it("handles session: prefix cleanly", () => {
      expect(toAuthCacheKey("session:tok_abc123")).toBe("auth:session:tok_abc123");
    });

    it("prefixes active sessions index with auth:active-sessions:", () => {
      expect(toAuthCacheKey("active-sessions-user_999")).toBe("auth:active-sessions:user_999");
    });

    it("prefixes verification challenges with auth:verification:", () => {
      expect(toAuthCacheKey("verification:chall_xyz")).toBe("auth:verification:chall_xyz");
    });

    it("prefixes rate limit keys with auth:rate-limit:", () => {
      expect(toAuthCacheKey("rate-limit:login:10.0.0.1")).toBe("auth:rate-limit:login:10.0.0.1");
    });

    it("is idempotent when already prefixed with auth:", () => {
      expect(toAuthCacheKey("auth:session:tok_abc123")).toBe("auth:session:tok_abc123");
      expect(toAuthCacheKey("auth:active-sessions:u1")).toBe("auth:active-sessions:u1");
    });
  });

  describe("AuthKvStorage methods", () => {
    it("returns null on get when cache is undefined", async () => {
      const storage = new AuthKvStorage(undefined);
      expect(await storage.get("tok_1")).toBeNull();
    });

    it("retrieves value using prefixed key with fallback to legacy key", async () => {
      const mockKv = {
        get: vi.fn().mockImplementation(async (key: string) => {
          if (key === "auth:session:tok_prefixed") return "val_prefixed";
          if (key === "tok_legacy") return "val_legacy";
          return null;
        }),
      } as unknown as KVNamespace;

      const storage = new AuthKvStorage(mockKv);

      // Hit prefixed
      const res1 = await storage.get("tok_prefixed");
      expect(res1).toBe("val_prefixed");
      expect(mockKv.get).toHaveBeenCalledWith("auth:session:tok_prefixed");

      // Fallback to legacy
      const res2 = await storage.get("tok_legacy");
      expect(res2).toBe("val_legacy");
      expect(mockKv.get).toHaveBeenCalledWith("auth:session:tok_legacy");
      expect(mockKv.get).toHaveBeenCalledWith("tok_legacy");
    });

    it("sets value with minimum 60s TTL when ttl provided", async () => {
      const mockKv = {
        put: vi.fn().mockResolvedValue(undefined),
      } as unknown as KVNamespace;

      const storage = new AuthKvStorage(mockKv);
      await storage.set("tok_abc", "data_123", 30); // 30s < 60s min
      expect(mockKv.put).toHaveBeenCalledWith("auth:session:tok_abc", "data_123", {
        expirationTtl: 60,
      });

      await storage.set("tok_xyz", "data_456");
      expect(mockKv.put).toHaveBeenCalledWith("auth:session:tok_xyz", "data_456");
    });

    it("deletes key and cleans up legacy key", async () => {
      const mockKv = {
        delete: vi.fn().mockResolvedValue(undefined),
      } as unknown as KVNamespace;

      const storage = new AuthKvStorage(mockKv);
      await storage.delete("tok_del");
      expect(mockKv.delete).toHaveBeenCalledWith("auth:session:tok_del");
      expect(mockKv.delete).toHaveBeenCalledWith("tok_del");
    });

    it("increments numeric counters with ttl", async () => {
      const mockKv = {
        get: vi.fn().mockResolvedValue("5"),
        put: vi.fn().mockResolvedValue(undefined),
      } as unknown as KVNamespace;

      const storage = new AuthKvStorage(mockKv);
      const next = await storage.increment("rate-limit:login:ip", 120);
      expect(next).toBe(6);
      expect(mockKv.put).toHaveBeenCalledWith("auth:rate-limit:login:ip", "6", {
        expirationTtl: 120,
      });
    });
  });
});
