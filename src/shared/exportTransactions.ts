import type { SheetData } from "write-excel-file/universal";
import type { Account } from "./accounts.ts";
import { type Category, formatCardPurchaseMethod, type Transaction } from "./transactions.ts";

export type ExportFormat = "csv" | "xlsx" | "json" | "parquet" | "ofx" | "qif";

export interface ExportFilterSummary {
  accountName: string | null;
  status: string | null;
  categoryName: string | null;
  tag: string | null;
  sinceDate: string | null;
  untilDate: string | null;
  query: string | null;
}

export interface ExportTransactionsInput {
  transactions: readonly Transaction[];
  accountById: ReadonlyMap<string, Account>;
  categoryById: ReadonlyMap<string, Category>;
  selectedAccount?: Account;
  filters?: ExportFilterSummary;
  truncated?: boolean;
  exportedAt?: string;
}

export interface ExportArtifact {
  content: BlobPart;
  mimeType: string;
  extension: ExportFormat;
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function escapeCsvText(value: string | null | undefined): string {
  if (!value) {
    return "";
  }
  const safe = FORMULA_PREFIX_RE.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}

function escapeCsvNumber(value: string | null | undefined): string {
  if (!value) {
    return "";
  }
  return value;
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function formatOfxTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "19700101000000[0:UTC]";
  }
  const yyyy = String(date.getUTCFullYear());
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const min = String(date.getUTCMinutes()).padStart(2, "0");
  const ss = String(date.getUTCSeconds()).padStart(2, "0");
  return `${yyyy}${mm}${dd}${hh}${min}${ss}[0:UTC]`;
}

function formatQifDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const yyyy = String(date.getFullYear());
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function sanitizeSingleLine(value: string): string {
  return value.replaceAll(/[\r\n]+/g, " ").trim();
}

function resolveCategoryName(
  id: string | null,
  categoryById: ReadonlyMap<string, Category>,
): string | null {
  if (!id) {
    return null;
  }
  return categoryById.get(id)?.name ?? id;
}

function resolveAccountName(
  id: string | null,
  accountById: ReadonlyMap<string, Account>,
): string | null {
  if (!id) {
    return null;
  }
  return accountById.get(id)?.displayName ?? id;
}

export function serializeTransactionsCsv(input: ExportTransactionsInput): string {
  const headers = [
    "id",
    "createdAt",
    "settledAt",
    "status",
    "description",
    "rawText",
    "amount",
    "currency",
    "foreignAmount",
    "foreignCurrency",
    "account",
    "transferAccount",
    "category",
    "parentCategory",
    "tags",
    "transactionType",
    "cardPurchaseMethod",
    "performingCustomer",
    "roundUpAmount",
    "cashbackAmount",
    "message",
    "note",
  ];

  const rows = [headers.join(",")];

  for (const tx of input.transactions) {
    const accountName = resolveAccountName(tx.accountId, input.accountById);
    const transferAccountName = resolveAccountName(tx.transferAccountId, input.accountById);
    const categoryName = resolveCategoryName(tx.categoryId, input.categoryById);
    const parentCategoryName = resolveCategoryName(tx.parentCategoryId, input.categoryById);
    const cardMethod = tx.cardPurchaseMethod
      ? [
          formatCardPurchaseMethod(tx.cardPurchaseMethod.method),
          tx.cardPurchaseMethod.cardNumberSuffix
            ? `•••• ${tx.cardPurchaseMethod.cardNumberSuffix}`
            : null,
        ]
          .filter(Boolean)
          .join(" ")
      : null;

    rows.push(
      [
        escapeCsvText(tx.id),
        escapeCsvText(tx.createdAt),
        escapeCsvText(tx.settledAt),
        escapeCsvText(tx.status),
        escapeCsvText(tx.description),
        escapeCsvText(tx.rawText),
        escapeCsvNumber(tx.amount.value),
        escapeCsvText(tx.amount.currencyCode),
        escapeCsvNumber(tx.foreignAmount?.value),
        escapeCsvText(tx.foreignAmount?.currencyCode),
        escapeCsvText(accountName),
        escapeCsvText(transferAccountName),
        escapeCsvText(categoryName),
        escapeCsvText(parentCategoryName),
        escapeCsvText(tx.tagIds.join("; ")),
        escapeCsvText(tx.transactionType),
        escapeCsvText(cardMethod),
        escapeCsvText(tx.performingCustomer),
        escapeCsvNumber(tx.roundUp?.amount.value),
        escapeCsvNumber(tx.cashback?.amount.value),
        escapeCsvText(tx.message),
        escapeCsvText(tx.note),
      ].join(","),
    );
  }

  return `${rows.join("\r\n")}\r\n`;
}

