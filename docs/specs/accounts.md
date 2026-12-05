# Spec: Accounts List

## Goal

Display all of the authenticated user's Up Bank accounts and balances organized into clear groups (**Up**, **2Up**, **Home Loan**, and **Savers**), automatically hiding groups the user doesn't have.

## User Flow

1. Once signed in with a passkey and connected to Up Bank, Helium fetches `GET /api/accounts` and renders the Accounts view.
2. A top summary card shows **Available Balance** (sum of Spending and Savers) and, when present, **Home Loan** balance separately so mortgage debt does not obscure liquid cash.
3. Accounts are grouped in fixed order:
   - **Up** — individual transactional account (`TRANSACTIONAL` + `INDIVIDUAL`)
   - **2Up** — joint transactional account (`TRANSACTIONAL` + `JOINT`)
   - **Home Loan** — home loan accounts (`HOME_LOAN`)
   - **Savers** — all saver accounts (`SAVER`, individual and 2Up, sorted by balance descending)
4. Empty groups are omitted (e.g. users without 2Up or a Home Loan only see **Up** and **Savers**). Joint accounts inside **Savers** or **Home Loan** display a `2Up` badge.
5. Users can manually refresh balances from the header or update/disconnect their Up token in Settings.

## API & Data

- **Helium endpoint:** `GET /api/accounts` → `{ accounts: Account[], fetchedAt: string }`
  - Returns `401` when unauthenticated and `409` when the user has not saved an Up Personal Access Token.
  - Decrypts only the authenticated user's Up PAT via `userId`-bound HKDF + AES-256-GCM and calls Up API `GET /accounts?page[size]=100` via `UpClient`, auto-paginating `links.next` while enforcing same-origin and test-safety guards.
- **Up API endpoint:** `GET /accounts` (`AccountResource`: `displayName`, `accountType`, `ownershipType`, `balance`, `createdAt`).
- **API limitation:** Up v1 does not expose Saver targets/goals or interest rates.

## Edge Cases & Tests

- Users with only individual accounts must not see empty **2Up** or **Home Loan** sections.
- Negative Home Loan balances format cleanly (`-$468,250.00`) and are excluded from Available Balance.
- Pagination follows same-origin `links.next` up to a page cap and rejects foreign-origin pagination URLs.
- Expired/revoked Up tokens (`401`/`403`) return `401` with a prompt to reconnect in Settings, with any `up:*` substrings redacted.
