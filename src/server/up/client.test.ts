import { describe, expect, it, vi } from "vitest";
import { loadConfig, redactUpTokens } from "../config.ts";
import { LiveApiBlockedError, UpApiError, UpClient } from "./client.ts";

describe("UpClient safety guards", () => {
  it("blocks requests to api.up.com.au in test runtime", async () => {
    const fetchSpy = vi.fn();
    const client = new UpClient({
      baseUrl: "https://api.up.com.au/api/v1",
      token: "test-token-not-real",
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });

    await expect(client.ping()).rejects.toThrow(LiveApiBlockedError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("blocks real Up personal access token format in test runtime", async () => {
    const fetchSpy = vi.fn();
    const client = new UpClient({
      baseUrl: "http://127.0.0.1:9999/api/v1",
      token: "up:yeah:example-secret-value",
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });

    await expect(client.ping()).rejects.toThrow(LiveApiBlockedError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("blocks raw global fetch calls to api.up.com.au", () => {
    expect(() => fetch("https://api.up.com.au/api/v1/util/ping")).toThrow(LiveApiBlockedError);
  });

  it("redacts Up tokens from API errors", async () => {
    const fakeFetch = vi.fn(
      async () =>
        new Response("Rejected token up:yeah:super-secret-123", {
          status: 401,
        }),
    );

    const client = new UpClient({
      baseUrl: "http://127.0.0.1:9999/api/v1",
      token: "test-token-not-real",
      fetchImpl: fakeFetch as unknown as typeof fetch,
    });

    await expect(client.ping()).rejects.toThrow(UpApiError);
    await expect(client.ping()).rejects.toThrow("[REDACTED_UP_TOKEN]");
    await expect(client.ping()).rejects.not.toThrow("super-secret-123");
  });

  it("sends bearer auth and parses JSON responses against a mock host", async () => {
    const fakeFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ meta: { id: "user-1", statusEmoji: "⚡" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const client = new UpClient({
      baseUrl: "http://127.0.0.1:9999/api/v1",
      token: "test-token-not-real",
      fetchImpl: fakeFetch as unknown as typeof fetch,
    });

    const result = await client.ping();
    expect(result.meta.id).toBe("user-1");

    const call = fakeFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(call[0]).toBe("http://127.0.0.1:9999/api/v1/util/ping");
    expect(new Headers(call[1].headers).get("Authorization")).toBe("Bearer test-token-not-real");
  });
});

describe("config safety guards", () => {
  it("forbids live mode in test runtime", () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "test",
        UP_API_MODE: "live",
        UP_API_TOKEN: "test-token-not-real",
      }),
    ).toThrow("UP_API_MODE=live is forbidden in test runtime");
  });

  it("forbids real Up tokens in test runtime", () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "test",
        UP_API_MODE: "mock",
        UP_API_TOKEN: "up:yeah:real-looking-token",
      }),
    ).toThrow("Real Up personal access tokens are forbidden in test runtime");
  });

  it("redacts Up tokens from arbitrary strings", () => {
    expect(redactUpTokens("Bearer up:val:abc123_XYZ failed")).toBe(
      "Bearer [REDACTED_UP_TOKEN] failed",
    );
  });
});
