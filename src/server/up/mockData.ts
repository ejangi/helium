import type { Account } from "../../shared/accounts.ts";

export const MOCK_ACCOUNTS: readonly Account[] = [
  {
    id: "mock-up-spending",
    displayName: "Spending",
    accountType: "TRANSACTIONAL",
    ownershipType: "INDIVIDUAL",
    balance: {
      currencyCode: "AUD",
      value: "1842.65",
      valueInBaseUnits: 184265,
    },
    createdAt: "2021-03-14T09:15:00+11:00",
  },
  {
    id: "mock-2up-spending",
    displayName: "2Up Spending",
    accountType: "TRANSACTIONAL",
    ownershipType: "JOINT",
    balance: {
      currencyCode: "AUD",
      value: "624.10",
      valueInBaseUnits: 62410,
    },
    createdAt: "2022-07-02T14:22:00+10:00",
  },
  {
    id: "mock-home-loan",
    displayName: "Home Loan",
    accountType: "HOME_LOAN",
    ownershipType: "JOINT",
    balance: {
      currencyCode: "AUD",
      value: "-468250.00",
      valueInBaseUnits: -46825000,
    },
    createdAt: "2023-05-19T11:00:00+10:00",
  },
  {
    id: "mock-saver-emergency",
    displayName: "🛡️ Emergency Fund",
    accountType: "SAVER",
    ownershipType: "INDIVIDUAL",
    balance: {
      currencyCode: "AUD",
      value: "14500.00",
      valueInBaseUnits: 1450000,
    },
    createdAt: "2021-04-01T08:00:00+11:00",
  },
  {
    id: "mock-saver-japan",
    displayName: "✈️ Japan Trip",
    accountType: "SAVER",
    ownershipType: "JOINT",
    balance: {
      currencyCode: "AUD",
      value: "6340.50",
      valueInBaseUnits: 634050,
    },
    createdAt: "2024-01-12T16:30:00+11:00",
  },
  {
    id: "mock-saver-bills",
    displayName: "🏠 House & Bills",
    accountType: "SAVER",
    ownershipType: "JOINT",
    balance: {
      currencyCode: "AUD",
      value: "2815.20",
      valueInBaseUnits: 281520,
    },
    createdAt: "2022-07-05T10:12:00+10:00",
  },
  {
    id: "mock-saver-car",
    displayName: "🚗 Car & Rego",
    accountType: "SAVER",
    ownershipType: "INDIVIDUAL",
    balance: {
      currencyCode: "AUD",
      value: "1190.00",
      valueInBaseUnits: 119000,
    },
    createdAt: "2023-09-20T12:45:00+10:00",
  },
];
