# Architecture

## Stack

- **Language:** TypeScript 7 (`tsc --noEmit` for typechecking)
- **Runtime:** Node 24 + `pnpm`, containerized via Docker Compose (`node:24-slim`)
- **Server (BFF):** Hono (`src/server/`) on port `3001`
- **Client:** React 19 + Vite 8 + Tailwind CSS v4 + shadcn/ui (Base UI, Lucide) (`src/client/`) on port `5173` (proxies `/api/*` to `:3001`)
- **Tooling:** Biome (lint + format), Vitest + Testing Library + happy-dom (tests), Zod (validation)

## Directory Layout

```text
src/
  client/       React UI (browser only; never imports server code or secrets)
  server/       Hono API server and Up Bank client
    up/         Single gateway for all Up Bank API calls (client.ts)
  shared/       Types shared between client and server
  test/         Global Vitest safety setup (setup.ts)
docs/
  specs/        Feature specs
```

## Token Boundary

The Up Bank Personal Access Token lives strictly in the server container (`UP_API_TOKEN` via `.env`). The browser talks only to Helium's `/api/*` endpoints; the server never returns the token in responses, logs, or errors.

## Tooling Notes

- Container uses `node:24-slim` (glibc) for native TypeScript 7, Biome, and Vite 8/Rolldown binaries.
- `pnpm 12` blocks dependency build scripts by default; approve needed packages under `allowBuilds` in `pnpm-workspace.yaml`.
- Biome checks and formats Markdown in addition to TypeScript/JSON (`pnpm lint:fix`).
