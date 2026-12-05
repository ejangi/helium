# Helium — Agent Guide

Helium is a TypeScript 7 web app (React + Vite client, Hono Node server) for the Up Bank API, built 100% by agents.

## Documentation & Context

- Keep persistent cross-session specs, architecture, and domain context in `docs/`.
- **Keep docs concise.** Update existing files in place, delete stale notes, and avoid verbose prose or session logs.
- `README.md` is for humans (quick local setup and commands).
- Read relevant `docs/` files before changing code; update them only when architecture, contracts, or specs change.

## Code Comments

- Keep code comments to a **minimum** — code should speak for itself through clear naming, types, and structure.
- Only comment when code cannot convey the _why_ (non-obvious invariants, security/safety guards, external API quirks). No narrating what code does or boilerplate docblocks.

## Up API & Testing Safety (Non-Negotiable)

- Never commit `.env` or real tokens (`up:*`). Never store tokens in `localStorage`, `sessionStorage`, React state after submission, cookies, logs, error messages, or test fixtures.
- Users authenticate with WebAuthn passkeys (plus one-time recovery codes) backed by opaque `HttpOnly; SameSite=Strict` sessions in SQLite (`src/server/db/store.ts`).
- User Up PATs are supplied via the Settings dialog after sign-in and stored server-side encrypted per user with HKDF-derived keys + AES-256-GCM AAD bound to `userId` (`src/server/auth/crypto.ts`).
- HTTPS (TLS 1.3) is enforced for non-localhost traffic (`src/server/middleware/https.ts`, `src/server/index.ts`).
- Tests must **never** hit `api.up.com.au` or mount `/data`. Always run checks via `docker compose run --rm test ...` (`network_mode: none`, scrubbed env, ephemeral master key, `:memory:` SQLite).
- Route all Up API HTTP calls through `src/server/up/client.ts` so test/live guards and token redaction always run.
- Up API v1 does not currently support programmatic money transfers; see `docs/up-api.md`.

## Commands

Run via Docker Compose from repo root:

```bash
docker compose up                               # Dev server (UI :5173, API :3001)
docker compose run --rm test pnpm check         # Typecheck + lint + test
docker compose run --rm test pnpm typecheck     # TypeScript 7 (tsc --noEmit)
docker compose run --rm test pnpm lint          # Biome check
docker compose run --rm test pnpm lint:fix      # Biome auto-fix & format
docker compose run --rm test pnpm test          # Vitest
docker compose run --rm app pnpm add <pkg>      # Install a dependency
```

## Docs Map

- `docs/architecture.md` — stack, directory layout, auth & per-user token isolation, TLS 1.3
- `docs/brand.md` — shadcn/ui (Base UI), Up Bank theme tokens, and Helium logo
- `docs/up-api.md` — Up Bank API v1 auth, endpoints, limitations
- `docs/testing-safety.md` — defense-in-depth guards preventing live API calls in tests
- `docs/specs/` — feature specifications
