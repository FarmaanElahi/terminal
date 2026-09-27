import { describe, expect, it } from "vitest";
import { BrokerCrypto, fromHex, toHex } from "../broker-crypto";

describe("BrokerCrypto", () => {
  const MASTER_SECRET = "test-broker-secret-32-chars-long-123456";
  const cryptoEngine = new BrokerCrypto(MASTER_SECRET);

  const sampleCreds = {
    apiKey: "kite_api_key_test_123",
    apiSecret: "kite_api_secret_test_456",
    accessToken: "kite_access_token_live_789",
    publicToken: "kite_pub_token_abc",
  };

  it("successfully encrypts and decrypts credentials with valid AAD", async () => {
    const userId = "usr_001";
    const accountId = "acc_001";
    const broker = "kite";

    const encrypted = await cryptoEngine.encryptCredentials(
      sampleCreds,
      userId,
      accountId,
      broker,
    );

    expect(encrypted.salt).toBeDefined();
    expect(encrypted.iv).toBeDefined();
    expect(encrypted.authTag).toBeDefined();
    expect(encrypted.ciphertext).toBeDefined();
    expect(encrypted.ciphertext).not.toContain("kite_api_key");

    const decrypted = await cryptoEngine.decryptCredentials(
      encrypted,
      userId,
      accountId,
      broker,
    );

    expect(decrypted).toEqual(sampleCreds);
  });

  it("produces unique salt, IV, and ciphertext on successive encryptions", async () => {
    const userId = "usr_001";
    const accountId = "acc_001";
    const broker = "kite";

    const enc1 = await cryptoEngine.encryptCredentials(sampleCreds, userId, accountId, broker);
    const enc2 = await cryptoEngine.encryptCredentials(sampleCreds, userId, accountId, broker);

    expect(enc1.salt).not.toEqual(enc2.salt);
    expect(enc1.iv).not.toEqual(enc2.iv);
    expect(enc1.ciphertext).not.toEqual(enc2.ciphertext);
  });

  it("fails decryption if ciphertext has been tampered with", async () => {
    const userId = "usr_001";
    const accountId = "acc_001";
    const broker = "kite";

    const encrypted = await cryptoEngine.encryptCredentials(
      sampleCreds,
      userId,
      accountId,
      broker,
    );

    // Tamper with first byte of ciphertext
    const tamperedCiphertext =
      (encrypted.ciphertext[0] === "0" ? "1" : "0") + encrypted.ciphertext.slice(1);

    await expect(
      cryptoEngine.decryptCredentials(
        { ...encrypted, ciphertext: tamperedCiphertext },
        userId,
        accountId,
        broker,
      ),
    ).rejects.toThrow();
  });

  it("fails decryption if authTag has been tampered with", async () => {
    const userId = "usr_001";
    const accountId = "acc_001";
    const broker = "kite";

    const encrypted = await cryptoEngine.encryptCredentials(
      sampleCreds,
      userId,
      accountId,
      broker,
    );

    const tamperedTag =
      (encrypted.authTag[0] === "0" ? "1" : "0") + encrypted.authTag.slice(1);

    await expect(
      cryptoEngine.decryptCredentials(
        { ...encrypted, authTag: tamperedTag },
        userId,
        accountId,
        broker,
      ),
    ).rejects.toThrow();
  });

  it("fails decryption if AAD does not match (wrong userId, accountId, or broker)", async () => {
    const userId = "usr_001";
    const accountId = "acc_001";
    const broker = "kite";

    const encrypted = await cryptoEngine.encryptCredentials(
      sampleCreds,
      userId,
      accountId,
      broker,
    );

    // Wrong userId
    await expect(
      cryptoEngine.decryptCredentials(encrypted, "usr_999", accountId, broker),
    ).rejects.toThrow();

    // Wrong accountId
    await expect(
      cryptoEngine.decryptCredentials(encrypted, userId, "acc_999", broker),
    ).rejects.toThrow();

    // Wrong broker
    await expect(
      cryptoEngine.decryptCredentials(encrypted, userId, accountId, "upstox"),
    ).rejects.toThrow();
  });

  it("fails decryption if a different master secret is used", async () => {
    const userId = "usr_001";
    const accountId = "acc_001";
    const broker = "kite";

    const encrypted = await cryptoEngine.encryptCredentials(
      sampleCreds,
      userId,
      accountId,
      broker,
    );

    const differentEngine = new BrokerCrypto("different-secret-that-is-32-chars-long");
    await expect(
      differentEngine.decryptCredentials(encrypted, userId, accountId, broker),
    ).rejects.toThrow();
  });

  it("converts hex to bytes and back accurately", () => {
    const original = new Uint8Array([0x00, 0x01, 0x0f, 0x10, 0xff, 0x42]);
    const hex = toHex(original);
    expect(hex).toBe("00010f10ff42");
    const restored = fromHex(hex);
    expect(restored).toEqual(original);
  });
});
