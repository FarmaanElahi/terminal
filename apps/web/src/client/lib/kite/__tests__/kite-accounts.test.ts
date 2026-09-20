import { beforeEach, describe, expect, it } from "vitest";
import {
  addAccount,
  getAccount,
  isTokenStale,
  listAccounts,
  removeAccount,
  setAccounts,
  todaysIstSixAmEpochMs,
  updateAccount,
  type KiteAccount,
} from "../kite-accounts.js";

const store = new Map<string, string>();
const localStorageMock = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => store.set(key, value),
  removeItem: (key: string) => store.delete(key),
  clear: () => store.clear(),
};

(globalThis as any).localStorage = localStorageMock;
(globalThis as any).window = {
  localStorage: localStorageMock,
  dispatchEvent: () => true,
};

describe("kite-accounts", () => {
  beforeEach(() => {
    localStorageMock.clear();
  });

  it("lists empty accounts when none stored", () => {
    expect(listAccounts()).toEqual([]);
  });

  it("adds and retrieves an account", () => {
    const acc = addAccount({
      label: "Test Zerodha",
      apiKey: "test_key",
      apiSecret: "test_secret",
    });

    expect(acc.id).toBeDefined();
    expect(acc.label).toBe("Test Zerodha");
    expect(listAccounts()).toHaveLength(1);
    expect(getAccount(acc.id)?.apiKey).toBe("test_key");
  });

  it("updates an account patch", () => {
    const acc = addAccount({
      label: "Main",
      apiKey: "k1",
      apiSecret: "s1",
    });

    updateAccount(acc.id, {
      accessToken: "token_abc",
      userId: "USER123",
      userName: "Trader Joe",
    });

    const updated = getAccount(acc.id);
    expect(updated?.accessToken).toBe("token_abc");
    expect(updated?.userId).toBe("USER123");
    expect(updated?.userName).toBe("Trader Joe");
  });

  it("removes an account", () => {
    const acc = addAccount({
      label: "To Remove",
      apiKey: "k",
      apiSecret: "s",
    });
    expect(listAccounts()).toHaveLength(1);

    removeAccount(acc.id);
    expect(listAccounts()).toHaveLength(0);
    expect(getAccount(acc.id)).toBeUndefined();
  });

  describe("isTokenStale & todaysIstSixAmEpochMs", () => {
    it("computes 06:00 IST for today correctly", () => {
      // 2026-09-20 12:00:00 UTC = 2026-09-20 17:30:00 IST
      const refUtc = Date.UTC(2026, 8, 20, 12, 0, 0);
      const sixAm = todaysIstSixAmEpochMs(refUtc);
      // 06:00 IST = 00:30 UTC
      expect(new Date(sixAm).toISOString()).toBe("2026-09-20T00:30:00.000Z");
    });

    it("marks token stale if expired is true", () => {
      expect(isTokenStale({ expired: true, lastVerifiedAt: Date.now() })).toBe(true);
    });

    it("marks token stale if lastVerifiedAt is missing", () => {
      expect(isTokenStale({})).toBe(true);
    });

    it("marks token stale if verified before 06:00 IST", () => {
      const refUtc = Date.UTC(2026, 8, 20, 12, 0, 0); // 17:30 IST
      const verifiedAt = Date.UTC(2026, 8, 19, 23, 0, 0); // before 00:30 UTC / 06:00 IST
      expect(isTokenStale({ lastVerifiedAt: verifiedAt }, refUtc)).toBe(true);
    });

    it("marks token valid if verified after 06:00 IST today", () => {
      const refUtc = Date.UTC(2026, 8, 20, 12, 0, 0); // 17:30 IST
      const verifiedAt = Date.UTC(2026, 8, 20, 5, 0, 0); // after 00:30 UTC
      expect(isTokenStale({ lastVerifiedAt: verifiedAt }, refUtc)).toBe(false);
    });
  });
});
