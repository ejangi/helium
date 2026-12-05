import { z } from "zod";
import type { Account } from "../../shared/accounts.ts";
import {
  type Category,
  matchesTransactionSearch,
  type Tag,
  type Transaction,
  type TransactionStatus,
} from "../../shared/transactions.ts";
import { isTestRuntime, looksLikeRealUpToken, redactUpTokens } from "../config.ts";

const MAX_ACCOUNT_PAGES = 20;
const MAX_CATEGORY_PAGES = 10;
const MAX_TAG_PAGES = 20;
const DEFAULT_TRANSACTIONS_PAGE_SIZE = 30;
const SEARCH_UPSTREAM_PAGE_SIZE = 100;
const DEFAULT_MAX_SEARCH_PAGES = 6;
const SAFE_RESOURCE_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

const upMoneyObjectSchema = z.object({
  currencyCode: z.string().min(1),
  value: z.string(),
  valueInBaseUnits: z.number().int(),
});

const upAccountResourceSchema = z.object({
  id: z.string().min(1),
  attributes: z.object({
    displayName: z.string(),
    accountType: z.enum(["SAVER", "TRANSACTIONAL", "HOME_LOAN"]),
    ownershipType: z.enum(["INDIVIDUAL", "JOINT"]),
    balance: upMoneyObjectSchema,
    createdAt: z.string(),
  }),
});

const upAccountsPageSchema = z.object({
  data: z.array(upAccountResourceSchema),
  links: z
    .object({
      next: z.string().nullable().optional(),
    })
    .optional(),
});

const upRelationshipSingleSchema = z.object({
  data: z.object({ id: z.string().min(1) }).nullable(),
});

const upRelationshipManySchema = z.object({
  data: z.array(z.object({ id: z.string().min(1) })),
});

const upTransactionResourceSchema = z.object({
  id: z.string().min(1),
  attributes: z.object({
    status: z.enum(["HELD", "SETTLED"]),
    rawText: z.string().nullable().optional(),
    description: z.string(),
    message: z.string().nullable().optional(),
    isCategorizable: z.boolean().optional().default(true),
    holdInfo: z
      .object({
        amount: upMoneyObjectSchema,
        foreignAmount: upMoneyObjectSchema.nullable().optional(),
      })
      .nullable()
      .optional(),
    roundUp: z
      .object({
        amount: upMoneyObjectSchema,
        boostPortion: upMoneyObjectSchema.nullable().optional(),
      })
      .nullable()
      .optional(),
    cashback: z
      .object({
        description: z.string(),
        amount: upMoneyObjectSchema,
      })
      .nullable()
      .optional(),
    amount: upMoneyObjectSchema,
    foreignAmount: upMoneyObjectSchema.nullable().optional(),
    cardPurchaseMethod: z
      .object({
        method: z.string().min(1),
        cardNumberSuffix: z.string().nullable().optional(),
      })
      .nullable()
      .optional(),
    settledAt: z.string().nullable().optional(),
    createdAt: z.string(),
    transactionType: z.string().nullable().optional(),
    note: z
      .union([z.string(), z.object({ text: z.string() })])
      .nullable()
      .optional(),
    performingCustomer: z
      .object({
        displayName: z.string(),
      })
      .nullable()
      .optional(),
    deepLinkURL: z.string().nullable().optional(),
  }),
  relationships: z.object({
    account: upRelationshipSingleSchema,
    transferAccount: upRelationshipSingleSchema.optional(),
    category: upRelationshipSingleSchema.optional(),
    parentCategory: upRelationshipSingleSchema.optional(),
    tags: upRelationshipManySchema.optional(),
  }),
});

const upTransactionsPageSchema = z.object({
  data: z.array(upTransactionResourceSchema),
  links: z
    .object({
      next: z.string().nullable().optional(),
    })
    .optional(),
});

const upSingleTransactionSchema = z.object({
  data: upTransactionResourceSchema,
});

