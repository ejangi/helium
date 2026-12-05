import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app.ts";
import { generateEncryptionKey } from "./auth/crypto.ts";
import { SESSION_COOKIE_NAME } from "./auth/session.ts";
import { loadConfig } from "./config.ts";

function extractCookiePair(setCookieHeader: string | null): string {
  if (!setCookieHeader) {
    throw new Error("Missing Set-Cookie header");
  }
  return setCookieHeader.split(";")[0] ?? "";
}

describe("auth & health endpoints", () => {
  const baseConfig = {
    port: 3001,
    basePath: "",
    upApiBaseUrl: "http://127.0.0.1:9999/api/v1",
    cookieKeyPath: "/tmp/unused-in-test.key",
  };

  it("reports unconfigured status when no session cookie is present", async () => {
    const app = createApp(baseConfig, { encryptionKey: generateEncryptionKey() });

    const statusRes = await app.request("/api/auth/status");
    expect(statusRes.status).toBe(200);
    expect(await statusRes.json()).toEqual({
      configured: false,
      mode: null,
      remember: false,
    });

    const healthRes = await app.request("/api/health");
    expect(await healthRes.json()).toEqual({
      status: "ok",
      upApiMode: "unconfigured",
      tokenConfigured: false,
    });
  });

  it("verifies token, stores AES-GCM encrypted HttpOnly cookie, and never leaks plaintext", async () => {
    const token = "mock-verified-secret-token";
    const pingFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ meta: { id: "user-1", statusEmoji: "⚡" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    const app = createApp(baseConfig, {
      encryptionKey: generateEncryptionKey(),
      fetchImpl: pingFetch as unknown as typeof fetch,
    });

    const res = await app.request("http://localhost:5173/api/auth/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:5173",
      },
      body: JSON.stringify({ token, remember: false }),
    });

    expect(res.status).toBe(200);
    const rawBody = await res.text();
    expect(rawBody).not.toContain(token);
    expect(JSON.parse(rawBody)).toEqual({
      configured: true,
      mode: "live",
      remember: false,
    });

    const setCookie = res.headers.get("set-cookie");
    expect(setCookie).toBeTruthy();
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=v1.`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Strict");
    expect(setCookie).toContain("Path=/api");
    expect(setCookie).not.toContain("Max-Age=");
    expect(setCookie).not.toContain(token);

    const cookieHeader = extractCookiePair(setCookie);
    const statusRes = await app.request("/api/auth/status", {
      headers: { Cookie: cookieHeader },
    });
    expect(await statusRes.json()).toEqual({
      configured: true,
      mode: "live",
      remember: false,
    });

    const healthRes = await app.request("/api/health", {
      headers: { Cookie: cookieHeader },
    });
    expect(await healthRes.json()).toEqual({
      status: "ok",
      upApiMode: "live",
      tokenConfigured: true,
    });
  });

  it("sets 30-day Max-Age when remember is true", async () => {
    const pingFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ meta: { id: "user-1", statusEmoji: "⚡" } }), {
          status: 200,
        }),
    );
    const app = createApp(baseConfig, {
      encryptionKey: generateEncryptionKey(),
      fetchImpl: pingFetch as unknown as typeof fetch,
    });

    const res = await app.request("/api/auth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: "mock-remembered-token", remember: true }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toContain("Max-Age=2592000");
  });

  it("rejects invalid Up tokens without setting a cookie", async () => {
    const failFetch = vi.fn(async () => new Response("Unauthorized", { status: 401 }));
    const app = createApp(baseConfig, {
      encryptionKey: generateEncryptionKey(),
      fetchImpl: failFetch as unknown as typeof fetch,
    });

    const res = await app.request("/api/auth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: "bad-token", remember: false }),
    });

    expect(res.status).toBe(401);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("blocks real Up token format in test runtime", async () => {
    const fetchSpy = vi.fn();
    const app = createApp(baseConfig, {
      encryptionKey: generateEncryptionKey(),
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });

    const res = await app.request("/api/auth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: "up:yeah:real-looking-token", remember: false }),
    });

    expect(res.status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("supports switching to demo mode and disconnecting", async () => {
    const app = createApp(baseConfig, { encryptionKey: generateEncryptionKey() });

    const mockRes = await app.request("/api/auth/mock", { method: "POST" });
    expect(mockRes.status).toBe(200);
    expect(await mockRes.json()).toEqual({
      configured: true,
      mode: "mock",
      remember: true,
    });

    const cookieHeader = extractCookiePair(mockRes.headers.get("set-cookie"));
    const statusRes = await app.request("/api/auth/status", {
      headers: { Cookie: cookieHeader },
    });
    expect(await statusRes.json()).toEqual({
      configured: true,
      mode: "mock",
      remember: true,
    });

    const delRes = await app.request("/api/auth/token", { method: "DELETE" });
    expect(delRes.status).toBe(200);
    expect(delRes.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it("blocks cross-origin and cross-site mutating requests via CSRF guard", async () => {
    const app = createApp(baseConfig, { encryptionKey: generateEncryptionKey() });

    const badOrigin = await app.request("http://localhost:5173/api/auth/mock", {
      method: "POST",
      headers: { Origin: "https://evil.example" },
    });
    expect(badOrigin.status).toBe(403);

    const crossSite = await app.request("http://localhost:5173/api/auth/mock", {
      method: "POST",
      headers: { "Sec-Fetch-Site": "cross-site" },
    });
    expect(crossSite.status).toBe(403);
  });

  it("treats tampered cookies as unconfigured", async () => {
    const app = createApp(baseConfig, { encryptionKey: generateEncryptionKey() });

    const res = await app.request("/api/auth/status", {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=v1.tampered.cookie.value` },
    });
    expect(await res.json()).toEqual({
      configured: false,
      mode: null,
      remember: false,
    });
  });

  it("mounts API routes and scopes session cookies under configured BASE_PATH", async () => {
    const config = loadConfig({
      NODE_ENV: "test",
      HELIUM_TEST_MODE: "true",
      BASE_PATH: "up/",
      UP_API_BASE_URL: "http://127.0.0.1:9999/api/v1",
    });
    expect(config.basePath).toBe("/up");

    const pingFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ meta: { id: "user-1", statusEmoji: "⚡" } }), {
          status: 200,
        }),
    );
    const app = createApp(config, {
      encryptionKey: generateEncryptionKey(),
      fetchImpl: pingFetch as unknown as typeof fetch,
    });

    const unprefixed = await app.request("/api/health");
    expect(unprefixed.status).toBe(404);

    const tokenRes = await app.request("http://127.0.0.1:5173/up/api/auth/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Host: "helium.example.ts.net",
        Origin: "https://helium.example.ts.net",
        "X-Forwarded-Proto": "https",
      },
      body: JSON.stringify({ token: "mock-tailscale-token", remember: false }),
    });
    expect(tokenRes.status).toBe(200);

    const setCookie = tokenRes.headers.get("set-cookie");
    expect(setCookie).toContain("Path=/up/api");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Strict");

    const cookieHeader = extractCookiePair(setCookie);
    const statusRes = await app.request("/up/api/auth/status", {
      headers: { Cookie: cookieHeader },
    });
    expect(statusRes.status).toBe(200);
    expect(await statusRes.json()).toEqual({
      configured: true,
      mode: "live",
      remember: false,
    });

    const delRes = await app.request("http://127.0.0.1:5173/up/api/auth/token", {
      method: "DELETE",
      headers: {
        Host: "127.0.0.1:5173",
        "X-Forwarded-Host": "helium.example.ts.net",
        "X-Forwarded-Proto": "https",
        Origin: "https://helium.example.ts.net",
      },
    });
    expect(delRes.status).toBe(200);
    const clearedCookie = delRes.headers.get("set-cookie");
    expect(clearedCookie).toContain("Path=/up/api");
    expect(clearedCookie).toContain("Max-Age=0");
    expect(clearedCookie).toContain("Secure");
  });
});

