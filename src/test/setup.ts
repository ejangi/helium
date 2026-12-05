import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";
import { looksLikeRealUpToken } from "../server/config.ts";
import { LiveApiBlockedError } from "../server/up/client.ts";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);
const originalFetch = globalThis.fetch;

function extractUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
}

function guardedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const rawUrl = extractUrl(input);
  let parsed: URL;
  try {
    parsed = new URL(rawUrl, "http://localhost");
  } catch {
    throw new LiveApiBlockedError(`unparseable outbound fetch URL in tests: ${rawUrl}`);
  }

  if (!LOCAL_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new LiveApiBlockedError(`outbound network call blocked in tests (${parsed.hostname})`);
  }

  return originalFetch(input, init);
}

function scrubTestEnv(): void {
  process.env.HELIUM_TEST_MODE = "true";
  if (looksLikeRealUpToken(process.env.UP_API_TOKEN ?? "")) {
    process.env.UP_API_TOKEN = "test-token-not-real";
  }
}

scrubTestEnv();
globalThis.fetch = guardedFetch;

beforeEach(() => {
  scrubTestEnv();
  globalThis.fetch = guardedFetch;
});

afterEach(() => {
  if (typeof document !== "undefined") {
    cleanup();
  }
  globalThis.fetch = guardedFetch;
});
