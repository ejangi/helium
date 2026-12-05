import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import type { AuthStatus } from "../../shared/auth.ts";
import { decryptValue, encryptValue } from "./crypto.ts";

export const SESSION_COOKIE_NAME = "helium_up_session";
const REMEMBER_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

const sessionPayloadSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("live"),
    token: z.string().min(1),
    remember: z.boolean(),
  }),
  z.object({
    mode: z.literal("mock"),
    remember: z.boolean(),
  }),
]);

export type SessionPayload = z.infer<typeof sessionPayloadSchema>;

function isSecureRequest(c: Context): boolean {
  const forwardedProto = c.req.header("x-forwarded-proto");
  if (forwardedProto) {
    return forwardedProto.split(",")[0]?.trim().toLowerCase() === "https";
  }
  return c.req.url.startsWith("https://");
}

export function readSession(c: Context, key: Buffer): SessionPayload | null {
  const raw = getCookie(c, SESSION_COOKIE_NAME);
  if (!raw) {
    return null;
  }

  const decrypted = decryptValue(raw, key);
  if (!decrypted) {
    return null;
  }

  try {
    const parsed = sessionPayloadSchema.safeParse(JSON.parse(decrypted));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function writeSession(
  c: Context,
  payload: SessionPayload,
  key: Buffer,
  cookiePath = "/api",
): void {
  const sealed = encryptValue(JSON.stringify(payload), key);
  setCookie(c, SESSION_COOKIE_NAME, sealed, {
    httpOnly: true,
    sameSite: "Strict",
    path: cookiePath,
    secure: isSecureRequest(c),
    ...(payload.remember ? { maxAge: REMEMBER_MAX_AGE_SECONDS } : {}),
  });
}

export function clearSession(c: Context, cookiePath = "/api"): void {
  deleteCookie(c, SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "Strict",
    path: cookiePath,
    secure: isSecureRequest(c),
  });
}

export function toAuthStatus(session: SessionPayload | null): AuthStatus {
  if (!session) {
    return { configured: false, mode: null, remember: false };
  }
  return {
    configured: true,
    mode: session.mode,
    remember: session.remember,
  };
}
