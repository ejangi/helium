import type { MiddlewareHandler } from "hono";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export const csrfGuard: MiddlewareHandler = async (c, next) => {
  if (!MUTATING_METHODS.has(c.req.method.toUpperCase())) {
    return next();
  }

  const fetchSite = c.req.header("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return c.json({ error: "Cross-site request blocked" }, 403);
  }

  const origin = c.req.header("origin");
  if (origin) {
    const requestHost = c.req.header("host") ?? new URL(c.req.url).host;
    const forwardedHost = c.req.header("x-forwarded-host")?.split(",")[0]?.trim();
    let originHost: string;
    try {
      originHost = new URL(origin).host;
    } catch {
      return c.json({ error: "Invalid Origin header" }, 403);
    }

    if (originHost !== requestHost && originHost !== forwardedHost) {
      return c.json({ error: "Origin mismatch" }, 403);
    }
  }

  return next();
};
