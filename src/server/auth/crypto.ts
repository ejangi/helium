import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { isTestRuntime } from "../config.ts";

const ALGORITHM = "aes-256-gcm";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const VERSION_PREFIX = "v1";
const USER_TOKEN_PREFIX = "u1";
const USER_TOKEN_PURPOSE = "helium:up-pat:v1";
const RECOVERY_PURPOSE = "helium:recovery:v1";
const RECOVERY_GLOBAL_PURPOSE = "helium:recovery:v2";
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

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

export function deriveUserKey(masterKey: Buffer, userId: string, purpose: string): Buffer {
  const derived = hkdfSync(
    "sha256",
    masterKey,
    Buffer.from(userId, "utf8"),
    Buffer.from(purpose, "utf8"),
    KEY_BYTES,
  );
  return Buffer.from(derived);
}

function encryptWithPrefix(plaintext: string, key: Buffer, prefix: string, aad?: Buffer): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  if (aad) {
    cipher.setAAD(aad);
  }
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return [
    prefix,
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}

function decryptWithPrefix(
  encoded: string,
  key: Buffer,
  expectedPrefix: string,
  aad?: Buffer,
): string | null {
  const parts = encoded.split(".");
  if (parts.length !== 4 || parts[0] !== expectedPrefix) {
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
    if (aad) {
      decipher.setAAD(aad);
    }
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}

export function encryptValue(plaintext: string, key: Buffer, aad?: Buffer): string {
  return encryptWithPrefix(plaintext, key, VERSION_PREFIX, aad);
}

export function decryptValue(encoded: string, key: Buffer, aad?: Buffer): string | null {
  return decryptWithPrefix(encoded, key, VERSION_PREFIX, aad);
}

/**
 * Encrypts an Up PAT cryptographically bound to a single userId via HKDF key derivation
 * and AES-256-GCM AAD, so another user's context can never decrypt it even on a query bug.
 */
export function encryptUserUpToken(token: string, userId: string, masterKey: Buffer): string {
  const userKey = deriveUserKey(masterKey, userId, USER_TOKEN_PURPOSE);
  const aad = Buffer.from(`${USER_TOKEN_PURPOSE}:${userId}`, "utf8");
  return encryptWithPrefix(token, userKey, USER_TOKEN_PREFIX, aad);
}

export function decryptUserUpToken(
  encoded: string,
  userId: string,
  masterKey: Buffer,
): string | null {
  const userKey = deriveUserKey(masterKey, userId, USER_TOKEN_PURPOSE);
  const aad = Buffer.from(`${USER_TOKEN_PURPOSE}:${userId}`, "utf8");
  return decryptWithPrefix(encoded, userKey, USER_TOKEN_PREFIX, aad);
}

export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function normalizeRecoveryCode(code: string): string {
  return code.replace(/[\s-]+/g, "").toUpperCase();
}

export function generateRecoveryCodes(count = 10): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    // 16 characters from a 32-character alphabet = 80 bits of entropy per code.
    const bytes = randomBytes(16);
    let chars = "";
    for (const byte of bytes) {
      chars += RECOVERY_ALPHABET[byte & 31];
    }
    codes.push(
      `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}-${chars.slice(12, 16)}`,
    );
  }
  return codes;
}

export function hashRecoveryCode(code: string, userId: string, masterKey: Buffer): string {
  const key = deriveUserKey(masterKey, userId, RECOVERY_PURPOSE);
  return createHmac("sha256", key).update(normalizeRecoveryCode(code), "utf8").digest("hex");
}

export function hashRecoveryCodeGlobal(code: string, masterKey: Buffer): string {
  const key = deriveUserKey(masterKey, "global", RECOVERY_GLOBAL_PURPOSE);
  return createHmac("sha256", key).update(normalizeRecoveryCode(code), "utf8").digest("hex");
}

export function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}
