# Architecture

## Stack

- **Language:** TypeScript 7 (`tsc --noEmit` for typechecking)
- **Runtime:** Node 24 + `pnpm`, containerized via Docker Compose (`node:24-slim`)
- **Server (BFF):** Hono (`src/server/`) on port `3001`
- **Client:** React 19 + Vite 8 + Tailwind CSS v4 + shadcn/ui (Base UI, Lucide) (`src/client/`) on port `5173` (proxies `<BASE_PATH>/api/*` to `:3001` with `changeOrigin: false`, supports optional `BASE_PATH` sub-directory hosting and `ALLOWED_HOSTS` with `*.ts.net` allowed by default)
- **Tooling:** Biome (lint + format), Vitest + Testing Library + happy-dom (tests), Zod (validation)

## Directory Layout

```text
src/
  client/       React UI (browser only; never imports server code or reads tokens)
  server/       Hono API server
    auth/       AES-256-GCM cookie crypto and HttpOnly session helpers
    middleware/ Same-origin CSRF guard
    up/         Single gateway for all Up Bank API calls (client.ts)
  shared/       Types shared between client and server
  test/         Global Vitest safety setup (setup.ts)
docs/
  specs/        Feature specs
```

## Token Boundary

Users supply their Up Personal Access Token via the first-run Settings dialog (`POST <BASE_PATH>/api/auth/token`). Hono verifies it against `GET /util/ping`, encrypts it with AES-256-GCM using a server-only key in the `helium_data` Docker volume (`/data/cookie.key`), and stores the ciphertext in a `HttpOnly; SameSite=Strict; Path=<BASE_PATH>/api` cookie. Browser JavaScript can never read the token again; the server decrypts it per request and never returns it in responses, logs, or errors.

## Tooling Notes

- Container uses `node:24-slim` (glibc) for native TypeScript 7, Biome, and Vite 8/Rolldown binaries.
- `pnpm 12` blocks dependency build scripts by default; approve needed packages under `allowBuilds` in `pnpm-workspace.yaml`.
- `Dockerfile` pins pnpm's `store-dir` to `/app/node_modules/.pnpm-store` so `pnpm add` matches the `helium_node_modules` volume.
- Biome checks and formats Markdown in addition to TypeScript/JSON (`pnpm lint:fix`).
