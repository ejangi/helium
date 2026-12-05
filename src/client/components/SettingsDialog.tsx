import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/browser";
import { browserSupportsWebAuthn, startRegistration, WebAuthnError } from "@simplewebauthn/browser";
import {
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unplug,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { HeliumLogo } from "@/components/HeliumLogo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiPath } from "@/lib/api";
import type { AuthStatus, PasskeySummary } from "../../shared/auth.ts";

export type SettingsTab = "up" | "security";

export interface SettingsDialogProps {
  open: boolean;
  initialTab?: SettingsTab;
  onOpenChange: (open: boolean) => void;
  authStatus: AuthStatus;
  onAuthChange: (next: AuthStatus) => void;
  onRecoveryCodesGenerated: (codes: string[], remaining: number) => void;
}

export function SettingsDialog({
  open,
  initialTab = "up",
  onOpenChange,
  authStatus,
  onAuthChange,
  onRecoveryCodesGenerated,
}: SettingsDialogProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [busyAction, setBusyAction] = useState<
    "connect" | "disconnect" | "add-passkey" | "regenerate" | string | null
  >(null);
  const [error, setError] = useState<string | null>(null);

  const [passkeys, setPasskeys] = useState<PasskeySummary[]>([]);
  const [passkeysLoading, setPasskeysLoading] = useState(false);
  const [newPasskeyName, setNewPasskeyName] = useState("");

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  const loadPasskeys = useCallback(async () => {
    if (!authStatus.authenticated) {
      return;
    }
    setPasskeysLoading(true);
    try {
      const response = await fetch(apiPath("/api/auth/passkeys"));
      if (response.ok) {
        const payload = (await response.json()) as { passkeys: PasskeySummary[] };
        setPasskeys(payload.passkeys);
      }
    } finally {
      setPasskeysLoading(false);
    }
  }, [authStatus.authenticated]);

  useEffect(() => {
    if (open && activeTab === "security") {
      void loadPasskeys();
    }
  }, [open, activeTab, loadPasskeys]);

  function resetSensitiveFields(): void {
    setToken("");
    setShowToken(false);
    setNewPasskeyName("");
    setError(null);
  }

  function handleOpenChange(nextOpen: boolean): void {
    if (!nextOpen) {
      resetSensitiveFields();
    }
    onOpenChange(nextOpen);
  }

  async function handleConnect(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const trimmed = token.trim();
    if (!trimmed) {
      setError("Paste your Up Personal Access Token first.");
      return;
    }

    setBusyAction("connect");
    setError(null);

    try {
      const response = await fetch(apiPath("/api/auth/token"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: trimmed }),
      });

      const data = (await response.json()) as AuthStatus & { error?: string };
      if (!response.ok) {
        setError(data.error ?? `Failed to verify token (${response.status})`);
        return;
      }

      resetSensitiveFields();
      onAuthChange(data);
      onOpenChange(false);
    } catch {
      setError("Unable to reach Helium API.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDisconnect(): Promise<void> {
    setBusyAction("disconnect");
    setError(null);

    try {
      const response = await fetch(apiPath("/api/auth/token"), { method: "DELETE" });
      const data = (await response.json()) as AuthStatus & { error?: string };
      if (!response.ok) {
        setError(data.error ?? "Unable to remove Up token.");
        return;
      }
      resetSensitiveFields();
      onAuthChange(data);
    } catch {
      setError("Unable to reach Helium API.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAddPasskey(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!browserSupportsWebAuthn()) {
      setError("Passkeys are not supported in this browser context.");
      return;
    }

    setBusyAction("add-passkey");
    setError(null);

    try {
      const optionsRes = await fetch(apiPath("/api/auth/passkeys/options"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const optionsPayload = (await optionsRes.json()) as {
        challengeId?: string;
        options?: PublicKeyCredentialCreationOptionsJSON;
        error?: string;
      };
      if (!optionsRes.ok || !optionsPayload.challengeId || !optionsPayload.options) {
        setError(optionsPayload.error ?? "Unable to start passkey registration.");
        return;
      }

      const attestation = await startRegistration({ optionsJSON: optionsPayload.options });

      const trimmedName = newPasskeyName.trim();
      const verifyRes = await fetch(apiPath("/api/auth/passkeys/verify"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challengeId: optionsPayload.challengeId,
          response: attestation,
          ...(trimmedName ? { passkeyName: trimmedName } : {}),
        }),
      });
      const verifyPayload = (await verifyRes.json()) as {
        passkey?: PasskeySummary;
        status?: AuthStatus;
        error?: string;
      };
      if (!verifyRes.ok || !verifyPayload.passkey || !verifyPayload.status) {
        setError(verifyPayload.error ?? "Failed to add passkey.");
        return;
      }

      setNewPasskeyName("");
      setPasskeys((prev) => [...prev, verifyPayload.passkey as PasskeySummary]);
      onAuthChange(verifyPayload.status);
    } catch (err: unknown) {
      if (err instanceof WebAuthnError && err.code === "ERROR_CEREMONY_ABORTED") {
        setError("Passkey prompt was cancelled.");
      } else {
        setError(err instanceof Error ? err.message : "Unable to add passkey.");
      }
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDeletePasskey(credentialId: string): Promise<void> {
    setBusyAction(credentialId);
    setError(null);

    try {
      const response = await fetch(
        apiPath(`/api/auth/passkeys/${encodeURIComponent(credentialId)}`),
        { method: "DELETE" },
      );
      const payload = (await response.json()) as { deleted?: boolean; error?: string };
      if (!response.ok) {
        setError(payload.error ?? "Unable to remove passkey.");
        return;
      }
      setPasskeys((prev) => prev.filter((item) => item.id !== credentialId));
    } catch {
      setError("Unable to reach Helium API.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRegenerateCodes(): Promise<void> {
    setBusyAction("regenerate");
    setError(null);

    try {
      const response = await fetch(apiPath("/api/auth/recovery-codes/regenerate"), {
        method: "POST",
      });
      const payload = (await response.json()) as {
        recoveryCodes?: string[];
        recoveryCodesRemaining?: number;
        error?: string;
      };
      if (!response.ok || !payload.recoveryCodes) {
        setError(payload.error ?? "Unable to regenerate recovery codes.");
        return;
      }
      onOpenChange(false);
      onRecoveryCodesGenerated(
        payload.recoveryCodes,
        payload.recoveryCodesRemaining ?? payload.recoveryCodes.length,
      );
    } catch {
      setError("Unable to reach Helium API.");
    } finally {
      setBusyAction(null);
    }
  }

  const isBusy = busyAction !== null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg" showCloseButton={true}>
        <DialogHeader>
          <div className="flex items-center gap-3">
            <HeliumLogo size={36} className="shrink-0" />
            <div>
              <DialogTitle>
                {authStatus.upConfigured ? "Settings" : "Connect Helium to Up Bank"}
              </DialogTitle>
              <DialogDescription className="mt-1">
                Manage your Up Personal Access Token, passkeys, and recovery codes.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
          <Button
            type="button"
            variant={activeTab === "up" ? "default" : "ghost"}
            size="sm"
            disabled={isBusy}
            onClick={() => {
              setActiveTab("up");
              setError(null);
            }}
          >
            <KeyRound className="size-3.5" />
            Up Bank Token
          </Button>
          <Button
            type="button"
            variant={activeTab === "security" ? "default" : "ghost"}
            size="sm"
            disabled={isBusy}
            onClick={() => {
              setActiveTab("security");
              setError(null);
            }}
          >
            <Fingerprint className="size-3.5" />
            Passkeys &amp; Recovery
          </Button>
        </div>

        {activeTab === "up" ? (
          <div className="space-y-4">
            {authStatus.upConfigured && (
              <div className="flex items-center justify-between rounded-lg border bg-muted/40 px-3 py-2 text-xs">
                <Badge variant="default">Connected</Badge>
                <Button
                  type="button"
                  variant="destructive"
                  size="xs"
                  disabled={isBusy}
                  onClick={handleDisconnect}
                >
                  <Unplug className="size-3" />
                  Disconnect
                </Button>
              </div>
            )}

            <form onSubmit={handleConnect} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="up-token">Up Personal Access Token</Label>
                <div className="relative flex items-center">
                  <Input
                    id="up-token"
                    type={showToken ? "text" : "password"}
                    value={token}
                    onChange={(event) => setToken(event.target.value)}
                    placeholder="up:yeah:..."
                    autoComplete="off"
                    spellCheck={false}
                    disabled={isBusy}
                    className="pr-10 font-mono text-xs"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => setShowToken((prev) => !prev)}
                    aria-label={showToken ? "Hide token" : "Show token"}
                    className="absolute right-1.5"
                  >
                    {showToken ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  In the Up app: <strong>Up tab → Data sharing → Personal Access Token</strong>.
                </p>
              </div>

              <div className="flex items-start gap-2 text-xs text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
                <span>
                  Encrypted server-side with a per-user AES-256-GCM key bound to your account ID.
                  Other users and browser scripts can never read your token.
                </span>
              </div>

              {error && (
                <p className="text-xs text-destructive" role="alert">
                  {error}
                </p>
              )}

              <DialogFooter>
                <Button type="submit" disabled={isBusy}>
                  <KeyRound className="size-4" />
                  {busyAction === "connect"
                    ? "Verifying..."
                    : authStatus.upConfigured
                      ? "Update Token"
                      : "Verify & Connect"}
                </Button>
              </DialogFooter>
            </form>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-medium">Registered Passkeys</h3>
                <span className="text-xs text-muted-foreground">{passkeys.length} active</span>
              </div>

              {passkeysLoading ? (
                <p className="text-xs text-muted-foreground">Loading passkeys...</p>
              ) : (
                <div className="space-y-2">
                  {passkeys.map((pk) => (
                    <div
                      key={pk.id}
                      className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-medium">{pk.name}</span>
                          {pk.backedUp && <Badge variant="secondary">Synced</Badge>}
                        </div>
                        <p className="text-muted-foreground">
                          Added {new Date(pk.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        disabled={isBusy || passkeys.length <= 1}
                        onClick={() => void handleDeletePasskey(pk.id)}
                        aria-label={`Remove ${pk.name}`}
                        title={
                          passkeys.length <= 1
                            ? "Add another passkey before removing your last one"
                            : `Remove ${pk.name}`
                        }
                      >
                        <Trash2 className="size-3.5 text-destructive" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={handleAddPasskey} className="flex gap-2 pt-1">
                <Input
                  type="text"
                  value={newPasskeyName}
                  onChange={(event) => setNewPasskeyName(event.target.value)}
                  placeholder="New passkey label (e.g. iPhone)"
                  disabled={isBusy}
                  className="text-xs"
                />
                <Button type="submit" size="sm" variant="outline" disabled={isBusy}>
                  <Plus className="size-3.5" />
                  {busyAction === "add-passkey" ? "Adding..." : "Add Passkey"}
                </Button>
              </form>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/30 p-3 text-xs">
              <div>
                <p className="font-medium">Recovery Codes</p>
                <p className="text-muted-foreground">
                  {authStatus.recoveryCodesRemaining} unused code
                  {authStatus.recoveryCodesRemaining === 1 ? "" : "s"} remaining.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isBusy}
                onClick={() => void handleRegenerateCodes()}
              >
                <RefreshCw className="size-3.5" />
                {busyAction === "regenerate" ? "Generating..." : "Regenerate"}
              </Button>
            </div>

            {error && (
              <p className="text-xs text-destructive" role="alert">
                {error}
              </p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
