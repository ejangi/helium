import { z } from "zod";
import { normalizeBasePath } from "../shared/basePath.ts";

const UP_TOKEN_PATTERN = /\bup:[a-z0-9:_-]+/gi;
const REAL_UP_TOKEN_PREFIX = /^up:[a-z]+:/i;

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  BASE_PATH: z.string().optional().default(""),
  UP_API_BASE_URL: z.url().default("https://api.up.com.au/api/v1"),
  HELIUM_COOKIE_KEY_PATH: z.string().trim().min(1).default("/data/cookie.key"),
});

export interface AppConfig {
  port: number;
  basePath: string;
  upApiBaseUrl: string;
  cookieKeyPath: string;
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

  if (isTestRuntime(env) && looksLikeRealUpToken(env.UP_API_TOKEN ?? "")) {
    throw new Error("Real Up personal access tokens are forbidden in test runtime");
  }

  return {
    port: parsed.PORT,
    basePath: normalizeBasePath(parsed.BASE_PATH),
    upApiBaseUrl: parsed.UP_API_BASE_URL.replace(/\/+$/, ""),
    cookieKeyPath: parsed.HELIUM_COOKIE_KEY_PATH,
  };
}
