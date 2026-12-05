import { describe, expect, it } from "vitest";
import {
  decryptUserUpToken,
  decryptValue,
  encryptUserUpToken,
  encryptValue,
  generateEncryptionKey,
  generateRecoveryCodes,
  hashRecoveryCode,
  timingSafeHexEqual,
} from "./crypto.ts";

describe("AES-256-GCM crypto & per-user isolation", () => {
  it("encrypts with a fresh IV and decrypts back to the original value", () => {
    const key = generateEncryptionKey();
    const plaintext = JSON.stringify({ secret: "fake-token-123" });

    const first = encryptValue(plaintext, key);
    const second = encryptValue(plaintext, key);

    expect(first).not.toBe(second);
    expect(first).not.toContain("fake-token-123");
    expect(decryptValue(first, key)).toBe(plaintext);
    expect(decryptValue(second, key)).toBe(plaintext);
  });

  it("returns null for tampered ciphertext, wrong key, or malformed input", () => {
    const key = generateEncryptionKey();
    const otherKey = generateEncryptionKey();
    const sealed = encryptValue("secret", key);
    const parts = sealed.split(".");
    const tampered = [parts[0], parts[1], parts[2], `${parts[3]}A`].join(".");

    expect(decryptValue(sealed, otherKey)).toBeNull();
    expect(decryptValue(tampered, key)).toBeNull();
    expect(decryptValue("not-valid", key)).toBeNull();
    expect(decryptValue("v2.a.b.c", key)).toBeNull();
  });

  it("cryptographically binds Up PAT ciphertext to a single userId", () => {
    const masterKey = generateEncryptionKey();
    const aliceToken = "mock-alice-secret-pat";

    const sealed = encryptUserUpToken(aliceToken, "user-alice", masterKey);
    expect(sealed).not.toContain(aliceToken);
    expect(decryptUserUpToken(sealed, "user-alice", masterKey)).toBe(aliceToken);
    expect(decryptUserUpToken(sealed, "user-bob", masterKey)).toBeNull();
    expect(decryptUserUpToken(sealed, "user-alice", generateEncryptionKey())).toBeNull();
  });

  it("generates unique formatted recovery codes and hashes them per user", () => {
    const masterKey = generateEncryptionKey();
    const codes = generateRecoveryCodes(10);

    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) {
      expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    }

    const firstCode = codes[0] ?? "";
    const hashA = hashRecoveryCode(firstCode, "user-a", masterKey);
    const hashANormalized = hashRecoveryCode(
      firstCode.toLowerCase().replaceAll("-", " "),
      "user-a",
      masterKey,
    );
    const hashB = hashRecoveryCode(firstCode, "user-b", masterKey);

    expect(timingSafeHexEqual(hashA, hashANormalized)).toBe(true);
    expect(timingSafeHexEqual(hashA, hashB)).toBe(false);
  });
});
