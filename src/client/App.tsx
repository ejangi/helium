import { useEffect, useState } from "react";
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
      <header className="space-y-2">
        <p className="text-xs font-semibold tracking-widest text-amber-400 uppercase">Helium</p>
        <h1 className="text-3xl font-semibold tracking-tight text-zinc-50">
          Up Bank Web Interface
        </h1>
        <p className="text-sm text-zinc-400">
          Environment ready. Add specs in <code className="text-zinc-200">docs/specs/</code> to
          start building features.
        </p>
      </header>

      <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
        <h2 className="text-sm font-medium text-zinc-300">Server Status</h2>
        {error ? (
          <p className="mt-2 text-sm text-rose-400" role="alert">
            {error}
          </p>
        ) : health ? (
          <dl className="mt-3 grid grid-cols-3 gap-4 text-sm">
            <div>
              <dt className="text-zinc-500">API</dt>
              <dd className="font-medium text-emerald-400">{health.status}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">Up API Mode</dt>
              <dd className="font-medium text-zinc-100">{health.upApiMode}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">Token</dt>
              <dd className="font-medium text-zinc-100">
                {health.tokenConfigured ? "Configured" : "Not set"}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="mt-2 text-sm text-zinc-500">Connecting to API...</p>
        )}
      </section>
    </main>
  );
}
