import { Settings } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { HeliumLogo } from "@/components/HeliumLogo";
import { SettingsDialog } from "@/components/SettingsDialog";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { apiPath } from "@/lib/api";
import type { AuthStatus } from "../shared/auth.ts";

const INITIAL_AUTH: AuthStatus = {
  configured: false,
  mode: null,
  remember: false,
};

export function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus>(INITIAL_AUTH);
  const [loaded, setLoaded] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(apiPath("/api/auth/status"), { signal });
      if (!response.ok) {
        throw new Error(`Status check failed (${response.status})`);
      }
      const data = (await response.json()) as AuthStatus;
      setAuthStatus(data);
      setError(null);
      if (!data.configured) {
        setSettingsOpen(true);
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setError(err instanceof Error ? err.message : "Unable to reach Helium API");
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadStatus(controller.signal);
    return () => controller.abort();
  }, [loadStatus]);

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-6 px-6 py-16">
      <header className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <HeliumLogo size={56} className="shrink-0" />
          <div className="space-y-1.5">
            <p className="text-xs font-semibold tracking-widest text-primary uppercase">Helium</p>
            <h1 className="text-3xl font-semibold tracking-tight">Up Bank Web Interface</h1>
            <p className="text-sm text-muted-foreground">
              Environment ready. Add specs in <code className="text-primary">docs/specs/</code> to
              start building features.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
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

      <Card>
        <CardHeader>
          <CardTitle>Connection Status</CardTitle>
          <CardDescription>Encrypted HttpOnly session and Up API mode</CardDescription>
        </CardHeader>
        <CardContent>
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : loaded ? (
            <dl className="grid grid-cols-3 gap-4 text-sm">
              <div className="space-y-1">
                <dt className="text-muted-foreground">Status</dt>
                <dd>
                  <Badge
                    className={
                      authStatus.configured
                        ? "bg-accent text-accent-foreground"
                        : "bg-secondary text-secondary-foreground"
                    }
                  >
                    {authStatus.configured ? "connected" : "setup needed"}
                  </Badge>
                </dd>
              </div>
              <div className="space-y-1">
                <dt className="text-muted-foreground">Mode</dt>
                <dd>
                  <Badge variant={authStatus.mode === "live" ? "default" : "secondary"}>
                    {authStatus.mode ?? "unconfigured"}
                  </Badge>
                </dd>
              </div>
              <div className="space-y-1">
                <dt className="text-muted-foreground">Session</dt>
                <dd className="font-medium">
                  {!authStatus.configured
                    ? "None"
                    : authStatus.remember
                      ? "30-day cookie"
                      : "Session only"}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">Checking connection...</p>
          )}
        </CardContent>
      </Card>

      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        authStatus={authStatus}
        onAuthChange={setAuthStatus}
      />
    </main>
  );
}
