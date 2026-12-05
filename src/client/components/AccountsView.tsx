import {
  AlertCircle,
  ChevronRight,
  Home,
  PiggyBank,
  RefreshCw,
  Settings,
  Users,
  Wallet,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  type Account,
  type AccountGroup,
  type AccountGroupKey,
  formatMoney,
  groupAccounts,
  summarizeAccounts,
} from "../../shared/accounts.ts";

export interface AccountsViewProps {
  accounts: readonly Account[];
  fetchedAt: string | null;
  loading: boolean;
  refreshing: boolean;
  error: { message: string; isAuthError: boolean } | null;
  onRetry: () => void;
  onOpenSettings: () => void;
  onSelectAccount?: (accountId: string) => void;
}

const GROUP_ICONS: Record<AccountGroupKey, typeof Wallet> = {
  up: Wallet,
  "2up": Users,
  "home-loan": Home,
  savers: PiggyBank,
};

const GROUP_ICON_STYLES: Record<AccountGroupKey, string> = {
  up: "bg-primary/15 text-primary",
  "2up": "bg-accent/20 text-foreground dark:text-accent",
  "home-loan": "bg-secondary text-secondary-foreground",
  savers: "bg-up-pink/15 text-up-pink",
};

function formatOpenedDate(isoDate: string): string | null {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return new Intl.DateTimeFormat("en-AU", { month: "short", year: "numeric" }).format(date);
}

