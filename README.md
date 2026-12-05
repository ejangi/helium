<p align="center">
  <img src="public/favicon.svg" alt="Helium" width="80" height="80" />
</p>

<h1 align="center">Helium</h1>

<p align="center">
  Web interface for the <a href="https://developer.up.com.au/">Up Bank API</a>, built with TypeScript 7.
</p>

## Prerequisites

- Docker & Docker Compose

## Quick Start

Start Helium with a single command — no `.env` file required:

```bash
docker compose up --build
```

Open `http://localhost:5173` (or your HTTPS domain). On first visit:

1. **Create Account:** Click **Create Account** to register a passkey (no username or password required). Save the 10 one-time recovery codes shown once after setup.
2. **Connect your Up Bank account:** Once signed in, the **Settings dialog** opens automatically. Generate a Personal Access Token in the Up app (**Up tab → Data sharing → Personal Access Token**), paste it into the dialog, and click **Verify & Connect**.

### Security & Storage

- **Passkeys-only authentication:** WebAuthn passkeys with required user verification, plus 10 one-time recovery codes for account recovery.
- **Per-user token isolation:** Helium never stores your Up PAT in `.env`, cookies, `localStorage`, or `sessionStorage`. When you connect, the server verifies the token via `GET /util/ping`, derives a per-user 256-bit key via HKDF from `/data/master.key`, encrypts your token with **AES-256-GCM** using your `userId` as AAD, and stores it in `/data/helium.db`. Other users and browser scripts can never access your token.
- **Opaque sessions:** Sessions use random tokens stored SHA-256 hashed in SQLite and delivered via `HttpOnly; SameSite=Strict` cookies scoped to `<BASE_PATH>/api` (`Secure` over HTTPS).
- **HTTPS & TLS 1.3:** Plain HTTP is rejected for all non-localhost hosts (`426`). Node enforces `TLSv1.3` minimum on TLS sockets and supports direct TLS 1.3 termination via `TLS_CERT_PATH` and `TLS_KEY_PATH`.

## Serving Over HTTPS / Sub-directory (e.g. Tailscale Serve)

Set `BASE_PATH` in `.env` or inline when starting Docker Compose:

```bash
BASE_PATH=/up docker compose up
```

Then expose it over HTTPS with Tailscale Serve (either preserving or stripping the prefix works):

```bash
tailscale serve --bg --set-path /up http://127.0.0.1:5173/up
```

- Tailscale MagicDNS hostnames (`*.ts.net`) are allowed automatically. Set `ALLOWED_HOSTS` (comma-separated, or `*`) for additional custom domains.
- To terminate TLS 1.3 directly in Helium without a reverse proxy, set `TLS_CERT_PATH` and `TLS_KEY_PATH` (and `NODE_ENV=production` to disallow insecure localhost).
- API routes and session cookies are automatically scoped to `<BASE_PATH>/api` (e.g. `/up/api`), with `Secure` and `Strict-Transport-Security` enabled over HTTPS.

## Development Commands

All checks run inside the isolated `test` container (`network_mode: none`, ephemeral master key, `:memory:` SQLite, no `/data` volume):

```bash
docker compose run --rm test pnpm check       # typecheck + lint + tests
docker compose run --rm test pnpm typecheck   # TypeScript 7 (tsc --noEmit)
docker compose run --rm test pnpm lint        # Biome lint + format check
docker compose run --rm test pnpm lint:fix    # Auto-fix lint & formatting
docker compose run --rm test pnpm test        # Vitest suite
```

When adding dependencies or shadcn/ui components:

```bash
docker compose run --rm app pnpm add <package>
docker compose run --rm app pnpm dlx shadcn@latest add <component>
```

## Test Safety

Tests cannot reach `api.up.com.au` or read `/data`. The `test` service runs with `network_mode: none`, no `/data` volume, a Vitest fetch guard, `:memory:` SQLite, an ephemeral master key, and runtime guards inside `UpClient`. See `docs/testing-safety.md` for details.

## Documentation

- `AGENTS.md` — conventions and rules for AI agents building Helium
- `docs/` — concise architecture, brand system, API notes, safety rules, and feature specs
