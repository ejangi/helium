import { useEffect, useState } from "react";
import { HeliumLogo } from "@/components/HeliumLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { HealthResponse } from "../shared/health.ts";

export function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    fetch("/api/health", { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`Health check failed (${response.status})`);
        }
        return (await response.json()) as HealthResponse;
      })
      .then((data) => {
        setHealth(data);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setError(err instanceof Error ? err.message : "Unable to reach Helium API");
      });

    return () => controller.abort();
  }, []);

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
        <ThemeToggle />
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Server Status</CardTitle>
          <CardDescription>Backend connection and Up API safety mode</CardDescription>
        </CardHeader>
        <CardContent>
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : health ? (
            <dl className="grid grid-cols-3 gap-4 text-sm">
              <div className="space-y-1">
                <dt className="text-muted-foreground">API</dt>
                <dd>
                  <Badge className="bg-accent text-accent-foreground">{health.status}</Badge>
                </dd>
              </div>
              <div className="space-y-1">
                <dt className="text-muted-foreground">Up API Mode</dt>
                <dd>
                  <Badge variant={health.upApiMode === "live" ? "default" : "secondary"}>
                    {health.upApiMode}
                  </Badge>
                </dd>
              </div>
              <div className="space-y-1">
                <dt className="text-muted-foreground">Token</dt>
                <dd className="font-medium">{health.tokenConfigured ? "Configured" : "Not set"}</dd>
              </div>
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">Connecting to API...</p>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
