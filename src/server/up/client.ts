import { z } from "zod";
import type { Account } from "../../shared/accounts.ts";
import { isTestRuntime, looksLikeRealUpToken, redactUpTokens } from "../config.ts";

const MAX_ACCOUNT_PAGES = 20;

const upAccountResourceSchema = z.object({
  id: z.string().min(1),
  attributes: z.object({
    displayName: z.string(),
    accountType: z.enum(["SAVER", "TRANSACTIONAL", "HOME_LOAN"]),
    ownershipType: z.enum(["INDIVIDUAL", "JOINT"]),
    balance: z.object({
      currencyCode: z.string().min(1),
      value: z.string(),
      valueInBaseUnits: z.number().int(),
    }),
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
}
