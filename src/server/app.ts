import { Hono } from "hono";
import { z } from "zod";
import type { HealthResponse } from "../shared/health.ts";
import { loadOrCreateEncryptionKey } from "./auth/crypto.ts";
import { clearSession, readSession, toAuthStatus, writeSession } from "./auth/session.ts";
import { type AppConfig, redactUpTokens } from "./config.ts";
import { csrfGuard } from "./middleware/csrf.ts";
import { LiveApiBlockedError, UpApiError, UpClient } from "./up/client.ts";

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
  const app = new Hono();
  const encryptionKey = options.encryptionKey ?? loadOrCreateEncryptionKey(config.cookieKeyPath);

  app.use("/api/*", csrfGuard);

  app.get("/api/health", (c) => {
    const session = readSession(c, encryptionKey);
    const body: HealthResponse = {
      status: "ok",
      upApiMode: session ? session.mode : "unconfigured",
      tokenConfigured: session?.mode === "live",
    };
    return c.json(body);
  });

  app.get("/api/auth/status", (c) => {
    const session = readSession(c, encryptionKey);
    return c.json(toAuthStatus(session));
  });

  app.post("/api/auth/token", async (c) => {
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
    writeSession(c, payload, encryptionKey);
    return c.json(toAuthStatus(payload));
  });

  app.post("/api/auth/mock", async (c) => {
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
    writeSession(c, payload, encryptionKey);
    return c.json(toAuthStatus(payload));
  });

  app.delete("/api/auth/token", (c) => {
    clearSession(c);
    return c.json(toAuthStatus(null));
  });

  return app;
}
