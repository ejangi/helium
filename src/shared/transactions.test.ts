import { describe, expect, it } from "vitest";
import {
  type Category,
  dateInputToRfc3339,
  formatCardPurchaseMethod,
  formatSignedMoney,
  groupCategoriesByParent,
  groupTransactionsByDay,
  matchesTransactionSearch,
  type Transaction,
} from "./transactions.ts";

function makeTransaction(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: "tx-1",
    status: "SETTLED",
    rawText: "WOOLWORTHS 1234 SYDNEY",
    description: "Woolworths",
    message: "Weekly groceries",
    isCategorizable: true,
    holdInfo: null,
    roundUp: null,
    cashback: null,
    amount: { currencyCode: "AUD", value: "-42.50", valueInBaseUnits: -4250 },
    foreignAmount: null,
    cardPurchaseMethod: { method: "CONTACTLESS", cardNumberSuffix: "1234" },
    settledAt: "2026-12-05T02:00:00Z",
    createdAt: "2026-12-05T01:30:00Z",
    transactionType: "Purchase",
    note: "Pantry restock",
    performingCustomer: "Alex",
    deepLinkUrl: null,
    accountId: "acc-1",
    transferAccountId: null,
    categoryId: "groceries",
    parentCategoryId: "home",
    tagIds: ["Household"],
    ...overrides,
  };
}

describe("transactions shared helpers", () => {
  it("formats signed money values for debits, credits, and zero", () => {
    expect(formatSignedMoney(-4250)).toBe("-$42.50");
    expect(formatSignedMoney(15000)).toBe("+$150.00");
    expect(formatSignedMoney(0)).toBe("$0.00");
  });

  it("formats card purchase methods including unknown enum values", () => {
    expect(formatCardPurchaseMethod("CONTACTLESS")).toBe("Contactless");
    expect(formatCardPurchaseMethod("CARD_ON_FILE")).toBe("Card on file");
    expect(formatCardPurchaseMethod("FUTURE_TAP_METHOD")).toBe("Future Tap Method");
  });

  it("matches multi-token search queries across description, rawText, message, note, tags, and categories", () => {
    const tx = makeTransaction();
    const categoryNames = new Map([
      ["groceries", "Groceries"],
      ["home", "Home"],
    ]);

    expect(matchesTransactionSearch(tx, "")).toBe(true);
    expect(matchesTransactionSearch(tx, "woolworths sydney")).toBe(true);
    expect(matchesTransactionSearch(tx, "pantry household")).toBe(true);
    expect(matchesTransactionSearch(tx, "groceries alex", categoryNames)).toBe(true);
    expect(matchesTransactionSearch(tx, "woolworths melbourne")).toBe(false);
  });

  it("groups transactions by day with Today, Yesterday, and calendar headings", () => {
    const now = new Date(2026, 11, 5, 15, 0, 0);
    const todayTx = makeTransaction({
      id: "tx-today",
      createdAt: new Date(2026, 11, 5, 10, 0, 0).toISOString(),
    });
    const yesterdayTx = makeTransaction({
      id: "tx-yesterday",
      createdAt: new Date(2026, 11, 4, 18, 0, 0).toISOString(),
    });
    const lastYearTx = makeTransaction({
      id: "tx-old",
      createdAt: new Date(2025, 4, 10, 9, 0, 0).toISOString(),
    });

    const groups = groupTransactionsByDay([todayTx, yesterdayTx, lastYearTx], now);
    expect(groups.map((g) => g.label)).toEqual([
      "Today",
      "Yesterday",
      expect.stringContaining("2025"),
    ]);
    expect(groups[0]?.transactions).toHaveLength(1);
  });

  it("groups categories by parent and sorts alphabetically", () => {
    const categories: Category[] = [
      { id: "home", name: "Home", parentId: null, childIds: ["groceries", "rent"] },
      { id: "good-life", name: "Good Life", parentId: null, childIds: ["cafes"] },
      { id: "rent", name: "Rent & Mortgage", parentId: "home", childIds: [] },
      { id: "groceries", name: "Groceries", parentId: "home", childIds: [] },
      { id: "cafes", name: "Restaurants & Cafes", parentId: "good-life", childIds: [] },
    ];

    const grouped = groupCategoriesByParent(categories);
    expect(grouped.map((g) => g.parent.id)).toEqual(["good-life", "home"]);
    expect(grouped[1]?.children.map((c) => c.id)).toEqual(["groceries", "rent"]);
  });

  it("converts YYYY-MM-DD date inputs to RFC-3339 start/end boundaries", () => {
    const start = dateInputToRfc3339("2026-12-05", "start");
    const end = dateInputToRfc3339("2026-12-05", "end");
    expect(start).toMatch(/^2026-12-05T00:00:00[+-]\d{2}:\d{2}$/);
    expect(end).toMatch(/^2026-12-05T23:59:59[+-]\d{2}:\d{2}$/);
    expect(dateInputToRfc3339("2026-02-31", "start")).toBeNull();
    expect(dateInputToRfc3339("not-a-date", "end")).toBeNull();
  });
});
