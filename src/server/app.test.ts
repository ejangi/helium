import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app.ts";
import { generateEncryptionKey } from "./auth/crypto.ts";
import { SESSION_COOKIE_NAME } from "./auth/session.ts";

function extractCookiePair(setCookieHeader: string | null): string {
  if (!setCookieHeader) {
    throw new Error("Missing Set-Cookie header");
  }
  return setCookieHeader.split(";")[0] ?? "";
}

describe("auth & health endpoints", () => {
  const baseConfig = {
    port: 3001,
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
});
