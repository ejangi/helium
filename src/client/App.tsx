import { KeyRound, LogOut, RefreshCw, Settings, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AccountsView } from "@/components/AccountsView";
import { AuthScreen } from "@/components/AuthScreen";
import { HeliumLogo } from "@/components/HeliumLogo";
import { RecoveryCodesDialog } from "@/components/RecoveryCodesDialog";
import { SettingsDialog, type SettingsTab } from "@/components/SettingsDialog";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { apiPath } from "@/lib/api";
import type { Account, AccountsResponse } from "../shared/accounts.ts";
import type { AuthStatus } from "../shared/auth.ts";

const INITIAL_AUTH: AuthStatus = {
  authenticated: false,
  upConfigured: false,
  recoveryCodesRemaining: 0,
  needsPasskeySetup: false,
};

interface AccountsError {
  message: string;
  isAuthError: boolean;
}

export function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus>(INITIAL_AUTH);
  const [authLoaded, setAuthLoaded] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("up");
  const [pendingRecoveryCodes, setPendingRecoveryCodes] = useState<string[] | null>(null);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [accountsRefreshing, setAccountsRefreshing] = useState(false);
  const [accountsError, setAccountsError] = useState<AccountsError | null>(null);
  const [accountsTrigger, setAccountsTrigger] = useState({ seq: 0, silent: false });

  const openSettings = useCallback((tab: SettingsTab = "up") => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  }, []);

  const loadStatus = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(apiPath("/api/auth/status"), { signal });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error ?? `Status check failed (${response.status})`);
      }
      const data = (await response.json()) as AuthStatus;
      setAuthStatus(data);
      setAuthError(null);
      if (data.authenticated && !data.upConfigured) {
        setSettingsTab(data.needsPasskeySetup ? "security" : "up");
        setSettingsOpen(true);
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setAuthError(err instanceof Error ? err.message : "Unable to reach Helium API");
    } finally {
      setAuthLoaded(true);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadStatus(controller.signal);
    return () => controller.abort();
  }, [loadStatus]);

  useEffect(() => {
    if (!authStatus.authenticated || !authStatus.upConfigured) {
      setAccounts([]);
      setFetchedAt(null);
      setAccountsError(null);
      setAccountsLoading(false);
      setAccountsRefreshing(false);
      return;
    }

    const controller = new AbortController();
    const { silent, seq } = accountsTrigger;
    if (silent && seq > 0) {
      setAccountsRefreshing(true);
    } else {
      setAccountsLoading(true);
    }

    async function loadAccounts() {
      try {
        const response = await fetch(apiPath("/api/accounts"), { signal: controller.signal });
        const payload = (await response.json()) as AccountsResponse & { error?: string };
        if (!response.ok) {
          setAccountsError({
            message: payload.error ?? `Failed to load accounts (${response.status})`,
            isAuthError: response.status === 401,
          });
          return;
        }
        setAccounts(payload.accounts);
        setFetchedAt(payload.fetchedAt);
        setAccountsError(null);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setAccountsError({
          message: err instanceof Error ? err.message : "Unable to load accounts.",
          isAuthError: false,
        });
      } finally {
        if (!controller.signal.aborted) {
          setAccountsLoading(false);
          setAccountsRefreshing(false);
        }
      }
    }

    void loadAccounts();
    return () => controller.abort();
  }, [authStatus.authenticated, authStatus.upConfigured, accountsTrigger]);

  function handleAuthenticated(next: AuthStatus, recoveryCodes?: string[]): void {
    setAuthStatus(next);
    setAuthError(null);
    setAccounts([]);
    setFetchedAt(null);
    setAccountsError(null);
    setAccountsTrigger((prev) => ({ seq: prev.seq + 1, silent: false }));

    if (recoveryCodes && recoveryCodes.length > 0) {
      setPendingRecoveryCodes(recoveryCodes);
      return;
    }

    if (next.authenticated && !next.upConfigured) {
      openSettings(next.needsPasskeySetup ? "security" : "up");
    }
  }

  function handleRecoveryCodesAcknowledged(): void {
    setPendingRecoveryCodes(null);
    if (authStatus.authenticated && !authStatus.upConfigured) {
      openSettings("up");
    }
  }

  function handleAuthChange(next: AuthStatus): void {
    const tokenChanged = authStatus.upConfigured !== next.upConfigured;
    if (tokenChanged) {
      setAccounts([]);
      setFetchedAt(null);
    }
    setAccountsError(null);
    setAuthStatus(next);
    if (next.authenticated && next.upConfigured) {
      setAccountsTrigger((prev) => ({ seq: prev.seq + 1, silent: !tokenChanged }));
    }
  }

  async function handleSignOut(): Promise<void> {
    try {
      await fetch(apiPath("/api/auth/logout"), { method: "POST" });
    } finally {
      setSettingsOpen(false);
      setPendingRecoveryCodes(null);
      setAccounts([]);
      setFetchedAt(null);
      setAccountsError(null);
      setAuthStatus(INITIAL_AUTH);
    }
  }

  function handleRefresh(): void {
    setAccountsTrigger((prev) => ({ seq: prev.seq + 1, silent: true }));
  }

  if (authError) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
        <Card role="alert">
          <CardHeader>
            <CardTitle className="text-destructive">Connection Error</CardTitle>
            <CardDescription>{authError}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button type="button" variant="outline" size="sm" onClick={() => void loadStatus()}>
              <RefreshCw className="size-3.5" />
              Retry
            </Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (!authLoaded) {
    return (
      <main className="mx-auto flex min-h-screen max-w-4xl items-center justify-center px-4">
        <p className="text-sm text-muted-foreground">Checking session...</p>
      </main>
    );
  }

  if (!authStatus.authenticated) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  const isBusyLoadingAccounts = accountsLoading || accountsRefreshing;

  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10">
      <header className="flex items-center justify-between gap-4 border-b pb-6">
        <div className="flex items-center gap-3.5">
          <HeliumLogo size={44} className="shrink-0" />
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight">Helium</h1>
              {authStatus.upConfigured && (
                <Badge variant="default" className="text-[11px]">
                  Connected
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground">Up Bank Accounts</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {authStatus.upConfigured && (
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={handleRefresh}
              disabled={isBusyLoadingAccounts}
              aria-label="Refresh accounts"
              title="Refresh accounts"
            >
              <RefreshCw className={`size-4 ${isBusyLoadingAccounts ? "animate-spin" : ""}`} />
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => openSettings("up")}
            aria-label="Settings"
            title="Settings"
          >
            <Settings className="size-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => void handleSignOut()}
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="size-4" />
          </Button>
          <ThemeToggle />
        </div>
      </header>

      {authStatus.needsPasskeySetup && (
        <Card className="border-primary/40 bg-primary/5" role="status">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="size-4 shrink-0 text-primary" />
              <span>
                You signed in using a one-time recovery code. Register a new passkey now to keep
                your account accessible.
              </span>
            </div>
            <Button type="button" size="sm" onClick={() => openSettings("security")}>
              Add Passkey
            </Button>
          </CardContent>
        </Card>
      )}

      {authStatus.upConfigured ? (
        <AccountsView
          accounts={accounts}
          fetchedAt={fetchedAt}
          loading={accountsLoading}
          refreshing={accountsRefreshing}
          error={accountsError}
          onRetry={handleRefresh}
          onOpenSettings={() => openSettings("up")}
        />
      ) : (
        <Card className="mx-auto my-auto max-w-md">
          <CardHeader>
            <CardTitle>Connect to Up Bank</CardTitle>
            <CardDescription>
              Add your Up Personal Access Token in Settings to load your accounts securely.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button type="button" onClick={() => openSettings("up")}>
              <KeyRound className="size-4" />
              Add Personal Access Token
            </Button>
          </CardContent>
        </Card>
      )}

      <SettingsDialog
        open={settingsOpen}
        initialTab={settingsTab}
        onOpenChange={setSettingsOpen}
        authStatus={authStatus}
        onAuthChange={handleAuthChange}
        onRecoveryCodesGenerated={(codes, remaining) => {
          setAuthStatus((prev) => ({ ...prev, recoveryCodesRemaining: remaining }));
          setPendingRecoveryCodes(codes);
        }}
      />

      <RecoveryCodesDialog
        codes={pendingRecoveryCodes}
        onAcknowledge={handleRecoveryCodesAcknowledged}
      />
    </main>
  );
}
