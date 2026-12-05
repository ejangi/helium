import { randomBytes } from "node:crypto";
import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/server";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app.ts";
import { generateEncryptionKey } from "./auth/crypto.ts";
import { SESSION_COOKIE_NAME } from "./auth/session.ts";
import type { WebAuthnService } from "./auth/webauthn.ts";
import { type AppConfig, loadConfig } from "./config.ts";
import { AuthStore } from "./db/store.ts";

function extractCookiePair(setCookieHeader: string | null): string {
  if (!setCookieHeader) {
    throw new Error("Missing Set-Cookie header");
  }
  return setCookieHeader.split(";")[0] ?? "";
}

function createFakeWebAuthn(): WebAuthnService {
  let seq = 0;

  return {
    async createRegistrationOptions({ rpName, rpId, userId, username }) {
      seq += 1;
      return {
        challenge: `reg-challenge-${seq}`,
        rp: { name: rpName, id: rpId },
        user: { id: userId, name: username, displayName: username },
        pubKeyCredParams: [{ alg: -7, type: "public-key" }],
      } as PublicKeyCredentialCreationOptionsJSON;
    },

    async verifyRegistration({ response, expectedChallenge, expectedOrigin, expectedRPID }) {
      const candidate = response as unknown as {
        id: string;
        challenge?: string;
        fail?: boolean;
      };
      if (candidate.fail || candidate.challenge !== expectedChallenge) {
        return { verified: false };
      }
      return {
        verified: true,
        registrationInfo: {
          fmt: "none",
          aaguid: "00000000-0000-0000-0000-000000000000",
          credential: {
            id: candidate.id,
            publicKey: new Uint8Array(randomBytes(32)),
            counter: 0,
            transports: ["internal"],
          },
          credentialType: "public-key",
          attestationObject: new Uint8Array(),
          userVerified: true,
          credentialDeviceType: "multiDevice",
          credentialBackedUp: true,
          origin: Array.isArray(expectedOrigin) ? (expectedOrigin[0] ?? "") : expectedOrigin,
          rpID: expectedRPID,
        },
      };
    },

    async createAuthenticationOptions({ rpId, allowCredentials }) {
      seq += 1;
      return {
        challenge: `auth-challenge-${seq}`,
        rpId,
        allowCredentials: allowCredentials?.map((c) => ({ id: c.id, type: "public-key" })),
        userVerification: "required",
      } as PublicKeyCredentialRequestOptionsJSON;
    },

    async verifyAuthentication({
      response,
      expectedChallenge,
      expectedOrigin,
      expectedRPID,
      passkey,
    }) {
      const candidate = response as unknown as {
        id: string;
        challenge?: string;
        fail?: boolean;
      };
      if (candidate.fail || candidate.challenge !== expectedChallenge) {
        return {
          verified: false,
          authenticationInfo: {
            credentialID: passkey.credentialId,
            newCounter: passkey.counter,
            userVerified: false,
            credentialDeviceType: "multiDevice",
            credentialBackedUp: true,
            origin: Array.isArray(expectedOrigin) ? (expectedOrigin[0] ?? "") : expectedOrigin,
            rpID: expectedRPID,
          },
        };
      }
      return {
        verified: true,
        authenticationInfo: {
          credentialID: passkey.credentialId,
          newCounter: passkey.counter + 1,
          userVerified: true,
          credentialDeviceType: "multiDevice",
          credentialBackedUp: true,
          origin: Array.isArray(expectedOrigin) ? (expectedOrigin[0] ?? "") : expectedOrigin,
          rpID: expectedRPID,
        },
      };
    },
  };
}

const baseConfig: AppConfig = {
  port: 3001,
  basePath: "",
  allowedHosts: [".ts.net"],
  upApiBaseUrl: "http://127.0.0.1:9999/api/v1",
  masterKeyPath: "/tmp/unused-in-test.key",
  dbPath: ":memory:",
  rpName: "Helium",
  allowInsecureLocalhost: true,
};

