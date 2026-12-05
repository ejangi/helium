import { KeyRound, RefreshCw, Settings } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AccountsView } from "@/components/AccountsView";
import { HeliumLogo } from "@/components/HeliumLogo";
import { SettingsDialog } from "@/components/SettingsDialog";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { apiPath } from "@/lib/api";
import type { Account, AccountsResponse } from "../shared/accounts.ts";
import type { AuthStatus } from "../shared/auth.ts";

const INITIAL_AUTH: AuthStatus = {
  configured: false,
  mode: null,
  remember: false,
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

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [accountsRefreshing, setAccountsRefreshing] = useState(false);
  const [accountsError, setAccountsError] = useState<AccountsError | null>(null);
  const [accountsTrigger, setAccountsTrigger] = useState({ seq: 0, silent: false });

  const loadStatus = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(apiPath("/api/auth/status"), { signal });
      if (!response.ok) {
        throw new Error(`Status check failed (${response.status})`);
      }
      const data = (await response.json()) as AuthStatus;
      setAuthStatus(data);
      setAuthError(null);
      if (!data.configured) {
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
    if (!authStatus.configured) {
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
  }, [authStatus.configured, accountsTrigger]);

  function handleAuthChange(next: AuthStatus): void {
    const switchingSource =
      authStatus.mode !== next.mode || authStatus.configured !== next.configured;
    if (switchingSource) {
      setAccounts([]);
      setFetchedAt(null);
    }
    setAccountsError(null);
    setAuthStatus(next);
    setAccountsTrigger((prev) => ({ seq: prev.seq + 1, silent: !switchingSource }));
  }

  function handleRefresh(): void {
    setAccountsTrigger((prev) => ({ seq: prev.seq + 1, silent: true }));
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
              {authLoaded && authStatus.configured && (
                <Badge
                  variant={authStatus.mode === "live" ? "default" : "secondary"}
                  className="text-[11px]"
                >
                  {authStatus.mode === "live" ? "Live" : "Demo"}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground">Up Bank Accounts</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {authStatus.configured && (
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
            onClick={() => setSettingsOpen(true)}
            aria-label="Connection settings"
            title="Connection settings"
          >
            <Settings className="size-4" />
          </Button>
          <ThemeToggle />
        </div>
      </header>

      {authError ? (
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
      ) : !authLoaded ? (
        <p className="text-sm text-muted-foreground">Checking connection...</p>
      ) : authStatus.configured ? (
        <AccountsView
          accounts={accounts}
          fetchedAt={fetchedAt}
          loading={accountsLoading}
          refreshing={accountsRefreshing}
          error={accountsError}
          onRetry={handleRefresh}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      ) : (
        <Card className="mx-auto my-auto max-w-md">
          <CardHeader>
            <CardTitle>Connect to Up Bank</CardTitle>
            <CardDescription>
              Add your Up Personal Access Token or explore Helium with demo accounts.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button type="button" onClick={() => setSettingsOpen(true)}>
              <KeyRound className="size-4" />
              Open Connection Settings
            </Button>
          </CardContent>
        </Card>
      )}

      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        authStatus={authStatus}
        onAuthChange={handleAuthChange}
      />
    </main>
  );
}
