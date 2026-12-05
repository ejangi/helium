# Testing Safety

Real Up Bank tokens may exist in `.env` during local use. Four independent layers guarantee the test suite never touches `api.up.com.au` or uses a real token:

1. **Container isolation (`compose.yaml`):** The `test` service sets `network_mode: none` (no external network routes), omits `env_file`, and overrides `UP_API_MODE=mock`, `UP_API_TOKEN=test-token-not-real`, `UP_API_BASE_URL=http://127.0.0.1:0/blocked`.
2. **Vitest config & global harness (`vitest.config.ts`, `src/test/setup.ts`):** Injects mock env vars, strips any real `up:*` token from `process.env`, and wraps `globalThis.fetch` to reject any non-localhost hostname.
3. **Config & client guards (`src/server/config.ts`, `src/server/up/client.ts`):** In test runtime (`NODE_ENV=test`, `VITEST=true`, or `HELIUM_TEST_MODE=true`), `loadConfig` rejects `UP_API_MODE=live` and real `up:*` tokens; `UpClient` throws `LiveApiBlockedError` for any `*.up.com.au` host or real token.
4. **Safe default:** `UP_API_MODE` defaults to `mock`; live API calls require explicit opt-in via `.env`.

## Rules for New Tests

- Always run tests via `docker compose run --rm test pnpm test`.
- Never load `.env` in tests or place real-looking `up:*` tokens in fixtures (except explicit guard tests).
- Mock Up API responses via injected `fetchImpl` or `vi.spyOn(globalThis, "fetch")`.