export function serializeTransactionsJson(input: ExportTransactionsInput): string {
  const payload = {
    exportedAt: input.exportedAt ?? new Date().toISOString(),
    count: input.transactions.length,
    truncated: Boolean(input.truncated),
    ...(input.filters ? { filters: input.filters } : {}),
    transactions: input.transactions.map((tx) => ({
      ...tx,
      accountName: resolveAccountName(tx.accountId, input.accountById),
      transferAccountName: resolveAccountName(tx.transferAccountId, input.accountById),
      categoryName: resolveCategoryName(tx.categoryId, input.categoryById),
      parentCategoryName: resolveCategoryName(tx.parentCategoryId, input.categoryById),
    })),
  };

  return `${JSON.stringify(payload, null, 2)}\n`;
}

export function serializeTransactionsOfx(input: ExportTransactionsInput): string {
  const exportedAt = input.exportedAt ?? new Date().toISOString();
  const currency =
    input.selectedAccount?.balance.currencyCode ??
    input.transactions[0]?.amount.currencyCode ??
    "AUD";
  const accountId = input.selectedAccount?.id ?? "ALL";
  const accountType = input.selectedAccount?.accountType === "SAVER" ? "SAVINGS" : "CHECKING";

  const timestamps = input.transactions
    .map((tx) => new Date(tx.settledAt ?? tx.createdAt).getTime())
    .filter((ms) => !Number.isNaN(ms));

  const startIso =
    timestamps.length > 0 ? new Date(Math.min(...timestamps)).toISOString() : exportedAt;
  const endIso =
    timestamps.length > 0 ? new Date(Math.max(...timestamps)).toISOString() : exportedAt;

  const transactionLines = input.transactions.map((tx) => {
    const trnType = tx.transferAccountId
      ? "XFER"
      : tx.amount.valueInBaseUnits > 0
        ? "CREDIT"
        : "DEBIT";
    const dtPosted = formatOfxTimestamp(tx.settledAt ?? tx.createdAt);
    const name = sanitizeSingleLine(tx.description).slice(0, 255);

    const memoParts = [
      tx.note ? sanitizeSingleLine(tx.note) : null,
      tx.message ? sanitizeSingleLine(tx.message) : null,
      resolveCategoryName(tx.categoryId, input.categoryById),
      tx.tagIds.length > 0 ? tx.tagIds.map((tag) => `#${tag}`).join(" ") : null,
    ].filter(Boolean);
    const memo = memoParts.join(" | ").slice(0, 255);

    const lines = [
      "          <STMTTRN>",
      `            <TRNTYPE>${trnType}</TRNTYPE>`,
      `            <DTPOSTED>${dtPosted}</DTPOSTED>`,
      `            <TRNAMT>${escapeXml(tx.amount.value)}</TRNAMT>`,
      `            <FITID>${escapeXml(tx.id)}</FITID>`,
      `            <NAME>${escapeXml(name)}</NAME>`,
    ];
    if (memo) {
      lines.push(`            <MEMO>${escapeXml(memo)}</MEMO>`);
    }
    lines.push("          </STMTTRN>");
    return lines.join("\n");
  });

  const ledgerBalanceBlock = input.selectedAccount
    ? [
        "        <LEDGERBAL>",
        `          <BALAMT>${escapeXml(input.selectedAccount.balance.value)}</BALAMT>`,
        `          <DTASOF>${formatOfxTimestamp(exportedAt)}</DTASOF>`,
        "        </LEDGERBAL>",
      ].join("\n")
    : "";

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<?OFX OFXHEADER="200" VERSION="220" SECURITY="NONE" OLDFILEUID="NONE" NEWFILEUID="NONE"?>',
    "<OFX>",
    "  <SIGNONMSGSRSV1>",
    "    <SONRS>",
    "      <STATUS>",
    "        <CODE>0</CODE>",
    "        <SEVERITY>INFO</SEVERITY>",
    "      </STATUS>",
    `      <DTSERVER>${formatOfxTimestamp(exportedAt)}</DTSERVER>`,
    "      <LANGUAGE>ENG</LANGUAGE>",
    "    </SONRS>",
    "  </SIGNONMSGSRSV1>",
    "  <BANKMSGSRSV1>",
    "    <STMTTRNRS>",
    "      <TRNUID>0</TRNUID>",
    "      <STATUS>",
    "        <CODE>0</CODE>",
    "        <SEVERITY>INFO</SEVERITY>",
    "      </STATUS>",
    "      <STMTRS>",
    `        <CURDEF>${escapeXml(currency)}</CURDEF>`,
    "        <BANKACCTFROM>",
    "          <BANKID>UPBANK</BANKID>",
    `          <ACCTID>${escapeXml(accountId)}</ACCTID>`,
    `          <ACCTTYPE>${accountType}</ACCTTYPE>`,
    "        </BANKACCTFROM>",
    "        <BANKTRANLIST>",
    `          <DTSTART>${formatOfxTimestamp(startIso)}</DTSTART>`,
    `          <DTEND>${formatOfxTimestamp(endIso)}</DTEND>`,
    ...transactionLines,
    "        </BANKTRANLIST>",
    ...(ledgerBalanceBlock ? [ledgerBalanceBlock] : []),
    "      </STMTRS>",
    "    </STMTTRNRS>",
    "  </BANKMSGSRSV1>",
    "</OFX>",
    "",
  ].join("\n");
}

