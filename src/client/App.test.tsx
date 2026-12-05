import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountsResponse } from "../shared/accounts.ts";
import { App } from "./App.tsx";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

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
  });

  it("auto-opens settings dialog on first start, switches to demo mode, and renders grouped accounts", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ configured: false, mode: null, remember: false }))
      .mockResolvedValueOnce(jsonResponse({ configured: true, mode: "mock", remember: true }))
      .mockResolvedValueOnce(jsonResponse(FULL_ACCOUNTS_RESPONSE));

    render(<App />);

    expect(
      await screen.findByRole("heading", { name: "Connect Helium to Up Bank" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Use Demo Data" }));

    expect(await screen.findByTestId("account-group-up")).toBeInTheDocument();
    expect(screen.getByTestId("account-group-2up")).toBeInTheDocument();
    expect(screen.getByTestId("account-group-home-loan")).toBeInTheDocument();
    expect(screen.getByTestId("account-group-savers")).toBeInTheDocument();

    expect(screen.getByText("$5,500.00")).toBeInTheDocument();
    expect(within(screen.getByTestId("account-group-savers")).getByText("2Up")).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledWith("/api/accounts", expect.any(Object));
  });

  it("omits 2Up and Home Loan sections when the user only has Up and Savers", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ configured: true, mode: "live", remember: true }))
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

  it("submits token to server without saving it in localStorage or sessionStorage", async () => {
    const secret = "mock-client-token-xyz";
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ configured: false, mode: null, remember: false }))
      .mockResolvedValueOnce(jsonResponse({ configured: true, mode: "live", remember: false }))
      .mockResolvedValueOnce(jsonResponse(FULL_ACCOUNTS_RESPONSE));

    render(<App />);

    const input = await screen.findByLabelText("Up Personal Access Token");
    fireEvent.change(input, { target: { value: secret } });
    fireEvent.click(screen.getByRole("button", { name: "Verify & Connect" }));

    expect(await screen.findByText("Live")).toBeInTheDocument();
    expect(await screen.findByTestId("account-group-up")).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/auth/token",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ token: secret, remember: false }),
      }),
    );
    expect(window.localStorage.length).toBe(1);
    expect(JSON.stringify(window.localStorage)).not.toContain(secret);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("defaults to dark mode, toggles to light mode, and supports refreshing accounts", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ configured: true, mode: "mock", remember: true }))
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
});
