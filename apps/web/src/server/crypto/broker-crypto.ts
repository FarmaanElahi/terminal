/**
 * apps/web — Broker Credential Cryptographic Engine.
 *
 * Implements envelope encryption using:
 * - HKDF-SHA256 key derivation with per-account 16-byte random salt and user/account-scoped context.
 * - AES-256-GCM authenticated encryption with a fresh 96-bit (12-byte) random IV per write.
 * - Associated Authenticated Data (AAD) binding to `${userId}:${accountId}:${broker}`.
 *
 * Zero plaintext secrets in database. Ciphertext cannot be transplanted across accounts or users.
 * Zero non-null assertions (!).
 */

export interface EncryptedPayload {
  salt: string; // 16 bytes hex
  iv: string; // 12 bytes hex
  authTag: string; // 16 bytes hex
  ciphertext: string; // hex
}

export interface DecryptedCredentials {
  apiKey: string;
  apiSecret: string;
  accessToken?: string;
  publicToken?: string;
}

export function toHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b !== undefined) {
      hex += b.toString(16).padStart(2, "0");
    }
  }
  return hex;
}

export function fromHex(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) {
    throw new Error("Invalid hex string length");
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16);
  }
  return bytes;
}

export class BrokerCrypto {
  private masterSecret: string;

  constructor(masterSecret: string) {
    if (!masterSecret || masterSecret.length < 16) {
      throw new Error(
        "BROKER_ENCRYPTION_SECRET must be at least 16 characters long.",
      );
    }
    this.masterSecret = masterSecret;
  }

  private async deriveKey(
    salt: Uint8Array,
    userId: string,
    accountId: string,
  ): Promise<CryptoKey> {
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey(
      "raw",
      enc.encode(this.masterSecret),
      "HKDF",
      false,
      ["deriveKey"],
    );

    return crypto.subtle.deriveKey(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: salt as BufferSource,
        info: enc.encode(`terminal:broker:v1:${userId}:${accountId}`) as BufferSource,
      },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  }

  /**
   * Encrypts broker credentials using HKDF derived key and AES-256-GCM.
   */
  async encryptCredentials(
    creds: DecryptedCredentials,
    userId: string,
    accountId: string,
    broker: string,
  ): Promise<EncryptedPayload> {
    if (!userId || !accountId || !broker) {
      throw new Error("userId, accountId, and broker are required for AAD binding");
    }

    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await this.deriveKey(salt, userId, accountId);

    const enc = new TextEncoder();
    const plaintext = enc.encode(JSON.stringify(creds));
    const aad = enc.encode(`${userId}:${accountId}:${broker}`);

    const encryptedBuffer = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
      key,
      plaintext as BufferSource,
    );

    const encryptedArray = new Uint8Array(encryptedBuffer);
    // GCM appends the 16-byte tag at the end of the ciphertext buffer
    const ciphertext = encryptedArray.slice(0, encryptedArray.length - 16);
    const authTag = encryptedArray.slice(encryptedArray.length - 16);

    return {
      salt: toHex(salt),
      iv: toHex(iv),
      authTag: toHex(authTag),
      ciphertext: toHex(ciphertext),
    };
  }

  /**
   * Decrypts broker credentials verifying AAD and GCM auth tag.
   */
  async decryptCredentials(
    payload: EncryptedPayload,
    userId: string,
    accountId: string,
    broker: string,
  ): Promise<DecryptedCredentials> {
    if (!userId || !accountId || !broker) {
      throw new Error("userId, accountId, and broker are required for AAD binding");
    }

    const salt = fromHex(payload.salt);
    const iv = fromHex(payload.iv);
    const authTag = fromHex(payload.authTag);
    const ciphertext = fromHex(payload.ciphertext);

    // Recombine ciphertext and authTag for Web Crypto subtle.decrypt
    const combined = new Uint8Array(ciphertext.length + authTag.length);
    combined.set(ciphertext, 0);
    combined.set(authTag, ciphertext.length);

    const key = await this.deriveKey(salt, userId, accountId);
    const enc = new TextEncoder();
    const aad = enc.encode(`${userId}:${accountId}:${broker}`);

    const decryptedBuffer = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
      key,
      combined as BufferSource,
    );

    const dec = new TextDecoder();
    return JSON.parse(dec.decode(decryptedBuffer)) as DecryptedCredentials;
  }
}
