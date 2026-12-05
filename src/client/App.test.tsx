import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountsResponse } from "../shared/accounts.ts";
import type { AuthStatus } from "../shared/auth.ts";
import { App } from "./App.tsx";

const startRegistrationMock = vi.fn();
const startAuthenticationMock = vi.fn();

vi.mock("@simplewebauthn/browser", () => ({
  browserSupportsWebAuthn: () => true,
  startRegistration: (...args: unknown[]) => startRegistrationMock(...args),
  startAuthentication: (...args: unknown[]) => startAuthenticationMock(...args),
  WebAuthnError: class WebAuthnError extends Error {
    code: string;
    constructor(message: string, code = "ERROR_GENERAL") {
      super(message);
      this.code = code;
    }
  },
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const UNAUTH_STATUS: AuthStatus = {
  authenticated: false,
  upConfigured: false,
  recoveryCodesRemaining: 0,
  needsPasskeySetup: false,
};

const AUTH_UNCONFIGURED: AuthStatus = {
  authenticated: true,
  upConfigured: false,
  recoveryCodesRemaining: 10,
  needsPasskeySetup: false,
};

const AUTH_CONNECTED: AuthStatus = {
  authenticated: true,
  upConfigured: true,
  recoveryCodesRemaining: 10,
  needsPasskeySetup: false,
};

const FULL_ACCOUNTS_RESPONSE: AccountsResponse = {
  fetchedAt: "2026-12-05T08:00:00.000Z",
  accounts: [
    {
      id: "up-1",
      displayName: "Spending",
      accountType: "TRANSACTIONAL",
      ownershipType: "INDIVIDUAL",
      balance: { currencyCode: "AUD", value: "1000.00", valueInBaseUnits: 100000 },
      createdAt: "2021-03-14T09:15:00+11:00",
    },
    {
      id: "2up-1",
      displayName: "2Up Spending",
      accountType: "TRANSACTIONAL",
      ownershipType: "JOINT",
      balance: { currencyCode: "AUD", value: "500.00", valueInBaseUnits: 50000 },
      createdAt: "2022-07-02T14:22:00+10:00",
    },
    {
      id: "loan-1",
      displayName: "Home Loan",
      accountType: "HOME_LOAN",
      ownershipType: "JOINT",
      balance: { currencyCode: "AUD", value: "-400000.00", valueInBaseUnits: -40000000 },
      createdAt: "2023-05-19T11:00:00+10:00",
    },
    {
      id: "saver-1",
      displayName: "Emergency Fund",
      accountType: "SAVER",
      ownershipType: "INDIVIDUAL",
      balance: { currencyCode: "AUD", value: "2500.00", valueInBaseUnits: 250000 },
      createdAt: "2021-04-01T08:00:00+11:00",
    },
    {
      id: "saver-2",
      displayName: "Japan Trip",
      accountType: "SAVER",
      ownershipType: "JOINT",
      balance: { currencyCode: "AUD", value: "1500.00", valueInBaseUnits: 150000 },
      createdAt: "2024-01-12T16:30:00+11:00",
    },
  ],
};

describe("App", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    document.documentElement.classList.add("dark");
    startRegistrationMock.mockReset();
    startAuthenticationMock.mockReset();
  });

  it("shows minimal passkey auth screen without username, registers with recovery codes, and prompts for Up PAT", async () => {
    startRegistrationMock.mockResolvedValueOnce({ id: "cred-1", response: {} });
    const secret = "mock-client-token-xyz";

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(UNAUTH_STATUS))
      .mockResolvedValueOnce(jsonResponse({ challengeId: "ch-1", options: { challenge: "abc" } }))
      .mockResolvedValueOnce(
        jsonResponse({
          status: AUTH_UNCONFIGURED,
          recoveryCodes: ["AAAA-BBBB-CCCC-DDDD", "EEEE-FFFF-GGGG-HHHH"],
        }),
      )
      .mockResolvedValueOnce(jsonResponse(AUTH_CONNECTED))
      .mockResolvedValueOnce(jsonResponse(FULL_ACCOUNTS_RESPONSE));

    render(<App />);

    expect(await screen.findByRole("button", { name: "Sign in with Passkey" })).toBeInTheDocument();
    expect(screen.queryByLabelText(/username/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Demo/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Create Account" }));

    expect(await screen.findByText("Save your recovery codes")).toBeInTheDocument();
    expect(screen.getByText("AAAA-BBBB-CCCC-DDDD")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "I've saved these codes" }));

    const input = await screen.findByLabelText("Up Personal Access Token");
    fireEvent.change(input, { target: { value: secret } });
    fireEvent.click(screen.getByRole("button", { name: "Verify & Connect" }));

    expect(await screen.findByTestId("account-group-up")).toBeInTheDocument();
    expect(screen.getByTestId("account-group-2up")).toBeInTheDocument();
    expect(screen.getByTestId("account-group-home-loan")).toBeInTheDocument();
    expect(screen.getByTestId("account-group-savers")).toBeInTheDocument();
    expect(screen.getByText("$5,500.00")).toBeInTheDocument();
    expect(within(screen.getByTestId("account-group-savers")).getByText("2Up")).toBeInTheDocument();

    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/auth/token",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ token: secret }),
      }),
    );
    expect(JSON.stringify(window.localStorage)).not.toContain(secret);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("omits 2Up and Home Loan sections when the user only has Up and Savers", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(AUTH_CONNECTED))
      .mockResolvedValueOnce(
        jsonResponse({
          fetchedAt: "2026-12-05T08:00:00.000Z",
          accounts: [FULL_ACCOUNTS_RESPONSE.accounts[0], FULL_ACCOUNTS_RESPONSE.accounts[3]],
        }),
      );

    render(<App />);

    expect(await screen.findByTestId("account-group-up")).toBeInTheDocument();
    expect(screen.getByTestId("account-group-savers")).toBeInTheDocument();
    expect(screen.queryByTestId("account-group-2up")).not.toBeInTheDocument();
    expect(screen.queryByTestId("account-group-home-loan")).not.toBeInTheDocument();
    expect(screen.getByText("$3,500.00")).toBeInTheDocument();
  });

  it("shows recovery setup banner after usernameless recovery-code sign-in and supports sign-out", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(UNAUTH_STATUS))
      .mockResolvedValueOnce(
        jsonResponse({
          ...AUTH_CONNECTED,
          recoveryCodesRemaining: 9,
          needsPasskeySetup: true,
        }),
      )
      .mockResolvedValueOnce(jsonResponse(FULL_ACCOUNTS_RESPONSE))
      .mockResolvedValueOnce(jsonResponse(UNAUTH_STATUS));

    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: "Use a recovery code" }));
    fireEvent.change(screen.getByLabelText("Recovery code"), {
      target: { value: "AAAA-BBBB-CCCC-DDDD" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(
      await screen.findByText(/signed in using a one-time recovery code/i),
    ).toBeInTheDocument();
    expect(await screen.findByTestId("account-group-up")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("button", { name: "Sign in with Passkey" })).toBeInTheDocument();
  });

  it("defaults to dark mode, toggles to light mode, and supports refreshing accounts", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(AUTH_CONNECTED))
      .mockResolvedValueOnce(jsonResponse(FULL_ACCOUNTS_RESPONSE))
      .mockResolvedValueOnce(jsonResponse(FULL_ACCOUNTS_RESPONSE));

    render(<App />);

    expect(await screen.findByTestId("account-group-up")).toBeInTheDocument();
    expect(document.documentElement).toHaveClass("dark");

    fireEvent.click(screen.getByRole("button", { name: "Switch to light mode" }));
    expect(document.documentElement).not.toHaveClass("dark");
    expect(window.localStorage.getItem("helium-theme")).toBe("light");

    fireEvent.click(screen.getByRole("button", { name: "Switch to dark mode" }));
    expect(document.documentElement).toHaveClass("dark");
    expect(window.localStorage.getItem("helium-theme")).toBe("dark");

    fireEvent.click(screen.getByRole("button", { name: "Refresh accounts" }));
    expect(await screen.findByTestId("account-group-up")).toBeInTheDocument();
    expect(fetchSpy.mock.calls.filter(([url]) => url === "/api/accounts")).toHaveLength(2);
  });

  it("navigates between Accounts and Activity tabs and drills down when clicking an account", async () => {
    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url === "/api/auth/status") {
        return jsonResponse(AUTH_CONNECTED);
      }
      if (url === "/api/accounts") {
        return jsonResponse(FULL_ACCOUNTS_RESPONSE);
      }
      if (url === "/api/categories") {
        return jsonResponse({ categories: [] });
      }
      if (url === "/api/tags") {
        return jsonResponse({ tags: [] });
      }
      if (url.startsWith("/api/transactions")) {
        return jsonResponse({
          transactions: [
            {
              id: "tx-saver",
              status: "SETTLED",
              rawText: null,
              description: "Monthly Interest",
              message: null,
              isCategorizable: false,
              holdInfo: null,
              roundUp: null,
              cashback: null,
              amount: { currencyCode: "AUD", value: "12.34", valueInBaseUnits: 1234 },
              foreignAmount: null,
              cardPurchaseMethod: null,
              settledAt: "2026-12-05T00:00:00Z",
              createdAt: "2026-12-05T00:00:00Z",
              transactionType: "Interest",
              note: null,
              performingCustomer: null,
              deepLinkUrl: null,
              accountId: "saver-1",
              transferAccountId: null,
              categoryId: null,
              parentCategoryId: null,
              tagIds: [],
            },
          ],
          nextCursor: null,
          hasMore: false,
          scannedPages: 1,
          fetchedAt: "2026-12-05T08:00:00.000Z",
        });
      }
      return jsonResponse({}, 404);
    });

    render(<App />);

    expect(await screen.findByTestId("account-group-savers")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Accounts" })).toHaveAttribute("aria-selected", "true");

    // Click Emergency Fund saver card -> jumps to Activity scoped to saver-1
    fireEvent.click(screen.getByRole("button", { name: "View transactions for Emergency Fund" }));

    expect(await screen.findByTestId("transaction-row-tx-saver")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Activity" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("scoped-account-banner")).toHaveTextContent("Emergency Fund");
    expect(requestedUrls.some((url) => url.includes("accountId=saver-1"))).toBe(true);

    // Switch back to Accounts tab
    fireEvent.click(screen.getByRole("tab", { name: "Accounts" }));
    expect(await screen.findByTestId("account-group-up")).toBeInTheDocument();
  });
});
