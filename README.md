# Helium

Web interface for the [Up Bank API](https://developer.up.com.au/), built with TypeScript 7.

## Prerequisites

- Docker & Docker Compose

## Quick Start

Start Helium with a single command — no `.env` file required:

```bash
docker compose up --build
```

Open `http://localhost:5173`. On first start, the **Settings dialog** opens automatically:

- **Explore safely:** Click **Use Demo Data** to run with local mock data.
- **Connect your Up Bank account:** Generate a Personal Access Token in the Up app (**Up tab → Data sharing → Personal Access Token**), paste it into the dialog, and click **Verify & Connect**.

### How Your Token Is Stored

Helium never stores your token in `localStorage`, `sessionStorage`, or `.env`. When you connect, the local Hono server verifies the token via `GET /util/ping`, encrypts it with **AES-256-GCM** using a server-only key in a Docker volume (`helium_data`), and sets an **`HttpOnly; SameSite=Strict`** cookie scoped to `/api`.

- **Remember off (default):** Session-only cookie cleared when you close your browser.
- **Remember on:** Encrypted `HttpOnly` cookie valid for 30 days (or until you click **Disconnect**).

## Development Commands

All checks run inside the isolated `test` container (`network_mode: none`, ephemeral crypto key, no `/data` volume):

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

Tests cannot reach `api.up.com.au` or read your real token. The `test` service runs with `network_mode: none`, no `/data` volume, a Vitest fetch guard, and runtime guards inside `UpClient`. See `docs/testing-safety.md` for details.

## Documentation

- `AGENTS.md` — conventions and rules for AI agents building Helium
- `docs/` — concise architecture, brand system, API notes, safety rules, and feature specs