export function serializeTransactionsQif(input: ExportTransactionsInput): string {
  const lines = ["!Type:Bank"];

  for (const tx of input.transactions) {
    const date = formatQifDate(tx.settledAt ?? tx.createdAt);
    const payee = sanitizeSingleLine(tx.description);
    const memo = [tx.note, tx.message]
      .filter((part): part is string => Boolean(part))
      .map(sanitizeSingleLine)
      .join(" — ");
    const parentName = resolveCategoryName(tx.parentCategoryId, input.categoryById);
    const catName = resolveCategoryName(tx.categoryId, input.categoryById);
    const category =
      catName && parentName && parentName !== catName ? `${parentName}:${catName}` : catName;

    if (date) {
      lines.push(`D${date}`);
    }
    lines.push(`T${tx.amount.value}`);
    if (payee) {
      lines.push(`P${payee}`);
    }
    if (memo) {
      lines.push(`M${memo}`);
    }
    if (category) {
      lines.push(`L${sanitizeSingleLine(category)}`);
    }
    if (tx.status === "SETTLED") {
      lines.push("C*");
    }
    lines.push("^");
  }

  return `${lines.join("\n")}\n`;
}

function parseOptionalDate(iso: string | null | undefined): Date | null {
  if (!iso) {
    return null;
  }
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatCardMethodLabel(tx: Transaction): string | null {
  if (!tx.cardPurchaseMethod) {
    return null;
  }
  return [
    formatCardPurchaseMethod(tx.cardPurchaseMethod.method),
    tx.cardPurchaseMethod.cardNumberSuffix
      ? `•••• ${tx.cardPurchaseMethod.cardNumberSuffix}`
      : null,
  ]
    .filter(Boolean)
    .join(" ");
}

function baseUnitsToDecimal(valueInBaseUnits: number): number {
  return valueInBaseUnits === 0 ? 0 : valueInBaseUnits / 100;
}

export async function serializeTransactionsParquet(
  input: ExportTransactionsInput,
): Promise<ArrayBuffer> {
  const { parquetWriteBuffer } = await import("hyparquet-writer");
  const txs = input.transactions;

  return parquetWriteBuffer({
    createdBy: "Helium",
    columnData: [
      { name: "id", type: "STRING", nullable: false, data: txs.map((tx) => tx.id) },
      {
        name: "created_at",
        type: "TIMESTAMP",
        nullable: true,
        data: txs.map((tx) => parseOptionalDate(tx.createdAt)),
      },
      {
        name: "settled_at",
        type: "TIMESTAMP",
        nullable: true,
        data: txs.map((tx) => parseOptionalDate(tx.settledAt)),
      },
      { name: "status", type: "STRING", nullable: false, data: txs.map((tx) => tx.status) },
      {
        name: "description",
        type: "STRING",
        nullable: false,
        data: txs.map((tx) => tx.description),
      },
      { name: "raw_text", type: "STRING", nullable: true, data: txs.map((tx) => tx.rawText) },
      {
        name: "amount",
        type: "DOUBLE",
        nullable: false,
        data: txs.map((tx) => baseUnitsToDecimal(tx.amount.valueInBaseUnits)),
      },
      {
        name: "amount_base_units",
        type: "INT64",
        nullable: false,
        data: BigInt64Array.from(txs, (tx) => BigInt(tx.amount.valueInBaseUnits)),
      },
      {
        name: "currency",
        type: "STRING",
        nullable: false,
        data: txs.map((tx) => tx.amount.currencyCode),
      },
      {
        name: "foreign_amount",
        type: "DOUBLE",
        nullable: true,
        data: txs.map((tx) =>
          tx.foreignAmount ? baseUnitsToDecimal(tx.foreignAmount.valueInBaseUnits) : null,
        ),
      },
      {
        name: "foreign_currency",
        type: "STRING",
        nullable: true,
        data: txs.map((tx) => tx.foreignAmount?.currencyCode ?? null),
      },
      {
        name: "account_id",
        type: "STRING",
        nullable: false,
        data: txs.map((tx) => tx.accountId),
      },
      {
        name: "account",
        type: "STRING",
        nullable: true,
        data: txs.map((tx) => resolveAccountName(tx.accountId, input.accountById)),
      },
      {
        name: "transfer_account_id",
        type: "STRING",
        nullable: true,
        data: txs.map((tx) => tx.transferAccountId),
      },
      {
        name: "transfer_account",
        type: "STRING",
        nullable: true,
        data: txs.map((tx) => resolveAccountName(tx.transferAccountId, input.accountById)),
      },
      {
        name: "category_id",
        type: "STRING",
        nullable: true,
        data: txs.map((tx) => tx.categoryId),
      },
      {
        name: "category",
        type: "STRING",
        nullable: true,
        data: txs.map((tx) => resolveCategoryName(tx.categoryId, input.categoryById)),
      },
      {
        name: "parent_category_id",
        type: "STRING",
        nullable: true,
        data: txs.map((tx) => tx.parentCategoryId),
      },
      {
        name: "parent_category",
        type: "STRING",
        nullable: true,
        data: txs.map((tx) => resolveCategoryName(tx.parentCategoryId, input.categoryById)),
      },
      {
        name: "tags",
        type: "STRING",
        nullable: true,
        data: txs.map((tx) => (tx.tagIds.length > 0 ? tx.tagIds.join("; ") : null)),
      },
      {
        name: "transaction_type",
        type: "STRING",
        nullable: true,
        data: txs.map((tx) => tx.transactionType),
      },
      {
        name: "card_purchase_method",
        type: "STRING",
        nullable: true,
        data: txs.map((tx) => formatCardMethodLabel(tx)),
      },
      {
        name: "performing_customer",
        type: "STRING",
        nullable: true,
        data: txs.map((tx) => tx.performingCustomer),
      },
      {
        name: "round_up_amount",
        type: "DOUBLE",
        nullable: true,
        data: txs.map((tx) =>
          tx.roundUp ? baseUnitsToDecimal(tx.roundUp.amount.valueInBaseUnits) : null,
        ),
      },
      {
        name: "cashback_amount",
        type: "DOUBLE",
        nullable: true,
        data: txs.map((tx) =>
          tx.cashback ? baseUnitsToDecimal(tx.cashback.amount.valueInBaseUnits) : null,
        ),
      },
      {
        name: "is_categorizable",
        type: "BOOLEAN",
        nullable: false,
        data: txs.map((tx) => tx.isCategorizable),
      },
      { name: "message", type: "STRING", nullable: true, data: txs.map((tx) => tx.message) },
      { name: "note", type: "STRING", nullable: true, data: txs.map((tx) => tx.note) },
    ],
  });
}

export async function serializeTransactionsXlsx(input: ExportTransactionsInput): Promise<Blob> {
  const { default: writeXlsxFile } = await import("write-excel-file/universal");

  const headers = [
    "Created",
    "Settled",
    "Status",
    "Description",
    "Amount",
    "Currency",
    "Foreign Amount",
    "Foreign Currency",
    "Account",
    "Transfer Account",
    "Category",
    "Parent Category",
    "Tags",
    "Type",
    "Payment Method",
    "Performed By",
    "Round Up",
    "Cashback",
    "Message",
    "Note",
    "Raw Bank Text",
    "ID",
  ];

  const colWidths = headers.map((header) => Math.max(header.length + 3, 10));
  const trackWidth = (colIndex: number, text: string | null | undefined, max = 42) => {
    if (!text) {
      return;
    }
    const current = colWidths[colIndex] ?? 10;
    colWidths[colIndex] = Math.min(Math.max(current, text.length + 2), max);
  };

  colWidths[0] = 18;
  colWidths[1] = 18;
  colWidths[4] = 14;
  colWidths[6] = 15;
  colWidths[16] = 12;
  colWidths[17] = 12;

  const sheetData: SheetData = [
    headers.map((header) => ({
      value: header,
      fontWeight: "bold",
    })),
  ];

  for (const tx of input.transactions) {
    const createdDate = parseOptionalDate(tx.createdAt);
    const settledDate = parseOptionalDate(tx.settledAt);
    const accountName = resolveAccountName(tx.accountId, input.accountById);
    const transferAccountName = resolveAccountName(tx.transferAccountId, input.accountById);
    const categoryName = resolveCategoryName(tx.categoryId, input.categoryById);
    const parentCategoryName = resolveCategoryName(tx.parentCategoryId, input.categoryById);
    const tags = tx.tagIds.join("; ") || null;
    const cardMethod = formatCardMethodLabel(tx);

    trackWidth(3, tx.description);
    trackWidth(8, accountName, 28);
    trackWidth(9, transferAccountName, 28);
    trackWidth(10, categoryName, 28);
    trackWidth(11, parentCategoryName, 24);
    trackWidth(12, tags, 28);
    trackWidth(13, tx.transactionType, 22);
    trackWidth(14, cardMethod, 24);
    trackWidth(15, tx.performingCustomer, 20);
    trackWidth(18, tx.message, 38);
    trackWidth(19, tx.note, 38);
    trackWidth(20, tx.rawText, 38);
    trackWidth(21, tx.id, 38);

    sheetData.push([
      createdDate ? { value: createdDate, type: Date, format: "yyyy-mm-dd hh:mm" } : null,
      settledDate ? { value: settledDate, type: Date, format: "yyyy-mm-dd hh:mm" } : null,
      { value: tx.status, type: String },
      { value: tx.description, type: String },
      {
        value: baseUnitsToDecimal(tx.amount.valueInBaseUnits),
        type: Number,
        format: "$#,##0.00",
      },
      { value: tx.amount.currencyCode, type: String },
      tx.foreignAmount
        ? {
            value: baseUnitsToDecimal(tx.foreignAmount.valueInBaseUnits),
            type: Number,
            format: "#,##0.00",
          }
        : null,
      tx.foreignAmount ? { value: tx.foreignAmount.currencyCode, type: String } : null,
      accountName ? { value: accountName, type: String } : null,
      transferAccountName ? { value: transferAccountName, type: String } : null,
      categoryName ? { value: categoryName, type: String } : null,
      parentCategoryName ? { value: parentCategoryName, type: String } : null,
      tags ? { value: tags, type: String } : null,
      tx.transactionType ? { value: tx.transactionType, type: String } : null,
      cardMethod ? { value: cardMethod, type: String } : null,
      tx.performingCustomer ? { value: tx.performingCustomer, type: String } : null,
      tx.roundUp
        ? {
            value: baseUnitsToDecimal(tx.roundUp.amount.valueInBaseUnits),
            type: Number,
            format: "$#,##0.00",
          }
        : null,
      tx.cashback
        ? {
            value: baseUnitsToDecimal(tx.cashback.amount.valueInBaseUnits),
            type: Number,
            format: "$#,##0.00",
          }
        : null,
      tx.message ? { value: tx.message, type: String } : null,
      tx.note ? { value: tx.note, type: String } : null,
      tx.rawText ? { value: tx.rawText, type: String } : null,
      { value: tx.id, type: String },
    ]);
  }

  return writeXlsxFile(sheetData, {
    sheet: "Transactions",
    stickyRowsCount: 1,
    columns: colWidths.map((width) => ({ width })),
  }).toBlob();
}

export async function formatTransactionsExport(
  format: ExportFormat,
  input: ExportTransactionsInput,
): Promise<ExportArtifact> {
  switch (format) {
    case "csv":
      return {
        content: serializeTransactionsCsv(input),
        mimeType: "text/csv;charset=utf-8",
        extension: "csv",
      };
    case "xlsx":
      return {
        content: await serializeTransactionsXlsx(input),
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        extension: "xlsx",
      };
    case "json":
      return {
        content: serializeTransactionsJson(input),
        mimeType: "application/json;charset=utf-8",
        extension: "json",
      };
    case "parquet":
      return {
        content: await serializeTransactionsParquet(input),
        mimeType: "application/vnd.apache.parquet",
        extension: "parquet",
      };
    case "ofx":
      return {
        content: serializeTransactionsOfx(input),
        mimeType: "application/x-ofx;charset=utf-8",
        extension: "ofx",
      };
    case "qif":
      return {
        content: serializeTransactionsQif(input),
        mimeType: "application/qif;charset=utf-8",
        extension: "qif",
      };
  }
}

function slugifySegment(value: string): string {
  return value
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function buildExportFilename(
  format: ExportFormat,
  options: {
    accountName?: string | null;
    sinceDate?: string | null;
    untilDate?: string | null;
    today?: Date;
  } = {},
): string {
  const parts = ["helium"];

  const accountSlug = options.accountName ? slugifySegment(options.accountName) : "";
  parts.push(accountSlug || "transactions");

  if (options.sinceDate && options.untilDate) {
    parts.push(`${options.sinceDate}-to-${options.untilDate}`);
  } else if (options.sinceDate) {
    parts.push(`from-${options.sinceDate}`);
  } else if (options.untilDate) {
    parts.push(`until-${options.untilDate}`);
  } else {
    const now = options.today ?? new Date();
    const yyyy = String(now.getFullYear());
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    parts.push(`${yyyy}-${mm}-${dd}`);
  }

  return `${parts.join("-")}.${format}`;
}
