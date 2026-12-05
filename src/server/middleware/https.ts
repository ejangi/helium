import type { Context, MiddlewareHandler } from "hono";
import { isLocalhostName } from "../../shared/basePath.ts";
import type { AppConfig } from "../config.ts";

export function isHttpsRequest(c: Context): boolean {
  const forwardedProto = c.req.header("x-forwarded-proto");
  if (forwardedProto) {
    return forwardedProto.split(",")[0]?.trim().toLowerCase() === "https";
  }
  return c.req.url.startsWith("https://");
}

export function extractRequestHost(c: Context): string {
  const forwardedHost = c.req.header("x-forwarded-host")?.split(",")[0]?.trim();
  if (forwardedHost) {
    return forwardedHost;
  }
  const hostHeader = c.req.header("host")?.trim();
  if (hostHeader) {
    return hostHeader;
  }
  return new URL(c.req.url).host;
}

export function extractHostname(hostWithPort: string): string {
  const trimmed = hostWithPort.trim();
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    return end > 0 ? trimmed.slice(1, end).toLowerCase() : trimmed.toLowerCase();
  }
  const colonIdx = trimmed.lastIndexOf(":");
  return (colonIdx > 0 ? trimmed.slice(0, colonIdx) : trimmed).toLowerCase();
}

export function enforceHttps(config: Pick<AppConfig, "allowInsecureLocalhost">): MiddlewareHandler {
  return async (c, next) => {
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "no-referrer");
    c.header("Cache-Control", "no-store");

    const secure = isHttpsRequest(c);
    if (secure) {
      c.header("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
      await next();
      return;
    }

    const hostname = extractHostname(extractRequestHost(c));
    if (config.allowInsecureLocalhost && isLocalhostName(hostname)) {
      await next();
      return;
    }

    return c.json(
      {
        error:
          "HTTPS (TLS 1.3) is required to access Helium. Serve via HTTPS or localhost in development.",
      },
      426,
    );
  };
}
