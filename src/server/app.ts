import { randomUUID } from "node:crypto";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { type Context, Hono } from "hono";
import { z } from "zod";
import type { AccountsResponse } from "../shared/accounts.ts";
import { normalizeBasePath, withBasePath } from "../shared/basePath.ts";
import type { HealthResponse } from "../shared/health.ts";
import type {
  CategoriesResponse,
  TagsResponse,
  TransactionResponse,
  TransactionsResponse,
} from "../shared/transactions.ts";
import { loadOrCreateEncryptionKey } from "./auth/crypto.ts";
import {
  buildAuthStatus,
  clearSessionCookie,
  readAuthenticatedSession,
  readSessionToken,
  writeSessionCookie,
} from "./auth/session.ts";
import {
  defaultWebAuthnService,
  resolveWebAuthnContext,
  type WebAuthnService,
} from "./auth/webauthn.ts";
import { type AppConfig, redactUpTokens } from "./config.ts";
import { AuthStore, toPasskeySummary } from "./db/store.ts";
import { csrfGuard } from "./middleware/csrf.ts";
import { enforceHttps } from "./middleware/https.ts";
import { LiveApiBlockedError, UpApiError, UpClient } from "./up/client.ts";

const RECOVERY_WINDOW_MS = 1000 * 60 * 15;
const RECOVERY_MAX_ATTEMPTS = 5;

const registerVerifySchema = z.object({
  challengeId: z.string().min(1),
  response: z.record(z.string(), z.unknown()),
  passkeyName: z.string().trim().min(1).max(64).optional(),
  remember: z.boolean().default(true),
});

const loginVerifySchema = z.object({
  challengeId: z.string().min(1),
  response: z.record(z.string(), z.unknown()),
  remember: z.boolean().default(true),
});

const recoverSchema = z.object({
  code: z.string().trim().min(8, "Enter a valid recovery code").max(64),
});

const addPasskeyVerifySchema = z.object({
  challengeId: z.string().min(1),
  response: z.record(z.string(), z.unknown()),
  passkeyName: z.string().trim().min(1).max(64).optional(),
});

const saveTokenSchema = z.object({
  token: z.string().trim().min(1, "Personal access token is required"),
});

const transactionsQuerySchema = z.object({
  accountId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,128}$/, "Invalid accountId")
    .optional(),
  status: z.enum(["HELD", "SETTLED"]).optional(),
  category: z.string().trim().min(1).max(128).optional(),
  tag: z.string().trim().min(1).max(128).optional(),
  since: z.iso.datetime({ offset: true }).optional(),
  until: z.iso.datetime({ offset: true }).optional(),
  q: z.string().trim().max(120).optional(),
  cursor: z.string().min(1).max(1024).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});

function nonEmptyQueryParam(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function handleUpApiError(c: Context, error: unknown, fallbackMessage: string): Response {
  if (error instanceof LiveApiBlockedError) {
    return c.json({ error: error.message }, 403);
  }
  if (error instanceof UpApiError) {
    if (error.status === 401 || error.status === 403) {
      return c.json({ error: "Up rejected your token. Open Settings to reconnect." }, 401);
    }
    if (error.status === 400) {
      return c.json({ error: redactUpTokens(error.message) }, 400);
    }
    if (error.status === 404) {
      return c.json({ error: "Requested Up Bank resource was not found." }, 404);
    }
    return c.json({ error: redactUpTokens(error.message) }, 502);
  }
  return c.json({ error: fallbackMessage }, 502);
}

export interface CreateAppOptions {
  masterKey?: Buffer;
  store?: AuthStore;
  fetchImpl?: typeof fetch;
  webAuthn?: WebAuthnService;
}

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed/i.test(error.message);
}

class RecoveryAttemptLimiter {
  private readonly attempts = new Map<string, number[]>();

  isBlocked(key: string): boolean {
    const now = Date.now();
    const recent = (this.attempts.get(key) ?? []).filter((ts) => now - ts < RECOVERY_WINDOW_MS);
    if (recent.length === 0) {
      this.attempts.delete(key);
      return false;
    }
    this.attempts.set(key, recent);
    return recent.length >= RECOVERY_MAX_ATTEMPTS;
  }

  recordFailure(key: string): void {
    const now = Date.now();
    const recent = (this.attempts.get(key) ?? []).filter((ts) => now - ts < RECOVERY_WINDOW_MS);
    recent.push(now);
    this.attempts.set(key, recent);
  }

  clear(key: string): void {
    this.attempts.delete(key);
  }
}

