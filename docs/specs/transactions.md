# Spec: Transactions Activity

## Goal

List, filter, search, and inspect Up Bank transactions with endless scrolling, accessible from a top-level **Activity** tab or by drilling down from any account card.

## User Flow

1. Top-level **Accounts** / **Activity** tabs live in the main header. Clicking any account card in **Accounts** opens **Activity** pre-filtered to that account in a compact inline account pill (switcher, `2Up` badge, balance, and quick clear).
2. Users can filter by **Account**, **Status** (`SETTLED` / `HELD`), **Category** (grouped by parent category), **Tag**, and **Date range** (`From` / `To`), and run multi-term text search across merchant description, raw bank text, message, note, tags, category, and performing customer.
3. Endless scrolling uses an `IntersectionObserver` sentinel (plus an accessible **Load more** fallback button) to fetch subsequent pages via opaque `cursor` tokens. If a text search scans a batch without finding matches while older pages remain, the UI prompts with **Search older transactions** rather than auto-looping indefinitely.
4. Clicking a transaction opens a read-only detail dialog showing status, signed and foreign amounts, account/transfer account, performing customer (2Up), category, tags, card purchase method, round-up, cashback, original hold info, message, note, and raw bank text.
5. An icon-only **Export** button to the right of **Filters** opens a download dialog supporting **CSV**, **Excel (`.xlsx`)**, **JSON**, **Parquet (`.parquet`)**, **OFX** (v2.2 with `FITID`), and **QIF**. It defaults to **Visible results**, and automatically defaults to **All matching transactions** (paginating remaining pages at `pageSize=100` with progress and cancellation) when a date range filter is active.

## API & Data

- **Helium endpoints** (all require authenticated session + user's encrypted Up PAT, returning `401` / `409` otherwise):
  - `GET /api/transactions` — query params: `accountId`, `status`, `category`, `tag`, `since`, `until`, `q`, `cursor`, `pageSize` → `{ transactions, nextCursor, hasMore, scannedPages, fetchedAt }`.
  - `GET /api/transactions/:id` → `{ transaction }`.
  - `GET /api/categories` → `{ categories }`.
  - `GET /api/tags` → `{ tags }`.
- **Up API endpoints:** `GET /transactions`, `GET /accounts/{accountId}/transactions`, `GET /transactions/{id}`, `GET /categories`, `GET /tags`.
- **Search & pagination:** Up API v1 has no native text search parameter. When `q` is supplied, `UpClient` fetches up to 6 pages of size `100` per request, finishes filtering each fetched page so `nextCursor` (`page[after]`) aligns cleanly with Up's page boundary without dropping matches, and stores no transaction data in SQLite.

## Edge Cases & Tests

- Cross-origin `links.next` URLs and invalid resource IDs (`../`) are rejected in `UpClient`.
- Duplicate transaction IDs across cursor boundaries are deduplicated client-side.
- Zero-match search batches with `hasMore: true` stop auto-scrolling and expose a manual **Search older transactions** action.
- Pagination errors preserve already-loaded transactions and offer inline retry.