async function registerUser(
  app: ReturnType<typeof createApp>,
  credentialId: string,
  extraHeaders: Record<string, string> = {},
  basePath = "",
): Promise<{
  cookie: string;
  recoveryCodes: string[];
  setCookie: string | null;
}> {
  const originHeaders = {
    "Content-Type": "application/json",
    Origin: "http://localhost:5173",
    ...extraHeaders,
  };

  const optRes = await app.request(`http://localhost:5173${basePath}/api/auth/register/options`, {
    method: "POST",
    headers: originHeaders,
  });
  expect(optRes.status).toBe(200);
  const { challengeId, options } = (await optRes.json()) as {
    challengeId: string;
    options: { challenge: string };
  };

  const verifyRes = await app.request(`http://localhost:5173${basePath}/api/auth/register/verify`, {
    method: "POST",
    headers: originHeaders,
    body: JSON.stringify({
      challengeId,
      response: { id: credentialId, challenge: options.challenge },
      remember: true,
    }),
  });
  expect(verifyRes.status).toBe(200);
  const setCookie = verifyRes.headers.get("set-cookie");
  const body = (await verifyRes.json()) as {
    status: { authenticated: boolean };
    recoveryCodes: string[];
  };
  expect(body.status.authenticated).toBe(true);

  return {
    cookie: extractCookiePair(setCookie),
    setCookie,
    recoveryCodes: body.recoveryCodes,
  };
}

