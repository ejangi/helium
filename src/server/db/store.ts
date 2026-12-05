import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { PasskeySummary } from "../../shared/auth.ts";
import {
  decryptUserUpToken,
  encryptUserUpToken,
  generateRecoveryCodes,
  generateSessionToken,
  hashRecoveryCode,
  hashRecoveryCodeGlobal,
  hashSessionToken,
  timingSafeHexEqual,
} from "../auth/crypto.ts";
import { isTestRuntime } from "../config.ts";

export const SESSION_DURATION_MS = 1000 * 60 * 60 * 24;
export const REMEMBER_SESSION_DURATION_MS = 1000 * 60 * 60 * 24 * 30;
const CHALLENGE_TTL_MS = 1000 * 60 * 5;

export type ChallengeFlow = "register" | "authenticate" | "add_passkey";

export interface UserRecord {
  id: string;
  username: string;
  upConfigured: boolean;
  createdAt: string;
}

export interface PasskeyRecord {
  credentialId: string;
  userId: string;
  name: string;
  publicKey: Uint8Array;
  counter: number;
  deviceType: string;
  backedUp: boolean;
  transports: string[];
  createdAt: string;
  lastUsedAt: string | null;
}

export interface NewPasskeyInput {
  credentialId: string;
  name: string;
  publicKey: Uint8Array;
  counter: number;
  deviceType: string;
  backedUp: boolean;
  transports: string[];
}

export interface SessionRecord {
  userId: string;
  username: string;
  upConfigured: boolean;
  remember: boolean;
  viaRecovery: boolean;
  expiresAt: number;
}

export interface ChallengeInput {
  challenge: string;
  flow: ChallengeFlow;
  userId?: string;
  username?: string;
  rpId: string;
  origin: string;
}

export interface ChallengeRecord {
  id: string;
  challenge: string;
  flow: ChallengeFlow;
  userId: string | null;
  username: string | null;
  rpId: string;
  origin: string;
  expiresAt: number;
}

export function toPasskeySummary(record: PasskeyRecord): PasskeySummary {
  return {
    id: record.credentialId,
    name: record.name,
    deviceType: record.deviceType,
    backedUp: record.backedUp,
    createdAt: record.createdAt,
    lastUsedAt: record.lastUsedAt,
  };
}

export class AuthStore {
  private readonly db: DatabaseSync;

  constructor(dbPath: string, env: NodeJS.ProcessEnv = process.env) {
    // Never touch /data or disk databases during tests.
    const effectivePath = isTestRuntime(env) || dbPath === ":memory:" ? ":memory:" : dbPath;
    if (effectivePath !== ":memory:") {
      mkdirSync(dirname(effectivePath), { recursive: true, mode: 0o700 });
    }

    this.db = new DatabaseSync(effectivePath);
    if (effectivePath !== ":memory:" && existsSync(effectivePath)) {
      chmodSync(effectivePath, 0o600);
    }

    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        up_token_ciphertext TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS passkeys (
        credential_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        public_key BLOB NOT NULL,
        counter INTEGER NOT NULL DEFAULT 0,
        device_type TEXT NOT NULL,
        backed_up INTEGER NOT NULL DEFAULT 0,
        transports TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        last_used_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_passkeys_user_id ON passkeys(user_id);

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        via_recovery INTEGER NOT NULL DEFAULT 0,
        remember INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

      CREATE TABLE IF NOT EXISTS recovery_codes (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        code_hash TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_recovery_codes_user_id ON recovery_codes(user_id);

      CREATE TABLE IF NOT EXISTS auth_challenges (
        id TEXT PRIMARY KEY,
        challenge TEXT NOT NULL,
        flow TEXT NOT NULL,
        user_id TEXT,
        username TEXT,
        rp_id TEXT NOT NULL,
        origin TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );
    `);
  }

  close(): void {
    this.db.close();
  }

  private withTransaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  findUserByUsername(username: string): UserRecord | null {
    const row = this.db
      .prepare(
        "SELECT id, username, up_token_ciphertext, created_at FROM users WHERE username = ? COLLATE NOCASE",
      )
      .get(username) as
      | { id: string; username: string; up_token_ciphertext: string | null; created_at: string }
      | undefined;

    if (!row) {
      return null;
    }

    return {
      id: row.id,
      username: row.username,
      upConfigured: row.up_token_ciphertext !== null,
      createdAt: row.created_at,
    };
  }

  findUserById(userId: string): UserRecord | null {
    const row = this.db
      .prepare("SELECT id, username, up_token_ciphertext, created_at FROM users WHERE id = ?")
      .get(userId) as
      | { id: string; username: string; up_token_ciphertext: string | null; created_at: string }
      | undefined;

    if (!row) {
      return null;
    }

    return {
      id: row.id,
      username: row.username,
      upConfigured: row.up_token_ciphertext !== null,
      createdAt: row.created_at,
    };
  }

  createUserWithPasskeyAndRecoveryCodes(params: {
    userId: string;
    username: string;
    passkey: NewPasskeyInput;
    masterKey: Buffer;
  }): { user: UserRecord; recoveryCodes: string[] } {
    const now = new Date().toISOString();
    const recoveryCodes = generateRecoveryCodes(10);

    const user = this.withTransaction(() => {
      this.db
        .prepare(
          "INSERT INTO users (id, username, up_token_ciphertext, created_at) VALUES (?, ?, NULL, ?)",
        )
        .run(params.userId, params.username, now);

      this.db
        .prepare(
          `INSERT INTO passkeys
            (credential_id, user_id, name, public_key, counter, device_type, backed_up, transports, created_at, last_used_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        )
        .run(
          params.passkey.credentialId,
          params.userId,
          params.passkey.name,
          params.passkey.publicKey,
          params.passkey.counter,
          params.passkey.deviceType,
          params.passkey.backedUp ? 1 : 0,
          JSON.stringify(params.passkey.transports),
          now,
        );

      const insertCode = this.db.prepare(
        "INSERT INTO recovery_codes (id, user_id, code_hash, used_at, created_at) VALUES (?, ?, ?, NULL, ?)",
      );
      for (const code of recoveryCodes) {
        insertCode.run(
          randomUUID(),
          params.userId,
          hashRecoveryCodeGlobal(code, params.masterKey),
          now,
        );
      }

      return {
        id: params.userId,
        username: params.username,
        upConfigured: false,
        createdAt: now,
      };
    });

    return { user, recoveryCodes };
  }

