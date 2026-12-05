# Feature Specs

Store one concise spec per feature here (`docs/specs/<feature>.md`). Keep specs short and update them in place as decisions change.

## Specs

- `docs/specs/token-settings.md` — passkey-only authentication, one-time recovery codes, per-user encrypted Up PAT storage, and HTTPS TLS 1.3 enforcement
- `docs/specs/accounts.md` — grouped accounts list (Up, 2Up, Home Loan, Savers), balance summary, and auto-paginated `/api/accounts` endpoint
- `docs/specs/transactions.md` — endless-scrolling Activity feed, Up API filters + paginated text search, account drill-down, and read-only transaction detail view

## Suggested Structure

- **Goal:** What the feature does in 1–2 sentences.
- **User Flow:** Key screens and interactions.
- **API & Data:** Helium `/api/*` endpoints and Up API endpoints used.
- **Edge Cases & Tests:** Error states, mock fixtures, and verification criteria.
