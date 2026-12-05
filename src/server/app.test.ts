import { describe, expect, it } from "vitest";
import { createApp } from "./app.ts";

describe("GET /api/health", () => {
  it("reports mode and token presence without exposing the token", async () => {
    const secret = "test-secret-do-not-leak";
    const app = createApp({
      port: 3001,
      upApiMode: "mock",
      upApiToken: secret,
      upApiBaseUrl: "http://127.0.0.1:0/blocked",
    });

    const response = await app.request("/api/health");
    expect(response.status).toBe(200);

    const rawBody = await response.text();
    expect(rawBody).not.toContain(secret);
    expect(JSON.parse(rawBody)).toEqual({
      status: "ok",
      upApiMode: "mock",
      tokenConfigured: true,
    });
  });
});
