import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { isTestRuntime } from "../config.ts";

const ALGORITHM = "aes-256-gcm";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const VERSION_PREFIX = "v1";

export function generateEncryptionKey(): Buffer {
  return randomBytes(KEY_BYTES);
}

export function loadOrCreateEncryptionKey(
  keyPath: string,
  env: NodeJS.ProcessEnv = process.env,
): Buffer {
  // Never persist or read real volume keys during test runs.
  if (isTestRuntime(env)) {
    return generateEncryptionKey();
  }

  if (existsSync(keyPath)) {
    const raw = readFileSync(keyPath, "utf8").trim();
    const decoded = Buffer.from(raw, "hex");
    if (decoded.length === KEY_BYTES) {
      return decoded;
    }
  }

  const key = generateEncryptionKey();
  mkdirSync(dirname(keyPath), { recursive: true, mode: 0o700 });
  writeFileSync(keyPath, key.toString("hex"), { mode: 0o600 });
  return key;
}

export function encryptValue(plaintext: string, key: Buffer): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return [
    VERSION_PREFIX,
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}

export function decryptValue(encoded: string, key: Buffer): string | null {
  const parts = encoded.split(".");
  if (parts.length !== 4 || parts[0] !== VERSION_PREFIX) {
    return null;
  }

  const [, ivPart, tagPart, dataPart] = parts;
  if (!ivPart || !tagPart || !dataPart) {
    return null;
  }

  try {
    const iv = Buffer.from(ivPart, "base64url");
    const tag = Buffer.from(tagPart, "base64url");
    const data = Buffer.from(dataPart, "base64url");

    if (
      iv.length !== IV_BYTES ||
      tag.length !== 16 ||
      iv.toString("base64url") !== ivPart ||
      tag.toString("base64url") !== tagPart ||
      data.toString("base64url") !== dataPart
    ) {
      return null;
    }

    const decipher = createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}