function formatUpdatedTime(isoDate: string): string | null {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return new Intl.DateTimeFormat("en-AU", {
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function AccountRowCard({
  account,
  groupKey,
  onSelect,
}: {
  account: Account;
  groupKey: AccountGroupKey;
  onSelect?: (accountId: string) => void;
}) {
  const opened = formatOpenedDate(account.createdAt);
  const showJointBadge =
    account.ownershipType === "JOINT" && (groupKey === "savers" || groupKey === "home-loan");

  const cardBody = (
    <Card
      size="sm"
      className={
        onSelect
          ? "transition-colors group-hover:ring-primary/50 group-focus-visible:ring-2 group-focus-visible:ring-ring"
          : "transition-colors hover:ring-primary/40"
      }
      data-testid={`account-card-${account.id}`}
    >
      <CardContent className="flex items-center justify-between gap-4 py-1">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium text-foreground">{account.displayName}</span>
            {showJointBadge && (
              <Badge variant="secondary" className="shrink-0 text-[11px]">
                2Up
              </Badge>
            )}
          </div>
          {opened && <p className="text-xs text-muted-foreground">Opened {opened}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <p className="text-right text-base font-semibold tracking-tight tabular-nums">
            {formatMoney(account.balance.valueInBaseUnits, account.balance.currencyCode)}
          </p>
          {onSelect && (
            <ChevronRight
              className="size-4 text-muted-foreground/70 transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
              aria-hidden="true"
            />
          )}
        </div>
      </CardContent>
    </Card>
  );

  if (!onSelect) {
    return cardBody;
  }

  return (
    <button
      type="button"
      onClick={() => onSelect(account.id)}
      className="group block w-full cursor-pointer rounded-xl text-left outline-none"
      aria-label={`View transactions for ${account.displayName}`}
    >
      {cardBody}
    </button>
  );
}

function AccountGroupSection({
  group,
  onSelectAccount,
}: {
  group: AccountGroup;
  onSelectAccount?: (accountId: string) => void;
}) {
  const Icon = GROUP_ICONS[group.key];
  const headingId = `account-group-${group.key}`;
  const isMultiColumn = group.accounts.length > 1;

  return (
    <section aria-labelledby={headingId} className="space-y-3" data-testid={headingId}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span
            className={`inline-flex size-7 items-center justify-center rounded-lg ${GROUP_ICON_STYLES[group.key]}`}
            aria-hidden="true"
          >
            <Icon className="size-4" />
          </span>
          <h2 id={headingId} className="text-base font-semibold tracking-tight">
            {group.label}
          </h2>
          {group.accounts.length > 1 && (
            <Badge variant="secondary" className="tabular-nums">
              {group.accounts.length}
            </Badge>
          )}
        </div>
        {group.accounts.length > 1 && (
          <p className="text-sm font-medium text-muted-foreground tabular-nums">
            {formatMoney(group.totalBaseUnits, group.currencyCode)}
          </p>
        )}
      </div>

      <div className={isMultiColumn ? "grid gap-3 sm:grid-cols-2" : "grid gap-3"}>
        {group.accounts.map((account) => (
          <AccountRowCard
            key={account.id}
            account={account}
            groupKey={group.key}
            onSelect={onSelectAccount}
          />
        ))}
      </div>
    </section>
  );
}

function AccountsSkeleton() {
  return (
    <output className="block space-y-6" aria-label="Loading accounts">
      <Card>
        <CardHeader>
          <div className="h-4 w-32 animate-pulse rounded bg-muted" />
          <div className="mt-2 h-9 w-48 animate-pulse rounded bg-muted" />
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-3">
            <div className="h-7 w-28 animate-pulse rounded-lg bg-muted" />
            <div className="h-7 w-28 animate-pulse rounded-lg bg-muted" />
            <div className="h-7 w-32 animate-pulse rounded-lg bg-muted" />
          </div>
        </CardContent>
      </Card>
      <div className="space-y-3">
        <div className="h-5 w-24 animate-pulse rounded bg-muted" />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="h-18 animate-pulse rounded-xl bg-card ring-1 ring-foreground/10" />
          <div className="h-18 animate-pulse rounded-xl bg-card ring-1 ring-foreground/10" />
        </div>
      </div>
    </output>
  );
}

export function AccountsView({
  accounts,
  fetchedAt,
  loading,
  refreshing,
  error,
  onRetry,
  onOpenSettings,
  onSelectAccount,
}: AccountsViewProps) {
  if (loading && accounts.length === 0) {
    return <AccountsSkeleton />;
  }

  if (error && accounts.length === 0) {
    return (
      <Card role="alert">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-destructive">
            <AlertCircle className="size-4" />
            Unable to load accounts
          </CardTitle>
          <CardDescription>{error.message}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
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
    );
  }

  const groups = groupAccounts(accounts);
  const summary = summarizeAccounts(accounts);
  const updatedTime = fetchedAt ? formatUpdatedTime(fetchedAt) : null;

  if (groups.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>No accounts found</CardTitle>
          <CardDescription>Up Bank did not return any accounts for this token.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw className="size-3.5" />
            Refresh
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-8">
      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" />
            {error.message}
          </span>
          <Button type="button" variant="outline" size="xs" onClick={onRetry}>
            Retry
          </Button>
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <CardDescription>Available Balance</CardDescription>
            <CardTitle className="text-3xl font-semibold tracking-tight tabular-nums">
              {formatMoney(summary.availableBaseUnits, summary.currencyCode)}
            </CardTitle>
          </div>
          {summary.hasHomeLoan && (
            <div className="space-y-1 sm:text-right">
              <CardDescription>Home Loan</CardDescription>
              <p className="text-xl font-semibold tracking-tight text-muted-foreground tabular-nums">
                {formatMoney(summary.homeLoanBaseUnits, summary.currencyCode)}
              </p>
            </div>
          )}
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <div className="flex flex-wrap gap-2">
            {groups
              .filter((group) => group.key !== "home-loan")
              .map((group) => (
                <div
                  key={group.key}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-muted/60 px-2.5 py-1 text-xs"
                >
                  <span className="text-muted-foreground">{group.label}</span>
                  <span className="font-medium tabular-nums">
                    {formatMoney(group.totalBaseUnits, group.currencyCode)}
                  </span>
                </div>
              ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {summary.totalAccounts} {summary.totalAccounts === 1 ? "account" : "accounts"}
            {updatedTime ? ` · Updated ${updatedTime}` : ""}
            {refreshing ? " · Refreshing..." : ""}
          </p>
        </CardContent>
      </Card>

      <div className="space-y-7">
        {groups.map((group) => (
          <AccountGroupSection key={group.key} group={group} onSelectAccount={onSelectAccount} />
        ))}
      </div>
    </div>
  );
}