const upCategoryResourceSchema = z.object({
  id: z.string().min(1),
  attributes: z.object({
    name: z.string(),
  }),
  relationships: z
    .object({
      parent: upRelationshipSingleSchema.optional(),
      children: upRelationshipManySchema.optional(),
    })
    .optional(),
});

const upCategoriesPageSchema = z.object({
  data: z.array(upCategoryResourceSchema),
  links: z
    .object({
      next: z.string().nullable().optional(),
    })
    .optional(),
});

const upTagResourceSchema = z.object({
  id: z.string().min(1),
});

const upTagsPageSchema = z.object({
  data: z.array(upTagResourceSchema),
  links: z
    .object({
      next: z.string().nullable().optional(),
    })
    .optional(),
});

type RawUpTransaction = z.infer<typeof upTransactionResourceSchema>;

function mapTransaction(item: RawUpTransaction): Transaction {
  const { attributes, relationships } = item;
  const note =
    typeof attributes.note === "string" ? attributes.note : (attributes.note?.text ?? null);

  return {
    id: item.id,
    status: attributes.status,
    rawText: attributes.rawText ?? null,
    description: attributes.description,
    message: attributes.message ?? null,
    isCategorizable: attributes.isCategorizable,
    holdInfo: attributes.holdInfo
      ? {
          amount: attributes.holdInfo.amount,
          foreignAmount: attributes.holdInfo.foreignAmount ?? null,
        }
      : null,
    roundUp: attributes.roundUp
      ? {
          amount: attributes.roundUp.amount,
          boostPortion: attributes.roundUp.boostPortion ?? null,
        }
      : null,
    cashback: attributes.cashback ?? null,
    amount: attributes.amount,
    foreignAmount: attributes.foreignAmount ?? null,
    cardPurchaseMethod: attributes.cardPurchaseMethod
      ? {
          method: attributes.cardPurchaseMethod.method,
          cardNumberSuffix: attributes.cardPurchaseMethod.cardNumberSuffix ?? null,
        }
      : null,
    settledAt: attributes.settledAt ?? null,
    createdAt: attributes.createdAt,
    transactionType: attributes.transactionType ?? null,
    note,
    performingCustomer: attributes.performingCustomer?.displayName ?? null,
    deepLinkUrl: attributes.deepLinkURL ?? null,
    accountId: relationships.account.data?.id ?? "",
    transferAccountId: relationships.transferAccount?.data?.id ?? null,
    categoryId: relationships.category?.data?.id ?? null,
    parentCategoryId: relationships.parentCategory?.data?.id ?? null,
    tagIds: relationships.tags?.data.map((tag) => tag.id) ?? [],
  };
}

export interface ListTransactionsOptions {
  accountId?: string;
  status?: TransactionStatus;
  category?: string;
  tag?: string;
  since?: string;
  until?: string;
  query?: string;
  cursor?: string;
  pageSize?: number;
  maxSearchPages?: number;
}

export interface TransactionsPage {
  transactions: Transaction[];
  nextCursor: string | null;
  hasMore: boolean;
  scannedPages: number;
}

export class LiveApiBlockedError extends Error {
  constructor(reason: string) {
    super(`Blocked live Up API access: ${reason}`);
    this.name = "LiveApiBlockedError";
  }
}

export class UpApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(redactUpTokens(message));
    this.name = "UpApiError";
    this.status = status;
  }
}

export interface UpClientOptions {
  baseUrl: string;
  token: string;
  fetchImpl?: typeof fetch;
  env?: NodeJS.ProcessEnv;
}

export function isLiveUpHost(urlString: string): boolean {
  try {
    const hostname = new URL(urlString).hostname.toLowerCase();
    return hostname === "up.com.au" || hostname.endsWith(".up.com.au");
  } catch {
    return false;
  }
}

export class UpClient {
  private readonly baseUrl: string;
  private readonly baseOrigin: string;
  private readonly token: string;
  private readonly fetchImpl: typeof fetch;
  private readonly env: NodeJS.ProcessEnv;

