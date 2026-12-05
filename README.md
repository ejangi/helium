# Helium

Web interface for the [Up Bank API](https://developer.up.com.au/), built with TypeScript 7.

## Prerequisites

- Docker & Docker Compose

## Quick Start (Mock Mode)

Start the app without any bank credentials:

```bash
docker compose up --build
```

Open `http://localhost:5173`. Helium defaults to `UP_API_MODE=mock` so you can run and develop safely without touching a live bank account.

## Connecting Your Up Bank Account

1. Generate a Personal Access Token in the Up app (**Up tab -> Data sharing -> Personal Access Token**).
2. Create a local, gitignored `.env` file:

   ```bash
   cp .env.example .env
   chmod 600 .env
   ```
3. Edit `.env` and set:

   ```env
   UP_API_MODE=live
   UP_API_TOKEN=up:yeah:your-token-here
   ```
4. Restart the dev server:

   ```bash
   docker compose up
   ```

Your token stays strictly on the server container — it is never sent to browser code, never baked into Docker images, and never read by the test suite.

## Development Commands

All checks run inside the isolated `test` container (`network_mode: none`, no `.env` loaded):

```bash
docker compose run --rm test pnpm check       # typecheck + lint + tests
docker compose run --rm test pnpm typecheck   # TypeScript 7 (tsc --noEmit)
docker compose run --rm test pnpm lint        # Biome lint + format check
docker compose run --rm test pnpm lint:fix    # Auto-fix lint & formatting
docker compose run --rm test pnpm test        # Vitest suite
```

When adding dependencies:

```bash
docker compose run --rm app pnpm add <package>
```

## Test Safety

Tests cannot reach `api.up.com.au` or use your real `.env` token. The `test` service runs with no external network (`network_mode: none`), scrubbed env vars, a Vitest fetch guard, and runtime guards inside `UpClient`. See `docs/testing-safety.md` for details.

## Documentation

- `AGENTS.md` — conventions and rules for AI agents building Helium
- `docs/` — concise architecture, API notes, safety rules, and feature specs
