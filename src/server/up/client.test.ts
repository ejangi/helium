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

  it("lists transactions with Up filters, cursor pagination, and full attribute mapping", async () => {
    const fakeFetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [
            {
              type: "transactions",
              id: "tx-1",
              attributes: {
                status: "SETTLED",
                rawText: "CAFE TOKYO 123",
                description: "Cafe Tokyo",
                message: "Morning coffee",
                isCategorizable: true,
                holdInfo: {
                  amount: { currencyCode: "AUD", value: "-6.50", valueInBaseUnits: -650 },
                  foreignAmount: { currencyCode: "JPY", value: "-650", valueInBaseUnits: -65000 },
                },
                roundUp: {
                  amount: { currencyCode: "AUD", value: "-0.50", valueInBaseUnits: -50 },
                  boostPortion: { currencyCode: "AUD", value: "-1.00", valueInBaseUnits: -100 },
                },
                cashback: {
                  description: "Perk",
                  amount: { currencyCode: "AUD", value: "0.25", valueInBaseUnits: 25 },
                },
                amount: { currencyCode: "AUD", value: "-6.50", valueInBaseUnits: -650 },
                foreignAmount: { currencyCode: "JPY", value: "-650", valueInBaseUnits: -65000 },
                cardPurchaseMethod: { method: "CONTACTLESS", cardNumberSuffix: "4242" },
                settledAt: "2026-12-05T02:00:00+10:00",
                createdAt: "2026-12-05T01:45:00+10:00",
                transactionType: "Purchase",
                note: { text: "With Sam" },
                performingCustomer: { displayName: "Alex" },
                deepLinkURL: "up://transaction/tx-1",
              },
              relationships: {
                account: { data: { type: "accounts", id: "acc-1" } },
                transferAccount: { data: null },
                category: { data: { type: "categories", id: "restaurants-and-cafes" } },
                parentCategory: { data: { type: "categories", id: "good-life" } },
                tags: { data: [{ type: "tags", id: "Coffee" }] },
              },
            },
          ],
          links: {
            next: "http://127.0.0.1:9999/api/v1/accounts/acc-1/transactions?page%5Bafter%5D=cursor-next&page%5Bsize%5D=20",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const client = new UpClient({
      baseUrl: "http://127.0.0.1:9999/api/v1",
      token: "test-token-not-real",
      fetchImpl: fakeFetch as unknown as typeof fetch,
    });

    const page = await client.listTransactions({
      accountId: "acc-1",
      status: "SETTLED",
      category: "restaurants-and-cafes",
      tag: "Coffee",
      since: "2026-12-01T00:00:00+10:00",
      until: "2026-12-05T23:59:59+10:00",
      cursor: "cursor-start",
      pageSize: 20,
    });

    const requestedUrl = new URL((fakeFetch.mock.calls[0] as unknown as [string])[0]);
    expect(requestedUrl.pathname).toBe("/api/v1/accounts/acc-1/transactions");
    expect(requestedUrl.searchParams.get("page[size]")).toBe("20");
    expect(requestedUrl.searchParams.get("page[after]")).toBe("cursor-start");
    expect(requestedUrl.searchParams.get("filter[status]")).toBe("SETTLED");
    expect(requestedUrl.searchParams.get("filter[category]")).toBe("restaurants-and-cafes");
    expect(requestedUrl.searchParams.get("filter[tag]")).toBe("Coffee");
    expect(requestedUrl.searchParams.get("filter[since]")).toBe("2026-12-01T00:00:00+10:00");
    expect(requestedUrl.searchParams.get("filter[until]")).toBe("2026-12-05T23:59:59+10:00");

    expect(page.nextCursor).toBe("cursor-next");
    expect(page.hasMore).toBe(true);
    expect(page.scannedPages).toBe(1);
    expect(page.transactions).toEqual([
      expect.objectContaining({
        id: "tx-1",
        description: "Cafe Tokyo",
        note: "With Sam",
        performingCustomer: "Alex",
        accountId: "acc-1",
        categoryId: "restaurants-and-cafes",
        parentCategoryId: "good-life",
        tagIds: ["Coffee"],
        cardPurchaseMethod: { method: "CONTACTLESS", cardNumberSuffix: "4242" },
      }),
    ]);
  });

  it("scans multiple upstream pages for text search without dropping matches and caps pages", async () => {
    const makeRawTx = (id: string, description: string) => ({
      type: "transactions",
      id,
      attributes: {
        status: "SETTLED",
        rawText: null,
        description,
        message: null,
        isCategorizable: true,
        amount: { currencyCode: "AUD", value: "-10.00", valueInBaseUnits: -1000 },
        createdAt: "2026-12-05T01:00:00+10:00",
        settledAt: "2026-12-05T01:05:00+10:00",
      },
      relationships: {
        account: { data: { type: "accounts", id: "acc-1" } },
      },
    });

    const fakeFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [makeRawTx("tx-1", "Woolworths"), makeRawTx("tx-2", "Cafe Nero")],
            links: {
              next: "http://127.0.0.1:9999/api/v1/transactions?page%5Bafter%5D=p2",
            },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [makeRawTx("tx-3", "Cafe Luna"), makeRawTx("tx-4", "Cafe Sol")],
            links: {
              next: "http://127.0.0.1:9999/api/v1/transactions?page%5Bafter%5D=p3",
            },
          }),
          { status: 200 },
        ),
      );

    const client = new UpClient({
      baseUrl: "http://127.0.0.1:9999/api/v1",
      token: "test-token-not-real",
      fetchImpl: fakeFetch as unknown as typeof fetch,
    });

    const page = await client.listTransactions({
      query: "cafe",
      pageSize: 2,
      maxSearchPages: 4,
    });

    // Collected 1 match on page 1, scanned page 2 and returned BOTH matches on page 2
    // so nextCursor aligns cleanly with p3 and no match is dropped.
    expect(page.transactions.map((tx) => tx.id)).toEqual(["tx-2", "tx-3", "tx-4"]);
    expect(page.scannedPages).toBe(2);
    expect(page.nextCursor).toBe("p3");
    expect(page.hasMore).toBe(true);
    expect(fakeFetch).toHaveBeenCalledTimes(2);
  });

  it("rejects cross-origin pagination URLs and invalid resource IDs in transactions", async () => {
    const fakeFetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [],
          links: { next: "https://evil.example/api/v1/transactions?page%5Bafter%5D=abc" },
        }),
        { status: 200 },
      ),
    );

    const client = new UpClient({
      baseUrl: "http://127.0.0.1:9999/api/v1",
      token: "test-token-not-real",
      fetchImpl: fakeFetch as unknown as typeof fetch,
    });

    await expect(client.listTransactions()).rejects.toThrow("cross-origin pagination URL");
    await expect(client.listTransactions({ accountId: "../etc/passwd" })).rejects.toThrow(
      "Invalid account identifier",
    );
    await expect(client.getTransaction("../../secret")).rejects.toThrow(
      "Invalid transaction identifier",
    );
  });

  it("lists categories and tags", async () => {
    const fakeFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              {
                type: "categories",
                id: "good-life",
                attributes: { name: "Good Life" },
                relationships: {
                  parent: { data: null },
                  children: { data: [{ type: "categories", id: "restaurants-and-cafes" }] },
                },
              },
              {
                type: "categories",
                id: "restaurants-and-cafes",
                attributes: { name: "Restaurants & Cafes" },
                relationships: {
                  parent: { data: { type: "categories", id: "good-life" } },
                  children: { data: [] },
                },
              },
            ],
            links: { next: null },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              { type: "tags", id: "Holiday" },
              { type: "tags", id: "Coffee" },
            ],
            links: { next: null },
          }),
          { status: 200 },
        ),
      );

    const client = new UpClient({
      baseUrl: "http://127.0.0.1:9999/api/v1",
      token: "test-token-not-real",
      fetchImpl: fakeFetch as unknown as typeof fetch,
    });

    const categories = await client.listCategories();
    const tags = await client.listTags();

    expect(categories).toEqual([
      {
        id: "good-life",
        name: "Good Life",
        parentId: null,
        childIds: ["restaurants-and-cafes"],
      },
      {
        id: "restaurants-and-cafes",
        name: "Restaurants & Cafes",
        parentId: "good-life",
        childIds: [],
      },
    ]);
    expect(tags).toEqual([{ id: "Holiday" }, { id: "Coffee" }]);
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