  constructor(options: UpClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.baseOrigin = new URL(this.baseUrl).origin;
    this.token = options.token;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.env = options.env ?? process.env;
  }

  private assertRequestAllowed(url: string): void {
    // Defense-in-depth: never allow test runtimes to send live Up tokens or hit up.com.au.
    if (!isTestRuntime(this.env)) {
      return;
    }

    if (isLiveUpHost(url)) {
      throw new LiveApiBlockedError(`host is live Up API (${new URL(url).hostname})`);
    }

    if (looksLikeRealUpToken(this.token)) {
      throw new LiveApiBlockedError("token matches real Up personal access token format");
    }
  }

  private assertSameOrigin(url: string): void {
    // Prevent sending the Up bearer token to a foreign origin via a pagination link.
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new UpApiError(502, "Up API returned an invalid pagination URL");
    }

    if (parsed.origin !== this.baseOrigin) {
      throw new UpApiError(502, "Up API returned a cross-origin pagination URL");
    }
  }

  private async requestUrl<T>(url: string, init: RequestInit = {}): Promise<T> {
    this.assertSameOrigin(url);
    this.assertRequestAllowed(url);

    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${this.token}`);
    headers.set("Accept", "application/json");

    const response = await this.fetchImpl(url, {
      ...init,
      headers,
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => response.statusText);
      throw new UpApiError(response.status, `Up API ${response.status}: ${detail}`);
    }

    if (response.status === 204) {
      return undefined as T;
    }

    return (await response.json()) as T;
  }

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const normalizedPath = path.startsWith("/") ? path : `/${path}`;
    return this.requestUrl<T>(`${this.baseUrl}${normalizedPath}`, init);
  }

  ping(): Promise<{ meta: { id: string; statusEmoji: string } }> {
    return this.request("/util/ping");
  }

  async listAccounts(): Promise<Account[]> {
    const accounts: Account[] = [];
    let nextUrl: string | null = `${this.baseUrl}/accounts?page%5Bsize%5D=100`;

    for (let page = 0; page < MAX_ACCOUNT_PAGES && nextUrl; page += 1) {
      const raw = await this.requestUrl<unknown>(nextUrl);
      const parsed = upAccountsPageSchema.safeParse(raw);
      if (!parsed.success) {
        throw new UpApiError(502, "Up API returned an unexpected accounts payload");
      }

      for (const item of parsed.data.data) {
        accounts.push({
          id: item.id,
          displayName: item.attributes.displayName,
          accountType: item.attributes.accountType,
          ownershipType: item.attributes.ownershipType,
          balance: item.attributes.balance,
          createdAt: item.attributes.createdAt,
        });
      }

      nextUrl = parsed.data.links?.next ?? null;
    }

    return accounts;
  }

  private extractNextCursor(nextUrl: string | null | undefined): string | null {
    if (!nextUrl) {
      return null;
    }
    this.assertSameOrigin(nextUrl);
    const parsed = new URL(nextUrl);
    const cursor = parsed.searchParams.get("page[after]");
    if (!cursor) {
      throw new UpApiError(502, "Up API returned a pagination link without a page[after] cursor");
    }
    return cursor;
  }

  private assertSafeResourceId(id: string, label: string): void {
    if (!SAFE_RESOURCE_ID_RE.test(id)) {
      throw new UpApiError(400, `Invalid ${label} identifier`);
    }
  }

  async listTransactions(options: ListTransactionsOptions = {}): Promise<TransactionsPage> {
    if (options.accountId) {
      this.assertSafeResourceId(options.accountId, "account");
    }

    const searchQuery = options.query?.trim() ?? "";
    const hasSearch = searchQuery.length > 0;
    const requestedSize = Math.min(
      Math.max(Math.trunc(options.pageSize ?? DEFAULT_TRANSACTIONS_PAGE_SIZE), 1),
      100,
    );
    const upstreamPageSize = hasSearch ? SEARCH_UPSTREAM_PAGE_SIZE : requestedSize;
    const maxPages = hasSearch
      ? Math.min(Math.max(Math.trunc(options.maxSearchPages ?? DEFAULT_MAX_SEARCH_PAGES), 1), 20)
      : 1;

    const path = options.accountId
      ? `/accounts/${encodeURIComponent(options.accountId)}/transactions`
      : "/transactions";

    const initialUrl = new URL(`${this.baseUrl}${path}`);
    initialUrl.searchParams.set("page[size]", String(upstreamPageSize));
    if (options.cursor) {
      initialUrl.searchParams.set("page[after]", options.cursor);
    }
    if (options.status) {
      initialUrl.searchParams.set("filter[status]", options.status);
    }
    if (options.category) {
      initialUrl.searchParams.set("filter[category]", options.category);
    }
    if (options.tag) {
      initialUrl.searchParams.set("filter[tag]", options.tag);
    }
    if (options.since) {
      initialUrl.searchParams.set("filter[since]", options.since);
    }
    if (options.until) {
      initialUrl.searchParams.set("filter[until]", options.until);
    }

    const transactions: Transaction[] = [];
    let nextUrl: string | null = initialUrl.toString();
    let scannedPages = 0;

    while (nextUrl && scannedPages < maxPages) {
      const raw = await this.requestUrl<unknown>(nextUrl);
      const parsed = upTransactionsPageSchema.safeParse(raw);
      if (!parsed.success) {
        throw new UpApiError(502, "Up API returned an unexpected transactions payload");
      }

      scannedPages += 1;

      for (const item of parsed.data.data) {
        const mapped = mapTransaction(item);
        if (!hasSearch || matchesTransactionSearch(mapped, searchQuery)) {
          transactions.push(mapped);
        }
      }

      nextUrl = parsed.data.links?.next ?? null;

      if (hasSearch && transactions.length >= requestedSize) {
        break;
      }
    }

    const nextCursor = this.extractNextCursor(nextUrl);
    return {
      transactions,
      nextCursor,
      hasMore: nextCursor !== null,
      scannedPages,
    };
  }

  async getTransaction(transactionId: string): Promise<Transaction> {
    this.assertSafeResourceId(transactionId, "transaction");
    const raw = await this.request<unknown>(`/transactions/${encodeURIComponent(transactionId)}`);
    const parsed = upSingleTransactionSchema.safeParse(raw);
    if (!parsed.success) {
      throw new UpApiError(502, "Up API returned an unexpected transaction payload");
    }
    return mapTransaction(parsed.data.data);
  }

  async listCategories(): Promise<Category[]> {
    const categories: Category[] = [];
    let nextUrl: string | null = `${this.baseUrl}/categories`;

    for (let page = 0; page < MAX_CATEGORY_PAGES && nextUrl; page += 1) {
      const raw = await this.requestUrl<unknown>(nextUrl);
      const parsed = upCategoriesPageSchema.safeParse(raw);
      if (!parsed.success) {
        throw new UpApiError(502, "Up API returned an unexpected categories payload");
      }

      for (const item of parsed.data.data) {
        categories.push({
          id: item.id,
          name: item.attributes.name,
          parentId: item.relationships?.parent?.data?.id ?? null,
          childIds: item.relationships?.children?.data.map((child) => child.id) ?? [],
        });
      }

      nextUrl = parsed.data.links?.next ?? null;
    }

    return categories;
  }

  async listTags(): Promise<Tag[]> {
    const tags: Tag[] = [];
    let nextUrl: string | null = `${this.baseUrl}/tags?page%5Bsize%5D=100`;

    for (let page = 0; page < MAX_TAG_PAGES && nextUrl; page += 1) {
      const raw = await this.requestUrl<unknown>(nextUrl);
      const parsed = upTagsPageSchema.safeParse(raw);
      if (!parsed.success) {
        throw new UpApiError(502, "Up API returned an unexpected tags payload");
      }

      for (const item of parsed.data.data) {
        tags.push({ id: item.id });
      }

      nextUrl = parsed.data.links?.next ?? null;
    }

    return tags;
  }
}
