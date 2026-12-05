import { describe, expect, it } from "vitest";
import type { Account } from "./accounts.ts";
import {
  buildExportFilename,
  formatTransactionsExport,
  serializeTransactionsCsv,
  serializeTransactionsJson,
  serializeTransactionsOfx,
  serializeTransactionsParquet,
  serializeTransactionsQif,
  serializeTransactionsXlsx,
} from "./exportTransactions.ts";
import type { Category, Transaction } from "./transactions.ts";

const SPENDING_ACCOUNT: Account = {
  id: "acc-1",
  displayName: "Spending",
  accountType: "TRANSACTIONAL",
  ownershipType: "INDIVIDUAL",
  balance: { currencyCode: "AUD", value: "1000.00", valueInBaseUnits: 100000 },
  createdAt: "2022-01-01T00:00:00+10:00",
};

const SAVER_ACCOUNT: Account = {
  id: "acc-2",
  displayName: "Japan Trip",
  accountType: "SAVER",
  ownershipType: "JOINT",
  balance: { currencyCode: "AUD", value: "2500.00", valueInBaseUnits: 250000 },
  createdAt: "2023-01-01T00:00:00+10:00",
};

const ACCOUNT_MAP = new Map<string, Account>([
  [SPENDING_ACCOUNT.id, SPENDING_ACCOUNT],
  [SAVER_ACCOUNT.id, SAVER_ACCOUNT],
]);

const CATEGORY_MAP = new Map<string, Category>([
  [
    "good-life",
    { id: "good-life", name: "Good Life", parentId: null, childIds: ["restaurants-and-cafes"] },
  ],
  [
    "restaurants-and-cafes",
    {
      id: "restaurants-and-cafes",
      name: "Restaurants & Cafes",
      parentId: "good-life",
      childIds: [],
    },
  ],
]);

const SAMPLE_TX: Transaction = {
  id: "tx-1",
  status: "SETTLED",
  rawText: '=CMD("evil"), "CAFE"',
  description: "Cafe & Roastery",
  message: "Morning flat white",
  isCategorizable: true,
  holdInfo: null,
  roundUp: {
    amount: { currencyCode: "AUD", value: "-0.50", valueInBaseUnits: -50 },
    boostPortion: null,
  },
  cashback: {
    description: "Perk",
    amount: { currencyCode: "AUD", value: "0.25", valueInBaseUnits: 25 },
  },
  amount: { currencyCode: "AUD", value: "-6.50", valueInBaseUnits: -650 },
  foreignAmount: { currencyCode: "JPY", value: "-650", valueInBaseUnits: -65000 },
  cardPurchaseMethod: { method: "CONTACTLESS", cardNumberSuffix: "4242" },
  settledAt: "2026-12-05T02:00:00Z",
  createdAt: "2026-12-05T01:45:00Z",
  transactionType: "Purchase",
  note: "With Sam",
  performingCustomer: "Alex",
  deepLinkUrl: null,
  accountId: "acc-1",
  transferAccountId: null,
  categoryId: "restaurants-and-cafes",
  parentCategoryId: "good-life",
  tagIds: ["Coffee", "Travel"],
};

const TRANSFER_TX: Transaction = {
  id: "tx-2",
  status: "HELD",
  rawText: null,
  description: "Transfer to Japan Trip",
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
  accountId: "acc-1",
  transferAccountId: "acc-2",
  categoryId: null,
  parentCategoryId: null,
  tagIds: [],
};

