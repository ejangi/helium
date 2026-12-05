# Architecture

## Stack

- **Language:** TypeScript 7 (`tsc --noEmit` for typechecking)
- **Runtime:** Node 24 (`node:sqlite` + `node:crypto`) + `pnpm`, containerized via Docker Compose (`node:24-slim`)
- **Server (BFF):** Hono (`src/server/`) on port `3001`, `@simplewebauthn/server` for passkeys
- **Client:** React 19 + Vite 8 + Tailwind CSS v4 + shadcn/ui (Base UI, Lucide) + `@simplewebauthn/browser` (`src/client/`) on port `5173` (proxies `<BASE_PATH>/api/*` to `:3001` with `changeOrigin: false`, supports optional `BASE_PATH` sub-directory hosting and `ALLOWED_HOSTS` with `*.ts.net` allowed by default)
- **Tooling:** Biome (lint + format), Vitest + Testing Library + happy-dom (tests), Zod (validation)

## Directory Layout

```text
src/
  client/       React UI (browser only; never imports server code or reads tokens)
  server/       Hono API server
    auth/       Per-user HKDF + AES-256-GCM crypto, opaque sessions, WebAuthn
    db/         SQLite AuthStore (users, passkeys, sessions, recovery codes, challenges)
    middleware/ HTTPS + security headers enforcement, same-origin CSRF guard
    up/         Single gateway for all Up Bank API calls (client.ts)
  shared/       Types and host/path helpers shared between client and server
  test/         Global Vitest safety setup (setup.ts)
docs/
  specs/        Feature specs
```

## Auth & Per-User Token Isolation

1. **Passkeys-only user authentication:** Users register and sign in with WebAuthn passkeys (`residentKey: "required"`, `userVerification: "required"`). Registration issues 10 one-time recovery codes (80 bits of entropy each, stored per-user HMAC-SHA256 hashed).
2. **Opaque server-side sessions:** Authenticated sessions issue a random 32-byte token stored SHA-256 hashed in SQLite (`helium_session` cookie: `HttpOnly; SameSite=Strict; Path=<BASE_PATH>/api; Secure` over HTTPS).
3. **Cryptographically isolated Up PATs:** Authenticated users supply their Up Personal Access Token via Settings (`POST <BASE_PATH>/api/auth/token`). Hono verifies it against `GET /util/ping`, derives a per-user 256-bit key via HKDF (`master.key` + `userId`), encrypts the PAT with AES-256-GCM using `userId` as AAD, and stores only the ciphertext in SQLite (`/data/helium.db`). Even a cross-user query bug fails AEAD decryption.
4. **HTTPS & TLS 1.3 enforcement:** `src/server/middleware/https.ts` rejects plain HTTP for any non-localhost host (`426`), sets HSTS on HTTPS responses, and disables API response caching (`Cache-Control: no-store`). `src/server/index.ts` sets `tls.DEFAULT_MIN_VERSION = "TLSv1.3"` and supports direct TLS 1.3 termination via `TLS_CERT_PATH`/`TLS_KEY_PATH` (both Hono and Vite), or TLS termination at a reverse proxy (e.g. Tailscale Serve / Caddy / Nginx).

## Tooling Notes

- Container uses `node:24-slim` (glibc) for native TypeScript 7, Biome, Vite 8/Rolldown, and built-in `node:sqlite`.
- `pnpm 12` blocks dependency build scripts by default; approve needed packages under `allowBuilds` in `pnpm-workspace.yaml`.
- `Dockerfile` pins pnpm's `store-dir` to `/app/node_modules/.pnpm-store` so `pnpm add` matches the `helium_node_modules` volume.
- Biome checks and formats Markdown in addition to TypeScript/JSON (`pnpm lint:fix`).
