import { formatMoney, type MoneyAmount } from "./accounts.ts";

export type TransactionStatus = "HELD" | "SETTLED";

export interface TransactionHoldInfo {
  amount: MoneyAmount;
  foreignAmount: MoneyAmount | null;
}

export interface TransactionRoundUp {
  amount: MoneyAmount;
  boostPortion: MoneyAmount | null;
}

export interface TransactionCashback {
  description: string;
  amount: MoneyAmount;
}

export interface TransactionCardPurchaseMethod {
  method: string;
  cardNumberSuffix: string | null;
}

export interface Transaction {
  id: string;
  status: TransactionStatus;
  rawText: string | null;
  description: string;
  message: string | null;
  isCategorizable: boolean;
  holdInfo: TransactionHoldInfo | null;
  roundUp: TransactionRoundUp | null;
  cashback: TransactionCashback | null;
  amount: MoneyAmount;
  foreignAmount: MoneyAmount | null;
  cardPurchaseMethod: TransactionCardPurchaseMethod | null;
  settledAt: string | null;
  createdAt: string;
  transactionType: string | null;
  note: string | null;
  performingCustomer: string | null;
  deepLinkUrl: string | null;
  accountId: string;
  transferAccountId: string | null;
  categoryId: string | null;
  parentCategoryId: string | null;
  tagIds: string[];
}

export interface Category {
  id: string;
  name: string;
  parentId: string | null;
  childIds: string[];
}

export interface Tag {
  id: string;
}

export interface TransactionsResponse {
  transactions: Transaction[];
  nextCursor: string | null;
  hasMore: boolean;
  scannedPages: number;
  fetchedAt: string;
}

export interface TransactionResponse {
  transaction: Transaction;
}

export interface CategoriesResponse {
  categories: Category[];
}

export interface TagsResponse {
  tags: Tag[];
}

export interface TransactionDayGroup {
  dayKey: string;
  label: string;
  transactions: Transaction[];
}

export interface CategoryGroup {
  parent: Category;
  children: Category[];
}

const CARD_METHOD_LABELS: Record<string, string> = {
  CONTACTLESS: "Contactless",
  CARD_PIN: "Card + PIN",
  CARD_DETAILS: "Card details",
  CARD_ON_FILE: "Card on file",
  ECOMMERCE: "Online",
  MAGNETIC_STRIPE: "Magnetic stripe",
  BAR_CODE: "Barcode",
  BARCODE: "Barcode",
  OCR: "OCR",
  EMV: "Chip (EMV)",
  ICC: "Chip (ICC)",
  MANUAL_ENTRY: "Manual entry",
};

export function formatSafeMoney(valueInBaseUnits: number, currencyCode = "AUD"): string {
  try {
    return formatMoney(valueInBaseUnits, currencyCode);
  } catch {
    const normalized = (valueInBaseUnits === 0 ? 0 : valueInBaseUnits / 100).toFixed(2);
    return `${currencyCode} ${normalized}`;
  }
}

export function formatSignedMoney(valueInBaseUnits: number, currencyCode = "AUD"): string {
  if (valueInBaseUnits > 0) {
    return `+${formatSafeMoney(valueInBaseUnits, currencyCode)}`;
  }
  return formatSafeMoney(valueInBaseUnits, currencyCode);
}

export function formatCardPurchaseMethod(method: string): string {
  const mapped = CARD_METHOD_LABELS[method.toUpperCase()];
  if (mapped) {
    return mapped;
  }
  return method
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function matchesTransactionSearch(
  transaction: Transaction,
  query: string,
  categoryNames?: ReadonlyMap<string, string>,
): boolean {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);

  if (tokens.length === 0) {
    return true;
  }

  const parts: string[] = [
    transaction.description,
    transaction.rawText ?? "",
    transaction.message ?? "",
    transaction.note ?? "",
    transaction.transactionType ?? "",
    transaction.performingCustomer ?? "",
    transaction.amount.value,
    transaction.amount.currencyCode,
    transaction.foreignAmount?.value ?? "",
    transaction.foreignAmount?.currencyCode ?? "",
    transaction.categoryId ?? "",
    transaction.parentCategoryId ?? "",
    ...transaction.tagIds,
  ];

  if (categoryNames) {
    if (transaction.categoryId) {
      parts.push(categoryNames.get(transaction.categoryId) ?? "");
    }
    if (transaction.parentCategoryId) {
      parts.push(categoryNames.get(transaction.parentCategoryId) ?? "");
    }
  }

  const haystack = parts.join(" ").toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

function toLocalDayKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDayHeading(date: Date, now: Date): string {
  const targetKey = toLocalDayKey(date);
  const todayKey = toLocalDayKey(now);
  if (targetKey === todayKey) {
    return "Today";
  }

  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (targetKey === toLocalDayKey(yesterday)) {
    return "Yesterday";
  }

  const sameYear = date.getFullYear() === now.getFullYear();
  return new Intl.DateTimeFormat("en-AU", {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(date);
}

export function groupTransactionsByDay(
  transactions: readonly Transaction[],
  now: Date = new Date(),
): TransactionDayGroup[] {
  const groups: TransactionDayGroup[] = [];
  const groupByKey = new Map<string, TransactionDayGroup>();

  for (const transaction of transactions) {
    const parsed = new Date(transaction.createdAt);
    const valid = !Number.isNaN(parsed.getTime());
    const dayKey = valid ? toLocalDayKey(parsed) : "unknown";

    let group = groupByKey.get(dayKey);
    if (!group) {
      group = {
        dayKey,
        label: valid ? formatDayHeading(parsed, now) : "Other",
        transactions: [],
      };
      groupByKey.set(dayKey, group);
      groups.push(group);
    }

    group.transactions.push(transaction);
  }

  return groups;
}

export function groupCategoriesByParent(categories: readonly Category[]): CategoryGroup[] {
  const parents = categories
    .filter((cat) => cat.parentId === null)
    .sort((a, b) => a.name.localeCompare(b.name, "en-AU", { sensitivity: "base" }));

  const childrenByParent = new Map<string, Category[]>();
  for (const cat of categories) {
    if (cat.parentId === null) {
      continue;
    }
    const list = childrenByParent.get(cat.parentId);
    if (list) {
      list.push(cat);
    } else {
      childrenByParent.set(cat.parentId, [cat]);
    }
  }

  return parents.map((parent) => ({
    parent,
    children: (childrenByParent.get(parent.id) ?? []).sort((a, b) =>
      a.name.localeCompare(b.name, "en-AU", { sensitivity: "base" }),
    ),
  }));
}

export function dateInputToRfc3339(dateStr: string, boundary: "start" | "end"): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const date =
    boundary === "start"
      ? new Date(year, month - 1, day, 0, 0, 0)
      : new Date(year, month - 1, day, 23, 59, 59);

  if (
    Number.isNaN(date.getTime()) ||
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }

  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const absOffset = Math.abs(offsetMinutes);
  const offsetHours = String(Math.floor(absOffset / 60)).padStart(2, "0");
  const offsetMins = String(absOffset % 60).padStart(2, "0");
  const timePart = boundary === "start" ? "00:00:00" : "23:59:59";

  return `${match[1]}-${match[2]}-${match[3]}T${timePart}${sign}${offsetHours}:${offsetMins}`;
}
