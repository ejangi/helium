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

  it("auto-paginates GET /accounts and maps JSON:API resources", async () => {
    const fakeFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              {
                type: "accounts",
                id: "acc-1",
                attributes: {
                  displayName: "Spending",
                  accountType: "TRANSACTIONAL",
                  ownershipType: "INDIVIDUAL",
                  balance: { currencyCode: "AUD", value: "120.50", valueInBaseUnits: 12050 },
                  createdAt: "2023-01-01T00:00:00+10:00",
                },
              },
            ],
            links: {
              next: "http://127.0.0.1:9999/api/v1/accounts?page%5Bafter%5D=cursor-2",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              {
                type: "accounts",
                id: "acc-2",
                attributes: {
                  displayName: "Holiday",
                  accountType: "SAVER",
                  ownershipType: "JOINT",
                  balance: { currencyCode: "AUD", value: "500.00", valueInBaseUnits: 50000 },
                  createdAt: "2024-02-01T00:00:00+10:00",
                },
              },
            ],
            links: { next: null },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    const client = new UpClient({
      baseUrl: "http://127.0.0.1:9999/api/v1",
      token: "test-token-not-real",
      fetchImpl: fakeFetch as unknown as typeof fetch,
    });

    const accounts = await client.listAccounts();
    expect(accounts).toEqual([
      {
        id: "acc-1",
        displayName: "Spending",
        accountType: "TRANSACTIONAL",
        ownershipType: "INDIVIDUAL",
        balance: { currencyCode: "AUD", value: "120.50", valueInBaseUnits: 12050 },
        createdAt: "2023-01-01T00:00:00+10:00",
      },
      {
        id: "acc-2",
        displayName: "Holiday",
        accountType: "SAVER",
        ownershipType: "JOINT",
        balance: { currencyCode: "AUD", value: "500.00", valueInBaseUnits: 50000 },
        createdAt: "2024-02-01T00:00:00+10:00",
      },
    ]);
    expect(fakeFetch).toHaveBeenCalledTimes(2);
  });

  it("rejects cross-origin pagination URLs in listAccounts", async () => {
    const fakeFetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [],
          links: { next: "https://evil.example/api/v1/accounts?page=2" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const client = new UpClient({
      baseUrl: "http://127.0.0.1:9999/api/v1",
      token: "test-token-not-real",
      fetchImpl: fakeFetch as unknown as typeof fetch,
    });

    await expect(client.listAccounts()).rejects.toThrow("cross-origin pagination URL");
    expect(fakeFetch).toHaveBeenCalledTimes(1);
  });
});

describe("config safety guards", () => {
  it("forbids real Up tokens in test runtime env", () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "test",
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