  listUserPasskeys(userId: string): PasskeyRecord[] {
    const rows = this.db
      .prepare(
        `SELECT credential_id, user_id, name, public_key, counter, device_type, backed_up, transports, created_at, last_used_at
         FROM passkeys
         WHERE user_id = ?
         ORDER BY created_at ASC`,
      )
      .all(userId) as Array<{
      credential_id: string;
      user_id: string;
      name: string;
      public_key: Uint8Array;
      counter: number;
      device_type: string;
      backed_up: number;
      transports: string;
      created_at: string;
      last_used_at: string | null;
    }>;

    return rows.map((row) => this.mapPasskeyRow(row));
  }

  findPasskeyByCredentialId(credentialId: string): PasskeyRecord | null {
    const row = this.db
      .prepare(
        `SELECT credential_id, user_id, name, public_key, counter, device_type, backed_up, transports, created_at, last_used_at
         FROM passkeys
         WHERE credential_id = ?`,
      )
      .get(credentialId) as
      | {
          credential_id: string;
          user_id: string;
          name: string;
          public_key: Uint8Array;
          counter: number;
          device_type: string;
          backed_up: number;
          transports: string;
          created_at: string;
          last_used_at: string | null;
        }
      | undefined;

    return row ? this.mapPasskeyRow(row) : null;
  }

