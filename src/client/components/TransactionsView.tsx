import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Calendar,
  Clock,
  Download,
  Loader2,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type ExportFetchProgress,
  type ExportFetchResult,
  ExportTransactionsDialog,
} from "@/components/ExportTransactionsDialog";
import { TransactionDetailDialog } from "@/components/TransactionDetailDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiPath } from "@/lib/api";
import { type Account, formatMoney } from "../../shared/accounts.ts";
import type { ExportFilterSummary } from "../../shared/exportTransactions.ts";
import {
  type CategoriesResponse,
  type Category,
  dateInputToRfc3339,
  formatSafeMoney,
  formatSignedMoney,
  groupCategoriesByParent,
  groupTransactionsByDay,
  type Tag,
  type TagsResponse,
  type Transaction,
  type TransactionStatus,
  type TransactionsResponse,
} from "../../shared/transactions.ts";

const SEARCH_DEBOUNCE_MS = 350;
const DEFAULT_PAGE_SIZE = 30;
const EXPORT_PAGE_SIZE = 100;
const MAX_EXPORT_PAGES = 50;

const SELECT_CLASS =
  "h-8 w-full min-w-0 rounded-lg border border-input bg-background px-2.5 py-1 text-sm text-foreground transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30";

export interface TransactionsViewProps {
  accounts: readonly Account[];
  selectedAccountId: string | null;
  onSelectAccountId: (accountId: string | null) => void;
  refreshSeq: number;
  onBusyChange?: (busy: boolean) => void;
  onOpenSettings: () => void;
}

interface TransactionsError {
  message: string;
  isAuthError: boolean;
}

