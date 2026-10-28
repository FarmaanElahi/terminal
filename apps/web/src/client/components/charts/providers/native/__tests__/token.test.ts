import { describe, expect, it } from "vitest";
import {
  UPSTOX_TOKEN_STORAGE_KEY,
  clearStoredUpstoxToken,
  readStoredUpstoxToken,
  writeStoredUpstoxToken,
} from "../token.js";

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => [...values.keys()][index] ?? null,
    removeItem: (key: string) => {
      values.delete(key);
    },
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

describe("local Upstox token storage", () => {
  it("reads and trims the temporary local token", () => {
    const storage = memoryStorage();
    storage.setItem(UPSTOX_TOKEN_STORAGE_KEY, "  test-token  ");
    expect(readStoredUpstoxToken(storage)).toBe("test-token");
  });

  it("writes and clears the token", () => {
    const storage = memoryStorage();
    writeStoredUpstoxToken("token-123", storage);
    expect(storage.getItem(UPSTOX_TOKEN_STORAGE_KEY)).toBe("token-123");
    clearStoredUpstoxToken(storage);
    expect(readStoredUpstoxToken(storage)).toBeNull();
  });

  it("returns null for empty or missing values", () => {
    const storage = memoryStorage();
    expect(readStoredUpstoxToken(storage)).toBeNull();
    writeStoredUpstoxToken("   ", storage);
    expect(readStoredUpstoxToken(storage)).toBeNull();
  });
});