describe("passkey auth, recovery codes, HTTPS enforcement, and per-user PAT isolation", () => {
  it("reports unauthenticated status when no session cookie is present and removes demo mode", async () => {
    const app = createApp(baseConfig, {
      masterKey: generateEncryptionKey(),
      webAuthn: createFakeWebAuthn(),
    });

    const statusRes = await app.request("http://localhost:5173/api/auth/status");
    expect(statusRes.status).toBe(200);
    expect(await statusRes.json()).toEqual({
      authenticated: false,
      upConfigured: false,
      recoveryCodesRemaining: 0,
      needsPasskeySetup: false,
    });

    const healthRes = await app.request("http://localhost:5173/api/health");
    expect(await healthRes.json()).toEqual({
      status: "ok",
      authenticated: false,
      upApiMode: "unconfigured",
      tokenConfigured: false,
    });

    const mockRes = await app.request("http://localhost:5173/api/auth/mock", { method: "POST" });
    expect(mockRes.status).toBe(404);
  });

  it("enforces HTTPS for non-localhost hosts and sets HSTS on HTTPS requests", async () => {
    const app = createApp(baseConfig, {
      masterKey: generateEncryptionKey(),
      webAuthn: createFakeWebAuthn(),
    });

    const plainRemote = await app.request("http://helium.example.ts.net/api/health");
    expect(plainRemote.status).toBe(426);

    const httpsRemote = await app.request("http://127.0.0.1:3001/api/health", {
      headers: {
        Host: "helium.example.ts.net",
        "X-Forwarded-Proto": "https",
      },
    });
    expect(httpsRemote.status).toBe(200);
    expect(httpsRemote.headers.get("strict-transport-security")).toContain("max-age=");
    expect(httpsRemote.headers.get("cache-control")).toBe("no-store");

    const prodConfig = loadConfig({
      NODE_ENV: "production",
      HELIUM_TEST_MODE: "true",
      UP_API_BASE_URL: "http://127.0.0.1:9999/api/v1",
    });
    expect(prodConfig.allowInsecureLocalhost).toBe(false);
    const prodApp = createApp(prodConfig, {
      masterKey: generateEncryptionKey(),
      webAuthn: createFakeWebAuthn(),
    });
    const plainLocalhostInProd = await prodApp.request("http://localhost:5173/api/health");
    expect(plainLocalhostInProd.status).toBe(426);
  });

  it("registers a user with a passkey without requiring a username, rejects replayed challenges, and signs in", async () => {
    const app = createApp(baseConfig, {
      masterKey: generateEncryptionKey(),
      webAuthn: createFakeWebAuthn(),
    });

    const { cookie, setCookie, recoveryCodes } = await registerUser(app, "cred-alice-1");
    expect(recoveryCodes).toHaveLength(10);
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Strict");
    expect(setCookie).toContain("Path=/api");
    expect(setCookie).toContain("Max-Age=2592000");

    // Sign out clears session in DB so cookie no longer authenticates
    const logoutRes = await app.request("http://localhost:5173/api/auth/logout", {
      method: "POST",
      headers: { Cookie: cookie, Origin: "http://localhost:5173" },
    });
    expect(logoutRes.status).toBe(200);

    const afterLogout = await app.request("http://localhost:5173/api/auth/status", {
      headers: { Cookie: cookie },
    });
    expect((await afterLogout.json()).authenticated).toBe(false);

    // Passkey login
    const loginOptRes = await app.request("http://localhost:5173/api/auth/login/options", {
      method: "POST",
      headers: { Origin: "http://localhost:5173" },
    });
    const { challengeId, options } = (await loginOptRes.json()) as {
      challengeId: string;
      options: { challenge: string };
    };

    const loginVerifyRes = await app.request("http://localhost:5173/api/auth/login/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost:5173" },
      body: JSON.stringify({
        challengeId,
        response: { id: "cred-alice-1", challenge: options.challenge },
        remember: false,
      }),
    });
    expect(loginVerifyRes.status).toBe(200);
    const loginStatus = (await loginVerifyRes.json()) as { authenticated: boolean };
    expect(loginStatus.authenticated).toBe(true);

    // Replaying the same challenge fails
    const replayRes = await app.request("http://localhost:5173/api/auth/login/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost:5173" },
      body: JSON.stringify({
        challengeId,
        response: { id: "cred-alice-1", challenge: options.challenge },
      }),
    });
    expect(replayRes.status).toBe(400);
  });

  it("strictly isolates Up PATs and passkeys between users", async () => {
    const seenAuthHeaders: string[] = [];
    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const auth = new Headers(init?.headers).get("Authorization") ?? "";
      seenAuthHeaders.push(auth);

      if (url.endsWith("/util/ping")) {
        return new Response(JSON.stringify({ meta: { id: "ok", statusEmoji: "⚡" } }), {
          status: 200,
        });
      }

      const ownerName = auth.includes("alice") ? "Alice Spending" : "Bob Spending";
      return new Response(
        JSON.stringify({
          data: [
            {
              type: "accounts",
              id: ownerName,
              attributes: {
                displayName: ownerName,
                accountType: "TRANSACTIONAL",
                ownershipType: "INDIVIDUAL",
                balance: { currencyCode: "AUD", value: "100.00", valueInBaseUnits: 10000 },
                createdAt: "2024-01-01T00:00:00+10:00",
              },
            },
          ],
          links: { next: null },
        }),
        { status: 200 },
      );
    });

    const masterKey = generateEncryptionKey();
    const store = new AuthStore(":memory:");
    const app = createApp(baseConfig, {
      masterKey,
      store,
      fetchImpl: mockFetch as unknown as typeof fetch,
      webAuthn: createFakeWebAuthn(),
    });

    const alice = await registerUser(app, "cred-alice");
    const bob = await registerUser(app, "cred-bob");

    // Unauthenticated token save is rejected
    const unauthToken = await app.request("http://localhost:5173/api/auth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost:5173" },
      body: JSON.stringify({ token: "mock-unauth-token" }),
    });
    expect(unauthToken.status).toBe(401);

    // Alice saves her PAT; Bob still has no PAT
    const aliceSave = await app.request("http://localhost:5173/api/auth/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:5173",
        Cookie: alice.cookie,
      },
      body: JSON.stringify({ token: "mock-alice-secret-token" }),
    });
    expect(aliceSave.status).toBe(200);
    const aliceSaveRaw = await aliceSave.text();
    expect(aliceSaveRaw).not.toContain("mock-alice-secret-token");
    expect(aliceSave.headers.get("set-cookie")).toBeNull();

    const bobAccountsBefore = await app.request("http://localhost:5173/api/accounts", {
      headers: { Cookie: bob.cookie },
    });
    expect(bobAccountsBefore.status).toBe(409);

    // Bob saves his own PAT
    const bobSave = await app.request("http://localhost:5173/api/auth/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:5173",
        Cookie: bob.cookie,
      },
      body: JSON.stringify({ token: "mock-bob-secret-token" }),
    });
    expect(bobSave.status).toBe(200);

    // Each user receives only their own Up API data
    const aliceAccounts = await app.request("http://localhost:5173/api/accounts", {
      headers: { Cookie: alice.cookie },
    });
    expect(aliceAccounts.status).toBe(200);
    expect(
      ((await aliceAccounts.json()) as { accounts: Array<{ displayName: string }> }).accounts[0]
        ?.displayName,
    ).toBe("Alice Spending");

    const bobAccounts = await app.request("http://localhost:5173/api/accounts", {
      headers: { Cookie: bob.cookie },
    });
    expect(bobAccounts.status).toBe(200);
    expect(
      ((await bobAccounts.json()) as { accounts: Array<{ displayName: string }> }).accounts[0]
        ?.displayName,
    ).toBe("Bob Spending");

    // Bob cannot delete Alice's passkey
    const crossDelete = await app.request("http://localhost:5173/api/auth/passkeys/cred-alice", {
      method: "DELETE",
      headers: { Cookie: bob.cookie, Origin: "http://localhost:5173" },
    });
    expect(crossDelete.status).toBe(404);

    // Disconnecting Bob does not affect Alice
    const bobDisconnect = await app.request("http://localhost:5173/api/auth/token", {
      method: "DELETE",
      headers: { Cookie: bob.cookie, Origin: "http://localhost:5173" },
    });
    expect(bobDisconnect.status).toBe(200);

    const bobAfter = await app.request("http://localhost:5173/api/accounts", {
      headers: { Cookie: bob.cookie },
    });
    expect(bobAfter.status).toBe(409);

    const aliceAfter = await app.request("http://localhost:5173/api/accounts", {
      headers: { Cookie: alice.cookie },
    });
    expect(aliceAfter.status).toBe(200);
    expect(seenAuthHeaders).toContain("Bearer mock-alice-secret-token");
    expect(seenAuthHeaders).toContain("Bearer mock-bob-secret-token");
  });

  it("supports usernameless one-time recovery codes, session revocation, passkey replacement, and rate limiting", async () => {
    const app = createApp(baseConfig, {
      masterKey: generateEncryptionKey(),
      webAuthn: createFakeWebAuthn(),
    });

    const { cookie: originalCookie, recoveryCodes } = await registerUser(app, "cred-sam-old");
    const firstCode = recoveryCodes[0] ?? "";

    // Recover using only the one-time code
    const recoverRes = await app.request("http://localhost:5173/api/auth/recover", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost:5173" },
      body: JSON.stringify({ code: firstCode }),
    });
    expect(recoverRes.status).toBe(200);
    const recoverBody = (await recoverRes.json()) as {
      authenticated: boolean;
      recoveryCodesRemaining: number;
      needsPasskeySetup: boolean;
    };
    expect(recoverBody.authenticated).toBe(true);
    expect(recoverBody.recoveryCodesRemaining).toBe(9);
    expect(recoverBody.needsPasskeySetup).toBe(true);
    const recoveryCookie = extractCookiePair(recoverRes.headers.get("set-cookie"));

    // Old session from lost device is revoked
    const oldSessionRes = await app.request("http://localhost:5173/api/auth/status", {
      headers: { Cookie: originalCookie },
    });
    expect((await oldSessionRes.json()).authenticated).toBe(false);

    // Reusing the consumed recovery code fails
    const reuseRes = await app.request("http://localhost:5173/api/auth/recover", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost:5173" },
      body: JSON.stringify({ code: firstCode }),
    });
    expect(reuseRes.status).toBe(401);

    // Cannot delete last passkey
    const deleteLastRes = await app.request(
      "http://localhost:5173/api/auth/passkeys/cred-sam-old",
      {
        method: "DELETE",
        headers: { Cookie: recoveryCookie, Origin: "http://localhost:5173" },
      },
    );
    expect(deleteLastRes.status).toBe(400);

    // Add a replacement passkey (clears needsPasskeySetup)
    const addOptRes = await app.request("http://localhost:5173/api/auth/passkeys/options", {
      method: "POST",
      headers: { Cookie: recoveryCookie, Origin: "http://localhost:5173" },
    });
    const { challengeId, options } = (await addOptRes.json()) as {
      challengeId: string;
      options: { challenge: string };
    };
    const addVerifyRes = await app.request("http://localhost:5173/api/auth/passkeys/verify", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: recoveryCookie,
        Origin: "http://localhost:5173",
      },
      body: JSON.stringify({
        challengeId,
        response: { id: "cred-sam-new", challenge: options.challenge },
        passkeyName: "Replacement Phone",
      }),
    });
    expect(addVerifyRes.status).toBe(200);
    const addVerifyBody = (await addVerifyRes.json()) as {
      status: { needsPasskeySetup: boolean };
    };
    expect(addVerifyBody.status.needsPasskeySetup).toBe(false);

    // Now deleting the old lost passkey succeeds
    const deleteOldRes = await app.request("http://localhost:5173/api/auth/passkeys/cred-sam-old", {
      method: "DELETE",
      headers: { Cookie: recoveryCookie, Origin: "http://localhost:5173" },
    });
    expect(deleteOldRes.status).toBe(200);

    // Regenerate recovery codes invalidates old unused codes
    const regenRes = await app.request("http://localhost:5173/api/auth/recovery-codes/regenerate", {
      method: "POST",
      headers: { Cookie: recoveryCookie, Origin: "http://localhost:5173" },
    });
    expect(regenRes.status).toBe(200);
    const regenBody = (await regenRes.json()) as {
      recoveryCodes: string[];
      recoveryCodesRemaining: number;
    };
    expect(regenBody.recoveryCodes).toHaveLength(10);
    expect(regenBody.recoveryCodesRemaining).toBe(10);

    // Rate limit kicks in after 5 failed attempts
    for (let i = 0; i < 4; i += 1) {
      const bad = await app.request("http://localhost:5173/api/auth/recover", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:5173" },
        body: JSON.stringify({ code: "AAAA-BBBB-CCCC-DDDD" }),
      });
      expect(bad.status).toBe(401);
    }
    const throttled = await app.request("http://localhost:5173/api/auth/recover", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost:5173" },
      body: JSON.stringify({ code: regenBody.recoveryCodes[0] }),
    });
    expect(throttled.status).toBe(429);
  });

  it("blocks real Up token format in test runtime and enforces CSRF guard", async () => {
    const fetchSpy = vi.fn();
    const app = createApp(baseConfig, {
      masterKey: generateEncryptionKey(),
      fetchImpl: fetchSpy as unknown as typeof fetch,
      webAuthn: createFakeWebAuthn(),
    });

    const { cookie } = await registerUser(app, "cred-jordan");

    const realTokenRes = await app.request("http://localhost:5173/api/auth/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:5173",
        Cookie: cookie,
      },
      body: JSON.stringify({ token: "up:yeah:real-looking-token" }),
    });
    expect(realTokenRes.status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();

    const badOrigin = await app.request("http://localhost:5173/api/auth/logout", {
      method: "POST",
      headers: { Origin: "https://evil.example" },
    });
    expect(badOrigin.status).toBe(403);

    const crossSite = await app.request("http://localhost:5173/api/auth/logout", {
      method: "POST",
      headers: { "Sec-Fetch-Site": "cross-site" },
    });
    expect(crossSite.status).toBe(403);
  });

  it("mounts API routes and scopes Secure cookies under BASE_PATH behind HTTPS proxy", async () => {
    const config = loadConfig({
      NODE_ENV: "test",
      HELIUM_TEST_MODE: "true",
      BASE_PATH: "up/",
      UP_API_BASE_URL: "http://127.0.0.1:9999/api/v1",
    });
    expect(config.basePath).toBe("/up");

    const app = createApp(config, {
      masterKey: generateEncryptionKey(),
      webAuthn: createFakeWebAuthn(),
    });

    const unprefixed = await app.request("http://localhost:5173/api/health");
    expect(unprefixed.status).toBe(404);

    const httpsHeaders = {
      Host: "helium.example.ts.net",
      Origin: "https://helium.example.ts.net",
      "X-Forwarded-Proto": "https",
    };

    const { setCookie, cookie } = await registerUser(app, "cred-ts-1", httpsHeaders, "/up");

    expect(setCookie).toContain("Path=/up/api");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Strict");

    const statusRes = await app.request("http://127.0.0.1:5173/up/api/auth/status", {
      headers: {
        ...httpsHeaders,
        Cookie: cookie,
      },
    });
    expect(statusRes.status).toBe(200);
    expect((await statusRes.json()).authenticated).toBe(true);
  });
});
