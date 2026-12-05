import { Hono } from "hono";
import type { HealthResponse } from "../shared/health.ts";
import type { AppConfig } from "./config.ts";

export function createApp(config: AppConfig): Hono {
  const app = new Hono();

  app.get("/api/health", (c) => {
    const body: HealthResponse = {
      status: "ok",
      upApiMode: config.upApiMode,
      tokenConfigured: config.upApiToken.length > 0,
    };
    return c.json(body);
  });

  return app;
}
