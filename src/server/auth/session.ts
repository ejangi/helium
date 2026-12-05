import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AuthStatus } from "../../shared/auth.ts";
import { type AuthStore, REMEMBER_SESSION_DURATION_MS, type SessionRecord } from "../db/store.ts";
import { isHttpsRequest } from "../middleware/https.ts";

export const SESSION_COOKIE_NAME = "helium_session";
const REMEMBER_MAX_AGE_SECONDS = Math.floor(REMEMBER_SESSION_DURATION_MS / 1000);

export interface AuthenticatedContext {
  token: string;
  session: SessionRecord;
}

export function readSessionToken(c: Context): string | null {
  return getCookie(c, SESSION_COOKIE_NAME) ?? null;
}

export function readAuthenticatedSession(
  c: Context,
  store: AuthStore,
): AuthenticatedContext | null {
  const token = readSessionToken(c);
  if (!token) {
    return null;
  }

  const session = store.getSession(token);
  if (!session) {
    return null;
  }

  return { token, session };
}

export function writeSessionCookie(
  c: Context,
  token: string,
  remember: boolean,
  cookiePath = "/api",
): void {
  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "Strict",
    path: cookiePath,
    secure: isHttpsRequest(c),
    ...(remember ? { maxAge: REMEMBER_MAX_AGE_SECONDS } : {}),
  });
}

export function clearSessionCookie(c: Context, cookiePath = "/api"): void {
  deleteCookie(c, SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "Strict",
    path: cookiePath,
    secure: isHttpsRequest(c),
  });
}

export function buildAuthStatus(session: SessionRecord | null, store?: AuthStore): AuthStatus {
  if (!session) {
    return {
      authenticated: false,
      upConfigured: false,
      recoveryCodesRemaining: 0,
      needsPasskeySetup: false,
    };
  }

  return {
    authenticated: true,
    upConfigured: session.upConfigured,
    recoveryCodesRemaining: store ? store.countRemainingRecoveryCodes(session.userId) : 0,
    needsPasskeySetup: session.viaRecovery,
  };
}