describe("exportTransactions", () => {
  it("serializes CSV with RFC 4180 escaping, formula protection, and clean numeric amounts", () => {
    const csv = serializeTransactionsCsv({
      transactions: [SAMPLE_TX],
      accountById: ACCOUNT_MAP,
      categoryById: CATEGORY_MAP,
    });

    const lines = csv.trimEnd().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("id,createdAt,settledAt,status,description,rawText,amount");
    // Formula-leading rawText is neutralized with leading quote and CSV-quoted
    expect(lines[1]).toContain(`"'=CMD(""evil""), ""CAFE"""`);
    // Numeric amounts remain unprefixed numbers
    expect(lines[1]).toContain(",-6.50,AUD,-650,JPY,");
    expect(lines[1]).toContain(",Spending,,Restaurants & Cafes,Good Life,Coffee; Travel,");
  });

  it("serializes JSON with metadata, filters, and resolved names", () => {
    const json = serializeTransactionsJson({
      transactions: [SAMPLE_TX],
      accountById: ACCOUNT_MAP,
      categoryById: CATEGORY_MAP,
      exportedAt: "2026-12-05T09:00:00.000Z",
      truncated: false,
      filters: {
        accountName: "Spending",
        status: "SETTLED",
        categoryName: null,
        tag: null,
        sinceDate: "2026-12-01",
        untilDate: "2026-12-05",
        query: null,
      },
    });

    const parsed = JSON.parse(json) as {
      exportedAt: string;
      count: number;
      truncated: boolean;
      filters: { sinceDate: string };
      transactions: Array<{ accountName: string; categoryName: string }>;
    };
    expect(parsed.exportedAt).toBe("2026-12-05T09:00:00.000Z");
    expect(parsed.count).toBe(1);
    expect(parsed.truncated).toBe(false);
    expect(parsed.filters.sinceDate).toBe("2026-12-01");
    expect(parsed.transactions[0]?.accountName).toBe("Spending");
    expect(parsed.transactions[0]?.categoryName).toBe("Restaurants & Cafes");
  });

  it("serializes valid OFX 2.2 XML with FITIDs, XML escaping, and account ledger balance", () => {
    const ofx = serializeTransactionsOfx({
      transactions: [SAMPLE_TX, TRANSFER_TX],
      accountById: ACCOUNT_MAP,
      categoryById: CATEGORY_MAP,
      selectedAccount: SPENDING_ACCOUNT,
      exportedAt: "2026-12-05T09:00:00.000Z",
    });

    expect(ofx).toContain('<?OFX OFXHEADER="200" VERSION="220"');
    expect(ofx).toContain("<BANKID>UPBANK</BANKID>");
    expect(ofx).toContain("<ACCTID>acc-1</ACCTID>");
    expect(ofx).toContain("<ACCTTYPE>CHECKING</ACCTTYPE>");
    expect(ofx).toContain("<TRNTYPE>DEBIT</TRNTYPE>");
    expect(ofx).toContain("<TRNTYPE>XFER</TRNTYPE>");
    expect(ofx).toContain("<FITID>tx-1</FITID>");
    expect(ofx).toContain("<NAME>Cafe &amp; Roastery</NAME>");
    expect(ofx).toContain("<BALAMT>1000.00</BALAMT>");
  });

  it("serializes QIF with hierarchy categories and cleared status", () => {
    const qif = serializeTransactionsQif({
      transactions: [SAMPLE_TX, TRANSFER_TX],
      accountById: ACCOUNT_MAP,
      categoryById: CATEGORY_MAP,
    });

    expect(qif.startsWith("!Type:Bank\n")).toBe(true);
    expect(qif).toContain("T-6.50\n");
    expect(qif).toContain("PCafe & Roastery\n");
    expect(qif).toContain("MWith Sam — Morning flat white\n");
    expect(qif).toContain("LGood Life:Restaurants & Cafes\n");
    expect(qif).toContain("C*\n^\n");
    // Held transfer should not be marked cleared
    expect(qif).toContain("PTransfer to Japan Trip\n^\n");
  });

  it("serializes valid Parquet files with PAR1 header/footer and typed schema metadata", async () => {
    const buffer = await serializeTransactionsParquet({
      transactions: [SAMPLE_TX, TRANSFER_TX],
      accountById: ACCOUNT_MAP,
      categoryById: CATEGORY_MAP,
    });

    const bytes = new Uint8Array(buffer);
    const decoder = new TextDecoder("latin1");
    expect(decoder.decode(bytes.subarray(0, 4))).toBe("PAR1");
    expect(decoder.decode(bytes.subarray(bytes.length - 4))).toBe("PAR1");

    // Footer Thrift metadata is uncompressed and contains schema column names + writer tag
    const raw = decoder.decode(bytes);
    expect(raw).toContain("Helium");
    expect(raw).toContain("amount_base_units");
    expect(raw).toContain("created_at");
    expect(raw).toContain("parent_category");

    // Also produces a valid 0-row Parquet file when empty
    const emptyBuf = await serializeTransactionsParquet({
      transactions: [],
      accountById: ACCOUNT_MAP,
      categoryById: CATEGORY_MAP,
    });
    const emptyBytes = new Uint8Array(emptyBuf);
    expect(decoder.decode(emptyBytes.subarray(0, 4))).toBe("PAR1");
    expect(decoder.decode(emptyBytes.subarray(emptyBytes.length - 4))).toBe("PAR1");
  });

  it("serializes valid Excel (.xlsx) workbooks as OOXML ZIP blobs", async () => {
    const blob = await serializeTransactionsXlsx({
      transactions: [SAMPLE_TX, TRANSFER_TX],
      accountById: ACCOUNT_MAP,
      categoryById: CATEGORY_MAP,
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(500);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    // OOXML .xlsx files are ZIP archives starting with PK\x03\x04
    expect(Array.from(bytes.subarray(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
  });

  it("returns matching mime types and descriptive filenames", async () => {
    const ofxArtifact = await formatTransactionsExport("ofx", {
      transactions: [SAMPLE_TX],
      accountById: ACCOUNT_MAP,
      categoryById: CATEGORY_MAP,
    });
    expect(ofxArtifact.extension).toBe("ofx");
    expect(ofxArtifact.mimeType).toBe("application/x-ofx;charset=utf-8");

    const parquetArtifact = await formatTransactionsExport("parquet", {
      transactions: [SAMPLE_TX],
      accountById: ACCOUNT_MAP,
      categoryById: CATEGORY_MAP,
    });
    expect(parquetArtifact.extension).toBe("parquet");
    expect(parquetArtifact.mimeType).toBe("application/vnd.apache.parquet");
    expect(parquetArtifact.content).toBeInstanceOf(ArrayBuffer);

    const xlsxArtifact = await formatTransactionsExport("xlsx", {
      transactions: [SAMPLE_TX],
      accountById: ACCOUNT_MAP,
      categoryById: CATEGORY_MAP,
    });
    expect(xlsxArtifact.extension).toBe("xlsx");
    expect(xlsxArtifact.mimeType).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(xlsxArtifact.content).toBeInstanceOf(Blob);

    expect(
      buildExportFilename("csv", {
        accountName: "Japan Trip ✈️",
        sinceDate: "2026-11-01",
        untilDate: "2026-12-05",
      }),
    ).toBe("helium-japan-trip-2026-11-01-to-2026-12-05.csv");

    expect(
      buildExportFilename("parquet", {
        today: new Date(2026, 11, 5),
      }),
    ).toBe("helium-transactions-2026-12-05.parquet");
  });
});
