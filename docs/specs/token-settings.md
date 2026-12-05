# Spec: Up Token Settings & Encrypted Session

## Goal

Let users supply their Up Bank Personal Access Token via a first-run Settings dialog (or choose Demo Mode) without storing plaintext tokens in `.env` or browser JS storage (`localStorage` / `sessionStorage`).

## User Flow

1. On app load, the client fetches `GET /api/auth/status`.
2. If `configured` is `false`, the Settings dialog opens automatically.
3. The user either:
   - Pastes an Up Personal Access Token, chooses **Remember across browser restarts** (off = session cookie, on = 30 days), and clicks **Verify & Connect** (`POST /api/auth/token`), or
   - Clicks **Continue with Demo Data** (`POST /api/auth/mock`).
4. Once connected, the input value is cleared from React state. The user can open Settings anytime from the header to switch modes, replace the token, or **Disconnect** (`DELETE /api/auth/token`).

## API & Security Contract

- `GET /api/auth/status` → `{ configured, mode, remember }` (never returns the token)
- `POST /api/auth/token` `{ token, remember }` → verifies via `GET /util/ping`, encrypts `{ mode: "live", token, remember }` with AES-256-GCM, sets `helium_up_session` cookie (`HttpOnly; SameSite=Strict; Path=<BASE_PATH>/api`; `Secure` on HTTPS; `Max-Age=2592000` only if `remember: true`)
- `POST /api/auth/mock` `{ remember? }` → sets encrypted `{ mode: "mock", remember }` cookie
- `DELETE /api/auth/token` → clears `helium_up_session` cookie
- Encryption key: auto-generated 32-byte key stored with mode `0600` at `HELIUM_COOKIE_KEY_PATH` (`/data/cookie.key` in Docker volume `helium_data`), ephemeral in-memory key in tests.
- CSRF guard: state-changing `/api/*` requests reject cross-site `Sec-Fetch-Site` or mismatched `Origin` headers.

## Edge Cases & Tests

- Tampered, truncated, or wrong-key cookies decrypt to `null` (treated as unconfigured).
- Invalid Up tokens fail verification and do not set a cookie; error messages redact `up:*` strings.
- Cross-origin `POST`/`DELETE` requests return `403`.
- Test runtime blocks live Up hosts and real `up:*` tokens even when submitted to `/api/auth/token`.
