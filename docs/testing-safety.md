# Testing Safety

Four independent layers guarantee the test suite never touches `api.up.com.au` or uses a real user token:

1. **Container isolation (`compose.yaml`):** The `test` service sets `network_mode: none` (no external network routes), does not mount the `helium_data` volume, and sets `UP_API_BASE_URL=http://127.0.0.1:0/blocked`.
2. **Vitest config & global harness (`vitest.config.ts`, `src/test/setup.ts`):** Scrubs any real `up:*` token from `process.env` and wraps `globalThis.fetch` to reject any non-localhost hostname.
3. **Crypto & client guards (`src/server/auth/crypto.ts`, `src/server/up/client.ts`):** Test runtime always uses an ephemeral in-memory encryption key (never touches `/data/cookie.key`), and `UpClient` throws `LiveApiBlockedError` for any `*.up.com.au` host or real `up:*` token format.
4. **Explicit opt-in:** Unconfigured sessions cannot call the live Up API; users must explicitly verify and connect a token via the Settings dialog or pick Demo Mode.

## Rules for New Tests

- Always run tests via `docker compose run --rm test pnpm test`.
- Never place real-looking `up:*` tokens in fixtures (except explicit guard tests).
- Mock Up API responses via injected `fetchImpl` or `vi.spyOn(globalThis, "fetch")`.
