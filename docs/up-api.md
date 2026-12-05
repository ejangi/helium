# Up Bank API Notes

- **Base URL:** `https://api.up.com.au/api/v1`
- **Auth:** `Authorization: Bearer <personal-access-token>` (format `up:yeah:...` / `up:val:...`)
- **Format:** JSON:API (`data`, `links.next`/`links.prev`, `relationships`)

## Available Endpoints (v1)

- **Accounts:** `GET /accounts`, `GET /accounts/{id}`, `GET /accounts/{accountId}/transactions`
- **Transactions:** `GET /transactions`, `GET /transactions/{id}`
- **Tags:** `GET /tags`, `POST /transactions/{id}/relationships/tags`, `DELETE /transactions/{id}/relationships/tags`
- **Categories:** `GET /categories`, `GET /categories/{id}`, `PATCH /transactions/{id}/relationships/category`
- **Attachments:** `GET /attachments`, `GET /attachments/{id}`
- **Webhooks:** `GET /webhooks`, `POST /webhooks`, `DELETE /webhooks/{id}`, `POST /webhooks/{id}/ping`
- **Utility:** `GET /util/ping`

## Known Limitation: Transfers

Up Bank API v1 does **not** expose endpoints to initiate transfers or payments between accounts or external recipients. Write operations are limited to transaction tags, transaction categories, and webhooks. Re-verify against `https://developer.up.com.au/` before designing any transfer feature.

## Token Handling

- Supplied via the in-app Settings dialog (`docs/specs/token-settings.md`), verified via `GET /util/ping`, and stored in an AES-256-GCM encrypted `HttpOnly; SameSite=Strict` cookie.
- Never stored in `.env`, `localStorage`, or `sessionStorage`; redact any `up:*` token substrings before logging or surfacing errors.
