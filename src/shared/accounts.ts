export type AccountType = "SAVER" | "TRANSACTIONAL" | "HOME_LOAN";
export type OwnershipType = "INDIVIDUAL" | "JOINT";
export type AccountGroupKey = "up" | "2up" | "home-loan" | "savers";

export interface MoneyAmount {
  currencyCode: string;
  value: string;
  valueInBaseUnits: number;
}

export interface Account {
  id: string;
  displayName: string;
  accountType: AccountType;
  ownershipType: OwnershipType;
  balance: MoneyAmount;
  createdAt: string;
}

export interface AccountsResponse {
  accounts: Account[];
  fetchedAt: string;
}

export interface AccountGroup {
  key: AccountGroupKey;
  label: string;
  accounts: Account[];
  totalBaseUnits: number;
  currencyCode: string;
}

export interface AccountSummary {
  availableBaseUnits: number;
  homeLoanBaseUnits: number;
  hasHomeLoan: boolean;
  currencyCode: string;
  totalAccounts: number;
}

const GROUP_ORDER: ReadonlyArray<{ key: AccountGroupKey; label: string }> = [
  { key: "up", label: "Up" },
  { key: "2up", label: "2Up" },
  { key: "home-loan", label: "Home Loan" },
  { key: "savers", label: "Savers" },
];

export function getAccountGroup(
  account: Pick<Account, "accountType" | "ownershipType">,
): AccountGroupKey {
  if (account.accountType === "HOME_LOAN") {
    return "home-loan";
  }
  if (account.accountType === "SAVER") {
    return "savers";
  }
  return account.ownershipType === "JOINT" ? "2up" : "up";
}

function compareAccounts(groupKey: AccountGroupKey, a: Account, b: Account): number {
  if (groupKey === "savers") {
    const balanceDiff = b.balance.valueInBaseUnits - a.balance.valueInBaseUnits;
    if (balanceDiff !== 0) {
      return balanceDiff;
    }
  }
  return a.displayName.localeCompare(b.displayName, "en-AU", { sensitivity: "base" });
}

export function groupAccounts(accounts: readonly Account[]): AccountGroup[] {
  const buckets = new Map<AccountGroupKey, Account[]>();

  for (const account of accounts) {
    const key = getAccountGroup(account);
    const list = buckets.get(key);
    if (list) {
      list.push(account);
    } else {
      buckets.set(key, [account]);
    }
  }

  const groups: AccountGroup[] = [];

  for (const { key, label } of GROUP_ORDER) {
    const list = buckets.get(key);
    if (!list || list.length === 0) {
      continue;
    }

    const sorted = [...list].sort((a, b) => compareAccounts(key, a, b));
    const totalBaseUnits = sorted.reduce((sum, item) => sum + item.balance.valueInBaseUnits, 0);
    const currencyCode = sorted[0]?.balance.currencyCode ?? "AUD";

    groups.push({
      key,
      label,
      accounts: sorted,
      totalBaseUnits,
      currencyCode,
    });
  }

  return groups;
}

export function summarizeAccounts(accounts: readonly Account[]): AccountSummary {
  let availableBaseUnits = 0;
  let homeLoanBaseUnits = 0;
  let hasHomeLoan = false;

  for (const account of accounts) {
    if (account.accountType === "HOME_LOAN") {
      hasHomeLoan = true;
      homeLoanBaseUnits += account.balance.valueInBaseUnits;
    } else {
      availableBaseUnits += account.balance.valueInBaseUnits;
    }
  }

  return {
    availableBaseUnits,
    homeLoanBaseUnits,
    hasHomeLoan,
    currencyCode: accounts[0]?.balance.currencyCode ?? "AUD",
    totalAccounts: accounts.length,
  };
}

export function formatMoney(valueInBaseUnits: number, currencyCode = "AUD"): string {
  const normalized = valueInBaseUnits === 0 ? 0 : valueInBaseUnits / 100;
  return new Intl.NumberFormat("en-AU", {
    style: "currency",
    currency: currencyCode,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(normalized);
}
