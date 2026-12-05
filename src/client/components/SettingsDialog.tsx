import { Eye, EyeOff, KeyRound, ShieldCheck, Sparkles, Unplug } from "lucide-react";
import { type FormEvent, useState } from "react";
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
import { Switch } from "@/components/ui/switch";
import { apiPath } from "@/lib/api";
import type { AuthStatus } from "../../shared/auth.ts";

export interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  authStatus: AuthStatus;
  onAuthChange: (next: AuthStatus) => void;
}

export function SettingsDialog({
  open,
  onOpenChange,
  authStatus,
  onAuthChange,
}: SettingsDialogProps) {
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [remember, setRemember] = useState(authStatus.remember);
  const [busyAction, setBusyAction] = useState<"connect" | "mock" | "disconnect" | null>(null);
  const [error, setError] = useState<string | null>(null);

  function resetSensitiveFields(): void {
    setToken("");
    setShowToken(false);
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
        body: JSON.stringify({ token: trimmed, remember }),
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

  async function handleUseDemo(): Promise<void> {
    setBusyAction("mock");
    setError(null);

    try {
      const response = await fetch(apiPath("/api/auth/mock"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ remember: true }),
      });

      const data = (await response.json()) as AuthStatus & { error?: string };
      if (!response.ok) {
        setError(data.error ?? "Unable to switch to demo mode.");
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
      const data = (await response.json()) as AuthStatus;
      resetSensitiveFields();
      onAuthChange(data);
    } catch {
      setError("Unable to disconnect session.");
    } finally {
      setBusyAction(null);
    }
  }

  const isBusy = busyAction !== null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md" showCloseButton={authStatus.configured}>
        <DialogHeader>
          <div className="flex items-center gap-3">
            <HeliumLogo size={36} className="shrink-0" />
            <div>
              <DialogTitle>
                {authStatus.configured ? "Connection Settings" : "Connect Helium to Up Bank"}
              </DialogTitle>
              <DialogDescription className="mt-1">
                {authStatus.configured
                  ? "Update your Up Personal Access Token or switch between live and demo data."
                  : "Enter your Up Personal Access Token or explore with local demo data."}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {authStatus.configured && (
          <div className="flex items-center justify-between rounded-lg border bg-muted/40 px-3 py-2 text-xs">
            <div className="flex items-center gap-2">
              <Badge variant={authStatus.mode === "live" ? "default" : "secondary"}>
                {authStatus.mode === "live" ? "Live Up Bank" : "Demo Mode"}
              </Badge>
              <span className="text-muted-foreground">
                {authStatus.remember ? "Remembered (30 days)" : "Session only"}
              </span>
            </div>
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

          <div className="flex items-start justify-between gap-4 rounded-lg border bg-muted/30 p-3">
            <div className="space-y-0.5">
              <Label htmlFor="remember-token" className="text-xs font-medium">
                Remember across browser restarts
              </Label>
              <p className="text-xs text-muted-foreground">
                {remember
                  ? "Stored for 30 days in an AES-256-GCM encrypted HttpOnly cookie."
                  : "Session-only encrypted HttpOnly cookie — cleared when you close your browser."}
              </p>
            </div>
            <Switch
              id="remember-token"
              checked={remember}
              onCheckedChange={setRemember}
              disabled={isBusy}
            />
          </div>

          <div className="flex items-start gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
            <span>
              Your token is encrypted by the local server and stored in an{" "}
              <code className="text-foreground">HttpOnly</code> cookie — browser scripts cannot read
              it.
            </span>
          </div>

          {error && (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          )}

          <DialogFooter className="sm:justify-between">
            <Button type="button" variant="secondary" disabled={isBusy} onClick={handleUseDemo}>
              <Sparkles className="size-4" />
              {busyAction === "mock" ? "Switching..." : "Use Demo Data"}
            </Button>
            <Button type="submit" disabled={isBusy}>
              <KeyRound className="size-4" />
              {busyAction === "connect" ? "Verifying..." : "Verify & Connect"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
