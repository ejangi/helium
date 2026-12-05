import { isTestRuntime, looksLikeRealUpToken, redactUpTokens } from "../config.ts";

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
  private readonly token: string;
  private readonly fetchImpl: typeof fetch;
  private readonly env: NodeJS.ProcessEnv;

  constructor(options: UpClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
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

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const normalizedPath = path.startsWith("/") ? path : `/${path}`;
    const url = `${this.baseUrl}${normalizedPath}`;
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

  ping(): Promise<{ meta: { id: string; statusEmoji: string } }> {
    return this.request("/util/ping");
  }
}
