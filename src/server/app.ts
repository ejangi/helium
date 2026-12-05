import { Hono } from "hono";
import { z } from "zod";
import type { AccountsResponse } from "../shared/accounts.ts";
import { normalizeBasePath, withBasePath } from "../shared/basePath.ts";
import type { HealthResponse } from "../shared/health.ts";
import { loadOrCreateEncryptionKey } from "./auth/crypto.ts";
import { clearSession, readSession, toAuthStatus, writeSession } from "./auth/session.ts";
import { type AppConfig, redactUpTokens } from "./config.ts";
import { csrfGuard } from "./middleware/csrf.ts";
import { LiveApiBlockedError, UpApiError, UpClient } from "./up/client.ts";
import { MOCK_ACCOUNTS } from "./up/mockData.ts";

const saveTokenSchema = z.object({
  token: z.string().trim().min(1, "Personal access token is required"),
  remember: z.boolean().default(false),
});

const mockModeSchema = z.object({
  remember: z.boolean().default(true),
});

export interface CreateAppOptions {
  encryptionKey?: Buffer;
  fetchImpl?: typeof fetch;
}

export function createApp(config: AppConfig, options: CreateAppOptions = {}): Hono {
  const apiBasePath = withBasePath(normalizeBasePath(config.basePath), "/api");
  const encryptionKey = options.encryptionKey ?? loadOrCreateEncryptionKey(config.cookieKeyPath);

  const api = new Hono();
  api.use("/*", csrfGuard);

  api.get("/health", (c) => {
    const session = readSession(c, encryptionKey);
    const body: HealthResponse = {
      status: "ok",
      upApiMode: session ? session.mode : "unconfigured",
      tokenConfigured: session?.mode === "live",
    };
    return c.json(body);
  });

  api.get("/auth/status", (c) => {
    const session = readSession(c, encryptionKey);
    return c.json(toAuthStatus(session));
  });

  api.post("/auth/token", async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    const parsed = saveTokenSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, 400);
    }

    const { token, remember } = parsed.data;
    const upClient = new UpClient({
      baseUrl: config.upApiBaseUrl,
      token,
      fetchImpl: options.fetchImpl,
    });

    try {
      await upClient.ping();
    } catch (error) {
      if (error instanceof LiveApiBlockedError) {
        return c.json({ error: error.message }, 403);
      }
      if (error instanceof UpApiError) {
        if (error.status === 401 || error.status === 403) {
          return c.json(
            { error: "Up rejected this token. Check that it is active and copied in full." },
            401,
          );
        }
        return c.json({ error: redactUpTokens(error.message) }, 502);
      }
      return c.json({ error: "Unable to reach the Up Bank API to verify token." }, 502);
    }

    const payload = { mode: "live" as const, token, remember };
    writeSession(c, payload, encryptionKey, apiBasePath);
    return c.json(toAuthStatus(payload));
  });

  api.post("/auth/mock", async (c) => {
    let rawBody: unknown = {};
    try {
      const text = await c.req.text();
      if (text.trim().length > 0) {
        rawBody = JSON.parse(text);
      }
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }

    const parsed = mockModeSchema.safeParse(rawBody);
    const remember = parsed.success ? parsed.data.remember : true;
    const payload = { mode: "mock" as const, remember };
    writeSession(c, payload, encryptionKey, apiBasePath);
    return c.json(toAuthStatus(payload));
  });

  api.delete("/auth/token", (c) => {
    clearSession(c, apiBasePath);
    return c.json(toAuthStatus(null));
  });

  api.get("/accounts", async (c) => {
    const session = readSession(c, encryptionKey);
    if (!session) {
      return c.json({ error: "Not connected to Up Bank." }, 401);
    }

    if (session.mode === "mock") {
      const body: AccountsResponse = {
        accounts: [...MOCK_ACCOUNTS],
        fetchedAt: new Date().toISOString(),
      };
      return c.json(body);
    }

    const upClient = new UpClient({
      baseUrl: config.upApiBaseUrl,
      token: session.token,
      fetchImpl: options.fetchImpl,
    });

    try {
      const accounts = await upClient.listAccounts();
      const body: AccountsResponse = {
        accounts,
        fetchedAt: new Date().toISOString(),
      };
      return c.json(body);
    } catch (error) {
      if (error instanceof LiveApiBlockedError) {
        return c.json({ error: error.message }, 403);
      }
      if (error instanceof UpApiError) {
        if (error.status === 401 || error.status === 403) {
          return c.json({ error: "Up rejected your token. Open Settings to reconnect." }, 401);
        }
        return c.json({ error: redactUpTokens(error.message) }, 502);
      }
      return c.json({ error: "Unable to load accounts from the Up Bank API." }, 502);
    }
  });

  const app = new Hono();
  app.route(apiBasePath, api);
  return app;
}
