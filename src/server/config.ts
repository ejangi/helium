import { z } from "zod";
import type { UpApiMode } from "../shared/health.ts";

const UP_TOKEN_PATTERN = /\bup:[a-z0-9:_-]+/gi;
const REAL_UP_TOKEN_PREFIX = /^up:[a-z]+:/i;

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  UP_API_MODE: z.enum(["mock", "live"]).default("mock"),
  UP_API_TOKEN: z.string().trim().optional().default(""),
  UP_API_BASE_URL: z.url().default("https://api.up.com.au/api/v1"),
});

export interface AppConfig {
  port: number;
  upApiMode: UpApiMode;
  upApiToken: string;
  upApiBaseUrl: string;
}

export function isTestRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === "test" || env.VITEST === "true" || env.HELIUM_TEST_MODE === "true";
}

export function looksLikeRealUpToken(token: string): boolean {
  return REAL_UP_TOKEN_PREFIX.test(token.trim());
}

export function redactUpTokens(value: string): string {
  return value.replace(UP_TOKEN_PATTERN, "[REDACTED_UP_TOKEN]");
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.parse(env);

  if (isTestRuntime(env)) {
    if (parsed.UP_API_MODE === "live") {
      throw new Error("UP_API_MODE=live is forbidden in test runtime");
    }
    if (looksLikeRealUpToken(parsed.UP_API_TOKEN)) {
      throw new Error("Real Up personal access tokens are forbidden in test runtime");
    }
  }

  if (parsed.UP_API_MODE === "live" && parsed.UP_API_TOKEN.length === 0) {
    throw new Error("UP_API_TOKEN is required when UP_API_MODE=live");
  }

  return {
    port: parsed.PORT,
    upApiMode: parsed.UP_API_MODE,
    upApiToken: parsed.UP_API_TOKEN,
    upApiBaseUrl: parsed.UP_API_BASE_URL.replace(/\/+$/, ""),
  };
}