export function createApp(config: AppConfig, options: CreateAppOptions = {}): Hono {
  const apiBasePath = withBasePath(normalizeBasePath(config.basePath), "/api");
  const masterKey = options.masterKey ?? loadOrCreateEncryptionKey(config.masterKeyPath);
  const store = options.store ?? new AuthStore(config.dbPath);
  const webAuthn = options.webAuthn ?? defaultWebAuthnService;
  const recoveryLimiter = new RecoveryAttemptLimiter();

  const api = new Hono();
  api.use("/*", enforceHttps(config));
  api.use("/*", csrfGuard);

  api.get("/health", (c) => {
    const auth = readAuthenticatedSession(c, store);
    const tokenConfigured = Boolean(auth?.session.upConfigured);
    const body: HealthResponse = {
      status: "ok",
      authenticated: Boolean(auth),
      upApiMode: tokenConfigured ? "live" : "unconfigured",
      tokenConfigured,
    };
    return c.json(body);
  });

  api.get("/auth/status", (c) => {
    const auth = readAuthenticatedSession(c, store);
    return c.json(buildAuthStatus(auth?.session ?? null, store));
  });

  api.post("/auth/register/options", async (c) => {
    const webAuthnCtx = resolveWebAuthnContext(c, config);
    if (!webAuthnCtx) {
      return c.json(
        { error: "Passkeys require HTTPS on an allowed domain (or localhost in development)." },
        400,
      );
    }

    const pendingUserId = randomUUID();
    const internalHandle = `Helium (${pendingUserId.slice(0, 6)})`;
    const regOptions = await webAuthn.createRegistrationOptions({
      rpName: config.rpName,
      rpId: webAuthnCtx.rpId,
      userId: pendingUserId,
      username: internalHandle,
    });

    const challengeId = store.createChallenge({
      challenge: regOptions.challenge,
      flow: "register",
      userId: pendingUserId,
      username: internalHandle,
      rpId: webAuthnCtx.rpId,
      origin: webAuthnCtx.origin,
    });

    return c.json({ challengeId, options: regOptions });
  });

  api.post("/auth/register/verify", async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    const parsed = registerVerifySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid registration payload" },
        400,
      );
    }

    const challenge = store.consumeChallenge(parsed.data.challengeId, "register");
    if (!challenge?.userId || !challenge.username) {
      return c.json({ error: "Registration session expired. Please try again." }, 400);
    }

    const webAuthnCtx = resolveWebAuthnContext(c, config);
    if (!webAuthnCtx || webAuthnCtx.rpId !== challenge.rpId) {
      return c.json({ error: "Origin or Relying Party mismatch." }, 400);
    }

    let verification: Awaited<ReturnType<WebAuthnService["verifyRegistration"]>>;
    try {
      verification = await webAuthn.verifyRegistration({
        response: parsed.data.response as unknown as RegistrationResponseJSON,
        expectedChallenge: challenge.challenge,
        expectedOrigin: config.expectedOrigins ?? challenge.origin,
        expectedRPID: challenge.rpId,
      });
    } catch {
      return c.json({ error: "Passkey verification failed." }, 400);
    }

    if (!verification.verified || !verification.registrationInfo) {
      return c.json({ error: "Passkey verification failed." }, 400);
    }

    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
    const passkeyName = parsed.data.passkeyName ?? "Primary Passkey";

    let created: ReturnType<AuthStore["createUserWithPasskeyAndRecoveryCodes"]>;
    try {
      created = store.createUserWithPasskeyAndRecoveryCodes({
        userId: challenge.userId,
        username: challenge.username,
        masterKey,
        passkey: {
          credentialId: credential.id,
          name: passkeyName,
          publicKey: new Uint8Array(credential.publicKey),
          counter: credential.counter,
          deviceType: credentialDeviceType,
          backedUp: credentialBackedUp,
          transports: credential.transports ?? [],
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return c.json({ error: "That username or passkey is already registered." }, 409);
      }
      throw error;
    }

    const session = store.createSession(created.user.id, { remember: parsed.data.remember });
    writeSessionCookie(c, session.token, session.remember, apiBasePath);
    const activeSession = store.getSession(session.token);

    return c.json({
      status: buildAuthStatus(activeSession, store),
      recoveryCodes: created.recoveryCodes,
    });
  });

  api.post("/auth/login/options", async (c) => {
    const webAuthnCtx = resolveWebAuthnContext(c, config);
    if (!webAuthnCtx) {
      return c.json(
        { error: "Passkeys require HTTPS on an allowed domain (or localhost in development)." },
        400,
      );
    }

    const authOptions = await webAuthn.createAuthenticationOptions({
      rpId: webAuthnCtx.rpId,
    });

    const challengeId = store.createChallenge({
      challenge: authOptions.challenge,
      flow: "authenticate",
      rpId: webAuthnCtx.rpId,
      origin: webAuthnCtx.origin,
    });

    return c.json({ challengeId, options: authOptions });
  });

  api.post("/auth/login/verify", async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    const parsed = loginVerifySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: "Invalid authentication payload" }, 400);
    }

    const challenge = store.consumeChallenge(parsed.data.challengeId, "authenticate");
    if (!challenge) {
      return c.json({ error: "Sign-in session expired. Please try again." }, 400);
    }

    const webAuthnCtx = resolveWebAuthnContext(c, config);
    if (!webAuthnCtx || webAuthnCtx.rpId !== challenge.rpId) {
      return c.json({ error: "Origin or Relying Party mismatch." }, 400);
    }

    const assertion = parsed.data.response as unknown as AuthenticationResponseJSON;
    if (typeof assertion.id !== "string" || assertion.id.length === 0) {
      return c.json({ error: "Invalid passkey assertion." }, 400);
    }

    const passkey = store.findPasskeyByCredentialId(assertion.id);
    if (!passkey) {
      return c.json({ error: "Passkey not recognized." }, 401);
    }

    let verification: Awaited<ReturnType<WebAuthnService["verifyAuthentication"]>>;
    try {
      verification = await webAuthn.verifyAuthentication({
        response: assertion,
        expectedChallenge: challenge.challenge,
        expectedOrigin: config.expectedOrigins ?? challenge.origin,
        expectedRPID: challenge.rpId,
        passkey,
      });
    } catch {
      return c.json({ error: "Passkey authentication failed." }, 401);
    }

    if (!verification.verified) {
      return c.json({ error: "Passkey authentication failed." }, 401);
    }

    const { newCounter, credentialDeviceType, credentialBackedUp } =
      verification.authenticationInfo;
    store.updatePasskeyUsage(
      passkey.credentialId,
      newCounter,
      credentialDeviceType,
      credentialBackedUp,
    );

    const session = store.createSession(passkey.userId, { remember: parsed.data.remember });
    writeSessionCookie(c, session.token, session.remember, apiBasePath);
    const activeSession = store.getSession(session.token);

    return c.json(buildAuthStatus(activeSession, store));
  });

  api.post("/auth/recover", async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    const parsed = recoverSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid recovery request" }, 400);
    }

    const rateKey =
      c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
      c.req.header("x-real-ip")?.trim() ||
      "local";
    if (recoveryLimiter.isBlocked(rateKey)) {
      return c.json(
        { error: "Too many recovery attempts. Please wait 15 minutes before trying again." },
        429,
      );
    }

    const user = store.consumeRecoveryCode(parsed.data.code, masterKey);
    if (!user) {
      recoveryLimiter.recordFailure(rateKey);
      return c.json({ error: "Invalid or already used recovery code." }, 401);
    }

    recoveryLimiter.clear(rateKey);
    const session = store.createSession(user.id, { remember: false, viaRecovery: true });
    writeSessionCookie(c, session.token, false, apiBasePath);
    const activeSession = store.getSession(session.token);

    return c.json(buildAuthStatus(activeSession, store));
  });

  api.post("/auth/logout", (c) => {
    const token = readSessionToken(c);
    if (token) {
      store.deleteSession(token);
    }
    clearSessionCookie(c, apiBasePath);
    return c.json(buildAuthStatus(null));
  });

  api.get("/auth/passkeys", (c) => {
    const auth = readAuthenticatedSession(c, store);
    if (!auth) {
      return c.json({ error: "Authentication required." }, 401);
    }

    const passkeys = store.listUserPasskeys(auth.session.userId).map(toPasskeySummary);
    return c.json({ passkeys });
  });

  api.post("/auth/passkeys/options", async (c) => {
    const auth = readAuthenticatedSession(c, store);
    if (!auth) {
      return c.json({ error: "Authentication required." }, 401);
    }

    const webAuthnCtx = resolveWebAuthnContext(c, config);
    if (!webAuthnCtx) {
      return c.json(
        { error: "Passkeys require HTTPS on an allowed domain (or localhost in development)." },
        400,
      );
    }

    const existing = store.listUserPasskeys(auth.session.userId);
    const regOptions = await webAuthn.createRegistrationOptions({
      rpName: config.rpName,
      rpId: webAuthnCtx.rpId,
      userId: auth.session.userId,
      username: auth.session.username,
      excludeCredentials: existing.map((pk) => ({
        id: pk.credentialId,
        transports: pk.transports,
      })),
    });

    const challengeId = store.createChallenge({
      challenge: regOptions.challenge,
      flow: "add_passkey",
      userId: auth.session.userId,
      username: auth.session.username,
      rpId: webAuthnCtx.rpId,
      origin: webAuthnCtx.origin,
    });

    return c.json({ challengeId, options: regOptions });
  });

  api.post("/auth/passkeys/verify", async (c) => {
    const auth = readAuthenticatedSession(c, store);
    if (!auth) {
      return c.json({ error: "Authentication required." }, 401);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    const parsed = addPasskeyVerifySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: "Invalid passkey payload" }, 400);
    }

    const challenge = store.consumeChallenge(parsed.data.challengeId, "add_passkey");
    if (!challenge || challenge.userId !== auth.session.userId) {
      return c.json({ error: "Passkey registration session expired. Please try again." }, 400);
    }

    const webAuthnCtx = resolveWebAuthnContext(c, config);
    if (!webAuthnCtx || webAuthnCtx.rpId !== challenge.rpId) {
      return c.json({ error: "Origin or Relying Party mismatch." }, 400);
    }

    let verification: Awaited<ReturnType<WebAuthnService["verifyRegistration"]>>;
    try {
      verification = await webAuthn.verifyRegistration({
        response: parsed.data.response as unknown as RegistrationResponseJSON,
        expectedChallenge: challenge.challenge,
        expectedOrigin: config.expectedOrigins ?? challenge.origin,
        expectedRPID: challenge.rpId,
      });
    } catch {
      return c.json({ error: "Passkey verification failed." }, 400);
    }

    if (!verification.verified || !verification.registrationInfo) {
      return c.json({ error: "Passkey verification failed." }, 400);
    }

    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
    const existingCount = store.listUserPasskeys(auth.session.userId).length;
    const passkeyName = parsed.data.passkeyName ?? `Passkey ${existingCount + 1}`;

    let added: ReturnType<AuthStore["addPasskey"]>;
    try {
      added = store.addPasskey(auth.session.userId, {
        credentialId: credential.id,
        name: passkeyName,
        publicKey: new Uint8Array(credential.publicKey),
        counter: credential.counter,
        deviceType: credentialDeviceType,
        backedUp: credentialBackedUp,
        transports: credential.transports ?? [],
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return c.json({ error: "This passkey is already registered." }, 409);
      }
      throw error;
    }

    if (auth.session.viaRecovery) {
      store.clearSessionRecoveryFlag(auth.token);
    }
    const updatedSession = store.getSession(auth.token);

    return c.json({
      passkey: toPasskeySummary(added),
      status: buildAuthStatus(updatedSession, store),
    });
  });

  api.delete("/auth/passkeys/:id", (c) => {
    const auth = readAuthenticatedSession(c, store);
    if (!auth) {
      return c.json({ error: "Authentication required." }, 401);
    }

    const credentialId = decodeURIComponent(c.req.param("id"));
    const outcome = store.deletePasskey(auth.session.userId, credentialId);
    if (outcome === "not_found") {
      return c.json({ error: "Passkey not found." }, 404);
    }
    if (outcome === "last_passkey") {
      return c.json(
        { error: "Add another passkey before removing your last remaining passkey." },
        400,
      );
    }

    return c.json({ deleted: true });
  });

  api.post("/auth/recovery-codes/regenerate", (c) => {
    const auth = readAuthenticatedSession(c, store);
    if (!auth) {
      return c.json({ error: "Authentication required." }, 401);
    }

    const recoveryCodes = store.regenerateRecoveryCodes(auth.session.userId, masterKey);
    return c.json({
      recoveryCodes,
      recoveryCodesRemaining: recoveryCodes.length,
    });
  });

  api.post("/auth/token", async (c) => {
    const auth = readAuthenticatedSession(c, store);
    if (!auth) {
      return c.json({ error: "Authentication required." }, 401);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    const parsed = saveTokenSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, 400);
    }

    const { token } = parsed.data;
    const upClient = new UpClient({
      baseUrl: config.upApiBaseUrl,
      token,
      fetchImpl: options.fetchImpl,
    });

    try {
      await upClient.ping();
    } catch (error) {
      if (error instanceof LiveApiBlockedError) {
        return c.json({ error: error.message }, 403);
      }
      if (error instanceof UpApiError) {
        if (error.status === 401 || error.status === 403) {
          return c.json(
            { error: "Up rejected this token. Check that it is active and copied in full." },
            401,
          );
        }
        return c.json({ error: redactUpTokens(error.message) }, 502);
      }
      return c.json({ error: "Unable to reach the Up Bank API to verify token." }, 502);
    }

    store.setUserUpToken(auth.session.userId, token, masterKey);
    const updatedSession = store.getSession(auth.token);
    return c.json(buildAuthStatus(updatedSession, store));
  });

  api.delete("/auth/token", (c) => {
    const auth = readAuthenticatedSession(c, store);
    if (!auth) {
      return c.json({ error: "Authentication required." }, 401);
    }

    store.clearUserUpToken(auth.session.userId);
    const updatedSession = store.getSession(auth.token);
    return c.json(buildAuthStatus(updatedSession, store));
  });

  function resolveUserUpClient(c: Context): { upClient: UpClient } | { response: Response } {
    const auth = readAuthenticatedSession(c, store);
    if (!auth) {
      return { response: c.json({ error: "Authentication required." }, 401) };
    }

    const token = store.getUserUpToken(auth.session.userId, masterKey);
    if (!token) {
      return { response: c.json({ error: "Up Bank Personal Access Token not configured." }, 409) };
    }

    return {
      upClient: new UpClient({
        baseUrl: config.upApiBaseUrl,
        token,
        fetchImpl: options.fetchImpl,
      }),
    };
  }

  api.get("/accounts", async (c) => {
    const resolved = resolveUserUpClient(c);
    if ("response" in resolved) {
      return resolved.response;
    }

    try {
      const accounts = await resolved.upClient.listAccounts();
      const body: AccountsResponse = {
        accounts,
        fetchedAt: new Date().toISOString(),
      };
      return c.json(body);
    } catch (error) {
      return handleUpApiError(c, error, "Unable to load accounts from the Up Bank API.");
    }
  });

  api.get("/transactions", async (c) => {
    const resolved = resolveUserUpClient(c);
    if ("response" in resolved) {
      return resolved.response;
    }

    const rawQuery = {
      accountId: nonEmptyQueryParam(c.req.query("accountId")),
      status: nonEmptyQueryParam(c.req.query("status")),
      category: nonEmptyQueryParam(c.req.query("category")),
      tag: nonEmptyQueryParam(c.req.query("tag")),
      since: nonEmptyQueryParam(c.req.query("since")),
      until: nonEmptyQueryParam(c.req.query("until")),
      q: nonEmptyQueryParam(c.req.query("q")),
      cursor: nonEmptyQueryParam(c.req.query("cursor")),
      pageSize: nonEmptyQueryParam(c.req.query("pageSize")),
    };

    const parsed = transactionsQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid transactions query parameters." },
        400,
      );
    }

    try {
      const page = await resolved.upClient.listTransactions({
        accountId: parsed.data.accountId,
        status: parsed.data.status,
        category: parsed.data.category,
        tag: parsed.data.tag,
        since: parsed.data.since,
        until: parsed.data.until,
        query: parsed.data.q,
        cursor: parsed.data.cursor,
        pageSize: parsed.data.pageSize,
      });
      const body: TransactionsResponse = {
        ...page,
        fetchedAt: new Date().toISOString(),
      };
      return c.json(body);
    } catch (error) {
      return handleUpApiError(c, error, "Unable to load transactions from the Up Bank API.");
    }
  });

  api.get("/transactions/:id", async (c) => {
    const resolved = resolveUserUpClient(c);
    if ("response" in resolved) {
      return resolved.response;
    }

    const transactionId = c.req.param("id");
    try {
      const transaction = await resolved.upClient.getTransaction(transactionId);
      const body: TransactionResponse = { transaction };
      return c.json(body);
    } catch (error) {
      return handleUpApiError(c, error, "Unable to load transaction from the Up Bank API.");
    }
  });

  api.get("/categories", async (c) => {
    const resolved = resolveUserUpClient(c);
    if ("response" in resolved) {
      return resolved.response;
    }

    try {
      const categories = await resolved.upClient.listCategories();
      const body: CategoriesResponse = { categories };
      return c.json(body);
    } catch (error) {
      return handleUpApiError(c, error, "Unable to load categories from the Up Bank API.");
    }
  });

  api.get("/tags", async (c) => {
    const resolved = resolveUserUpClient(c);
    if ("response" in resolved) {
      return resolved.response;
    }

    try {
      const tags = await resolved.upClient.listTags();
      const body: TagsResponse = { tags };
      return c.json(body);
    } catch (error) {
      return handleUpApiError(c, error, "Unable to load tags from the Up Bank API.");
    }
  });

  const app = new Hono();
  app.route(apiBasePath, api);
  return app;
}
