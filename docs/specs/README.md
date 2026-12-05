# Feature Specs

Store one concise spec per feature here (`docs/specs/<feature>.md`). Keep specs short and update them in place as decisions change.

## Specs

- `docs/specs/token-settings.md` — first-run Settings dialog, AES-256-GCM encrypted `HttpOnly` cookie session, and demo mode
- `docs/specs/accounts.md` — grouped accounts list (Up, 2Up, Home Loan, Savers), balance summary, and auto-paginated `/api/accounts` endpoint

## Suggested Structure

- **Goal:** What the feature does in 1–2 sentences.
- **User Flow:** Key screens and interactions.
- **API & Data:** Helium `/api/*` endpoints and Up API endpoints used.
- **Edge Cases & Tests:** Error states, mock fixtures, and verification criteria.
