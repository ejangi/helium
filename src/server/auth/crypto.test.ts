import { describe, expect, it } from "vitest";
import { decryptValue, encryptValue, generateEncryptionKey } from "./crypto.ts";

describe("AES-256-GCM cookie crypto", () => {
  it("encrypts with a fresh IV and decrypts back to the original value", () => {
    const key = generateEncryptionKey();
    const plaintext = JSON.stringify({ mode: "live", token: "fake-token-123", remember: true });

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
});