  addPasskey(userId: string, passkey: NewPasskeyInput): PasskeyRecord {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO passkeys
          (credential_id, user_id, name, public_key, counter, device_type, backed_up, transports, created_at, last_used_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(
        passkey.credentialId,
        userId,
        passkey.name,
        passkey.publicKey,
        passkey.counter,
        passkey.deviceType,
        passkey.backedUp ? 1 : 0,
        JSON.stringify(passkey.transports),
        now,
      );

    return {
      credentialId: passkey.credentialId,
      userId,
      name: passkey.name,
      publicKey: new Uint8Array(passkey.publicKey),
      counter: passkey.counter,
      deviceType: passkey.deviceType,
      backedUp: passkey.backedUp,
      transports: [...passkey.transports],
      createdAt: now,
      lastUsedAt: null,
    };
  }

  updatePasskeyUsage(
    credentialId: string,
    newCounter: number,
    deviceType: string,
    backedUp: boolean,
  ): void {
    this.db
      .prepare(
        `UPDATE passkeys
         SET counter = ?, device_type = ?, backed_up = ?, last_used_at = ?
         WHERE credential_id = ?`,
      )
      .run(newCounter, deviceType, backedUp ? 1 : 0, new Date().toISOString(), credentialId);
  }

  deletePasskey(userId: string, credentialId: string): "deleted" | "not_found" | "last_passkey" {
    return this.withTransaction(() => {
      const owned = this.db
        .prepare("SELECT credential_id FROM passkeys WHERE user_id = ? AND credential_id = ?")
        .get(userId, credentialId);
      if (!owned) {
        return "not_found";
      }

      const countRow = this.db
        .prepare("SELECT COUNT(*) AS count FROM passkeys WHERE user_id = ?")
        .get(userId) as { count: number };
      if (countRow.count <= 1) {
        return "last_passkey";
      }

      this.db
        .prepare("DELETE FROM passkeys WHERE user_id = ? AND credential_id = ?")
        .run(userId, credentialId);
      return "deleted";
    });
  }

  createSession(
    userId: string,
    options: { remember: boolean; viaRecovery?: boolean },
  ): { token: string; expiresAt: number; remember: boolean } {
    const token = generateSessionToken();
    const tokenHash = hashSessionToken(token);
    const now = Date.now();
    const duration = options.remember ? REMEMBER_SESSION_DURATION_MS : SESSION_DURATION_MS;
    const expiresAt = now + duration;

    this.db
      .prepare(
        `INSERT INTO sessions (token_hash, user_id, via_recovery, remember, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        tokenHash,
        userId,
        options.viaRecovery ? 1 : 0,
        options.remember ? 1 : 0,
        new Date(now).toISOString(),
        expiresAt,
      );

    return { token, expiresAt, remember: options.remember };
  }

  getSession(token: string): SessionRecord | null {
    const tokenHash = hashSessionToken(token);
    const row = this.db
      .prepare(
        `SELECT s.user_id, s.via_recovery, s.remember, s.expires_at, u.username, u.up_token_ciphertext
         FROM sessions s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`,
      )
      .get(tokenHash) as
      | {
          user_id: string;
          via_recovery: number;
          remember: number;
          expires_at: number;
          username: string;
          up_token_ciphertext: string | null;
        }
      | undefined;

    if (!row) {
      return null;
    }

    if (row.expires_at <= Date.now()) {
      this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
      return null;
    }

    return {
      userId: row.user_id,
      username: row.username,
      upConfigured: row.up_token_ciphertext !== null,
      remember: row.remember === 1,
      viaRecovery: row.via_recovery === 1,
      expiresAt: row.expires_at,
    };
  }

  clearSessionRecoveryFlag(token: string): void {
    const tokenHash = hashSessionToken(token);
    this.db.prepare("UPDATE sessions SET via_recovery = 0 WHERE token_hash = ?").run(tokenHash);
  }

  deleteSession(token: string): void {
    const tokenHash = hashSessionToken(token);
    this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
  }

  deleteUserSessions(userId: string): void {
    this.db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
  }

  setUserUpToken(userId: string, token: string, masterKey: Buffer): void {
    const ciphertext = encryptUserUpToken(token, userId, masterKey);
    const result = this.db
      .prepare("UPDATE users SET up_token_ciphertext = ? WHERE id = ?")
      .run(ciphertext, userId);
    if (result.changes !== 1) {
      throw new Error("User not found while saving Up token");
    }
  }

  getUserUpToken(userId: string, masterKey: Buffer): string | null {
    const row = this.db.prepare("SELECT up_token_ciphertext FROM users WHERE id = ?").get(userId) as
      | { up_token_ciphertext: string | null }
      | undefined;

    if (!row?.up_token_ciphertext) {
      return null;
    }

    return decryptUserUpToken(row.up_token_ciphertext, userId, masterKey);
  }

  clearUserUpToken(userId: string): void {
    this.db.prepare("UPDATE users SET up_token_ciphertext = NULL WHERE id = ?").run(userId);
  }

  countRemainingRecoveryCodes(userId: string): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS count FROM recovery_codes WHERE user_id = ? AND used_at IS NULL")
      .get(userId) as { count: number };
    return row.count;
  }

  regenerateRecoveryCodes(userId: string, masterKey: Buffer): string[] {
    const now = new Date().toISOString();
    const codes = generateRecoveryCodes(10);

    this.withTransaction(() => {
      this.db.prepare("DELETE FROM recovery_codes WHERE user_id = ?").run(userId);
      const insert = this.db.prepare(
        "INSERT INTO recovery_codes (id, user_id, code_hash, used_at, created_at) VALUES (?, ?, ?, NULL, ?)",
      );
      for (const code of codes) {
        insert.run(randomUUID(), userId, hashRecoveryCodeGlobal(code, masterKey), now);
      }
    });

    return codes;
  }

  consumeRecoveryCode(code: string, masterKey: Buffer): UserRecord | null {
    return this.withTransaction(() => {
      const globalHash = hashRecoveryCodeGlobal(code, masterKey);
      let matched: { id: string; user_id: string } | null = null;

      const direct = this.db
        .prepare(
          "SELECT id, user_id, code_hash FROM recovery_codes WHERE code_hash = ? AND used_at IS NULL",
        )
        .get(globalHash) as { id: string; user_id: string; code_hash: string } | undefined;

      if (direct && timingSafeHexEqual(direct.code_hash, globalHash)) {
        matched = { id: direct.id, user_id: direct.user_id };
      } else {
        // Fallback for recovery codes created under legacy per-user hashing.
        const unused = this.db
          .prepare("SELECT id, user_id, code_hash FROM recovery_codes WHERE used_at IS NULL")
          .all() as Array<{ id: string; user_id: string; code_hash: string }>;
        for (const row of unused) {
          const legacyHash = hashRecoveryCode(code, row.user_id, masterKey);
          if (timingSafeHexEqual(row.code_hash, legacyHash)) {
            matched = { id: row.id, user_id: row.user_id };
          }
        }
      }

      if (!matched) {
        return null;
      }

      const update = this.db
        .prepare("UPDATE recovery_codes SET used_at = ? WHERE id = ? AND used_at IS NULL")
        .run(new Date().toISOString(), matched.id);
      if (update.changes !== 1) {
        return null;
      }

      // Revoke existing sessions on account recovery in case the lost device still holds one.
      this.db.prepare("DELETE FROM sessions WHERE user_id = ?").run(matched.user_id);
      return this.findUserById(matched.user_id);
    });
  }

  createChallenge(input: ChallengeInput): string {
    const now = Date.now();
    const id = randomUUID();
    this.db.prepare("DELETE FROM auth_challenges WHERE expires_at <= ?").run(now);
    this.db
      .prepare(
        `INSERT INTO auth_challenges (id, challenge, flow, user_id, username, rp_id, origin, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.challenge,
        input.flow,
        input.userId ?? null,
        input.username ?? null,
        input.rpId,
        input.origin,
        now + CHALLENGE_TTL_MS,
      );
    return id;
  }

  consumeChallenge(challengeId: string, expectedFlow: ChallengeFlow): ChallengeRecord | null {
    return this.withTransaction(() => {
      const row = this.db
        .prepare(
          `SELECT id, challenge, flow, user_id, username, rp_id, origin, expires_at
           FROM auth_challenges
           WHERE id = ?`,
        )
        .get(challengeId) as
        | {
            id: string;
            challenge: string;
            flow: ChallengeFlow;
            user_id: string | null;
            username: string | null;
            rp_id: string;
            origin: string;
            expires_at: number;
          }
        | undefined;

      if (!row) {
        return null;
      }

      // Always delete the challenge on first read to prevent replay.
      this.db.prepare("DELETE FROM auth_challenges WHERE id = ?").run(challengeId);

      if (row.flow !== expectedFlow || row.expires_at <= Date.now()) {
        return null;
      }

      return {
        id: row.id,
        challenge: row.challenge,
        flow: row.flow,
        userId: row.user_id,
        username: row.username,
        rpId: row.rp_id,
        origin: row.origin,
        expiresAt: row.expires_at,
      };
    });
  }

  private mapPasskeyRow(row: {
    credential_id: string;
    user_id: string;
    name: string;
    public_key: Uint8Array;
    counter: number;
    device_type: string;
    backed_up: number;
    transports: string;
    created_at: string;
    last_used_at: string | null;
  }): PasskeyRecord {
    let transports: string[] = [];
    try {
      const parsed = JSON.parse(row.transports);
      if (Array.isArray(parsed)) {
        transports = parsed.filter((item): item is string => typeof item === "string");
      }
    } catch {
      transports = [];
    }

    return {
      credentialId: row.credential_id,
      userId: row.user_id,
      name: row.name,
      publicKey: new Uint8Array(row.public_key),
      counter: row.counter,
      deviceType: row.device_type,
      backedUp: row.backed_up === 1,
      transports,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at,
    };
  }
}
