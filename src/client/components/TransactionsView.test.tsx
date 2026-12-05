import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Account } from "../../shared/accounts.ts";
import type {
  CategoriesResponse,
  TagsResponse,
  Transaction,
  TransactionsResponse,
} from "../../shared/transactions.ts";
import { TransactionsView } from "./TransactionsView.tsx";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const ACCOUNTS: Account[] = [
  {
    id: "up-1",
    displayName: "Spending",
    accountType: "TRANSACTIONAL",
    ownershipType: "INDIVIDUAL",
    balance: { currencyCode: "AUD", value: "1000.00", valueInBaseUnits: 100000 },
    createdAt: "2022-01-01T00:00:00+10:00",
  },
  {
    id: "saver-1",
    displayName: "Holiday Saver",
    accountType: "SAVER",
    ownershipType: "JOINT",
    balance: { currencyCode: "AUD", value: "2500.00", valueInBaseUnits: 250000 },
    createdAt: "2023-01-01T00:00:00+10:00",
  },
];

const CATEGORIES_RESPONSE: CategoriesResponse = {
  categories: [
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
  ],
};

const TAGS_RESPONSE: TagsResponse = {
  tags: [{ id: "Coffee" }, { id: "Travel" }],
};

const TX_COFFEE: Transaction = {
  id: "tx-1",
  status: "SETTLED",
  rawText: "CAFE TOKYO 456",
  description: "Cafe Tokyo",
  message: "Flat white",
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
    description: "Coffee perk",
    amount: { currencyCode: "AUD", value: "0.25", valueInBaseUnits: 25 },
  },
  amount: { currencyCode: "AUD", value: "-6.50", valueInBaseUnits: -650 },
  foreignAmount: { currencyCode: "JPY", value: "-650", valueInBaseUnits: -65000 },
  cardPurchaseMethod: { method: "CONTACTLESS", cardNumberSuffix: "4242" },
  settledAt: "2026-12-05T02:00:00Z",
  createdAt: "2026-12-05T01:45:00Z",
  transactionType: "Purchase",
  note: "Catchup with Sam",
  performingCustomer: "Alex",
  deepLinkUrl: null,
  accountId: "up-1",
  transferAccountId: null,
  categoryId: "restaurants-and-cafes",
  parentCategoryId: "good-life",
  tagIds: ["Coffee"],
};

const TX_TRANSFER: Transaction = {
  id: "tx-2",
  status: "HELD",
  rawText: null,
  description: "Transfer to Holiday Saver",
  message: null,
  isCategorizable: false,
  holdInfo: null,
  roundUp: null,
  cashback: null,
  amount: { currencyCode: "AUD", value: "250.00", valueInBaseUnits: 25000 },
  foreignAmount: null,
  cardPurchaseMethod: null,
  settledAt: null,
  createdAt: "2026-12-04T04:00:00Z",
  transactionType: "Transfer",
  note: null,
  performingCustomer: null,
  deepLinkUrl: null,
  accountId: "up-1",
  transferAccountId: "saver-1",
  categoryId: null,
  parentCategoryId: null,
  tagIds: [],
};