describe("accounts endpoint", () => {
  const baseConfig = {
    port: 3001,
    basePath: "",
    upApiBaseUrl: "http://127.0.0.1:9999/api/v1",
    cookieKeyPath: "/tmp/unused-in-test.key",
  };

  it("returns 401 when unconfigured", async () => {
    const app = createApp(baseConfig, { encryptionKey: generateEncryptionKey() });

    const res = await app.request("/api/accounts");
    expect(res.status).toBe(401);
  });

  it("returns demo accounts covering Up, 2Up, Home Loan, and Savers in mock mode", async () => {
    const app = createApp(baseConfig, { encryptionKey: generateEncryptionKey() });

    const mockRes = await app.request("/api/auth/mock", { method: "POST" });
    const cookieHeader = extractCookiePair(mockRes.headers.get("set-cookie"));

    const res = await app.request("/api/accounts", {
      headers: { Cookie: cookieHeader },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      accounts: Array<{ accountType: string; ownershipType: string }>;
      fetchedAt: string;
    };

    expect(body.fetchedAt).toBeTruthy();
    expect(
      body.accounts.some(
        (a) => a.accountType === "TRANSACTIONAL" && a.ownershipType === "INDIVIDUAL",
      ),
    ).toBe(true);
    expect(
      body.accounts.some((a) => a.accountType === "TRANSACTIONAL" && a.ownershipType === "JOINT"),
    ).toBe(true);
    expect(body.accounts.some((a) => a.accountType === "HOME_LOAN")).toBe(true);
    expect(body.accounts.some((a) => a.accountType === "SAVER")).toBe(true);
  });

  it("fetches and maps accounts from Up API in live mode", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ meta: { id: "user-1", statusEmoji: "⚡" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              {
                type: "accounts",
                id: "live-1",
                attributes: {
                  displayName: "Spending",
                  accountType: "TRANSACTIONAL",
                  ownershipType: "INDIVIDUAL",
                  balance: { currencyCode: "AUD", value: "950.25", valueInBaseUnits: 95025 },
                  createdAt: "2022-01-01T00:00:00+10:00",
                },
              },
            ],
            links: { next: null },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    const app = createApp(baseConfig, {
      encryptionKey: generateEncryptionKey(),
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    const authRes = await app.request("/api/auth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: "mock-live-token", remember: false }),
    });
    const cookieHeader = extractCookiePair(authRes.headers.get("set-cookie"));

    const res = await app.request("/api/accounts", {
      headers: { Cookie: cookieHeader },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { accounts: Array<{ id: string; displayName: string }> };
    expect(body.accounts).toHaveLength(1);
    expect(body.accounts[0]?.id).toBe("live-1");
    expect(body.accounts[0]?.displayName).toBe("Spending");
  });

  it("returns 401 when Up API rejects an expired live token", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ meta: { id: "user-1", statusEmoji: "⚡" } }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(new Response("Unauthorized", { status: 401 }));

    const app = createApp(baseConfig, {
      encryptionKey: generateEncryptionKey(),
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    const authRes = await app.request("/api/auth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: "mock-expired-token", remember: false }),
    });
    const cookieHeader = extractCookiePair(authRes.headers.get("set-cookie"));

    const res = await app.request("/api/accounts", {
      headers: { Cookie: cookieHeader },
    });
    expect(res.status).toBe(401);
  });
});
