import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  WebAuthnError,
} from "@simplewebauthn/browser";
import { Fingerprint, UserPlus } from "lucide-react";
import { type FormEvent, useState } from "react";
import { HeliumLogo } from "@/components/HeliumLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { apiPath } from "@/lib/api";
import type { AuthStatus } from "../../shared/auth.ts";

export interface AuthScreenProps {
  onAuthenticated: (status: AuthStatus, recoveryCodes?: string[]) => void;
}

function formatPasskeyError(error: unknown, fallback: string): string {
  if (error instanceof WebAuthnError) {
    if (error.code === "ERROR_CEREMONY_ABORTED" || error.name === "NotAllowedError") {
      return "Passkey prompt cancelled.";
    }
    return error.message;
  }
  if (error instanceof DOMException && error.name === "NotAllowedError") {
    return "Passkey prompt cancelled.";
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<"passkey" | "recover">("passkey");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [busy, setBusy] = useState<"signin" | "register" | "recover" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const supportsPasskeys = browserSupportsWebAuthn();

  async function handleSignIn(): Promise<void> {
    if (!supportsPasskeys) {
      setError("Passkeys require HTTPS.");
      return;
    }

    setBusy("signin");
    setError(null);

    try {
      const optionsRes = await fetch(apiPath("/api/auth/login/options"), { method: "POST" });
      const optionsPayload = (await optionsRes.json()) as {
        challengeId?: string;
        options?: PublicKeyCredentialRequestOptionsJSON;
        error?: string;
      };
      if (!optionsRes.ok || !optionsPayload.challengeId || !optionsPayload.options) {
        setError(optionsPayload.error ?? "Unable to sign in.");
        return;
      }

      const assertion = await startAuthentication({ optionsJSON: optionsPayload.options });

      const verifyRes = await fetch(apiPath("/api/auth/login/verify"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challengeId: optionsPayload.challengeId,
          response: assertion,
          remember: true,
        }),
      });
      const verifyPayload = (await verifyRes.json()) as AuthStatus & { error?: string };
      if (!verifyRes.ok) {
        setError(verifyPayload.error ?? "Passkey sign-in failed.");
        return;
      }

      onAuthenticated(verifyPayload);
    } catch (err: unknown) {
      setError(formatPasskeyError(err, "Unable to sign in."));
    } finally {
      setBusy(null);
    }
  }

  async function handleRegister(): Promise<void> {
    if (!supportsPasskeys) {
      setError("Passkeys require HTTPS.");
      return;
    }

    setBusy("register");
    setError(null);

    try {
      const optionsRes = await fetch(apiPath("/api/auth/register/options"), { method: "POST" });
      const optionsPayload = (await optionsRes.json()) as {
        challengeId?: string;
        options?: PublicKeyCredentialCreationOptionsJSON;
        error?: string;
      };
      if (!optionsRes.ok || !optionsPayload.challengeId || !optionsPayload.options) {
        setError(optionsPayload.error ?? "Unable to create account.");
        return;
      }

      const attestation = await startRegistration({ optionsJSON: optionsPayload.options });

      const verifyRes = await fetch(apiPath("/api/auth/register/verify"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challengeId: optionsPayload.challengeId,
          response: attestation,
          remember: true,
        }),
      });
      const verifyPayload = (await verifyRes.json()) as {
        status?: AuthStatus;
        recoveryCodes?: string[];
        error?: string;
      };
      if (!verifyRes.ok || !verifyPayload.status) {
        setError(verifyPayload.error ?? "Account creation failed.");
        return;
      }

      onAuthenticated(verifyPayload.status, verifyPayload.recoveryCodes);
    } catch (err: unknown) {
      setError(formatPasskeyError(err, "Unable to create account."));
    } finally {
      setBusy(null);
    }
  }

  async function handleRecover(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const trimmed = recoveryCode.trim();
    if (!trimmed) {
      setError("Enter a recovery code.");
      return;
    }

    setBusy("recover");
    setError(null);

    try {
      const response = await fetch(apiPath("/api/auth/recover"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: trimmed }),
      });
      const payload = (await response.json()) as AuthStatus & { error?: string };
      if (!response.ok) {
        setError(payload.error ?? "Invalid recovery code.");
        return;
      }

      setRecoveryCode("");
      onAuthenticated(payload);
    } catch {
      setError("Unable to reach Helium API.");
    } finally {
      setBusy(null);
    }
  }

  const isBusy = busy !== null;

  return (
    <main className="relative mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4 py-10">
      <div className="absolute top-6 right-4">
        <ThemeToggle />
      </div>

      <div className="mb-6 flex flex-col items-center gap-3 text-center">
        <HeliumLogo size={56} />
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Helium</h1>
          <p className="text-sm text-muted-foreground">Up Bank</p>
        </div>
      </div>

      <Card>
        <CardContent className="space-y-3 pt-6">
          {!supportsPasskeys && mode === "passkey" && (
            <p className="text-center text-xs text-destructive">
              Passkeys require HTTPS in a supported browser.
            </p>
          )}

          {mode === "passkey" ? (
            <>
              <Button
                type="button"
                className="w-full"
                disabled={isBusy || !supportsPasskeys}
                onClick={() => void handleSignIn()}
              >
                <Fingerprint className="size-4" />
                {busy === "signin" ? "Waiting for passkey..." : "Sign in with Passkey"}
              </Button>

              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={isBusy || !supportsPasskeys}
                onClick={() => void handleRegister()}
              >
                <UserPlus className="size-4" />
                {busy === "register" ? "Creating passkey..." : "Create Account"}
              </Button>

              {error && (
                <p className="text-center text-xs text-destructive" role="alert">
                  {error}
                </p>
              )}

              <div className="pt-1 text-center">
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => {
                    setMode("recover");
                    setError(null);
                  }}
                >
                  Use a recovery code
                </Button>
              </div>
            </>
          ) : (
            <form onSubmit={handleRecover} className="space-y-3">
              <Input
                id="recover-code"
                type="text"
                aria-label="Recovery code"
                value={recoveryCode}
                onChange={(event) => setRecoveryCode(event.target.value)}
                placeholder="XXXX-XXXX-XXXX-XXXX"
                autoComplete="off"
                spellCheck={false}
                disabled={isBusy}
                className="text-center font-mono uppercase"
                required
              />

              {error && (
                <p className="text-center text-xs text-destructive" role="alert">
                  {error}
                </p>
              )}

              <Button type="submit" className="w-full" disabled={isBusy}>
                {busy === "recover" ? "Verifying..." : "Sign in"}
              </Button>

              <div className="text-center">
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => {
                    setMode("passkey");
                    setRecoveryCode("");
                    setError(null);
                  }}
                >
                  Back
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