describe("TransactionsView", () => {
  let intersectionCallback: IntersectionObserverCallback | null = null;
  const originalIntersectionObserver = globalThis.IntersectionObserver;

  beforeEach(() => {
    intersectionCallback = null;
    globalThis.IntersectionObserver = class FakeIntersectionObserver {
      constructor(cb: IntersectionObserverCallback) {
        intersectionCallback = cb;
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
      takeRecords(): IntersectionObserverEntry[] {
        return [];
      }
      root = null;
      rootMargin = "";
      thresholds = [];
    } as unknown as typeof IntersectionObserver;
  });

  afterEach(() => {
    globalThis.IntersectionObserver = originalIntersectionObserver;
    vi.restoreAllMocks();
  });

  it("loads transactions, triggers endless scroll via IntersectionObserver, and opens detail view", async () => {
    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url === "/api/categories") {
        return jsonResponse(CATEGORIES_RESPONSE);
      }
      if (url === "/api/tags") {
        return jsonResponse(TAGS_RESPONSE);
      }
      if (url.includes("cursor=cursor-page-2")) {
        const page2: TransactionsResponse = {
          transactions: [TX_TRANSFER],
          nextCursor: null,
          hasMore: false,
          scannedPages: 1,
          fetchedAt: "2026-12-05T08:01:00.000Z",
        };
        return jsonResponse(page2);
      }
      const page1: TransactionsResponse = {
        transactions: [TX_COFFEE],
        nextCursor: "cursor-page-2",
        hasMore: true,
        scannedPages: 1,
        fetchedAt: "2026-12-05T08:00:00.000Z",
      };
      return jsonResponse(page1);
    });

    render(
      <TransactionsView
        accounts={ACCOUNTS}
        selectedAccountId={null}
        onSelectAccountId={vi.fn()}
        refreshSeq={0}
        onOpenSettings={vi.fn()}
      />,
    );

    expect(await screen.findByTestId("transaction-row-tx-1")).toBeInTheDocument();
    expect(screen.getByText("Cafe Tokyo")).toBeInTheDocument();
    expect(screen.getByText("#Coffee")).toBeInTheDocument();
    expect(screen.getByText("-$6.50")).toBeInTheDocument();

    // Trigger endless scroll via IntersectionObserver
    await waitFor(() => expect(intersectionCallback).not.toBeNull());
    act(() => {
      intersectionCallback?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });

    expect(await screen.findByTestId("transaction-row-tx-2")).toBeInTheDocument();
    expect(screen.getByText("+$250.00")).toBeInTheDocument();
    expect(screen.getByText("Pending")).toBeInTheDocument();
    expect(screen.getByText(/End of activity/i)).toBeInTheDocument();
    expect(requestedUrls.some((url) => url.includes("cursor=cursor-page-2"))).toBe(true);

    // Click row to view read-only details
    fireEvent.click(screen.getByTestId("transaction-row-tx-1"));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("CAFE TOKYO 456")).toBeInTheDocument();
    expect(within(dialog).getByText("Catchup with Sam")).toBeInTheDocument();
    expect(within(dialog).getByText("Flat white")).toBeInTheDocument();
    expect(within(dialog).getByText("Contactless · •••• 4242")).toBeInTheDocument();
    expect(within(dialog).getByText("Good Life › Restaurants & Cafes")).toBeInTheDocument();
    expect(within(dialog).getByText("Alex")).toBeInTheDocument();
    expect(within(dialog).getByText("Coffee perk")).toBeInTheDocument();
  });

  it("supports searching and applying filters with manual continuation on zero-match scan", async () => {
    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url === "/api/categories") {
        return jsonResponse(CATEGORIES_RESPONSE);
      }
      if (url === "/api/tags") {
        return jsonResponse(TAGS_RESPONSE);
      }
      if (url.includes("q=mystery")) {
        return jsonResponse({
          transactions: [],
          nextCursor: "cursor-older",
          hasMore: true,
          scannedPages: 6,
          fetchedAt: "2026-12-05T08:02:00.000Z",
        } satisfies TransactionsResponse);
      }
      return jsonResponse({
        transactions: [TX_COFFEE],
        nextCursor: null,
        hasMore: false,
        scannedPages: 1,
        fetchedAt: "2026-12-05T08:00:00.000Z",
      } satisfies TransactionsResponse);
    });

    render(
      <TransactionsView
        accounts={ACCOUNTS}
        selectedAccountId="up-1"
        onSelectAccountId={vi.fn()}
        refreshSeq={0}
        onOpenSettings={vi.fn()}
      />,
    );

    expect(await screen.findByTestId("scoped-account-banner")).toBeInTheDocument();
    expect(screen.getByTestId("transaction-row-tx-1")).toBeInTheDocument();

    // Open filters and pick status + tag
    fireEvent.click(screen.getByRole("button", { name: /Filters/i }));
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "SETTLED" } });
    fireEvent.change(screen.getByLabelText("Tag"), { target: { value: "Coffee" } });

    await waitFor(() =>
      expect(
        requestedUrls.some(
          (url) =>
            url.includes("accountId=up-1") &&
            url.includes("status=SETTLED") &&
            url.includes("tag=Coffee"),
        ),
      ).toBe(true),
    );

    // Submit a search returning 0 matches with hasMore: true -> prompts to search older transactions
    const searchInput = screen.getByLabelText("Search transactions");
    fireEvent.change(searchInput, { target: { value: "mystery" } });
    fireEvent.submit(searchInput.closest("form") as HTMLFormElement);

    expect(await screen.findByText("No matches in recent transactions")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Search older transactions" })).toBeInTheDocument();
  });

  it("exports visible transactions by default and fetches all matching pages when a date range is selected", async () => {
    const requestedUrls: string[] = [];
    const createdBlobs: Blob[] = [];
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockImplementation((obj) => {
      createdBlobs.push(obj as Blob);
      return "blob:mock-export";
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url === "/api/categories") {
        return jsonResponse(CATEGORIES_RESPONSE);
      }
      if (url === "/api/tags") {
        return jsonResponse(TAGS_RESPONSE);
      }
      if (url.includes("cursor=page-2-cursor")) {
        return jsonResponse({
          transactions: [TX_TRANSFER],
          nextCursor: null,
          hasMore: false,
          scannedPages: 1,
          fetchedAt: "2026-12-05T08:01:00.000Z",
        } satisfies TransactionsResponse);
      }
      return jsonResponse({
        transactions: [TX_COFFEE],
        nextCursor: "page-2-cursor",
        hasMore: true,
        scannedPages: 1,
        fetchedAt: "2026-12-05T08:00:00.000Z",
      } satisfies TransactionsResponse);
    });

    render(
      <TransactionsView
        accounts={ACCOUNTS}
        selectedAccountId="up-1"
        onSelectAccountId={vi.fn()}
        refreshSeq={0}
        onOpenSettings={vi.fn()}
      />,
    );

    expect(await screen.findByTestId("transaction-row-tx-1")).toBeInTheDocument();

    // 1. Without a date range filter, default scope is Visible results (no extra fetch)
    fireEvent.click(screen.getByRole("button", { name: "Export transactions" }));
    const dialog1 = await screen.findByRole("dialog");
    expect(within(dialog1).getByRole("radio", { name: /Visible results/i })).toBeChecked();

    fireEvent.click(within(dialog1).getByRole("button", { name: "Download CSV" }));
    await waitFor(() => expect(createObjectUrlSpy).toHaveBeenCalledTimes(1));
    expect(requestedUrls.some((url) => url.includes("cursor=page-2-cursor"))).toBe(false);

    const csvText = await createdBlobs[0]?.text();
    expect(csvText).toContain("Cafe Tokyo");
    expect(csvText).not.toContain("Transfer to Holiday Saver");

    // 2. Select a From date filter -> Export defaults to All matching transactions and pulls remaining pages
    fireEvent.click(screen.getByRole("button", { name: /Filters/i }));
    fireEvent.change(screen.getByLabelText(/From date/i), { target: { value: "2026-11-01" } });

    await waitFor(() =>
      expect(requestedUrls.some((url) => url.includes("since=2026-11-01"))).toBe(true),
    );
    expect(await screen.findByTestId("transaction-row-tx-1")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Export transactions" }));
    const dialog2 = await screen.findByRole("dialog");
    expect(
      within(dialog2).getByRole("radio", { name: /All matching transactions/i }),
    ).toBeChecked();

    fireEvent.click(within(dialog2).getByRole("radio", { name: /JSON/i }));
    fireEvent.click(within(dialog2).getByRole("button", { name: "Download JSON" }));

    await waitFor(() => expect(createObjectUrlSpy).toHaveBeenCalledTimes(2));
    expect(
      requestedUrls.some(
        (url) => url.includes("cursor=page-2-cursor") && url.includes("pageSize=100"),
      ),
    ).toBe(true);

    const jsonText = await createdBlobs[1]?.text();
    const exportedJson = JSON.parse(jsonText ?? "{}") as {
      count: number;
      transactions: Array<{ id: string }>;
    };
    expect(exportedJson.count).toBe(2);
    expect(exportedJson.transactions.map((t) => t.id)).toEqual(["tx-1", "tx-2"]);
  });
});
