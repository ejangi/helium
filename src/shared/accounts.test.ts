import { describe, expect, it } from "vitest";
import {
  type Account,
  formatMoney,
  getAccountGroup,
  groupAccounts,
  summarizeAccounts,
} from "./accounts.ts";

function makeAccount(
  overrides: Partial<Account> &
    Pick<Account, "id" | "displayName" | "accountType" | "ownershipType">,
): Account {
  return {
    balance: {
      currencyCode: "AUD",
      value: "0.00",
      valueInBaseUnits: 0,
    },
    createdAt: "2024-01-01T00:00:00+10:00",
    ...overrides,
  };
}

describe("accounts grouping & formatting", () => {
  it("maps accounts into Up, 2Up, Home Loan, and Savers groups in fixed order", () => {
    const saverSmall = makeAccount({
      id: "saver-small",
      displayName: "Coffee",
      accountType: "SAVER",
      ownershipType: "INDIVIDUAL",
      balance: { currencyCode: "AUD", value: "50.00", valueInBaseUnits: 5000 },
    });
    const homeLoan = makeAccount({
      id: "home-loan",
      displayName: "Home Loan",
      accountType: "HOME_LOAN",
      ownershipType: "JOINT",
      balance: { currencyCode: "AUD", value: "-450000.00", valueInBaseUnits: -45000000 },
    });
    const twoUpSpending = makeAccount({
      id: "2up-spending",
      displayName: "2Up Spending",
      accountType: "TRANSACTIONAL",
      ownershipType: "JOINT",
      balance: { currencyCode: "AUD", value: "620.50", valueInBaseUnits: 62050 },
    });
    const saverBig = makeAccount({
      id: "saver-big",
      displayName: "Emergency Fund",
      accountType: "SAVER",
      ownershipType: "JOINT",
      balance: { currencyCode: "AUD", value: "12000.00", valueInBaseUnits: 1200000 },
    });
    const upSpending = makeAccount({
      id: "up-spending",
      displayName: "Spending",
      accountType: "TRANSACTIONAL",
      ownershipType: "INDIVIDUAL",
      balance: { currencyCode: "AUD", value: "1500.00", valueInBaseUnits: 150000 },
    });

    const accounts: Account[] = [saverSmall, homeLoan, twoUpSpending, saverBig, upSpending];

    expect(getAccountGroup(upSpending)).toBe("up");
    expect(getAccountGroup(twoUpSpending)).toBe("2up");
    expect(getAccountGroup(homeLoan)).toBe("home-loan");
    expect(getAccountGroup(saverSmall)).toBe("savers");
    expect(getAccountGroup(saverBig)).toBe("savers");

    const groups = groupAccounts(accounts);
    expect(groups.map((group) => group.key)).toEqual(["up", "2up", "home-loan", "savers"]);
    expect(groups.map((group) => group.label)).toEqual(["Up", "2Up", "Home Loan", "Savers"]);

    const saversGroup = groups.find((group) => group.key === "savers");
    expect(saversGroup?.accounts.map((a) => a.id)).toEqual(["saver-big", "saver-small"]);
    expect(saversGroup?.totalBaseUnits).toBe(1205000);
  });

  it("omits empty groups when user has no 2Up or Home Loan accounts", () => {
    const accounts: Account[] = [
      makeAccount({
        id: "up-1",
        displayName: "Spending",
        accountType: "TRANSACTIONAL",
        ownershipType: "INDIVIDUAL",
        balance: { currencyCode: "AUD", value: "820.00", valueInBaseUnits: 82000 },
      }),
      makeAccount({
        id: "saver-1",
        displayName: "Holiday",
        accountType: "SAVER",
        ownershipType: "INDIVIDUAL",
        balance: { currencyCode: "AUD", value: "2400.00", valueInBaseUnits: 240000 },
      }),
    ];

    const groups = groupAccounts(accounts);
    expect(groups.map((group) => group.key)).toEqual(["up", "savers"]);
  });

  it("summarizes available cash separately from home loan balances", () => {
    const accounts: Account[] = [
      makeAccount({
        id: "up-1",
        displayName: "Spending",
        accountType: "TRANSACTIONAL",
        ownershipType: "INDIVIDUAL",
        balance: { currencyCode: "AUD", value: "1000.00", valueInBaseUnits: 100000 },
      }),
      makeAccount({
        id: "saver-1",
        displayName: "Savings",
        accountType: "SAVER",
        ownershipType: "INDIVIDUAL",
        balance: { currencyCode: "AUD", value: "5000.50", valueInBaseUnits: 500050 },
      }),
      makeAccount({
        id: "loan-1",
        displayName: "Home Loan",
        accountType: "HOME_LOAN",
        ownershipType: "INDIVIDUAL",
        balance: { currencyCode: "AUD", value: "-420000.00", valueInBaseUnits: -42000000 },
      }),
    ];

    expect(summarizeAccounts(accounts)).toEqual({
      availableBaseUnits: 600050,
      homeLoanBaseUnits: -42000000,
      hasHomeLoan: true,
      currencyCode: "AUD",
      totalAccounts: 3,
    });
  });

  it("formats positive, zero, and negative AUD balances", () => {
    expect(formatMoney(184265)).toBe("$1,842.65");
    expect(formatMoney(0)).toBe("$0.00");
    expect(formatMoney(-46825000)).toBe("-$468,250.00");
  });
});