function formatTransactionTime(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return new Intl.DateTimeFormat("en-AU", {
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function buildTransactionsUrl(params: {
  accountId: string | null;
  status: "" | TransactionStatus;
  category: string;
  tag: string;
  sinceDate: string;
  untilDate: string;
  query: string;
  cursor?: string | null;
  pageSize?: number;
}): string {
  const searchParams = new URLSearchParams();
  searchParams.set("pageSize", String(params.pageSize ?? DEFAULT_PAGE_SIZE));

  if (params.accountId) {
    searchParams.set("accountId", params.accountId);
  }
  if (params.status) {
    searchParams.set("status", params.status);
  }
  if (params.category) {
    searchParams.set("category", params.category);
  }
  if (params.tag) {
    searchParams.set("tag", params.tag);
  }
  if (params.sinceDate) {
    const since = dateInputToRfc3339(params.sinceDate, "start");
    if (since) {
      searchParams.set("since", since);
    }
  }
  if (params.untilDate) {
    const until = dateInputToRfc3339(params.untilDate, "end");
    if (until) {
      searchParams.set("until", until);
    }
  }
  const trimmedQuery = params.query.trim();
  if (trimmedQuery) {
    searchParams.set("q", trimmedQuery);
  }
  if (params.cursor) {
    searchParams.set("cursor", params.cursor);
  }

  return `${apiPath("/api/transactions")}?${searchParams.toString()}`;
}

function mergeUniqueTransactions(
  existing: readonly Transaction[],
  incoming: readonly Transaction[],
): Transaction[] {
  const seen = new Set(existing.map((tx) => tx.id));
  const merged = [...existing];
  for (const tx of incoming) {
    if (!seen.has(tx.id)) {
      seen.add(tx.id);
      merged.push(tx);
    }
  }
  return merged;
}

function TransactionsSkeleton() {
  return (
    <output className="block space-y-6" aria-label="Loading transactions">
      {[0, 1].map((groupIdx) => (
        <div key={groupIdx} className="space-y-2.5">
          <div className="h-4 w-24 animate-pulse rounded bg-muted" />
          <Card>
            <CardContent className="divide-y divide-border p-0">
              {[0, 1, 2].map((rowIdx) => (
                <div key={rowIdx} className="flex items-center justify-between gap-4 px-4 py-3.5">
                  <div className="flex items-center gap-3">
                    <div className="size-9 animate-pulse rounded-full bg-muted" />
                    <div className="space-y-2">
                      <div className="h-4 w-40 animate-pulse rounded bg-muted" />
                      <div className="h-3 w-28 animate-pulse rounded bg-muted" />
                    </div>
                  </div>
                  <div className="h-4 w-16 animate-pulse rounded bg-muted" />
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      ))}
    </output>
  );
}

function TransactionRow({
  transaction,
  showAccountName,
  accountById,
  categoryById,
  onSelect,
}: {
  transaction: Transaction;
  showAccountName: boolean;
  accountById: ReadonlyMap<string, Account>;
  categoryById: ReadonlyMap<string, Category>;
  onSelect: (transaction: Transaction) => void;
}) {
  const isHeld = transaction.status === "HELD";
  const isTransfer = Boolean(transaction.transferAccountId);
  const isPositive = transaction.amount.valueInBaseUnits > 0;
  const time = formatTransactionTime(transaction.createdAt);
  const category = transaction.categoryId ? categoryById.get(transaction.categoryId) : undefined;
  const account = accountById.get(transaction.accountId);
  const subtitleParts = [
    time,
    category?.name ?? transaction.categoryId,
    showAccountName ? (account?.displayName ?? null) : null,
  ].filter(Boolean);
  const noteOrMessage = transaction.note ?? transaction.message;

  let iconBg = "bg-primary/15 text-primary";
  let Icon = ArrowUpRight;
  if (isHeld) {
    iconBg = "bg-accent/20 text-foreground dark:text-accent";
    Icon = Clock;
  } else if (isTransfer) {
    iconBg = "bg-secondary text-secondary-foreground";
    Icon = ArrowLeftRight;
  } else if (isPositive) {
    iconBg = "bg-emerald-500/15 text-emerald-600 dark:text-chart-5";
    Icon = ArrowDownLeft;
  }

  return (
    <button
      type="button"
      onClick={() => onSelect(transaction)}
      data-testid={`transaction-row-${transaction.id}`}
      className="flex w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-muted/40 focus-visible:bg-muted/50 focus-visible:outline-none"
    >
      <div className="flex min-w-0 items-center gap-3">
        <span
          className={`inline-flex size-9 shrink-0 items-center justify-center rounded-full ${iconBg}`}
          aria-hidden="true"
        >
          <Icon className="size-4" />
        </span>

        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium text-foreground">{transaction.description}</span>
            {isHeld && (
              <Badge variant="outline" className="shrink-0 text-[10px]">
                Pending
              </Badge>
            )}
          </div>

          {subtitleParts.length > 0 && (
            <p className="truncate text-xs text-muted-foreground">{subtitleParts.join(" · ")}</p>
          )}

          {noteOrMessage && (
            <p className="truncate text-xs text-muted-foreground/85 italic">{noteOrMessage}</p>
          )}

          {transaction.tagIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 pt-0.5">
              {transaction.tagIds.slice(0, 2).map((tagId) => (
                <Badge key={tagId} variant="secondary" className="h-4 px-1.5 text-[10px]">
                  #{tagId}
                </Badge>
              ))}
              {transaction.tagIds.length > 2 && (
                <span className="text-[10px] text-muted-foreground">
                  +{transaction.tagIds.length - 2}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="shrink-0 space-y-0.5 text-right">
        <p
          className={`text-sm font-semibold tracking-tight tabular-nums ${
            isPositive ? "text-emerald-600 dark:text-chart-5" : "text-foreground"
          }`}
        >
          {formatSignedMoney(transaction.amount.valueInBaseUnits, transaction.amount.currencyCode)}
        </p>
        {transaction.foreignAmount && (
          <p className="text-[11px] text-muted-foreground tabular-nums">
            {formatSafeMoney(
              transaction.foreignAmount.valueInBaseUnits,
              transaction.foreignAmount.currencyCode,
            )}{" "}
            {transaction.foreignAmount.currencyCode}
          </p>
        )}
        {transaction.roundUp && !transaction.foreignAmount && (
          <p className="inline-flex items-center justify-end gap-0.5 text-[11px] text-muted-foreground tabular-nums">
            <Sparkles className="size-2.5 text-primary" aria-hidden="true" />
            {formatSafeMoney(
              Math.abs(transaction.roundUp.amount.valueInBaseUnits),
              transaction.roundUp.amount.currencyCode,
            )}
          </p>
        )}
      </div>
    </button>
  );
}

export function TransactionsView({
  accounts,
  selectedAccountId,
  onSelectAccountId,
  refreshSeq,
  onBusyChange,
  onOpenSettings,
}: TransactionsViewProps) {
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | TransactionStatus>("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [sinceDate, setSinceDate] = useState("");
  const [untilDate, setUntilDate] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [categories, setCategories] = useState<Category[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [lastBatchCount, setLastBatchCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<TransactionsError | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [localRetrySeq, setLocalRetrySeq] = useState(0);
  const [selectedTransaction, setSelectedTransaction] = useState<Transaction | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const loadMoreControllerRef = useRef<AbortController | null>(null);

  const accountById = useMemo(
    () => new Map(accounts.map((account) => [account.id, account])),
    [accounts],
  );
  const categoryById = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories],
  );
  const categoryGroups = useMemo(() => groupCategoriesByParent(categories), [categories]);
  const selectedAccount = selectedAccountId ? accountById.get(selectedAccountId) : undefined;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadMetadata() {
      try {
        const [catRes, tagRes] = await Promise.all([
          fetch(apiPath("/api/categories"), { signal: controller.signal }),
          fetch(apiPath("/api/tags"), { signal: controller.signal }),
        ]);

        if (catRes.ok) {
          const payload = (await catRes.json()) as CategoriesResponse;
          setCategories(payload.categories);
        }
        if (tagRes.ok) {
          const payload = (await tagRes.json()) as TagsResponse;
          setTags(payload.tags);
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
      }
    }

    void loadMetadata();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    onBusyChange?.(loading || loadingMore);
  }, [loading, loadingMore, onBusyChange]);

  useEffect(() => {
    void refreshSeq;
    void localRetrySeq;

    loadMoreControllerRef.current?.abort();
    loadMoreControllerRef.current = null;

    const controller = new AbortController();
    setLoading(true);
    setLoadingMore(false);
    setLoadMoreError(null);

    const url = buildTransactionsUrl({
      accountId: selectedAccountId,
      status: statusFilter,
      category: categoryFilter,
      tag: tagFilter,
      sinceDate,
      untilDate,
      query: debouncedQuery,
    });

    async function loadFirstPage() {
      try {
        const response = await fetch(url, { signal: controller.signal });
        const payload = (await response.json()) as TransactionsResponse & { error?: string };
        if (!response.ok) {
          setError({
            message: payload.error ?? `Failed to load transactions (${response.status})`,
            isAuthError: response.status === 401,
          });
          setTransactions([]);
          setNextCursor(null);
          setHasMore(false);
          return;
        }

        setTransactions(payload.transactions);
        setNextCursor(payload.nextCursor);
        setHasMore(payload.hasMore);
        setLastBatchCount(payload.transactions.length);
        setError(null);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setError({
          message: err instanceof Error ? err.message : "Unable to load transactions.",
          isAuthError: false,
        });
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadFirstPage();
    return () => {
      controller.abort();
    };
  }, [
    selectedAccountId,
    statusFilter,
    categoryFilter,
    tagFilter,
    sinceDate,
    untilDate,
    debouncedQuery,
    refreshSeq,
    localRetrySeq,
  ]);

  const loadMore = useCallback(async () => {
    if (!hasMore || !nextCursor || loading || loadingMore) {
      return;
    }

    loadMoreControllerRef.current?.abort();
    const controller = new AbortController();
    loadMoreControllerRef.current = controller;

    setLoadingMore(true);
    setLoadMoreError(null);

    const url = buildTransactionsUrl({
      accountId: selectedAccountId,
      status: statusFilter,
      category: categoryFilter,
      tag: tagFilter,
      sinceDate,
      untilDate,
      query: debouncedQuery,
      cursor: nextCursor,
    });

    try {
      const response = await fetch(url, { signal: controller.signal });
      const payload = (await response.json()) as TransactionsResponse & { error?: string };
      if (!response.ok) {
        setLoadMoreError(payload.error ?? `Failed to load more transactions (${response.status})`);
        return;
      }

      setTransactions((prev) => mergeUniqueTransactions(prev, payload.transactions));
      setNextCursor(payload.nextCursor);
      setHasMore(payload.hasMore);
      setLastBatchCount(payload.transactions.length);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setLoadMoreError(err instanceof Error ? err.message : "Unable to load more transactions.");
    } finally {
      if (!controller.signal.aborted) {
        setLoadingMore(false);
      }
    }
  }, [
    hasMore,
    nextCursor,
    loading,
    loadingMore,
    selectedAccountId,
    statusFilter,
    categoryFilter,
    tagFilter,
    sinceDate,
    untilDate,
    debouncedQuery,
  ]);

  useEffect(() => {
    return () => {
      loadMoreControllerRef.current?.abort();
    };
  }, []);

  // Avoid infinite auto-fetching when a text search yields zero matches across a full scan batch.
  const canAutoLoadMore =
    hasMore &&
    !loading &&
    !loadingMore &&
    !loadMoreError &&
    (debouncedQuery.length === 0 || lastBatchCount > 0);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !canAutoLoadMore || typeof IntersectionObserver === "undefined") {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadMore();
        }
      },
      { rootMargin: "240px 0px" },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [canAutoLoadMore, loadMore]);

  const advancedFilterCount =
    (statusFilter ? 1 : 0) +
    (categoryFilter ? 1 : 0) +
    (tagFilter ? 1 : 0) +
    (sinceDate ? 1 : 0) +
    (untilDate ? 1 : 0);

  const hasAnyFilter = Boolean(selectedAccountId || debouncedQuery || advancedFilterCount > 0);

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setDebouncedQuery(searchInput.trim());
  }

  function handleClearAllFilters(): void {
    setSearchInput("");
    setDebouncedQuery("");
    onSelectAccountId(null);
    setStatusFilter("");
    setCategoryFilter("");
    setTagFilter("");
    setSinceDate("");
    setUntilDate("");
  }

  const dayGroups = useMemo(() => groupTransactionsByDay(transactions), [transactions]);
  const isSearchActive = debouncedQuery.length > 0;
  const hasDateRange = Boolean(sinceDate || untilDate);
  const hasChipFilters = isSearchActive || advancedFilterCount > 0;

  const exportFilterSummary = useMemo<ExportFilterSummary>(
    () => ({
      accountName: selectedAccount?.displayName ?? null,
      status: statusFilter || null,
      categoryName: categoryFilter
        ? (categoryById.get(categoryFilter)?.name ?? categoryFilter)
        : null,
      tag: tagFilter || null,
      sinceDate: sinceDate || null,
      untilDate: untilDate || null,
      query: debouncedQuery || null,
    }),
    [
      selectedAccount,
      statusFilter,
      categoryFilter,
      categoryById,
      tagFilter,
      sinceDate,
      untilDate,
      debouncedQuery,
    ],
  );

  const fetchAllMatchingForExport = useCallback(
    async (
      onProgress: (progress: ExportFetchProgress) => void,
      signal: AbortSignal,
    ): Promise<ExportFetchResult> => {
      let collected: Transaction[] = [...transactions];
      let cursor = hasMore ? nextCursor : null;
      let pagesFetched = 0;

      onProgress({ count: collected.length, pagesFetched });

      while (cursor && pagesFetched < MAX_EXPORT_PAGES) {
        const url = buildTransactionsUrl({
          accountId: selectedAccountId,
          status: statusFilter,
          category: categoryFilter,
          tag: tagFilter,
          sinceDate,
          untilDate,
          query: debouncedQuery,
          cursor,
          pageSize: EXPORT_PAGE_SIZE,
        });

        const response = await fetch(url, { signal });
        const payload = (await response.json()) as TransactionsResponse & { error?: string };
        if (!response.ok) {
          throw new Error(payload.error ?? `Failed to fetch transactions (${response.status})`);
        }

        collected = mergeUniqueTransactions(collected, payload.transactions);
        pagesFetched += 1;
        cursor = payload.hasMore ? payload.nextCursor : null;
        onProgress({ count: collected.length, pagesFetched });
      }

      return {
        transactions: collected,
        truncated: cursor !== null,
      };
    },
    [
      transactions,
      hasMore,
      nextCursor,
      selectedAccountId,
      statusFilter,
      categoryFilter,
      tagFilter,
      sinceDate,
      untilDate,
      debouncedQuery,
    ],
  );

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {selectedAccount ? (
            <div
              data-testid="scoped-account-banner"
              className="inline-flex h-8 max-w-full items-center gap-1.5 rounded-lg border border-primary/35 bg-primary/10 pr-1.5 pl-2 text-sm"
            >
              <select
                aria-label="Filter by account"
                value={selectedAccountId ?? ""}
                onChange={(event) => onSelectAccountId(event.target.value || null)}
                className="max-w-36 cursor-pointer truncate bg-transparent font-medium text-foreground outline-none *:bg-popover *:text-popover-foreground sm:max-w-44"
              >
                <option value="">All accounts</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.displayName}
                  </option>
                ))}
              </select>
              {selectedAccount.ownershipType === "JOINT" && (
                <Badge variant="secondary" className="h-4 shrink-0 px-1 text-[10px]">
                  2Up
                </Badge>
              )}
              <span className="shrink-0 text-xs font-semibold text-muted-foreground tabular-nums">
                {formatMoney(
                  selectedAccount.balance.valueInBaseUnits,
                  selectedAccount.balance.currencyCode,
                )}
              </span>
              <button
                type="button"
                onClick={() => onSelectAccountId(null)}
                aria-label="Show all accounts"
                title="Show all accounts"
                className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground transition-colors hover:bg-primary/15 hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ) : (
            <div className="w-40 shrink-0">
              <select
                aria-label="Filter by account"
                value={selectedAccountId ?? ""}
                onChange={(event) => onSelectAccountId(event.target.value || null)}
                className={SELECT_CLASS}
              >
                <option value="">All accounts</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.displayName}
                  </option>
                ))}
              </select>
            </div>
          )}

          <form onSubmit={handleSearchSubmit} className="relative min-w-44 flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search merchants, notes, or tags..."
              aria-label="Search transactions"
              className="pr-8 pl-8"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  setDebouncedQuery("");
                }}
                aria-label="Clear search"
                className="absolute top-1/2 right-2 inline-flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            )}
          </form>

          <Button
            type="button"
            variant={filtersOpen || advancedFilterCount > 0 ? "secondary" : "outline"}
            size="default"
            onClick={() => setFiltersOpen((prev) => !prev)}
            aria-expanded={filtersOpen}
            aria-controls="transactions-filter-panel"
            className="shrink-0"
          >
            <SlidersHorizontal className="size-3.5" />
            <span>Filters</span>
            {advancedFilterCount > 0 && (
              <Badge variant="default" className="ml-0.5 h-4 px-1.5 text-[10px] tabular-nums">
                {advancedFilterCount}
              </Badge>
            )}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => setExportOpen(true)}
            disabled={loading || (transactions.length === 0 && !hasMore)}
            aria-label="Export transactions"
            title="Export transactions"
            className="shrink-0"
          >
            <Download className="size-4" />
          </Button>
        </div>

        {filtersOpen && (
          <Card size="sm" id="transactions-filter-panel">
            <CardContent className="grid gap-2.5 py-0.5 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="filter-status" className="text-xs text-muted-foreground">
                  Status
                </Label>
                <select
                  id="filter-status"
                  value={statusFilter}
                  onChange={(event) =>
                    setStatusFilter(event.target.value as "" | TransactionStatus)
                  }
                  className={SELECT_CLASS}
                >
                  <option value="">All statuses</option>
                  <option value="SETTLED">Settled</option>
                  <option value="HELD">Pending (Held)</option>
                </select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="filter-category" className="text-xs text-muted-foreground">
                  Category
                </Label>
                <select
                  id="filter-category"
                  value={categoryFilter}
                  onChange={(event) => setCategoryFilter(event.target.value)}
                  className={SELECT_CLASS}
                >
                  <option value="">All categories</option>
                  {categoryGroups.map((group) => (
                    <optgroup key={group.parent.id} label={group.parent.name}>
                      <option value={group.parent.id}>All {group.parent.name}</option>
                      {group.children.map((child) => (
                        <option key={child.id} value={child.id}>
                          {child.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="filter-tag" className="text-xs text-muted-foreground">
                  Tag
                </Label>
                <select
                  id="filter-tag"
                  value={tagFilter}
                  onChange={(event) => setTagFilter(event.target.value)}
                  className={SELECT_CLASS}
                  disabled={tags.length === 0}
                >
                  <option value="">{tags.length === 0 ? "No tags" : "All tags"}</option>
                  {tags.map((tag) => (
                    <option key={tag.id} value={tag.id}>
                      #{tag.id}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label
                  htmlFor="filter-since"
                  className="flex items-center gap-1.5 text-xs text-muted-foreground"
                >
                  <Calendar className="size-3" aria-hidden="true" />
                  From date
                </Label>
                <Input
                  id="filter-since"
                  type="date"
                  value={sinceDate}
                  max={untilDate || undefined}
                  onChange={(event) => setSinceDate(event.target.value)}
                />
              </div>

              <div className="space-y-1">
                <Label
                  htmlFor="filter-until"
                  className="flex items-center gap-1.5 text-xs text-muted-foreground"
                >
                  <Calendar className="size-3" aria-hidden="true" />
                  To date
                </Label>
                <Input
                  id="filter-until"
                  type="date"
                  value={untilDate}
                  min={sinceDate || undefined}
                  onChange={(event) => setUntilDate(event.target.value)}
                />
              </div>

              {hasAnyFilter && (
                <div className="flex items-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleClearAllFilters}
                    className="w-full sm:w-auto"
                  >
                    <X className="size-3.5" />
                    Reset all filters
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {hasChipFilters && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {debouncedQuery && (
              <Badge variant="secondary" className="gap-1 pr-1">
                <span>Search: “{debouncedQuery}”</span>
                <button
                  type="button"
                  aria-label="Remove search filter"
                  onClick={() => {
                    setSearchInput("");
                    setDebouncedQuery("");
                  }}
                  className="cursor-pointer rounded-full p-0.5 hover:bg-muted"
                >
                  <X className="size-3" />
                </button>
              </Badge>
            )}
            {statusFilter && (
              <Badge variant="secondary" className="gap-1 pr-1">
                <span>{statusFilter === "HELD" ? "Pending" : "Settled"}</span>
                <button
                  type="button"
                  aria-label="Remove status filter"
                  onClick={() => setStatusFilter("")}
                  className="cursor-pointer rounded-full p-0.5 hover:bg-muted"
                >
                  <X className="size-3" />
                </button>
              </Badge>
            )}
            {categoryFilter && (
              <Badge variant="secondary" className="gap-1 pr-1">
                <span>{categoryById.get(categoryFilter)?.name ?? categoryFilter}</span>
                <button
                  type="button"
                  aria-label="Remove category filter"
                  onClick={() => setCategoryFilter("")}
                  className="cursor-pointer rounded-full p-0.5 hover:bg-muted"
                >
                  <X className="size-3" />
                </button>
              </Badge>
            )}
            {tagFilter && (
              <Badge variant="secondary" className="gap-1 pr-1">
                <span>#{tagFilter}</span>
                <button
                  type="button"
                  aria-label="Remove tag filter"
                  onClick={() => setTagFilter("")}
                  className="cursor-pointer rounded-full p-0.5 hover:bg-muted"
                >
                  <X className="size-3" />
                </button>
              </Badge>
            )}
            {sinceDate && (
              <Badge variant="secondary" className="gap-1 pr-1">
                <span>From {sinceDate}</span>
                <button
                  type="button"
                  aria-label="Remove from date filter"
                  onClick={() => setSinceDate("")}
                  className="cursor-pointer rounded-full p-0.5 hover:bg-muted"
                >
                  <X className="size-3" />
                </button>
              </Badge>
            )}
            {untilDate && (
              <Badge variant="secondary" className="gap-1 pr-1">
                <span>To {untilDate}</span>
                <button
                  type="button"
                  aria-label="Remove to date filter"
                  onClick={() => setUntilDate("")}
                  className="cursor-pointer rounded-full p-0.5 hover:bg-muted"
                >
                  <X className="size-3" />
                </button>
              </Badge>
            )}
            <Button type="button" variant="ghost" size="xs" onClick={handleClearAllFilters}>
              Clear all
            </Button>
          </div>
        )}
      </div>

      {loading ? (
        <TransactionsSkeleton />
      ) : error ? (
        <Card role="alert">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-destructive">
              <AlertCircle className="size-4" />
              Unable to load transactions
            </CardTitle>
            <CardDescription>{error.message}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setLocalRetrySeq((seq) => seq + 1)}
            >
              <RefreshCw className="size-3.5" />
              Try again
            </Button>
            {error.isAuthError && (
              <Button type="button" size="sm" onClick={onOpenSettings}>
                <Settings className="size-3.5" />
                Open Settings
              </Button>
            )}
          </CardContent>
        </Card>
      ) : transactions.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>
              {isSearchActive && hasMore
                ? "No matches in recent transactions"
                : hasAnyFilter
                  ? "No matching transactions"
                  : "No transactions yet"}
            </CardTitle>
            <CardDescription>
              {isSearchActive && hasMore
                ? `No matches for “${debouncedQuery}” were found in the most recent pages. You can keep scanning older history.`
                : hasAnyFilter
                  ? "Try broadening your search or clearing active filters."
                  : "Up Bank did not return any transactions for this view."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {isSearchActive && hasMore && (
              <Button
                type="button"
                size="sm"
                onClick={() => void loadMore()}
                disabled={loadingMore}
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    Searching older transactions...
                  </>
                ) : (
                  "Search older transactions"
                )}
              </Button>
            )}
            {hasAnyFilter && (
              <Button type="button" variant="outline" size="sm" onClick={handleClearAllFilters}>
                Clear filters
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {dayGroups.map((group) => (
            <section
              key={group.dayKey}
              aria-labelledby={`tx-day-${group.dayKey}`}
              className="space-y-1.5"
            >
              <div className="flex items-center justify-between px-1">
                <h2
                  id={`tx-day-${group.dayKey}`}
                  className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
                >
                  {group.label}
                </h2>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {group.transactions.length} {group.transactions.length === 1 ? "item" : "items"}
                </span>
              </div>

              <Card className="overflow-hidden py-0">
                <CardContent className="divide-y divide-border p-0">
                  {group.transactions.map((tx) => (
                    <TransactionRow
                      key={tx.id}
                      transaction={tx}
                      showAccountName={!selectedAccountId}
                      accountById={accountById}
                      categoryById={categoryById}
                      onSelect={setSelectedTransaction}
                    />
                  ))}
                </CardContent>
              </Card>
            </section>
          ))}

          <div ref={sentinelRef} className="flex flex-col items-center gap-3 py-2">
            {loadMoreError && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-xs text-destructive"
              >
                <span className="flex items-center gap-2">
                  <AlertCircle className="size-3.5 shrink-0" />
                  {loadMoreError}
                </span>
                <Button type="button" variant="outline" size="xs" onClick={() => void loadMore()}>
                  Retry
                </Button>
              </div>
            )}

            {loadingMore ? (
              <output className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" />
                {isSearchActive
                  ? "Searching older transactions..."
                  : "Loading more transactions..."}
              </output>
            ) : hasMore ? (
              <Button type="button" variant="outline" size="sm" onClick={() => void loadMore()}>
                {isSearchActive ? "Search older transactions" : "Load more"}
              </Button>
            ) : (
              <p className="text-xs text-muted-foreground">
                End of activity · {transactions.length}{" "}
                {transactions.length === 1 ? "transaction" : "transactions"}
              </p>
            )}
          </div>
        </div>
      )}

      <TransactionDetailDialog
        transaction={selectedTransaction}
        onClose={() => setSelectedTransaction(null)}
        accountById={accountById}
        categoryById={categoryById}
      />

      <ExportTransactionsDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        visibleTransactions={transactions}
        hasMore={hasMore}
        hasDateRange={hasDateRange}
        selectedAccount={selectedAccount}
        accountById={accountById}
        categoryById={categoryById}
        filters={exportFilterSummary}
        onFetchAllMatching={fetchAllMatchingForExport}
      />
    </div>
  );
}
