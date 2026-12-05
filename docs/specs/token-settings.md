# Spec: Passkey Authentication, Recovery Codes & Per-User Up PAT

## Goal

Authenticate every Helium user exclusively with WebAuthn passkeys (plus one-time recovery codes for account recovery), enforce HTTPS (TLS 1.3), and store each user's Up Bank Personal Access Token encrypted and cryptographically isolated to that user.

## User Flow

1. On app load, the client fetches `GET /api/auth/status`.
2. If `authenticated` is `false`, `AuthScreen` is shown with no usernames or passwords:
   - **Sign in with Passkey:** One-click discoverable passkey sign-in.
   - **Create Account:** One-click passkey registration (internal handle auto-generated for authenticator display). Immediately displays 10 one-time recovery codes (copy / download) that must be acknowledged before continuing.
   - **Use a recovery code:** Single-field sign-in with an 80-bit one-time recovery code (immediately consumed and revokes old sessions), flagging `needsPasskeySetup: true` so the user is prompted to add a replacement passkey.
3. Once authenticated, if `upConfigured` is `false`, `SettingsDialog` opens automatically on the **Up Bank Token** tab so the user can paste and verify (`GET /util/ping`) their Up Personal Access Token.
4. In Settings, authenticated users can update or disconnect their Up PAT, view/add/remove passkeys (prevented from deleting their last passkey), and regenerate recovery codes.

## API & Security Contract

- **HTTPS & TLS 1.3:** All `/api/*` routes require HTTPS (`426` otherwise), except `localhost`/`127.0.0.1` when `ALLOW_INSECURE_LOCALHOST` is enabled (dev/test default; off in production). HTTPS responses set `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `Cache-Control: no-store`. Node enforces `tls.DEFAULT_MIN_VERSION = "TLSv1.3"` and supports direct TLS 1.3 via `TLS_CERT_PATH` + `TLS_KEY_PATH`.
- **Sessions:** `helium_session` cookie carries a random 32-byte opaque token stored SHA-256 hashed in SQLite (`HttpOnly; SameSite=Strict; Path=<BASE_PATH>/api; Secure` over HTTPS).
- **Per-user PAT isolation:** Master key in `HELIUM_MASTER_KEY_PATH` (`/data/master.key`, mode `0600`, ephemeral in tests). Each user's PAT is encrypted with AES-256-GCM using a per-user HKDF-SHA256 derived key (`salt=userId`) and `userId` AAD. Decryption under any other `userId` fails cryptographically.
- **Endpoints:**
  - `GET /api/auth/status` → `{ authenticated, upConfigured, recoveryCodesRemaining, needsPasskeySetup }`
  - `POST /api/auth/register/options` & `POST /api/auth/register/verify`
  - `POST /api/auth/login/options` & `POST /api/auth/login/verify`
  - `POST /api/auth/recover` (rate-limited: 5 failures / 15 min per client IP; atomic single-use consumption; revokes old sessions)
  - `POST /api/auth/logout`
  - `GET /api/auth/passkeys`, `POST /api/auth/passkeys/options`, `POST /api/auth/passkeys/verify`, `DELETE /api/auth/passkeys/:id`
  - `POST /api/auth/recovery-codes/regenerate`
  - `POST /api/auth/token`, `DELETE /api/auth/token` (authenticated only)
- **CSRF guard:** State-changing `/api/*` requests reject cross-site `Sec-Fetch-Site` or mismatched `Origin` headers.

## Edge Cases & Tests

- Cross-user PAT isolation: user A's ciphertext fails decryption with user B's `userId`; user B cannot read or overwrite user A's PAT or passkeys.
- Replayed WebAuthn challenges and already-used recovery codes are rejected.
- Recovery code brute-force attempts are rate-limited (`429`).
- Deleting a user's last remaining passkey is rejected (`400`).
- Plain HTTP on non-localhost hosts is rejected (`426`); HTTPS behind `X-Forwarded-Proto: https` succeeds with `HSTS` and `Secure` cookies.
- Test runtime blocks live Up hosts and real `up:*` tokens even when authenticated.
