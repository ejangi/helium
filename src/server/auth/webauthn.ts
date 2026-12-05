import {
  type AuthenticationResponseJSON,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
  type VerifiedAuthenticationResponse,
  type VerifiedRegistrationResponse,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import type { Context } from "hono";
import { isHostAllowed, isLocalhostName } from "../../shared/basePath.ts";
import type { AppConfig } from "../config.ts";
import type { PasskeyRecord } from "../db/store.ts";
import { extractHostname, extractRequestHost, isHttpsRequest } from "../middleware/https.ts";

const IPV4_PATTERN = /^\d{1,3}(\.\d{1,3}){3}$/;

export interface WebAuthnContext {
  rpId: string;
  origin: string;
  expectedOrigins: string[];
}

export interface WebAuthnService {
  createRegistrationOptions(params: {
    rpName: string;
    rpId: string;
    userId: string;
    username: string;
    excludeCredentials?: Array<{ id: string; transports?: string[] }>;
  }): Promise<PublicKeyCredentialCreationOptionsJSON>;

  verifyRegistration(params: {
    response: RegistrationResponseJSON;
    expectedChallenge: string;
    expectedOrigin: string | string[];
    expectedRPID: string;
  }): Promise<VerifiedRegistrationResponse>;

  createAuthenticationOptions(params: {
    rpId: string;
    allowCredentials?: Array<{ id: string; transports?: string[] }>;
  }): Promise<PublicKeyCredentialRequestOptionsJSON>;

  verifyAuthentication(params: {
    response: AuthenticationResponseJSON;
    expectedChallenge: string;
    expectedOrigin: string | string[];
    expectedRPID: string;
    passkey: PasskeyRecord;
  }): Promise<VerifiedAuthenticationResponse>;
}

function isRawIpAddress(hostname: string): boolean {
  return IPV4_PATTERN.test(hostname) || hostname.includes(":");
}

export function resolveWebAuthnContext(c: Context, config: AppConfig): WebAuthnContext | null {
  const hostWithPort = extractRequestHost(c);
  const hostname = extractHostname(hostWithPort);
  const secure = isHttpsRequest(c);

  if (config.rpId && config.expectedOrigins && config.expectedOrigins.length > 0) {
    return {
      rpId: config.rpId,
      origin: config.expectedOrigins[0] ?? "",
      expectedOrigins: config.expectedOrigins,
    };
  }

  if (!isHostAllowed(hostname, config.allowedHosts)) {
    return null;
  }

  // WebAuthn forbids raw IP addresses (including 127.0.0.1) as RP IDs; use localhost in dev.
  const effectiveHostname =
    hostname === "127.0.0.1" && config.allowInsecureLocalhost ? "localhost" : hostname;

  if (isRawIpAddress(effectiveHostname)) {
    return null;
  }

  if (!secure && !(config.allowInsecureLocalhost && isLocalhostName(effectiveHostname))) {
    return null;
  }

  const scheme = secure ? "https" : "http";
  const requestOriginHeader = c.req.header("origin")?.trim().replace(/\/+$/, "");
  const derivedOrigin = `${scheme}://${hostWithPort}`;

  const rpId = config.rpId ?? effectiveHostname;
  const expectedOrigins = config.expectedOrigins ?? [derivedOrigin];

  if (
    requestOriginHeader &&
    !config.expectedOrigins &&
    requestOriginHeader.startsWith(`${scheme}://`)
  ) {
    try {
      const parsedOrigin = new URL(requestOriginHeader);
      const originHostname = extractHostname(parsedOrigin.host);
      if (originHostname === rpId || (originHostname === "localhost" && rpId === "localhost")) {
        return {
          rpId,
          origin: requestOriginHeader,
          expectedOrigins: [requestOriginHeader],
        };
      }
    } catch {
      return null;
    }
  }

  return {
    rpId,
    origin: expectedOrigins[0] ?? derivedOrigin,
    expectedOrigins,
  };
}

export const defaultWebAuthnService: WebAuthnService = {
  createRegistrationOptions({ rpName, rpId, userId, username, excludeCredentials }) {
    return generateRegistrationOptions({
      rpName,
      rpID: rpId,
      userName: username,
      userDisplayName: username,
      userID: new TextEncoder().encode(userId),
      attestationType: "none",
      excludeCredentials,
      authenticatorSelection: {
        residentKey: "required",
        userVerification: "required",
      },
    });
  },

  verifyRegistration({ response, expectedChallenge, expectedOrigin, expectedRPID }) {
    return verifyRegistrationResponse({
      response,
      expectedChallenge,
      expectedOrigin,
      expectedRPID,
      requireUserVerification: true,
    });
  },

  createAuthenticationOptions({ rpId, allowCredentials }) {
    return generateAuthenticationOptions({
      rpID: rpId,
      allowCredentials,
      userVerification: "required",
    });
  },

  verifyAuthentication({ response, expectedChallenge, expectedOrigin, expectedRPID, passkey }) {
    return verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin,
      expectedRPID,
      requireUserVerification: true,
      credential: {
        id: passkey.credentialId,
        publicKey: new Uint8Array(passkey.publicKey),
        counter: passkey.counter,
        transports: passkey.transports as never,
      },
    });
  },
};
