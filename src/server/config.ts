import { z } from "zod";
import { normalizeBasePath, resolveAllowedHosts } from "../shared/basePath.ts";

const UP_TOKEN_PATTERN = /\bup:[a-z0-9:_-]+/gi;
const REAL_UP_TOKEN_PREFIX = /^up:[a-z]+:/i;

const optionalTrimmedString = z
  .string()
  .optional()
  .transform((value) => {
    const trimmed = value?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : undefined;
  });

const envSchema = z.object({
  NODE_ENV: z.string().optional().default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  BASE_PATH: z.string().optional().default(""),
  ALLOWED_HOSTS: z.string().optional().default(""),
  UP_API_BASE_URL: z.url().default("https://api.up.com.au/api/v1"),
  HELIUM_MASTER_KEY_PATH: optionalTrimmedString,
  HELIUM_COOKIE_KEY_PATH: optionalTrimmedString,
  HELIUM_DB_PATH: z.string().trim().min(1).default("/data/helium.db"),
  HELIUM_RP_NAME: z.string().trim().min(1).default("Helium"),
  HELIUM_RP_ID: optionalTrimmedString,
  HELIUM_ORIGINS: optionalTrimmedString,
  TLS_CERT_PATH: optionalTrimmedString,
  TLS_KEY_PATH: optionalTrimmedString,
  ALLOW_INSECURE_LOCALHOST: optionalTrimmedString,
});

export interface AppConfig {
  port: number;
  basePath: string;
  allowedHosts: string[] | true;
  upApiBaseUrl: string;
  masterKeyPath: string;
  dbPath: string;
  rpName: string;
  rpId?: string;
  expectedOrigins?: string[];
  tlsCertPath?: string;
  tlsKeyPath?: string;
  allowInsecureLocalhost: boolean;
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

function parseBooleanFlag(raw: string | undefined, defaultValue: boolean): boolean {
  if (raw === undefined) {
    return defaultValue;
  }
  const normalized = raw.toLowerCase();
  if (normalized === "true" || normalized === "1") {
    return true;
  }
  if (normalized === "false" || normalized === "0") {
    return false;
  }
  throw new Error(`Invalid boolean flag "${raw}"`);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.parse(env);

  if (isTestRuntime(env) && looksLikeRealUpToken(env.UP_API_TOKEN ?? "")) {
    throw new Error("Real Up personal access tokens are forbidden in test runtime");
  }

  if (Boolean(parsed.TLS_CERT_PATH) !== Boolean(parsed.TLS_KEY_PATH)) {
    throw new Error("Both TLS_CERT_PATH and TLS_KEY_PATH must be set together");
  }

  const expectedOrigins = parsed.HELIUM_ORIGINS
    ? parsed.HELIUM_ORIGINS.split(",")
        .map((entry) => entry.trim().replace(/\/+$/, ""))
        .filter(Boolean)
    : undefined;

  return {
    port: parsed.PORT,
    basePath: normalizeBasePath(parsed.BASE_PATH),
    allowedHosts: resolveAllowedHosts(parsed.ALLOWED_HOSTS),
    upApiBaseUrl: parsed.UP_API_BASE_URL.replace(/\/+$/, ""),
    masterKeyPath:
      parsed.HELIUM_MASTER_KEY_PATH ?? parsed.HELIUM_COOKIE_KEY_PATH ?? "/data/master.key",
    dbPath: parsed.HELIUM_DB_PATH,
    rpName: parsed.HELIUM_RP_NAME,
    rpId: parsed.HELIUM_RP_ID,
    expectedOrigins,
    tlsCertPath: parsed.TLS_CERT_PATH,
    tlsKeyPath: parsed.TLS_KEY_PATH,
    allowInsecureLocalhost: parseBooleanFlag(
      parsed.ALLOW_INSECURE_LOCALHOST,
      parsed.NODE_ENV !== "production",
    ),
  };
}
